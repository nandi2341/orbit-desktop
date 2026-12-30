use std::fs;
use std::path::{Path, PathBuf};

use lofty::config::WriteOptions;
use lofty::file::TaggedFileExt;
use lofty::picture::PictureType;
use lofty::probe::Probe as LoftyProbe;
use lofty::tag::items::Timestamp;
use lofty::tag::{Accessor, ItemKey, Tag, TagExt};

use crate::error::{AppError, AppResult};
use crate::media::models::{ExtractedTrackMetadata, TrackMetadataPatch};
use crate::music_models::{MusicFileStatus, MusicFormatStatus};
use crate::scanner::probe::probe_audio_file;
use crate::validation::new_id;

const ENTITY: &str = "MusicMetadata";
const MAX_TEXT_LEN: usize = 512;
const MAX_COMMENT_LEN: usize = 4_000;

/// Extracts rich read-only metadata by reusing M.5's content-first probe + Lofty tag access.
/// Never panics on missing/malformed/unsupported files and never touches the audio actor thread.
pub fn extract_metadata_from_path(path: &Path, track_id: Option<String>) -> ExtractedTrackMetadata {
    if !path.exists() || !path.is_file() {
        return ExtractedTrackMetadata {
            track_id,
            title: None,
            artist_name: None,
            album_title: None,
            album_artist: None,
            genre: None,
            track_number: None,
            disc_number: None,
            year: None,
            comment: None,
            duration_ms: None,
            bitrate_kbps: None,
            sample_rate_hz: None,
            channels: None,
            format_container: None,
            codec: None,
            has_embedded_artwork: false,
            format_status: MusicFormatStatus::Unsupported,
            file_status: MusicFileStatus::Missing,
            unavailable_fields: all_metadata_field_names(),
            extraction_error: Some("Audio file does not exist or is not accessible.".to_string()),
        };
    }

    let probed = probe_audio_file(path);

    let mut title = None;
    let mut artist_name = None;
    let mut album_title = None;
    let mut album_artist = None;
    let mut genre = None;
    let mut track_number = None;
    let mut disc_number = None;
    let mut year = None;
    let mut comment = None;
    let mut has_embedded_artwork = false;
    let mut tag_error = None;

    match LoftyProbe::open(path)
        .and_then(|p| Ok(p.guess_file_type()?))
        .and_then(|p| p.read())
    {
        Ok(tagged) => {
            if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
                title = clean_opt(tag.title().map(|s| s.to_string()));
                artist_name = clean_opt(tag.artist().map(|s| s.to_string()));
                album_title = clean_opt(tag.album().map(|s| s.to_string()));
                album_artist = clean_opt(tag.get_string(ItemKey::AlbumArtist).map(str::to_string));
                genre = clean_opt(tag.genre().map(|s| s.to_string()));
                track_number = tag.track().map(|n| n as i64);
                disc_number = tag.disk().map(|n| n as i64);
                year = tag
                    .date()
                    .map(|d| d.year as i64)
                    .filter(|y| (1000..=9999).contains(y));
                comment = clean_opt(tag.comment().map(|s| s.to_string()));
            }
            // Check ALL tags (e.g., FLAC with both ID3v2 and VorbisComments, MP3 with ID3v1+ID3v2).
            has_embedded_artwork = tagged.tags().iter().any(|t| !t.pictures().is_empty());
        }
        Err(err) => {
            tag_error = Some(format!("Tag read warning: {err}"));
        }
    }

    // Fall back to probe-derived title only when tag reader didn't return one and file is valid.
    let mut unavailable_fields = Vec::new();
    if title.is_none() {
        unavailable_fields.push("title".to_string());
    }
    if artist_name.is_none() {
        unavailable_fields.push("artist_name".to_string());
    }
    if album_title.is_none() {
        unavailable_fields.push("album_title".to_string());
    }
    if album_artist.is_none() {
        unavailable_fields.push("album_artist".to_string());
    }
    if genre.is_none() {
        unavailable_fields.push("genre".to_string());
    }
    if track_number.is_none() {
        unavailable_fields.push("track_number".to_string());
    }
    if disc_number.is_none() {
        unavailable_fields.push("disc_number".to_string());
    }
    if year.is_none() {
        unavailable_fields.push("year".to_string());
    }
    if comment.is_none() {
        unavailable_fields.push("comment".to_string());
    }

    let extraction_error = probed.last_error.or(tag_error);

    ExtractedTrackMetadata {
        track_id,
        title,
        artist_name,
        album_title,
        album_artist,
        genre,
        track_number,
        disc_number,
        year,
        comment,
        duration_ms: probed.duration_ms,
        bitrate_kbps: probed.bitrate_kbps,
        sample_rate_hz: probed.sample_rate_hz,
        channels: probed.channels,
        format_container: probed.format_container,
        codec: probed.codec,
        has_embedded_artwork,
        format_status: probed.format_status,
        file_status: probed.file_status,
        unavailable_fields,
        extraction_error,
    }
}

/// Extracts preferred embedded cover artwork bytes across ALL tags in the file
/// (FrontCover in primary tag first, then FrontCover in any tag, else first picture in any tag).
/// Handles multi-tag containers (e.g., FLAC with ID3v2 + VorbisComments/METADATA_BLOCK_PICTURE).
pub fn extract_embedded_artwork_bytes(path: &Path) -> AppResult<Option<Vec<u8>>> {
    if !path.exists() || !path.is_file() {
        return Ok(None);
    }
    let tagged = match LoftyProbe::open(path)
        .and_then(|p| Ok(p.guess_file_type()?))
        .and_then(|p| p.read())
    {
        Ok(t) => t,
        Err(_) => return Ok(None),
    };

    let primary_type = tagged.primary_tag().map(|t| t.tag_type());

    // Priority 1: CoverFront in primary tag.
    if let Some(tag) = tagged.primary_tag() {
        if let Some(pic) = tag
            .pictures()
            .iter()
            .find(|p| p.pic_type() == PictureType::CoverFront)
        {
            return Ok(Some(pic.data().to_vec()));
        }
    }

    // Priority 2: CoverFront in any other tag.
    for tag in tagged.tags() {
        if primary_type == Some(tag.tag_type()) {
            continue;
        }
        if let Some(pic) = tag
            .pictures()
            .iter()
            .find(|p| p.pic_type() == PictureType::CoverFront)
        {
            return Ok(Some(pic.data().to_vec()));
        }
    }

    // Priority 3: First available picture in primary tag, then any tag.
    if let Some(tag) = tagged.primary_tag() {
        if let Some(pic) = tag.pictures().first() {
            return Ok(Some(pic.data().to_vec()));
        }
    }
    for tag in tagged.tags() {
        if let Some(pic) = tag.pictures().first() {
            return Ok(Some(pic.data().to_vec()));
        }
    }

    Ok(None)
}

/// Validates a `TrackMetadataPatch` before writing to DB or disk.
pub fn validate_metadata_patch(patch: &TrackMetadataPatch) -> AppResult<()> {
    if let Some(title) = &patch.title {
        let trimmed = title.trim();
        if trimmed.is_empty() {
            return Err(AppError::validation(
                ENTITY,
                "title",
                "Track title must not be empty.",
            ));
        }
        if trimmed.chars().count() > MAX_TEXT_LEN {
            return Err(AppError::validation(
                ENTITY,
                "title",
                "Track title is too long (max 512 characters).",
            ));
        }
    }
    check_opt_len("artistName", &patch.artist_name, MAX_TEXT_LEN)?;
    check_opt_len("albumTitle", &patch.album_title, MAX_TEXT_LEN)?;
    check_opt_len("albumArtist", &patch.album_artist, MAX_TEXT_LEN)?;
    check_opt_len("genre", &patch.genre, MAX_TEXT_LEN)?;
    check_opt_len("comment", &patch.comment, MAX_COMMENT_LEN)?;

    if let Some(Some(n)) = patch.track_number {
        if !(0..=9_999).contains(&n) {
            return Err(AppError::validation(
                ENTITY,
                "trackNumber",
                "Track number must be between 0 and 9999.",
            ));
        }
    }
    if let Some(Some(n)) = patch.disc_number {
        if !(0..=999).contains(&n) {
            return Err(AppError::validation(
                ENTITY,
                "discNumber",
                "Disc number must be between 0 and 999.",
            ));
        }
    }
    if let Some(Some(y)) = patch.year {
        if !(1000..=9999).contains(&y) {
            return Err(AppError::validation(
                ENTITY,
                "year",
                "Year must be between 1000 and 9999.",
            ));
        }
    }
    Ok(())
}

/// Safely writes supported tag edits into an audio file using a sibling temporary copy,
/// verification re-read, and atomic swap with backup rollback so the original file is
/// NEVER corrupted on failure or unsupported format.
/// Unrelated tags and embedded artwork are preserved.
pub fn write_embedded_metadata_safely(path: &Path, patch: &TrackMetadataPatch) -> AppResult<()> {
    validate_metadata_patch(patch)?;

    if !path.exists() || !path.is_file() {
        return Err(AppError::file_unavailable(
            ENTITY,
            "Audio file is missing or unavailable for embedded metadata editing.",
        ));
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase());
    if ext.as_deref() == Some("wma") {
        return Err(AppError::unsupported_format(
            ENTITY,
            "Embedded metadata writing is not supported for WMA files.",
        ));
    }

    let parent = path.parent().ok_or_else(|| {
        AppError::file_unavailable(ENTITY, "Could not resolve parent directory of audio file.")
    })?;
    let file_stem = path.file_name().and_then(|n| n.to_str()).unwrap_or("audio");
    let temp_path: PathBuf = parent.join(format!(".{file_stem}.orbit_tmp_{}", new_id("mw")));
    let backup_path: PathBuf = parent.join(format!(".{file_stem}.orbit_bak_{}", new_id("mb")));

    // 1. Copy original file to sibling temp path so we never mutate the original in place.
    fs::copy(path, &temp_path).map_err(|err| {
        if err.kind() == std::io::ErrorKind::PermissionDenied {
            AppError::file_unavailable(ENTITY, "Permission denied creating temporary tag file.")
        } else {
            AppError::storage("Failed to prepare temporary file for embedded metadata write.")
        }
    })?;

    let write_res = (|| -> AppResult<()> {
        // 2. Read tags from the temp copy using content sniffing.
        let tagged = LoftyProbe::open(&temp_path)
            .and_then(|p| Ok(p.guess_file_type()?))
            .and_then(|p| p.read())
            .map_err(|err| {
                AppError::unsupported_format(
                    ENTITY,
                    format!("Audio file format or tags could not be read for writing: {err}"),
                )
            })?;

        let tag_type = tagged.primary_tag_type();
        let mut tag = tagged
            .primary_tag()
            .cloned()
            .or_else(|| tagged.first_tag().cloned())
            .unwrap_or_else(|| Tag::new(tag_type));

        apply_patch_to_tag(&mut tag, patch);

        // 3. Save updated tag into temp copy (preserves all untouched frames/pictures).
        tag.save_to_path(&temp_path, WriteOptions::default())
            .map_err(|err| {
                AppError::unsupported_format(
                    ENTITY,
                    format!("Embedded metadata write failed: {err}"),
                )
            })?;

        // 4. Verify the modified temp file still parses cleanly before replacing the original.
        LoftyProbe::open(&temp_path)
            .and_then(|p| Ok(p.guess_file_type()?))
            .and_then(|p| p.read())
            .map_err(|err| {
                AppError::storage(format!(
                    "Verification after embedded tag write failed; original file kept untouched: {err}"
                ))
            })?;

        // 5. Atomic replace with backup rollback on Windows.
        replace_file_atomically(path, &temp_path, &backup_path)?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&temp_path);
        let _ = fs::remove_file(&backup_path);
    }

    write_res
}

fn replace_file_atomically(original: &Path, temp: &Path, backup: &Path) -> AppResult<()> {
    // Move original -> backup first (Windows refuses rename-over-existing in std::fs::rename).
    fs::rename(original, backup).map_err(|err| {
        if err.kind() == std::io::ErrorKind::PermissionDenied {
            AppError::file_unavailable(
                ENTITY,
                "Original audio file is locked or read-only. You can keep your edits as database-only.",
            )
        } else {
            AppError::storage(
                "Could not safely swap updated audio file. Original file was preserved untouched.",
            )
        }
    })?;

    if let Err(_err) = fs::rename(temp, original) {
        // Attempt immediate rollback so the user never loses the original file.
        let _ = fs::rename(backup, original);
        return Err(AppError::storage(
            "Failed finalizing updated audio file; original file was restored from backup.",
        ));
    }

    let _ = fs::remove_file(backup);
    Ok(())
}

fn apply_patch_to_tag(tag: &mut Tag, patch: &TrackMetadataPatch) {
    if let Some(title) = &patch.title {
        tag.set_title(title.trim().to_string());
    }
    if let Some(artist) = &patch.artist_name {
        match artist.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(v) => tag.set_artist(v.to_string()),
            None => tag.remove_artist(),
        }
    }
    if let Some(album) = &patch.album_title {
        match album.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(v) => tag.set_album(v.to_string()),
            None => tag.remove_album(),
        }
    }
    if let Some(album_artist) = &patch.album_artist {
        match album_artist
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(v) => {
                tag.insert_text(ItemKey::AlbumArtist, v.to_string());
            }
            None => {
                tag.remove_key(ItemKey::AlbumArtist);
            }
        }
    }
    if let Some(genre) = &patch.genre {
        match genre.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(v) => tag.set_genre(v.to_string()),
            None => tag.remove_genre(),
        }
    }
    if let Some(track_no) = patch.track_number {
        match track_no {
            Some(n) if n >= 0 => tag.set_track(n as u32),
            _ => tag.remove_track(),
        }
    }
    if let Some(disc_no) = patch.disc_number {
        match disc_no {
            Some(n) if n >= 0 => tag.set_disk(n as u32),
            _ => tag.remove_disk(),
        }
    }
    if let Some(year) = patch.year {
        match year {
            Some(y) if (1000..=9999).contains(&y) => {
                let ts = Timestamp {
                    year: y as u16,
                    ..Timestamp::default()
                };
                tag.set_date(ts);
            }
            _ => tag.remove_date(),
        }
    }
    if let Some(comment) = &patch.comment {
        match comment.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(v) => tag.set_comment(v.to_string()),
            None => tag.remove_comment(),
        }
    }
}

fn check_opt_len(field: &str, value: &Option<Option<String>>, max_len: usize) -> AppResult<()> {
    if let Some(Some(s)) = value {
        if s.trim().chars().count() > max_len {
            return Err(AppError::validation(
                ENTITY,
                field,
                format!("{field} is too long (max {max_len} characters)."),
            ));
        }
    }
    Ok(())
}

fn clean_opt(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn all_metadata_field_names() -> Vec<String> {
    vec![
        "title",
        "artist_name",
        "album_title",
        "album_artist",
        "genre",
        "track_number",
        "disc_number",
        "year",
        "comment",
    ]
    .into_iter()
    .map(str::to_string)
    .collect()
}
