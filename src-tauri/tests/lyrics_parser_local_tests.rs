use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use lofty::config::WriteOptions;
use lofty::tag::{ItemKey, Tag, TagExt, TagType};

use orbit_lib::db::{lyrics as lyrics_db, music, Database};
use orbit_lib::lyrics::{
    extract_embedded_lyrics, find_matching_sidecar, load_lyrics_file, load_sidecar_for_audio,
    parse_enhanced_lrc_lyrics, parse_lrc_lyrics, parse_lyrics_auto, parse_plain_lyrics,
    parse_ttml_lyrics, persist_local_lyrics, resolve_from_user_file, resolve_local_lyrics,
    serialize_enhanced_lrc, serialize_lrc, EmbeddedLyricsResult, LocalFileLyricsResult,
    LocalPersistOutcome, LyricsFormat, LyricsMetadata, LyricsParseError, LyricsProvenance,
    LyricsSourceKind, LyricsStatus, LyricsSyncKind, UpsertTrackLyricsInput, MAX_RAW_LYRICS_BYTES,
};
use orbit_lib::music_models::{CreateMusicTrackInput, MusicFileStatus, MusicFormatStatus};

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(label: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "orbit-lyrics-m72-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }

    fn join(&self, name: &str) -> PathBuf {
        self.path.join(name)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

/// Writes a minimal valid FLAC file (fLaC magic + 34-byte STREAMINFO metadata block).
fn write_minimal_flac(path: &Path) {
    let mut bytes = Vec::with_capacity(42);
    bytes.extend_from_slice(b"fLaC");
    // Last-metadata-block flag (0x80) | block type STREAMINFO (0x00), length 34 (0x000022).
    bytes.extend_from_slice(&[0x80, 0x00, 0x00, 0x22]);
    // 34 bytes of STREAMINFO: min/max block size 4096, 44100 Hz stereo 16-bit.
    bytes.extend_from_slice(&4096u16.to_be_bytes());
    bytes.extend_from_slice(&4096u16.to_be_bytes());
    bytes.extend_from_slice(&[0u8; 6]); // min/max frame size
                                        // 20-bit sample rate (44100 = 0x0AC44), 3-bit channels-1 (1), 5-bit bps-1 (15), 36-bit samples (44100)
    let sr_ch_bps_samples: u64 = (44_100u64 << 44) | (1u64 << 41) | (15u64 << 36) | 44_100u64;
    bytes.extend_from_slice(&sr_ch_bps_samples.to_be_bytes());
    bytes.extend_from_slice(&[0u8; 16]); // MD5 signature
    fs::write(path, bytes).expect("write minimal flac");
}

/// Writes a minimal valid MP3 file containing a single silent MPEG1 Layer3 frame.
fn write_minimal_mp3(path: &Path) {
    // MPEG1 Layer3 128kbps 44.1kHz stereo frame header = 0xFF 0xFB 0x90 0x00 (417 bytes).
    let mut frame = vec![0u8; 417];
    frame[0] = 0xFF;
    frame[1] = 0xFB;
    frame[2] = 0x90;
    frame[3] = 0x00;
    fs::write(path, frame).expect("write minimal mp3");
}

fn create_test_track(conn: &mut rusqlite::Connection, title: &str) -> String {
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
            file_status: Some(MusicFileStatus::Ready),
            in_library: Some(true),
            artwork_cache_key: None,
            last_error: None,
            primary_asset: None,
            metadata_fields: None,
        },
    )
    .expect("create track")
    .track
    .id
}

#[test]
fn plain_lyrics_handles_line_endings_unicode_blank_lines_and_empty_input() {
    let input =
        "\u{FEFF}\r\n  First line — café  \r\n\r\nSecond line 日本語\rThird line hujan malam\n\n";
    let doc = parse_plain_lyrics(input).expect("parse plain");
    assert_eq!(doc.format, LyricsFormat::Plain);
    assert_eq!(doc.sync_kind, LyricsSyncKind::Plain);
    assert_eq!(doc.parsed.lines.len(), 4);
    assert_eq!(doc.parsed.lines[0].text, "  First line — café");
    assert_eq!(doc.parsed.lines[1].text, ""); // intentional internal blank line preserved
    assert_eq!(doc.parsed.lines[2].text, "Second line 日本語");
    assert_eq!(doc.parsed.lines[3].text, "Third line hujan malam");
    for line in &doc.parsed.lines {
        assert!(
            line.start_ms.is_none(),
            "plain lyrics must never fabricate timestamps"
        );
        assert!(line.end_ms.is_none());
        assert!(line.words.is_empty());
    }

    assert_eq!(
        parse_plain_lyrics("   \r\n\t\n  "),
        Err(LyricsParseError::EmptyContent)
    );
    assert!(matches!(
        parse_plain_lyrics("hello\0world"),
        Err(LyricsParseError::UnsupportedFormat(_))
    ));
}

#[test]
fn lrc_parses_metadata_multi_duplicates_malformed_and_round_trips_deterministically() {
    let raw = "\
[ti:A Moment Apart]
[ar:ODESZA]
[al:A Moment Apart]
[by:ORBIT]
[re:Editor]
[ve:1.0]
[length:03:54]
[offset:-250]
[bad_tag:keep going]
[01:60.00]Invalid seconds ignored
[00:10.00][00:30.50]Repeated chorus
[00:10.00]Same timestamp second
[00:05.2]Tenth precision
[00:07.123]Millisecond precision
";
    let doc = parse_lrc_lyrics(raw).expect("parse lrc");
    assert_eq!(doc.format, LyricsFormat::Lrc);
    assert_eq!(doc.sync_kind, LyricsSyncKind::LineSynced);
    assert_eq!(doc.metadata.title.as_deref(), Some("A Moment Apart"));
    assert_eq!(doc.metadata.artist.as_deref(), Some("ODESZA"));
    assert_eq!(doc.metadata.album.as_deref(), Some("A Moment Apart"));
    assert_eq!(doc.metadata.by.as_deref(), Some("ORBIT"));
    assert_eq!(doc.metadata.creator_tool.as_deref(), Some("Editor"));
    assert_eq!(doc.metadata.creator_version.as_deref(), Some("1.0"));
    assert_eq!(doc.metadata.length_ms, Some(234_000));
    assert_eq!(doc.metadata.offset_ms, -250);
    assert!(!doc.warnings.is_empty());

    // Sorted stably by timestamp; duplicate 10_000ms preserves original order.
    let summary: Vec<(Option<i64>, &str)> = doc
        .parsed
        .lines
        .iter()
        .map(|l| (l.start_ms, l.text.as_str()))
        .collect();
    assert_eq!(
        summary,
        vec![
            (Some(5_200), "Tenth precision"),
            (Some(7_123), "Millisecond precision"),
            (Some(10_000), "Repeated chorus"),
            (Some(10_000), "Same timestamp second"),
            (Some(30_500), "Repeated chorus"),
        ]
    );
    // Must never fabricate word timestamps for standard LRC.
    assert!(doc.parsed.lines.iter().all(|l| l.words.is_empty()));

    // Positive offset and deterministic round-trip serialization.
    let mut meta = doc.metadata.clone();
    meta.offset_ms = 500;
    let serialized = serialize_lrc(&doc.parsed, &meta).expect("serialize lrc");
    assert!(serialized.contains("[offset:500]"));
    let reparsed = parse_lrc_lyrics(&serialized).expect("reparse lrc");
    assert_eq!(reparsed.parsed, doc.parsed);
    assert_eq!(reparsed.metadata.offset_ms, 500);
    assert_eq!(
        serialize_lrc(&reparsed.parsed, &reparsed.metadata).unwrap(),
        serialized
    );
}

#[test]
fn lrc_handles_out_of_range_offset_without_dropping_valid_lines() {
    let raw = "[offset:999999]\n[00:01.00]Still kept\n";
    let doc = parse_lrc_lyrics(raw).expect("parse lrc with bad offset");
    assert_eq!(doc.metadata.offset_ms, 0);
    assert_eq!(doc.parsed.lines.len(), 1);
    assert_eq!(doc.parsed.lines[0].text, "Still kept");
    assert!(doc.warnings.iter().any(|w| w.contains("offset")));
}

#[test]
fn enhanced_lrc_supports_word_timing_mixed_prefix_ordering_and_round_trip() {
    let raw = "\
[ti:Word Song]
[00:01.000]Lead <00:01.500>Fold <00:02.000>the <00:02.500>night<00:03.200>
[00:04.000]Plain line without word tags
";
    let doc = parse_enhanced_lrc_lyrics(raw).expect("parse enhanced lrc");
    assert_eq!(doc.format, LyricsFormat::EnhancedLrc);
    assert_eq!(doc.sync_kind, LyricsSyncKind::WordSynced);
    assert_eq!(doc.parsed.lines.len(), 2);

    let first = &doc.parsed.lines[0];
    assert_eq!(first.start_ms, Some(1_000));
    assert_eq!(first.words.len(), 4);
    assert_eq!(first.words[0].text, "Lead");
    assert_eq!(first.words[0].start_ms, 1_000);
    assert_eq!(first.words[0].end_ms, Some(1_500));
    assert_eq!(first.words[1].text, "Fold");
    assert_eq!(first.words[1].start_ms, 1_500);
    assert_eq!(first.words[2].text, "the");
    assert_eq!(first.words[3].text, "night");
    assert_eq!(first.words[3].end_ms, Some(3_200));

    // Line without `<ts>` must NOT get fabricated word timestamps.
    assert!(doc.parsed.lines[1].words.is_empty());

    // Deterministic round-trip serialization.
    let ser = serialize_enhanced_lrc(&doc.parsed, &doc.metadata).expect("serialize enhanced");
    assert!(ser.contains("<00:01.500>Fold"));
    assert!(ser.contains("<00:03.200>"));
    let reparsed = parse_enhanced_lrc_lyrics(&ser).expect("reparse enhanced");
    assert_eq!(reparsed.parsed.lines[0].words, doc.parsed.lines[0].words);
    assert!(reparsed.parsed.lines[1].words.is_empty());

    // Strict mode rejects out-of-order word timestamps.
    let bad_order = "[00:02.000]<00:03.000>Late <00:02.500>Early\n";
    assert!(parse_enhanced_lrc_lyrics(bad_order).is_err());

    // Permissive parse_lrc_lyrics keeps lyric text with warning instead of crashing.
    let fallback = parse_lrc_lyrics(bad_order).expect("permissive parse");
    assert_eq!(fallback.sync_kind, LyricsSyncKind::LineSynced);
    assert!(fallback.parsed.lines[0].words.is_empty());
    assert!(!fallback.warnings.is_empty());
}

#[test]
fn ttml_parses_namespaces_line_word_nested_spans_and_rejects_bad_inputs() {
    let ttml = r#"<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml"
    xmlns:ttm="http://www.w3.org/ns/ttml#metadata"
    xmlns:itunes="http://music.apple.com/lyric-ttml-internal"
    xml:lang="en"
    itunes:timing="Word">
  <head>
    <metadata>
      <ttm:title>Starlight</ttm:title>
    </metadata>
  </head>
  <body>
    <div>
      <p begin="00:00:01.500" end="00:00:04.000">
        <span begin="1.5s" end="2.0s">Fold</span>
        <span begin="2000ms" end="2500ms">the</span>
        <span><span begin="00:02.500" end="00:04.000">night</span></span>
      </p>
      <p begin="5s" end="00:08.000">Line only<br/>second part</p>
    </div>
  </body>
</tt>"#;

    let doc = parse_ttml_lyrics(ttml).expect("parse ttml");
    assert_eq!(doc.format, LyricsFormat::Ttml);
    assert_eq!(doc.sync_kind, LyricsSyncKind::WordSynced);
    assert_eq!(doc.metadata.language.as_deref(), Some("en"));
    assert_eq!(doc.metadata.title.as_deref(), Some("Starlight"));
    assert_eq!(doc.parsed.lines.len(), 2);

    let l0 = &doc.parsed.lines[0];
    assert_eq!(l0.start_ms, Some(1_500));
    assert_eq!(l0.end_ms, Some(4_000));
    assert_eq!(l0.words.len(), 3);
    assert_eq!(l0.words[0].text, "Fold");
    assert_eq!(l0.words[1].start_ms, 2_000);
    assert_eq!(l0.words[2].text, "night");

    let l1 = &doc.parsed.lines[1];
    assert_eq!(l1.start_ms, Some(5_000));
    assert_eq!(l1.end_ms, Some(8_000));
    assert_eq!(l1.text, "Line only second part");
    assert!(l1.words.is_empty());

    // Malformed XML must return Err, never panic.
    assert!(parse_ttml_lyrics("<tt><body><p>unclosed").is_err());

    // DTD / external entities MUST be rejected.
    let xxe = r#"<!DOCTYPE tt [<!ENTITY ext SYSTEM "file:///etc/passwd">]><tt><body><p>&ext;</p></body></tt>"#;
    assert!(parse_ttml_lyrics(xxe).is_err());

    // Frame / tick time expressions explicitly rejected as unsupported.
    let frame_ttml = r#"<tt><body><p begin="00:00:01:12f">Frames</p></body></tt>"#;
    assert!(matches!(
        parse_ttml_lyrics(frame_ttml),
        Err(LyricsParseError::UnsupportedFormat(_))
    ));

    // Non-tt root element rejected.
    assert!(matches!(
        parse_ttml_lyrics("<html><body>Hi</body></html>"),
        Err(LyricsParseError::UnsupportedFormat(_))
    ));

    // Input size limit enforced.
    let oversized = format!(
        "<tt><body><p>{}</p></body></tt>",
        "a".repeat(MAX_RAW_LYRICS_BYTES + 16)
    );
    assert_eq!(
        parse_ttml_lyrics(&oversized),
        Err(LyricsParseError::SizeLimitExceeded)
    );
}

#[test]
fn embedded_lyrics_extracts_read_only_across_formats_and_detects_missing_or_sylt() {
    let dir = TempDir::new("embedded");

    // 1. FLAC with VorbisComment LYRICS (LRC content).
    let flac_lrc = dir.join("vorbis.flac");
    write_minimal_flac(&flac_lrc);
    let mut tag = Tag::new(TagType::VorbisComments);
    tag.insert_text(ItemKey::Lyrics, "[00:02.00]Embedded chorus\n".to_string());
    tag.save_to_path(&flac_lrc, WriteOptions::default())
        .expect("write vorbis lyrics");
    let before_bytes = fs::read(&flac_lrc).unwrap();

    match extract_embedded_lyrics(&flac_lrc) {
        EmbeddedLyricsResult::Found {
            raw_text,
            document,
            tag_type,
            ..
        } => {
            assert_eq!(tag_type, TagType::VorbisComments);
            assert!(raw_text.contains("Embedded chorus"));
            assert_eq!(document.format, LyricsFormat::Lrc);
            assert_eq!(document.sync_kind, LyricsSyncKind::LineSynced);
        }
        other => panic!("expected Found, got {other:?}"),
    }
    // Strictly read-only: file bytes unchanged.
    assert_eq!(fs::read(&flac_lrc).unwrap(), before_bytes);

    // 2. FLAC with BOTH Lyrics and UnsyncLyrics -> deterministic preference for Lyrics.
    let flac_both = dir.join("both.flac");
    write_minimal_flac(&flac_both);
    let mut tag_both = Tag::new(TagType::VorbisComments);
    tag_both.insert_text(ItemKey::UnsyncLyrics, "Plain fallback".to_string());
    tag_both.insert_text(ItemKey::Lyrics, "[00:05.00]Preferred synced".to_string());
    tag_both
        .save_to_path(&flac_both, WriteOptions::default())
        .expect("write both");
    match extract_embedded_lyrics(&flac_both) {
        EmbeddedLyricsResult::Found { document, .. } => {
            assert_eq!(document.sync_kind, LyricsSyncKind::LineSynced);
            assert_eq!(document.parsed.lines[0].text, "Preferred synced");
        }
        other => panic!("expected preferred Lyrics, got {other:?}"),
    }

    // 3. FLAC with no lyrics -> NotPresent (never instrumental).
    let flac_empty = dir.join("empty.flac");
    write_minimal_flac(&flac_empty);
    assert_eq!(
        extract_embedded_lyrics(&flac_empty),
        EmbeddedLyricsResult::NotPresent
    );

    // 4. MP3 with ID3v2 USLT text lyrics.
    let mp3_uslt = dir.join("song.mp3");
    write_minimal_mp3(&mp3_uslt);
    let mut id3 = Tag::new(TagType::Id3v2);
    id3.insert_text(ItemKey::UnsyncLyrics, "Line one\nLine two".to_string());
    id3.save_to_path(&mp3_uslt, WriteOptions::default())
        .expect("write id3 uslt");
    match extract_embedded_lyrics(&mp3_uslt) {
        EmbeddedLyricsResult::Found {
            document, tag_type, ..
        } => {
            assert_eq!(tag_type, TagType::Id3v2);
            assert_eq!(document.format, LyricsFormat::Plain);
            assert_eq!(document.parsed.lines.len(), 2);
        }
        other => panic!("expected ID3v2 USLT lyrics, got {other:?}"),
    }

    // 5. MP3 with raw binary ID3v2.3 SYLT frame only -> Unsupported (not instrumental, not silent miss).
    let mp3_sylt = dir.join("sylt_only.mp3");
    {
        let payload = [
            0u8, b'e', b'n', b'g', 2u8, 1u8, 0u8, b'H', b'i', 0u8, 0, 0, 0, 100,
        ];
        let frame_size = (payload.len() as u32).to_be_bytes();
        let tag_body_len = (10 + payload.len()) as u32;
        let synchsafe = [
            ((tag_body_len >> 21) & 0x7F) as u8,
            ((tag_body_len >> 14) & 0x7F) as u8,
            ((tag_body_len >> 7) & 0x7F) as u8,
            (tag_body_len & 0x7F) as u8,
        ];
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"ID3");
        bytes.extend_from_slice(&[3, 0, 0]); // ID3v2.3, no flags
        bytes.extend_from_slice(&synchsafe);
        bytes.extend_from_slice(b"SYLT");
        bytes.extend_from_slice(&frame_size);
        bytes.extend_from_slice(&[0, 0]); // frame flags
        bytes.extend_from_slice(&payload);
        // Append one silent MPEG frame so lofty recognizes it as MP3.
        let mut frame = vec![0u8; 417];
        frame[0] = 0xFF;
        frame[1] = 0xFB;
        frame[2] = 0x90;
        frame[3] = 0x00;
        bytes.extend_from_slice(&frame);
        fs::write(&mp3_sylt, bytes).expect("write id3 sylt mp3");
    }
    match extract_embedded_lyrics(&mp3_sylt) {
        EmbeddedLyricsResult::Unsupported { reason, .. } => {
            assert!(reason.contains("SYLT"));
        }
        other => panic!("expected Unsupported for binary SYLT, got {other:?}"),
    }
}

#[test]
fn sidecar_matches_unicode_precedence_size_limits_and_protects_user_edits() {
    let dir = TempDir::new("sidecar");
    let audio = dir.join("Senja di Kota — 夜.flac");
    write_minimal_flac(&audio);

    // No sidecar yet -> NotFound.
    assert!(find_matching_sidecar(&audio).is_none());
    assert_eq!(
        load_sidecar_for_audio(&audio),
        LocalFileLyricsResult::NotFound
    );

    // Unrelated sidecar must NOT match.
    fs::write(dir.join("other_song.lrc"), "[00:01.00]Wrong track").unwrap();
    assert!(find_matching_sidecar(&audio).is_none());

    // Multiple matching candidates -> `.lrc` > `.ttml` > `.txt` (case-insensitive ext).
    fs::write(dir.join("Senja di Kota — 夜.TXT"), "Plain text").unwrap();
    fs::write(
        dir.join("Senja di Kota — 夜.ttml"),
        r#"<tt><body><p begin="1s">TTML line</p></body></tt>"#,
    )
    .unwrap();
    assert_eq!(
        find_matching_sidecar(&audio)
            .unwrap()
            .extension()
            .unwrap()
            .to_string_lossy()
            .to_ascii_lowercase(),
        "ttml"
    );

    fs::write(
        dir.join("Senja di Kota — 夜.LRC"),
        "[00:02.00]Winning sidecar",
    )
    .unwrap();
    match load_sidecar_for_audio(&audio) {
        LocalFileLyricsResult::Found { document, .. } => {
            assert_eq!(document.format, LyricsFormat::Lrc);
            assert_eq!(document.parsed.lines[0].text, "Winning sidecar");
        }
        other => panic!("expected sidecar Found, got {other:?}"),
    }

    // Unsupported extension rejected.
    let srt = dir.join("movie.srt");
    fs::write(&srt, "1\n00:00:01,000 --> 00:00:02,000\nHi").unwrap();
    assert!(matches!(
        load_lyrics_file(&srt),
        LocalFileLyricsResult::Unsupported { .. }
    ));

    // Oversized file rejected before reading full content.
    let big = dir.join("huge.txt");
    fs::write(&big, "x".repeat(MAX_RAW_LYRICS_BYTES + 10)).unwrap();
    assert!(matches!(
        load_lyrics_file(&big),
        LocalFileLyricsResult::Unsupported { .. }
    ));

    // Unified resolution + DB persistence + redundant-write skipping + user-edit protection.
    let db = Database::open_in_memory().expect("open memory db");
    db.with_conn_mut(|conn| {
        let track_id = create_test_track(conn, "Senja di Kota");
        let res = resolve_local_lyrics(&track_id, &audio);
        assert_eq!(res.status, LyricsStatus::Available);
        assert_eq!(res.source_kind, LyricsSourceKind::Sidecar);

        // First auto persist saves.
        let first = persist_local_lyrics(conn, &res, false)?;
        assert!(matches!(first, LocalPersistOutcome::Saved(_)));

        // Identical second persist is skipped as Unchanged.
        let second = persist_local_lyrics(conn, &res, false)?;
        assert!(matches!(second, LocalPersistOutcome::Unchanged(_)));

        // User-edited DB lyrics must NOT be overwritten by auto local resolution.
        lyrics_db::upsert_track_lyrics(
            conn,
            &UpsertTrackLyricsInput {
                track_id: track_id.clone(),
                status: LyricsStatus::Available,
                sync_kind: LyricsSyncKind::Plain,
                raw_format: Some(LyricsFormat::Plain),
                source_kind: LyricsSourceKind::UserCreated,
                raw_text: Some("User protected lyrics".to_string()),
                parsed: Some(parse_plain_lyrics("User protected lyrics").unwrap().parsed),
                language: None,
                offset_ms: 0,
                user_edited: true,
                lock_auto_overwrite: true,
                provenance: LyricsProvenance::default(),
                status_detail: None,
                last_checked_at: None,
            },
        )?;
        let protected = persist_local_lyrics(conn, &res, false)?;
        match protected {
            LocalPersistOutcome::SkippedProtected(existing) => {
                assert_eq!(existing.raw_text.as_deref(), Some("User protected lyrics"));
            }
            other => panic!("expected SkippedProtected, got {other:?}"),
        }

        // Explicit user-selected file import CAN replace protected record.
        let user_file = dir.join("custom.txt");
        fs::write(&user_file, "Imported by user").unwrap();
        let imported = resolve_from_user_file(&track_id, &user_file);
        assert_eq!(imported.source_kind, LyricsSourceKind::FileImport);
        let replaced = persist_local_lyrics(conn, &imported, true)?;
        assert!(matches!(replaced, LocalPersistOutcome::Saved(_)));

        // Missing local lyrics return Unavailable (never instrumental).
        let bare_audio = dir.join("bare.flac");
        write_minimal_flac(&bare_audio);
        let miss = resolve_local_lyrics(&track_id, &bare_audio);
        assert_eq!(miss.status, LyricsStatus::Unavailable);
        assert!(!miss.status.is_instrumental());

        // Auto-detect helper sanity check.
        assert_eq!(
            parse_lyrics_auto("[00:01.00]Hi", None).unwrap().format,
            LyricsFormat::Lrc
        );
        let _ = LyricsMetadata::default();
        Ok(())
    })
    .unwrap();
}
