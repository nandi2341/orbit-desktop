use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use orbit_lib::audio::{
    AudioEngine, AudioEngineSnapshot, AudioFormatKind, AudioPlaybackState, AudioTrackInfo,
    MockOutputBackend,
};
use orbit_lib::db::{music, playback, AppDatabaseState, Database};
use orbit_lib::error::{AppError, AppResult};
use orbit_lib::music_models::{
    CreateMusicFileAssetInput, CreateMusicTrackInput, MusicFileStatus, MusicFormatStatus,
};
use orbit_lib::playback_coordinator::{PlaybackAudioPort, PlaybackCoordinator};
use orbit_lib::playback_models::{PlaybackCoordinatorSnapshot, QueueLane, RepeatMode};
use orbit_lib::playback_runtime::PlaybackRuntime;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(
        r"C:\Users\Dell\.gemini\antigravity\brain\3eb923b6-13dc-4920-acbc-19c6153399f6\scratch\m1-spikes\fixtures",
    )
}

struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "orbit_m7_{prefix}_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        Self { root: dir }
    }

    fn open_db(&self) -> AppDatabaseState {
        let db = Database::open_at(&self.root.join("orbit_m7.db")).unwrap();
        AppDatabaseState::ready(db)
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

#[derive(Default)]
struct MockPortInner {
    snap: AudioEngineSnapshot,
    pause_calls: u32,
    play_calls: u32,
    volume_history: Vec<(f32, bool)>,
}

#[derive(Clone, Default)]
struct MockPort {
    inner: Arc<Mutex<MockPortInner>>,
}

impl MockPort {
    fn set_snapshot(&self, snap: AudioEngineSnapshot) {
        self.inner.lock().unwrap().snap = snap;
    }

    fn snapshot(&self) -> AudioEngineSnapshot {
        self.inner.lock().unwrap().snap.clone()
    }

    fn pause_calls(&self) -> u32 {
        self.inner.lock().unwrap().pause_calls
    }

    fn play_calls(&self) -> u32 {
        self.inner.lock().unwrap().play_calls
    }

    fn last_volume(&self) -> Option<(f32, bool)> {
        self.inner.lock().unwrap().volume_history.last().copied()
    }
}

impl PlaybackAudioPort for MockPort {
    fn load_track(&self, path: &str) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        g.snap.track = Some(AudioTrackInfo {
            file_path: path.to_string(),
            format: AudioFormatKind::Flac,
            container: "flac".to_string(),
            sample_rate_hz: 44_100,
            channels: 2,
            duration_ms: Some(120_000),
        });
        g.snap.duration_ms = Some(120_000);
        g.snap.position_ms = 0;
        g.snap.device_disconnected = false;
        g.snap.last_error = None;
        g.snap.state = AudioPlaybackState::Paused;
        Ok(g.snap.clone())
    }

    fn play(&self) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        g.play_calls += 1;
        g.snap.state = AudioPlaybackState::Playing;
        Ok(g.snap.clone())
    }

    fn pause(&self) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        g.pause_calls += 1;
        if g.snap.state == AudioPlaybackState::Playing {
            g.snap.state = AudioPlaybackState::Paused;
        }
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
        g.volume_history.push((volume, muted));
        Ok(g.snap.clone())
    }

    fn get_state(&self) -> AppResult<AudioEngineSnapshot> {
        Ok(self.inner.lock().unwrap().snap.clone())
    }
}

fn seed_track(db_state: &AppDatabaseState, source_id: &str, title: &str, path: &str) -> String {
    db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::create_track(
                conn,
                CreateMusicTrackInput {
                    source_id: Some(source_id.to_string()),
                    folder_id: None,
                    title: title.to_string(),
                    artist_name: Some("Runtime Artist".to_string()),
                    album_title: Some("Runtime Album".to_string()),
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
                    format_status: Some(MusicFormatStatus::Supported),
                    file_status: Some(MusicFileStatus::Ready),
                    in_library: Some(true),
                    artwork_cache_key: None,
                    last_error: None,
                    primary_asset: Some(CreateMusicFileAssetInput {
                        folder_id: None,
                        file_path: path.to_string(),
                        file_size_bytes: Some(1024),
                        modified_at_ms: Some(1),
                        content_hash_sha256: None,
                        format_container: Some("flac".to_string()),
                        codec: Some("flac".to_string()),
                        bitrate_kbps: None,
                        sample_rate_hz: Some(44_100),
                        channels: Some(2),
                        is_primary: Some(true),
                        status: Some(MusicFileStatus::Ready),
                    }),
                    metadata_fields: None,
                },
            )
        })
        .unwrap()
        .track
        .id
}

#[test]
fn runtime_routes_eof_protects_stale_and_duplicate_events_and_advances_exact_order() {
    let ws = TempWorkspace::new("eof");
    let db_state = ws.open_db();
    let t1 = seed_track(&db_state, "local", "One", "C:\\fake\\one.flac");
    let t2 = seed_track(&db_state, "local", "Two", "C:\\fake\\two.flac");
    let t3 = seed_track(&db_state, "local", "Three", "C:\\fake\\three.flac");

    db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            playback::enqueue_track(conn, "local", &t3, QueueLane::Regular)?;
            playback::enqueue_track(conn, "local", &t2, QueueLane::Priority)?;
            Ok(())
        })
        .unwrap();

    let port = MockPort::default();
    let coordinator = PlaybackCoordinator::new(db_state.clone(), Arc::new(port.clone()));
    let emitted: Arc<Mutex<Vec<PlaybackCoordinatorSnapshot>>> = Arc::new(Mutex::new(Vec::new()));
    let emitted_cb = Arc::clone(&emitted);
    let runtime = PlaybackRuntime::spawn(
        coordinator.clone(),
        Some(Arc::new(move |snap| {
            emitted_cb.lock().unwrap().push(snap);
        })),
    );

    // Start playing Track 1.
    coordinator
        .select_track_directly("local", &t1, None, "C:\\fake\\one.flac", true)
        .unwrap();

    // 1. Stale EOF carrying wrong file path must be IGNORED.
    let stale_wrong_path = AudioEngineSnapshot {
        state: AudioPlaybackState::Ended,
        track: Some(AudioTrackInfo {
            file_path: "C:\\fake\\old_track.flac".to_string(),
            format: AudioFormatKind::Flac,
            container: "flac".to_string(),
            sample_rate_hz: 44_100,
            channels: 2,
            duration_ms: Some(120_000),
        }),
        ..AudioEngineSnapshot::default()
    };
    let out_stale = coordinator
        .handle_runtime_audio_event(&stale_wrong_path)
        .unwrap();
    assert!(!out_stale.transitioned);
    assert_eq!(out_stale.action.as_deref(), Some("stale_end_path_ignored"));

    // 2. Stale EOF while live engine is still Playing (e.g. delayed event after restart) must be IGNORED.
    let mut delayed_eof = port.snapshot();
    delayed_eof.state = AudioPlaybackState::Ended;
    let out_live = coordinator
        .handle_runtime_audio_event(&delayed_eof)
        .unwrap();
    assert!(!out_live.transitioned);
    assert_eq!(
        out_live.action.as_deref(),
        Some("stale_end_live_state_ignored")
    );

    // 3. Real natural EOF -> advances via Priority Queue (t2) FIRST!
    let mut real_eof = port.snapshot();
    real_eof.state = AudioPlaybackState::Ended;
    port.set_snapshot(real_eof.clone());
    runtime.on_audio_event(real_eof.clone());

    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline {
        if coordinator
            .snapshot("local")
            .unwrap()
            .queue
            .current_track_id
            .as_deref()
            == Some(t2.as_str())
        {
            break;
        }
        thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(
        coordinator
            .snapshot("local")
            .unwrap()
            .queue
            .current_track_id
            .as_deref(),
        Some(t2.as_str())
    );

    // 4. Duplicate EOF for t1 must NOT skip t2!
    runtime.on_audio_event(real_eof);
    thread::sleep(Duration::from_millis(120));
    assert_eq!(
        coordinator
            .snapshot("local")
            .unwrap()
            .queue
            .current_track_id
            .as_deref(),
        Some(t2.as_str())
    );

    // 5. Repeat One overrides Priority/Regular on natural EOF, then manual Next still advances to t3!
    db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| playback::set_repeat_mode(conn, "local", RepeatMode::One))
        .unwrap();
    let mut eof_t2 = port.snapshot();
    eof_t2.state = AudioPlaybackState::Ended;
    port.set_snapshot(eof_t2.clone());
    let repeat_out = coordinator.handle_runtime_audio_event(&eof_t2).unwrap();
    assert_eq!(repeat_out.action.as_deref(), Some("repeat_one"));
    assert_eq!(
        coordinator
            .snapshot("local")
            .unwrap()
            .queue
            .current_track_id
            .as_deref(),
        Some(t2.as_str())
    );

    let next_res = coordinator.next_track("local").unwrap();
    assert_eq!(
        next_res.queue.current_track_id.as_deref(),
        Some(t3.as_str())
    );
    assert!(!emitted.lock().unwrap().is_empty());

    runtime.shutdown();
}

#[test]
fn runtime_tick_accounts_only_playing_time_and_disconnect_or_error_auto_pauses() {
    let ws = TempWorkspace::new("ticks_disconnect");
    let db_state = ws.open_db();
    let t1 = seed_track(&db_state, "local", "Tick Song", "C:\\fake\\tick.flac");

    let port = MockPort::default();
    let coordinator = PlaybackCoordinator::new(db_state.clone(), Arc::new(port.clone()));
    let runtime = PlaybackRuntime::spawn(coordinator.clone(), None);

    coordinator
        .select_track_directly("local", &t1, None, "C:\\fake\\tick.flac", true)
        .unwrap();

    // Notify runtime that playback entered Playing.
    let mut playing_snap = port.snapshot();
    playing_snap.position_ms = 2_400;
    port.set_snapshot(playing_snap.clone());
    runtime.on_audio_event(playing_snap);

    // Poll deterministically until at least one runtime tick records playing ms.
    let deadline = Instant::now() + Duration::from_secs(2);
    let mut playing_acc = 0u64;
    while Instant::now() < deadline {
        playing_acc = coordinator.snapshot("local").unwrap().accumulated_play_ms;
        if playing_acc > 0 {
            break;
        }
        thread::sleep(Duration::from_millis(25));
    }
    assert!(playing_acc > 0, "runtime must accumulate actual playing ms");

    // Simulate output device disconnect -> auto-pause, preserve position, NO auto-resume, NO source switch!
    let mut dc_snap = port.snapshot();
    dc_snap.position_ms = 12_345;
    dc_snap.device_disconnected = true;
    dc_snap.state = AudioPlaybackState::Paused;
    dc_snap.last_error = Some(AppError::audio_device("Speakers unplugged"));
    port.set_snapshot(dc_snap.clone());
    let dc_out = coordinator.handle_runtime_audio_event(&dc_snap).unwrap();
    assert_eq!(
        dc_out.action.as_deref(),
        Some("device_disconnected_auto_paused")
    );
    assert!(!coordinator.is_playing());
    assert_eq!(coordinator.active_source_id(), "local");
    assert_eq!(
        coordinator.snapshot("local").unwrap().queue.position_ms,
        12_345
    );

    // Pause time must NOT accumulate!
    let paused_before = coordinator.snapshot("local").unwrap().accumulated_play_ms;
    thread::sleep(Duration::from_millis(320));
    let paused_after = coordinator.snapshot("local").unwrap().accumulated_play_ms;
    assert_eq!(paused_before, paused_after);

    // Reconnect snapshot (still paused) must NOT auto-resume!
    let mut reconnected = dc_snap;
    reconnected.device_disconnected = false;
    reconnected.state = AudioPlaybackState::Paused;
    reconnected.last_error = None;
    let play_calls_before = port.play_calls();
    coordinator
        .handle_runtime_audio_event(&reconnected)
        .unwrap();
    assert!(!coordinator.is_playing());
    assert_eq!(port.play_calls(), play_calls_before);

    // Engine Error pauses cleanly and keeps active source isolated.
    let mut err_snap = port.snapshot();
    err_snap.state = AudioPlaybackState::Error;
    err_snap.device_disconnected = false;
    err_snap.last_error = Some(AppError::audio_decode("Decode error"));
    let err_out = coordinator.handle_runtime_audio_event(&err_snap).unwrap();
    assert_eq!(err_out.action.as_deref(), Some("error_paused"));
    assert_eq!(coordinator.active_source_id(), "local");

    runtime.shutdown();
}

#[test]
fn multi_source_switching_isolates_queue_position_and_volume_with_no_autoplay() {
    let ws = TempWorkspace::new("sources");
    let db_state = ws.open_db();
    let local_t = seed_track(&db_state, "local", "Local Song", "C:\\fake\\local.flac");
    let spot_t = seed_track(&db_state, "spotify", "Spotify Song", "spotify:track:123");

    db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            playback::enqueue_track(conn, "local", &local_t, QueueLane::Regular)?;
            playback::enqueue_track(conn, "spotify", &spot_t, QueueLane::Regular)?;
            Ok(())
        })
        .unwrap();

    let port = MockPort::default();
    let coordinator = PlaybackCoordinator::new(db_state.clone(), Arc::new(port.clone()));

    // Set independent volumes: local=80, spotify=25.
    let (lv, lm) = coordinator
        .set_source_volume("local", 80, Some(false))
        .unwrap();
    assert_eq!((lv, lm), (80, false));
    assert!((port.last_volume().unwrap().0 - 0.80).abs() < 0.01);

    let (sv, sm) = coordinator
        .set_source_volume("spotify", 25, Some(true))
        .unwrap();
    assert_eq!((sv, sm), (25, true));
    // Spotify volume change must NOT alter local native audio volume!
    assert!((port.last_volume().unwrap().0 - 0.80).abs() < 0.01);

    // Start playing local and seek to 15s.
    coordinator
        .select_track_directly("local", &local_t, None, "C:\\fake\\local.flac", true)
        .unwrap();
    coordinator.seek_current("local", 15_000).unwrap();
    assert!(coordinator.is_playing());

    // Switch to Spotify -> pauses local, saves 15s, keeps queues separate, NO autoplay!
    let play_calls_before = port.play_calls();
    let sw = coordinator.switch_source("spotify").unwrap();
    assert_eq!(sw.previous_source_id, "local");
    assert_eq!(sw.active_source_id, "spotify");
    assert!(sw.paused_previous);
    assert_eq!(sw.volume, 25);
    assert!(sw.muted);
    assert!(!coordinator.is_playing());
    assert_eq!(port.play_calls(), play_calls_before);
    assert!(port.pause_calls() >= 1);

    // Local session preserved its exact position & queue.
    let local_q = coordinator.snapshot("local").unwrap().queue;
    assert_eq!(local_q.position_ms, 15_000);
    assert_eq!(local_q.regular_items.len(), 1);
    assert_eq!(
        local_q.regular_items[0].track_id.as_deref(),
        Some(local_t.as_str())
    );

    // Spotify queue remains completely separate.
    assert_eq!(sw.snapshot.queue.regular_items.len(), 1);
    assert_eq!(
        sw.snapshot.queue.regular_items[0].track_id.as_deref(),
        Some(spot_t.as_str())
    );

    // Switch back to local -> restores local volume 80% and stays PAUSED!
    let sw_back = coordinator.switch_source("local").unwrap();
    assert_eq!(sw_back.active_source_id, "local");
    assert_eq!(sw_back.volume, 80);
    assert!(!sw_back.muted);
    assert!(!coordinator.is_playing());
    assert!((port.last_volume().unwrap().0 - 0.80).abs() < 0.01);
}

#[test]
fn real_audio_engine_actor_wires_through_playback_runtime_without_deadlock() {
    let ws = TempWorkspace::new("live_actor");
    let db_state = ws.open_db();
    let flac = fixtures_dir().join("test.flac");
    assert!(flac.exists(), "M.1 FLAC fixture required");
    let flac_str = flac.to_string_lossy().to_string();
    let tid = seed_track(&db_state, "local", "Real FLAC", &flac_str);

    let runtime_slot: Arc<Mutex<Option<PlaybackRuntime>>> = Arc::new(Mutex::new(None));
    let slot_cb = Arc::clone(&runtime_slot);
    let engine = AudioEngine::spawn(
        || MockOutputBackend::new(48_000),
        Some(Arc::new(move |snap| {
            if let Ok(g) = slot_cb.lock() {
                if let Some(rt) = g.as_ref() {
                    rt.on_audio_event(snap);
                }
            }
        })),
    );
    let coordinator = PlaybackCoordinator::new(db_state.clone(), Arc::new(engine.clone()));
    let runtime = PlaybackRuntime::spawn(coordinator.clone(), None);
    *runtime_slot.lock().unwrap() = Some(runtime.clone());

    // Load, play, seek, pause, stop, restore — all without deadlocking the actor!
    coordinator
        .select_track_directly("local", &tid, None, &flac_str, true)
        .unwrap();
    thread::sleep(Duration::from_millis(80));
    let after_seek = coordinator.seek_current("local", 3_000).unwrap();
    assert!(after_seek.queue.position_ms >= 2_500);
    let after_pause = coordinator.pause_current("local").unwrap();
    assert_eq!(after_pause.audio.state, AudioPlaybackState::Paused);
    let after_stop = coordinator.stop_current("local").unwrap();
    assert_eq!(after_stop.audio.state, AudioPlaybackState::Stopped);
    assert_eq!(after_stop.queue.position_ms, 0);

    // Startup restore always restores paused.
    runtime.schedule_startup_restore("local".to_string());
    thread::sleep(Duration::from_millis(120));
    assert!(!coordinator.is_playing());

    // Clean ordered shutdown (no deadlock, no leaked worker threads).
    runtime.shutdown();
    coordinator.shutdown_checkpoint("local");
    engine.shutdown();
}

#[test]
fn select_track_or_resolve_uses_primary_asset_path_when_omitted() {
    let ws = TempWorkspace::new("resolve_path");
    let db_state = ws.open_db();
    let tid = seed_track(&db_state, "local", "Auto Path", "C:\\fake\\auto.flac");

    let port = MockPort::default();
    let coordinator = PlaybackCoordinator::new(db_state.clone(), Arc::new(port));

    // Omitting file_path resolves directly from `music_file_assets` in SQLite.
    let res = coordinator
        .select_track_or_resolve("local", &tid, None, None, false)
        .unwrap();
    assert_eq!(res.action, "direct_select");
    assert_eq!(res.queue.current_track_id.as_deref(), Some(tid.as_str()));
    assert_eq!(
        res.audio.unwrap().track.unwrap().file_path,
        "C:\\fake\\auto.flac"
    );

    // Track without any file asset returns structured FileUnavailable.
    let bare_id = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::create_track(
                conn,
                CreateMusicTrackInput {
                    source_id: Some("local".to_string()),
                    folder_id: None,
                    title: "No Asset".to_string(),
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
                    in_library: Some(true),
                    artwork_cache_key: None,
                    last_error: None,
                    primary_asset: None,
                    metadata_fields: None,
                },
            )
        })
        .unwrap()
        .track
        .id;

    let err = coordinator
        .select_track_or_resolve("local", &bare_id, None, None, false)
        .err()
        .expect("track without asset must fail");
    assert_eq!(err.code, orbit_lib::error::ErrorCode::FileUnavailable);
}
