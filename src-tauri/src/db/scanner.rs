use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};

use crate::db::music;
use crate::error::{AppError, AppResult};
use crate::music_models::{
    CreateMusicFileAssetInput, CreateMusicTrackInput, MusicAlbumGroupingSource, MusicFileStatus,
    MusicFolderAvailability, MusicMetadataFieldInput, MusicMetadataSource,
};
use crate::scanner::models::{
    AvailabilityRefreshSummary, DuplicateGroup, DuplicateGroupAsset, DuplicateMatchKind,
    FileAvailabilityInfo, ScanErrorEntry, ScanJobSnapshot, ScanJobStatus, ScanMode,
};
use crate::scanner::probe::ProbedAudioFile;
use crate::validation::{new_id, normalize_folder_or_file_path, now_utc_iso};

const SCAN_ENTITY: &str = "MusicScanJob";
const DUP_ENTITY: &str = "MusicDuplicateGroup";
const ASSET_ENTITY: &str = "MusicFileAsset";

fn map_enum<T>(res: Result<T, ()>, col: usize, msg: &'static str) -> rusqlite::Result<T> {
    res.map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(col, rusqlite::types::Type::Text, msg.into())
    })
}

fn read_scan_job(row: &rusqlite::Row<'_>) -> rusqlite::Result<ScanJobSnapshot> {
    let mode = map_enum(
        ScanMode::from_db(&row.get::<_, String>(2)?),
        2,
        "Invalid scan mode",
    )?;
    let status = map_enum(
        ScanJobStatus::from_db(&row.get::<_, String>(3)?),
        3,
        "Invalid scan status",
    )?;
    let err_json: String = row.get(9)?;
    let errors: Vec<ScanErrorEntry> = serde_json::from_str(&err_json).unwrap_or_default();
    Ok(ScanJobSnapshot {
        id: row.get(0)?,
        folder_id: row.get(1)?,
        scan_mode: mode,
        status,
        discovered_count: row.get(4)?,
        indexed_count: row.get(5)?,
        skipped_count: row.get(6)?,
        failed_count: row.get(7)?,
        current_path: row.get(8)?,
        errors,
        started_at: row.get(10)?,
        finished_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

/// Marks any leftover `'queued'`/`'running'` jobs from a previous crashed run as `'interrupted'`.
pub fn recover_interrupted_scan_jobs(conn: &mut Connection) -> AppResult<usize> {
    let now = now_utc_iso();
    let count = conn
        .execute(
            r#"
            UPDATE music_scan_jobs
            SET status = 'interrupted', finished_at = ?1, updated_at = ?1
            WHERE status IN ('queued', 'running')
            "#,
            params![now],
        )
        .map_err(|err| AppError::from_sqlite(err, SCAN_ENTITY))?;
    Ok(count)
}

pub fn create_scan_job(
    conn: &mut Connection,
    folder_id: Option<&str>,
    scan_mode: ScanMode,
) -> AppResult<ScanJobSnapshot> {
    let id = new_id("mscan");
    let now = now_utc_iso();
    conn.execute(
        r#"
        INSERT INTO music_scan_jobs
            (id, folder_id, scan_mode, status, discovered_count, indexed_count, skipped_count,
             failed_count, current_path, error_summary_json, started_at, finished_at, updated_at)
        VALUES (?1, ?2, ?3, 'running', 0, 0, 0, 0, NULL, '[]', ?4, NULL, ?4)
        "#,
        params![id, folder_id, scan_mode.as_str(), now],
    )
    .map_err(|err| AppError::from_sqlite(err, SCAN_ENTITY))?;

    get_scan_job(conn, &id)?.ok_or_else(|| AppError::not_found(SCAN_ENTITY, &id))
}

pub fn update_scan_job(conn: &mut Connection, job: &ScanJobSnapshot) -> AppResult<()> {
    let now = now_utc_iso();
    let err_json = serde_json::to_string(&job.errors).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        r#"
        UPDATE music_scan_jobs
        SET status = ?1, discovered_count = ?2, indexed_count = ?3, skipped_count = ?4,
            failed_count = ?5, current_path = ?6, error_summary_json = ?7,
            finished_at = ?8, updated_at = ?9
        WHERE id = ?10
        "#,
        params![
            job.status.as_str(),
            job.discovered_count,
            job.indexed_count,
            job.skipped_count,
            job.failed_count,
            job.current_path,
            err_json,
            job.finished_at,
            now,
            job.id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, SCAN_ENTITY))?;
    Ok(())
}

pub fn get_scan_job(conn: &Connection, id: &str) -> AppResult<Option<ScanJobSnapshot>> {
    conn.query_row(
        r#"
        SELECT id, folder_id, scan_mode, status, discovered_count, indexed_count, skipped_count,
               failed_count, current_path, error_summary_json, started_at, finished_at, updated_at
        FROM music_scan_jobs WHERE id = ?1
        "#,
        params![id],
        read_scan_job,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, SCAN_ENTITY))
}

pub fn list_scan_jobs(conn: &Connection, limit: Option<i64>) -> AppResult<Vec<ScanJobSnapshot>> {
    let lim = limit.unwrap_or(20).clamp(1, 100);
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, folder_id, scan_mode, status, discovered_count, indexed_count, skipped_count,
                   failed_count, current_path, error_summary_json, started_at, finished_at, updated_at
            FROM music_scan_jobs
            ORDER BY started_at DESC, id DESC
            LIMIT ?1
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, SCAN_ENTITY))?;
    let rows = stmt
        .query_map(params![lim], read_scan_job)
        .map_err(|err| AppError::from_sqlite(err, SCAN_ENTITY))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, SCAN_ENTITY))
}

#[derive(Debug, Clone)]
pub struct ExistingAssetRecord {
    pub asset_id: String,
    pub track_id: String,
    pub normalized_path: String,
    pub file_size_bytes: i64,
    pub modified_at_ms: Option<i64>,
    pub status: MusicFileStatus,
}

pub fn list_folder_assets(
    conn: &Connection,
    folder_id: &str,
) -> AppResult<Vec<ExistingAssetRecord>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, track_id, normalized_path, file_size_bytes, modified_at_ms, status
            FROM music_file_assets
            WHERE folder_id = ?1
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    let rows = stmt
        .query_map(params![folder_id], |r| {
            let status = map_enum(
                MusicFileStatus::from_db(&r.get::<_, String>(5)?),
                5,
                "Invalid asset status",
            )?;
            Ok(ExistingAssetRecord {
                asset_id: r.get(0)?,
                track_id: r.get(1)?,
                normalized_path: r.get(2)?,
                file_size_bytes: r.get(3)?,
                modified_at_ms: r.get(4)?,
                status,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))
}

/// Marks an entire folder and its assets/tracks as `Unavailable` (temporary disconnect, NOT deletion).
pub fn mark_folder_unavailable(conn: &mut Connection, folder_id: &str) -> AppResult<i64> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, "MusicFolder"))?;
    let now = now_utc_iso();
    tx.execute(
        "UPDATE music_folders SET availability = 'unavailable', updated_at = ?2 WHERE id = ?1",
        params![folder_id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicFolder"))?;
    let affected = tx
        .execute(
            "UPDATE music_tracks SET file_status = 'unavailable', updated_at = ?2 WHERE folder_id = ?1",
            params![folder_id, now],
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicTrack"))? as i64;
    tx.execute(
        "UPDATE music_file_assets SET status = 'unavailable', updated_at = ?2 WHERE folder_id = ?1",
        params![folder_id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    tx.execute(
        "UPDATE music_playlist_entries SET availability = 'unavailable' WHERE track_id IN (SELECT id FROM music_tracks WHERE folder_id = ?1)",
        params![folder_id],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicPlaylistEntry"))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, "MusicFolder"))?;
    Ok(affected)
}

pub fn mark_folder_ready(conn: &mut Connection, folder_id: &str) -> AppResult<()> {
    let now = now_utc_iso();
    conn.execute(
        "UPDATE music_folders SET availability = 'ready', last_scanned_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![folder_id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicFolder"))?;
    Ok(())
}

/// Marks a vanished file inside an accessible folder as `Missing` without deleting metadata or references.
pub fn mark_asset_and_track_missing(
    conn: &mut Connection,
    asset_id: &str,
    track_id: &str,
) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    let now = now_utc_iso();
    tx.execute(
        "UPDATE music_file_assets SET status = 'missing', updated_at = ?2 WHERE id = ?1",
        params![asset_id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    tx.execute(
        "UPDATE music_tracks SET file_status = 'missing', updated_at = ?2 WHERE id = ?1",
        params![track_id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicTrack"))?;
    tx.execute(
        "UPDATE music_playlist_entries SET availability = 'missing' WHERE track_id = ?1",
        params![track_id],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicPlaylistEntry"))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    Ok(())
}

/// Upserts a scanned file into `music_tracks` + `music_file_assets`.
/// Preserves existing Track ID on updates and restores playlist availability on recovery (NO autoplay!).
pub fn upsert_scanned_file(
    conn: &mut Connection,
    folder_id: &str,
    file_path: &str,
    file_size_bytes: i64,
    modified_at_ms: Option<i64>,
    probed: &ProbedAudioFile,
) -> AppResult<String> {
    let (display_path, normalized_path) =
        normalize_folder_or_file_path(ASSET_ENTITY, "filePath", file_path)?;
    let now = now_utc_iso();

    let existing: Option<(String, String)> = conn
        .query_row(
            "SELECT id, track_id FROM music_file_assets WHERE normalized_path = ?1",
            params![normalized_path],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;

    if let Some((asset_id, track_id)) = existing {
        let tx = conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;

        // Do not overwrite manual ORBIT metadata edits when refreshing from disk (Decision #73).
        let manual_fields: HashSet<String> = {
            let mut stmt = tx
                .prepare(
                    "SELECT field_name FROM music_track_metadata_fields WHERE track_id = ?1 AND source = 'manual'",
                )
                .map_err(|err| AppError::from_sqlite(err, "MusicTrackMetadataField"))?;
            let rows = stmt
                .query_map(params![track_id], |r| r.get::<_, String>(0))
                .map_err(|err| AppError::from_sqlite(err, "MusicTrackMetadataField"))?;
            rows.collect::<Result<HashSet<_>, _>>()
                .map_err(|err| AppError::from_sqlite(err, "MusicTrackMetadataField"))?
        };

        tx.execute(
            r#"
            UPDATE music_file_assets
            SET folder_id = ?1, file_path = ?2, file_size_bytes = ?3, modified_at_ms = ?4,
                format_container = ?5, codec = ?6, bitrate_kbps = ?7, sample_rate_hz = ?8,
                channels = ?9, status = ?10, last_verified_at = ?11, updated_at = ?11
            WHERE id = ?12
            "#,
            params![
                folder_id,
                display_path,
                file_size_bytes,
                modified_at_ms,
                probed.format_container,
                probed.codec,
                probed.bitrate_kbps,
                probed.sample_rate_hz,
                probed.channels,
                probed.file_status.as_str(),
                now,
                asset_id
            ],
        )
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;

        // Update technical status/format always; only refresh text tags not manually overridden.
        // Align manual-override keys with `media::service::update_track_metadata` (`artist_name`,
        // `album_title`) while still honoring legacy `artist`/`album` keys if present.
        let (
            cur_title,
            cur_artist,
            cur_album,
            cur_album_artist,
            cur_genre,
            cur_track_number,
            cur_disc_number,
            cur_year,
        ): (
            String,
            String,
            String,
            Option<String>,
            Option<String>,
            Option<i64>,
            Option<i64>,
            Option<i64>,
        ) = tx
            .query_row(
                r#"
                SELECT title, artist_name, album_title, album_artist,
                       genre, track_number, disc_number, year
                FROM music_tracks
                WHERE id = ?1
                "#,
                params![track_id],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                    ))
                },
            )
            .map_err(|err| AppError::from_sqlite(err, "MusicTrack"))?;

        let artist_manual =
            manual_fields.contains("artist_name") || manual_fields.contains("artist");
        let album_manual = manual_fields.contains("album_title") || manual_fields.contains("album");

        let next_title = if manual_fields.contains("title") || probed.title.trim().is_empty() {
            cur_title
        } else {
            probed.title.clone()
        };
        let next_artist = if artist_manual {
            cur_artist
        } else if !probed.artist_name.trim().is_empty() {
            probed.artist_name.clone()
        } else {
            cur_artist
        };
        let next_album = if album_manual {
            cur_album
        } else if !probed.album_title.trim().is_empty() {
            probed.album_title.clone()
        } else {
            cur_album
        };
        let next_album_artist = if manual_fields.contains("album_artist") {
            cur_album_artist
        } else {
            probed.album_artist.clone().or(cur_album_artist)
        };
        let next_genre = if manual_fields.contains("genre") {
            cur_genre
        } else {
            probed.genre.clone().or(cur_genre)
        };
        let next_track_number = if manual_fields.contains("track_number") {
            cur_track_number
        } else {
            probed.track_number.or(cur_track_number)
        };
        let next_disc_number = if manual_fields.contains("disc_number") {
            cur_disc_number
        } else {
            probed.disc_number.or(cur_disc_number)
        };
        let next_year = if manual_fields.contains("year") {
            cur_year
        } else {
            probed.year.or(cur_year)
        };

        let folder_key = std::path::Path::new(&display_path)
            .parent()
            .map(|p| p.to_string_lossy().to_lowercase());
        let grouping_source = if next_album.trim().is_empty() {
            MusicAlbumGroupingSource::Folder
        } else {
            MusicAlbumGroupingSource::Metadata
        };

        let artist_id = music::resolve_or_create_artist(&tx, &next_artist, &now)?;
        let effective_album_artist =
            next_album_artist
                .as_deref()
                .or(if next_artist.trim().is_empty() {
                    None
                } else {
                    Some(next_artist.as_str())
                });
        let album_id = music::resolve_or_create_album(
            &tx,
            &next_album,
            artist_id.as_deref(),
            effective_album_artist,
            next_year,
            grouping_source,
            folder_key.as_deref(),
            &now,
        )?;

        tx.execute(
            r#"
            UPDATE music_tracks
            SET folder_id = ?1, title = ?2, artist_id = ?3, artist_name = ?4,
                album_id = ?5, album_title = ?6, album_artist = ?7, genre = ?8,
                track_number = ?9, disc_number = ?10, year = ?11,
                duration_ms = COALESCE(?12, duration_ms), format_container = ?13, codec = ?14,
                format_status = ?15, file_status = ?16, in_library = 1, last_error = ?17,
                updated_at = ?18
            WHERE id = ?19
            "#,
            params![
                folder_id,
                next_title,
                artist_id,
                next_artist,
                album_id,
                next_album,
                next_album_artist,
                next_genre,
                next_track_number,
                next_disc_number,
                next_year,
                probed.duration_ms,
                probed.format_container,
                probed.codec,
                probed.format_status.as_str(),
                probed.file_status.as_str(),
                probed.last_error,
                now,
                track_id
            ],
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicTrack"))?;

        if probed.file_status == MusicFileStatus::Ready {
            tx.execute(
                "UPDATE music_playlist_entries SET availability = 'ready' WHERE track_id = ?1",
                params![track_id],
            )
            .map_err(|err| AppError::from_sqlite(err, "MusicPlaylistEntry"))?;
        }

        tx.commit()
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
        return Ok(track_id);
    }

    // New file -> create logical track + primary file asset + provenance fields.
    let folder_key = std::path::Path::new(&display_path)
        .parent()
        .map(|p| p.to_string_lossy().to_lowercase());
    let grouping_source = if probed.album_title.trim().is_empty() {
        MusicAlbumGroupingSource::Folder
    } else {
        MusicAlbumGroupingSource::Metadata
    };

    let detail = music::create_track(
        conn,
        CreateMusicTrackInput {
            source_id: Some("local".to_string()),
            folder_id: Some(folder_id.to_string()),
            title: probed.title.clone(),
            artist_name: Some(probed.artist_name.clone()),
            album_title: Some(probed.album_title.clone()),
            album_artist: probed.album_artist.clone(),
            album_grouping_source: Some(grouping_source),
            album_folder_key: folder_key,
            genre: probed.genre.clone(),
            track_number: probed.track_number,
            disc_number: probed.disc_number,
            year: probed.year,
            duration_ms: probed.duration_ms,
            format_container: probed.format_container.clone(),
            codec: probed.codec.clone(),
            format_status: Some(probed.format_status),
            file_status: Some(probed.file_status),
            in_library: Some(true),
            artwork_cache_key: None,
            last_error: probed.last_error.clone(),
            primary_asset: Some(CreateMusicFileAssetInput {
                folder_id: Some(folder_id.to_string()),
                file_path: display_path,
                file_size_bytes: Some(file_size_bytes),
                modified_at_ms,
                content_hash_sha256: None,
                format_container: probed.format_container.clone(),
                codec: probed.codec.clone(),
                bitrate_kbps: probed.bitrate_kbps,
                sample_rate_hz: probed.sample_rate_hz,
                channels: probed.channels,
                is_primary: Some(true),
                status: Some(probed.file_status),
            }),
            metadata_fields: Some(vec![MusicMetadataFieldInput {
                field_name: "title".to_string(),
                source: MusicMetadataSource::Embedded,
                value_text: Some(probed.title.clone()),
                synced: Some(true),
            }]),
        },
    )?;

    Ok(detail.track.id)
}

/// Checks whether a renamed/moved file matches an existing `missing` asset by exact
/// `(file_size_bytes, content_hash_sha256)` or unique metadata+size+duration signature,
/// updating its path in place while preserving logical Track ID.
pub fn try_relink_moved_asset(
    conn: &mut Connection,
    folder_id: &str,
    new_path: &str,
    file_size_bytes: i64,
    modified_at_ms: Option<i64>,
    sha256: &str,
) -> AppResult<Option<String>> {
    let (display_path, normalized_path) =
        normalize_folder_or_file_path(ASSET_ENTITY, "filePath", new_path)?;
    let matches: Vec<(String, String)> = {
        let mut stmt = conn
            .prepare(
                r#"
                SELECT id, track_id FROM music_file_assets
                WHERE status = 'missing'
                  AND file_size_bytes = ?1
                  AND content_hash_sha256 = ?2
                "#,
            )
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
        let rows = stmt
            .query_map(params![file_size_bytes, sha256], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?
    };

    // Only auto-relink when match is strictly unambiguous (1 candidate).
    if matches.len() != 1 {
        return Ok(None);
    }
    let (asset_id, track_id) = &matches[0];
    let now = now_utc_iso();
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    tx.execute(
        r#"
        UPDATE music_file_assets
        SET folder_id = ?1, file_path = ?2, normalized_path = ?3, modified_at_ms = ?4,
            status = 'ready', last_verified_at = ?5, updated_at = ?5
        WHERE id = ?6
        "#,
        params![
            folder_id,
            display_path,
            normalized_path,
            modified_at_ms,
            now,
            asset_id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    tx.execute(
        "UPDATE music_tracks SET folder_id = ?1, file_status = 'ready', in_library = 1, updated_at = ?2 WHERE id = ?3",
        params![folder_id, now, track_id],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicTrack"))?;
    tx.execute(
        "UPDATE music_playlist_entries SET availability = 'ready' WHERE track_id = ?1",
        params![track_id],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicPlaylistEntry"))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    Ok(Some(track_id.clone()))
}

pub fn set_asset_sha256(conn: &mut Connection, asset_id: &str, sha256: &str) -> AppResult<()> {
    let now = now_utc_iso();
    conn.execute(
        "UPDATE music_file_assets SET content_hash_sha256 = ?1, updated_at = ?2 WHERE id = ?3",
        params![sha256, now, asset_id],
    )
    .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    Ok(())
}

// --- Duplicate Grouping (no auto-delete, no auto-merge) ---

pub fn list_size_collision_assets(
    conn: &Connection,
) -> AppResult<Vec<(String, String, i64, Option<String>)>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, file_path, file_size_bytes, content_hash_sha256
            FROM music_file_assets
            WHERE file_size_bytes > 0
              AND file_size_bytes IN (
                  SELECT file_size_bytes FROM music_file_assets
                  WHERE file_size_bytes > 0
                  GROUP BY file_size_bytes
                  HAVING COUNT(*) > 1
              )
            ORDER BY file_size_bytes ASC, id ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))
}

pub fn rebuild_duplicate_groups(conn: &mut Connection) -> AppResult<Vec<DuplicateGroup>> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
    let now = now_utc_iso();

    tx.execute("DELETE FROM music_duplicate_group_assets", [])
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
    tx.execute("DELETE FROM music_duplicate_groups", [])
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;

    // 1. Exact-byte groups (by non-null SHA-256).
    let mut exact_map: HashMap<String, Vec<String>> = HashMap::new();
    {
        let mut stmt = tx
            .prepare(
                "SELECT id, content_hash_sha256 FROM music_file_assets WHERE content_hash_sha256 IS NOT NULL ORDER BY created_at ASC, id ASC",
            )
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
        for row in rows {
            let (aid, hash) = row.map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
            exact_map.entry(hash).or_default().push(aid);
        }
    }

    for (hash, asset_ids) in exact_map {
        if asset_ids.len() < 2 {
            continue;
        }
        let gid = new_id("mdup");
        tx.execute(
            r#"
            INSERT INTO music_duplicate_groups (id, match_kind, group_key, primary_asset_id, created_at, updated_at)
            VALUES (?1, 'exact_bytes', ?2, ?3, ?4, ?4)
            "#,
            params![gid, hash, asset_ids[0], now],
        )
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
        for aid in asset_ids {
            tx.execute(
                "INSERT INTO music_duplicate_group_assets (group_id, asset_id) VALUES (?1, ?2)",
                params![gid, aid],
            )
            .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
        }
    }

    // 2. Metadata candidate groups (matching normalized title + artist + duration bucket).
    // Strictly informational — NEVER merges or deletes!
    let mut meta_map: HashMap<String, Vec<String>> = HashMap::new();
    {
        let mut stmt = tx
            .prepare(
                r#"
                SELECT a.id, LOWER(TRIM(t.title)), LOWER(TRIM(t.artist_name)), COALESCE(t.duration_ms / 2000, -1)
                FROM music_file_assets a
                INNER JOIN music_tracks t ON t.id = a.track_id
                ORDER BY a.created_at ASC, a.id ASC
                "#,
            )
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            })
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
        for row in rows {
            let (aid, title, artist, dur_bucket) =
                row.map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
            if title.is_empty() {
                continue;
            }
            let key = format!("{title}|{artist}|{dur_bucket}");
            meta_map.entry(key).or_default().push(aid);
        }
    }

    for (key, asset_ids) in meta_map {
        if asset_ids.len() < 2 {
            continue;
        }
        let gid = new_id("mdup");
        tx.execute(
            r#"
            INSERT INTO music_duplicate_groups (id, match_kind, group_key, primary_asset_id, created_at, updated_at)
            VALUES (?1, 'metadata_candidate', ?2, ?3, ?4, ?4)
            "#,
            params![gid, key, asset_ids[0], now],
        )
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
        for aid in asset_ids {
            tx.execute(
                "INSERT INTO music_duplicate_group_assets (group_id, asset_id) VALUES (?1, ?2)",
                params![gid, aid],
            )
            .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
        }
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
    list_duplicate_groups(conn, None)
}

pub fn list_duplicate_groups(
    conn: &Connection,
    match_kind: Option<DuplicateMatchKind>,
) -> AppResult<Vec<DuplicateGroup>> {
    let sql = match match_kind {
        Some(_) => {
            "SELECT id, match_kind, group_key, primary_asset_id, created_at, updated_at FROM music_duplicate_groups WHERE match_kind = ?1 ORDER BY created_at DESC, id ASC"
        }
        None => {
            "SELECT id, match_kind, group_key, primary_asset_id, created_at, updated_at FROM music_duplicate_groups ORDER BY match_kind ASC, created_at DESC, id ASC"
        }
    };
    let mut stmt = conn
        .prepare(sql)
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
    let mut groups: Vec<DuplicateGroup> = if let Some(kind) = match_kind {
        stmt.query_map(params![kind.as_str()], |r| {
            let mk = map_enum(
                DuplicateMatchKind::from_db(&r.get::<_, String>(1)?),
                1,
                "Invalid match kind",
            )?;
            Ok(DuplicateGroup {
                id: r.get(0)?,
                match_kind: mk,
                group_key: r.get(2)?,
                primary_asset_id: r.get(3)?,
                assets: Vec::new(),
                created_at: r.get(4)?,
                updated_at: r.get(5)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?
    } else {
        stmt.query_map([], |r| {
            let mk = map_enum(
                DuplicateMatchKind::from_db(&r.get::<_, String>(1)?),
                1,
                "Invalid match kind",
            )?;
            Ok(DuplicateGroup {
                id: r.get(0)?,
                match_kind: mk,
                group_key: r.get(2)?,
                primary_asset_id: r.get(3)?,
                assets: Vec::new(),
                created_at: r.get(4)?,
                updated_at: r.get(5)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?
    };

    let mut asset_stmt = conn
        .prepare(
            r#"
            SELECT a.id, a.track_id, a.file_path, a.file_size_bytes, a.status, a.is_primary,
                   t.title, t.artist_name
            FROM music_duplicate_group_assets ga
            INNER JOIN music_file_assets a ON a.id = ga.asset_id
            INNER JOIN music_tracks t ON t.id = a.track_id
            WHERE ga.group_id = ?1
            ORDER BY a.is_primary DESC, a.file_path ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;

    for g in &mut groups {
        let rows = asset_stmt
            .query_map(params![g.id], |r| {
                let st = map_enum(
                    MusicFileStatus::from_db(&r.get::<_, String>(4)?),
                    4,
                    "Invalid asset status",
                )?;
                Ok(DuplicateGroupAsset {
                    asset_id: r.get(0)?,
                    track_id: r.get(1)?,
                    file_path: r.get(2)?,
                    file_size_bytes: r.get(3)?,
                    status: st,
                    is_primary: r.get::<_, i64>(5)? != 0,
                    title: r.get(6)?,
                    artist_name: r.get(7)?,
                })
            })
            .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
        g.assets = rows
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| AppError::from_sqlite(err, DUP_ENTITY))?;
    }

    Ok(groups)
}

pub fn list_file_availability(
    conn: &Connection,
    folder_id: Option<&str>,
) -> AppResult<Vec<FileAvailabilityInfo>> {
    let sql = if folder_id.is_some() {
        r#"
        SELECT a.id, a.track_id, a.folder_id, a.file_path, a.status, t.format_status, a.last_verified_at
        FROM music_file_assets a
        INNER JOIN music_tracks t ON t.id = a.track_id
        WHERE a.folder_id = ?1
        ORDER BY a.file_path ASC
        "#
    } else {
        r#"
        SELECT a.id, a.track_id, a.folder_id, a.file_path, a.status, t.format_status, a.last_verified_at
        FROM music_file_assets a
        INNER JOIN music_tracks t ON t.id = a.track_id
        ORDER BY a.file_path ASC
        "#
    };
    let mut stmt = conn
        .prepare(sql)
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    let map_row = |r: &rusqlite::Row<'_>| {
        let st = map_enum(
            MusicFileStatus::from_db(&r.get::<_, String>(4)?),
            4,
            "Invalid file status",
        )?;
        let fmt = map_enum(
            crate::music_models::MusicFormatStatus::from_db(&r.get::<_, String>(5)?),
            5,
            "Invalid format status",
        )?;
        Ok(FileAvailabilityInfo {
            asset_id: r.get(0)?,
            track_id: r.get(1)?,
            folder_id: r.get(2)?,
            file_path: r.get(3)?,
            status: st,
            format_status: fmt,
            last_verified_at: r.get(6)?,
        })
    };

    if let Some(fid) = folder_id {
        stmt.query_map(params![fid], map_row)
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))
    } else {
        stmt.query_map([], map_row)
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))
    }
}

/// Refreshes availability across all registered folders (distinguishing Unavailable folder vs Missing file).
/// Recovery marks files Ready WITHOUT starting playback.
pub fn refresh_all_availability(conn: &mut Connection) -> AppResult<AvailabilityRefreshSummary> {
    let folders = music::list_folders(conn)?;
    let mut summary = AvailabilityRefreshSummary {
        checked_count: 0,
        ready_count: 0,
        recovered_count: 0,
        missing_count: 0,
        unavailable_count: 0,
    };

    for folder in folders {
        let root = std::path::Path::new(&folder.path);
        if !root.exists() || !root.is_dir() {
            summary.unavailable_count += mark_folder_unavailable(conn, &folder.id)?;
            continue;
        }
        if folder.availability != MusicFolderAvailability::Ready {
            mark_folder_ready(conn, &folder.id)?;
        }

        let assets = list_folder_assets(conn, &folder.id)?;
        for asset in assets {
            summary.checked_count += 1;
            let p_str: String = conn
                .query_row(
                    "SELECT file_path FROM music_file_assets WHERE id = ?1",
                    params![asset.asset_id],
                    |r| r.get(0),
                )
                .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
            let path = std::path::Path::new(&p_str);
            if path.exists() && path.is_file() {
                if matches!(
                    asset.status,
                    MusicFileStatus::Missing | MusicFileStatus::Unavailable
                ) {
                    let now = now_utc_iso();
                    conn.execute(
                        "UPDATE music_file_assets SET status = 'ready', last_verified_at = ?2, updated_at = ?2 WHERE id = ?1",
                        params![asset.asset_id, now],
                    )
                    .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
                    conn.execute(
                        "UPDATE music_tracks SET file_status = 'ready', updated_at = ?2 WHERE id = ?1",
                        params![asset.track_id, now],
                    )
                    .map_err(|err| AppError::from_sqlite(err, "MusicTrack"))?;
                    conn.execute(
                        "UPDATE music_playlist_entries SET availability = 'ready' WHERE track_id = ?1",
                        params![asset.track_id],
                    )
                    .map_err(|err| AppError::from_sqlite(err, "MusicPlaylistEntry"))?;
                    summary.recovered_count += 1;
                }
                summary.ready_count += 1;
            } else {
                mark_asset_and_track_missing(conn, &asset.asset_id, &asset.track_id)?;
                summary.missing_count += 1;
            }
        }
    }

    Ok(summary)
}
