use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::validation::{new_id, now_utc_iso};
use crate::youtube::models::validate_video_id;

pub const YOUTUBE_MUSIC_SOURCE_ID: &str = "youtube_music";
const ENTITY: &str = "YouTubeExternalTrack";
const SETTINGS_ENTITY: &str = "YouTubeSettings";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeSettings {
    pub ytdlp_custom_path: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalTrackRecord {
    pub track_id: String,
    pub provider: String,
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: Option<i64>,
    pub thumbnail_url: Option<String>,
    pub artwork_cache_key: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpsertYouTubeTrackInput {
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<i64>,
    pub thumbnail_url: Option<String>,
}

/// Validates that a persisted thumbnail URL is HTTPS and NEVER contains ephemeral
/// stream URLs (`googlevideo.com`) or temporary local cache paths (`stream_cache`).
pub fn sanitize_persisted_thumbnail_url(raw: Option<&str>) -> AppResult<Option<String>> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("https://") {
        return Err(AppError::validation(
            ENTITY,
            "thumbnailUrl",
            "Thumbnail URL must use https://.",
        ));
    }
    if lower.contains("googlevideo.com") || lower.contains("stream_cache") {
        return Err(AppError::validation(
            ENTITY,
            "thumbnailUrl",
            "Stream URLs and temporary cache paths must never be persisted to SQLite.",
        ));
    }
    if trimmed.len() > 2048 || trimmed.bytes().any(|b| b <= 0x20 || b == 0x7F) {
        return Err(AppError::validation(
            ENTITY,
            "thumbnailUrl",
            "Thumbnail URL is malformed or exceeds maximum length.",
        ));
    }
    Ok(Some(trimmed.to_string()))
}

pub fn get_youtube_settings(conn: &Connection) -> AppResult<YouTubeSettings> {
    let row = conn
        .query_row(
            "SELECT ytdlp_custom_path, updated_at FROM music_youtube_settings WHERE id = 1",
            [],
            |r| {
                Ok(YouTubeSettings {
                    ytdlp_custom_path: r.get(0)?,
                    updated_at: r.get(1)?,
                })
            },
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, SETTINGS_ENTITY))?;

    Ok(row.unwrap_or_else(|| YouTubeSettings {
        ytdlp_custom_path: None,
        updated_at: now_utc_iso(),
    }))
}

pub fn set_ytdlp_custom_path(
    conn: &mut Connection,
    raw_path: Option<&str>,
) -> AppResult<YouTubeSettings> {
    let cleaned = match raw_path.map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => {
            if p.len() > 1024 || p.bytes().any(|b| b < 0x20 || b == 0x7F) {
                return Err(AppError::validation(
                    SETTINGS_ENTITY,
                    "ytdlpCustomPath",
                    "yt-dlp executable path contains invalid characters or exceeds limit.",
                ));
            }
            Some(p.to_string())
        }
        None => None,
    };

    let now = now_utc_iso();
    conn.execute(
        r#"
        INSERT INTO music_youtube_settings (id, ytdlp_custom_path, updated_at)
        VALUES (1, ?1, ?2)
        ON CONFLICT(id) DO UPDATE SET
            ytdlp_custom_path = excluded.ytdlp_custom_path,
            updated_at = excluded.updated_at
        "#,
        params![cleaned, now],
    )
    .map_err(|err| AppError::from_sqlite(err, SETTINGS_ENTITY))?;

    Ok(YouTubeSettings {
        ytdlp_custom_path: cleaned,
        updated_at: now,
    })
}

/// Idempotently upserts an external YouTube Music track into `music_tracks` (`in_library = 0`,
/// `folder_id = NULL`, `artist_id = NULL`, `album_id = NULL`, ZERO `music_file_assets` rows)
/// and its 1:1 companion row in `music_external_tracks`.
///
/// Guarantees:
/// - Never pollutes local `Your Library`, `Albums`, `Artists`, or local FTS search (`in_library = 0`).
/// - Never triggers local file scanner/watcher (`folder_id = NULL`, no `music_file_assets`).
/// - Reuses the same `track_id` for duplicate `(youtube_music, video_id)` inserts so Queue,
///   Playlists, History, and LRCLIB lyrics stay unified.
pub fn upsert_youtube_track(
    conn: &mut Connection,
    input: &UpsertYouTubeTrackInput,
) -> AppResult<ExternalTrackRecord> {
    let video_id = validate_video_id(&input.video_id)
        .map_err(|e| AppError::validation(ENTITY, "videoId", e.message))?;
    let title = input.title.trim();
    if title.is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "title",
            "Track title must not be empty.",
        ));
    }
    let artist = {
        let a = input.artist.trim();
        if a.is_empty() {
            "Unknown Artist"
        } else {
            a
        }
    };
    let album = input
        .album
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let duration_ms = input.duration_ms.filter(|&d| d >= 0);
    let thumbnail_url = sanitize_persisted_thumbnail_url(input.thumbnail_url.as_deref())?;

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let existing_track_id: Option<String> = tx
        .query_row(
            "SELECT track_id FROM music_external_tracks WHERE provider = ?1 AND external_id = ?2",
            params![YOUTUBE_MUSIC_SOURCE_ID, video_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let now = now_utc_iso();
    let track_id = if let Some(tid) = existing_track_id {
        tx.execute(
            r#"
            UPDATE music_tracks
            SET title = ?1,
                artist_name = ?2,
                album_title = ?3,
                duration_ms = COALESCE(?4, duration_ms),
                file_status = 'ready',
                format_container = 'webm',
                codec = 'opus',
                format_status = 'supported',
                in_library = 0,
                updated_at = ?5
            WHERE id = ?6
            "#,
            params![title, artist, album, duration_ms, now, tid],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

        tx.execute(
            r#"
            UPDATE music_external_tracks
            SET thumbnail_url = COALESCE(?1, thumbnail_url),
                updated_at = ?2
            WHERE track_id = ?3
            "#,
            params![thumbnail_url, now, tid],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        tid
    } else {
        let tid = new_id("yttrk");
        tx.execute(
            r#"
            INSERT INTO music_tracks (
                id, source_id, folder_id, title, artist_id, artist_name, album_id, album_title,
                album_artist, genre, track_number, disc_number, year, duration_ms,
                format_container, codec, format_status, file_status, in_library,
                artwork_cache_key, last_error, created_at, updated_at
            )
            VALUES (
                ?1, ?2, NULL, ?3, NULL, ?4, NULL, ?5,
                NULL, NULL, NULL, NULL, NULL, ?6,
                'webm', 'opus', 'supported', 'ready', 0,
                NULL, NULL, ?7, ?8
            )
            "#,
            params![
                tid,
                YOUTUBE_MUSIC_SOURCE_ID,
                title,
                artist,
                album,
                duration_ms,
                now,
                now
            ],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

        tx.execute(
            r#"
            INSERT INTO music_external_tracks (
                track_id, provider, external_id, thumbnail_url, artwork_cache_key, created_at, updated_at
            )
            VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6)
            "#,
            params![tid, YOUTUBE_MUSIC_SOURCE_ID, video_id, thumbnail_url, now, now],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        tid
    };

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_external_track_by_track_id(conn, &track_id)?.ok_or_else(|| AppError::not_found(ENTITY, &track_id))
}

fn read_external_track_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ExternalTrackRecord> {
    Ok(ExternalTrackRecord {
        track_id: row.get(0)?,
        provider: row.get(1)?,
        video_id: row.get(2)?,
        title: row.get(3)?,
        artist: row.get(4)?,
        album: row.get(5)?,
        duration_ms: row.get(6)?,
        thumbnail_url: row.get(7)?,
        artwork_cache_key: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

pub fn get_external_track_by_track_id(
    conn: &Connection,
    track_id: &str,
) -> AppResult<Option<ExternalTrackRecord>> {
    conn.query_row(
        r#"
        SELECT e.track_id, e.provider, e.external_id, t.title, t.artist_name, t.album_title,
               t.duration_ms, e.thumbnail_url, COALESCE(e.artwork_cache_key, t.artwork_cache_key),
               e.created_at, e.updated_at
        FROM music_external_tracks e
        INNER JOIN music_tracks t ON t.id = e.track_id
        WHERE e.track_id = ?1
        "#,
        params![track_id],
        read_external_track_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn get_external_track_by_video_id(
    conn: &Connection,
    video_id: &str,
) -> AppResult<Option<ExternalTrackRecord>> {
    conn.query_row(
        r#"
        SELECT e.track_id, e.provider, e.external_id, t.title, t.artist_name, t.album_title,
               t.duration_ms, e.thumbnail_url, COALESCE(e.artwork_cache_key, t.artwork_cache_key),
               e.created_at, e.updated_at
        FROM music_external_tracks e
        INNER JOIN music_tracks t ON t.id = e.track_id
        WHERE e.provider = ?1 AND e.external_id = ?2
        "#,
        params![YOUTUBE_MUSIC_SOURCE_ID, video_id],
        read_external_track_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn list_external_tracks(
    conn: &Connection,
    limit: i64,
    offset: i64,
) -> AppResult<Vec<ExternalTrackRecord>> {
    let lim = limit.clamp(1, 100);
    let off = offset.max(0);
    let mut stmt = conn
        .prepare(
            r#"
            SELECT e.track_id, e.provider, e.external_id, t.title, t.artist_name, t.album_title,
                   t.duration_ms, e.thumbnail_url, COALESCE(e.artwork_cache_key, t.artwork_cache_key),
                   e.created_at, e.updated_at
            FROM music_external_tracks e
            INNER JOIN music_tracks t ON t.id = e.track_id
            WHERE e.provider = ?1
            ORDER BY e.updated_at DESC, e.track_id ASC
            LIMIT ?2 OFFSET ?3
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let rows = stmt
        .query_map(params![YOUTUBE_MUSIC_SOURCE_ID, lim, off], read_external_track_row)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }
    Ok(out)
}

pub fn update_external_track_artwork_cache_key(
    conn: &mut Connection,
    track_id: &str,
    cache_key: Option<&str>,
) -> AppResult<()> {
    let now = now_utc_iso();
    conn.execute(
        "UPDATE music_external_tracks SET artwork_cache_key = ?1, updated_at = ?2 WHERE track_id = ?3",
        params![cache_key, now, track_id],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    conn.execute(
        "UPDATE music_tracks SET artwork_cache_key = ?1, updated_at = ?2 WHERE id = ?3 AND source_id = ?4",
        params![cache_key, now, track_id, YOUTUBE_MUSIC_SOURCE_ID],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    Ok(())
}

/// Raw row returned for recent played YouTube Music tracks (used to deduplicate Albums/Artists
/// without requiring any schema migration beyond SQLite v8).
#[derive(Debug, Clone)]
pub struct PlayedYouTubeTrackRow {
    pub track_id: String,
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub thumbnail_url: Option<String>,
    pub artwork_cache_key: Option<String>,
    pub last_played_at: String,
}

pub fn list_played_youtube_tracks(
    conn: &Connection,
    limit: i64,
) -> AppResult<Vec<PlayedYouTubeTrackRow>> {
    let lim = limit.clamp(1, 200);
    let mut stmt = conn
        .prepare(
            r#"
            SELECT e.track_id, e.external_id, t.title, t.artist_name, t.album_title,
                   e.thumbnail_url, COALESCE(e.artwork_cache_key, t.artwork_cache_key),
                   COALESCE(rp.last_played_at, t.updated_at) AS last_played_at
            FROM music_external_tracks e
            INNER JOIN music_tracks t ON t.id = e.track_id
            LEFT JOIN music_recently_played rp
                ON rp.track_id = t.id AND rp.source_id = 'youtube_music'
            WHERE e.provider = ?1
              AND (
                  rp.track_id IS NOT NULL
                  OR EXISTS (SELECT 1 FROM music_playback_history h WHERE h.track_id = t.id)
              )
            ORDER BY last_played_at DESC, t.id ASC
            LIMIT ?2
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let rows = stmt
        .query_map(params![YOUTUBE_MUSIC_SOURCE_ID, lim], |r| {
            Ok(PlayedYouTubeTrackRow {
                track_id: r.get(0)?,
                video_id: r.get(1)?,
                title: r.get(2)?,
                artist: r.get(3)?,
                album: r.get(4)?,
                thumbnail_url: r.get(5)?,
                artwork_cache_key: r.get(6)?,
                last_played_at: r.get(7)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }
    Ok(out)
}
