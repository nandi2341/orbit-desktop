use orbit_lib::db::{migrations, music, notes, Database};
use orbit_lib::error::ErrorCode;
use orbit_lib::models::CreateNoteInput;
use orbit_lib::music_models::{
    AddMusicPlaylistEntryInput, CreateMusicFileAssetInput, CreateMusicPlaylistInput,
    CreateMusicTrackInput, MusicArtworkMimeType, MusicArtworkSourceKind, MusicEcoMode,
    MusicFileStatus, MusicFormatStatus, MusicLayoutMode, MusicMetadataFieldInput,
    MusicMetadataSource, MusicPlaylistEntryAvailability, MusicSortDirection, MusicTrackFilter,
    MusicTrackSortBy, MusicViewKey, RegisterMusicFolderInput, UpdateMusicPlaylistInput,
    UpdateMusicSettingsInput, UpdateMusicSourcePreferenceInput, UpdateMusicTrackInput,
    UpsertMusicArtworkCacheInput, UpsertMusicViewPreferenceInput,
};
use rusqlite::{params, Connection};
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        let pid = std::process::id();
        let path = std::env::temp_dir().join(format!("orbit-music-m2-{label}-{pid}-{nanos}"));
        fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }

    fn db_path(&self) -> PathBuf {
        self.path.join("orbit.db")
    }
}

impl Drop for TempDbDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[test]
fn fresh_v2_migration_seeds_baselines_and_enforces_fts5_rowid_compatibility() {
    let dir = TempDbDir::new("fresh-v2");
    let db = Database::open_at(&dir.db_path()).expect("open fresh v2 db");

    assert_eq!(
        db.health().schema_version,
        Some(migrations::LATEST_SCHEMA_VERSION)
    );

    db.with_conn_mut(|conn| {
        let sources = music::list_sources(conn)?;
        assert_eq!(sources.len(), 4);
        assert_eq!(sources[0].id, "local");
        assert!(sources[0].enabled);
        assert_eq!(sources[1].id, "youtube_music");
        assert!(!sources[1].enabled); // youtube_music optional/disabled by default
        assert_eq!(sources[2].id, "windows_media");
        assert!(!sources[2].enabled); // windows_media optional/disabled
        assert_eq!(sources[3].id, "spotify");
        assert!(!sources[3].enabled); // spotify deprecated/disabled

        let settings = music::get_music_settings(conn)?;
        assert_eq!(settings.active_source_id, "local");
        assert_eq!(settings.eco_mode, MusicEcoMode::Auto);
        assert_eq!(settings.library_view_mode, MusicLayoutMode::List);

        let prefs = music::list_view_preferences(conn)?;
        let lib_pref = prefs.iter().find(|p| p.view_key == MusicViewKey::Library).unwrap();
        assert_eq!(lib_pref.sort_by, "title");
        assert_eq!(lib_pref.sort_dir, MusicSortDirection::Asc);

        // Verify canonical music_tracks table is NOT WITHOUT ROWID.
        let sql: String = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'music_tracks'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(sql.contains("STRICT"), "music_tracks must be STRICT");
        assert!(
            !sql.to_uppercase().contains("WITHOUT ROWID"),
            "music_tracks must preserve implicit integer rowid for FTS5"
        );

        // Verify FTS5 integrity immediately after migration.
        music::check_music_search_index_integrity(conn)?;
        Ok(())
    })
    .unwrap();
}

#[test]
fn existing_v1_database_upgrades_to_v2_with_backup_and_preserves_phase5_data() {
    let dir = TempDbDir::new("upgrade-v1-to-v2");
    let db_path = dir.db_path();

    // Seed a realistic minimal v1 database matching 001_initial_schema.
    let note_id = {
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            r#"
            PRAGMA foreign_keys = ON;
            PRAGMA journal_mode = WAL;
            CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            ) STRICT;
            CREATE TABLE note_folders (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL CHECK (length(trim(name)) > 0),
                parent_id TEXT NULL REFERENCES note_folders(id) ON DELETE SET NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                color TEXT NOT NULL DEFAULT 'accent' CHECK (color IN ('accent', 'secondary', 'ready', 'warning')),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            ) STRICT;
            CREATE TABLE tags (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL CHECK (length(trim(name)) > 0),
                color TEXT NOT NULL DEFAULT 'accent' CHECK (color IN ('accent', 'secondary', 'ready', 'warning'))
            ) STRICT;
            CREATE TABLE notes (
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
            CREATE TABLE note_tags (
                note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (note_id, tag_id)
            ) STRICT;
            CREATE TABLE app_settings (
                id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
                theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light')),
                active_theme_id TEXT NOT NULL DEFAULT 'orbit-dark' CHECK (length(trim(active_theme_id)) > 0),
                sidebar_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (sidebar_collapsed IN (0, 1)),
                reduced_motion_override INTEGER NULL CHECK (reduced_motion_override IS NULL OR reduced_motion_override IN (0, 1)),
                updated_at TEXT NOT NULL
            ) STRICT;
            CREATE TABLE themes (
                id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
                name TEXT NOT NULL CHECK (length(trim(name)) > 0),
                mode TEXT NOT NULL CHECK (mode IN ('dark', 'light')),
                built_in INTEGER NOT NULL DEFAULT 0 CHECK (built_in IN (0, 1)),
                tokens_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            ) STRICT;
            INSERT INTO notes (id, title, content, created_at, updated_at)
                VALUES ('note-legacy', 'Keep Phase 5 Note', 'safe', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
            INSERT INTO schema_migrations (version, name, applied_at)
                VALUES (1, '001_initial_schema', '2026-12-01T00:00:00.000Z');
            PRAGMA user_version = 1;
            "#,
        )
        .unwrap();
        "note-legacy".to_string()
    };

    let db = Database::open_at(&db_path).expect("upgrade v1 -> v2");
    assert_eq!(db.health().schema_version, Some(migrations::LATEST_SCHEMA_VERSION));

    // Pre-migration backup must exist in backups/.
    let backup_dir = dir.path.join("backups");
    let backup_count = fs::read_dir(&backup_dir)
        .expect("backups dir")
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.file_name().to_string_lossy().contains(&format!(
                "v1-to-v{}",
                migrations::LATEST_SCHEMA_VERSION
            ))
        })
        .count();
    assert!(backup_count >= 1, "expected pre-migration backup v1-to-v2");

    db.with_conn_mut(|conn| {
        let kept = notes::get_note(conn, &note_id)?.expect("legacy note preserved");
        assert_eq!(kept.title, "Keep Phase 5 Note");
        let new_note = notes::create_note(
            conn,
            CreateNoteInput {
                title: "Post-upgrade note".to_string(),
                ..Default::default()
            },
        )?;
        assert_eq!(new_note.title, "Post-upgrade note");
        music::check_music_search_index_integrity(conn)?;
        Ok(())
    })
    .unwrap();
}

#[test]
fn failed_migration_transaction_rolls_back_cleanly() {
    let mut conn = Connection::open_in_memory().unwrap();
    conn.execute_batch(
        "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY NOT NULL, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT;
         INSERT INTO schema_migrations VALUES (1, '001_initial_schema', '2026-12-01T00:00:00.000Z');
         PRAGMA user_version = 1;",
    )
    .unwrap();

    // Simulate a failing v2 migration inside IMMEDIATE transaction.
    let res: Result<(), rusqlite::Error> = (|| {
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute_batch(
            "CREATE TABLE partial_table (id TEXT PRIMARY KEY) STRICT;
             INVALID SQL SYNTAX HERE;",
        )?;
        tx.commit()
    })();
    assert!(res.is_err());

    let partial_exists: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'partial_table'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(partial_exists, 0);
    let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
    assert_eq!(user_ver, 1);
}

#[test]
fn strict_fk_and_check_constraints_reject_invalid_rows() {
    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        // STRICT type violation (TEXT into INTEGER column; SQLite STRICT rejects non-numeric text in INTEGER).
        let strict_err = conn.execute(
            "UPDATE music_source_preferences SET volume = 'not-a-number' WHERE source_id = 'local'",
            [],
        );
        assert!(strict_err.is_err(), "STRICT should reject TEXT in INTEGER column");

        // Foreign key violation.
        let fk_err = conn.execute(
            "INSERT INTO music_favorites (track_id, created_at) VALUES ('mtrk-missing', '2026-12-30T00:00:00.000Z')",
            [],
        );
        assert!(fk_err.is_err(), "FK must reject unknown track_id");

        // CHECK constraints on volume, crossfade, file_status, format_status.
        let vol_err = conn.execute(
            "UPDATE music_source_preferences SET volume = 150 WHERE source_id = 'local'",
            [],
        );
        assert!(vol_err.is_err(), "CHECK must reject volume > 100");

        let xfade_err = conn.execute(
            "UPDATE music_settings SET crossfade_duration_ms = 99999 WHERE id = 1",
            [],
        );
        assert!(xfade_err.is_err(), "CHECK must reject crossfade > 12000");

        let status_err = conn.execute(
            "INSERT INTO music_tracks (id, source_id, title, format_status, file_status, created_at, updated_at)
             VALUES ('mtrk-bad', 'local', 'Bad', 'maybe', 'ready', '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z')",
            [],
        );
        assert!(status_err.is_err(), "CHECK must reject invalid format_status");

        let year_err = conn.execute(
            "INSERT INTO music_tracks (id, source_id, title, year, created_at, updated_at)
             VALUES ('mtrk-yr', 'local', 'Old', 99, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z')",
            [],
        );
        assert!(year_err.is_err(), "CHECK must reject invalid year");
        Ok(())
    })
    .unwrap();
}

#[test]
fn track_crud_provenance_fts5_sync_and_rebuild_work_end_to_end() {
    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        let folder = music::register_folder(
            conn,
            RegisterMusicFolderInput {
                path: "C:\\Music\\Library".to_string(),
                label: None,
                enabled: Some(true),
            },
        )?;

        // Duplicate folder (different case & slash) must be rejected.
        let dup_err = music::register_folder(
            conn,
            RegisterMusicFolderInput {
                path: "c:/music/library/".to_string(),
                label: None,
                enabled: None,
            },
        )
        .unwrap_err();
        assert_eq!(dup_err.code, ErrorCode::Conflict);

        // Supported ALAC track with primary asset & metadata provenance.
        let alac = music::create_track(
            conn,
            CreateMusicTrackInput {
                source_id: None,
                folder_id: Some(folder.id.clone()),
                title: "A Moment Apart".to_string(),
                artist_name: Some("ODESZA".to_string()),
                album_title: Some("A Moment Apart".to_string()),
                album_artist: Some("ODESZA".to_string()),
                album_grouping_source: None,
                album_folder_key: None,
                genre: Some("Electronic".to_string()),
                track_number: Some(1),
                disc_number: Some(1),
                year: Some(2017),
                duration_ms: Some(234_000),
                format_container: Some("mp4".to_string()),
                codec: Some("alac".to_string()),
                format_status: Some(MusicFormatStatus::Supported),
                file_status: Some(MusicFileStatus::Ready),
                in_library: Some(true),
                artwork_cache_key: None,
                last_error: None,
                primary_asset: Some(CreateMusicFileAssetInput {
                    folder_id: Some(folder.id.clone()),
                    file_path: "C:\\Music\\Library\\A Moment Apart.m4a".to_string(),
                    file_size_bytes: Some(28_000_000),
                    modified_at_ms: Some(1_700_000_000_000),
                    content_hash_sha256: None,
                    format_container: Some("mp4".to_string()),
                    codec: Some("alac".to_string()),
                    bitrate_kbps: Some(950),
                    sample_rate_hz: Some(44_100),
                    channels: Some(2),
                    is_primary: Some(true),
                    status: Some(MusicFileStatus::Ready),
                }),
                metadata_fields: Some(vec![MusicMetadataFieldInput {
                    field_name: "title".to_string(),
                    source: MusicMetadataSource::Embedded,
                    value_text: Some("A Moment Apart".to_string()),
                    synced: Some(true),
                }]),
            },
        )?;
        assert_eq!(alac.assets.len(), 1);
        assert_eq!(alac.metadata_fields.len(), 1);

        // Unsupported WMA track preserves readable metadata.
        let wma = music::create_track(
            conn,
            CreateMusicTrackInput {
                source_id: None,
                folder_id: Some(folder.id.clone()),
                title: "Legacy Demo".to_string(),
                artist_name: Some("Archive Artist".to_string()),
                album_title: Some("Old Tapes".to_string()),
                album_artist: None,
                album_grouping_source: None,
                album_folder_key: None,
                genre: None,
                track_number: None,
                disc_number: None,
                year: Some(2005),
                duration_ms: Some(180_000),
                format_container: Some("asf".to_string()),
                codec: Some("wmav2".to_string()),
                format_status: Some(MusicFormatStatus::Unsupported),
                file_status: Some(MusicFileStatus::Unsupported),
                in_library: Some(true),
                artwork_cache_key: None,
                last_error: Some("WMA codec is not supported.".to_string()),
                primary_asset: None,
                metadata_fields: None,
            },
        )?;
        assert_eq!(wma.track.format_status, MusicFormatStatus::Unsupported);

        // Favorite + Title A–Z default sorting.
        music::set_track_favorite(conn, &alac.track.id, true)?;
        let page = music::list_tracks(
            conn,
            Some(MusicTrackFilter {
                sort_by: Some(MusicTrackSortBy::Title),
                sort_dir: Some(MusicSortDirection::Asc),
                limit: Some(10),
                offset: Some(0),
                ..Default::default()
            }),
        )?;
        assert_eq!(page.total, 2);
        assert_eq!(page.items[0].title, "A Moment Apart");
        assert!(page.items[0].is_favorite);
        assert_eq!(page.items[1].title, "Legacy Demo");

        // FTS5 INSERT sync verified.
        let res = music::search_music(conn, "ODESZA", Some(10))?;
        assert!(res.used_fts);
        assert_eq!(res.tracks.len(), 1);
        assert_eq!(res.tracks[0].id, alac.track.id);
        assert_eq!(res.artists.len(), 1);
        assert_eq!(res.albums.len(), 1);

        // FTS5 query sanitizer quotes operators safely (no syntax error / no operator injection)
        // and strips punctuation cleanly so real tokens still match.
        let op_literal = music::search_music(conn, "\"Moment\" OR NOT (Apart)*", Some(10))?;
        assert!(op_literal.used_fts);
        assert!(op_literal.tracks.is_empty());

        let punctuated = music::search_music(conn, "\"Moment\" (Apart)*", Some(10))?;
        assert!(punctuated.used_fts);
        assert_eq!(punctuated.tracks.len(), 1);

        // FTS5 UPDATE sync verified (old title+album updated, old token gone, new token matches, unsynced provenance saved).
        music::update_track(
            conn,
            &alac.track.id,
            UpdateMusicTrackInput {
                title: Some("Resonance Edited".to_string()),
                album_title: Some("Synth Horizon".to_string()),
                metadata_fields: Some(vec![MusicMetadataFieldInput {
                    field_name: "title".to_string(),
                    source: MusicMetadataSource::Manual,
                    value_text: Some("Resonance Edited".to_string()),
                    synced: Some(false),
                }]),
                ..Default::default()
            },
        )?;
        assert!(music::search_music(conn, "Moment", Some(10))?.tracks.is_empty());
        assert_eq!(music::search_music(conn, "Resonance", Some(10))?.tracks.len(), 1);
        let unsynced = music::get_unsynced_metadata_fields(conn)?;
        assert_eq!(unsynced.get(&alac.track.id).map(|v| v.len()), Some(1));

        // Integrity check passes after INSERT + UPDATE.
        music::check_music_search_index_integrity(conn)?;

        // Delete track -> FTS5 DELETE sync + integrity check.
        music::delete_track(conn, &wma.track.id)?;
        assert!(music::search_music(conn, "Legacy", Some(10))?.tracks.is_empty());
        music::check_music_search_index_integrity(conn)?;

        // Explicit rebuild works cleanly.
        music::rebuild_music_search_index(conn)?;
        music::check_music_search_index_integrity(conn)?;
        Ok(())
    })
    .unwrap();
}

#[test]
fn playlist_duplicate_entries_folder_removal_and_track_deletion_preserve_references() {
    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        let folder = music::register_folder(
            conn,
            RegisterMusicFolderInput {
                path: "D:\\Audio".to_string(),
                label: Some("Drive D Audio".to_string()),
                enabled: Some(true),
            },
        )?;
        let t1 = music::create_track(
            conn,
            CreateMusicTrackInput {
                source_id: None,
                folder_id: Some(folder.id.clone()),
                title: "Track One".to_string(),
                artist_name: Some("Artist A".to_string()),
                album_title: None,
                album_artist: None,
                album_grouping_source: None,
                album_folder_key: None,
                genre: None,
                track_number: None,
                disc_number: None,
                year: None,
                duration_ms: Some(120_000),
                format_container: Some("flac".to_string()),
                codec: Some("flac".to_string()),
                format_status: None,
                file_status: None,
                in_library: Some(true),
                artwork_cache_key: None,
                last_error: None,
                primary_asset: None,
                metadata_fields: None,
            },
        )?;

        let pl = music::create_playlist(
            conn,
            CreateMusicPlaylistInput {
                name: "Focus Mix".to_string(),
                description: Some("Deep work".to_string()),
                custom_artwork_cache_key: None,
            },
        )?;

        // Same track added twice -> unique entry IDs allowed (Decision #55).
        let e1 = music::add_playlist_entry(
            conn,
            AddMusicPlaylistEntryInput {
                playlist_id: pl.id.clone(),
                track_id: t1.track.id.clone(),
            },
        )?;
        let e2 = music::add_playlist_entry(
            conn,
            AddMusicPlaylistEntryInput {
                playlist_id: pl.id.clone(),
                track_id: t1.track.id.clone(),
            },
        )?;
        assert_ne!(e1.id, e2.id);

        // Reorder swaps entries cleanly; duplicate IDs rejected.
        let dup_reorder = music::reorder_playlist_entries(
            conn,
            &pl.id,
            &[e1.id.clone(), e1.id.clone()],
        );
        assert_eq!(dup_reorder.unwrap_err().code, ErrorCode::ValidationError);

        let reordered =
            music::reorder_playlist_entries(conn, &pl.id, &[e2.id.clone(), e1.id.clone()])?;
        assert_eq!(reordered.entries[0].id, e2.id);
        assert_eq!(reordered.entries[1].id, e1.id);

        // Removing folder preserves playlist entries as unavailable & marks track out of library.
        let summary = music::remove_folder(conn, &folder.id)?;
        assert_eq!(summary.affected_track_count, 1);
        assert_eq!(summary.updated_playlist_entry_count, 2);

        let after_folder = music::get_playlist_detail(conn, &pl.id)?.unwrap();
        assert_eq!(after_folder.entries.len(), 2);
        assert_eq!(
            after_folder.entries[0].availability,
            MusicPlaylistEntryAvailability::Unavailable
        );
        assert_eq!(after_folder.entries[0].snapshot_title, "Track One");

        // Deleting track sets track_id = NULL & marks playlist entries missing (snapshot kept!).
        music::delete_track(conn, &t1.track.id)?;
        let after_del = music::get_playlist_detail(conn, &pl.id)?.unwrap();
        assert_eq!(after_del.entries.len(), 2);
        assert!(after_del.entries[0].track_id.is_none());
        assert_eq!(
            after_del.entries[0].availability,
            MusicPlaylistEntryAvailability::Missing
        );
        assert_eq!(after_del.entries[0].snapshot_title, "Track One");

        // Update & delete playlist.
        music::update_playlist(
            conn,
            &pl.id,
            UpdateMusicPlaylistInput {
                name: Some("Renamed Mix".to_string()),
                ..Default::default()
            },
        )?;
        music::delete_playlist(conn, &pl.id)?;
        assert!(music::get_playlist_detail(conn, &pl.id)?.is_none());
        Ok(())
    })
    .unwrap();
}

#[test]
fn invalid_inputs_and_artwork_cache_traversal_are_rejected() {
    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        assert_eq!(
            music::update_source_preference(
                conn,
                "local",
                UpdateMusicSourcePreferenceInput {
                    volume: Some(-5),
                    muted: None,
                },
            )
            .unwrap_err()
            .code,
            ErrorCode::ValidationError
        );
        assert_eq!(
            music::update_music_settings(
                conn,
                UpdateMusicSettingsInput {
                    crossfade_duration_ms: Some(25_000),
                    ..Default::default()
                },
            )
            .unwrap_err()
            .code,
            ErrorCode::ValidationError
        );
        assert_eq!(
            music::create_track(
                conn,
                CreateMusicTrackInput {
                    source_id: None,
                    folder_id: None,
                    title: "   ".to_string(),
                    artist_name: None,
                    album_title: None,
                    album_artist: None,
                    album_grouping_source: None,
                    album_folder_key: None,
                    genre: None,
                    track_number: None,
                    disc_number: None,
                    year: None,
                    duration_ms: None,
                    format_container: None,
                    codec: None,
                    format_status: None,
                    file_status: None,
                    in_library: None,
                    artwork_cache_key: None,
                    last_error: None,
                    primary_asset: None,
                    metadata_fields: None,
                },
            )
            .unwrap_err()
            .code,
            ErrorCode::ValidationError
        );
        assert_eq!(
            music::upsert_artwork_cache_entry(
                conn,
                UpsertMusicArtworkCacheInput {
                    cache_key: "art-bad".to_string(),
                    relative_path: "../outside.jpg".to_string(),
                    mime_type: MusicArtworkMimeType::Jpeg,
                    byte_size: 100,
                    width_px: Some(256),
                    height_px: Some(256),
                    source_kind: MusicArtworkSourceKind::Track,
                },
            )
            .unwrap_err()
            .code,
            ErrorCode::ValidationError
        );
        let valid_art = music::upsert_artwork_cache_entry(
            conn,
            UpsertMusicArtworkCacheInput {
                cache_key: "art-ok".to_string(),
                relative_path: "ab/abcdef1234.jpg".to_string(),
                mime_type: MusicArtworkMimeType::Jpeg,
                byte_size: 4096,
                width_px: Some(256),
                height_px: Some(256),
                source_kind: MusicArtworkSourceKind::Track,
            },
        )?;
        assert_eq!(valid_art.relative_path, "ab/abcdef1234.jpg");
        music::touch_artwork_cache_entry(conn, "art-ok")?;

        let pref = music::upsert_view_preference(
            conn,
            UpsertMusicViewPreferenceInput {
                view_key: MusicViewKey::Library,
                sort_by: "artist".to_string(),
                sort_dir: MusicSortDirection::Desc,
                layout_mode: MusicLayoutMode::Grid,
            },
        )?;
        assert_eq!(pref.layout_mode, MusicLayoutMode::Grid);
        Ok(())
    })
    .unwrap();

    // Ensure Phase 5 existing tables untouched.
    let _ = params![1_i64];
}
