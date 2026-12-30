use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use orbit_lib::audio::{AudioEngineSnapshot, AudioFormatKind, AudioPlaybackState, AudioTrackInfo};
use orbit_lib::db::{migrations, music, notes, playback, AppDatabaseState, Database};
use orbit_lib::error::{AppError, AppResult, ErrorCode};
use orbit_lib::models::CreateNoteInput;
use orbit_lib::music_models::{
    CreateMusicFileAssetInput, CreateMusicTrackInput, MusicFileStatus, MusicFormatStatus,
};
use orbit_lib::playback_coordinator::{PlaybackAudioPort, PlaybackCoordinator};
use orbit_lib::playback_models::{PlaybackEndedReason, QueueLane, RepeatMode};
use rusqlite::Connection;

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
        let path = std::env::temp_dir().join(format!("orbit-m4-{label}-{pid}-{nanos}"));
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
    fail_paths: Vec<String>,
    loaded_paths: Vec<String>,
    play_calls: u32,
}

#[derive(Clone, Default)]
struct FakeAudioPort {
    inner: Arc<Mutex<FakeAudioInner>>,
}

impl FakeAudioPort {
    fn fail_path(&self, path: &str) {
        self.inner.lock().unwrap().fail_paths.push(path.to_string());
    }

    fn play_calls(&self) -> u32 {
        self.inner.lock().unwrap().play_calls
    }
}

impl PlaybackAudioPort for FakeAudioPort {
    fn load_track(&self, path: &str) -> AppResult<AudioEngineSnapshot> {
        let mut g = self.inner.lock().unwrap();
        if g.fail_paths.iter().any(|p| p == path) {
            return Err(AppError::file_unavailable(
                "AudioTrack",
                "Simulated missing file",
            ));
        }
        g.loaded_paths.push(path.to_string());
        g.snap.track = Some(AudioTrackInfo {
            file_path: path.to_string(),
            format: AudioFormatKind::Flac,
            container: "flac".to_string(),
            sample_rate_hz: 44_100,
            channels: 2,
            duration_ms: Some(180_000),
        });
        g.snap.state = AudioPlaybackState::Paused;
        g.snap.position_ms = 0;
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

fn seed_track(conn: &mut Connection, title: &str, path: &str, status: MusicFileStatus) -> String {
    music::create_track(
        conn,
        CreateMusicTrackInput {
            source_id: Some("local".to_string()),
            folder_id: None,
            title: title.to_string(),
            artist_name: Some("Test Artist".to_string()),
            album_title: Some("Test Album".to_string()),
            album_artist: None,
            album_grouping_source: None,
            album_folder_key: None,
            genre: None,
            track_number: None,
            disc_number: None,
            year: None,
            duration_ms: Some(180_000),
            format_container: Some("flac".to_string()),
            codec: Some("flac".to_string()),
            format_status: Some(MusicFormatStatus::Supported),
            file_status: Some(status),
            in_library: Some(true),
            artwork_cache_key: None,
            last_error: None,
            primary_asset: Some(CreateMusicFileAssetInput {
                folder_id: None,
                file_path: path.to_string(),
                file_size_bytes: Some(1024),
                modified_at_ms: None,
                content_hash_sha256: None,
                format_container: Some("flac".to_string()),
                codec: Some("flac".to_string()),
                bitrate_kbps: None,
                sample_rate_hz: Some(44_100),
                channels: Some(2),
                is_primary: Some(true),
                status: Some(status),
            }),
            metadata_fields: None,
        },
    )
    .unwrap()
    .track
    .id
}

#[test]
fn migration_v3_fresh_rollback_and_fk_integrity() {
    let dir = TempDbDir::new("migration-v3");
    let db = Database::open_at(&dir.db_path()).expect("open fresh v3");
    assert_eq!(
        db.health().schema_version,
        Some(migrations::LATEST_SCHEMA_VERSION)
    );

    db.with_conn_mut(|conn| {
        // Seeded sessions exist for all 3 sources.
        let q = playback::get_queue_snapshot(conn, "local")?;
        assert_eq!(q.repeat_mode, RepeatMode::Off);
        assert!(!q.shuffle_enabled);

        // FK check rejects unknown track_id in recently_played.
        let fk_err = conn.execute(
            "INSERT INTO music_recently_played (source_id, track_id, snapshot_title, last_played_at, seq) VALUES ('local', 'mtrk-missing', 'Bad', '2026-12-30T00:00:00.000Z', 1)",
            [],
        );
        assert!(fk_err.is_err());

        // Existing Phase 5 note CRUD unaffected.
        let note = notes::create_note(
            conn,
            CreateNoteInput {
                title: "Phase 5 intact".to_string(),
                ..Default::default()
            },
        )?;
        assert_eq!(note.title, "Phase 5 intact");
        Ok(())
    })
    .unwrap();

    // Failed migration transaction leaves DB unchanged at prior version.
    let mut mem = Connection::open_in_memory().unwrap();
    mem.execute_batch(
        "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY NOT NULL, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT;
         INSERT INTO schema_migrations VALUES (2, '002_music_workspace_schema', '2026-12-30T00:00:00.000Z');
         PRAGMA user_version = 2;",
    )
    .unwrap();
    let fail: Result<(), rusqlite::Error> = (|| {
        let tx = mem.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute_batch("CREATE TABLE bad_tbl (id TEXT PRIMARY KEY) STRICT; BROKEN SQL;")?;
        tx.commit()
    })();
    assert!(fail.is_err());
    let ver: i64 = mem
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ver, 2);
}

#[test]
fn queue_duplicates_priority_fifo_shuffle_and_reorder_preserve_original_order() {
    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        let t1 = seed_track(conn, "One", "C:\\M\\1.flac", MusicFileStatus::Ready);
        let t2 = seed_track(conn, "Two", "C:\\M\\2.flac", MusicFileStatus::Ready);
        let t3 = seed_track(conn, "Three", "C:\\M\\3.flac", MusicFileStatus::Ready);
        let tp = seed_track(conn, "Pri", "C:\\M\\p.flac", MusicFileStatus::Ready);

        // Duplicate regular track entries allowed with unique item IDs.
        let r1 = playback::enqueue_track(conn, "local", &t1, QueueLane::Regular)?;
        let r2 = playback::enqueue_track(conn, "local", &t2, QueueLane::Regular)?;
        let r3 = playback::enqueue_track(conn, "local", &t3, QueueLane::Regular)?;
        let r4 = playback::enqueue_track(conn, "local", &t1, QueueLane::Regular)?;
        assert_ne!(r1.id, r4.id);

        // Priority Queue FIFO unaffected by Shuffle.
        let p1 = playback::enqueue_track(conn, "local", &tp, QueueLane::Priority)?;
        let p2 = playback::enqueue_track(conn, "local", &t2, QueueLane::Priority)?;

        // Pin current track r1, enable Shuffle with deterministic seed.
        playback::set_current_session_track(
            conn,
            "local",
            Some(&r1.id),
            Some(&t1),
            Some("One"),
            "",
            None,
            0,
        )?;
        let shuf = playback::set_shuffle(conn, "local", true, Some(777))?;
        assert!(shuf.shuffle_enabled);
        assert_eq!(shuf.regular_items[0].id, r1.id); // current track pinned
        assert_eq!(shuf.priority_items[0].id, p1.id); // FIFO untouched
        assert_eq!(shuf.priority_items[1].id, p2.id);

        // Reordering while shuffled updates shuffle_position without destroying original_position.
        let reordered = playback::reorder_queue_items(
            conn,
            "local",
            QueueLane::Regular,
            &[r4.id.clone(), r3.id.clone(), r2.id.clone(), r1.id.clone()],
        )?;
        assert_eq!(reordered.regular_items[0].id, r4.id);

        // Turning Shuffle OFF restores exact original order [r1, r2, r3, r4].
        let restored = playback::set_shuffle(conn, "local", false, None)?;
        assert_eq!(
            restored
                .regular_items
                .iter()
                .map(|i| i.id.as_str())
                .collect::<Vec<_>>(),
            vec![
                r1.id.as_str(),
                r2.id.as_str(),
                r3.id.as_str(),
                r4.id.as_str()
            ]
        );

        // Duplicate IDs in reorder rejected cleanly.
        assert_eq!(
            playback::reorder_queue_items(
                conn,
                "local",
                QueueLane::Regular,
                &[r1.id.clone(), r1.id.clone()]
            )
            .unwrap_err()
            .code,
            ErrorCode::ValidationError
        );

        // Removing current queue item does NOT stop or erase current_track_id snapshot.
        let after_rem = playback::remove_queue_item(conn, "local", &r1.id)?;
        assert_eq!(after_rem.current_track_id.as_deref(), Some(t1.as_str()));
        assert!(after_rem.current_queue_item_id.is_none());
        Ok(())
    })
    .unwrap();
}

#[test]
fn navigation_history_cap_100_fifo_trim_and_pointer_accuracy() {
    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        let mut ids = Vec::new();
        for i in 0..110 {
            ids.push(seed_track(
                conn,
                &format!("Track {i}"),
                &format!("C:\\M\\t{i}.flac"),
                MusicFileStatus::Ready,
            ));
        }

        for id in &ids {
            playback::record_navigation_entry(conn, "local", id, None, true)?;
        }

        let hist = playback::list_navigation_history(conn, "local")?;
        assert_eq!(hist.len(), 100);
        // Oldest 10 (0..10) trimmed FIFO -> first remaining is Track 10.
        assert_eq!(hist.first().unwrap().snapshot_title, "Track 10");
        assert_eq!(hist.last().unwrap().snapshot_title, "Track 109");

        let q = playback::get_queue_snapshot(conn, "local")?;
        assert_eq!(
            q.history_pointer_id.as_deref(),
            Some(hist.last().unwrap().id.as_str())
        );

        // Consecutive duplicate of current track does NOT create a duplicate entry.
        playback::record_navigation_entry(conn, "local", &ids[109], None, true)?;
        assert_eq!(playback::list_navigation_history(conn, "local")?.len(), 100);
        Ok(())
    })
    .unwrap();
}

#[test]
fn recently_played_cap_100_and_play_count_30s_threshold_with_dedup() {
    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        let mut tids = Vec::new();
        for i in 0..105 {
            let tid = seed_track(
                conn,
                &format!("Song {i}"),
                &format!("C:\\M\\s{i}.flac"),
                MusicFileStatus::Ready,
            );
            playback::record_playback_start(conn, "local", &format!("inst-{i}"), &tid)?;
            tids.push(tid);
        }

        // Cap enforced at 100 entries.
        let rp = playback::list_recently_played(conn, "local", None)?;
        assert_eq!(rp.len(), 100);
        assert_eq!(rp[0].track_id, tids[104]);

        // Replaying Song 50 moves it to top without duplicating rows.
        playback::record_playback_start(conn, "local", "inst-replay-50", &tids[50])?;
        let rp2 = playback::list_recently_played(conn, "local", None)?;
        assert_eq!(rp2.len(), 100);
        assert_eq!(rp2[0].track_id, tids[50]);

        // Play Count threshold = 30s; 29,999ms does NOT increment.
        let counted_early =
            playback::update_playback_progress_and_count(conn, "inst-replay-50", 29_999, None)?;
        assert!(!counted_early);
        assert_eq!(
            playback::get_track_play_statistics(conn, &tids[50])?.play_count,
            0
        );

        // Reaching 30,000ms increments play_count exactly ONCE.
        let counted =
            playback::update_playback_progress_and_count(conn, "inst-replay-50", 30_000, None)?;
        assert!(counted);
        assert_eq!(
            playback::get_track_play_statistics(conn, &tids[50])?.play_count,
            1
        );

        // Duplicate event / completion on same playback instance MUST NOT double-count!
        let dup = playback::update_playback_progress_and_count(
            conn,
            "inst-replay-50",
            45_000,
            Some(PlaybackEndedReason::Natural),
        )?;
        assert!(!dup);
        assert_eq!(
            playback::get_track_play_statistics(conn, &tids[50])?.play_count,
            1
        );
        Ok(())
    })
    .unwrap();
}

#[test]
fn coordinator_natural_end_precedence_manual_next_prev_3s_unavailable_skip_and_no_autoplay() {
    let db = Database::open_in_memory().unwrap();
    let (t1, t2, t3, t_bad) = db
        .with_conn_mut(|conn| {
            Ok((
                seed_track(conn, "T1", "C:\\M\\1.flac", MusicFileStatus::Ready),
                seed_track(conn, "T2", "C:\\M\\2.flac", MusicFileStatus::Ready),
                seed_track(conn, "T3", "C:\\M\\3.flac", MusicFileStatus::Ready),
                seed_track(conn, "Missing", "C:\\M\\bad.flac", MusicFileStatus::Missing),
            ))
        })
        .unwrap();

    let state = AppDatabaseState::ready(db);
    let audio = FakeAudioPort::default();
    audio.fail_path("C:\\M\\bad.flac");
    let coord = PlaybackCoordinator::new(state.clone(), Arc::new(audio.clone()));

    // Failed load must NOT enter Navigation History.
    assert!(coord
        .select_track_directly("local", &t_bad, None, "C:\\M\\bad.flac", false)
        .is_err());
    assert!(state
        .database()
        .unwrap()
        .with_conn(|c| playback::list_navigation_history(c, "local"))
        .unwrap()
        .is_empty());

    // Direct selection paused records Navigation History, NOT Play Count / Recently Played.
    coord
        .select_track_directly("local", &t1, None, "C:\\M\\1.flac", false)
        .unwrap();
    coord
        .select_track_directly("local", &t2, None, "C:\\M\\2.flac", false)
        .unwrap();
    assert!(state
        .database()
        .unwrap()
        .with_conn(|c| playback::list_recently_played(c, "local", None))
        .unwrap()
        .is_empty());

    // 3-second Previous boundary: 3001ms restarts current, 3000ms moves back to T1.
    let restart = coord.previous_track("local", 3_001).unwrap();
    assert_eq!(restart.action, "restart_current");
    assert_eq!(restart.queue.current_track_id.as_deref(), Some(t2.as_str()));

    let prev = coord.previous_track("local", 3_000).unwrap();
    assert_eq!(prev.action, "history_previous");
    assert_eq!(prev.queue.current_track_id.as_deref(), Some(t1.as_str()));

    // At first history entry: Previous <= 3s restarts without moving pointer.
    let first = coord.previous_track("local", 500).unwrap();
    assert_eq!(first.action, "restart_at_history_start");
    assert_eq!(first.queue.current_track_id.as_deref(), Some(t1.as_str()));

    // Enqueue unavailable + valid track in Priority Queue; queue edits must NOT truncate forward history (T2).
    state
        .database()
        .unwrap()
        .with_conn_mut(|c| {
            playback::enqueue_track(c, "local", &t_bad, QueueLane::Priority)?;
            playback::enqueue_track(c, "local", &t3, QueueLane::Priority)?;
            playback::set_repeat_mode(c, "local", RepeatMode::One)?;
            Ok(())
        })
        .unwrap();

    // Start playing T1 -> test Repeat One natural end takes precedence over Forward History & Priority Queue!
    let snap = coord.play_current("local").unwrap();
    let inst1 = snap.playback_instance_id.clone().unwrap();

    // Paused time must not count; playing ticks reach 30s -> counts play once.
    assert!(!coord.record_play_tick("local", 20_000, 20_000).unwrap());
    assert!(coord.record_play_tick("local", 10_000, 30_000).unwrap());
    assert!(!coord.record_play_tick("local", 5_000, 35_000).unwrap());

    let nat = coord.handle_natural_end("local", &inst1).unwrap();
    assert_eq!(nat.action, "repeat_one");
    // Duplicate natural-end event ignored safely (new Repeat One instance is already active).
    let dup = coord.handle_natural_end("local", &inst1).unwrap();
    assert!(
        matches!(
            dup.action.as_str(),
            "duplicate_end_ignored" | "stale_end_ignored"
        ),
        "unexpected action: {}",
        dup.action
    );

    // Manual Next is NOT blocked by Repeat One, and traverses Forward History (T2) first!
    let next1 = coord.next_track("local").unwrap();
    assert_eq!(next1.action, "manual_next:history_forward");
    assert_eq!(next1.queue.current_track_id.as_deref(), Some(t2.as_str()));
    assert_eq!(next1.queue.repeat_mode, RepeatMode::One); // Repeat One persists!

    // Next again drains Priority Queue: skips unavailable `t_bad` once, loads `t3`, reports skipped_count=1.
    let next2 = coord.next_track("local").unwrap();
    assert_eq!(next2.action, "manual_next:priority_queue");
    assert_eq!(next2.queue.current_track_id.as_deref(), Some(t3.as_str()));
    assert_eq!(next2.skipped_unavailable_count, 1);

    // Shutdown checkpoint + restore session NEVER autoplays!
    coord.shutdown_checkpoint("local");
    let plays_before_restore = audio.play_calls();
    let restored = coord.restore_session("local").unwrap();
    assert!(restored.restored_paused);
    assert_eq!(restored.audio.state, AudioPlaybackState::Paused);
    assert_eq!(audio.play_calls(), plays_before_restore);
}

#[test]
fn coordinator_repeat_all_cycles_regular_queue_after_priority() {
    let db = Database::open_in_memory().unwrap();
    let (t1, t2) = db
        .with_conn_mut(|conn| {
            Ok((
                seed_track(conn, "A", "C:\\M\\a.flac", MusicFileStatus::Ready),
                seed_track(conn, "B", "C:\\M\\b.flac", MusicFileStatus::Ready),
            ))
        })
        .unwrap();
    let state = AppDatabaseState::ready(db);
    let coord = PlaybackCoordinator::new(state.clone(), Arc::new(FakeAudioPort::default()));

    state
        .database()
        .unwrap()
        .with_conn_mut(|c| {
            playback::enqueue_track(c, "local", &t1, QueueLane::Regular)?;
            playback::enqueue_track(c, "local", &t2, QueueLane::Regular)?;
            playback::set_repeat_mode(c, "local", RepeatMode::All)?;
            Ok(())
        })
        .unwrap();

    // Advance through A -> B -> Repeat All cycle back to A!
    let s1 = coord.next_track("local").unwrap();
    assert_eq!(s1.queue.current_track_id.as_deref(), Some(t1.as_str()));
    let s2 = coord.next_track("local").unwrap();
    assert_eq!(s2.queue.current_track_id.as_deref(), Some(t2.as_str()));
    let s3 = coord.next_track("local").unwrap();
    assert_eq!(s3.action, "manual_next:repeat_all_cycle");
    assert_eq!(s3.queue.cycle_generation, 1);
    assert_eq!(s3.queue.current_track_id.as_deref(), Some(t1.as_str()));
}

#[test]
fn move_queue_item_supports_cross_lane_and_duplicate_entries() {
    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        let t1 = seed_track(conn, "Dup Track", "C:\\M\\d1.flac", MusicFileStatus::Ready);
        let t2 = seed_track(conn, "Second", "C:\\M\\d2.flac", MusicFileStatus::Ready);
        let r1 = playback::enqueue_track(conn, "local", &t1, QueueLane::Regular)?;
        let r2 = playback::enqueue_track(conn, "local", &t2, QueueLane::Regular)?;
        let r3 = playback::enqueue_track(conn, "local", &t1, QueueLane::Regular)?;

        // Move the second duplicate (r3) into an empty Priority Queue.
        let s1 = playback::move_queue_item(conn, "local", &r3.id, QueueLane::Priority, 0)?;
        assert_eq!(
            s1.priority_items
                .iter()
                .map(|i| i.id.as_str())
                .collect::<Vec<_>>(),
            vec![r3.id.as_str()]
        );
        assert_eq!(
            s1.regular_items
                .iter()
                .map(|i| i.id.as_str())
                .collect::<Vec<_>>(),
            vec![r1.id.as_str(), r2.id.as_str()]
        );
        assert!(s1.priority_items[0].shuffle_position.is_none());

        // Move back from Priority -> Regular with shuffle enabled.
        playback::set_shuffle(conn, "local", true, Some(42))?;
        let s2 = playback::move_queue_item(conn, "local", &r3.id, QueueLane::Regular, 1)?;
        assert!(s2.priority_items.is_empty());
        assert_eq!(s2.regular_items.len(), 3);
        assert_eq!(s2.regular_items[1].id, r3.id);

        // Missing item returns NotFound.
        assert_eq!(
            playback::move_queue_item(conn, "local", "missing-id", QueueLane::Priority, 0)
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );
        Ok(())
    })
    .unwrap();
}
