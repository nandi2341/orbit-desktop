use std::collections::HashSet;
use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{AppError, AppResult};
use crate::music_models::{
    MusicArtworkCacheEntry, MusicArtworkMimeType, MusicArtworkSourceKind, MusicMetadataSource,
};
use crate::validation::{now_utc_iso, validate_relative_cache_path};

const ARTWORK_ENTITY: &str = "MusicArtwork";
const TRACK_ENTITY: &str = "MusicTrack";

#[derive(Debug, Clone)]
pub struct ArtworkCacheDbRow {
    pub entry: MusicArtworkCacheEntry,
    pub content_sha256: Option<String>,
    pub access_seq: i64,
}

#[derive(Debug, Clone)]
pub struct ArtworkResolutionKeys {
    pub track_key: Option<String>,
    pub album_key: Option<String>,
    pub source_key: Option<String>,
}

fn map_enum<T>(res: Result<T, ()>, col: usize, msg: &'static str) -> rusqlite::Result<T> {
    res.map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(col, rusqlite::types::Type::Text, msg.into())
    })
}

fn read_cache_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ArtworkCacheDbRow> {
    let mime = map_enum(
        MusicArtworkMimeType::from_db(&row.get::<_, String>(2)?),
        2,
        "Invalid artwork MIME type",
    )?;
    let kind = map_enum(
        MusicArtworkSourceKind::from_db(&row.get::<_, String>(6)?),
        6,
        "Invalid artwork source kind",
    )?;
    Ok(ArtworkCacheDbRow {
        entry: MusicArtworkCacheEntry {
            cache_key: row.get(0)?,
            relative_path: row.get(1)?,
            mime_type: mime,
            byte_size: row.get(3)?,
            width_px: row.get(4)?,
            height_px: row.get(5)?,
            source_kind: kind,
            last_accessed_at: row.get(7)?,
            created_at: row.get(8)?,
        },
        content_sha256: row.get(9)?,
        access_seq: row.get(10)?,
    })
}

pub fn get_artwork_row(conn: &Connection, cache_key: &str) -> AppResult<Option<ArtworkCacheDbRow>> {
    conn.query_row(
        r#"
        SELECT cache_key, relative_path, mime_type, byte_size, width_px, height_px,
               source_kind, last_accessed_at, created_at, content_sha256, access_seq
        FROM music_artwork_cache
        WHERE cache_key = ?1
        "#,
        params![cache_key],
        read_cache_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))
}

pub fn upsert_artwork_row(
    conn: &mut Connection,
    cache_key: &str,
    relative_path: &str,
    mime_type: MusicArtworkMimeType,
    byte_size: i64,
    width_px: i64,
    height_px: i64,
    source_kind: MusicArtworkSourceKind,
    content_sha256: &str,
) -> AppResult<ArtworkCacheDbRow> {
    let rel = validate_relative_cache_path(ARTWORK_ENTITY, "relativePath", relative_path)?;
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    let next_seq: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(access_seq), 0) + 1 FROM music_artwork_cache",
            [],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    let now = now_utc_iso();

    tx.execute(
        r#"
        INSERT INTO music_artwork_cache
            (cache_key, relative_path, mime_type, byte_size, width_px, height_px,
             source_kind, last_accessed_at, created_at, content_sha256, access_seq)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9, ?10)
        ON CONFLICT(cache_key) DO UPDATE SET
            relative_path = excluded.relative_path,
            mime_type = excluded.mime_type,
            byte_size = excluded.byte_size,
            width_px = excluded.width_px,
            height_px = excluded.height_px,
            last_accessed_at = excluded.last_accessed_at,
            content_sha256 = excluded.content_sha256,
            access_seq = excluded.access_seq
        "#,
        params![
            cache_key,
            rel,
            mime_type.as_str(),
            byte_size,
            width_px,
            height_px,
            source_kind.as_str(),
            now,
            content_sha256,
            next_seq
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;

    get_artwork_row(conn, cache_key)?.ok_or_else(|| AppError::not_found(ARTWORK_ENTITY, cache_key))
}

pub fn touch_artwork_lru(conn: &mut Connection, cache_key: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    let next_seq: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(access_seq), 0) + 1 FROM music_artwork_cache",
            [],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    let now = now_utc_iso();
    tx.execute(
        "UPDATE music_artwork_cache SET last_accessed_at = ?1, access_seq = ?2 WHERE cache_key = ?3",
        params![now, next_seq, cache_key],
    )
    .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    Ok(())
}

pub fn total_artwork_bytes(conn: &Connection) -> AppResult<u64> {
    let sum: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(byte_size), 0) FROM music_artwork_cache",
            [],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    Ok(sum.max(0) as u64)
}

pub fn list_all_artwork_rows(conn: &Connection) -> AppResult<Vec<ArtworkCacheDbRow>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT cache_key, relative_path, mime_type, byte_size, width_px, height_px,
                   source_kind, last_accessed_at, created_at, content_sha256, access_seq
            FROM music_artwork_cache
            ORDER BY access_seq ASC, last_accessed_at ASC, cache_key ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    let rows = stmt
        .query_map([], read_cache_row)
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))
}

pub fn delete_artwork_row(conn: &mut Connection, cache_key: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    tx.execute(
        "UPDATE music_tracks SET artwork_cache_key = NULL WHERE artwork_cache_key = ?1",
        params![cache_key],
    )
    .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    tx.execute(
        "UPDATE music_albums SET artwork_cache_key = NULL WHERE artwork_cache_key = ?1",
        params![cache_key],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicAlbum"))?;
    tx.execute(
        "UPDATE music_artists SET artwork_cache_key = NULL WHERE artwork_cache_key = ?1",
        params![cache_key],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicArtist"))?;
    tx.execute(
        "UPDATE music_sources SET artwork_cache_key = NULL WHERE artwork_cache_key = ?1",
        params![cache_key],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicSource"))?;
    tx.execute(
        "UPDATE music_playlists SET custom_artwork_cache_key = NULL WHERE custom_artwork_cache_key = ?1",
        params![cache_key],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicPlaylist"))?;
    tx.execute(
        "DELETE FROM music_artwork_cache WHERE cache_key = ?1",
        params![cache_key],
    )
    .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    Ok(())
}

pub fn list_pinned_playlist_artwork_keys(conn: &Connection) -> AppResult<HashSet<String>> {
    let mut stmt = conn
        .prepare(
            "SELECT DISTINCT custom_artwork_cache_key FROM music_playlists WHERE custom_artwork_cache_key IS NOT NULL",
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicPlaylist"))?;
    let keys = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|err| AppError::from_sqlite(err, "MusicPlaylist"))?
        .collect::<Result<HashSet<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, "MusicPlaylist"))?;
    Ok(keys)
}

pub fn set_playlist_artwork_key(
    conn: &mut Connection,
    playlist_id: &str,
    cache_key: Option<&str>,
) -> AppResult<()> {
    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE music_playlists SET custom_artwork_cache_key = ?1, updated_at = ?2 WHERE id = ?3",
            params![cache_key, now, playlist_id],
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicPlaylist"))?;
    if updated == 0 {
        return Err(AppError::not_found("MusicPlaylist", playlist_id));
    }
    Ok(())
}

pub fn clear_all_artwork_rows(conn: &mut Connection) -> AppResult<i64> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    tx.execute(
        "UPDATE music_tracks SET artwork_cache_key = NULL WHERE artwork_cache_key IS NOT NULL",
        [],
    )
    .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    tx.execute(
        "UPDATE music_albums SET artwork_cache_key = NULL WHERE artwork_cache_key IS NOT NULL",
        [],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicAlbum"))?;
    tx.execute(
        "UPDATE music_artists SET artwork_cache_key = NULL, artwork_source = NULL, artwork_attribution = NULL, artwork_source_url = NULL WHERE artwork_cache_key IS NOT NULL OR artwork_source IS NOT NULL",
        [],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicArtist"))?;
    tx.execute(
        "UPDATE music_sources SET artwork_cache_key = NULL WHERE artwork_cache_key IS NOT NULL",
        [],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicSource"))?;
    // Keep custom playlist covers pinned outside cache clearing / LRU eviction.
    let removed = tx
        .execute(
            "DELETE FROM music_artwork_cache WHERE cache_key NOT IN (SELECT custom_artwork_cache_key FROM music_playlists WHERE custom_artwork_cache_key IS NOT NULL)",
            [],
        )
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))? as i64;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    Ok(removed)
}

pub fn set_track_artwork_key(
    conn: &mut Connection,
    track_id: &str,
    cache_key: Option<&str>,
) -> AppResult<()> {
    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE music_tracks SET artwork_cache_key = ?1, updated_at = ?2 WHERE id = ?3",
            params![cache_key, now, track_id],
        )
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    if updated == 0 {
        return Err(AppError::not_found(TRACK_ENTITY, track_id));
    }
    Ok(())
}

pub fn set_album_artwork_key(
    conn: &mut Connection,
    album_id: &str,
    cache_key: Option<&str>,
) -> AppResult<()> {
    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE music_albums SET artwork_cache_key = ?1, updated_at = ?2 WHERE id = ?3",
            params![cache_key, now, album_id],
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicAlbum"))?;
    if updated == 0 {
        return Err(AppError::not_found("MusicAlbum", album_id));
    }
    Ok(())
}

pub fn set_artist_artwork_metadata(
    conn: &mut Connection,
    artist_id: &str,
    cache_key: Option<&str>,
    artwork_source: Option<&str>,
    artwork_attribution: Option<&str>,
    artwork_source_url: Option<&str>,
) -> AppResult<()> {
    let now = now_utc_iso();
    let updated = conn
        .execute(
            r#"
            UPDATE music_artists
            SET artwork_cache_key = ?1,
                artwork_source = ?2,
                artwork_attribution = ?3,
                artwork_source_url = ?4,
                updated_at = ?5
            WHERE id = ?6
            "#,
            params![
                cache_key,
                artwork_source,
                artwork_attribution,
                artwork_source_url,
                now,
                artist_id
            ],
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicArtist"))?;
    if updated == 0 {
        return Err(AppError::not_found("MusicArtist", artist_id));
    }
    Ok(())
}

pub fn list_tracks_for_artwork_backfill(
    conn: &Connection,
) -> AppResult<Vec<(String, String, Option<String>, Option<String>, Option<String>)>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT t.id, a.file_path, t.artwork_cache_key, t.album_id, al.artwork_cache_key
            FROM music_tracks t
            INNER JOIN music_file_assets a ON a.track_id = t.id AND a.is_primary = 1
            LEFT JOIN music_albums al ON al.id = t.album_id
            WHERE t.in_library = 1 AND t.file_status != 'missing'
            ORDER BY t.created_at ASC, t.id ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    let rows = stmt
        .query_map([], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))
}

pub fn set_source_artwork_key(
    conn: &mut Connection,
    source_id: &str,
    cache_key: Option<&str>,
) -> AppResult<()> {
    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE music_sources SET artwork_cache_key = ?1, updated_at = ?2 WHERE id = ?3",
            params![cache_key, now, source_id],
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicSource"))?;
    if updated == 0 {
        return Err(AppError::not_found("MusicSource", source_id));
    }
    Ok(())
}

pub fn get_track_album_artwork_state(
    conn: &Connection,
    track_id: &str,
) -> AppResult<(Option<String>, Option<String>, Option<String>)> {
    conn.query_row(
        r#"
        SELECT t.artwork_cache_key, t.album_id, al.artwork_cache_key
        FROM music_tracks t
        LEFT JOIN music_albums al ON al.id = t.album_id
        WHERE t.id = ?1
        "#,
        params![track_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?
    .ok_or_else(|| AppError::not_found(TRACK_ENTITY, track_id))
}

pub fn get_artwork_resolution_keys(
    conn: &Connection,
    track_id: &str,
) -> AppResult<ArtworkResolutionKeys> {
    conn.query_row(
        r#"
        SELECT t.artwork_cache_key, al.artwork_cache_key, s.artwork_cache_key
        FROM music_tracks t
        LEFT JOIN music_albums al ON al.id = t.album_id
        LEFT JOIN music_sources s ON s.id = t.source_id
        WHERE t.id = ?1
        "#,
        params![track_id],
        |r| {
            Ok(ArtworkResolutionKeys {
                track_key: r.get(0)?,
                album_key: r.get(1)?,
                source_key: r.get(2)?,
            })
        },
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?
    .ok_or_else(|| AppError::not_found(TRACK_ENTITY, track_id))
}

pub fn get_primary_asset_path(conn: &Connection, track_id: &str) -> AppResult<Option<String>> {
    conn.query_row(
        r#"
        SELECT file_path FROM music_file_assets
        WHERE track_id = ?1
        ORDER BY is_primary DESC, created_at ASC
        LIMIT 1
        "#,
        params![track_id],
        |r| r.get(0),
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, "MusicFileAsset"))
}

pub fn upsert_metadata_field(
    conn: &mut Connection,
    track_id: &str,
    field_name: &str,
    source: MusicMetadataSource,
    value_text: Option<&str>,
    synced: bool,
) -> AppResult<()> {
    let now = now_utc_iso();
    conn.execute(
        r#"
        INSERT INTO music_track_metadata_fields (track_id, field_name, source, value_text, synced, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(track_id, field_name) DO UPDATE SET
            source = excluded.source,
            value_text = excluded.value_text,
            synced = excluded.synced,
            updated_at = excluded.updated_at
        "#,
        params![
            track_id,
            field_name,
            source.as_str(),
            value_text,
            if synced { 1_i64 } else { 0_i64 },
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, "MusicTrackMetadataField"))?;
    Ok(())
}

pub fn list_unsynced_field_names(conn: &Connection, track_id: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn
        .prepare(
            "SELECT field_name FROM music_track_metadata_fields WHERE track_id = ?1 AND synced = 0 ORDER BY field_name ASC",
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicTrackMetadataField"))?;
    let rows = stmt
        .query_map(params![track_id], |r| r.get::<_, String>(0))
        .map_err(|err| AppError::from_sqlite(err, "MusicTrackMetadataField"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, "MusicTrackMetadataField"))
}
