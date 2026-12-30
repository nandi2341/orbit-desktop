use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Transaction};
use std::collections::{HashMap, HashSet};

use crate::error::{AppError, AppResult};
use crate::music_models::{
    AddMusicPlaylistEntryInput, CreateMusicFileAssetInput, CreateMusicPlaylistInput,
    CreateMusicTrackInput, MusicAlbumGroupingSource, MusicAlbumSummary, MusicArtistSummary, MusicArtworkCacheEntry,
    MusicArtworkMimeType, MusicArtworkSourceKind, MusicBrowseQuery, MusicEcoMode, MusicFileAsset,
    MusicFileStatus, MusicFolder, MusicFolderAvailability, MusicFormatStatus, MusicLayoutMode,
    MusicMetadataFieldInput, MusicMetadataSource, MusicPage, MusicPlaylistDetail,
    MusicPlaylistEntry, MusicPlaylistEntryAvailability, MusicPlaylistSummary, MusicSearchResults,
    MusicSettings, MusicSortDirection, MusicSourceRecord, MusicSourceStatus, MusicSourceType,
    MusicTrack, MusicTrackDetail, MusicTrackFilter, MusicTrackMetadataField, MusicTrackSortBy,
    MusicViewKey, MusicViewPreference, RegisterMusicFolderInput, RemoveMusicFolderSummary,
    UpdateMusicFolderInput, UpdateMusicPlaylistInput, UpdateMusicSettingsInput,
    UpdateMusicSourcePreferenceInput, UpdateMusicTrackInput, UpsertMusicArtworkCacheInput,
    UpsertMusicViewPreferenceInput,
};
use crate::validation::{
    build_fts5_prefix_query, escape_like_pattern, new_id, normalize_folder_or_file_path,
    normalize_optional_trimmed, normalize_pagination, normalize_text_limit, now_utc_iso,
    parse_and_normalize_timestamp, require_non_empty, validate_relative_cache_path, MAX_NAME_CHARS,
    MAX_SHORT_TEXT_CHARS, MAX_TITLE_CHARS,
};

const SOURCE_ENTITY: &str = "MusicSource";
const SETTINGS_ENTITY: &str = "MusicSettings";
const VIEW_PREF_ENTITY: &str = "MusicViewPreference";
const FOLDER_ENTITY: &str = "MusicFolder";
const ARTIST_ENTITY: &str = "MusicArtist";
const ALBUM_ENTITY: &str = "MusicAlbum";
const TRACK_ENTITY: &str = "MusicTrack";
const ASSET_ENTITY: &str = "MusicFileAsset";
const META_ENTITY: &str = "MusicTrackMetadataField";
const PLAYLIST_ENTITY: &str = "MusicPlaylist";
const PLAYLIST_ENTRY_ENTITY: &str = "MusicPlaylistEntry";
const ARTWORK_ENTITY: &str = "MusicArtworkCache";

const MAX_CROSSFADE_MS: i64 = 12_000;

fn map_enum_err<T>(res: Result<T, ()>, col: usize, label: &'static str) -> rusqlite::Result<T> {
    res.map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(col, rusqlite::types::Type::Text, label.into())
    })
}

fn ensure_source_exists(conn: &Connection, source_id: &str) -> AppResult<()> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM music_sources WHERE id = ?1",
            params![source_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, SOURCE_ENTITY))?;
    if exists.is_none() {
        return Err(AppError::not_found(SOURCE_ENTITY, source_id));
    }
    Ok(())
}

fn ensure_folder_exists(conn: &Connection, folder_id: &str) -> AppResult<()> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM music_folders WHERE id = ?1",
            params![folder_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    if exists.is_none() {
        return Err(AppError::not_found(FOLDER_ENTITY, folder_id));
    }
    Ok(())
}

fn ensure_track_exists(conn: &Connection, track_id: &str) -> AppResult<()> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM music_tracks WHERE id = ?1",
            params![track_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    if exists.is_none() {
        return Err(AppError::not_found(TRACK_ENTITY, track_id));
    }
    Ok(())
}

// --- Sources & Settings ---

pub fn list_sources(conn: &Connection) -> AppResult<Vec<MusicSourceRecord>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT s.id, s.source_type, s.display_name, s.enabled, s.status, s.last_error,
                   COALESCE(p.volume, 100), COALESCE(p.muted, 0), s.created_at, s.updated_at
            FROM music_sources s
            LEFT JOIN music_source_preferences p ON p.source_id = s.id
            ORDER BY CASE s.source_type
                WHEN 'local' THEN 0
                WHEN 'youtube_music' THEN 1
                WHEN 'windows_media' THEN 2
                ELSE 3
            END ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, SOURCE_ENTITY))?;

    let rows = stmt
        .query_map([], |row| {
            let src_type = map_enum_err(
                MusicSourceType::from_db(&row.get::<_, String>(1)?),
                1,
                "Invalid music source type",
            )?;
            let status = map_enum_err(
                MusicSourceStatus::from_db(&row.get::<_, String>(4)?),
                4,
                "Invalid music source status",
            )?;
            Ok(MusicSourceRecord {
                id: row.get(0)?,
                source_type: src_type,
                display_name: row.get(2)?,
                enabled: row.get::<_, i64>(3)? != 0,
                status,
                last_error: row.get(5)?,
                volume: row.get(6)?,
                muted: row.get::<_, i64>(7)? != 0,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, SOURCE_ENTITY))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|err| AppError::from_sqlite(err, SOURCE_ENTITY))?);
    }
    Ok(out)
}

pub fn update_source_preference(
    conn: &mut Connection,
    source_id: &str,
    input: UpdateMusicSourcePreferenceInput,
) -> AppResult<MusicSourceRecord> {
    let source_id = require_non_empty(SOURCE_ENTITY, "sourceId", source_id, MAX_NAME_CHARS)?;
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, SOURCE_ENTITY))?;
    ensure_source_exists(&tx, &source_id)?;

    let (existing_vol, existing_muted): (i64, bool) = tx
        .query_row(
            "SELECT volume, muted FROM music_source_preferences WHERE source_id = ?1",
            params![source_id],
            |r| Ok((r.get(0)?, r.get::<_, i64>(1)? != 0)),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, SOURCE_ENTITY))?
        .unwrap_or((100, false));

    let volume = input.volume.unwrap_or(existing_vol);
    if !(0..=100).contains(&volume) {
        return Err(AppError::validation(
            SOURCE_ENTITY,
            "volume",
            "Source volume must be between 0 and 100.",
        ));
    }
    let muted = input.muted.unwrap_or(existing_muted);
    let now = now_utc_iso();

    tx.execute(
        r#"
        INSERT INTO music_source_preferences (source_id, volume, muted, updated_at)
        VALUES (?1, ?2, ?3, ?4)
        ON CONFLICT(source_id) DO UPDATE SET
            volume = excluded.volume,
            muted = excluded.muted,
            updated_at = excluded.updated_at
        "#,
        params![source_id, volume, i64::from(muted), now],
    )
    .map_err(|err| AppError::from_sqlite(err, SOURCE_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, SOURCE_ENTITY))?;

    list_sources(conn)?
        .into_iter()
        .find(|s| s.id == source_id)
        .ok_or_else(|| AppError::not_found(SOURCE_ENTITY, &source_id))
}

pub fn get_music_settings(conn: &Connection) -> AppResult<MusicSettings> {
    conn.query_row(
        r#"
        SELECT active_source_id, eco_mode, crossfade_enabled, crossfade_duration_ms,
               watcher_enabled, windows_media_enabled, output_device_id, library_view_mode, updated_at
        FROM music_settings WHERE id = 1
        "#,
        [],
        |row| {
            let eco = map_enum_err(
                MusicEcoMode::from_db(&row.get::<_, String>(1)?),
                1,
                "Invalid eco mode",
            )?;
            let view = map_enum_err(
                MusicLayoutMode::from_db(&row.get::<_, String>(7)?),
                7,
                "Invalid library view mode",
            )?;
            Ok(MusicSettings {
                active_source_id: row.get(0)?,
                eco_mode: eco,
                crossfade_enabled: row.get::<_, i64>(2)? != 0,
                crossfade_duration_ms: row.get(3)?,
                watcher_enabled: row.get::<_, i64>(4)? != 0,
                windows_media_enabled: row.get::<_, i64>(5)? != 0,
                output_device_id: row.get(6)?,
                library_view_mode: view,
                updated_at: row.get(8)?,
            })
        },
    )
    .map_err(|err| AppError::from_sqlite(err, SETTINGS_ENTITY))
}

pub fn update_music_settings(
    conn: &mut Connection,
    input: UpdateMusicSettingsInput,
) -> AppResult<MusicSettings> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, SETTINGS_ENTITY))?;

    let existing = get_music_settings(&tx)?;
    let active_source_id = match input.active_source_id {
        Some(raw) => {
            let id = require_non_empty(SETTINGS_ENTITY, "activeSourceId", &raw, MAX_NAME_CHARS)?;
            ensure_source_exists(&tx, &id)?;
            id
        }
        None => existing.active_source_id,
    };
    let crossfade_duration_ms = input
        .crossfade_duration_ms
        .unwrap_or(existing.crossfade_duration_ms);
    if !(0..=MAX_CROSSFADE_MS).contains(&crossfade_duration_ms) {
        return Err(AppError::validation(
            SETTINGS_ENTITY,
            "crossfadeDurationMs",
            format!("Crossfade duration must be between 0 and {MAX_CROSSFADE_MS} ms."),
        ));
    }
    let output_device_id = match input.output_device_id {
        None => existing.output_device_id,
        Some(val) => normalize_optional_trimmed(
            SETTINGS_ENTITY,
            "outputDeviceId",
            val,
            MAX_SHORT_TEXT_CHARS,
        )?,
    };
    let eco_mode = input.eco_mode.unwrap_or(existing.eco_mode);
    let crossfade_enabled = input.crossfade_enabled.unwrap_or(existing.crossfade_enabled);
    let watcher_enabled = input.watcher_enabled.unwrap_or(existing.watcher_enabled);
    let windows_media_enabled = input
        .windows_media_enabled
        .unwrap_or(existing.windows_media_enabled);
    let library_view_mode = input.library_view_mode.unwrap_or(existing.library_view_mode);
    let now = now_utc_iso();

    tx.execute(
        r#"
        UPDATE music_settings
        SET active_source_id = ?1, eco_mode = ?2, crossfade_enabled = ?3,
            crossfade_duration_ms = ?4, watcher_enabled = ?5, windows_media_enabled = ?6,
            output_device_id = ?7, library_view_mode = ?8, updated_at = ?9
        WHERE id = 1
        "#,
        params![
            active_source_id,
            eco_mode.as_str(),
            i64::from(crossfade_enabled),
            crossfade_duration_ms,
            i64::from(watcher_enabled),
            i64::from(windows_media_enabled),
            output_device_id,
            library_view_mode.as_str(),
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, SETTINGS_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, SETTINGS_ENTITY))?;

    get_music_settings(conn)
}

pub fn list_view_preferences(conn: &Connection) -> AppResult<Vec<MusicViewPreference>> {
    let mut stmt = conn
        .prepare(
            "SELECT view_key, sort_by, sort_dir, layout_mode, updated_at FROM music_view_preferences ORDER BY view_key ASC",
        )
        .map_err(|err| AppError::from_sqlite(err, VIEW_PREF_ENTITY))?;
    let rows = stmt
        .query_map([], |row| {
            let view_key = map_enum_err(
                MusicViewKey::from_db(&row.get::<_, String>(0)?),
                0,
                "Invalid music view key",
            )?;
            let sort_dir = map_enum_err(
                MusicSortDirection::from_db(&row.get::<_, String>(2)?),
                2,
                "Invalid sort direction",
            )?;
            let layout_mode = map_enum_err(
                MusicLayoutMode::from_db(&row.get::<_, String>(3)?),
                3,
                "Invalid layout mode",
            )?;
            Ok(MusicViewPreference {
                view_key,
                sort_by: row.get(1)?,
                sort_dir,
                layout_mode,
                updated_at: row.get(4)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, VIEW_PREF_ENTITY))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|err| AppError::from_sqlite(err, VIEW_PREF_ENTITY))?);
    }
    Ok(out)
}

pub fn upsert_view_preference(
    conn: &mut Connection,
    input: UpsertMusicViewPreferenceInput,
) -> AppResult<MusicViewPreference> {
    let sort_by = require_non_empty(VIEW_PREF_ENTITY, "sortBy", &input.sort_by, 64)?;
    let now = now_utc_iso();
    conn.execute(
        r#"
        INSERT INTO music_view_preferences (view_key, sort_by, sort_dir, layout_mode, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5)
        ON CONFLICT(view_key) DO UPDATE SET
            sort_by = excluded.sort_by,
            sort_dir = excluded.sort_dir,
            layout_mode = excluded.layout_mode,
            updated_at = excluded.updated_at
        "#,
        params![
            input.view_key.as_str(),
            sort_by,
            input.sort_dir.as_str(),
            input.layout_mode.as_str(),
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, VIEW_PREF_ENTITY))?;

    Ok(MusicViewPreference {
        view_key: input.view_key,
        sort_by,
        sort_dir: input.sort_dir,
        layout_mode: input.layout_mode,
        updated_at: now,
    })
}

// --- Folders ---

fn read_folder_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<MusicFolder> {
    let availability = map_enum_err(
        MusicFolderAvailability::from_db(&row.get::<_, String>(4)?),
        4,
        "Invalid folder availability",
    )?;
    Ok(MusicFolder {
        id: row.get(0)?,
        path: row.get(1)?,
        label: row.get(2)?,
        enabled: row.get::<_, i64>(3)? != 0,
        availability,
        last_scanned_at: row.get(5)?,
        track_count: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

pub fn list_folders(conn: &Connection) -> AppResult<Vec<MusicFolder>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT f.id, f.path, f.label, f.enabled, f.availability, f.last_scanned_at,
                   (SELECT COUNT(*) FROM music_tracks t WHERE t.folder_id = f.id AND t.in_library = 1),
                   f.created_at, f.updated_at
            FROM music_folders f
            ORDER BY LOWER(f.label) ASC, f.id ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    let rows = stmt
        .query_map([], read_folder_row)
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?);
    }
    Ok(out)
}

pub fn get_folder(conn: &Connection, id: &str) -> AppResult<Option<MusicFolder>> {
    conn.query_row(
        r#"
        SELECT f.id, f.path, f.label, f.enabled, f.availability, f.last_scanned_at,
               (SELECT COUNT(*) FROM music_tracks t WHERE t.folder_id = f.id AND t.in_library = 1),
               f.created_at, f.updated_at
        FROM music_folders f WHERE f.id = ?1
        "#,
        params![id],
        read_folder_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))
}

pub fn register_folder(
    conn: &mut Connection,
    input: RegisterMusicFolderInput,
) -> AppResult<MusicFolder> {
    let (display_path, normalized_path) =
        normalize_folder_or_file_path(FOLDER_ENTITY, "path", &input.path)?;
    let default_label = display_path
        .rsplit(['\\', '/'])
        .find(|seg| !seg.is_empty())
        .unwrap_or(&display_path);
    let label = match input.label {
        Some(raw) => require_non_empty(FOLDER_ENTITY, "label", &raw, MAX_NAME_CHARS)?,
        None => require_non_empty(FOLDER_ENTITY, "label", default_label, MAX_NAME_CHARS)?,
    };
    let enabled = input.enabled.unwrap_or(true);
    let id = new_id("mfld");
    let now = now_utc_iso();

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    let dup: Option<String> = tx
        .query_row(
            "SELECT id FROM music_folders WHERE normalized_path = ?1",
            params![normalized_path],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    if dup.is_some() {
        return Err(AppError::conflict(
            FOLDER_ENTITY,
            "This folder is already registered in the Music Library.",
            None,
        ));
    }

    tx.execute(
        r#"
        INSERT INTO music_folders
            (id, path, normalized_path, label, enabled, availability, last_scanned_at, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, 'ready', NULL, ?6, ?7)
        "#,
        params![id, display_path, normalized_path, label, i64::from(enabled), now, now],
    )
    .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    get_folder(conn, &id)?.ok_or_else(|| AppError::not_found(FOLDER_ENTITY, &id))
}

pub fn update_folder(
    conn: &mut Connection,
    id: &str,
    input: UpdateMusicFolderInput,
) -> AppResult<MusicFolder> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    let existing = get_folder(&tx, id)?.ok_or_else(|| AppError::not_found(FOLDER_ENTITY, id))?;

    let label = match input.label {
        Some(raw) => require_non_empty(FOLDER_ENTITY, "label", &raw, MAX_NAME_CHARS)?,
        None => existing.label,
    };
    let enabled = input.enabled.unwrap_or(existing.enabled);
    let availability = input.availability.unwrap_or(existing.availability);
    let last_scanned_at = match input.last_scanned_at {
        None => existing.last_scanned_at,
        Some(None) => None,
        Some(Some(raw)) => Some(parse_and_normalize_timestamp(
            FOLDER_ENTITY,
            "lastScannedAt",
            &raw,
        )?),
    };
    let now = now_utc_iso();

    tx.execute(
        r#"
        UPDATE music_folders
        SET label = ?1, enabled = ?2, availability = ?3, last_scanned_at = ?4, updated_at = ?5
        WHERE id = ?6
        "#,
        params![
            label,
            i64::from(enabled),
            availability.as_str(),
            last_scanned_at,
            now,
            id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    get_folder(conn, id)?.ok_or_else(|| AppError::not_found(FOLDER_ENTITY, id))
}

/// Removes a registered folder from the DB without touching files on disk.
/// Tracks from the folder leave the library (`in_library = 0`, `folder_id = NULL`, `file_status = 'unavailable'`),
/// and referencing playlist entries are preserved as `unavailable` references (Decisions #51, #56).
pub fn remove_folder(conn: &mut Connection, id: &str) -> AppResult<RemoveMusicFolderSummary> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    ensure_folder_exists(&tx, id)?;

    let now = now_utc_iso();
    let updated_playlist_entry_count = tx
        .execute(
            r#"
            UPDATE music_playlist_entries
            SET availability = 'unavailable'
            WHERE track_id IN (SELECT id FROM music_tracks WHERE folder_id = ?1)
            "#,
            params![id],
        )
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?
        as i64;

    let affected_track_count = tx
        .execute(
            r#"
            UPDATE music_tracks
            SET folder_id = NULL, in_library = 0, file_status = 'unavailable', updated_at = ?2
            WHERE folder_id = ?1
            "#,
            params![id, now],
        )
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))? as i64;

    tx.execute(
        "UPDATE music_file_assets SET folder_id = NULL, status = 'unavailable', updated_at = ?2 WHERE folder_id = ?1",
        params![id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;

    tx.execute("DELETE FROM music_folders WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    Ok(RemoveMusicFolderSummary {
        removed_folder_id: id.to_string(),
        affected_track_count,
        updated_playlist_entry_count,
    })
}

// --- Artists & Albums helpers ---

pub(crate) fn resolve_or_create_artist(
    tx: &Transaction<'_>,
    artist_name: &str,
    now: &str,
) -> AppResult<Option<String>> {
    let trimmed = artist_name.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let normalized = trimmed.to_lowercase();
    if let Some(id) = tx
        .query_row(
            "SELECT id FROM music_artists WHERE normalized_name = ?1",
            params![normalized],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ARTIST_ENTITY))?
    {
        return Ok(Some(id));
    }

    let id = new_id("mart");
    tx.execute(
        r#"
        INSERT INTO music_artists (id, name, normalized_name, artwork_cache_key, created_at, updated_at)
        VALUES (?1, ?2, ?3, NULL, ?4, ?5)
        "#,
        params![id, trimmed, normalized, now, now],
    )
    .map_err(|err| AppError::from_sqlite(err, ARTIST_ENTITY))?;
    Ok(Some(id))
}

pub(crate) fn resolve_or_create_album(
    tx: &Transaction<'_>,
    album_title: &str,
    artist_id: Option<&str>,
    album_artist: Option<&str>,
    year: Option<i64>,
    grouping_source: MusicAlbumGroupingSource,
    folder_key: Option<&str>,
    now: &str,
) -> AppResult<Option<String>> {
    let trimmed = album_title.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let normalized = trimmed.to_lowercase();

    // Group by metadata (normalized title + album_artist/artist_id) first,
    // never merging distinct albums solely because they share a folder (Decision #68).
    let existing: Option<String> = match grouping_source {
        MusicAlbumGroupingSource::Folder if folder_key.is_some() => tx
            .query_row(
                "SELECT id FROM music_albums WHERE normalized_title = ?1 AND folder_key = ?2 LIMIT 1",
                params![normalized, folder_key],
                |r| r.get(0),
            )
            .optional()
            .map_err(|err| AppError::from_sqlite(err, ALBUM_ENTITY))?,
        _ => tx
            .query_row(
                r#"
                SELECT id FROM music_albums
                WHERE normalized_title = ?1
                  AND COALESCE(LOWER(album_artist), '') = COALESCE(LOWER(?2), '')
                LIMIT 1
                "#,
                params![normalized, album_artist],
                |r| r.get(0),
            )
            .optional()
            .map_err(|err| AppError::from_sqlite(err, ALBUM_ENTITY))?,
    };

    if let Some(id) = existing {
        return Ok(Some(id));
    }

    let id = new_id("malb");
    tx.execute(
        r#"
        INSERT INTO music_albums
            (id, title, normalized_title, artist_id, album_artist, year, grouping_source, folder_key, artwork_cache_key, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, ?9, ?10)
        "#,
        params![
            id,
            trimmed,
            normalized,
            artist_id,
            album_artist,
            year,
            grouping_source.as_str(),
            folder_key,
            now,
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ALBUM_ENTITY))?;
    Ok(Some(id))
}

pub fn list_artists(
    conn: &Connection,
    query: Option<MusicBrowseQuery>,
) -> AppResult<MusicPage<MusicArtistSummary>> {
    let q = query.unwrap_or_default();
    let (limit, offset) = normalize_pagination(q.limit, q.offset);

    let mut clauses = Vec::new();
    let mut binds: Vec<Value> = Vec::new();
    if let Some(search) = q.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        clauses.push("LOWER(a.name) LIKE LOWER(?) ESCAPE '\\'".to_string());
        binds.push(Value::Text(escape_like_pattern(search)));
    }
    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let count_sql = format!("SELECT COUNT(*) FROM music_artists a {where_sql}");
    let total: i64 = conn
        .query_row(&count_sql, params_from_iter(binds.iter()), |r| r.get(0))
        .map_err(|err| AppError::from_sqlite(err, ARTIST_ENTITY))?;

    let mut page_binds = binds;
    page_binds.push(Value::Integer(limit));
    page_binds.push(Value::Integer(offset));

    let sql = format!(
        r#"
        SELECT a.id, a.name, a.artwork_cache_key,
               a.artwork_source, a.artwork_attribution, a.artwork_source_url,
               (SELECT COUNT(*) FROM music_tracks t WHERE t.artist_id = a.id AND t.in_library = 1),
               (SELECT COUNT(*) FROM music_albums al WHERE al.artist_id = a.id),
               a.created_at, a.updated_at
        FROM music_artists a
        {where_sql}
        ORDER BY a.normalized_name ASC, a.id ASC
        LIMIT ? OFFSET ?
        "#
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, ARTIST_ENTITY))?;
    let rows = stmt
        .query_map(params_from_iter(page_binds.iter()), |row| {
            Ok(MusicArtistSummary {
                id: row.get(0)?,
                name: row.get(1)?,
                artwork_cache_key: row.get(2)?,
                artwork_source: row.get(3)?,
                artwork_attribution: row.get(4)?,
                artwork_source_url: row.get(5)?,
                track_count: row.get(6)?,
                album_count: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, ARTIST_ENTITY))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| AppError::from_sqlite(err, ARTIST_ENTITY))?);
    }
    let has_more = offset + (items.len() as i64) < total;
    Ok(MusicPage {
        items,
        total,
        limit,
        offset,
        has_more,
    })
}

pub fn list_albums(
    conn: &Connection,
    query: Option<MusicBrowseQuery>,
) -> AppResult<MusicPage<MusicAlbumSummary>> {
    let q = query.unwrap_or_default();
    let (limit, offset) = normalize_pagination(q.limit, q.offset);

    let mut clauses = Vec::new();
    let mut binds: Vec<Value> = Vec::new();
    if let Some(artist_id) = q.artist_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        clauses.push("al.artist_id = ?".to_string());
        binds.push(Value::Text(artist_id.to_string()));
    }
    if let Some(search) = q.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        clauses.push(
            "(LOWER(al.title) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(al.album_artist, '')) LIKE LOWER(?) ESCAPE '\\')"
                .to_string(),
        );
        let pat = escape_like_pattern(search);
        binds.push(Value::Text(pat.clone()));
        binds.push(Value::Text(pat));
    }
    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let count_sql = format!("SELECT COUNT(*) FROM music_albums al {where_sql}");
    let total: i64 = conn
        .query_row(&count_sql, params_from_iter(binds.iter()), |r| r.get(0))
        .map_err(|err| AppError::from_sqlite(err, ALBUM_ENTITY))?;

    let mut page_binds = binds;
    page_binds.push(Value::Integer(limit));
    page_binds.push(Value::Integer(offset));

    let sql = format!(
        r#"
        SELECT al.id, al.title, al.artist_id, al.album_artist, al.year,
               al.grouping_source, al.artwork_cache_key,
               (SELECT COUNT(*) FROM music_tracks t WHERE t.album_id = al.id AND t.in_library = 1),
               al.created_at, al.updated_at
        FROM music_albums al
        {where_sql}
        ORDER BY al.normalized_title ASC, al.id ASC
        LIMIT ? OFFSET ?
        "#
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, ALBUM_ENTITY))?;
    let rows = stmt
        .query_map(params_from_iter(page_binds.iter()), |row| {
            let grouping = map_enum_err(
                MusicAlbumGroupingSource::from_db(&row.get::<_, String>(5)?),
                5,
                "Invalid album grouping source",
            )?;
            Ok(MusicAlbumSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                artist_id: row.get(2)?,
                album_artist: row.get(3)?,
                year: row.get(4)?,
                grouping_source: grouping,
                artwork_cache_key: row.get(6)?,
                track_count: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, ALBUM_ENTITY))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| AppError::from_sqlite(err, ALBUM_ENTITY))?);
    }
    let has_more = offset + (items.len() as i64) < total;
    Ok(MusicPage {
        items,
        total,
        limit,
        offset,
        has_more,
    })
}

// --- Tracks, Assets, Provenance & Favorites ---

fn validate_optional_year(year: Option<i64>) -> AppResult<Option<i64>> {
    if let Some(y) = year {
        if !(1000..=9999).contains(&y) {
            return Err(AppError::validation(
                TRACK_ENTITY,
                "year",
                "Track year must be between 1000 and 9999.",
            ));
        }
    }
    Ok(year)
}

fn validate_optional_non_negative(field: &str, value: Option<i64>) -> AppResult<Option<i64>> {
    if let Some(v) = value {
        if v < 0 {
            return Err(AppError::validation(
                TRACK_ENTITY,
                field,
                format!("Track {field} must be non-negative."),
            ));
        }
    }
    Ok(value)
}

fn upsert_metadata_fields(
    tx: &Transaction<'_>,
    track_id: &str,
    fields: &[MusicMetadataFieldInput],
    now: &str,
) -> AppResult<()> {
    let mut stmt = tx
        .prepare_cached(
            r#"
            INSERT INTO music_track_metadata_fields (track_id, field_name, source, value_text, synced, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            ON CONFLICT(track_id, field_name) DO UPDATE SET
                source = excluded.source,
                value_text = excluded.value_text,
                synced = excluded.synced,
                updated_at = excluded.updated_at
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, META_ENTITY))?;

    for f in fields {
        let field_name = require_non_empty(META_ENTITY, "fieldName", &f.field_name, 64)?;
        let value_text = match &f.value_text {
            Some(v) => Some(normalize_text_limit(
                META_ENTITY,
                "valueText",
                v,
                MAX_SHORT_TEXT_CHARS,
            )?),
            None => None,
        };
        let synced = f.synced.unwrap_or(true);
        stmt.execute(params![
            track_id,
            field_name,
            f.source.as_str(),
            value_text,
            i64::from(synced),
            now
        ])
        .map_err(|err| AppError::from_sqlite(err, META_ENTITY))?;
    }
    Ok(())
}

fn insert_file_asset(
    tx: &Transaction<'_>,
    track_id: &str,
    input: CreateMusicFileAssetInput,
    now: &str,
) -> AppResult<String> {
    if let Some(folder_id) = input.folder_id.as_deref() {
        ensure_folder_exists(tx, folder_id)?;
    }
    let (display_path, normalized_path) =
        normalize_folder_or_file_path(ASSET_ENTITY, "filePath", &input.file_path)?;
    let size = input.file_size_bytes.unwrap_or(0);
    if size < 0 {
        return Err(AppError::validation(
            ASSET_ENTITY,
            "fileSizeBytes",
            "File size must be non-negative.",
        ));
    }
    if let Some(sr) = input.sample_rate_hz {
        if sr <= 0 {
            return Err(AppError::validation(
                ASSET_ENTITY,
                "sampleRateHz",
                "Sample rate must be positive.",
            ));
        }
    }
    if let Some(ch) = input.channels {
        if ch <= 0 {
            return Err(AppError::validation(
                ASSET_ENTITY,
                "channels",
                "Channel count must be positive.",
            ));
        }
    }
    let id = new_id("mast");
    let status = input.status.unwrap_or(MusicFileStatus::Ready);
    let is_primary = input.is_primary.unwrap_or(true);

    tx.execute(
        r#"
        INSERT INTO music_file_assets
            (id, track_id, folder_id, file_path, normalized_path, file_size_bytes, modified_at_ms,
             content_hash_sha256, format_container, codec, bitrate_kbps, sample_rate_hz, channels,
             is_primary, status, last_verified_at, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, NULL, ?16, ?17)
        "#,
        params![
            id,
            track_id,
            input.folder_id,
            display_path,
            normalized_path,
            size,
            input.modified_at_ms,
            input.content_hash_sha256,
            input.format_container,
            input.codec,
            input.bitrate_kbps,
            input.sample_rate_hz,
            input.channels,
            i64::from(is_primary),
            status.as_str(),
            now,
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    Ok(id)
}

fn read_track_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<MusicTrack> {
    let format_status = map_enum_err(
        MusicFormatStatus::from_db(&row.get::<_, String>(15)?),
        15,
        "Invalid format status",
    )?;
    let file_status = map_enum_err(
        MusicFileStatus::from_db(&row.get::<_, String>(16)?),
        16,
        "Invalid file status",
    )?;
    Ok(MusicTrack {
        id: row.get(0)?,
        source_id: row.get(1)?,
        folder_id: row.get(2)?,
        title: row.get(3)?,
        artist_id: row.get(4)?,
        artist_name: row.get(5)?,
        album_id: row.get(6)?,
        album_title: row.get(7)?,
        album_artist: row.get(8)?,
        genre: row.get(9)?,
        track_number: row.get(10)?,
        disc_number: row.get(11)?,
        year: row.get(12)?,
        duration_ms: row.get(13)?,
        format_container: row.get(14)?,
        codec: row.get(17)?,
        format_status,
        file_status,
        in_library: row.get::<_, i64>(18)? != 0,
        is_favorite: row.get::<_, i64>(19)? != 0,
        artwork_cache_key: row.get(20)?,
        last_error: row.get(21)?,
        created_at: row.get(22)?,
        updated_at: row.get(23)?,
    })
}

const TRACK_SELECT_COLUMNS: &str = r#"
    t.id, t.source_id, t.folder_id, t.title, t.artist_id, t.artist_name,
    t.album_id, t.album_title, t.album_artist, t.genre, t.track_number,
    t.disc_number, t.year, t.duration_ms, t.format_container,
    t.format_status, t.file_status, t.codec, t.in_library,
    CASE WHEN fav.track_id IS NOT NULL THEN 1 ELSE 0 END,
    t.artwork_cache_key, t.last_error, t.created_at, t.updated_at
"#;

pub fn list_tracks(
    conn: &Connection,
    filter: Option<MusicTrackFilter>,
) -> AppResult<MusicPage<MusicTrack>> {
    let f = filter.unwrap_or_default();
    let (limit, offset) = normalize_pagination(f.limit, f.offset);

    let mut clauses = Vec::new();
    let mut binds: Vec<Value> = Vec::new();

    if let Some(source_id) = f.source_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        clauses.push("t.source_id = ?".to_string());
        binds.push(Value::Text(source_id.to_string()));
    } else {
        // Keep external YouTube Music tracks strictly isolated from local library listings.
        clauses.push("t.source_id != 'youtube_music'".to_string());
    }
    if let Some(folder_opt) = f.folder_id {
        match folder_opt {
            Some(fid) => {
                clauses.push("t.folder_id = ?".to_string());
                binds.push(Value::Text(fid));
            }
            None => clauses.push("t.folder_id IS NULL".to_string()),
        }
    }
    if let Some(artist_id) = f.artist_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        clauses.push("t.artist_id = ?".to_string());
        binds.push(Value::Text(artist_id.to_string()));
    }
    if let Some(album_id) = f.album_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        clauses.push("t.album_id = ?".to_string());
        binds.push(Value::Text(album_id.to_string()));
    }
    if let Some(fav) = f.favorite {
        clauses.push(if fav {
            "fav.track_id IS NOT NULL".to_string()
        } else {
            "fav.track_id IS NULL".to_string()
        });
    }
    if let Some(in_lib) = f.in_library {
        clauses.push("t.in_library = ?".to_string());
        binds.push(Value::Integer(i64::from(in_lib)));
    }
    if let Some(fs) = f.file_status {
        clauses.push("t.file_status = ?".to_string());
        binds.push(Value::Text(fs.as_str().to_string()));
    }
    if let Some(fmt_s) = f.format_status {
        clauses.push("t.format_status = ?".to_string());
        binds.push(Value::Text(fmt_s.as_str().to_string()));
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let dir_sql = match f.sort_dir.unwrap_or(MusicSortDirection::Asc) {
        MusicSortDirection::Asc => "ASC",
        MusicSortDirection::Desc => "DESC",
    };
    // Decision #97: Default track sorting is Title A–Z.
    let order_sql = match f.sort_by.unwrap_or(MusicTrackSortBy::Title) {
        MusicTrackSortBy::Title => format!("t.title COLLATE NOCASE {dir_sql}, t.id ASC"),
        MusicTrackSortBy::Artist => {
            format!("t.artist_name COLLATE NOCASE {dir_sql}, t.title COLLATE NOCASE ASC, t.id ASC")
        }
        MusicTrackSortBy::Album => {
            format!("t.album_title COLLATE NOCASE {dir_sql}, COALESCE(t.disc_number, 0) ASC, COALESCE(t.track_number, 0) ASC, t.id ASC")
        }
        MusicTrackSortBy::Duration => format!("COALESCE(t.duration_ms, 0) {dir_sql}, t.id ASC"),
        MusicTrackSortBy::Year => format!("COALESCE(t.year, 0) {dir_sql}, t.title COLLATE NOCASE ASC"),
        MusicTrackSortBy::CreatedAt => format!("t.created_at {dir_sql}, t.id ASC"),
    };

    let count_sql = format!(
        "SELECT COUNT(*) FROM music_tracks t LEFT JOIN music_favorites fav ON fav.track_id = t.id {where_sql}"
    );
    let total: i64 = conn
        .query_row(&count_sql, params_from_iter(binds.iter()), |r| r.get(0))
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    let mut page_binds = binds;
    page_binds.push(Value::Integer(limit));
    page_binds.push(Value::Integer(offset));

    let sql = format!(
        r#"
        SELECT {TRACK_SELECT_COLUMNS}
        FROM music_tracks t
        LEFT JOIN music_favorites fav ON fav.track_id = t.id
        {where_sql}
        ORDER BY {order_sql}
        LIMIT ? OFFSET ?
        "#
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    let rows = stmt
        .query_map(params_from_iter(page_binds.iter()), read_track_row)
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?);
    }
    let has_more = offset + (items.len() as i64) < total;
    Ok(MusicPage {
        items,
        total,
        limit,
        offset,
        has_more,
    })
}

pub fn get_track_detail(conn: &Connection, id: &str) -> AppResult<Option<MusicTrackDetail>> {
    let sql = format!(
        r#"
        SELECT {TRACK_SELECT_COLUMNS}
        FROM music_tracks t
        LEFT JOIN music_favorites fav ON fav.track_id = t.id
        WHERE t.id = ?1
        "#
    );
    let Some(track) = conn
        .query_row(&sql, params![id], read_track_row)
        .optional()
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?
    else {
        return Ok(None);
    };

    let mut asset_stmt = conn
        .prepare(
            r#"
            SELECT id, track_id, folder_id, file_path, file_size_bytes, modified_at_ms,
                   content_hash_sha256, format_container, codec, bitrate_kbps, sample_rate_hz,
                   channels, is_primary, status, last_verified_at, created_at, updated_at
            FROM music_file_assets
            WHERE track_id = ?1
            ORDER BY is_primary DESC, created_at ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    let asset_rows = asset_stmt
        .query_map(params![id], |row| {
            let status = map_enum_err(
                MusicFileStatus::from_db(&row.get::<_, String>(13)?),
                13,
                "Invalid asset status",
            )?;
            Ok(MusicFileAsset {
                id: row.get(0)?,
                track_id: row.get(1)?,
                folder_id: row.get(2)?,
                file_path: row.get(3)?,
                file_size_bytes: row.get(4)?,
                modified_at_ms: row.get(5)?,
                content_hash_sha256: row.get(6)?,
                format_container: row.get(7)?,
                codec: row.get(8)?,
                bitrate_kbps: row.get(9)?,
                sample_rate_hz: row.get(10)?,
                channels: row.get(11)?,
                is_primary: row.get::<_, i64>(12)? != 0,
                status,
                last_verified_at: row.get(14)?,
                created_at: row.get(15)?,
                updated_at: row.get(16)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?;
    let mut assets = Vec::new();
    for row in asset_rows {
        assets.push(row.map_err(|err| AppError::from_sqlite(err, ASSET_ENTITY))?);
    }

    let mut meta_stmt = conn
        .prepare(
            r#"
            SELECT track_id, field_name, source, value_text, synced, updated_at
            FROM music_track_metadata_fields
            WHERE track_id = ?1
            ORDER BY field_name ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, META_ENTITY))?;
    let meta_rows = meta_stmt
        .query_map(params![id], |row| {
            let source = map_enum_err(
                MusicMetadataSource::from_db(&row.get::<_, String>(2)?),
                2,
                "Invalid metadata source",
            )?;
            Ok(MusicTrackMetadataField {
                track_id: row.get(0)?,
                field_name: row.get(1)?,
                source,
                value_text: row.get(3)?,
                synced: row.get::<_, i64>(4)? != 0,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, META_ENTITY))?;
    let mut metadata_fields = Vec::new();
    for row in meta_rows {
        metadata_fields.push(row.map_err(|err| AppError::from_sqlite(err, META_ENTITY))?);
    }

    Ok(Some(MusicTrackDetail {
        track,
        assets,
        metadata_fields,
    }))
}

pub fn create_track(
    conn: &mut Connection,
    input: CreateMusicTrackInput,
) -> AppResult<MusicTrackDetail> {
    let source_id = match input.source_id {
        Some(raw) => require_non_empty(TRACK_ENTITY, "sourceId", &raw, MAX_NAME_CHARS)?,
        None => "local".to_string(),
    };
    let title = require_non_empty(TRACK_ENTITY, "title", &input.title, MAX_TITLE_CHARS)?;
    let artist_name = normalize_text_limit(
        TRACK_ENTITY,
        "artistName",
        input.artist_name.as_deref().unwrap_or("").trim(),
        MAX_TITLE_CHARS,
    )?;
    let album_title = normalize_text_limit(
        TRACK_ENTITY,
        "albumTitle",
        input.album_title.as_deref().unwrap_or("").trim(),
        MAX_TITLE_CHARS,
    )?;
    let album_artist =
        normalize_optional_trimmed(TRACK_ENTITY, "albumArtist", input.album_artist, MAX_TITLE_CHARS)?;
    let genre = normalize_optional_trimmed(TRACK_ENTITY, "genre", input.genre, MAX_NAME_CHARS)?;
    let track_number = validate_optional_non_negative("trackNumber", input.track_number)?;
    let disc_number = validate_optional_non_negative("discNumber", input.disc_number)?;
    let year = validate_optional_year(input.year)?;
    let duration_ms = validate_optional_non_negative("durationMs", input.duration_ms)?;
    let format_status = input.format_status.unwrap_or(MusicFormatStatus::Supported);
    let file_status = input.file_status.unwrap_or(MusicFileStatus::Ready);
    let in_library = input.in_library.unwrap_or(true);
    let id = new_id("mtrk");
    let now = now_utc_iso();

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    ensure_source_exists(&tx, &source_id)?;
    if let Some(fid) = input.folder_id.as_deref() {
        ensure_folder_exists(&tx, fid)?;
    }

    let artist_id = resolve_or_create_artist(&tx, &artist_name, &now)?;
    let effective_album_artist = album_artist.as_deref().or(if artist_name.is_empty() {
        None
    } else {
        Some(artist_name.as_str())
    });
    let album_id = resolve_or_create_album(
        &tx,
        &album_title,
        artist_id.as_deref(),
        effective_album_artist,
        year,
        input
            .album_grouping_source
            .unwrap_or(MusicAlbumGroupingSource::Metadata),
        input.album_folder_key.as_deref(),
        &now,
    )?;

    tx.execute(
        r#"
        INSERT INTO music_tracks
            (id, source_id, folder_id, title, artist_id, artist_name, album_id, album_title,
             album_artist, genre, track_number, disc_number, year, duration_ms, format_container,
             codec, format_status, file_status, in_library, artwork_cache_key, last_error, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)
        "#,
        params![
            id,
            source_id,
            input.folder_id,
            title,
            artist_id,
            artist_name,
            album_id,
            album_title,
            album_artist,
            genre,
            track_number,
            disc_number,
            year,
            duration_ms,
            input.format_container,
            input.codec,
            format_status.as_str(),
            file_status.as_str(),
            i64::from(in_library),
            input.artwork_cache_key,
            input.last_error,
            now,
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    if let Some(asset) = input.primary_asset {
        insert_file_asset(&tx, &id, asset, &now)?;
    }
    if let Some(fields) = input.metadata_fields {
        upsert_metadata_fields(&tx, &id, &fields, &now)?;
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    get_track_detail(conn, &id)?.ok_or_else(|| AppError::not_found(TRACK_ENTITY, &id))
}

pub fn update_track(
    conn: &mut Connection,
    id: &str,
    input: UpdateMusicTrackInput,
) -> AppResult<MusicTrackDetail> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    let existing = get_track_detail(&tx, id)?
        .ok_or_else(|| AppError::not_found(TRACK_ENTITY, id))?
        .track;

    let title = match input.title {
        Some(raw) => require_non_empty(TRACK_ENTITY, "title", &raw, MAX_TITLE_CHARS)?,
        None => existing.title,
    };
    let artist_name = match input.artist_name {
        Some(raw) => normalize_text_limit(TRACK_ENTITY, "artistName", raw.trim(), MAX_TITLE_CHARS)?,
        None => existing.artist_name,
    };
    let album_title = match input.album_title {
        Some(raw) => normalize_text_limit(TRACK_ENTITY, "albumTitle", raw.trim(), MAX_TITLE_CHARS)?,
        None => existing.album_title,
    };
    let album_artist = match input.album_artist {
        None => existing.album_artist,
        Some(val) => normalize_optional_trimmed(TRACK_ENTITY, "albumArtist", val, MAX_TITLE_CHARS)?,
    };
    let genre = match input.genre {
        None => existing.genre,
        Some(val) => normalize_optional_trimmed(TRACK_ENTITY, "genre", val, MAX_NAME_CHARS)?,
    };
    let track_number = match input.track_number {
        None => existing.track_number,
        Some(val) => validate_optional_non_negative("trackNumber", val)?,
    };
    let disc_number = match input.disc_number {
        None => existing.disc_number,
        Some(val) => validate_optional_non_negative("discNumber", val)?,
    };
    let year = match input.year {
        None => existing.year,
        Some(val) => validate_optional_year(val)?,
    };
    let duration_ms = match input.duration_ms {
        None => existing.duration_ms,
        Some(val) => validate_optional_non_negative("durationMs", val)?,
    };
    let format_container = match input.format_container {
        None => existing.format_container,
        Some(val) => val,
    };
    let codec = match input.codec {
        None => existing.codec,
        Some(val) => val,
    };
    let format_status = input.format_status.unwrap_or(existing.format_status);
    let file_status = input.file_status.unwrap_or(existing.file_status);
    let in_library = input.in_library.unwrap_or(existing.in_library);
    let artwork_cache_key = match input.artwork_cache_key {
        None => existing.artwork_cache_key,
        Some(val) => val,
    };
    let last_error = match input.last_error {
        None => existing.last_error,
        Some(val) => val,
    };
    let now = now_utc_iso();

    let artist_id = resolve_or_create_artist(&tx, &artist_name, &now)?;
    let effective_album_artist = album_artist.as_deref().or(if artist_name.is_empty() {
        None
    } else {
        Some(artist_name.as_str())
    });
    let album_id = resolve_or_create_album(
        &tx,
        &album_title,
        artist_id.as_deref(),
        effective_album_artist,
        year,
        MusicAlbumGroupingSource::Metadata,
        None,
        &now,
    )?;

    tx.execute(
        r#"
        UPDATE music_tracks
        SET title = ?1, artist_id = ?2, artist_name = ?3, album_id = ?4, album_title = ?5,
            album_artist = ?6, genre = ?7, track_number = ?8, disc_number = ?9, year = ?10,
            duration_ms = ?11, format_container = ?12, codec = ?13, format_status = ?14,
            file_status = ?15, in_library = ?16, artwork_cache_key = ?17, last_error = ?18,
            updated_at = ?19
        WHERE id = ?20
        "#,
        params![
            title,
            artist_id,
            artist_name,
            album_id,
            album_title,
            album_artist,
            genre,
            track_number,
            disc_number,
            year,
            duration_ms,
            format_container,
            codec,
            format_status.as_str(),
            file_status.as_str(),
            i64::from(in_library),
            artwork_cache_key,
            last_error,
            now,
            id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    if let Some(fields) = input.metadata_fields {
        upsert_metadata_fields(&tx, id, &fields, &now)?;
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    get_track_detail(conn, id)?.ok_or_else(|| AppError::not_found(TRACK_ENTITY, id))
}

/// Hard-deletes a track record from SQLite while marking any playlist entries
/// that referenced it as `missing` (FK sets `track_id = NULL`, snapshot preserved).
pub fn delete_track(conn: &mut Connection, id: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    ensure_track_exists(&tx, id)?;

    tx.execute(
        "UPDATE music_playlist_entries SET availability = 'missing' WHERE track_id = ?1",
        params![id],
    )
    .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;

    tx.execute("DELETE FROM music_tracks WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    Ok(())
}

pub fn set_track_favorite(
    conn: &mut Connection,
    track_id: &str,
    favorite: bool,
) -> AppResult<bool> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
    ensure_track_exists(&tx, track_id)?;

    if favorite {
        let now = now_utc_iso();
        tx.execute(
            "INSERT OR IGNORE INTO music_favorites (track_id, created_at) VALUES (?1, ?2)",
            params![track_id, now],
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicFavorite"))?;
    } else {
        tx.execute(
            "DELETE FROM music_favorites WHERE track_id = ?1",
            params![track_id],
        )
        .map_err(|err| AppError::from_sqlite(err, "MusicFavorite"))?;
    }
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, "MusicFavorite"))?;
    Ok(favorite)
}

// --- Playlists ---

fn read_playlist_summary_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<MusicPlaylistSummary> {
    Ok(MusicPlaylistSummary {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        custom_artwork_cache_key: row.get(3)?,
        entry_count: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

pub fn list_playlists(conn: &Connection) -> AppResult<Vec<MusicPlaylistSummary>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT p.id, p.name, p.description, p.custom_artwork_cache_key,
                   (SELECT COUNT(*) FROM music_playlist_entries e WHERE e.playlist_id = p.id),
                   p.created_at, p.updated_at
            FROM music_playlists p
            ORDER BY p.name COLLATE NOCASE ASC, p.id ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    let rows = stmt
        .query_map([], read_playlist_summary_row)
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?);
    }
    Ok(out)
}

pub fn get_playlist_detail(conn: &Connection, id: &str) -> AppResult<Option<MusicPlaylistDetail>> {
    let Some(playlist) = conn
        .query_row(
            r#"
            SELECT p.id, p.name, p.description, p.custom_artwork_cache_key,
                   (SELECT COUNT(*) FROM music_playlist_entries e WHERE e.playlist_id = p.id),
                   p.created_at, p.updated_at
            FROM music_playlists p WHERE p.id = ?1
            "#,
            params![id],
            read_playlist_summary_row,
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?
    else {
        return Ok(None);
    };

    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, playlist_id, track_id, position, snapshot_title, snapshot_artist,
                   snapshot_duration_ms, availability, added_at
            FROM music_playlist_entries
            WHERE playlist_id = ?1
            ORDER BY position ASC, added_at ASC, id ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
    let rows = stmt
        .query_map(params![id], |row| {
            let availability = map_enum_err(
                MusicPlaylistEntryAvailability::from_db(&row.get::<_, String>(7)?),
                7,
                "Invalid playlist entry availability",
            )?;
            Ok(MusicPlaylistEntry {
                id: row.get(0)?,
                playlist_id: row.get(1)?,
                track_id: row.get(2)?,
                position: row.get(3)?,
                snapshot_title: row.get(4)?,
                snapshot_artist: row.get(5)?,
                snapshot_duration_ms: row.get(6)?,
                availability,
                added_at: row.get(8)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
    let mut entries = Vec::new();
    for row in rows {
        entries.push(row.map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?);
    }

    Ok(Some(MusicPlaylistDetail { playlist, entries }))
}

pub fn create_playlist(
    conn: &mut Connection,
    input: CreateMusicPlaylistInput,
) -> AppResult<MusicPlaylistSummary> {
    let name = require_non_empty(PLAYLIST_ENTITY, "name", &input.name, MAX_NAME_CHARS)?;
    let description = normalize_text_limit(
        PLAYLIST_ENTITY,
        "description",
        input.description.as_deref().unwrap_or(""),
        MAX_SHORT_TEXT_CHARS,
    )?;
    let id = new_id("mpl");
    let now = now_utc_iso();
    conn.execute(
        r#"
        INSERT INTO music_playlists (id, name, description, custom_artwork_cache_key, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        "#,
        params![id, name, description, input.custom_artwork_cache_key, now, now],
    )
    .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;

    Ok(MusicPlaylistSummary {
        id,
        name,
        description,
        custom_artwork_cache_key: input.custom_artwork_cache_key,
        entry_count: 0,
        created_at: now.clone(),
        updated_at: now,
    })
}

pub fn update_playlist(
    conn: &mut Connection,
    id: &str,
    input: UpdateMusicPlaylistInput,
) -> AppResult<MusicPlaylistSummary> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    let existing = get_playlist_detail(&tx, id)?
        .ok_or_else(|| AppError::not_found(PLAYLIST_ENTITY, id))?
        .playlist;

    let name = match input.name {
        Some(raw) => require_non_empty(PLAYLIST_ENTITY, "name", &raw, MAX_NAME_CHARS)?,
        None => existing.name,
    };
    let description = match input.description {
        Some(raw) => normalize_text_limit(PLAYLIST_ENTITY, "description", &raw, MAX_SHORT_TEXT_CHARS)?,
        None => existing.description,
    };
    let custom_artwork_cache_key = match input.custom_artwork_cache_key {
        None => existing.custom_artwork_cache_key,
        Some(val) => val,
    };
    let now = now_utc_iso();
    tx.execute(
        r#"
        UPDATE music_playlists
        SET name = ?1, description = ?2, custom_artwork_cache_key = ?3, updated_at = ?4
        WHERE id = ?5
        "#,
        params![name, description, custom_artwork_cache_key, now, id],
    )
    .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;

    Ok(get_playlist_detail(conn, id)?
        .ok_or_else(|| AppError::not_found(PLAYLIST_ENTITY, id))?
        .playlist)
}

pub fn delete_playlist(conn: &mut Connection, id: &str) -> AppResult<()> {
    let deleted = conn
        .execute("DELETE FROM music_playlists WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    if deleted == 0 {
        return Err(AppError::not_found(PLAYLIST_ENTITY, id));
    }
    Ok(())
}

/// Appends a track to a playlist as a unique entry ID (duplicate tracks are allowed per Decision #55).
pub fn add_playlist_entry(
    conn: &mut Connection,
    input: AddMusicPlaylistEntryInput,
) -> AppResult<MusicPlaylistEntry> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;

    let exists: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM music_playlists WHERE id = ?1",
            params![input.playlist_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    if exists.is_none() {
        return Err(AppError::not_found(PLAYLIST_ENTITY, &input.playlist_id));
    }

    let (source_id, title, artist_name, duration_ms, in_library, file_status): (
        String,
        String,
        String,
        Option<i64>,
        bool,
        String,
    ) = tx
        .query_row(
            "SELECT source_id, title, artist_name, duration_ms, in_library, file_status FROM music_tracks WHERE id = ?1",
            params![input.track_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get::<_, i64>(4)? != 0,
                    r.get(5)?,
                ))
            },
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?
        .ok_or_else(|| AppError::not_found(TRACK_ENTITY, &input.track_id))?;

    let next_pos: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(position) + 1, 0) FROM music_playlist_entries WHERE playlist_id = ?1",
            params![input.playlist_id],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;

    let availability = if source_id == "youtube_music" && file_status == "ready" {
        MusicPlaylistEntryAvailability::Ready
    } else if !in_library {
        MusicPlaylistEntryAvailability::Unavailable
    } else if file_status == "missing" {
        MusicPlaylistEntryAvailability::Missing
    } else {
        MusicPlaylistEntryAvailability::Ready
    };

    let entry_id = new_id("mple");
    let now = now_utc_iso();
    tx.execute(
        r#"
        INSERT INTO music_playlist_entries
            (id, playlist_id, track_id, position, snapshot_title, snapshot_artist,
             snapshot_duration_ms, availability, added_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        "#,
        params![
            entry_id,
            input.playlist_id,
            input.track_id,
            next_pos,
            title,
            artist_name,
            duration_ms,
            availability.as_str(),
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
    tx.execute(
        "UPDATE music_playlists SET updated_at = ?1 WHERE id = ?2",
        params![now, input.playlist_id],
    )
    .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;

    Ok(MusicPlaylistEntry {
        id: entry_id,
        playlist_id: input.playlist_id,
        track_id: Some(input.track_id),
        position: next_pos,
        snapshot_title: title,
        snapshot_artist: artist_name,
        snapshot_duration_ms: duration_ms,
        availability,
        added_at: now,
    })
}

pub fn remove_playlist_entry(
    conn: &mut Connection,
    playlist_id: &str,
    entry_id: &str,
) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
    let deleted = tx
        .execute(
            "DELETE FROM music_playlist_entries WHERE playlist_id = ?1 AND id = ?2",
            params![playlist_id, entry_id],
        )
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
    if deleted == 0 {
        return Err(AppError::not_found(PLAYLIST_ENTRY_ENTITY, entry_id));
    }
    let now = now_utc_iso();
    tx.execute(
        "UPDATE music_playlists SET updated_at = ?1 WHERE id = ?2",
        params![now, playlist_id],
    )
    .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
    Ok(())
}

pub fn reorder_playlist_entries(
    conn: &mut Connection,
    playlist_id: &str,
    ordered_entry_ids: &[String],
) -> AppResult<MusicPlaylistDetail> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;

    let mut existing_ids = HashSet::new();
    {
        let mut stmt = tx
            .prepare("SELECT id FROM music_playlist_entries WHERE playlist_id = ?1")
            .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
        let rows = stmt
            .query_map(params![playlist_id], |r| r.get::<_, String>(0))
            .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
        for row in rows {
            existing_ids.insert(row.map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?);
        }
    }

    let mut seen = HashSet::with_capacity(ordered_entry_ids.len());
    for entry_id in ordered_entry_ids {
        if !existing_ids.contains(entry_id) {
            return Err(AppError::not_found(PLAYLIST_ENTRY_ENTITY, entry_id));
        }
        if !seen.insert(entry_id.as_str()) {
            return Err(AppError::validation(
                PLAYLIST_ENTRY_ENTITY,
                "orderedEntryIds",
                "Duplicate entry IDs are not allowed when reordering.",
            ));
        }
    }

    let mut update = tx
        .prepare_cached(
            "UPDATE music_playlist_entries SET position = ?1 WHERE playlist_id = ?2 AND id = ?3",
        )
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
    for (idx, entry_id) in ordered_entry_ids.iter().enumerate() {
        update
            .execute(params![idx as i64, playlist_id, entry_id])
            .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;
    }
    drop(update);

    let now = now_utc_iso();
    tx.execute(
        "UPDATE music_playlists SET updated_at = ?1 WHERE id = ?2",
        params![now, playlist_id],
    )
    .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTRY_ENTITY))?;

    get_playlist_detail(conn, playlist_id)?
        .ok_or_else(|| AppError::not_found(PLAYLIST_ENTITY, playlist_id))
}

// --- Artwork Cache Metadata ---

pub fn get_artwork_cache_entry(
    conn: &Connection,
    cache_key: &str,
) -> AppResult<Option<MusicArtworkCacheEntry>> {
    conn.query_row(
        r#"
        SELECT cache_key, relative_path, mime_type, byte_size, width_px, height_px,
               source_kind, last_accessed_at, created_at
        FROM music_artwork_cache WHERE cache_key = ?1
        "#,
        params![cache_key],
        |row| {
            let mime = map_enum_err(
                MusicArtworkMimeType::from_db(&row.get::<_, String>(2)?),
                2,
                "Invalid artwork MIME type",
            )?;
            let kind = map_enum_err(
                MusicArtworkSourceKind::from_db(&row.get::<_, String>(6)?),
                6,
                "Invalid artwork source kind",
            )?;
            Ok(MusicArtworkCacheEntry {
                cache_key: row.get(0)?,
                relative_path: row.get(1)?,
                mime_type: mime,
                byte_size: row.get(3)?,
                width_px: row.get(4)?,
                height_px: row.get(5)?,
                source_kind: kind,
                last_accessed_at: row.get(7)?,
                created_at: row.get(8)?,
            })
        },
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))
}

pub fn upsert_artwork_cache_entry(
    conn: &mut Connection,
    input: UpsertMusicArtworkCacheInput,
) -> AppResult<MusicArtworkCacheEntry> {
    let cache_key = require_non_empty(ARTWORK_ENTITY, "cacheKey", &input.cache_key, 128)?;
    let relative_path =
        validate_relative_cache_path(ARTWORK_ENTITY, "relativePath", &input.relative_path)?;
    if input.byte_size < 0 {
        return Err(AppError::validation(
            ARTWORK_ENTITY,
            "byteSize",
            "Artwork byteSize must be non-negative.",
        ));
    }
    if input.width_px.is_some_and(|w| w <= 0) || input.height_px.is_some_and(|h| h <= 0) {
        return Err(AppError::validation(
            ARTWORK_ENTITY,
            "dimensions",
            "Artwork dimensions must be positive.",
        ));
    }

    let now = now_utc_iso();
    conn.execute(
        r#"
        INSERT INTO music_artwork_cache
            (cache_key, relative_path, mime_type, byte_size, width_px, height_px, source_kind, last_accessed_at, created_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        ON CONFLICT(cache_key) DO UPDATE SET
            relative_path = excluded.relative_path,
            mime_type = excluded.mime_type,
            byte_size = excluded.byte_size,
            width_px = excluded.width_px,
            height_px = excluded.height_px,
            source_kind = excluded.source_kind,
            last_accessed_at = excluded.last_accessed_at
        "#,
        params![
            cache_key,
            relative_path,
            input.mime_type.as_str(),
            input.byte_size,
            input.width_px,
            input.height_px,
            input.source_kind.as_str(),
            now,
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;

    get_artwork_cache_entry(conn, &cache_key)?
        .ok_or_else(|| AppError::not_found(ARTWORK_ENTITY, &cache_key))
}

pub fn touch_artwork_cache_entry(conn: &mut Connection, cache_key: &str) -> AppResult<()> {
    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE music_artwork_cache SET last_accessed_at = ?1 WHERE cache_key = ?2",
            params![now, cache_key],
        )
        .map_err(|err| AppError::from_sqlite(err, ARTWORK_ENTITY))?;
    if updated == 0 {
        return Err(AppError::not_found(ARTWORK_ENTITY, cache_key));
    }
    Ok(())
}

// --- Global Music Search (Decision 108 — FTS5 external-content + exact boost + LIKE fallback) ---

pub fn search_music(
    conn: &Connection,
    raw_query: &str,
    limit_per_group: Option<i64>,
) -> AppResult<MusicSearchResults> {
    let trimmed = raw_query.trim();
    let limit = limit_per_group.unwrap_or(20).clamp(1, 50);

    if trimmed.is_empty() {
        return Ok(MusicSearchResults {
            query: String::new(),
            used_fts: false,
            tracks: Vec::new(),
            albums: Vec::new(),
            artists: Vec::new(),
            playlists: Vec::new(),
        });
    }

    let like_pat = escape_like_pattern(trimmed);
    let mut used_fts = false;
    let mut tracks = Vec::new();
    let mut seen_track_ids = HashSet::new();

    if let Some(fts_expr) = build_fts5_prefix_query(trimmed) {
        used_fts = true;
        let sql = format!(
            r#"
            SELECT {TRACK_SELECT_COLUMNS}
            FROM music_tracks_fts fts
            INNER JOIN music_tracks t ON t.rowid = fts.rowid
            LEFT JOIN music_favorites fav ON fav.track_id = t.id
            WHERE music_tracks_fts MATCH ?1 AND t.in_library = 1
            ORDER BY
                CASE
                    WHEN LOWER(t.title) = LOWER(?2) THEN 0
                    WHEN LOWER(t.title) LIKE LOWER(?3) ESCAPE '\' THEN 1
                    ELSE 2
                END ASC,
                bm25(music_tracks_fts) ASC,
                t.title COLLATE NOCASE ASC
            LIMIT ?4
            "#
        );
        let mut stmt = conn
            .prepare(&sql)
            .map_err(|err| AppError::from_sqlite(err, "music_tracks_fts"))?;
        let rows = stmt
            .query_map(params![fts_expr, trimmed, like_pat, limit], read_track_row)
            .map_err(|err| AppError::from_sqlite(err, "music_tracks_fts"))?;
        for row in rows {
            let track = row.map_err(|err| AppError::from_sqlite(err, "music_tracks_fts"))?;
            seen_track_ids.insert(track.id.clone());
            tracks.push(track);
        }
    }

    // Fallback/supplement with exact/partial LIKE when FTS returns fewer than `limit`.
    if (tracks.len() as i64) < limit {
        let remaining = limit - (tracks.len() as i64);
        let sql = format!(
            r#"
            SELECT {TRACK_SELECT_COLUMNS}
            FROM music_tracks t
            LEFT JOIN music_favorites fav ON fav.track_id = t.id
            WHERE t.in_library = 1
              AND (LOWER(t.title) LIKE LOWER(?1) ESCAPE '\'
                   OR LOWER(t.artist_name) LIKE LOWER(?1) ESCAPE '\'
                   OR LOWER(t.album_title) LIKE LOWER(?1) ESCAPE '\')
            ORDER BY
                CASE WHEN LOWER(t.title) = LOWER(?2) THEN 0 ELSE 1 END ASC,
                t.title COLLATE NOCASE ASC
            LIMIT ?3
            "#
        );
        let mut stmt = conn
            .prepare(&sql)
            .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
        let rows = stmt
            .query_map(params![like_pat, trimmed, remaining], read_track_row)
            .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
        for row in rows {
            let track = row.map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;
            if seen_track_ids.insert(track.id.clone()) {
                tracks.push(track);
            }
        }
    }

    let albums = list_albums(
        conn,
        Some(MusicBrowseQuery {
            search: Some(trimmed.to_string()),
            artist_id: None,
            limit: Some(limit),
            offset: Some(0),
        }),
    )?
    .items;

    let artists = list_artists(
        conn,
        Some(MusicBrowseQuery {
            search: Some(trimmed.to_string()),
            artist_id: None,
            limit: Some(limit),
            offset: Some(0),
        }),
    )?
    .items;

    let mut pl_stmt = conn
        .prepare(
            r#"
            SELECT p.id, p.name, p.description, p.custom_artwork_cache_key,
                   (SELECT COUNT(*) FROM music_playlist_entries e WHERE e.playlist_id = p.id),
                   p.created_at, p.updated_at
            FROM music_playlists p
            WHERE LOWER(p.name) LIKE LOWER(?1) ESCAPE '\'
               OR LOWER(p.description) LIKE LOWER(?1) ESCAPE '\'
            ORDER BY CASE WHEN LOWER(p.name) = LOWER(?2) THEN 0 ELSE 1 END ASC,
                     p.name COLLATE NOCASE ASC
            LIMIT ?3
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    let pl_rows = pl_stmt
        .query_map(params![like_pat, trimmed, limit], read_playlist_summary_row)
        .map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?;
    let mut playlists = Vec::new();
    for row in pl_rows {
        playlists.push(row.map_err(|err| AppError::from_sqlite(err, PLAYLIST_ENTITY))?);
    }

    Ok(MusicSearchResults {
        query: trimmed.to_string(),
        used_fts,
        tracks,
        albums,
        artists,
        playlists,
    })
}

/// Rebuilds the external-content FTS5 index from canonical `music_tracks` rows.
pub fn rebuild_music_search_index(conn: &Connection) -> AppResult<()> {
    conn.execute("INSERT INTO music_tracks_fts(music_tracks_fts) VALUES('rebuild')", [])
        .map_err(|err| AppError::from_sqlite(err, "music_tracks_fts"))?;
    Ok(())
}

/// Verifies that FTS5 external-content index matches canonical `music_tracks` row count/content.
pub fn check_music_search_index_integrity(conn: &Connection) -> AppResult<()> {
    conn.execute(
        "INSERT INTO music_tracks_fts(music_tracks_fts) VALUES('integrity-check')",
        [],
    )
    .map_err(|err| AppError::from_sqlite(err, "music_tracks_fts"))?;
    Ok(())
}

/// Small helper to load metadata provenance map if needed by callers/tests.
pub fn get_unsynced_metadata_fields(
    conn: &Connection,
) -> AppResult<HashMap<String, Vec<MusicTrackMetadataField>>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT track_id, field_name, source, value_text, synced, updated_at
            FROM music_track_metadata_fields
            WHERE synced = 0
            ORDER BY track_id ASC, field_name ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, META_ENTITY))?;
    let rows = stmt
        .query_map([], |row| {
            let source = map_enum_err(
                MusicMetadataSource::from_db(&row.get::<_, String>(2)?),
                2,
                "Invalid metadata source",
            )?;
            Ok(MusicTrackMetadataField {
                track_id: row.get(0)?,
                field_name: row.get(1)?,
                source,
                value_text: row.get(3)?,
                synced: row.get::<_, i64>(4)? != 0,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, META_ENTITY))?;
    let mut out: HashMap<String, Vec<MusicTrackMetadataField>> = HashMap::new();
    for row in rows {
        let field = row.map_err(|err| AppError::from_sqlite(err, META_ENTITY))?;
        out.entry(field.track_id.clone()).or_default().push(field);
    }
    Ok(out)
}
