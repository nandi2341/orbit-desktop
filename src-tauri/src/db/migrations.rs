use rusqlite::types::Value;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use std::collections::HashSet;

use crate::error::{AppError, AppResult};
use crate::validation::now_utc_iso;

pub const LATEST_SCHEMA_VERSION: i64 = 15;

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "001_initial_schema",
    sql: r#"
CREATE TABLE IF NOT EXISTS note_folders (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    parent_id TEXT NULL REFERENCES note_folders(id) ON DELETE SET NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT 'accent' CHECK (color IN ('accent', 'secondary', 'ready', 'warning')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_note_folders_name_ci
    ON note_folders (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_note_folders_parent_id
    ON note_folders (parent_id);
CREATE INDEX IF NOT EXISTS idx_note_folders_sort
    ON note_folders (sort_order ASC, name COLLATE NOCASE ASC);

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    color TEXT NOT NULL DEFAULT 'accent' CHECK (color IN ('accent', 'secondary', 'ready', 'warning'))
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_name_ci
    ON tags (LOWER(name));

CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    content TEXT NOT NULL DEFAULT '',
    folder_id TEXT NULL REFERENCES note_folders(id) ON DELETE SET NULL,
    pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    trashed_at TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_notes_folder_id
    ON notes (folder_id);
CREATE INDEX IF NOT EXISTS idx_notes_list_sort
    ON notes (pinned DESC, updated_at DESC, id ASC);
CREATE INDEX IF NOT EXISTS idx_notes_trashed_archived
    ON notes (trashed_at, archived);
CREATE INDEX IF NOT EXISTS idx_notes_favorite
    ON notes (favorite) WHERE favorite = 1;

CREATE TABLE IF NOT EXISTS note_tags (
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, tag_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_note_tags_tag_id
    ON note_tags (tag_id);

CREATE TABLE IF NOT EXISTS task_projects (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    sort_order INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT 'accent' CHECK (color IN ('accent', 'secondary', 'ready', 'warning')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_task_projects_name_ci
    ON task_projects (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_task_projects_sort
    ON task_projects (sort_order ASC, name COLLATE NOCASE ASC);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    project_id TEXT NULL REFERENCES task_projects(id) ON DELETE SET NULL,
    due_at TEXT NULL,
    completed_at TEXT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_tasks_project_id
    ON tasks (project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status
    ON tasks (status);
CREATE INDEX IF NOT EXISTS idx_tasks_priority
    ON tasks (priority);
CREATE INDEX IF NOT EXISTS idx_tasks_due_at
    ON tasks (due_at) WHERE due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_sort
    ON tasks (sort_order ASC, updated_at DESC, id ASC);

CREATE TABLE IF NOT EXISTS subtasks (
    id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_subtasks_task_order
    ON subtasks (task_id, sort_order ASC, created_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS calendar_events (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    description TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL CHECK (end_at >= start_at),
    all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
    location TEXT NULL,
    label TEXT NULL,
    category TEXT NOT NULL DEFAULT 'work' CHECK (category IN ('work', 'meeting', 'personal', 'study', 'project', 'other')),
    recurrence_json TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_calendar_events_start_at
    ON calendar_events (start_at ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_calendar_events_range
    ON calendar_events (start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_category
    ON calendar_events (category);

CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light')),
    active_theme_id TEXT NOT NULL DEFAULT 'orbit-dark' CHECK (length(trim(active_theme_id)) > 0),
    sidebar_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (sidebar_collapsed IN (0, 1)),
    reduced_motion_override INTEGER NULL CHECK (reduced_motion_override IS NULL OR reduced_motion_override IN (0, 1)),
    updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS themes (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    mode TEXT NOT NULL CHECK (mode IN ('dark', 'light')),
    built_in INTEGER NOT NULL DEFAULT 0 CHECK (built_in IN (0, 1)),
    tokens_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;
"#,
    },
    Migration {
        version: 2,
        name: "002_music_workspace_schema",
        sql: r#"
CREATE TABLE IF NOT EXISTS music_sources (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    source_type TEXT NOT NULL CHECK (source_type IN ('local', 'spotify', 'windows_media')),
    display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
    enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'disconnected'
        CHECK (status IN ('ready', 'connected', 'disconnected', 'unavailable', 'error')),
    last_error TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_music_sources_type
    ON music_sources (source_type);

CREATE TABLE IF NOT EXISTS music_settings (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    active_source_id TEXT NOT NULL DEFAULT 'local'
        REFERENCES music_sources(id) ON DELETE RESTRICT,
    eco_mode TEXT NOT NULL DEFAULT 'auto'
        CHECK (eco_mode IN ('auto', 'manual_on', 'manual_off')),
    crossfade_enabled INTEGER NOT NULL DEFAULT 0 CHECK (crossfade_enabled IN (0, 1)),
    crossfade_duration_ms INTEGER NOT NULL DEFAULT 0
        CHECK (crossfade_duration_ms >= 0 AND crossfade_duration_ms <= 12000),
    watcher_enabled INTEGER NOT NULL DEFAULT 1 CHECK (watcher_enabled IN (0, 1)),
    windows_media_enabled INTEGER NOT NULL DEFAULT 0 CHECK (windows_media_enabled IN (0, 1)),
    output_device_id TEXT NULL,
    library_view_mode TEXT NOT NULL DEFAULT 'list'
        CHECK (library_view_mode IN ('list', 'grid')),
    updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS music_source_preferences (
    source_id TEXT PRIMARY KEY NOT NULL
        REFERENCES music_sources(id) ON DELETE CASCADE,
    volume INTEGER NOT NULL DEFAULT 100 CHECK (volume >= 0 AND volume <= 100),
    muted INTEGER NOT NULL DEFAULT 0 CHECK (muted IN (0, 1)),
    updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS music_source_credentials_metadata (
    source_id TEXT PRIMARY KEY NOT NULL
        REFERENCES music_sources(id) ON DELETE CASCADE,
    connected_account_label TEXT NULL,
    scopes_granted_json TEXT NOT NULL DEFAULT '[]',
    expires_at TEXT NULL,
    last_refreshed_at TEXT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS music_folders (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    path TEXT NOT NULL CHECK (length(trim(path)) > 0),
    normalized_path TEXT NOT NULL CHECK (length(trim(normalized_path)) > 0),
    label TEXT NOT NULL CHECK (length(trim(label)) > 0),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    availability TEXT NOT NULL DEFAULT 'ready'
        CHECK (availability IN ('ready', 'unavailable', 'missing')),
    last_scanned_at TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_music_folders_normalized_path
    ON music_folders (normalized_path);

CREATE TABLE IF NOT EXISTS music_artists (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    normalized_name TEXT NOT NULL CHECK (length(trim(normalized_name)) > 0),
    artwork_cache_key TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_music_artists_normalized_name
    ON music_artists (normalized_name);

CREATE TABLE IF NOT EXISTS music_albums (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    normalized_title TEXT NOT NULL CHECK (length(trim(normalized_title)) > 0),
    artist_id TEXT NULL REFERENCES music_artists(id) ON DELETE SET NULL,
    album_artist TEXT NULL,
    year INTEGER NULL CHECK (year IS NULL OR (year >= 1000 AND year <= 9999)),
    grouping_source TEXT NOT NULL DEFAULT 'metadata'
        CHECK (grouping_source IN ('metadata', 'folder')),
    folder_key TEXT NULL,
    artwork_cache_key TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_albums_title
    ON music_albums (normalized_title ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_music_albums_artist_id
    ON music_albums (artist_id);
CREATE INDEX IF NOT EXISTS idx_music_albums_folder_key
    ON music_albums (folder_key) WHERE folder_key IS NOT NULL;

-- Canonical track table MUST keep implicit integer rowid (no WITHOUT ROWID)
-- so the external-content FTS5 virtual table (`music_tracks_fts`) stays compatible.
CREATE TABLE IF NOT EXISTS music_tracks (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    source_id TEXT NOT NULL REFERENCES music_sources(id) ON DELETE RESTRICT,
    folder_id TEXT NULL REFERENCES music_folders(id) ON DELETE SET NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    artist_id TEXT NULL REFERENCES music_artists(id) ON DELETE SET NULL,
    artist_name TEXT NOT NULL DEFAULT '',
    album_id TEXT NULL REFERENCES music_albums(id) ON DELETE SET NULL,
    album_title TEXT NOT NULL DEFAULT '',
    album_artist TEXT NULL,
    genre TEXT NULL,
    track_number INTEGER NULL CHECK (track_number IS NULL OR track_number >= 0),
    disc_number INTEGER NULL CHECK (disc_number IS NULL OR disc_number >= 0),
    year INTEGER NULL CHECK (year IS NULL OR (year >= 1000 AND year <= 9999)),
    duration_ms INTEGER NULL CHECK (duration_ms IS NULL OR duration_ms >= 0),
    format_container TEXT NULL,
    codec TEXT NULL,
    format_status TEXT NOT NULL DEFAULT 'supported'
        CHECK (format_status IN ('supported', 'unsupported')),
    file_status TEXT NOT NULL DEFAULT 'ready'
        CHECK (file_status IN ('ready', 'scanning', 'unsupported', 'missing', 'unavailable', 'corrupted')),
    in_library INTEGER NOT NULL DEFAULT 1 CHECK (in_library IN (0, 1)),
    artwork_cache_key TEXT NULL,
    last_error TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_tracks_title_sort
    ON music_tracks (title COLLATE NOCASE ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_music_tracks_source_library
    ON music_tracks (source_id, in_library);
CREATE INDEX IF NOT EXISTS idx_music_tracks_folder_id
    ON music_tracks (folder_id);
CREATE INDEX IF NOT EXISTS idx_music_tracks_artist_id
    ON music_tracks (artist_id);
CREATE INDEX IF NOT EXISTS idx_music_tracks_album_id
    ON music_tracks (album_id);
CREATE INDEX IF NOT EXISTS idx_music_tracks_file_status
    ON music_tracks (file_status);
CREATE INDEX IF NOT EXISTS idx_music_tracks_created_at
    ON music_tracks (created_at DESC, id ASC);

CREATE TABLE IF NOT EXISTS music_track_metadata_fields (
    track_id TEXT NOT NULL REFERENCES music_tracks(id) ON DELETE CASCADE,
    field_name TEXT NOT NULL CHECK (length(trim(field_name)) > 0),
    source TEXT NOT NULL CHECK (source IN ('embedded', 'manual', 'external')),
    value_text TEXT NULL,
    synced INTEGER NOT NULL DEFAULT 1 CHECK (synced IN (0, 1)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (track_id, field_name)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_track_meta_unsynced
    ON music_track_metadata_fields (synced) WHERE synced = 0;

CREATE TABLE IF NOT EXISTS music_file_assets (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    track_id TEXT NOT NULL REFERENCES music_tracks(id) ON DELETE CASCADE,
    folder_id TEXT NULL REFERENCES music_folders(id) ON DELETE SET NULL,
    file_path TEXT NOT NULL CHECK (length(trim(file_path)) > 0),
    normalized_path TEXT NOT NULL CHECK (length(trim(normalized_path)) > 0),
    file_size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
    modified_at_ms INTEGER NULL,
    content_hash_sha256 TEXT NULL,
    format_container TEXT NULL,
    codec TEXT NULL,
    bitrate_kbps INTEGER NULL CHECK (bitrate_kbps IS NULL OR bitrate_kbps >= 0),
    sample_rate_hz INTEGER NULL CHECK (sample_rate_hz IS NULL OR sample_rate_hz > 0),
    channels INTEGER NULL CHECK (channels IS NULL OR channels > 0),
    is_primary INTEGER NOT NULL DEFAULT 1 CHECK (is_primary IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'ready'
        CHECK (status IN ('ready', 'scanning', 'unsupported', 'missing', 'unavailable', 'corrupted')),
    last_verified_at TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_music_file_assets_normalized_path
    ON music_file_assets (normalized_path);
CREATE UNIQUE INDEX IF NOT EXISTS idx_music_file_assets_one_primary
    ON music_file_assets (track_id) WHERE is_primary = 1;
CREATE INDEX IF NOT EXISTS idx_music_file_assets_track_id
    ON music_file_assets (track_id);
CREATE INDEX IF NOT EXISTS idx_music_file_assets_folder_id
    ON music_file_assets (folder_id);
CREATE INDEX IF NOT EXISTS idx_music_file_assets_sha256
    ON music_file_assets (content_hash_sha256) WHERE content_hash_sha256 IS NOT NULL;

CREATE TABLE IF NOT EXISTS music_playlists (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    description TEXT NOT NULL DEFAULT '',
    custom_artwork_cache_key TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_playlists_name
    ON music_playlists (name COLLATE NOCASE ASC, id ASC);

CREATE TABLE IF NOT EXISTS music_playlist_entries (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    playlist_id TEXT NOT NULL REFERENCES music_playlists(id) ON DELETE CASCADE,
    track_id TEXT NULL REFERENCES music_tracks(id) ON DELETE SET NULL,
    position INTEGER NOT NULL CHECK (position >= 0),
    snapshot_title TEXT NOT NULL CHECK (length(trim(snapshot_title)) > 0),
    snapshot_artist TEXT NOT NULL DEFAULT '',
    snapshot_duration_ms INTEGER NULL CHECK (snapshot_duration_ms IS NULL OR snapshot_duration_ms >= 0),
    availability TEXT NOT NULL DEFAULT 'ready'
        CHECK (availability IN ('ready', 'unavailable', 'missing')),
    added_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_playlist_entries_order
    ON music_playlist_entries (playlist_id, position ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_music_playlist_entries_track_id
    ON music_playlist_entries (track_id);

CREATE TABLE IF NOT EXISTS music_favorites (
    track_id TEXT PRIMARY KEY NOT NULL REFERENCES music_tracks(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS music_view_preferences (
    view_key TEXT PRIMARY KEY NOT NULL
        CHECK (view_key IN ('home', 'library', 'albums', 'artists', 'playlists', 'queue', 'sources')),
    sort_by TEXT NOT NULL CHECK (length(trim(sort_by)) > 0),
    sort_dir TEXT NOT NULL DEFAULT 'asc' CHECK (sort_dir IN ('asc', 'desc')),
    layout_mode TEXT NOT NULL DEFAULT 'list' CHECK (layout_mode IN ('list', 'grid')),
    updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS music_artwork_cache (
    cache_key TEXT PRIMARY KEY NOT NULL CHECK (length(trim(cache_key)) > 0),
    relative_path TEXT NOT NULL UNIQUE CHECK (length(trim(relative_path)) > 0),
    mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
    width_px INTEGER NULL CHECK (width_px IS NULL OR width_px > 0),
    height_px INTEGER NULL CHECK (height_px IS NULL OR height_px > 0),
    source_kind TEXT NOT NULL CHECK (source_kind IN ('track', 'album', 'source', 'playlist')),
    last_accessed_at TEXT NOT NULL,
    created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_artwork_cache_lru
    ON music_artwork_cache (last_accessed_at ASC);

-- External-content FTS5 virtual table synced transactionally with `music_tracks`.
CREATE VIRTUAL TABLE IF NOT EXISTS music_tracks_fts USING fts5(
    title,
    artist_name,
    album_title,
    album_artist,
    genre,
    content='music_tracks',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS trg_music_tracks_fts_ai
AFTER INSERT ON music_tracks BEGIN
    INSERT INTO music_tracks_fts(rowid, title, artist_name, album_title, album_artist, genre)
    VALUES (
        new.rowid,
        new.title,
        new.artist_name,
        new.album_title,
        COALESCE(new.album_artist, ''),
        COALESCE(new.genre, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_music_tracks_fts_ad
AFTER DELETE ON music_tracks BEGIN
    INSERT INTO music_tracks_fts(music_tracks_fts, rowid, title, artist_name, album_title, album_artist, genre)
    VALUES (
        'delete',
        old.rowid,
        old.title,
        old.artist_name,
        old.album_title,
        COALESCE(old.album_artist, ''),
        COALESCE(old.genre, '')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_music_tracks_fts_au
AFTER UPDATE OF title, artist_name, album_title, album_artist, genre ON music_tracks BEGIN
    INSERT INTO music_tracks_fts(music_tracks_fts, rowid, title, artist_name, album_title, album_artist, genre)
    VALUES (
        'delete',
        old.rowid,
        old.title,
        old.artist_name,
        old.album_title,
        COALESCE(old.album_artist, ''),
        COALESCE(old.genre, '')
    );
    INSERT INTO music_tracks_fts(rowid, title, artist_name, album_title, album_artist, genre)
    VALUES (
        new.rowid,
        new.title,
        new.artist_name,
        new.album_title,
        COALESCE(new.album_artist, ''),
        COALESCE(new.genre, '')
    );
END;

-- Initial index rebuild for any pre-existing records in `music_tracks`.
INSERT INTO music_tracks_fts(music_tracks_fts) VALUES('rebuild');
"#,
    },
    Migration {
        version: 3,
        name: "003_music_playback_schema",
        sql: r#"
CREATE TABLE IF NOT EXISTS music_queue_sessions (
    source_id TEXT PRIMARY KEY NOT NULL
        REFERENCES music_sources(id) ON DELETE CASCADE,
    current_queue_item_id TEXT NULL,
    current_track_id TEXT NULL
        REFERENCES music_tracks(id) ON DELETE SET NULL,
    current_snapshot_title TEXT NULL,
    current_snapshot_artist TEXT NOT NULL DEFAULT '',
    current_snapshot_duration_ms INTEGER NULL
        CHECK (current_snapshot_duration_ms IS NULL OR current_snapshot_duration_ms >= 0),
    position_ms INTEGER NOT NULL DEFAULT 0 CHECK (position_ms >= 0),
    shuffle_enabled INTEGER NOT NULL DEFAULT 0 CHECK (shuffle_enabled IN (0, 1)),
    repeat_mode TEXT NOT NULL DEFAULT 'off' CHECK (repeat_mode IN ('off', 'one', 'all')),
    cycle_generation INTEGER NOT NULL DEFAULT 0 CHECK (cycle_generation >= 0),
    history_pointer_id TEXT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS music_queue_items (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    source_id TEXT NOT NULL REFERENCES music_sources(id) ON DELETE CASCADE,
    lane TEXT NOT NULL CHECK (lane IN ('priority', 'regular')),
    track_id TEXT NULL REFERENCES music_tracks(id) ON DELETE SET NULL,
    original_position INTEGER NOT NULL CHECK (original_position >= 0),
    shuffle_position INTEGER NULL CHECK (shuffle_position IS NULL OR shuffle_position >= 0),
    cycle_generation INTEGER NOT NULL DEFAULT 0 CHECK (cycle_generation >= 0),
    played_in_cycle INTEGER NOT NULL DEFAULT 0 CHECK (played_in_cycle IN (0, 1)),
    snapshot_title TEXT NOT NULL CHECK (length(trim(snapshot_title)) > 0),
    snapshot_artist TEXT NOT NULL DEFAULT '',
    snapshot_duration_ms INTEGER NULL
        CHECK (snapshot_duration_ms IS NULL OR snapshot_duration_ms >= 0),
    file_path_snapshot TEXT NULL,
    availability TEXT NOT NULL DEFAULT 'ready'
        CHECK (availability IN ('ready', 'unavailable', 'missing', 'unsupported', 'corrupted')),
    added_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_queue_items_original
    ON music_queue_items (source_id, lane, original_position ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_music_queue_items_shuffle
    ON music_queue_items (source_id, lane, shuffle_position ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_music_queue_items_track_id
    ON music_queue_items (track_id);

-- Navigation History (strictly separate from Playback History & Recently Played).
-- Fixed cap of 100 entries enforced transactionally via FIFO trimming.
CREATE TABLE IF NOT EXISTS music_navigation_history (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    source_id TEXT NOT NULL REFERENCES music_sources(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    track_id TEXT NULL REFERENCES music_tracks(id) ON DELETE SET NULL,
    queue_item_id TEXT NULL,
    snapshot_title TEXT NOT NULL CHECK (length(trim(snapshot_title)) > 0),
    snapshot_artist TEXT NOT NULL DEFAULT '',
    snapshot_duration_ms INTEGER NULL
        CHECK (snapshot_duration_ms IS NULL OR snapshot_duration_ms >= 0),
    file_path_snapshot TEXT NULL,
    availability TEXT NOT NULL DEFAULT 'ready'
        CHECK (availability IN ('ready', 'unavailable', 'missing', 'unsupported', 'corrupted')),
    recorded_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_music_nav_history_source_seq
    ON music_navigation_history (source_id, seq ASC);
CREATE INDEX IF NOT EXISTS idx_music_nav_history_track_id
    ON music_navigation_history (track_id);

-- Playback History records actual playback sessions/instances.
-- `playback_instance_id` UNIQUE prevents duplicate Play Count or history entries on event races.
CREATE TABLE IF NOT EXISTS music_playback_history (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    source_id TEXT NOT NULL REFERENCES music_sources(id) ON DELETE CASCADE,
    playback_instance_id TEXT NOT NULL UNIQUE CHECK (length(trim(playback_instance_id)) > 0),
    track_id TEXT NULL REFERENCES music_tracks(id) ON DELETE SET NULL,
    snapshot_title TEXT NOT NULL CHECK (length(trim(snapshot_title)) > 0),
    snapshot_artist TEXT NOT NULL DEFAULT '',
    snapshot_duration_ms INTEGER NULL
        CHECK (snapshot_duration_ms IS NULL OR snapshot_duration_ms >= 0),
    started_at TEXT NOT NULL,
    played_ms INTEGER NOT NULL DEFAULT 0 CHECK (played_ms >= 0),
    counted_play INTEGER NOT NULL DEFAULT 0 CHECK (counted_play IN (0, 1)),
    ended_reason TEXT NULL
        CHECK (ended_reason IS NULL OR ended_reason IN ('natural', 'skipped', 'stopped', 'switched', 'error'))
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_playback_history_recent
    ON music_playback_history (source_id, started_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_music_playback_history_track_id
    ON music_playback_history (track_id);

-- Recently Played: one entry per logical track per source, capped at 100 entries FIFO.
CREATE TABLE IF NOT EXISTS music_recently_played (
    source_id TEXT NOT NULL REFERENCES music_sources(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL REFERENCES music_tracks(id) ON DELETE CASCADE,
    snapshot_title TEXT NOT NULL CHECK (length(trim(snapshot_title)) > 0),
    snapshot_artist TEXT NOT NULL DEFAULT '',
    snapshot_duration_ms INTEGER NULL
        CHECK (snapshot_duration_ms IS NULL OR snapshot_duration_ms >= 0),
    last_played_at TEXT NOT NULL,
    seq INTEGER NOT NULL,
    PRIMARY KEY (source_id, track_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_recently_played_order
    ON music_recently_played (source_id, seq DESC);

-- Play Count statistics per logical Track ID (incremented only after 30s actual playback).
CREATE TABLE IF NOT EXISTS music_play_statistics (
    track_id TEXT PRIMARY KEY NOT NULL REFERENCES music_tracks(id) ON DELETE CASCADE,
    play_count INTEGER NOT NULL DEFAULT 0 CHECK (play_count >= 0),
    total_played_ms INTEGER NOT NULL DEFAULT 0 CHECK (total_played_ms >= 0),
    last_counted_at TEXT NULL,
    updated_at TEXT NOT NULL
) STRICT;
"#,
    },
    Migration {
        version: 4,
        name: "004_music_library_scan_schema",
        sql: r#"
CREATE TABLE IF NOT EXISTS music_scan_jobs (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    folder_id TEXT NULL REFERENCES music_folders(id) ON DELETE SET NULL,
    scan_mode TEXT NOT NULL CHECK (scan_mode IN ('initial', 'incremental', 'full')),
    status TEXT NOT NULL
        CHECK (status IN ('queued', 'running', 'completed', 'cancelled', 'failed', 'interrupted')),
    discovered_count INTEGER NOT NULL DEFAULT 0 CHECK (discovered_count >= 0),
    indexed_count INTEGER NOT NULL DEFAULT 0 CHECK (indexed_count >= 0),
    skipped_count INTEGER NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
    failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
    current_path TEXT NULL,
    error_summary_json TEXT NOT NULL DEFAULT '[]',
    started_at TEXT NOT NULL,
    finished_at TEXT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_scan_jobs_folder_status
    ON music_scan_jobs (folder_id, status);
CREATE INDEX IF NOT EXISTS idx_music_scan_jobs_started_at
    ON music_scan_jobs (started_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS music_duplicate_groups (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    match_kind TEXT NOT NULL CHECK (match_kind IN ('exact_bytes', 'metadata_candidate')),
    group_key TEXT NOT NULL CHECK (length(trim(group_key)) > 0),
    primary_asset_id TEXT NULL REFERENCES music_file_assets(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_music_dup_groups_kind_key
    ON music_duplicate_groups (match_kind, group_key);

CREATE TABLE IF NOT EXISTS music_duplicate_group_assets (
    group_id TEXT NOT NULL REFERENCES music_duplicate_groups(id) ON DELETE CASCADE,
    asset_id TEXT NOT NULL REFERENCES music_file_assets(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, asset_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_dup_group_assets_asset_id
    ON music_duplicate_group_assets (asset_id);
"#,
    },
    Migration {
        version: 5,
        name: "005_music_metadata_artwork_schema",
        sql: r#"
ALTER TABLE music_sources
    ADD COLUMN artwork_cache_key TEXT NULL;

ALTER TABLE music_artwork_cache
    ADD COLUMN content_sha256 TEXT NULL;

ALTER TABLE music_artwork_cache
    ADD COLUMN access_seq INTEGER NOT NULL DEFAULT 0 CHECK (access_seq >= 0);

CREATE INDEX IF NOT EXISTS idx_music_artwork_cache_sha256
    ON music_artwork_cache (content_sha256) WHERE content_sha256 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_music_artwork_cache_lru_seq
    ON music_artwork_cache (access_seq ASC, last_accessed_at ASC);
"#,
    },
    Migration {
        version: 6,
        name: "006_artist_artwork_metadata",
        sql: r#"
ALTER TABLE music_artists
    ADD COLUMN artwork_source TEXT NULL
        CHECK (artwork_source IS NULL OR artwork_source IN ('manual', 'online', 'auto'));

ALTER TABLE music_artists
    ADD COLUMN artwork_attribution TEXT NULL;

ALTER TABLE music_artists
    ADD COLUMN artwork_source_url TEXT NULL;
"#,
    },
    Migration {
        version: 7,
        name: "007_music_lyrics_schema",
        sql: r#"
-- Dedicated lyrics table referencing canonical `music_tracks(id)`.
-- Preserves `music_tracks` schema, implicit rowid, and FTS5 triggers untouched.
-- Transient `provider_error` statuses are intentionally excluded from CHECK.
CREATE TABLE IF NOT EXISTS music_track_lyrics (
    track_id TEXT PRIMARY KEY NOT NULL
        REFERENCES music_tracks(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'unavailable'
        CHECK (status IN (
            'available',
            'confirmed_instrumental',
            'provider_instrumental',
            'unavailable',
            'unsupported_format'
        )),
    sync_kind TEXT NOT NULL DEFAULT 'none'
        CHECK (sync_kind IN ('none', 'plain', 'line_synced', 'word_synced')),
    raw_format TEXT NULL
        CHECK (raw_format IS NULL OR raw_format IN ('plain', 'lrc', 'enhanced_lrc', 'ttml')),
    source_kind TEXT NOT NULL
        CHECK (source_kind IN (
            'user_created',
            'clipboard_paste',
            'file_import',
            'embedded',
            'sidecar',
            'online_provider'
        )),
    raw_text TEXT NULL,
    parsed_json TEXT NULL,
    language TEXT NULL,
    offset_ms INTEGER NOT NULL DEFAULT 0
        CHECK (offset_ms >= -60000 AND offset_ms <= 60000),
    user_edited INTEGER NOT NULL DEFAULT 0 CHECK (user_edited IN (0, 1)),
    lock_auto_overwrite INTEGER NOT NULL DEFAULT 0 CHECK (lock_auto_overwrite IN (0, 1)),
    edited_at TEXT NULL,
    instrumental_evidence TEXT NULL
        CHECK (instrumental_evidence IS NULL OR instrumental_evidence IN (
            'user_confirmed',
            'provider_flag'
        )),
    provider_id TEXT NULL,
    provider_name TEXT NULL,
    provider_track_ref TEXT NULL,
    source_ref TEXT NULL,
    attribution TEXT NULL,
    status_detail TEXT NULL,
    last_checked_at TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (
        (status != 'available') OR (sync_kind != 'none')
    ),
    CHECK (
        (status != 'confirmed_instrumental')
        OR (instrumental_evidence IS 'user_confirmed')
    ),
    CHECK (
        (status != 'provider_instrumental')
        OR (instrumental_evidence IS 'provider_flag')
    ),
    CHECK (
        (status NOT IN ('available', 'unavailable', 'unsupported_format'))
        OR (instrumental_evidence IS NULL)
    ),
    CHECK (
        (status NOT IN ('confirmed_instrumental', 'provider_instrumental', 'unavailable', 'unsupported_format'))
        OR (sync_kind = 'none')
    )
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_track_lyrics_status
    ON music_track_lyrics (status, sync_kind);
CREATE INDEX IF NOT EXISTS idx_music_track_lyrics_source
    ON music_track_lyrics (source_kind, provider_id);
CREATE INDEX IF NOT EXISTS idx_music_track_lyrics_protected
    ON music_track_lyrics (user_edited, lock_auto_overwrite)
    WHERE user_edited = 1 OR lock_auto_overwrite = 1;
"#,
    },
    Migration {
        version: 8,
        name: "008_youtube_music_sources_and_external_tracks",
        sql: r#"
CREATE TABLE music_sources_v8 (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    source_type TEXT NOT NULL CHECK (source_type IN ('local', 'youtube_music', 'spotify', 'windows_media')),
    display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
    enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'disconnected'
        CHECK (status IN ('ready', 'connected', 'disconnected', 'unavailable', 'error')),
    last_error TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    artwork_cache_key TEXT NULL
) STRICT;

INSERT INTO music_sources_v8 (id, source_type, display_name, enabled, status, last_error, created_at, updated_at, artwork_cache_key)
SELECT
    id,
    source_type,
    display_name,
    CASE WHEN id = 'spotify' THEN 0 ELSE enabled END,
    CASE WHEN id = 'spotify' THEN 'unavailable' ELSE status END,
    CASE
        WHEN id = 'spotify' AND last_error IS NULL THEN 'Deprecated: replaced by YouTube Music.'
        ELSE last_error
    END,
    created_at,
    updated_at,
    artwork_cache_key
FROM music_sources;

DROP TABLE music_sources;
ALTER TABLE music_sources_v8 RENAME TO music_sources;

CREATE UNIQUE INDEX IF NOT EXISTS idx_music_sources_type
    ON music_sources (source_type);

-- Dedicated 1:1 external track metadata table keeping YouTube Music strictly isolated
-- from local library folders, file assets, and scanner/watcher workflows.
-- Stream URLs (*.googlevideo.com) and stream_cache temp paths are strictly forbidden.
CREATE TABLE IF NOT EXISTS music_external_tracks (
    track_id TEXT PRIMARY KEY NOT NULL
        REFERENCES music_tracks(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('youtube_music')),
    external_id TEXT NOT NULL CHECK (length(trim(external_id)) = 11),
    thumbnail_url TEXT NULL CHECK (
        thumbnail_url IS NULL
        OR (
            thumbnail_url LIKE 'https://%'
            AND lower(thumbnail_url) NOT LIKE '%googlevideo.com%'
            AND lower(thumbnail_url) NOT LIKE '%stream_cache%'
        )
    ),
    artwork_cache_key TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (provider, external_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_external_tracks_provider
    ON music_external_tracks (provider, created_at DESC);

CREATE TABLE IF NOT EXISTS music_youtube_settings (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    ytdlp_custom_path TEXT NULL,
    updated_at TEXT NOT NULL
) STRICT;
"#,
    },
    Migration {
        version: 9,
        name: "009_music_listening_events",
        sql: r#"
-- Combined listening history events for Local + YouTube Music statistics.
-- Uses `ON DELETE SET NULL` with metadata snapshots so deleting a track never breaks stats.
-- Stream URLs (`googlevideo.com`, `http(s)://`) and `stream_cache` paths are strictly forbidden.
CREATE TABLE IF NOT EXISTS music_listening_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track_id TEXT NULL REFERENCES music_tracks(id) ON DELETE SET NULL,
    source_id TEXT NOT NULL CHECK (length(trim(source_id)) > 0),
    title_snapshot TEXT NOT NULL CHECK (length(trim(title_snapshot)) > 0),
    artist_snapshot TEXT NOT NULL DEFAULT '',
    album_snapshot TEXT NOT NULL DEFAULT '',
    genre_snapshot TEXT NULL,
    artwork_cache_key TEXT NULL CHECK (
        artwork_cache_key IS NULL
        OR (
            lower(artwork_cache_key) NOT LIKE '%googlevideo.com%'
            AND lower(artwork_cache_key) NOT LIKE '%stream_cache%'
            AND lower(artwork_cache_key) NOT LIKE 'http://%'
            AND lower(artwork_cache_key) NOT LIKE 'https://%'
        )
    ),
    duration_ms INTEGER NULL CHECK (duration_ms IS NULL OR duration_ms >= 0),
    started_at INTEGER NOT NULL CHECK (started_at >= 0),
    ended_at INTEGER NOT NULL CHECK (ended_at >= started_at),
    listened_ms INTEGER NOT NULL CHECK (listened_ms >= 0),
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1))
) STRICT;

CREATE INDEX IF NOT EXISTS idx_music_listening_events_started_at
    ON music_listening_events (started_at);
CREATE INDEX IF NOT EXISTS idx_music_listening_events_source_started_at
    ON music_listening_events (source_id, started_at);
"#,
    },
    Migration {
        version: 10,
        name: "010_focus_sessions_and_goal",
        sql: r#"
CREATE TABLE IF NOT EXISTS focus_sessions (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    planned_duration_secs INTEGER NOT NULL CHECK (planned_duration_secs > 0),
    elapsed_secs INTEGER NOT NULL CHECK (elapsed_secs >= 0),
    status TEXT NOT NULL CHECK (status IN ('completed', 'cancelled')),
    linked_task_id TEXT NULL REFERENCES tasks(id) ON DELETE SET NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT NOT NULL,
    CHECK (ended_at >= started_at)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_focus_sessions_started_at
    ON focus_sessions (started_at DESC);
CREATE INDEX IF NOT EXISTS idx_focus_sessions_ended_at
    ON focus_sessions (ended_at DESC);

ALTER TABLE app_settings
    ADD COLUMN focus_daily_goal_minutes INTEGER NOT NULL DEFAULT 240
    CHECK (focus_daily_goal_minutes BETWEEN 15 AND 720);
"#,
    },
    Migration {
        version: 11,
        name: "011_habits_and_logs",
        sql: r#"
CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'book-open' CHECK (length(trim(icon)) > 0),
    color_token TEXT NOT NULL DEFAULT 'blue'
        CHECK (color_token IN ('blue', 'purple', 'green', 'amber', 'rose', 'cyan')),
    schedule_days TEXT NOT NULL DEFAULT '1,2,3,4,5,6,7' CHECK (length(trim(schedule_days)) > 0),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_habits_sort
    ON habits (sort_order ASC, created_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS habit_logs (
    habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    log_date TEXT NOT NULL CHECK (length(log_date) = 10),
    completed_at TEXT NOT NULL,
    PRIMARY KEY (habit_id, log_date)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_habit_logs_log_date
    ON habit_logs (log_date);
"#,
    },
    Migration {
        version: 12,
        name: "012_theme_studio_and_appearance",
        sql: r#"
CREATE TABLE IF NOT EXISTS custom_themes (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    base_mode TEXT NOT NULL CHECK (base_mode IN ('dark', 'light')),
    base_preset_id TEXT NOT NULL CHECK (length(trim(base_preset_id)) > 0),
    accent_color TEXT NOT NULL CHECK (length(trim(accent_color)) > 0),
    token_overrides_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_custom_themes_updated_at
    ON custom_themes (updated_at DESC, name COLLATE NOCASE ASC);

CREATE TABLE app_settings_v12 (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light', 'system')),
    active_theme_id TEXT NOT NULL DEFAULT 'orbit-dark' CHECK (length(trim(active_theme_id)) > 0),
    sidebar_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (sidebar_collapsed IN (0, 1)),
    reduced_motion_override INTEGER NULL CHECK (reduced_motion_override IS NULL OR reduced_motion_override IN (0, 1)),
    focus_daily_goal_minutes INTEGER NOT NULL DEFAULT 240 CHECK (focus_daily_goal_minutes BETWEEN 15 AND 720),
    accent_color_override TEXT NULL,
    token_overrides_json TEXT NOT NULL DEFAULT '{}',
    mountain_backdrop INTEGER NOT NULL DEFAULT 1 CHECK (mountain_backdrop IN (0, 1)),
    reduce_transparency INTEGER NOT NULL DEFAULT 0 CHECK (reduce_transparency IN (0, 1)),
    reduce_motion INTEGER NOT NULL DEFAULT 0 CHECK (reduce_motion IN (0, 1)),
    updated_at TEXT NOT NULL
) STRICT;

INSERT INTO app_settings_v12 (
    id, theme_mode, active_theme_id, sidebar_collapsed,
    reduced_motion_override, focus_daily_goal_minutes, updated_at
)
SELECT
    id, theme_mode, active_theme_id, sidebar_collapsed,
    reduced_motion_override, focus_daily_goal_minutes, updated_at
FROM app_settings;

DROP TABLE app_settings;
ALTER TABLE app_settings_v12 RENAME TO app_settings;
"#,
    },
    Migration {
        version: 13,
        name: "013_orbit_bar_settings",
        sql: r#"
CREATE TABLE IF NOT EXISTS orbit_bar_settings (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    config_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;
"#,
    },
    Migration {
        version: 14,
        name: "014_desktop_customization_and_preferences",
        sql: r#"
CREATE TABLE IF NOT EXISTS desktop_customization_settings (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    cursor_config_json TEXT NOT NULL,
    singularity_config_json TEXT NOT NULL,
    general_config_json TEXT NOT NULL,
    notifications_config_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;
"#,
    },
    Migration {
        version: 15,
        name: "015_widget_center",
        sql: r#"
CREATE TABLE IF NOT EXISTS widget_center_settings (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    config_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;
"#,
    },
];

pub fn ensure_migrations_table(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        ) STRICT;
        "#,
    )
    .map_err(|err| AppError::from_sqlite(err, "schema_migrations"))
}

pub fn current_schema_version(conn: &Connection) -> AppResult<i64> {
    let has_table: Option<String> = conn
        .query_row(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, "schema inspection"))?;

    if has_table.is_none() {
        let user_version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(|err| AppError::from_sqlite(err, "schema version check"))?;
        return Ok(user_version);
    }

    let version: Option<i64> = conn
        .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .map_err(|err| AppError::from_sqlite(err, "schema version check"))?;
    Ok(version.unwrap_or(0))
}

fn applied_versions(tx: &Transaction<'_>) -> AppResult<HashSet<i64>> {
    let mut stmt = tx
        .prepare("SELECT version FROM schema_migrations ORDER BY version ASC")
        .map_err(|err| AppError::from_sqlite(err, "schema_migrations"))?;
    let rows = stmt
        .query_map([], |row| row.get::<_, i64>(0))
        .map_err(|err| AppError::from_sqlite(err, "schema_migrations"))?;

    let mut set = HashSet::new();
    for row in rows {
        set.insert(row.map_err(|err| AppError::from_sqlite(err, "schema_migrations"))?);
    }
    Ok(set)
}

fn seed_baseline_config_rows(tx: &Transaction<'_>, timestamp: &str) -> AppResult<()> {
    tx.execute(
        r#"
        INSERT OR IGNORE INTO app_settings
            (id, theme_mode, active_theme_id, sidebar_collapsed, reduced_motion_override, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        "#,
        params![1_i64, "dark", "orbit-dark", 0_i64, Value::Null, timestamp],
    )
    .map_err(|err| AppError::from_sqlite(err, "app_settings seed"))?;

    tx.execute(
        r#"
        INSERT OR IGNORE INTO themes
            (id, name, mode, built_in, tokens_json, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        "#,
        params![
            "orbit-dark",
            "ORBIT Dark",
            "dark",
            1_i64,
            "{}",
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, "themes seed"))?;

    tx.execute(
        r#"
        INSERT OR IGNORE INTO themes
            (id, name, mode, built_in, tokens_json, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        "#,
        params![
            "orbit-light",
            "ORBIT Light (Provisional)",
            "light",
            1_i64,
            "{}",
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, "themes seed"))?;

    Ok(())
}

fn seed_music_baseline_rows_v2(tx: &Transaction<'_>, timestamp: &str) -> AppResult<()> {
    let sources = [
        ("local", "local", "ORBIT Local Audio Library", 1_i64, "ready"),
        ("spotify", "spotify", "Spotify", 0_i64, "disconnected"),
        (
            "windows_media",
            "windows_media",
            "Windows Media Session",
            0_i64,
            "unavailable",
        ),
    ];

    for (id, source_type, display_name, enabled, status) in sources {
        tx.execute(
            r#"
            INSERT OR IGNORE INTO music_sources
                (id, source_type, display_name, enabled, status, last_error, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, ?7)
            "#,
            params![id, source_type, display_name, enabled, status, timestamp, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "music_sources seed"))?;

        tx.execute(
            r#"
            INSERT OR IGNORE INTO music_source_preferences (source_id, volume, muted, updated_at)
            VALUES (?1, 100, 0, ?2)
            "#,
            params![id, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "music_source_preferences seed"))?;
    }

    tx.execute(
        r#"
        INSERT OR IGNORE INTO music_settings
            (id, active_source_id, eco_mode, crossfade_enabled, crossfade_duration_ms,
             watcher_enabled, windows_media_enabled, output_device_id, library_view_mode, updated_at)
        VALUES (1, 'local', 'auto', 0, 0, 1, 0, NULL, 'list', ?1)
        "#,
        params![timestamp],
    )
    .map_err(|err| AppError::from_sqlite(err, "music_settings seed"))?;

    let view_defaults = [
        ("home", "recent", "desc", "grid"),
        ("library", "title", "asc", "list"),
        ("albums", "title", "asc", "grid"),
        ("artists", "name", "asc", "grid"),
        ("playlists", "name", "asc", "grid"),
        ("queue", "position", "asc", "list"),
        ("sources", "name", "asc", "list"),
    ];

    for (view_key, sort_by, sort_dir, layout_mode) in view_defaults {
        tx.execute(
            r#"
            INSERT OR IGNORE INTO music_view_preferences (view_key, sort_by, sort_dir, layout_mode, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            "#,
            params![view_key, sort_by, sort_dir, layout_mode, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "music_view_preferences seed"))?;
    }

    Ok(())
}

fn seed_music_playback_baseline_rows_v3(tx: &Transaction<'_>, timestamp: &str) -> AppResult<()> {
    for source_id in ["local", "spotify", "windows_media"] {
        tx.execute(
            r#"
            INSERT OR IGNORE INTO music_queue_sessions
                (source_id, current_queue_item_id, current_track_id, current_snapshot_title,
                 current_snapshot_artist, current_snapshot_duration_ms, position_ms,
                 shuffle_enabled, repeat_mode, cycle_generation, history_pointer_id, updated_at)
            VALUES (?1, NULL, NULL, NULL, '', NULL, 0, 0, 'off', 0, NULL, ?2)
            "#,
            params![source_id, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "music_queue_sessions seed"))?;
    }
    Ok(())
}

fn seed_music_baseline_rows(tx: &Transaction<'_>, timestamp: &str) -> AppResult<()> {
    let sources = [
        ("local", "local", "ORBIT Local Audio Library", 1_i64, "ready"),
        ("youtube_music", "youtube_music", "YouTube Music", 0_i64, "disconnected"),
        ("spotify", "spotify", "Spotify (Deprecated)", 0_i64, "unavailable"),
        (
            "windows_media",
            "windows_media",
            "Windows Media Session",
            0_i64,
            "unavailable",
        ),
    ];

    for (id, source_type, display_name, enabled, status) in sources {
        tx.execute(
            r#"
            INSERT OR IGNORE INTO music_sources
                (id, source_type, display_name, enabled, status, last_error, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, ?7)
            "#,
            params![id, source_type, display_name, enabled, status, timestamp, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "music_sources seed"))?;

        tx.execute(
            r#"
            INSERT OR IGNORE INTO music_source_preferences (source_id, volume, muted, updated_at)
            VALUES (?1, 100, 0, ?2)
            "#,
            params![id, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "music_source_preferences seed"))?;
    }

    tx.execute(
        r#"
        INSERT OR IGNORE INTO music_settings
            (id, active_source_id, eco_mode, crossfade_enabled, crossfade_duration_ms,
             watcher_enabled, windows_media_enabled, output_device_id, library_view_mode, updated_at)
        VALUES (1, 'local', 'auto', 0, 0, 1, 0, NULL, 'list', ?1)
        "#,
        params![timestamp],
    )
    .map_err(|err| AppError::from_sqlite(err, "music_settings seed"))?;

    let view_defaults = [
        ("home", "recent", "desc", "grid"),
        ("library", "title", "asc", "list"),
        ("albums", "title", "asc", "grid"),
        ("artists", "name", "asc", "grid"),
        ("playlists", "name", "asc", "grid"),
        ("queue", "position", "asc", "list"),
        ("sources", "name", "asc", "list"),
    ];

    for (view_key, sort_by, sort_dir, layout_mode) in view_defaults {
        tx.execute(
            r#"
            INSERT OR IGNORE INTO music_view_preferences (view_key, sort_by, sort_dir, layout_mode, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            "#,
            params![view_key, sort_by, sort_dir, layout_mode, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "music_view_preferences seed"))?;
    }

    tx.execute(
        r#"
        INSERT OR IGNORE INTO music_youtube_settings (id, ytdlp_custom_path, updated_at)
        VALUES (1, NULL, ?1)
        "#,
        params![timestamp],
    )
    .map_err(|err| AppError::from_sqlite(err, "music_youtube_settings seed"))?;

    Ok(())
}

fn seed_music_playback_baseline_rows(tx: &Transaction<'_>, timestamp: &str) -> AppResult<()> {
    for source_id in ["local", "youtube_music", "spotify", "windows_media"] {
        tx.execute(
            r#"
            INSERT OR IGNORE INTO music_queue_sessions
                (source_id, current_queue_item_id, current_track_id, current_snapshot_title,
                 current_snapshot_artist, current_snapshot_duration_ms, position_ms,
                 shuffle_enabled, repeat_mode, cycle_generation, history_pointer_id, updated_at)
            VALUES (?1, NULL, NULL, NULL, '', NULL, 0, 0, 'off', 0, NULL, ?2)
            "#,
            params![source_id, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "music_queue_sessions seed"))?;
    }
    Ok(())
}
/// and returns `(current_version, needs_migration)`.
pub fn inspect_schema_compatibility(conn: &Connection) -> AppResult<(i64, bool)> {
    let version = current_schema_version(conn)?;
    if version > LATEST_SCHEMA_VERSION {
        return Err(AppError::storage(
            "This local database was created by a newer version of ORBIT. Please update ORBIT before opening it.",
        ));
    }
    Ok((version, version < LATEST_SCHEMA_VERSION))
}

/// Applies pending schema migrations idempotently inside atomic transactions.
/// Refuses to downgrade databases written by newer application versions.
pub fn run_migrations(conn: &mut Connection) -> AppResult<i64> {
    let (version, _) = inspect_schema_compatibility(conn)?;
    if version == LATEST_SCHEMA_VERSION {
        ensure_migrations_table(conn)?;
        // Ensure baseline config rows exist without overwriting any existing user rows.
        let tx = conn
            .transaction()
            .map_err(|err| AppError::from_sqlite(err, "migration transaction"))?;
        let timestamp = now_utc_iso();
        seed_baseline_config_rows(&tx, &timestamp)?;
        seed_music_baseline_rows(&tx, &timestamp)?;
        seed_music_playback_baseline_rows(&tx, &timestamp)?;
        tx.commit()
            .map_err(|err| AppError::from_sqlite(err, "migration commit"))?;
        return Ok(version);
    }

    ensure_migrations_table(conn)?;

    for migration in MIGRATIONS {
        let needs_fk_suspend = migration.version == 8;
        if needs_fk_suspend {
            conn.execute_batch("PRAGMA foreign_keys = OFF;")
                .map_err(|err| AppError::from_sqlite(err, "disable foreign keys for v8 rebuild"))?;
        }

        let step_result: AppResult<()> = (|| {
            let tx = conn
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .map_err(|err| AppError::from_sqlite(err, "migration transaction"))?;

            let applied = applied_versions(&tx)?;
            if applied.contains(&migration.version) {
                return Ok(());
            }

            tx.execute_batch(migration.sql)
                .map_err(|err| AppError::from_sqlite(err, migration.name))?;

            let timestamp = now_utc_iso();
            if migration.version == 1 {
                seed_baseline_config_rows(&tx, &timestamp)?;
            }
            if migration.version == 2 {
                seed_music_baseline_rows_v2(&tx, &timestamp)?;
            }
            if migration.version == 3 {
                seed_music_playback_baseline_rows_v3(&tx, &timestamp)?;
            }
            if migration.version == 8 {
                seed_music_baseline_rows(&tx, &timestamp)?;
                seed_music_playback_baseline_rows(&tx, &timestamp)?;
            }

            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
                params![migration.version, migration.name, timestamp],
            )
            .map_err(|err| AppError::from_sqlite(err, "schema_migrations"))?;

            // `PRAGMA user_version` does not accept bound parameters in SQLite;
            // `migration.version` is a compile-time constant integer literal.
            let pragma_sql = format!("PRAGMA user_version = {}", migration.version);
            tx.execute_batch(&pragma_sql)
                .map_err(|err| AppError::from_sqlite(err, "schema version update"))?;

            tx.commit()
                .map_err(|err| AppError::from_sqlite(err, "migration commit"))?;
            Ok(())
        })();

        if needs_fk_suspend {
            let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
        }
        step_result?;

        if needs_fk_suspend {
            let fk_violation: Option<String> = conn
                .query_row("PRAGMA foreign_key_check;", [], |r| r.get::<_, String>(0))
                .optional()
                .map_err(|err| AppError::from_sqlite(err, "v8 foreign_key_check"))?;
            if let Some(table) = fk_violation {
                return Err(AppError::storage(format!(
                    "Database integrity check found broken foreign key in {table} after v8 migration."
                )));
            }
        }
    }

    current_schema_version(conn)
}
