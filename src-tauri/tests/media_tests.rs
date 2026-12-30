use std::fs;
use std::path::{Path, PathBuf};

use lofty::config::WriteOptions;
use lofty::file::TaggedFileExt;
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe as LoftyProbe;
use lofty::tag::{Accessor, ItemKey, Tag, TagExt};

use orbit_lib::db::{media as media_db, migrations, music, playback, AppDatabaseState, Database};
use orbit_lib::error::ErrorCode;
use orbit_lib::media::{
    extract_metadata_from_path, validate_artwork_bytes, validate_artwork_cache_key, ArtworkCache,
    ArtworkOrigin, MediaMetadataService, MetadataEditMode, TrackMetadataPatch,
    UpdateTrackMetadataInput, ARTWORK_CACHE_MAX_BYTES, MAX_ARTWORK_BYTES,
    MAX_CONCURRENT_MEDIA_JOBS,
};
use orbit_lib::music_models::{
    CreateMusicFileAssetInput, CreateMusicTrackInput, MusicArtworkMimeType, MusicArtworkSourceKind,
    MusicFileStatus, MusicFormatStatus,
};
use orbit_lib::playback_models::QueueLane;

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
            "orbit_m6_{prefix}_{}",
            uuid::Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).expect("create temp workspace");
        Self { root: dir }
    }

    fn open_db(&self) -> AppDatabaseState {
        let db = Database::open_at(&self.root.join("orbit_m6.db")).expect("open test db");
        AppDatabaseState::ready(db)
    }

    fn copy_fixture(&self, name: &str, dest_rel: &str) -> PathBuf {
        let dst = self.root.join(dest_rel);
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::copy(fixtures_dir().join(name), &dst).unwrap();
        dst
    }

    fn cache_dir(&self) -> PathBuf {
        self.root.join("artwork_cache")
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn minimal_png(width: u32, height: u32, extra_payload_len: usize) -> Vec<u8> {
    let mut data = Vec::with_capacity(32 + extra_payload_len);
    data.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    data.extend_from_slice(&13u32.to_be_bytes());
    data.extend_from_slice(b"IHDR");
    data.extend_from_slice(&width.to_be_bytes());
    data.extend_from_slice(&height.to_be_bytes());
    data.extend_from_slice(&[8, 2, 0, 0, 0, 0, 0, 0, 0]); // bit depth, color, crc placeholder
    data.extend(std::iter::repeat_n(0x42u8, extra_payload_len));
    data
}

fn minimal_webp_vp8l(width: u32, height: u32) -> Vec<u8> {
    let mut data = Vec::with_capacity(28);
    data.extend_from_slice(b"RIFF");
    data.extend_from_slice(&20u32.to_le_bytes());
    data.extend_from_slice(b"WEBP");
    data.extend_from_slice(b"VP8L");
    data.extend_from_slice(&5u32.to_le_bytes());
    data.push(0x2F);
    let bits = (width - 1) | ((height - 1) << 14);
    data.extend_from_slice(&bits.to_le_bytes());
    data
}

fn create_track_for_file(
    db_state: &AppDatabaseState,
    path: &Path,
    title: &str,
) -> (String, Option<String>) {
    let detail = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| {
            music::create_track(
                conn,
                CreateMusicTrackInput {
                    source_id: Some("local".to_string()),
                    folder_id: None,
                    title: title.to_string(),
                    artist_name: Some("Orig Artist".to_string()),
                    album_title: Some("Orig Album".to_string()),
                    album_artist: None,
                    album_grouping_source: None,
                    album_folder_key: None,
                    genre: None,
                    track_number: None,
                    disc_number: None,
                    year: None,
                    duration_ms: Some(10_000),
                    format_container: None,
                    codec: None,
                    format_status: Some(MusicFormatStatus::Supported),
                    file_status: Some(MusicFileStatus::Ready),
                    in_library: Some(true),
                    artwork_cache_key: None,
                    last_error: None,
                    primary_asset: Some(CreateMusicFileAssetInput {
                        folder_id: None,
                        file_path: path.to_string_lossy().to_string(),
                        file_size_bytes: Some(
                            fs::metadata(path).map(|m| m.len() as i64).unwrap_or(0),
                        ),
                        modified_at_ms: Some(1),
                        content_hash_sha256: None,
                        format_container: None,
                        codec: None,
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
    (detail.track.id, detail.track.album_id)
}

#[test]
fn migration_v5_and_metadata_extraction_across_supported_corrupt_missing_and_wma() {
    let ws = TempWorkspace::new("extract");
    let db_state = ws.open_db();

    let ver = db_state
        .database()
        .unwrap()
        .with_conn(migrations::current_schema_version)
        .unwrap();
    assert_eq!(ver, migrations::LATEST_SCHEMA_VERSION);
    assert!(ver >= 5);

    for file in [
        "test.mp3",
        "test.wav",
        "test.flac",
        "test_aac.m4a",
        "test_alac.m4a",
        "test.ogg",
        "test.opus",
    ] {
        let meta = extract_metadata_from_path(&fixtures_dir().join(file), None);
        assert_eq!(meta.format_status, MusicFormatStatus::Supported, "{file}");
        assert_eq!(meta.file_status, MusicFileStatus::Ready, "{file}");
        assert!(meta.sample_rate_hz.unwrap_or(0) > 0, "{file}");
        assert!(meta.channels.unwrap_or(0) > 0, "{file}");
        assert!(meta.duration_ms.unwrap_or(0) > 0, "{file}");
        assert!(meta.extraction_error.is_none(), "{file}");
    }

    // WMA is unsupported but handled safely with explicit error.
    let wma = extract_metadata_from_path(&fixtures_dir().join("test.wma"), None);
    assert_eq!(wma.format_status, MusicFormatStatus::Unsupported);
    assert_eq!(wma.file_status, MusicFileStatus::Unsupported);
    assert!(wma.extraction_error.is_some());

    // Corrupt MP3 is marked Corrupted without panic.
    let corrupt = extract_metadata_from_path(&fixtures_dir().join("corrupt.mp3"), None);
    assert_eq!(corrupt.file_status, MusicFileStatus::Corrupted);
    assert!(corrupt.extraction_error.is_some());

    // Missing file distinguishes Missing state cleanly.
    let missing = extract_metadata_from_path(&ws.root.join("nope.flac"), None);
    assert_eq!(missing.file_status, MusicFileStatus::Missing);
    assert!(missing.extraction_error.is_some());
}

#[test]
fn database_only_and_embedded_editing_preserve_identity_unrelated_tags_and_artwork() {
    let ws = TempWorkspace::new("editing");
    let db_state = ws.open_db();
    let service = MediaMetadataService::new(db_state.clone(), ws.cache_dir());

    // Prepare a real FLAC copy with an unrelated custom tag (Composer) + embedded JPEG cover.
    let flac_path = ws.copy_fixture("test.flac", "song.flac");
    let cover_bytes = fs::read(fixtures_dir().join("cover.jpg")).unwrap();
    {
        let tagged = LoftyProbe::open(&flac_path)
            .unwrap()
            .guess_file_type()
            .unwrap()
            .read()
            .unwrap();
        let tag_type = tagged.primary_tag_type();
        let mut tag = tagged
            .primary_tag()
            .cloned()
            .unwrap_or_else(|| Tag::new(tag_type));
        tag.set_title("Initial Title".to_string());
        tag.insert_text(ItemKey::Composer, "Keep This Composer".to_string());
        let pic = Picture::unchecked(cover_bytes.clone())
            .pic_type(PictureType::CoverFront)
            .mime_type(MimeType::Jpeg)
            .build();
        tag.push_picture(pic);
        tag.save_to_path(&flac_path, WriteOptions::default())
            .unwrap();
    }
    let bytes_before_db_edit = fs::read(&flac_path).unwrap();

    let (track_id, _) = create_track_for_file(&db_state, &flac_path, "Initial Title");

    // Enqueue track so we verify queue identity is never altered by metadata edits.
    let q_item = db_state
        .database()
        .unwrap()
        .with_conn_mut(|conn| playback::enqueue_track(conn, "local", &track_id, QueueLane::Regular))
        .unwrap();

    // 1. Database-only edit: marks manual + unsynced, NEVER modifies audio file bytes.
    let db_edit = service
        .update_track_metadata(UpdateTrackMetadataInput {
            track_id: track_id.clone(),
            mode: MetadataEditMode::DatabaseOnly,
            patch: TrackMetadataPatch {
                title: Some("DB Only Title".to_string()),
                genre: Some(Some("Ambient".to_string())),
                ..Default::default()
            },
        })
        .unwrap();
    assert_eq!(db_edit.mode_applied, MetadataEditMode::DatabaseOnly);
    assert!(!db_edit.embedded_written);
    assert!(db_edit.warning.is_some());
    assert!(db_edit.unsynced_fields.contains(&"title".to_string()));
    assert_eq!(db_edit.track.track.id, track_id);
    assert_eq!(fs::read(&flac_path).unwrap(), bytes_before_db_edit);

    // Refreshing metadata from file MUST preserve manual DB override on title!
    let refreshed = service.extract_track_metadata(&track_id, true).unwrap();
    assert_eq!(refreshed.track.track.title, "DB Only Title");

    // 2. Embedded edit: updates file safely, keeps Composer + embedded picture intact, clears unsynced.
    let emb_edit = service
        .update_track_metadata(UpdateTrackMetadataInput {
            track_id: track_id.clone(),
            mode: MetadataEditMode::EmbeddedAndDatabase,
            patch: TrackMetadataPatch {
                title: Some("Embedded Final".to_string()),
                artist_name: Some(Some("Orbit Artist".to_string())),
                album_title: Some(Some("Orbit Album".to_string())),
                track_number: Some(Some(3)),
                disc_number: Some(Some(1)),
                year: Some(Some(2026)),
                comment: Some(Some("Clean write".to_string())),
                ..Default::default()
            },
        })
        .unwrap();
    assert!(emb_edit.embedded_written);
    assert_eq!(emb_edit.track.track.id, track_id);
    assert!(!emb_edit.unsynced_fields.contains(&"title".to_string()));

    // Verify tag persisted on disk AND unrelated Composer + embedded cover survived!
    let reread = LoftyProbe::open(&flac_path)
        .unwrap()
        .guess_file_type()
        .unwrap()
        .read()
        .unwrap();
    let tag = reread.primary_tag().unwrap();
    assert_eq!(tag.title().as_deref(), Some("Embedded Final"));
    assert_eq!(tag.artist().as_deref(), Some("Orbit Artist"));
    assert_eq!(tag.album().as_deref(), Some("Orbit Album"));
    assert_eq!(tag.track(), Some(3));
    assert_eq!(tag.disk(), Some(1));
    assert_eq!(tag.date().map(|d| d.year), Some(2026));
    assert_eq!(tag.comment().as_deref(), Some("Clean write"));
    assert_eq!(
        tag.get_string(ItemKey::Composer),
        Some("Keep This Composer")
    );
    assert_eq!(tag.pictures().len(), 1);
    assert_eq!(tag.pictures()[0].data(), cover_bytes.as_slice());

    // Queue item still points to the exact same logical Track ID and queue item ID!
    let q_after = db_state
        .database()
        .unwrap()
        .with_conn(|conn| playback::get_queue_snapshot(conn, "local"))
        .unwrap();
    assert_eq!(q_after.regular_items[0].id, q_item.id);
    assert_eq!(
        q_after.regular_items[0].track_id.as_deref(),
        Some(track_id.as_str())
    );

    // 3. Embedded edit on unsupported WMA fails cleanly without modifying the file.
    let wma_path = ws.copy_fixture("test.wma", "unsupported.wma");
    let wma_bytes = fs::read(&wma_path).unwrap();
    let (wma_tid, _) = create_track_for_file(&db_state, &wma_path, "WMA Track");
    let wma_err = service
        .update_track_metadata(UpdateTrackMetadataInput {
            track_id: wma_tid,
            mode: MetadataEditMode::EmbeddedAndDatabase,
            patch: TrackMetadataPatch {
                title: Some("Should Fail".to_string()),
                ..Default::default()
            },
        })
        .err()
        .expect("WMA embedded write must fail");
    assert_eq!(wma_err.code, ErrorCode::UnsupportedFormat);
    assert_eq!(fs::read(&wma_path).unwrap(), wma_bytes);

    // 4. Validation rejects empty title and out-of-range year.
    assert_eq!(
        service
            .update_track_metadata(UpdateTrackMetadataInput {
                track_id: track_id.clone(),
                mode: MetadataEditMode::DatabaseOnly,
                patch: TrackMetadataPatch {
                    title: Some("   ".to_string()),
                    ..Default::default()
                },
            })
            .err()
            .unwrap()
            .code,
        ErrorCode::ValidationError
    );
    assert_eq!(
        service
            .update_track_metadata(UpdateTrackMetadataInput {
                track_id,
                mode: MetadataEditMode::DatabaseOnly,
                patch: TrackMetadataPatch {
                    year: Some(Some(42)),
                    ..Default::default()
                },
            })
            .err()
            .unwrap()
            .code,
        ErrorCode::ValidationError
    );
}

#[test]
fn artwork_validation_rejects_invalid_oversized_and_traversal_keys() {
    // Valid JPEG fixture
    let jpg = fs::read(fixtures_dir().join("cover.jpg")).unwrap();
    let v_jpg = validate_artwork_bytes(&jpg).unwrap();
    assert_eq!(v_jpg.mime_type, MusicArtworkMimeType::Jpeg);
    assert!(v_jpg.width_px > 0 && v_jpg.height_px > 0);

    // Valid PNG & WebP
    let png = minimal_png(64, 32, 8);
    let v_png = validate_artwork_bytes(&png).unwrap();
    assert_eq!(v_png.mime_type, MusicArtworkMimeType::Png);
    assert_eq!((v_png.width_px, v_png.height_px), (64, 32));

    let webp = minimal_webp_vp8l(120, 80);
    let v_webp = validate_artwork_bytes(&webp).unwrap();
    assert_eq!(v_webp.mime_type, MusicArtworkMimeType::Webp);
    assert_eq!((v_webp.width_px, v_webp.height_px), (120, 80));

    // Reject empty, GIF, truncated PNG, zero-dim, oversized > 10 MB, and > 8192px.
    assert!(validate_artwork_bytes(&[]).is_err());
    assert!(validate_artwork_bytes(b"GIF89a\x01\x00\x01\x00").is_err());
    assert!(validate_artwork_bytes(b"\x89PNG\r\n\x1a\nshort").is_err());
    assert!(validate_artwork_bytes(&minimal_png(0, 10, 0)).is_err());
    assert!(validate_artwork_bytes(&minimal_png(9_000, 10, 0)).is_err());
    assert!(validate_artwork_bytes(&vec![0u8; MAX_ARTWORK_BYTES + 1]).is_err());

    // Strict cache-key validation rejects path traversal.
    assert!(validate_artwork_cache_key(&format!("art_{}", "a".repeat(64))).is_ok());
    assert!(validate_artwork_cache_key("../secret").is_err());
    assert!(validate_artwork_cache_key("art_../../etc/passwd").is_err());
    assert!(validate_artwork_cache_key(&format!("art_{}", "A".repeat(64))).is_err());
}

#[test]
fn artwork_priority_dedup_lru_eviction_missing_file_and_clear_work_correctly() {
    let ws = TempWorkspace::new("artwork");
    let db_state = ws.open_db();
    let flac_path = ws.copy_fixture("test.flac", "art_song.flac");
    let cover_bytes = fs::read(fixtures_dir().join("cover.jpg")).unwrap();

    // Embed cover art in FLAC copy for extraction test.
    {
        let tagged = LoftyProbe::open(&flac_path)
            .unwrap()
            .guess_file_type()
            .unwrap()
            .read()
            .unwrap();
        let tag_type = tagged.primary_tag_type();
        let mut tag = tagged
            .primary_tag()
            .cloned()
            .unwrap_or_else(|| Tag::new(tag_type));
        tag.push_picture(
            Picture::unchecked(cover_bytes.clone())
                .pic_type(PictureType::CoverFront)
                .mime_type(MimeType::Jpeg)
                .build(),
        );
        tag.save_to_path(&flac_path, WriteOptions::default())
            .unwrap();
    }

    let (track_id, album_id_opt) = create_track_for_file(&db_state, &flac_path, "Cover Song");
    let album_id = album_id_opt.expect("track should belong to an album");

    let service = MediaMetadataService::new(db_state.clone(), ws.cache_dir());

    // 1. Default with no cached images -> Placeholder.
    let r_ph = service.resolve_track_artwork(&track_id).unwrap();
    assert_eq!(r_ph.origin, ArtworkOrigin::Placeholder);
    assert!(r_ph.is_placeholder);

    // 2. Source artwork -> Source.
    let src_img = minimal_png(16, 16, 10);
    service.set_source_artwork_bytes("local", &src_img).unwrap();
    let r_src = service.resolve_track_artwork(&track_id).unwrap();
    assert_eq!(r_src.origin, ArtworkOrigin::Source);
    assert!(!r_src.is_placeholder);

    // 3. Album artwork overrides Source -> Album.
    let alb_img = minimal_png(32, 32, 20);
    service
        .set_album_artwork_bytes(&album_id, &alb_img)
        .unwrap();
    let r_alb = service.resolve_track_artwork(&track_id).unwrap();
    assert_eq!(r_alb.origin, ArtworkOrigin::Album);

    // 4. Track artwork extracted from embedded file overrides Album -> Track.
    let r_trk = service.refresh_track_artwork(&track_id).unwrap();
    assert_eq!(r_trk.origin, ArtworkOrigin::Track);
    assert!(r_trk
        .protocol_url
        .as_deref()
        .unwrap()
        .starts_with("orbit-artwork://localhost/art_"));

    // 5. Deduplication: storing exact same bytes returns same cache key without duplicating rows.
    let key1 = r_trk.cache_key.clone().unwrap();
    let stats_before = service.artwork_cache_stats().unwrap();
    assert_eq!(stats_before.max_bytes, ARTWORK_CACHE_MAX_BYTES);
    assert_eq!(stats_before.max_concurrent_jobs, MAX_CONCURRENT_MEDIA_JOBS);
    let dup_entry = service
        .cache()
        .store_bytes(&cover_bytes, MusicArtworkSourceKind::Track)
        .unwrap();
    assert_eq!(dup_entry.cache_key, key1);
    let stats_after = service.artwork_cache_stats().unwrap();
    assert_eq!(stats_after.entry_count, stats_before.entry_count);

    // 6. Missing cache file detection & automatic pruning on read/resolve.
    let row = db_state
        .database()
        .unwrap()
        .with_conn(|conn| media_db::get_artwork_row(conn, &key1))
        .unwrap()
        .unwrap();
    fs::remove_file(ws.cache_dir().join(&row.entry.relative_path)).unwrap();
    let stats_missing = service.artwork_cache_stats().unwrap();
    assert_eq!(stats_missing.missing_file_count, 1);
    // Resolving prunes stale track entry and falls back cleanly to Album artwork!
    let r_fallback = service.resolve_track_artwork(&track_id).unwrap();
    assert_eq!(r_fallback.origin, ArtworkOrigin::Album);

    // 7. Clearing cache deletes cached files/rows but NEVER touches the original audio file!
    let cleared = service.clear_artwork_cache().unwrap();
    assert!(cleared.removed_entries >= 2);
    assert!(flac_path.exists());
    let stats_empty = service.artwork_cache_stats().unwrap();
    assert_eq!(stats_empty.entry_count, 0);
    assert_eq!(stats_empty.total_bytes, 0);

    // 8. Deterministic LRU eviction test using small byte budget.
    let small_a = minimal_png(10, 10, 100); // ~133 bytes
    let small_b = minimal_png(11, 11, 100); // ~133 bytes
    let small_c = minimal_png(12, 12, 100); // ~133 bytes
    let limit = (small_a.len() * 2 + 10) as u64;
    let lru_cache = ArtworkCache::new(db_state.clone(), ws.root.join("lru_cache"), limit);

    let ea = lru_cache
        .store_bytes(&small_a, MusicArtworkSourceKind::Track)
        .unwrap();
    let eb = lru_cache
        .store_bytes(&small_b, MusicArtworkSourceKind::Track)
        .unwrap();
    // Touch A so B becomes least-recently-used!
    assert!(lru_cache.read_entry(&ea.cache_key).unwrap().is_some());
    let ec = lru_cache
        .store_bytes(&small_c, MusicArtworkSourceKind::Track)
        .unwrap();

    assert!(
        lru_cache.get_live_entry(&ea.cache_key).unwrap().is_some(),
        "A was touched and must stay"
    );
    assert!(
        lru_cache.get_live_entry(&ec.cache_key).unwrap().is_some(),
        "C is newest and must stay"
    );
    assert!(
        lru_cache.get_live_entry(&eb.cache_key).unwrap().is_none(),
        "B was LRU and must be evicted"
    );
    assert!(lru_cache.stats(0, 2).unwrap().total_bytes <= limit);
}
