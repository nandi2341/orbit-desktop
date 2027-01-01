use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use rusqlite::params;

use orbit_lib::audio::{
    AudioEngineSnapshot, AudioFormatKind, AudioPlaybackState, AudioTrackInfo,
};
use orbit_lib::db::{
    lyrics as lyrics_db, migrations, music, playback, scanner as scanner_db, youtube as yt_db,
    AppDatabaseState, Database,
};
use orbit_lib::error::{AppError, AppResult};
use orbit_lib::lyrics::http::CancellationToken;
use orbit_lib::lyrics::{
    LyricsProvenance, LyricsSourceKind, LyricsStatus, LyricsSyncKind, UpsertTrackLyricsInput,
};
use orbit_lib::music_models::{
    AddMusicPlaylistEntryInput, CreateMusicPlaylistInput, CreateMusicTrackInput,
    MusicPlaylistEntryAvailability,
};
use orbit_lib::playback_coordinator::{
    PlaybackAudioPort, PlaybackCoordinator, YouTubePlaybackPort, YOUTUBE_MUSIC_SOURCE_ID,
};
use orbit_lib::playback_models::{PlaybackItemAvailability, QueueLane};
use orbit_lib::youtube::{
    execute_stream_download_policy, PreparedYouTubeStream, StreamAttemptOutcome,
    StreamFileCache, StreamUrlCache, YouTubeError, YouTubeErrorCode, YouTubeMusicService,
    YouTubeStreamResolver, DEFAULT_MAX_STREAM_CACHE_BYTES, DEFAULT_MAX_TRACK_BYTES,
};

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let path = std::env::temp_dir().join(format!(
            "orbit_yt_int_{label}_{}",
            uuid::Uuid::new_v4()
        ));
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

struct FakeAudioPort {
    state: Mutex<AudioEngineSnapshot>,
    loaded_paths: Mutex<Vec<String>>,
}

impl FakeAudioPort {
    fn new() -> Self {
        Self {
            state: Mutex::new(AudioEngineSnapshot::default()),
            loaded_paths: Mutex::new(Vec::new()),
        }
    }

    fn loaded_paths(&self) -> Vec<String> {
        self.loaded_paths.lock().unwrap().clone()
    }
}

impl PlaybackAudioPort for FakeAudioPort {
    fn load_track(&self, path: &str) -> AppResult<AudioEngineSnapshot> {
        self.loaded_paths.lock().unwrap().push(path.to_string());
        let mut s = self.state.lock().unwrap();
        s.state = AudioPlaybackState::Paused;
        s.position_ms = 0;
        // Intentionally mimic Symphonia MKV/WebM returning `duration_ms = None`.
        s.duration_ms = None;
        s.track = Some(AudioTrackInfo {
            file_path: path.to_string(),
            format: AudioFormatKind::Opus,
            container: "webm".to_string(),
            sample_rate_hz: 48_000,
            channels: 2,
            duration_ms: None,
        });
        Ok(s.clone())
    }

    fn play(&self) -> AppResult<AudioEngineSnapshot> {
        let mut s = self.state.lock().unwrap();
        s.state = AudioPlaybackState::Playing;
        Ok(s.clone())
    }

    fn pause(&self) -> AppResult<AudioEngineSnapshot> {
        let mut s = self.state.lock().unwrap();
        s.state = AudioPlaybackState::Paused;
        Ok(s.clone())
    }

    fn stop(&self) -> AppResult<AudioEngineSnapshot> {
        let mut s = self.state.lock().unwrap();
        s.state = AudioPlaybackState::Stopped;
        s.position_ms = 0;
        Ok(s.clone())
    }

    fn seek(&self, position_ms: u64) -> AppResult<AudioEngineSnapshot> {
        let mut s = self.state.lock().unwrap();
        s.position_ms = position_ms;
        Ok(s.clone())
    }

    fn set_volume(&self, volume: f32, muted: bool) -> AppResult<AudioEngineSnapshot> {
        let mut s = self.state.lock().unwrap();
        s.volume = volume;
        s.muted = muted;
        Ok(s.clone())
    }

    fn get_state(&self) -> AppResult<AudioEngineSnapshot> {
        Ok(self.state.lock().unwrap().clone())
    }
}

struct FakeYouTubePort {
    active_tokens: Mutex<Vec<CancellationToken>>,
    cancel_count: AtomicUsize,
    pre_resolved: Mutex<Vec<String>>,
    delay_ms: Mutex<u64>,
    entered_prepare: AtomicBool,
}

impl FakeYouTubePort {
    fn new() -> Self {
        Self {
            active_tokens: Mutex::new(Vec::new()),
            cancel_count: AtomicUsize::new(0),
            pre_resolved: Mutex::new(Vec::new()),
            delay_ms: Mutex::new(0),
            entered_prepare: AtomicBool::new(false),
        }
    }
}

impl YouTubePlaybackPort for FakeYouTubePort {
    fn begin_active_token(&self) -> CancellationToken {
        let tok = CancellationToken::new();
        let mut guard = self.active_tokens.lock().unwrap();
        for prev in guard.iter() {
            if !prev.is_cancelled() {
                prev.cancel();
                self.cancel_count.fetch_add(1, Ordering::Relaxed);
            }
        }
        guard.push(tok.clone());
        tok
    }

    fn cancel_active(&self) {
        let guard = self.active_tokens.lock().unwrap();
        for prev in guard.iter() {
            if !prev.is_cancelled() {
                prev.cancel();
                self.cancel_count.fetch_add(1, Ordering::Relaxed);
            }
        }
    }

    fn prepare_track(
        &self,
        video_id: &str,
        duration_hint_ms: Option<u64>,
        token: &CancellationToken,
    ) -> AppResult<PreparedYouTubeStream> {
        self.entered_prepare.store(true, Ordering::Release);
        let delay = *self.delay_ms.lock().unwrap();
        if delay > 0 {
            let start = std::time::Instant::now();
            while start.elapsed() < Duration::from_millis(delay) {
                if token.is_cancelled() {
                    return Err(AppError::file_unavailable("YouTubeStream", "cancelled"));
                }
                thread::sleep(Duration::from_millis(5));
            }
        }
        if token.is_cancelled() {
            return Err(AppError::file_unavailable("YouTubeStream", "cancelled"));
        }
        Ok(PreparedYouTubeStream {
            file_path: PathBuf::from(format!("C:\\temp\\stream_cache\\{video_id}.webm")),
            duration_ms: duration_hint_ms,
            bytes: 3_445_462,
            from_file_cache: false,
        })
    }

    fn pre_resolve_next(&self, video_id: String) {
        self.pre_resolved.lock().unwrap().push(video_id);
    }
}

#[test]
fn v7_upgrades_to_v8_with_backup_fk_integrity_and_idempotency() {
    let dir = TempDbDir::new("v7-to-v8");
    let db_path = dir.db_path();

    // Create a fresh DB then simulate a realistic v7 state with a local track, playlist, and spotify session.
    let (local_track_id, local_rowid) = {
        let db = Database::open_at(&db_path).unwrap();
        let seeded = db
            .with_conn_mut(|conn| {
                let track = music::create_track(
                    conn,
                    CreateMusicTrackInput {
                        source_id: Some("local".to_string()),
                        folder_id: None,
                        title: "Local Track".to_string(),
                        artist_name: Some("Local Artist".to_string()),
                        album_title: Some("Local Album".to_string()),
                        album_artist: None,
                        album_grouping_source: None,
                        album_folder_key: None,
                        genre: None,
                        track_number: None,
                        disc_number: None,
                        year: Some(2024),
                        duration_ms: Some(180_000),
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
                let rowid: i64 = conn
                    .query_row(
                        "SELECT rowid FROM music_tracks WHERE id = ?1",
                        params![&track.track.id],
                        |r| r.get(0),
                    )
                    .unwrap();

                conn.execute_batch(
                    r#"
                    PRAGMA foreign_keys = OFF;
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
                    DROP TABLE IF EXISTS music_youtube_settings;
                    DROP TABLE IF EXISTS music_external_tracks;
                    DELETE FROM music_queue_sessions WHERE source_id = 'youtube_music';
                    DELETE FROM music_source_preferences WHERE source_id = 'youtube_music';
                    DELETE FROM music_sources WHERE id = 'youtube_music';
                    UPDATE music_sources SET status = 'disconnected', last_error = NULL WHERE id = 'spotify';
                    DELETE FROM schema_migrations WHERE version >= 8;
                    PRAGMA user_version = 7;
                    PRAGMA foreign_keys = ON;
                    "#,
                )
                .unwrap();
                Ok((track.track.id, rowid))
            })
            .unwrap();
        drop(db);
        seeded
    };

    // Reopen -> must create automatic pre-migration v7->v8 backup and upgrade cleanly.
    let upgraded = Database::open_at(&db_path).expect("upgrade v7 -> v12");
    assert_eq!(upgraded.health().schema_version, Some(migrations::LATEST_SCHEMA_VERSION));

    let backups: Vec<String> = fs::read_dir(dir.path.join("backups"))
        .unwrap()
        .filter_map(|e| e.ok().and_then(|e| e.file_name().into_string().ok()))
        .collect();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with("orbit-pre-migration-v7-to-v12-")),
        "expected v7->v12 backup, got {backups:?}"
    );

    upgraded
        .with_conn(|conn| {
            let fk_check: Option<String> = conn
                .query_row("PRAGMA foreign_key_check;", [], |r| r.get(0))
                .ok();
            assert!(fk_check.is_none(), "foreign_key_check failed: {fk_check:?}");

            let rowid_after: i64 = conn
                .query_row(
                    "SELECT rowid FROM music_tracks WHERE id = ?1",
                    params![&local_track_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(rowid_after, local_rowid);

            let sources = music::list_sources(conn)?;
            let ids: Vec<&str> = sources.iter().map(|s| s.id.as_str()).collect();
            assert_eq!(ids, vec!["local", "youtube_music", "windows_media", "spotify"]);
            let spotify = sources.iter().find(|s| s.id == "spotify").unwrap();
            assert!(!spotify.enabled);
            assert_eq!(spotify.status.as_str(), "unavailable");
            Ok(())
        })
        .unwrap();

    // Idempotent second run.
    upgraded
        .with_conn_mut(|conn| {
            let v = migrations::run_migrations(conn)?;
            assert_eq!(v, migrations::LATEST_SCHEMA_VERSION);
            Ok(())
        })
        .unwrap();
}

#[test]
fn youtube_tracks_stay_isolated_from_local_library_and_scanner_but_work_in_queue_playlists_and_lyrics() {
    let db = Database::open_in_memory().unwrap();

    db.with_conn_mut(|conn| {
        // Persist a YouTube track twice -> must be idempotent (single track_id).
        let input = yt_db::UpsertYouTubeTrackInput {
            video_id: "lYBUbBu4W08".to_string(),
            title: "Never Gonna Give You Up".to_string(),
            artist: "Rick Astley".to_string(),
            album: Some("Whenever You Need Somebody".to_string()),
            duration_ms: Some(214_000),
            thumbnail_url: Some("https://yt3.googleusercontent.com/cover=w120-h120".to_string()),
        };
        let first = yt_db::upsert_youtube_track(conn, &input)?;
        let second = yt_db::upsert_youtube_track(conn, &input)?;
        assert_eq!(first.track_id, second.track_id);

        // Forbidden URLs/paths rejected by validation AND SQLite CHECK constraint.
        for bad_thumb in [
            "https://rr2---sn-in2pq.googlevideo.com/videoplayback?itag=251",
            "https://example.com/stream_cache/lYBUbBu4W08.webm",
            "http://yt3.googleusercontent.com/insecure.jpg",
        ] {
            let bad_input = yt_db::UpsertYouTubeTrackInput {
                thumbnail_url: Some(bad_thumb.to_string()),
                video_id: "aaaaaaaaaaa".to_string(),
                ..input.clone()
            };
            assert!(
                yt_db::upsert_youtube_track(conn, &bad_input).is_err(),
                "expected rejection for {bad_thumb}"
            );
        }

        let raw_check = conn.execute(
            "INSERT INTO music_external_tracks (track_id, provider, external_id, thumbnail_url, artwork_cache_key, created_at, updated_at)
             VALUES (?1, 'youtube_music', 'bbbbbbbbbbb', 'https://rr1.googlevideo.com/audio', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
            params![&first.track_id],
        );
        assert!(raw_check.is_err(), "SQLite CHECK must reject googlevideo URL");

        // Strict isolation from local library, search, albums, artists, and file assets.
        let local_tracks = music::list_tracks(conn, None)?;
        assert_eq!(local_tracks.total, 0);
        let search = music::search_music(conn, "Never Gonna", Some(10))?;
        assert!(search.tracks.is_empty());
        assert_eq!(music::list_albums(conn, None)?.total, 0);
        assert_eq!(music::list_artists(conn, None)?.total, 0);
        let asset_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM music_file_assets WHERE track_id = ?1",
                params![&first.track_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(asset_count, 0);
        let dup_groups = scanner_db::list_duplicate_groups(conn, None)?;
        assert!(dup_groups.is_empty());

        // Queue & Playlist treat youtube_music tracks as Ready even with in_library = 0.
        let q_item = playback::enqueue_track(conn, YOUTUBE_MUSIC_SOURCE_ID, &first.track_id, QueueLane::Regular)?;
        assert_eq!(q_item.availability, PlaybackItemAvailability::Ready);

        let pl = music::create_playlist(
            conn,
            CreateMusicPlaylistInput {
                name: "Mixed Favorites".to_string(),
                description: None,
                custom_artwork_cache_key: None,
            },
        )?;
        let entry = music::add_playlist_entry(
            conn,
            AddMusicPlaylistEntryInput {
                playlist_id: pl.id,
                track_id: first.track_id.clone(),
            },
        )?;
        assert_eq!(entry.availability, MusicPlaylistEntryAvailability::Ready);

        // LRCLIB lyrics table accepts youtube_music track_id via valid FK.
        let saved_lyrics = lyrics_db::upsert_track_lyrics(
            conn,
            &UpsertTrackLyricsInput {
                track_id: first.track_id.clone(),
                status: LyricsStatus::Available,
                sync_kind: LyricsSyncKind::Plain,
                raw_format: None,
                source_kind: LyricsSourceKind::OnlineProvider,
                raw_text: Some("We're no strangers to love".to_string()),
                parsed: None,
                language: Some("en".to_string()),
                offset_ms: 0,
                user_edited: false,
                lock_auto_overwrite: false,
                provenance: LyricsProvenance {
                    provider_id: Some("lrclib".to_string()),
                    provider_name: Some("LRCLIB".to_string()),
                    provider_track_ref: Some("12345".to_string()),
                    source_ref: None,
                    attribution: None,
                    instrumental_evidence: None,
                },
                status_detail: None,
                last_checked_at: None,
            },
        )?;
        assert_eq!(saved_lyrics.track_id, first.track_id);

        // Custom yt-dlp path persists in music_youtube_settings.
        let saved_cfg = yt_db::set_ytdlp_custom_path(conn, Some(r"C:\tools\yt-dlp.exe"))?;
        assert_eq!(saved_cfg.ytdlp_custom_path.as_deref(), Some(r"C:\tools\yt-dlp.exe"));
        Ok(())
    })
    .unwrap();
}

#[test]
fn download_policy_handles_validated_redirects_limits_retries_and_403() {
    let tok = CancellationToken::new();
    let start = "https://rr1---sn-a.googlevideo.com/videoplayback?itag=251";

    // 1. Up to 2 valid *.googlevideo.com redirects succeed.
    let mut hops = 0;
    let bytes = execute_stream_download_policy(start, false, &tok, |target, _| {
        hops += 1;
        match hops {
            1 => Ok(StreamAttemptOutcome::Redirect(
                "https://rr2---sn-b.googlevideo.com/videoplayback?itag=251".to_string(),
            )),
            2 => {
                assert_eq!(target.host, "rr2---sn-b.googlevideo.com");
                Ok(StreamAttemptOutcome::Redirect(
                    "https://rr3---sn-c.googlevideo.com/videoplayback?itag=251".to_string(),
                ))
            }
            _ => Ok(StreamAttemptOutcome::Complete(1234)),
        }
    })
    .unwrap();
    assert_eq!(bytes, 1234);
    assert_eq!(hops, 3);

    // 2. 3rd redirect is rejected cleanly.
    let err = execute_stream_download_policy(start, false, &tok, |_, _| {
        Ok(StreamAttemptOutcome::Redirect(
            "https://rr2---sn-b.googlevideo.com/loop".to_string(),
        ))
    })
    .unwrap_err();
    assert_eq!(err.code, YouTubeErrorCode::SecurityRejected);

    // 3. Off-host redirect is rejected.
    let err = execute_stream_download_policy(start, false, &tok, |_, _| {
        Ok(StreamAttemptOutcome::Redirect(
            "https://evil.example.com/payload".to_string(),
        ))
    })
    .unwrap_err();
    assert_eq!(err.code, YouTubeErrorCode::SecurityRejected);

    // 4. 1x transient retry recovers cleanly.
    let mut attempts = 0;
    let recovered = execute_stream_download_policy(start, false, &tok, |_, _| {
        attempts += 1;
        if attempts == 1 {
            Err(YouTubeError::new(YouTubeErrorCode::Network, "transient reset"))
        } else {
            Ok(StreamAttemptOutcome::Complete(5678))
        }
    })
    .unwrap();
    assert_eq!(recovered, 5678);
    assert_eq!(attempts, 2);

    // 5. HTTP 403 surfaces as Forbidden without burning transient retry.
    let mut forbidden_attempts = 0;
    let f_err = execute_stream_download_policy(start, false, &tok, |_, _| {
        forbidden_attempts += 1;
        Ok(StreamAttemptOutcome::Forbidden)
    })
    .unwrap_err();
    assert_eq!(f_err.code, YouTubeErrorCode::Forbidden);
    assert_eq!(forbidden_attempts, 1);
}

#[test]
fn playback_coordinator_handles_youtube_fallback_duration_preresolve_and_cancellation() {
    let dir = TempDbDir::new("coord-yt");
    let db = Database::open_at(&dir.db_path()).unwrap();
    let db_state = AppDatabaseState::ready(db);

    let (t1, t2) = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            let t1 = yt_db::upsert_youtube_track(
                conn,
                &yt_db::UpsertYouTubeTrackInput {
                    video_id: "lYBUbBu4W08".to_string(),
                    title: "Track One".to_string(),
                    artist: "Artist One".to_string(),
                    album: None,
                    duration_ms: Some(214_000),
                    thumbnail_url: None,
                },
            )?;
            let t2 = yt_db::upsert_youtube_track(
                conn,
                &yt_db::UpsertYouTubeTrackInput {
                    video_id: "BSTsnWoslP4".to_string(),
                    title: "Track Two".to_string(),
                    artist: "Artist Two".to_string(),
                    album: None,
                    duration_ms: Some(354_000),
                    thumbnail_url: None,
                },
            )?;
            playback::enqueue_track(conn, YOUTUBE_MUSIC_SOURCE_ID, &t2.track_id, QueueLane::Regular)?;
            Ok((t1, t2))
        })
        .unwrap();

    let fake_audio = Arc::new(FakeAudioPort::new());
    let fake_yt = Arc::new(FakeYouTubePort::new());
    let coord = PlaybackCoordinator::new(db_state.clone(), fake_audio.clone())
        .with_youtube(fake_yt.clone());

    // Select YouTube track -> duration_ms falls back to metadata (214_000) when audio engine reports None.
    let res = coord
        .select_track_or_resolve(YOUTUBE_MUSIC_SOURCE_ID, &t1.track_id, None, None, true)
        .unwrap();
    assert_eq!(res.audio.as_ref().unwrap().duration_ms, Some(214_000));
    assert_eq!(fake_audio.loaded_paths().len(), 1);

    // Tick at 195s (19s remaining <= 20s lead) triggers pre_resolve_next for t2.video_id!
    coord
        .record_play_tick(YOUTUBE_MUSIC_SOURCE_ID, 250, 195_000)
        .unwrap();
    assert_eq!(
        fake_yt.pre_resolved.lock().unwrap().as_slice(),
        &[t2.video_id.clone()]
    );

    // Rapid cancellation: start slow load for t1 in thread, then immediately switch/stop.
    *fake_yt.delay_ms.lock().unwrap() = 400;
    fake_yt.entered_prepare.store(false, Ordering::Release);
    let coord_bg = coord.clone();
    let t1_id = t1.track_id.clone();
    let handle = thread::spawn(move || {
        coord_bg.select_track_or_resolve(YOUTUBE_MUSIC_SOURCE_ID, &t1_id, None, None, true)
    });

    while !fake_yt.entered_prepare.load(Ordering::Acquire) {
        thread::sleep(Duration::from_millis(5));
    }
    coord.stop_current(YOUTUBE_MUSIC_SOURCE_ID).unwrap();

    let bg_res = handle.join().unwrap();
    assert!(bg_res.is_err(), "cancelled in-flight load must abort cleanly");
    assert!(fake_yt.cancel_count.load(Ordering::Relaxed) >= 1);
    assert_eq!(fake_audio.loaded_paths().len(), 1, "cancelled load must not hit AudioEngine");

    // Verify YouTubeMusicService custom path probe gracefully reports YTDLP_NOT_FOUND on missing path.
    let cache_dir = dir.path.join("stream_cache");
    let svc = YouTubeMusicService::from_parts(
        Arc::new(YouTubeStreamResolver::new().with_executable(dir.path.join("missing-yt-dlp.exe"))),
        Arc::new(StreamFileCache::new(cache_dir, DEFAULT_MAX_STREAM_CACHE_BYTES, DEFAULT_MAX_TRACK_BYTES).unwrap()),
    );
    let status = svc.ytdlp_status();
    assert!(!status.available);
    assert_eq!(status.error_code.as_deref(), Some("YTDLP_NOT_FOUND"));
    let _ = StreamUrlCache::default();
}
