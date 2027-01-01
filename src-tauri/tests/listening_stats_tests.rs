use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use orbit_lib::audio::{AudioEngineSnapshot, AudioFormatKind, AudioPlaybackState, AudioTrackInfo};
use orbit_lib::db::listening_stats::{
    self, is_listening_event_completed, should_record_listening_event, ListeningStatsRange,
    ListeningStatsSourceFilter, RecordListeningEventInput,
};
use orbit_lib::db::{migrations, music, youtube as yt_db, AppDatabaseState, Database};
use orbit_lib::error::{AppError, AppResult};
use orbit_lib::lyrics::http::CancellationToken;
use orbit_lib::music_models::{
    CreateMusicFileAssetInput, CreateMusicTrackInput, MusicFileStatus, MusicFormatStatus,
};
use orbit_lib::playback_coordinator::{
    PlaybackAudioPort, PlaybackCoordinator, YouTubePlaybackPort, DEFAULT_SOURCE_ID,
    YOUTUBE_MUSIC_SOURCE_ID,
};
use orbit_lib::youtube::PreparedYouTubeStream;
use rusqlite::params;
use time::{Date, Month, Time, UtcOffset};

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let pid = std::process::id();
        let path = std::env::temp_dir().join(format!("orbit-stats-{label}-{pid}-{nanos}"));
        fs::create_dir_all(&path).expect("temp dir");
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

#[derive(Default)]
struct FakeAudioInner {
    snap: AudioEngineSnapshot,
    duration_ms: Option<u64>,
}

#[derive(Clone, Default)]
struct FakeAudioPort {
    inner: Arc<Mutex<FakeAudioInner>>,
}

impl FakeAudioPort {
    fn with_duration(duration_ms: u64) -> Self {
        Self {
            inner: Arc::new(Mutex::new(FakeAudioInner {
                snap: AudioEngineSnapshot::default(),
                duration_ms: Some(duration_ms),
            })),
        }
    }
}

impl PlaybackAudioPort for FakeAudioPort {
    fn load_track(&self, path: &str) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        let dur = g.duration_ms.or(Some(180_000));
        g.snap.track = Some(AudioTrackInfo {
            file_path: path.to_string(),
            format: AudioFormatKind::Flac,
            container: "flac".to_string(),
            sample_rate_hz: 44_100,
            channels: 2,
            duration_ms: dur,
        });
        g.snap.duration_ms = dur;
        g.snap.state = AudioPlaybackState::Paused;
        g.snap.position_ms = 0;
        Ok(g.snap.clone())
    }

    fn play(&self) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        g.snap.state = AudioPlaybackState::Playing;
        Ok(g.snap.clone())
    }

    fn pause(&self) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        g.snap.state = AudioPlaybackState::Paused;
        Ok(g.snap.clone())
    }

    fn stop(&self) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        g.snap.state = AudioPlaybackState::Stopped;
        g.snap.position_ms = 0;
        Ok(g.snap.clone())
    }

    fn seek(&self, position_ms: u64) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        g.snap.position_ms = position_ms;
        Ok(g.snap.clone())
    }

    fn set_volume(&self, volume: f32, muted: bool) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        g.snap.volume = volume;
        g.snap.muted = muted;
        Ok(g.snap.clone())
    }

    fn get_state(&self) -> AppResult<AudioEngineSnapshot> {
        Ok(self.inner.lock().unwrap().snap.clone())
    }
}

struct FakeYouTubePort {
    file_path: PathBuf,
    duration_ms: Option<u64>,
}

impl YouTubePlaybackPort for FakeYouTubePort {
    fn begin_active_token(&self) -> CancellationToken {
        CancellationToken::default()
    }

    fn cancel_active(&self) {}

    fn prepare_track(
        &self,
        video_id: &str,
        duration_hint_ms: Option<u64>,
        _token: &CancellationToken,
    ) -> AppResult<PreparedYouTubeStream> {
        let _ = video_id;
        Ok(PreparedYouTubeStream {
            file_path: self.file_path.clone(),
            duration_ms: self.duration_ms.or(duration_hint_ms),
            bytes: 1_024,
            from_file_cache: false,
        })
    }

    fn pre_resolve_next(&self, _video_id: String) {}
}

fn create_local_track(
    conn: &mut rusqlite::Connection,
    title: &str,
    artist: &str,
    album: &str,
    genre: Option<&str>,
    duration_ms: i64,
    file_path: &str,
    artwork_cache_key: Option<&str>,
) -> String {
    music::create_track(
        conn,
        CreateMusicTrackInput {
            source_id: Some("local".to_string()),
            folder_id: None,
            title: title.to_string(),
            artist_name: Some(artist.to_string()),
            album_title: (!album.is_empty()).then(|| album.to_string()),
            album_artist: None,
            album_grouping_source: None,
            album_folder_key: None,
            genre: genre.map(str::to_string),
            track_number: None,
            disc_number: None,
            year: Some(2025),
            duration_ms: Some(duration_ms),
            format_container: Some("flac".to_string()),
            codec: Some("flac".to_string()),
            format_status: Some(MusicFormatStatus::Supported),
            file_status: Some(MusicFileStatus::Ready),
            in_library: Some(true),
            artwork_cache_key: artwork_cache_key.map(str::to_string),
            last_error: None,
            primary_asset: Some(CreateMusicFileAssetInput {
                folder_id: None,
                file_path: file_path.to_string(),
                file_size_bytes: Some(1_024),
                modified_at_ms: None,
                content_hash_sha256: None,
                format_container: Some("flac".to_string()),
                codec: Some("flac".to_string()),
                bitrate_kbps: Some(900),
                sample_rate_hz: Some(44_100),
                channels: Some(2),
                is_primary: Some(true),
                status: Some(MusicFileStatus::Ready),
            }),
            metadata_fields: None,
        },
    )
    .expect("create local track")
    .track
    .id
}

fn create_yt_track(
    conn: &mut rusqlite::Connection,
    video_id: &str,
    title: &str,
    artist: &str,
    album: &str,
    duration_ms: i64,
    artwork_cache_key: Option<&str>,
) -> String {
    let rec = yt_db::upsert_youtube_track(
        conn,
        &yt_db::UpsertYouTubeTrackInput {
            video_id: video_id.to_string(),
            title: title.to_string(),
            artist: artist.to_string(),
            album: (!album.is_empty()).then(|| album.to_string()),
            duration_ms: Some(duration_ms),
            thumbnail_url: Some("https://i.ytimg.com/vi/test/hqdefault.jpg".to_string()),
        },
    )
    .expect("upsert youtube track");
    if let Some(key) = artwork_cache_key {
        yt_db::update_external_track_artwork_cache_key(conn, &rec.track_id, Some(key))
            .expect("update yt artwork");
    }
    rec.track_id
}

fn local_ts_ms(year: i32, month: Month, day: u8, hour: u8, minute: u8, tz_min: i32) -> i64 {
    let offset = UtcOffset::from_whole_seconds(tz_min * 60).unwrap();
    let date = Date::from_calendar_date(year, month, day).unwrap();
    let time = Time::from_hms(hour, minute, 0).unwrap();
    date.with_time(time).assume_offset(offset).unix_timestamp() * 1_000
}

fn count_events(db: &Database) -> i64 {
    db.with_conn(|conn| {
        conn.query_row("SELECT COUNT(*) FROM music_listening_events", [], |r| {
            r.get(0)
        })
        .map_err(|e| AppError::from_sqlite(e, "count"))
    })
    .unwrap()
}

fn valid_art_key(fill: char) -> String {
    format!("art_{}", std::iter::repeat(fill).take(64).collect::<String>())
}

#[test]
fn v8_upgrades_to_v9_with_backup_strict_schema_indexes_and_idempotency() {
    let dir = TempDbDir::new("v8-to-v9");
    let db_path = dir.db_path();

    let local_track_id = {
        let db = Database::open_at(&db_path).expect("open db");
        let tid = db
            .with_conn_mut(|conn| {
                let tid = create_local_track(
                    conn,
                    "Existing Track",
                    "Existing Artist",
                    "Existing Album",
                    Some("Pop"),
                    180_000,
                    "C:\\Music\\existing.flac",
                    None,
                );
                // Simulate a v8 database before reopening.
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
                    DROP INDEX IF EXISTS idx_music_listening_events_source_started_at;
                    DROP INDEX IF EXISTS idx_music_listening_events_started_at;
                    DROP TABLE IF EXISTS music_listening_events;
                    DELETE FROM schema_migrations WHERE version >= 9;
                    PRAGMA user_version = 8;
                    "#,
                )
                .unwrap();
                Ok(tid)
            })
            .unwrap();
        drop(db);
        tid
    };

    let upgraded = Database::open_at(&db_path).expect("upgrade v8 -> v15");
    assert_eq!(migrations::LATEST_SCHEMA_VERSION, 15);
    assert_eq!(upgraded.health().schema_version, Some(15));

    let backups: Vec<String> = fs::read_dir(dir.path.join("backups"))
        .unwrap()
        .filter_map(|e| e.ok().and_then(|e| e.file_name().into_string().ok()))
        .collect();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with("orbit-pre-migration-v8-to-v15-")),
        "expected v8->v15 backup, got {backups:?}"
    );

    upgraded
        .with_conn_mut(|conn| {
            let table_sql: String = conn
                .query_row(
                    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'music_listening_events'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(table_sql.contains("STRICT"));

            let indexes: Vec<String> = {
                let mut stmt = conn
                    .prepare(
                        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'music_listening_events'",
                    )
                    .unwrap();
                stmt.query_map([], |r| r.get(0))
                    .unwrap()
                    .map(|r| r.unwrap())
                    .collect()
            };
            assert!(indexes.contains(&"idx_music_listening_events_started_at".to_string()));
            assert!(indexes.contains(&"idx_music_listening_events_source_started_at".to_string()));

            // Reject stream URLs in artwork_cache_key at SQLite level.
            let bad_insert = conn.execute(
                r#"
                INSERT INTO music_listening_events (
                    track_id, source_id, title_snapshot, started_at, ended_at, listened_ms, completed, artwork_cache_key
                )
                VALUES (?1, 'youtube_music', 'Bad', 1000, 31000, 30000, 1, 'https://rr1.googlevideo.com/videoplayback')
                "#,
                params![local_track_id],
            );
            assert!(bad_insert.is_err(), "CHECK must reject stream URLs");

            // Insert a valid event, delete the track, and verify snapshot survives (`ON DELETE SET NULL`).
            let ev_id = listening_stats::record_listening_event(
                conn,
                &RecordListeningEventInput {
                    track_id: local_track_id.clone(),
                    fallback_source_id: "local".to_string(),
                    fallback_duration_ms: Some(180_000),
                    started_at: 100_000,
                    ended_at: 145_000,
                    listened_ms: 45_000,
                },
            )?
            .expect("inserted event");

            music::delete_track(conn, &local_track_id)?;

            let (tid_after, title_snap, artist_snap): (Option<String>, String, String) = conn
                .query_row(
                    "SELECT track_id, title_snapshot, artist_snapshot FROM music_listening_events WHERE id = ?1",
                    params![ev_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .unwrap();
            assert!(tid_after.is_none());
            assert_eq!(title_snap, "Existing Track");
            assert_eq!(artist_snap, "Existing Artist");

            let stats = listening_stats::get_listening_stats_at(
                conn,
                ListeningStatsRange::AllTime,
                ListeningStatsSourceFilter::All,
                420,
                200_000,
            )?;
            assert_eq!(stats.summary.total_plays, 1);
            assert_eq!(stats.summary.total_listened_ms, 45_000);
            assert_eq!(stats.top_songs[0].title, "Existing Track");
            assert_eq!(stats.top_songs[0].track_id, None);

            // Idempotent re-run of migrations.
            let v = migrations::run_migrations(conn)?;
            assert_eq!(v, 15);
            Ok(())
        })
        .unwrap();
}

#[test]
fn skip_and_completion_thresholds_handle_short_and_standard_tracks() {
    assert!(!should_record_listening_event(0, Some(180_000)));
    assert!(!should_record_listening_event(9_999, Some(180_000)));
    assert!(should_record_listening_event(10_000, Some(180_000)));
    assert!(!is_listening_event_completed(10_000, Some(180_000)));
    assert!(!is_listening_event_completed(29_999, Some(180_000)));
    assert!(is_listening_event_completed(30_000, Some(180_000)));

    // Short track (< 20s): 16s track -> 8s (>= 50%) is recorded AND completed!
    assert!(!should_record_listening_event(7_999, Some(16_000)));
    assert!(should_record_listening_event(8_000, Some(16_000)));
    assert!(is_listening_event_completed(8_000, Some(16_000)));

    // 40s track: 20s (>= 50%) is completed even though < 30s!
    assert!(is_listening_event_completed(20_000, Some(40_000)));
    assert!(!is_listening_event_completed(19_999, Some(40_000)));
}

#[test]
fn coordinator_tracks_active_listening_for_local_and_youtube_ignoring_pause_seek_and_quick_skips() {
    let dir = TempDbDir::new("coordinator");
    let db = Database::open_at(&dir.db_path()).unwrap();
    let (local_a, local_b, yt_a) = db
        .with_conn_mut(|conn| {
            let a = create_local_track(
                conn,
                "Track A",
                "Tulus",
                "Manusia",
                Some("Pop"),
                180_000,
                "C:\\Music\\a.flac",
                None,
            );
            let b = create_local_track(
                conn,
                "Track B",
                "Hindia",
                "Menari",
                Some("Indie"),
                180_000,
                "C:\\Music\\b.flac",
                None,
            );
            let y = create_yt_track(
                conn,
                "dQw4w9WgXcQ",
                "Track YT",
                "tulus",
                "Manusia",
                180_000,
                None,
            );
            Ok((a, b, y))
        })
        .unwrap();

    let state = AppDatabaseState::ready(db);
    let audio = Arc::new(FakeAudioPort::with_duration(180_000));
    let yt_port = Arc::new(FakeYouTubePort {
        file_path: dir.path.join("stream.webm"),
        duration_ms: Some(180_000),
    });
    let coord = PlaybackCoordinator::new(state.clone(), audio).with_youtube(yt_port);

    // 1. Play Track A for 12s, pause (ticks ignored), seek forward/back (no time added), resume 20s -> total 32s.
    coord
        .select_track_directly(DEFAULT_SOURCE_ID, &local_a, None, "C:\\Music\\a.flac", true)
        .unwrap();
    coord.record_play_tick(DEFAULT_SOURCE_ID, 12_000, 12_000).unwrap();
    coord.pause_current(DEFAULT_SOURCE_ID).unwrap();
    coord.record_play_tick(DEFAULT_SOURCE_ID, 60_000, 12_000).unwrap(); // paused -> ignored
    coord.seek_current(DEFAULT_SOURCE_ID, 120_000).unwrap(); // seek forward -> no time added
    coord.seek_current(DEFAULT_SOURCE_ID, 5_000).unwrap(); // seek backward -> no time added
    assert_eq!(coord.active_listened_ms(), 12_000);
    coord.play_current(DEFAULT_SOURCE_ID).unwrap();
    coord.record_play_tick(DEFAULT_SOURCE_ID, 20_000, 25_000).unwrap();
    assert_eq!(coord.active_listened_ms(), 32_000);

    // 2. Switch to Track B -> flushes Track A (32s, completed = 1).
    coord
        .select_track_directly(DEFAULT_SOURCE_ID, &local_b, None, "C:\\Music\\b.flac", true)
        .unwrap();
    // Quick skip on Track B (5s < 10s) -> ignored on Stop!
    coord.record_play_tick(DEFAULT_SOURCE_ID, 5_000, 5_000).unwrap();
    coord.stop_current(DEFAULT_SOURCE_ID).unwrap();

    // 3. Play YouTube track for 15s (recorded, NOT completed since < 30s and < 50% of 180s), flush on shutdown.
    coord
        .select_track_or_resolve(YOUTUBE_MUSIC_SOURCE_ID, &yt_a, None, None, true)
        .unwrap();
    coord
        .record_play_tick(YOUTUBE_MUSIC_SOURCE_ID, 15_000, 15_000)
        .unwrap();
    coord.shutdown_checkpoint(YOUTUBE_MUSIC_SOURCE_ID);
    // Double shutdown must not double-flush!
    coord.shutdown_checkpoint(YOUTUBE_MUSIC_SOURCE_ID);

    let db_ref = state.database().unwrap();
    assert_eq!(count_events(db_ref), 2);

    let rows: Vec<(String, String, i64, i64)> = db_ref
        .with_conn(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT source_id, title_snapshot, listened_ms, completed FROM music_listening_events ORDER BY id ASC",
                )
                .unwrap();
            Ok(stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                .unwrap()
                .map(|r| r.unwrap())
                .collect())
        })
        .unwrap();

    assert_eq!(rows[0], ("local".to_string(), "Track A".to_string(), 32_000, 1));
    assert_eq!(rows[1], ("youtube_music".to_string(), "Track YT".to_string(), 15_000, 0));

    // Also test EOF flush on local Track B (40s played).
    coord
        .select_track_directly(DEFAULT_SOURCE_ID, &local_b, None, "C:\\Music\\b.flac", true)
        .unwrap();
    let snap = coord.snapshot(DEFAULT_SOURCE_ID).unwrap();
    let inst_id = snap.playback_instance_id.unwrap();
    coord.record_play_tick(DEFAULT_SOURCE_ID, 40_000, 40_000).unwrap();
    coord.handle_natural_end(DEFAULT_SOURCE_ID, &inst_id).unwrap();
    // Duplicate EOF must not double-flush!
    coord.handle_natural_end(DEFAULT_SOURCE_ID, &inst_id).unwrap();

    assert_eq!(count_events(db_ref), 3);
}

#[test]
fn aggregation_filters_streaks_sessions_heatmap_and_cross_source_artist_dedup() {
    let dir = TempDbDir::new("aggregate");
    let db = Database::open_at(&dir.db_path()).unwrap();
    let tz_wib = 420; // UTC+07:00
    let art_local = valid_art_key('a');
    let art_yt = valid_art_key('b');

    // Reference "now": Sunday 2026-12-20 22:00 WIB (local slot 5: Late 20-24, day 6: Sun)
    let now_ms = local_ts_ms(2026, Month::December, 20, 22, 0, tz_wib);

    db.with_conn_mut(|conn| {
        let local_t1 = create_local_track(
            conn,
            "Hati-Hati di Jalan",
            "Tulus",
            "Manusia",
            Some("Pop"),
            240_000,
            "C:\\Music\\t1.flac",
            Some(&art_local),
        );
        let yt_t1 = create_yt_track(
            conn,
            "abcDEF12345",
            "Interaksi",
            " tulus ",
            "Manusia",
            180_000,
            Some(&art_yt),
        );
        let local_t2 = create_local_track(
            conn,
            "No Genre No Album",
            "Nadin Amizah",
            "",
            None,
            200_000,
            "C:\\Music\\t2.flac",
            None,
        );

        let insert = |conn: &mut rusqlite::Connection, tid: &str, src: &str, start: i64, listened: u64| {
            listening_stats::record_listening_event(
                conn,
                &RecordListeningEventInput {
                    track_id: tid.to_string(),
                    fallback_source_id: src.to_string(),
                    fallback_duration_ms: None,
                    started_at: start,
                    ended_at: start + listened as i64,
                    listened_ms: listened,
                },
            )
            .unwrap()
            .expect("event persisted");
        };

        // Previous week (10 days ago, Thu Dec 10 10:00 WIB) -> 1 event, 60_000ms (also tests longest streak run of 1).
        insert(
            conn,
            &local_t1,
            "local",
            local_ts_ms(2026, Month::December, 10, 10, 0, tz_wib),
            60_000,
        );

        // Current week: 3 consecutive days (Fri Dec 18, Sat Dec 19, Sun Dec 20)
        // Fri Dec 18 01:00 WIB (= Thu Dec 17 18:00 UTC -> proves local TZ matters!)
        // day_idx = 4 (Fri), slot_idx = 0 (00-04 Night)
        insert(
            conn,
            &local_t1,
            "local",
            local_ts_ms(2026, Month::December, 18, 1, 0, tz_wib),
            120_000,
        );

        // Sat Dec 19 14:00 WIB (day_idx = 5 Sat, slot_idx = 3 Midday 12-16)
        // Session A: 2 events 15 min apart -> merged into 1 session!
        let sat_1 = local_ts_ms(2026, Month::December, 19, 14, 0, tz_wib);
        insert(conn, &local_t1, "local", sat_1, 60_000);
        // Gap = 15 min (900_000ms) <= 30 min -> same session!
        insert(conn, &yt_t1, "youtube_music", sat_1 + 60_000 + 900_000, 90_000);

        // Sun Dec 20 20:30 WIB (day_idx = 6 Sun, slot_idx = 5 Late 20-24)
        // Session B: 1 event (gap > 30 min from Sat)
        insert(
            conn,
            &local_t2,
            "local",
            local_ts_ms(2026, Month::December, 20, 20, 30, tz_wib),
            20_000, // recorded, NOT completed (< 30s and < 50% of 200s)
        );
        // Gap from 20:30:20 to 21:00:20 = exactly 30 min (1_800_000ms) -> merges into Session B!
        let sun_2 = local_ts_ms(2026, Month::December, 20, 20, 30, tz_wib) + 20_000 + 1_800_000;
        insert(conn, &yt_t1, "youtube_music", sun_2, 40_000);

        Ok(())
    })
    .unwrap();

    // 1. Combined Week stats
    let all_week = db
        .with_conn(|conn| {
            listening_stats::get_listening_stats_at(
                conn,
                ListeningStatsRange::Week,
                ListeningStatsSourceFilter::All,
                tz_wib,
                now_ms,
            )
        })
        .unwrap();

    assert_eq!(all_week.summary.total_plays, 4); // 20s Nadin event is not completed
    assert_eq!(all_week.summary.total_listened_ms, 120_000 + 60_000 + 90_000 + 20_000 + 40_000);
    assert_eq!(all_week.summary.previous_period_listened_ms, Some(60_000));
    assert_eq!(all_week.summary.explored_tracks, 3);
    assert_eq!(all_week.summary.unique_artists, 2); // Tulus (merged) + Nadin Amizah
    assert_eq!(all_week.summary.unique_albums, 1); // Manusia (empty ignored)
    assert_eq!(all_week.summary.current_streak_days, 3); // Dec 18, 19, 20
    assert_eq!(all_week.summary.longest_streak_days, 3);

    // Sessions: Fri (120s), Sat (60s + 90s = 150s), Sun (20s + 40s = 60s) -> 3 sessions, longest 150s, avg 110s
    assert_eq!(all_week.sessions.total_sessions, 3);
    assert_eq!(all_week.sessions.longest_session_ms, 150_000);
    assert_eq!(all_week.sessions.avg_session_ms, 110_000);

    // Heatmap 7x6 in WIB
    assert_eq!(all_week.heatmap.len(), 7);
    assert!(all_week.heatmap.iter().all(|row| row.len() == 6));
    assert_eq!(all_week.heatmap[4][0].listened_ms, 120_000); // Fri 01:00 WIB -> Night
    assert_eq!(all_week.heatmap[4][0].plays, 1);
    assert_eq!(all_week.heatmap[5][3].listened_ms, 150_000); // Sat 14:00 WIB -> Midday
    assert_eq!(all_week.heatmap[5][3].plays, 2);
    assert_eq!(all_week.heatmap[6][5].listened_ms, 60_000); // Sun 20:30/21:00 WIB -> Late
    assert_eq!(all_week.heatmap[6][5].plays, 1);

    // Cross-source Top Artist normalization ("Tulus" + " tulus ")
    assert_eq!(all_week.top_artists.len(), 2);
    assert_eq!(all_week.top_artists[0].artist, "Tulus");
    assert_eq!(all_week.top_artists[0].plays, 4);
    assert_eq!(all_week.top_artists[0].listened_ms, 310_000);
    assert_eq!(all_week.top_artists[0].track_count, 2);

    // Top Albums ignores empty
    assert_eq!(all_week.top_albums.len(), 1);
    assert_eq!(all_week.top_albums[0].album, "Manusia");
    assert_eq!(all_week.top_albums[0].plays, 4);

    // Top Genres ignores null/empty
    assert_eq!(all_week.top_genres.len(), 1);
    assert_eq!(all_week.top_genres[0].genre, "Pop");
    assert_eq!(all_week.top_genres[0].plays, 2);

    // 2. Local-only filter
    let local_only = db
        .with_conn(|conn| {
            listening_stats::get_listening_stats_summary_at(
                conn,
                ListeningStatsRange::Week,
                ListeningStatsSourceFilter::Local,
                tz_wib,
                now_ms,
            )
        })
        .unwrap();
    assert_eq!(local_only.total_plays, 2);
    assert_eq!(local_only.total_listened_ms, 200_000);
    assert_eq!(local_only.previous_period_listened_ms, Some(60_000));

    // 3. YouTube-only filter
    let yt_only = db
        .with_conn(|conn| {
            listening_stats::get_listening_stats_summary_at(
                conn,
                ListeningStatsRange::Week,
                ListeningStatsSourceFilter::YoutubeMusic,
                tz_wib,
                now_ms,
            )
        })
        .unwrap();
    assert_eq!(yt_only.total_plays, 2);
    assert_eq!(yt_only.total_listened_ms, 130_000);
    assert_eq!(yt_only.previous_period_listened_ms, Some(0));
    assert_eq!(yt_only.unique_artists, 1);

    // 4. All-time has null previous_period_listened_ms
    let all_time = db
        .with_conn(|conn| {
            listening_stats::get_listening_stats_summary_at(
                conn,
                ListeningStatsRange::AllTime,
                ListeningStatsSourceFilter::All,
                tz_wib,
                now_ms,
            )
        })
        .unwrap();
    assert_eq!(all_time.previous_period_listened_ms, None);
    assert_eq!(all_time.total_plays, 5);
    assert_eq!(all_time.total_listened_ms, 390_000);
}
