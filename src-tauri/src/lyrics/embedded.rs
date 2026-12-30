use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use lofty::config::ParseOptions;
use lofty::file::TaggedFileExt;
use lofty::probe::Probe as LoftyProbe;
use lofty::tag::{ItemKey, Tag, TagType};

use crate::lyrics::models::{LyricsFormat, LyricsSourceKind, LyricsStatus, MAX_RAW_LYRICS_BYTES};
use crate::lyrics::parser::{
    parse_lyrics_auto, LyricsMetadata, LyricsParseError, ParsedLyricsDocument,
};

/// Result of read-only embedded lyrics extraction from an audio file.
/// Never modifies the audio file and never infers instrumental status.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EmbeddedLyricsResult {
    Found {
        raw_text: String,
        document: ParsedLyricsDocument,
        tag_type: TagType,
        item_key: String,
    },
    Unsupported {
        raw_text: Option<String>,
        reason: String,
        tag_type: Option<TagType>,
    },
    NotPresent,
    FileUnavailable(String),
}

fn tag_type_rank(tag_type: TagType) -> u8 {
    match tag_type {
        TagType::VorbisComments => 0,
        TagType::Mp4Ilst => 1,
        TagType::Id3v2 => 2,
        TagType::Ape => 3,
        _ => 10,
    }
}

fn tag_type_label(tag_type: TagType) -> &'static str {
    match tag_type {
        TagType::VorbisComments => "vorbis_comments",
        TagType::Mp4Ilst => "mp4_ilst",
        TagType::Id3v2 => "id3v2",
        TagType::Ape => "ape",
        _ => "other",
    }
}

fn first_non_empty_item(tag: &Tag, key: ItemKey) -> Option<String> {
    tag.get_strings(key)
        .map(str::to_string)
        .find(|s| !s.trim().is_empty())
}

/// Lightweight bounded ID3v2 header/frame-ID scan detecting binary `SYLT` frames
/// without loading frame payloads, cover art, or audio data into memory.
fn file_contains_id3v2_sylt(path: &Path) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut header = [0u8; 10];
    if file.read_exact(&mut header).is_err() || &header[0..3] != b"ID3" {
        return false;
    }
    let version = header[3];
    if !matches!(version, 3 | 4) {
        return false;
    }
    // Synchsafe 28-bit ID3v2 tag size.
    let tag_size = ((header[6] as u64 & 0x7F) << 21)
        | ((header[7] as u64 & 0x7F) << 14)
        | ((header[8] as u64 & 0x7F) << 7)
        | (header[9] as u64 & 0x7F);
    let mut pos = 10u64;
    let end = pos.saturating_add(tag_size);

    // Skip optional extended header if flag bit 6 (0x40) is set.
    if (header[5] & 0x40) != 0 {
        let mut ext = [0u8; 4];
        if file.read_exact(&mut ext).is_err() {
            return false;
        }
        let ext_size = if version == 4 {
            ((ext[0] as u64 & 0x7F) << 21)
                | ((ext[1] as u64 & 0x7F) << 14)
                | ((ext[2] as u64 & 0x7F) << 7)
                | (ext[3] as u64 & 0x7F)
        } else {
            u32::from_be_bytes(ext) as u64
        };
        let skip = if version == 4 {
            ext_size.saturating_sub(4)
        } else {
            ext_size
        };
        pos = pos.saturating_add(4).saturating_add(skip);
        if file.seek(SeekFrom::Start(pos)).is_err() {
            return false;
        }
    }

    for _ in 0..1024 {
        if pos.saturating_add(10) > end {
            break;
        }
        let mut frame_hdr = [0u8; 10];
        if file.read_exact(&mut frame_hdr).is_err() {
            break;
        }
        let id = &frame_hdr[0..4];
        if id == [0, 0, 0, 0] {
            break; // Padding reached.
        }
        if id == b"SYLT" {
            return true;
        }
        let frame_size = if version == 4 {
            ((frame_hdr[4] as u64 & 0x7F) << 21)
                | ((frame_hdr[5] as u64 & 0x7F) << 14)
                | ((frame_hdr[6] as u64 & 0x7F) << 7)
                | (frame_hdr[7] as u64 & 0x7F)
        } else {
            u32::from_be_bytes([frame_hdr[4], frame_hdr[5], frame_hdr[6], frame_hdr[7]]) as u64
        };
        pos = pos.saturating_add(10).saturating_add(frame_size);
        if pos > end || file.seek(SeekFrom::Start(pos)).is_err() {
            break;
        }
    }
    false
}

/// Extracts lyrics from audio metadata tags without loading cover art or modifying disk files.
///
/// Deterministic precedence when multiple tags/keys exist:
/// 1. Primary tag `ItemKey::Lyrics` (`LYRICS` / `©lyr` / APE `Lyrics`)
/// 2. Primary tag `ItemKey::UnsyncLyrics` (`USLT` / `UNSYNCEDLYRICS` / `©lyr`)
/// 3. Remaining tags sorted by `(tag_type_rank, tag_type_label)` checking `Lyrics` then `UnsyncLyrics`
pub fn extract_embedded_lyrics(path: &Path) -> EmbeddedLyricsResult {
    if !path.exists() || !path.is_file() {
        return EmbeddedLyricsResult::FileUnavailable(
            "Audio file does not exist or is not accessible.".to_string(),
        );
    }

    let parse_opts = ParseOptions::new()
        .read_cover_art(false)
        .read_properties(false);
    let tagged = match LoftyProbe::open(path)
        .and_then(|p| Ok(p.options(parse_opts).guess_file_type()?))
        .and_then(|p| p.read())
    {
        Ok(t) => t,
        Err(err) => {
            return EmbeddedLyricsResult::Unsupported {
                raw_text: None,
                reason: format!("Could not read audio tags for lyrics extraction: {err}"),
                tag_type: None,
            };
        }
    };

    let primary_type = tagged.primary_tag().map(Tag::tag_type);
    let mut ordered_tags: Vec<&Tag> = tagged.tags().iter().collect();
    ordered_tags.sort_by_key(|t| {
        let is_primary = Some(t.tag_type()) == primary_type;
        (
            if is_primary { 0u8 } else { 1u8 },
            tag_type_rank(t.tag_type()),
            tag_type_label(t.tag_type()),
        )
    });

    // Prefer text `Lyrics` key first across ordered tags, then `UnsyncLyrics`.
    let mut selected: Option<(TagType, &'static str, String)> = None;
    for key in [ItemKey::Lyrics, ItemKey::UnsyncLyrics] {
        let key_name = match key {
            ItemKey::Lyrics => "lyrics",
            _ => "unsync_lyrics",
        };
        for tag in &ordered_tags {
            if let Some(raw) = first_non_empty_item(tag, key) {
                selected = Some((tag.tag_type(), key_name, raw));
                break;
            }
        }
        if selected.is_some() {
            break;
        }
    }

    let Some((tag_type, key_name, raw_text)) = selected else {
        if file_contains_id3v2_sylt(path) {
            return EmbeddedLyricsResult::Unsupported {
                raw_text: None,
                reason: "Binary ID3v2 SYLT synchronized lyrics frame is not supported yet."
                    .to_string(),
                tag_type: Some(TagType::Id3v2),
            };
        }
        return EmbeddedLyricsResult::NotPresent;
    };

    if raw_text.len() > MAX_RAW_LYRICS_BYTES {
        return EmbeddedLyricsResult::Unsupported {
            raw_text: None,
            reason: "Embedded lyrics tag exceeds the 1 MiB safety limit.".to_string(),
            tag_type: Some(tag_type),
        };
    }

    match parse_lyrics_auto(&raw_text, None) {
        Ok(document) => EmbeddedLyricsResult::Found {
            raw_text,
            document,
            tag_type,
            item_key: format!("{}:{key_name}", tag_type_label(tag_type)),
        },
        Err(LyricsParseError::EmptyContent) => EmbeddedLyricsResult::NotPresent,
        Err(err) => EmbeddedLyricsResult::Unsupported {
            raw_text: Some(raw_text),
            reason: err.to_string(),
            tag_type: Some(tag_type),
        },
    }
}

/// Helper mapping an `EmbeddedLyricsResult` status cleanly without ever inventing instrumental status.
pub fn embedded_status_hint(
    result: &EmbeddedLyricsResult,
) -> (
    LyricsStatus,
    Option<LyricsFormat>,
    LyricsSourceKind,
    LyricsMetadata,
) {
    match result {
        EmbeddedLyricsResult::Found { document, .. } => (
            LyricsStatus::Available,
            Some(document.format),
            LyricsSourceKind::Embedded,
            document.metadata.clone(),
        ),
        EmbeddedLyricsResult::Unsupported { .. } => (
            LyricsStatus::UnsupportedFormat,
            None,
            LyricsSourceKind::Embedded,
            LyricsMetadata::default(),
        ),
        EmbeddedLyricsResult::NotPresent | EmbeddedLyricsResult::FileUnavailable(_) => (
            LyricsStatus::Unavailable,
            None,
            LyricsSourceKind::Embedded,
            LyricsMetadata::default(),
        ),
    }
}
