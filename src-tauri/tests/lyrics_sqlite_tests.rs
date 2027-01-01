use orbit_lib::db::{lyrics, migrations, music, Database};
use orbit_lib::error::ErrorCode;
use orbit_lib::lyrics::{
    validate_lyrics_input, LyricsFormat, LyricsInstrumentalEvidence, LyricsProvenance,
    LyricsSourceKind, LyricsStatus, LyricsSyncKind, LyricsUpsertOutcome, ParsedLyrics,
    ParsedLyricsLine, ParsedLyricsWord, TrackLyricsRecord, UpsertTrackLyricsInput,
    MAX_LYRICS_OFFSET_MS, MIN_LYRICS_OFFSET_MS, PARSED_LYRICS_SCHEMA_VERSION,
};
use orbit_lib::music_models::{
    CreateMusicTrackInput, MusicFileStatus, MusicFormatStatus, MusicSearchResults,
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
        let path = std::env::temp_dir().join(format!("orbit-lyrics-m71-{label}-{pid}-{nanos}"));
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

fn create_test_track(conn: &mut Connection, title: &str, artist: &str) -> String {
    let track = music::create_track(
        conn,
        CreateMusicTrackInput {
            source_id: Some("local".to_string()),
            folder_id: None,
            title: title.to_string(),
            artist_name: Some(artist.to_string()),
            album_title: Some("Orbit Test Album".to_string()),
            album_artist: None,
            album_grouping_source: None,
            album_folder_key: None,
            genre: Some("Electronic".to_string()),
            track_number: Some(1),
            disc_number: Some(1),
            year: Some(2026),
            duration_ms: Some(210_000),
            format_container: Some("flac".to_string()),
            codec: Some("flac".to_string()),
            format_status: Some(MusicFormatStatus::Supported),
            file_status: Some(MusicFileStatus::Ready),
            in_library: Some(true),
            artwork_cache_key: None,
            last_error: None,
            primary_asset: None,
            metadata_fields: None,
        },
    )
    .expect("create test track");
    track.track.id
}

fn sample_word_synced_parsed() -> ParsedLyrics {
    ParsedLyrics {
        schema_version: PARSED_LYRICS_SCHEMA_VERSION,
        sync_kind: LyricsSyncKind::WordSynced,
        language: Some("en".to_string()),
        lines: vec![
            ParsedLyricsLine {
                start_ms: Some(1_000),
                end_ms: Some(3_500),
                text: "Fold the night".to_string(),
                words: vec![
                    ParsedLyricsWord {
                        start_ms: 1_000,
                        end_ms: Some(1_600),
                        text: "Fold".to_string(),
                    },
                    ParsedLyricsWord {
                        start_ms: 1_650,
                        end_ms: Some(2_000),
                        text: "the".to_string(),
                    },
                    ParsedLyricsWord {
                        start_ms: 2_050,
                        end_ms: Some(3_500),
                        text: "night".to_string(),
                    },
                ],
            },
            ParsedLyricsLine {
                start_ms: Some(4_000),
                end_ms: None,
                text: "Into a letter".to_string(),
                words: Vec::new(),
            },
        ],
    }
}

fn sample_available_input(track_id: &str) -> UpsertTrackLyricsInput {
    UpsertTrackLyricsInput {
        track_id: track_id.to_string(),
        status: LyricsStatus::Available,
        sync_kind: LyricsSyncKind::WordSynced,
        raw_format: Some(LyricsFormat::EnhancedLrc),
        source_kind: LyricsSourceKind::OnlineProvider,
        raw_text: Some("[00:01.00]<00:01.00>Fold <00:01.65>the <00:02.05>night".to_string()),
        parsed: Some(sample_word_synced_parsed()),
        language: Some("en".to_string()),
        offset_ms: -250,
        user_edited: false,
        lock_auto_overwrite: false,
        provenance: LyricsProvenance {
            provider_id: Some("lrclib".to_string()),
            provider_name: Some("LRCLIB".to_string()),
            provider_track_ref: Some("ref-12345".to_string()),
            source_ref: Some("https://lrclib.net/api/get/12345".to_string()),
            attribution: Some("Community contributed".to_string()),
            instrumental_evidence: None,
        },
        status_detail: None,
        last_checked_at: Some("2026-12-30T06:00:00.000Z".to_string()),
    }
}

#[test]
fn lyrics_enums_and_models_serialize_deterministically_and_reject_invalid_values() {
    // Round-trip every LyricsFormat variant.
    for (variant, expected) in [
        (LyricsFormat::Plain, "plain"),
        (LyricsFormat::Lrc, "lrc"),
        (LyricsFormat::EnhancedLrc, "enhanced_lrc"),
        (LyricsFormat::Ttml, "ttml"),
    ] {
        assert_eq!(variant.as_str(), expected);
        assert_eq!(LyricsFormat::from_db(expected), Ok(variant));
        let json = serde_json::to_string(&variant).unwrap();
        assert_eq!(json, format!("\"{expected}\""));
        assert_eq!(
            serde_json::from_str::<LyricsFormat>(&json).unwrap(),
            variant
        );
    }
    assert!(LyricsFormat::from_db("srt").is_err());
    assert!(serde_json::from_str::<LyricsFormat>("\"ass\"").is_err());

    // Round-trip every LyricsSourceKind variant.
    for (variant, expected) in [
        (LyricsSourceKind::UserCreated, "user_created"),
        (LyricsSourceKind::ClipboardPaste, "clipboard_paste"),
        (LyricsSourceKind::FileImport, "file_import"),
        (LyricsSourceKind::Embedded, "embedded"),
        (LyricsSourceKind::Sidecar, "sidecar"),
        (LyricsSourceKind::OnlineProvider, "online_provider"),
    ] {
        assert_eq!(variant.as_str(), expected);
        assert_eq!(LyricsSourceKind::from_db(expected), Ok(variant));
        let json = serde_json::to_string(&variant).unwrap();
        assert_eq!(json, format!("\"{expected}\""));
    }
    assert!(LyricsSourceKind::UserCreated.is_user_origin());
    assert!(LyricsSourceKind::ClipboardPaste.is_user_origin());
    assert!(LyricsSourceKind::FileImport.is_user_origin());
    assert!(!LyricsSourceKind::OnlineProvider.is_user_origin());
    assert!(!LyricsSourceKind::Embedded.is_user_origin());
    assert!(!LyricsSourceKind::Sidecar.is_user_origin());
    assert!(LyricsSourceKind::from_db("spotify_scrape").is_err());

    // Verify LyricsInstrumentalEvidence accepts only user_confirmed and provider_flag.
    for (variant, expected) in [
        (LyricsInstrumentalEvidence::UserConfirmed, "user_confirmed"),
        (LyricsInstrumentalEvidence::ProviderFlag, "provider_flag"),
    ] {
        assert_eq!(variant.as_str(), expected);
        assert_eq!(LyricsInstrumentalEvidence::from_db(expected), Ok(variant));
        let json = serde_json::to_string(&variant).unwrap();
        assert_eq!(json, format!("\"{expected}\""));
        assert_eq!(
            serde_json::from_str::<LyricsInstrumentalEvidence>(&json).unwrap(),
            variant
        );
    }
    assert!(LyricsInstrumentalEvidence::from_db("embedded_tag").is_err());
    assert!(serde_json::from_str::<LyricsInstrumentalEvidence>("\"embedded_tag\"").is_err());

    // Verify all 6 LyricsStatus values and strict transient/instrumental semantics.
    for (variant, expected, persistable, instrumental) in [
        (LyricsStatus::Available, "available", true, false),
        (
            LyricsStatus::ConfirmedInstrumental,
            "confirmed_instrumental",
            true,
            true,
        ),
        (
            LyricsStatus::ProviderInstrumental,
            "provider_instrumental",
            true,
            true,
        ),
        (LyricsStatus::Unavailable, "unavailable", true, false),
        (LyricsStatus::ProviderError, "provider_error", false, false),
        (
            LyricsStatus::UnsupportedFormat,
            "unsupported_format",
            true,
            false,
        ),
    ] {
        assert_eq!(variant.as_str(), expected);
        assert_eq!(variant.is_persistable(), persistable);
        assert_eq!(variant.is_instrumental(), instrumental);
        let json = serde_json::to_string(&variant).unwrap();
        assert_eq!(json, format!("\"{expected}\""));
        assert_eq!(
            serde_json::from_str::<LyricsStatus>(&json).unwrap(),
            variant
        );
        if persistable {
            assert_eq!(LyricsStatus::from_db(expected), Ok(variant));
        } else {
            assert!(
                LyricsStatus::from_db(expected).is_err(),
                "transient status {expected} must never be accepted from DB"
            );
        }
    }
    assert!(serde_json::from_str::<LyricsStatus>("\"network_down\"").is_err());

    // Verify ParsedLyrics camelCase serialization and word omission when empty.
    let parsed = sample_word_synced_parsed();
    let json = serde_json::to_string(&parsed).unwrap();
    assert!(json.contains("\"schemaVersion\":1"));
    assert!(json.contains("\"syncKind\":\"word_synced\""));
    assert!(json.contains("\"startMs\":1000"));
    assert!(!json.contains("\"words\":[]"));
    let roundtrip: ParsedLyrics = serde_json::from_str(&json).unwrap();
    assert_eq!(roundtrip, parsed);

    // Verify TrackLyricsRecord round-trip serialization.
    let record = TrackLyricsRecord {
        track_id: "track-1".to_string(),
        status: LyricsStatus::Available,
        sync_kind: LyricsSyncKind::WordSynced,
        raw_format: Some(LyricsFormat::EnhancedLrc),
        source_kind: LyricsSourceKind::OnlineProvider,
        raw_text: Some("[00:01.00]Fold".to_string()),
        parsed: Some(parsed),
        language: Some("en".to_string()),
        offset_ms: 0,
        user_edited: false,
        lock_auto_overwrite: false,
        edited_at: None,
        provenance: LyricsProvenance::default(),
        status_detail: None,
        last_checked_at: None,
        created_at: "2026-12-30T06:00:00.000Z".to_string(),
        updated_at: "2026-12-30T06:00:00.000Z".to_string(),
    };
    let rec_json = serde_json::to_string(&record).unwrap();
    assert!(rec_json.contains("\"trackId\":\"track-1\""));
    assert!(rec_json.contains("\"lockAutoOverwrite\":false"));
    assert_eq!(
        serde_json::from_str::<TrackLyricsRecord>(&rec_json).unwrap(),
        record
    );
}

#[test]
fn fresh_database_reaches_v7_with_strict_lyrics_table_and_indexes() {
    let dir = TempDbDir::new("fresh-v7");
    let db = Database::open_at(&dir.db_path()).expect("open fresh v7 db");

    assert_eq!(migrations::LATEST_SCHEMA_VERSION, 12);
    assert_eq!(db.health().schema_version, Some(migrations::LATEST_SCHEMA_VERSION));

    db.with_conn(|conn| {
        let user_version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(user_version, migrations::LATEST_SCHEMA_VERSION);

        let table_sql: String = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'music_track_lyrics'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(table_sql.contains("STRICT"), "music_track_lyrics must be STRICT");
        assert!(table_sql.contains("REFERENCES music_tracks(id) ON DELETE CASCADE"));

        for index_name in [
            "idx_music_track_lyrics_status",
            "idx_music_track_lyrics_source",
            "idx_music_track_lyrics_protected",
        ] {
            let exists: Option<String> = conn
                .query_row(
                    "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?1",
                    params![index_name],
                    |r| r.get(0),
                )
                .ok();
            assert_eq!(exists.as_deref(), Some(index_name));
        }

        // Existing music_tracks table remains intact with implicit integer rowid for FTS5.
        let tracks_sql: String = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'music_tracks'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(!tracks_sql.to_uppercase().contains("WITHOUT ROWID"));
        music::check_music_search_index_integrity(conn)?;
        Ok(())
    })
    .unwrap();
}

#[test]
fn existing_v6_database_migrates_to_v7_with_backup_and_preserves_tracks_rowids_and_fts5() {
    let dir = TempDbDir::new("upgrade-v6-to-v7");
    let db_path = dir.db_path();

    // First create a full valid schema, then cleanly rewind its schema state to v6
    // (dropping v7 artifacts and recording only migrations 1..=6) and seed realistic Phase 6 data.
    let (track_id, orig_rowid) = {
        let db = Database::open_at(&db_path).expect("seed base db");
        let seeded = db
            .with_conn_mut(|conn| {
                let id = create_test_track(conn, "A Moment Apart", "ODESZA");
                music::set_track_favorite(conn, &id, true)?;
                let rowid: i64 = conn
                    .query_row(
                        "SELECT rowid FROM music_tracks WHERE id = ?1",
                        params![&id],
                        |r| r.get(0),
                    )
                    .unwrap();

                conn.execute_batch(
                    r#"
                    DROP INDEX IF EXISTS idx_custom_themes_updated_at;
                    DROP TABLE IF EXISTS custom_themes;
                    DROP INDEX IF EXISTS idx_habit_logs_log_date;
                    DROP TABLE IF EXISTS habit_logs;
                    DROP INDEX IF EXISTS idx_habits_sort;
                    DROP TABLE IF EXISTS habits;
                    DROP INDEX IF EXISTS idx_focus_sessions_ended_at;
                    DROP INDEX IF EXISTS idx_focus_sessions_started_at;
                    DROP TABLE IF EXISTS focus_sessions;
                    CREATE TABLE app_settings_prev (
                        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
                        theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light')),
                        active_theme_id TEXT NOT NULL DEFAULT 'orbit-dark' CHECK (length(trim(active_theme_id)) > 0),
                        sidebar_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (sidebar_collapsed IN (0, 1)),
                        reduced_motion_override INTEGER NULL CHECK (reduced_motion_override IS NULL OR reduced_motion_override IN (0, 1)),
                        updated_at TEXT NOT NULL
                    ) STRICT;
                    INSERT INTO app_settings_prev SELECT id, theme_mode, active_theme_id, sidebar_collapsed, reduced_motion_override, updated_at FROM app_settings;
                    DROP TABLE app_settings;
                    ALTER TABLE app_settings_prev RENAME TO app_settings;
                    DROP TABLE IF EXISTS music_track_lyrics;
                    DELETE FROM schema_migrations WHERE version >= 7;
                    PRAGMA user_version = 6;
                    "#,
                )
                .unwrap();
                Ok((id, rowid))
            })
            .unwrap();
        drop(db);
        seeded
    };

    // Reopen through normal startup path; must take pre-migration backup and upgrade to latest schema.
    let upgraded = Database::open_at(&db_path).expect("upgrade v6 to latest");
    assert_eq!(
        upgraded.health().schema_version,
        Some(migrations::LATEST_SCHEMA_VERSION)
    );

    let backup_dir = dir.path.join("backups");
    let backups: Vec<String> = fs::read_dir(&backup_dir)
        .expect("backups dir created")
        .filter_map(|e| e.ok().and_then(|e| e.file_name().into_string().ok()))
        .collect();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with(&format!(
                "orbit-pre-migration-v6-to-v{}-",
                migrations::LATEST_SCHEMA_VERSION
            ))),
        "expected pre-migration v6->v{} backup, found: {backups:?}",
        migrations::LATEST_SCHEMA_VERSION
    );

    upgraded
        .with_conn(|conn| {
            let rowid_after: i64 = conn
                .query_row(
                    "SELECT rowid FROM music_tracks WHERE id = ?1",
                    params![&track_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(
                rowid_after, orig_rowid,
                "music_tracks rowid must not change"
            );

            let detail = music::get_track_detail(conn, &track_id)?.expect("track preserved");
            assert_eq!(detail.track.title, "A Moment Apart");
            assert!(detail.track.is_favorite);

            let search: MusicSearchResults = music::search_music(conn, "Moment", Some(10))?;
            assert_eq!(search.tracks.len(), 1);
            assert_eq!(search.tracks[0].id, track_id);
            music::check_music_search_index_integrity(conn)?;

            let ver: i64 = conn
                .query_row("PRAGMA user_version", [], |r| r.get(0))
                .unwrap();
            assert_eq!(ver, migrations::LATEST_SCHEMA_VERSION);
            Ok(())
        })
        .unwrap();

    // Re-running migrations must be idempotent and preserve lyrics written after upgrade.
    upgraded
        .with_conn_mut(|conn| {
            lyrics::upsert_track_lyrics(conn, &sample_available_input(&track_id))?;
            let ver = migrations::run_migrations(conn)?;
            assert_eq!(ver, migrations::LATEST_SCHEMA_VERSION);
            let fetched = lyrics::get_track_lyrics(conn, &track_id)?.expect("lyrics preserved");
            assert_eq!(fetched.status, LyricsStatus::Available);
            Ok(())
        })
        .unwrap();
}

#[test]
fn failed_v7_migration_rolls_back_without_partial_schema() {
    let dir = TempDbDir::new("rollback-v7");
    let db_path = dir.db_path();
    let db = Database::open_at(&db_path).unwrap();

    db.with_conn_mut(|conn| {
        conn.execute_batch(
            "DROP TABLE music_track_lyrics; DELETE FROM schema_migrations WHERE version >= 7; PRAGMA user_version = 6;",
        )
        .unwrap();

        let tx = conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .unwrap();
        let res = tx.execute_batch(
            r#"
            CREATE TABLE music_track_lyrics (id TEXT PRIMARY KEY) STRICT;
            THIS IS INVALID SQL;
            "#,
        );
        assert!(res.is_err());
        drop(tx); // automatic rollback

        let table_exists: Option<String> = conn
            .query_row(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'music_track_lyrics'",
                [],
                |r| r.get(0),
            )
            .ok();
        assert!(table_exists.is_none(), "rolled-back migration must leave no table");
        assert_eq!(migrations::current_schema_version(conn)?, 6);
        Ok(())
    })
    .unwrap();
}

#[test]
fn lyrics_crud_fk_cascade_and_check_constraints_behave_strictly() {
    let db = Database::open_in_memory().expect("in-memory v7 db");

    db.with_conn_mut(|conn| {
        let track_id = create_test_track(conn, "Nightcall", "Kavinsky");

        // Foreign-key check: inserting lyrics for missing track must fail.
        let orphan = sample_available_input("missing-track-id");
        let fk_err = lyrics::upsert_track_lyrics(conn, &orphan).unwrap_err();
        assert_eq!(fk_err.code, ErrorCode::Conflict);

        // Insert word-synced online lyrics and retrieve exact round-trip.
        let saved = lyrics::upsert_track_lyrics(conn, &sample_available_input(&track_id))?;
        assert_eq!(saved.status, LyricsStatus::Available);
        assert_eq!(saved.sync_kind, LyricsSyncKind::WordSynced);
        assert_eq!(saved.raw_format, Some(LyricsFormat::EnhancedLrc));
        assert_eq!(saved.source_kind, LyricsSourceKind::OnlineProvider);
        assert_eq!(saved.offset_ms, -250);
        assert_eq!(saved.provenance.provider_id.as_deref(), Some("lrclib"));
        assert_eq!(saved.parsed.as_ref().unwrap().lines.len(), 2);
        assert!(!saved.user_edited);
        assert!(!saved.lock_auto_overwrite);
        assert!(saved.edited_at.is_none());

        // Direct SQL CHECK constraints block invalid/transient records.
        let bad_sql_cases = [
            // Transient provider_error rejected at DB level.
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, created_at, updated_at) VALUES ('t2', 'provider_error', 'none', 'online_provider', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            // Available requires sync_kind != 'none'.
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, created_at, updated_at) VALUES ('t2', 'available', 'none', 'user_created', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            // Confirmed instrumental requires user_confirmed evidence strictly.
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'confirmed_instrumental', 'none', 'online_provider', 'provider_flag', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'confirmed_instrumental', 'none', 'embedded', 'embedded_tag', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'confirmed_instrumental', 'none', 'user_created', NULL, '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            // Provider instrumental requires provider_flag evidence strictly.
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'provider_instrumental', 'none', 'online_provider', 'user_confirmed', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'provider_instrumental', 'none', 'online_provider', 'embedded_tag', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'provider_instrumental', 'none', 'online_provider', NULL, '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            // Unavailable cannot carry synced kind or instrumental evidence.
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, created_at, updated_at) VALUES ('t2', 'unavailable', 'line_synced', 'online_provider', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'unavailable', 'none', 'online_provider', 'provider_flag', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'available', 'plain', 'user_created', 'user_confirmed', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, instrumental_evidence, created_at, updated_at) VALUES ('t2', 'unsupported_format', 'none', 'file_import', 'provider_flag', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
            // Offset bounds enforced.
            "INSERT INTO music_track_lyrics (track_id, status, sync_kind, source_kind, offset_ms, created_at, updated_at) VALUES ('t2', 'unavailable', 'none', 'online_provider', 999999, '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')",
        ];
        let t2 = create_test_track(conn, "Constraint Track", "Tester");
        for sql in bad_sql_cases {
            let bound = sql.replace("'t2'", &format!("'{t2}'"));
            assert!(
                conn.execute(&bound, []).is_err(),
                "expected CHECK constraint failure for SQL: {bound}"
            );
        }

        // Deleting parent music_tracks row cascades and deletes music_track_lyrics row.
        music::delete_track(conn, &track_id)?;
        assert!(lyrics::get_track_lyrics(conn, &track_id)?.is_none());
        Ok(())
    })
    .unwrap();
}

#[test]
fn user_edit_protection_and_status_distinctions_are_enforced() {
    let db = Database::open_in_memory().expect("in-memory v7 db");

    db.with_conn_mut(|conn| {
        let track_id = create_test_track(conn, "Protected Track", "Artist");

        // Domain validation strictly rejects transient ProviderError persistence.
        let transient_err = UpsertTrackLyricsInput {
            track_id: track_id.clone(),
            status: LyricsStatus::ProviderError,
            sync_kind: LyricsSyncKind::None,
            raw_format: None,
            source_kind: LyricsSourceKind::OnlineProvider,
            raw_text: None,
            parsed: None,
            language: None,
            offset_ms: 0,
            user_edited: false,
            lock_auto_overwrite: false,
            provenance: LyricsProvenance::default(),
            status_detail: Some("Timeout".to_string()),
            last_checked_at: None,
        };
        assert_eq!(
            validate_lyrics_input(&transient_err).unwrap_err().code,
            ErrorCode::ValidationError
        );
        assert_eq!(
            lyrics::upsert_track_lyrics(conn, &transient_err)
                .unwrap_err()
                .code,
            ErrorCode::ValidationError
        );

        // Offset bounds validation.
        let mut bad_offset = sample_available_input(&track_id);
        bad_offset.offset_ms = MAX_LYRICS_OFFSET_MS + 1;
        assert!(validate_lyrics_input(&bad_offset).is_err());
        bad_offset.offset_ms = MIN_LYRICS_OFFSET_MS - 1;
        assert!(validate_lyrics_input(&bad_offset).is_err());

        // Domain validation rejects mismatched or missing instrumental evidence.
        for (status, bad_evidence) in [
            (LyricsStatus::ConfirmedInstrumental, None),
            (
                LyricsStatus::ConfirmedInstrumental,
                Some(LyricsInstrumentalEvidence::ProviderFlag),
            ),
            (LyricsStatus::ProviderInstrumental, None),
            (
                LyricsStatus::ProviderInstrumental,
                Some(LyricsInstrumentalEvidence::UserConfirmed),
            ),
            (
                LyricsStatus::Unavailable,
                Some(LyricsInstrumentalEvidence::UserConfirmed),
            ),
            (
                LyricsStatus::UnsupportedFormat,
                Some(LyricsInstrumentalEvidence::ProviderFlag),
            ),
        ] {
            let invalid = UpsertTrackLyricsInput {
                track_id: track_id.clone(),
                status,
                sync_kind: LyricsSyncKind::None,
                raw_format: None,
                source_kind: LyricsSourceKind::OnlineProvider,
                raw_text: None,
                parsed: None,
                language: None,
                offset_ms: 0,
                user_edited: false,
                lock_auto_overwrite: false,
                provenance: LyricsProvenance {
                    instrumental_evidence: bad_evidence,
                    ..LyricsProvenance::default()
                },
                status_detail: None,
                last_checked_at: None,
            };
            assert_eq!(
                validate_lyrics_input(&invalid).unwrap_err().code,
                ErrorCode::ValidationError,
                "expected validation error for status={status:?} evidence={bad_evidence:?}"
            );
        }

        // Provider-indicated instrumental vs unavailable vs unsupported format vs confirmed instrumental.
        let provider_inst = UpsertTrackLyricsInput {
            track_id: track_id.clone(),
            status: LyricsStatus::ProviderInstrumental,
            sync_kind: LyricsSyncKind::None,
            raw_format: None,
            source_kind: LyricsSourceKind::OnlineProvider,
            raw_text: None,
            parsed: None,
            language: None,
            offset_ms: 0,
            user_edited: false,
            lock_auto_overwrite: false,
            provenance: LyricsProvenance {
                provider_id: Some("lrclib".to_string()),
                provider_name: Some("LRCLIB".to_string()),
                instrumental_evidence: Some(LyricsInstrumentalEvidence::ProviderFlag),
                ..LyricsProvenance::default()
            },
            status_detail: None,
            last_checked_at: None,
        };
        match lyrics::apply_lyrics_if_unprotected(conn, &provider_inst)? {
            LyricsUpsertOutcome::Saved(rec) => {
                assert_eq!(rec.status, LyricsStatus::ProviderInstrumental);
                assert!(!rec.is_protected_from_auto_overwrite());
            }
            LyricsUpsertOutcome::SkippedProtected(_) => panic!("should save when unprotected"),
        }

        // User-created lyrics automatically enable protection and set edited_at.
        let user_authored = UpsertTrackLyricsInput {
            track_id: track_id.clone(),
            status: LyricsStatus::Available,
            sync_kind: LyricsSyncKind::Plain,
            raw_format: Some(LyricsFormat::Plain),
            source_kind: LyricsSourceKind::UserCreated,
            raw_text: Some("My own lyrics".to_string()),
            parsed: Some(ParsedLyrics {
                schema_version: PARSED_LYRICS_SCHEMA_VERSION,
                sync_kind: LyricsSyncKind::Plain,
                language: Some("id".to_string()),
                lines: vec![ParsedLyricsLine {
                    start_ms: None,
                    end_ms: None,
                    text: "My own lyrics".to_string(),
                    words: Vec::new(),
                }],
            }),
            language: Some("id".to_string()),
            offset_ms: 0,
            user_edited: true,
            lock_auto_overwrite: false, // must auto-promote to true when user_edited = true
            provenance: LyricsProvenance::default(),
            status_detail: None,
            last_checked_at: None,
        };
        let saved_user = lyrics::upsert_track_lyrics(conn, &user_authored)?;
        assert!(saved_user.user_edited);
        assert!(saved_user.lock_auto_overwrite);
        assert!(saved_user.edited_at.is_some());
        assert!(saved_user.is_protected_from_auto_overwrite());

        // Subsequent provider update MUST NOT silently overwrite user lyrics.
        let incoming_provider = sample_available_input(&track_id);
        match lyrics::apply_lyrics_if_unprotected(conn, &incoming_provider)? {
            LyricsUpsertOutcome::SkippedProtected(existing) => {
                assert_eq!(existing.raw_text.as_deref(), Some("My own lyrics"));
                assert_eq!(existing.source_kind, LyricsSourceKind::UserCreated);
            }
            LyricsUpsertOutcome::Saved(_) => {
                panic!("protected user lyrics must not be overwritten")
            }
        }

        // User-confirmed instrumental stays distinct from provider instrumental and unavailable.
        let t_inst = create_test_track(conn, "Instrumental Track", "Composer");
        let confirmed = lyrics::upsert_track_lyrics(
            conn,
            &UpsertTrackLyricsInput {
                track_id: t_inst.clone(),
                status: LyricsStatus::ConfirmedInstrumental,
                sync_kind: LyricsSyncKind::None,
                raw_format: None,
                source_kind: LyricsSourceKind::UserCreated,
                raw_text: None,
                parsed: None,
                language: None,
                offset_ms: 0,
                user_edited: true,
                lock_auto_overwrite: true,
                provenance: LyricsProvenance {
                    instrumental_evidence: Some(LyricsInstrumentalEvidence::UserConfirmed),
                    ..LyricsProvenance::default()
                },
                status_detail: None,
                last_checked_at: None,
            },
        )?;
        assert_eq!(confirmed.status, LyricsStatus::ConfirmedInstrumental);
        assert!(confirmed.status.is_instrumental());

        let t_unavail = create_test_track(conn, "Missing Lyrics", "Unknown");
        let unavail = lyrics::upsert_track_lyrics(
            conn,
            &UpsertTrackLyricsInput {
                track_id: t_unavail.clone(),
                status: LyricsStatus::Unavailable,
                sync_kind: LyricsSyncKind::None,
                raw_format: None,
                source_kind: LyricsSourceKind::OnlineProvider,
                raw_text: None,
                parsed: None,
                language: None,
                offset_ms: 0,
                user_edited: false,
                lock_auto_overwrite: false,
                provenance: LyricsProvenance::default(),
                status_detail: Some("No match found".to_string()),
                last_checked_at: Some("2026-12-30T06:00:00.000Z".to_string()),
            },
        )?;
        assert_eq!(unavail.status, LyricsStatus::Unavailable);
        assert!(!unavail.status.is_instrumental());

        let t_unsup = create_test_track(conn, "Unsupported Format", "Tester");
        let unsup = lyrics::upsert_track_lyrics(
            conn,
            &UpsertTrackLyricsInput {
                track_id: t_unsup.clone(),
                status: LyricsStatus::UnsupportedFormat,
                sync_kind: LyricsSyncKind::None,
                raw_format: None,
                source_kind: LyricsSourceKind::FileImport,
                raw_text: None,
                parsed: None,
                language: None,
                offset_ms: 0,
                user_edited: false,
                lock_auto_overwrite: true,
                provenance: LyricsProvenance::default(),
                status_detail: Some("Unsupported .srt subtitle file".to_string()),
                last_checked_at: None,
            },
        )?;
        assert_eq!(unsup.status, LyricsStatus::UnsupportedFormat);
        assert!(!unsup.status.is_instrumental());
        assert!(unsup.is_protected_from_auto_overwrite());

        // Toggle lock protection explicitly & verify NotFound on nonexistent track.
        let unlocked = lyrics::set_lyrics_protection(conn, &t_unsup, false)?;
        assert!(!unlocked.lock_auto_overwrite);
        assert_eq!(
            lyrics::set_lyrics_protection(conn, "nonexistent-id", true)
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );

        // Explicit user replacement via upsert_track_lyrics succeeds and clears stale edited_at.
        let replaced = lyrics::upsert_track_lyrics(conn, &sample_available_input(&track_id))?;
        assert_eq!(replaced.source_kind, LyricsSourceKind::OnlineProvider);
        assert!(!replaced.user_edited);
        assert!(replaced.edited_at.is_none());

        assert!(lyrics::delete_track_lyrics(conn, &track_id)?);
        assert!(!lyrics::delete_track_lyrics(conn, &track_id)?);
        Ok(())
    })
    .unwrap();
}
