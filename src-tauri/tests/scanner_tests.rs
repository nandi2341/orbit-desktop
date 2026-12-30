use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use orbit_lib::db::{migrations, music, scanner as scanner_db, AppDatabaseState, Database};
use orbit_lib::error::ErrorCode;
use orbit_lib::music_models::{
    AddMusicPlaylistEntryInput, CreateMusicPlaylistInput, MusicFileStatus, MusicFolderAvailability,
    MusicFormatStatus, MusicPlaylistEntryAvailability, MusicTrackFilter, RegisterMusicFolderInput,
};
use orbit_lib::scanner::{
    compute_file_sha256, is_candidate_audio_file, wait_for_stable_file, DuplicateMatchKind,
    LibraryScannerService, LibraryWatcherService, ScanJobStatus, ScanMode, StabilityConfig,
};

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
            "orbit_m5_{prefix}_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).expect("create temp workspace");
        Self { root: dir }
    }

    fn path(&self) -> &Path {
        &self.root
    }

    fn open_db(&self) -> AppDatabaseState {
        let db_path = self.root.join("orbit_test.db");
        let db = Database::open_at(&db_path).expect("open test db");
        AppDatabaseState::ready(db)
    }

    fn copy_fixture(&self, fixture_name: &str, dest_rel: &str) -> PathBuf {
        let src = fixtures_dir().join(fixture_name);
        let dst = self.root.join(dest_rel);
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent).expect("create parent dir");
        }
        fs::copy(&src, &dst).unwrap_or_else(|e| panic!("copy {fixture_name} -> {dest_rel}: {e}"));
        dst
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn fast_stability() -> StabilityConfig {
    StabilityConfig {
        interval: Duration::from_millis(5),
        max_checks: 2,
    }
}

#[test]
fn migration_v4_and_folder_registration_removal_preserve_files_and_history() {
    let ws = TempWorkspace::new("folder_mgmt");
    let lib_dir = ws.path().join("library");
    fs::create_dir_all(&lib_dir).unwrap();
    let flac = ws.copy_fixture("test.flac", "library/track.flac");
    assert!(flac.exists());

    let db_state = ws.open_db();
    let version = db_state
        .database()
        .unwrap()
        .with_conn(migrations::current_schema_version)
        .unwrap();
    assert_eq!(version, migrations::LATEST_SCHEMA_VERSION);
    assert!(version >= 4);

    // Register folder.
    let folder = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::register_folder(
                conn,
                RegisterMusicFolderInput {
                    path: lib_dir.to_string_lossy().to_string(),
                    label: Some("Test Library".to_string()),
                    enabled: Some(true),
                },
            )
        })
        .unwrap();

    // Duplicate folder registration must fail with CONFLICT.
    let dup_err = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::register_folder(
                conn,
                RegisterMusicFolderInput {
                    path: lib_dir.to_string_lossy().to_string(),
                    label: None,
                    enabled: Some(true),
                },
            )
        })
        .err()
        .expect("duplicate registration must fail");
    assert_eq!(dup_err.code, ErrorCode::Conflict);

    // Scan so there is a real track & playlist reference.
    let scanner = LibraryScannerService::new(db_state.clone(), None, fast_stability());
    let job = scanner.scan_folder(&folder.id, ScanMode::Initial).unwrap();
    assert_eq!(job.status, ScanJobStatus::Completed);
    assert_eq!(job.indexed_count, 1);

    let tracks = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::list_tracks(conn, Some(MusicTrackFilter::default())))
        .unwrap();
    assert_eq!(tracks.items.len(), 1);
    let track_id = tracks.items[0].id.clone();

    let playlist = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::create_playlist(
                conn,
                CreateMusicPlaylistInput {
                    name: "Keep Refs".to_string(),
                    description: None,
                    custom_artwork_cache_key: None,
                },
            )
        })
        .unwrap();
    db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::add_playlist_entry(
                conn,
                AddMusicPlaylistEntryInput {
                    playlist_id: playlist.id.clone(),
                    track_id: track_id.clone(),
                },
            )
        })
        .unwrap();

    // Remove folder -> NEVER deletes physical file; preserves playlist reference as unavailable.
    let summary = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| music::remove_folder(conn, &folder.id))
        .unwrap();
    assert_eq!(summary.affected_track_count, 1);
    assert_eq!(summary.updated_playlist_entry_count, 1);
    assert!(flac.exists(), "physical audio file must never be deleted");

    let pl_detail = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::get_playlist_detail(conn, &playlist.id))
        .unwrap()
        .unwrap();
    assert_eq!(pl_detail.entries.len(), 1);
    assert_eq!(
        pl_detail.entries[0].availability,
        MusicPlaylistEntryAvailability::Unavailable
    );
}

#[test]
fn scanner_handles_all_formats_content_sniffing_corrupt_wma_and_incremental_rescan() {
    let ws = TempWorkspace::new("formats");
    let lib_dir = ws.path().join("music");
    fs::create_dir_all(&lib_dir).unwrap();

    ws.copy_fixture("test.mp3", "music/a.mp3");
    ws.copy_fixture("test.wav", "music/b.wav");
    ws.copy_fixture("test.flac", "music/c.flac");
    ws.copy_fixture("test_aac.m4a", "music/d.m4a");
    ws.copy_fixture("test_alac.m4a", "music/sub/e.m4a");
    ws.copy_fixture("test.ogg", "music/f.ogg");
    ws.copy_fixture("test.opus", "music/g.opus");
    ws.copy_fixture("test.wma", "music/h.wma");
    ws.copy_fixture("corrupt.mp3", "music/i_corrupt.mp3");
    ws.copy_fixture("disguised_flac.mp3", "music/j_disguised.mp3");
    // Ignored temp/system/non-audio files
    ws.copy_fixture("cover.jpg", "music/cover.jpg");
    fs::write(lib_dir.join("downloading.mp3.part"), b"partial").unwrap();
    fs::write(lib_dir.join("Thumbs.db"), b"thumb").unwrap();

    assert!(!is_candidate_audio_file(
        &lib_dir.join("downloading.mp3.part")
    ));
    assert!(!is_candidate_audio_file(&lib_dir.join("Thumbs.db")));
    assert!(!is_candidate_audio_file(&lib_dir.join("cover.jpg")));
    assert!(is_candidate_audio_file(&lib_dir.join("a.mp3")));

    let db_state = ws.open_db();
    let folder = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::register_folder(
                conn,
                RegisterMusicFolderInput {
                    path: lib_dir.to_string_lossy().to_string(),
                    label: Some("All Formats".to_string()),
                    enabled: Some(true),
                },
            )
        })
        .unwrap();

    let events: Arc<Mutex<Vec<ScanJobStatus>>> = Arc::new(Mutex::new(Vec::new()));
    let events_cb = Arc::clone(&events);
    let scanner = LibraryScannerService::new(
        db_state.clone(),
        Some(Arc::new(move |snap| {
            events_cb.lock().unwrap().push(snap.status);
        })),
        fast_stability(),
    );

    let initial = scanner.scan_folder(&folder.id, ScanMode::Initial).unwrap();
    assert_eq!(initial.status, ScanJobStatus::Completed);
    assert_eq!(initial.discovered_count, 10);
    assert_eq!(initial.indexed_count, 10);
    assert_eq!(initial.failed_count, 1); // corrupt.mp3 recorded as structured error
    assert!(initial.errors.iter().any(|e| e.code == "CORRUPTED_FILE"));
    assert!(!events.lock().unwrap().is_empty());

    let tracks = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::list_tracks(conn, Some(MusicTrackFilter::default())))
        .unwrap();
    assert_eq!(tracks.items.len(), 10);

    // Check WMA is Unsupported (metadata/title retained).
    let wma = tracks
        .items
        .iter()
        .find(|t| t.title == "h" || t.codec.as_deref() == Some("wma"))
        .expect("wma track present");
    assert_eq!(wma.format_status, MusicFormatStatus::Unsupported);
    assert_eq!(wma.file_status, MusicFileStatus::Unsupported);

    // Check corrupt MP3 is Corrupted and did not crash scan.
    let corrupt = tracks
        .items
        .iter()
        .find(|t| t.file_status == MusicFileStatus::Corrupted)
        .expect("corrupt track marked corrupted");
    assert_eq!(corrupt.format_status, MusicFormatStatus::Unsupported);

    // Check disguised_flac.mp3 detected as FLAC by content sniffing!
    let disguised = db_state
        .database()
        .unwrap()
        .with_conn(|conn| scanner_db::list_file_availability(conn, Some(&folder.id)))
        .unwrap()
        .into_iter()
        .find(|a| a.file_path.ends_with("j_disguised.mp3"))
        .expect("disguised file indexed");
    let disguised_detail = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::get_track_detail(conn, &disguised.track_id))
        .unwrap()
        .unwrap();
    assert_eq!(disguised_detail.track.codec.as_deref(), Some("flac"));
    assert_eq!(disguised_detail.track.file_status, MusicFileStatus::Ready);

    // Incremental rescan with no changes skips all 8 Ready files (re-probes only unsupported/corrupted).
    let inc = scanner
        .scan_folder(&folder.id, ScanMode::Incremental)
        .unwrap();
    assert_eq!(inc.status, ScanJobStatus::Completed);
    assert_eq!(inc.discovered_count, 10);
    assert_eq!(inc.skipped_count, 8);
    assert_eq!(inc.indexed_count, 2);

    // Repeated scan creates ZERO duplicate track records.
    let after = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::list_tracks(conn, Some(MusicTrackFilter::default())))
        .unwrap();
    assert_eq!(after.items.len(), 10);
}

#[test]
fn availability_distinguishes_missing_vs_unavailable_and_recovers_without_autoplay() {
    let ws = TempWorkspace::new("availability");
    let lib_dir = ws.path().join("avail");
    fs::create_dir_all(&lib_dir).unwrap();
    let track_file = ws.copy_fixture("test.ogg", "avail/song.ogg");

    let db_state = ws.open_db();
    let folder = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::register_folder(
                conn,
                RegisterMusicFolderInput {
                    path: lib_dir.to_string_lossy().to_string(),
                    label: None,
                    enabled: Some(true),
                },
            )
        })
        .unwrap();
    let scanner = LibraryScannerService::new(db_state.clone(), None, fast_stability());
    scanner.scan_folder(&folder.id, ScanMode::Initial).unwrap();

    let tracks = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::list_tracks(conn, Some(MusicTrackFilter::default())))
        .unwrap();
    let tid = tracks.items[0].id.clone();

    let pl = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::create_playlist(
                conn,
                CreateMusicPlaylistInput {
                    name: "Avail PL".to_string(),
                    description: None,
                    custom_artwork_cache_key: None,
                },
            )
        })
        .unwrap();
    db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::add_playlist_entry(
                conn,
                AddMusicPlaylistEntryInput {
                    playlist_id: pl.id.clone(),
                    track_id: tid.clone(),
                },
            )
        })
        .unwrap();

    // 1. Delete single file inside accessible folder -> Missing (NOT deleted from DB).
    fs::remove_file(&track_file).unwrap();
    scanner
        .scan_folder(&folder.id, ScanMode::Incremental)
        .unwrap();
    let t_missing = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::get_track_detail(conn, &tid))
        .unwrap()
        .unwrap();
    assert_eq!(t_missing.track.file_status, MusicFileStatus::Missing);

    // 2. Restore file -> refresh recovers to Ready (playlist entry restored too).
    ws.copy_fixture("test.ogg", "avail/song.ogg");
    let refresh = scanner.refresh_availability().unwrap();
    assert_eq!(refresh.recovered_count, 1);
    let t_ready = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::get_track_detail(conn, &tid))
        .unwrap()
        .unwrap();
    assert_eq!(t_ready.track.file_status, MusicFileStatus::Ready);

    // 3. Move entire folder away -> temporarily Unavailable (NOT Missing).
    let moved_dir = ws.path().join("avail_unplugged");
    fs::rename(&lib_dir, &moved_dir).unwrap();
    let scan_unavail = scanner
        .scan_folder(&folder.id, ScanMode::Incremental)
        .unwrap();
    assert_eq!(scan_unavail.status, ScanJobStatus::Failed);
    assert_eq!(scan_unavail.errors[0].code, "FOLDER_UNAVAILABLE");

    let f_state = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::get_folder(conn, &folder.id))
        .unwrap()
        .unwrap();
    assert_eq!(f_state.availability, MusicFolderAvailability::Unavailable);
    let t_unavail = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::get_track_detail(conn, &tid))
        .unwrap()
        .unwrap();
    assert_eq!(t_unavail.track.file_status, MusicFileStatus::Unavailable);

    // 4. Reconnect folder -> refresh recovers back to Ready.
    fs::rename(&moved_dir, &lib_dir).unwrap();
    let refresh2 = scanner.refresh_availability().unwrap();
    assert_eq!(refresh2.recovered_count, 1);
    let pl_detail = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::get_playlist_detail(conn, &pl.id))
        .unwrap()
        .unwrap();
    assert_eq!(
        pl_detail.entries[0].availability,
        MusicPlaylistEntryAvailability::Ready
    );
}

#[test]
fn duplicate_detection_groups_exact_bytes_and_metadata_candidates_and_relinks_moves() {
    let ws = TempWorkspace::new("dups");
    let lib_dir = ws.path().join("dups");
    fs::create_dir_all(&lib_dir).unwrap();

    // Byte-identical pair (different filenames/extensions!)
    let p1 = ws.copy_fixture("test.flac", "dups/orig.flac");
    let _p2 = ws.copy_fixture("disguised_flac.mp3", "dups/copy.mp3");
    // Distinct file for baseline
    ws.copy_fixture("test.opus", "dups/other.opus");

    let expected_hash = compute_file_sha256(&p1).unwrap();
    assert_eq!(expected_hash.len(), 64);

    let db_state = ws.open_db();
    let folder = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::register_folder(
                conn,
                RegisterMusicFolderInput {
                    path: lib_dir.to_string_lossy().to_string(),
                    label: None,
                    enabled: Some(true),
                },
            )
        })
        .unwrap();
    let scanner = LibraryScannerService::new(db_state.clone(), None, fast_stability());
    scanner.scan_folder(&folder.id, ScanMode::Initial).unwrap();

    let groups = scanner.detect_duplicates().unwrap();
    let exact = groups
        .iter()
        .filter(|g| g.match_kind == DuplicateMatchKind::ExactBytes)
        .collect::<Vec<_>>();
    assert_eq!(exact.len(), 1);
    assert_eq!(exact[0].assets.len(), 2);

    // Zero auto-deletion & zero auto-merging: all 3 tracks and files remain intact!
    let tracks = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::list_tracks(conn, Some(MusicTrackFilter::default())))
        .unwrap();
    assert_eq!(tracks.items.len(), 3);
    assert!(p1.exists());

    // Hash-verified rename/move preserves Track ID!
    let orig_asset = exact[0]
        .assets
        .iter()
        .find(|a| a.file_path.ends_with("orig.flac"))
        .unwrap();
    let orig_track_id = orig_asset.track_id.clone();
    let moved_path = lib_dir.join("renamed_orig.flac");
    fs::rename(&p1, &moved_path).unwrap();

    scanner
        .scan_folder(&folder.id, ScanMode::Incremental)
        .unwrap();
    let still_there = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::get_track_detail(conn, &orig_track_id))
        .unwrap()
        .unwrap();
    assert_eq!(still_there.track.file_status, MusicFileStatus::Ready);
    assert!(still_there.assets[0]
        .file_path
        .ends_with("renamed_orig.flac"));

    // Metadata candidate grouping (two distinct tracks with same title/artist/duration)
    db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::create_track(
                conn,
                orbit_lib::music_models::CreateMusicTrackInput {
                    source_id: Some("local".to_string()),
                    folder_id: Some(folder.id.clone()),
                    title: "Shared Song".to_string(),
                    artist_name: Some("Same Artist".to_string()),
                    album_title: Some("Album A".to_string()),
                    album_artist: None,
                    album_grouping_source: None,
                    album_folder_key: None,
                    genre: None,
                    track_number: None,
                    disc_number: None,
                    year: None,
                    duration_ms: Some(120_000),
                    format_container: Some("mp3".to_string()),
                    codec: Some("mp3".to_string()),
                    format_status: Some(MusicFormatStatus::Supported),
                    file_status: Some(MusicFileStatus::Ready),
                    in_library: Some(true),
                    artwork_cache_key: None,
                    last_error: None,
                    primary_asset: Some(orbit_lib::music_models::CreateMusicFileAssetInput {
                        folder_id: Some(folder.id.clone()),
                        file_path: lib_dir.join("meta_a.mp3").to_string_lossy().to_string(),
                        file_size_bytes: Some(1000),
                        modified_at_ms: Some(1),
                        content_hash_sha256: None,
                        format_container: Some("mp3".to_string()),
                        codec: Some("mp3".to_string()),
                        bitrate_kbps: None,
                        sample_rate_hz: None,
                        channels: None,
                        is_primary: Some(true),
                        status: Some(MusicFileStatus::Ready),
                    }),
                    metadata_fields: None,
                },
            )?;
            music::create_track(
                conn,
                orbit_lib::music_models::CreateMusicTrackInput {
                    source_id: Some("local".to_string()),
                    folder_id: Some(folder.id.clone()),
                    title: "Shared Song".to_string(),
                    artist_name: Some("Same Artist".to_string()),
                    album_title: Some("Album B".to_string()),
                    album_artist: None,
                    album_grouping_source: None,
                    album_folder_key: None,
                    genre: None,
                    track_number: None,
                    disc_number: None,
                    year: None,
                    duration_ms: Some(120_500),
                    format_container: Some("flac".to_string()),
                    codec: Some("flac".to_string()),
                    format_status: Some(MusicFormatStatus::Supported),
                    file_status: Some(MusicFileStatus::Ready),
                    in_library: Some(true),
                    artwork_cache_key: None,
                    last_error: None,
                    primary_asset: Some(orbit_lib::music_models::CreateMusicFileAssetInput {
                        folder_id: Some(folder.id.clone()),
                        file_path: lib_dir.join("meta_b.flac").to_string_lossy().to_string(),
                        file_size_bytes: Some(5000),
                        modified_at_ms: Some(2),
                        content_hash_sha256: None,
                        format_container: Some("flac".to_string()),
                        codec: Some("flac".to_string()),
                        bitrate_kbps: None,
                        sample_rate_hz: None,
                        channels: None,
                        is_primary: Some(true),
                        status: Some(MusicFileStatus::Ready),
                    }),
                    metadata_fields: None,
                },
            )
        })
        .unwrap();

    let groups2 = scanner.detect_duplicates().unwrap();
    let meta = groups2
        .iter()
        .filter(|g| g.match_kind == DuplicateMatchKind::MetadataCandidate)
        .collect::<Vec<_>>();
    assert!(
        meta.iter().any(|g| {
            g.assets.len() == 2
                && g.assets.iter().any(|a| a.file_path.ends_with("meta_a.mp3"))
                && g.assets
                    .iter()
                    .any(|a| a.file_path.ends_with("meta_b.flac"))
        }),
        "expected metadata_candidate group pairing meta_a.mp3 and meta_b.flac"
    );
}

#[test]
fn stability_wait_rejects_actively_changing_file_and_recovers_interrupted_jobs() {
    let ws = TempWorkspace::new("stability_recovery");
    let growing = ws.path().join("copying.flac");
    fs::write(&growing, vec![0u8; 64]).unwrap();

    let started = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let started_writer = Arc::clone(&started);
    let stop_writer = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop_writer);
    let target = growing.clone();
    let writer = thread::spawn(move || {
        let mut size = 64usize;
        while !stop_flag.load(std::sync::atomic::Ordering::SeqCst) {
            size += 32;
            let _ = fs::write(&target, vec![1u8; size]);
            started_writer.store(true, std::sync::atomic::Ordering::SeqCst);
            thread::sleep(Duration::from_millis(5));
        }
    });
    while !started.load(std::sync::atomic::Ordering::SeqCst) {
        thread::sleep(Duration::from_millis(1));
    }
    let res = wait_for_stable_file(&growing, Duration::from_millis(40), 3);
    stop_writer.store(true, std::sync::atomic::Ordering::SeqCst);
    let _ = writer.join();
    assert!(res.is_err(), "changing file must be deferred");

    // Once stopped changing, stability succeeds.
    assert!(wait_for_stable_file(&growing, Duration::from_millis(5), 2).is_ok());

    // Interrupted job recovery on startup.
    let db_state = ws.open_db();
    let stuck = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| scanner_db::create_scan_job(conn, None, ScanMode::Full))
        .unwrap();
    assert_eq!(stuck.status, ScanJobStatus::Running);

    let recovered = db_state
        .database()
        .unwrap()
        .with_conn_mut(scanner_db::recover_interrupted_scan_jobs)
        .unwrap();
    assert_eq!(recovered, 1);

    let after = db_state
        .database()
        .unwrap()
        .with_conn(|conn| scanner_db::get_scan_job(conn, &stuck.id))
        .unwrap()
        .unwrap();
    assert_eq!(after.status, ScanJobStatus::Interrupted);
    assert!(after.finished_at.is_some());
}

#[test]
fn watcher_debounces_creates_and_shuts_down_cleanly() {
    let ws = TempWorkspace::new("watcher");
    let lib_dir = ws.path().join("watched");
    fs::create_dir_all(&lib_dir).unwrap();

    let db_state = ws.open_db();
    let folder = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::register_folder(
                conn,
                RegisterMusicFolderInput {
                    path: lib_dir.to_string_lossy().to_string(),
                    label: Some("Watched".to_string()),
                    enabled: Some(true),
                },
            )
        })
        .unwrap();

    let scanner = LibraryScannerService::new(db_state.clone(), None, fast_stability());
    let watcher = LibraryWatcherService::new(
        db_state.clone(),
        scanner.clone(),
        Duration::from_millis(120),
    );

    let status_on = watcher.set_enabled(true).unwrap();
    assert!(status_on.enabled);
    assert!(status_on.running);
    assert_eq!(status_on.watched_folders, 1);

    // Drop two new audio files + one temp file (should be ignored).
    ws.copy_fixture("test.mp3", "watched/w1.mp3");
    ws.copy_fixture("test.ogg", "watched/w2.ogg");
    fs::write(lib_dir.join("ignore.tmp"), b"noise").unwrap();

    // Poll until debounced incremental scan finishes (bounded timeout).
    let deadline = Instant::now() + Duration::from_secs(6);
    let mut found = 0usize;
    while Instant::now() < deadline {
        found = db_state
            .database()
            .unwrap()
            .with_conn(|conn| music::list_tracks(conn, Some(MusicTrackFilter::default())))
            .unwrap()
            .items
            .len();
        if found == 2 {
            break;
        }
        thread::sleep(Duration::from_millis(100));
    }
    assert_eq!(found, 2, "watcher must index the 2 audio files");

    // Clean shutdown + manual scan fallback still works.
    watcher.shutdown();
    let status_off = watcher.status();
    assert!(!status_off.running);
    assert_eq!(status_off.watched_folders, 0);

    ws.copy_fixture("test.opus", "watched/w3.opus");
    let manual = scanner
        .scan_folder(&folder.id, ScanMode::Incremental)
        .unwrap();
    assert_eq!(manual.status, ScanJobStatus::Completed);
    let final_count = db_state
        .database()
        .unwrap()
        .with_conn(|conn| music::list_tracks(conn, Some(MusicTrackFilter::default())))
        .unwrap()
        .items
        .len();
    assert_eq!(final_count, 3);
}

#[test]
fn cancellation_and_concurrent_duplicate_folder_protection_leave_db_consistent() {
    let ws = TempWorkspace::new("cancel_concurrency");
    let lib_dir = ws.path().join("slow");
    fs::create_dir_all(&lib_dir).unwrap();
    for i in 0..4 {
        ws.copy_fixture("test.mp3", &format!("slow/t{i}.mp3"));
    }

    let db_state = ws.open_db();
    let folder = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::register_folder(
                conn,
                RegisterMusicFolderInput {
                    path: lib_dir.to_string_lossy().to_string(),
                    label: Some("Slow".to_string()),
                    enabled: Some(true),
                },
            )
        })
        .unwrap();

    // Slow stability window gives deterministic window to trigger duplicate-scan conflict & cancel.
    let slow_scanner = LibraryScannerService::new(
        db_state.clone(),
        None,
        StabilityConfig {
            interval: Duration::from_millis(80),
            max_checks: 3,
        },
    );

    let s1 = slow_scanner.clone();
    let fid1 = folder.id.clone();
    let handle = thread::spawn(move || s1.scan_folder(&fid1, ScanMode::Initial));

    // Wait until the active job appears.
    let deadline = Instant::now() + Duration::from_secs(3);
    let mut active_job_id: Option<String> = None;
    while Instant::now() < deadline {
        if slow_scanner.is_folder_scanning(&folder.id) {
            if let Some(j) = slow_scanner.list_jobs(Some(1)).unwrap().into_iter().next() {
                active_job_id = Some(j.id);
                break;
            }
        }
        thread::sleep(Duration::from_millis(10));
    }
    let jid = active_job_id.expect("scan job should become active");

    // Second concurrent scan for the same folder must be rejected with CONFLICT.
    let dup = slow_scanner
        .scan_folder(&folder.id, ScanMode::Incremental)
        .err()
        .expect("duplicate concurrent folder scan must fail");
    assert_eq!(dup.code, ErrorCode::Conflict);

    // Cancel the running job cleanly.
    assert!(slow_scanner.cancel_job(&jid));
    let job_result = handle.join().unwrap().unwrap();
    assert_eq!(job_result.status, ScanJobStatus::Cancelled);
    assert!(job_result.finished_at.is_some());
    assert_eq!(slow_scanner.active_job_count(), 0);

    // Cancelling an already finished job returns false.
    assert!(!slow_scanner.cancel_job(&jid));
}
