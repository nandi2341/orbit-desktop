use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe as LoftyProbe;
use lofty::tag::Accessor;
use sha2::{Digest, Sha256};

use crate::audio::{AudioFormatKind, TrackDecoder};
use crate::error::{AppError, AppResult};
use crate::music_models::{MusicFileStatus, MusicFormatStatus};

const CANDIDATE_EXTENSIONS: &[&str] = &[
    "mp3", "wav", "flac", "m4a", "aac", "alac", "ogg", "opus", "wma",
];

const IGNORED_TEMP_EXTENSIONS: &[&str] =
    &["tmp", "part", "crdownload", "partial", "bak", "swp", "lock"];

const IGNORED_FILENAMES: &[&str] = &["thumbs.db", "desktop.ini", ".ds_store", "ehthumbs.db"];

/// Returns `true` if the path looks like a candidate audio file and NOT a temp/system file.
pub fn is_candidate_audio_file(path: &Path) -> bool {
    let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let lower_name = file_name.to_lowercase();
    if IGNORED_FILENAMES.contains(&lower_name.as_str()) || lower_name.starts_with("~$") {
        return false;
    }

    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let lower_ext = ext.to_lowercase();
    if IGNORED_TEMP_EXTENSIONS.contains(&lower_ext.as_str()) {
        return false;
    }

    CANDIDATE_EXTENSIONS.contains(&lower_ext.as_str())
}

pub fn file_mtime_ms(meta: &std::fs::Metadata) -> Option<i64> {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
}

#[derive(Debug, Clone)]
pub struct ProbedAudioFile {
    pub title: String,
    pub artist_name: String,
    pub album_title: String,
    pub album_artist: Option<String>,
    pub genre: Option<String>,
    pub track_number: Option<i64>,
    pub disc_number: Option<i64>,
    pub year: Option<i64>,
    pub duration_ms: Option<i64>,
    pub format_container: Option<String>,
    pub codec: Option<String>,
    pub sample_rate_hz: Option<i64>,
    pub channels: Option<i64>,
    pub bitrate_kbps: Option<i64>,
    pub format_status: MusicFormatStatus,
    pub file_status: MusicFileStatus,
    pub last_error: Option<String>,
}

/// Verifies a file's size and modification timestamp stay identical across two checks
/// and that it can be opened reliably before indexing (prevents reading half-copied files).
pub fn wait_for_stable_file(
    path: &Path,
    interval: Duration,
    max_checks: u32,
) -> AppResult<(u64, Option<i64>)> {
    let attempts = max_checks.max(1);
    let mut prev_meta = std::fs::metadata(path).map_err(|err| {
        if err.kind() == std::io::ErrorKind::PermissionDenied {
            AppError::file_unavailable("MusicFile", "Permission denied while reading audio file.")
        } else {
            AppError::file_unavailable("MusicFile", "Audio file became unavailable during scan.")
        }
    })?;
    let mut prev_size = prev_meta.len();
    let mut prev_mtime = file_mtime_ms(&prev_meta);

    if attempts == 1 {
        let _ = File::open(path).map_err(|_| {
            AppError::file_unavailable("MusicFile", "Audio file could not be opened for reading.")
        })?;
        return Ok((prev_size, prev_mtime));
    }

    for _ in 1..attempts {
        if !interval.is_zero() {
            thread::sleep(interval);
        }
        prev_meta = std::fs::metadata(path).map_err(|err| {
            if err.kind() == std::io::ErrorKind::PermissionDenied {
                AppError::file_unavailable(
                    "MusicFile",
                    "Permission denied while waiting for audio file stability.",
                )
            } else {
                AppError::file_unavailable(
                    "MusicFile",
                    "Audio file disappeared while waiting for stability.",
                )
            }
        })?;
        let cur_size = prev_meta.len();
        let cur_mtime = file_mtime_ms(&prev_meta);
        if cur_size == prev_size && cur_mtime == prev_mtime {
            // Confirm readable open handle.
            File::open(path).map_err(|err| {
                if err.kind() == std::io::ErrorKind::PermissionDenied {
                    AppError::file_unavailable("MusicFile", "Permission denied opening audio file.")
                } else {
                    AppError::file_unavailable("MusicFile", "Audio file is locked or unreadable.")
                }
            })?;
            return Ok((cur_size, cur_mtime));
        }
        prev_size = cur_size;
        prev_mtime = cur_mtime;
    }

    Err(AppError::file_unavailable(
        "MusicFile",
        "Audio file is still changing and was deferred to the next scan.",
    ))
}

/// Computes SHA-256 of a file using a bounded 8 KB streaming buffer (zero full-file RAM load).
/// Called selectively ONLY for duplicate candidates — never on every scan!
pub fn compute_file_sha256(path: &Path) -> AppResult<String> {
    let mut file = File::open(path).map_err(|_| {
        AppError::file_unavailable("MusicFile", "Could not open file for SHA-256 verification.")
    })?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 8192];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|_| AppError::storage("Failed reading file during SHA-256 verification."))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    Ok(hex)
}

/// Content-first audio inspection:
/// 1. Uses `symphonia` (`TrackDecoder::open`) for actual container/codec validity & format status.
/// 2. Uses `lofty` with `guess_file_type()` for lightweight read-only tag extraction
///    (preserving readable metadata even when playback is unsupported).
/// 3. Falls back to filename stem if title tag is absent.
pub fn probe_audio_file(path: &Path) -> ProbedAudioFile {
    let fallback_title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Untitled Track")
        .to_string();

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase());

    // Step 1: Read-only tag extraction via content-sniffing Lofty (never trusts extension alone).
    let mut title = fallback_title;
    let mut artist_name = String::new();
    let mut album_title = String::new();
    let mut album_artist = None;
    let mut genre = None;
    let mut track_number = None;
    let mut disc_number = None;
    let mut year = None;
    let mut duration_ms = None;
    let mut bitrate_kbps = None;
    let mut sample_rate_hz = None;
    let mut channels = None;

    if let Ok(tagged) = LoftyProbe::open(path)
        .and_then(|p| Ok(p.guess_file_type()?))
        .and_then(|p| p.read())
    {
        let props = tagged.properties();
        let dur = props.duration().as_millis() as i64;
        if dur > 0 {
            duration_ms = Some(dur);
        }
        bitrate_kbps = props.audio_bitrate().map(|b| b as i64);
        sample_rate_hz = props.sample_rate().map(|s| s as i64);
        channels = props.channels().map(|c| c as i64);

        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            if let Some(t) = tag
                .title()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            {
                title = t;
            }
            if let Some(a) = tag.artist().map(|s| s.trim().to_string()) {
                artist_name = a;
            }
            if let Some(al) = tag.album().map(|s| s.trim().to_string()) {
                album_title = al;
            }
            if let Some(g) = tag
                .genre()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
            {
                genre = Some(g);
            }
            track_number = tag.track().map(|n| n as i64);
            disc_number = tag.disk().map(|n| n as i64);
            year = tag
                .date()
                .map(|d| d.year as i64)
                .filter(|y| (1000..=9999).contains(y));
            album_artist = tag
                .get_string(lofty::tag::ItemKey::AlbumArtist)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
        }
    }

    // Step 2: Content-based codec/container verification via M.3 Symphonia decoder.
    match TrackDecoder::open(path) {
        Ok(dec) => {
            let info = dec.info();
            let dur = duration_ms.or_else(|| info.duration_ms.map(|d| d as i64));
            ProbedAudioFile {
                title,
                artist_name,
                album_title,
                album_artist,
                genre,
                track_number,
                disc_number,
                year,
                duration_ms: dur,
                format_container: Some(info.container.clone()),
                codec: Some(info.format.as_str().to_string()),
                sample_rate_hz: Some(info.sample_rate_hz as i64),
                channels: Some(info.channels as i64),
                bitrate_kbps,
                format_status: MusicFormatStatus::Supported,
                file_status: MusicFileStatus::Ready,
                last_error: None,
            }
        }
        Err(err) => {
            let is_wma = ext.as_deref() == Some("wma") || is_asf_magic(path);
            let (file_status, format_container, codec) = if is_wma {
                (
                    MusicFileStatus::Unsupported,
                    Some("asf".to_string()),
                    Some("wma".to_string()),
                )
            } else if err.code == crate::error::ErrorCode::FileUnavailable {
                (MusicFileStatus::Unavailable, ext.clone(), None)
            } else {
                // Non-WMA unreadable/truncated file -> mark Corrupted (never crashes scan).
                (MusicFileStatus::Corrupted, ext.clone(), None)
            };

            let _ = AudioFormatKind::Unsupported;
            ProbedAudioFile {
                title,
                artist_name,
                album_title,
                album_artist,
                genre,
                track_number,
                disc_number,
                year,
                duration_ms,
                format_container,
                codec,
                sample_rate_hz,
                channels,
                bitrate_kbps,
                format_status: MusicFormatStatus::Unsupported,
                file_status,
                last_error: Some(err.message),
            }
        }
    }
}

/// Checks ASF/WMA container magic header (`30 26 B2 75 8E 66 CF 11`) by content bytes.
fn is_asf_magic(path: &Path) -> bool {
    const ASF_GUID: [u8; 8] = [0x30, 0x26, 0xB2, 0x75, 0x8E, 0x66, 0xCF, 0x11];
    let Ok(mut f) = File::open(path) else {
        return false;
    };
    let mut header = [0u8; 8];
    f.read_exact(&mut header).is_ok() && header == ASF_GUID
}

#[allow(dead_code)]
pub fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}
