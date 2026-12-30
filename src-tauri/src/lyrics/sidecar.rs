use std::fs;
use std::path::{Path, PathBuf};

use crate::lyrics::models::MAX_RAW_LYRICS_BYTES;
use crate::lyrics::parser::{parse_lyrics_auto, LyricsParseError, ParsedLyricsDocument};

pub const SUPPORTED_SIDECAR_EXTENSIONS: &[&str] = &["lrc", "ttml", "txt"];

/// Result of discovering or loading a local lyrics file from disk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LocalFileLyricsResult {
    Found {
        path: PathBuf,
        raw_text: String,
        document: ParsedLyricsDocument,
    },
    Unsupported {
        path: PathBuf,
        reason: String,
    },
    NotFound,
    IoError {
        path: PathBuf,
        reason: String,
    },
}

fn extension_rank(ext_lower: &str) -> Option<u8> {
    match ext_lower {
        "lrc" => Some(0),
        "ttml" => Some(1),
        "txt" => Some(2),
        _ => None,
    }
}

/// Discovers a matching sidecar lyrics file strictly inside the audio file's parent directory.
///
/// Rules:
/// - Exact Unicode file-stem match (`<audio_stem>.<ext>`).
/// - Case-insensitive extension matching (`.lrc`, `.ttml`, `.txt`).
/// - Deterministic precedence when multiple candidates match: `.lrc` > `.ttml` > `.txt`,
///   tie-breaking lexicographically by filename.
/// - No recursive scanning, no unrelated directories, skips non-files.
pub fn find_matching_sidecar(audio_path: &Path) -> Option<PathBuf> {
    let parent = audio_path.parent()?;
    let target_stem = audio_path.file_stem()?.to_string_lossy().to_string();
    if target_stem.is_empty() {
        return None;
    }

    let entries = fs::read_dir(parent).ok()?;
    let mut candidates: Vec<(u8, String, PathBuf)> = Vec::new();

    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let path = entry.path();
        let Some(stem) = path.file_stem() else {
            continue;
        };
        if stem.to_string_lossy() != target_stem {
            continue;
        }
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        let ext_lower = ext.to_ascii_lowercase();
        let Some(rank) = extension_rank(&ext_lower) else {
            continue;
        };
        let file_name = entry.file_name().to_string_lossy().to_string();
        candidates.push((rank, file_name, path));
    }

    candidates.sort_by(|a, b| (a.0, &a.1).cmp(&(b.0, &b.1)));
    candidates.into_iter().next().map(|(_, _, path)| path)
}

/// Loads and parses a specific local lyrics file (user-selected or matched sidecar).
/// Enforces extension allowlist, regular-file check, 1 MiB cap prior to reading, and UTF-8 safety.
pub fn load_lyrics_file(path: &Path) -> LocalFileLyricsResult {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return LocalFileLyricsResult::Unsupported {
            path: path.to_path_buf(),
            reason: "Lyrics file must have a .lrc, .ttml, or .txt extension.".to_string(),
        };
    };
    let ext_lower = ext.to_ascii_lowercase();
    if extension_rank(&ext_lower).is_none() {
        return LocalFileLyricsResult::Unsupported {
            path: path.to_path_buf(),
            reason: format!(
                "Unsupported lyrics file extension '.{ext}' (supported: .lrc, .ttml, .txt)."
            ),
        };
    }

    let meta = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return LocalFileLyricsResult::NotFound;
        }
        Err(err) => {
            return LocalFileLyricsResult::IoError {
                path: path.to_path_buf(),
                reason: format!("Could not access lyrics file: {err}"),
            };
        }
    };

    if !meta.file_type().is_file() {
        return LocalFileLyricsResult::Unsupported {
            path: path.to_path_buf(),
            reason: "Selected path is not a regular local file.".to_string(),
        };
    }

    if meta.len() > MAX_RAW_LYRICS_BYTES as u64 {
        return LocalFileLyricsResult::Unsupported {
            path: path.to_path_buf(),
            reason: format!(
                "Lyrics file exceeds the 1 MiB safety limit ({} bytes).",
                meta.len()
            ),
        };
    }

    let bytes = match fs::read(path) {
        Ok(b) => b,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return LocalFileLyricsResult::NotFound;
        }
        Err(err) => {
            return LocalFileLyricsResult::IoError {
                path: path.to_path_buf(),
                reason: format!("Could not read lyrics file: {err}"),
            };
        }
    };

    if bytes.len() > MAX_RAW_LYRICS_BYTES {
        return LocalFileLyricsResult::Unsupported {
            path: path.to_path_buf(),
            reason: "Lyrics file exceeds the 1 MiB safety limit.".to_string(),
        };
    }

    let raw_text = match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(_) => {
            return LocalFileLyricsResult::Unsupported {
                path: path.to_path_buf(),
                reason: "Lyrics file is not valid UTF-8 text.".to_string(),
            };
        }
    };

    match parse_lyrics_auto(&raw_text, Some(&ext_lower)) {
        Ok(document) => LocalFileLyricsResult::Found {
            path: path.to_path_buf(),
            raw_text,
            document,
        },
        Err(LyricsParseError::EmptyContent) => LocalFileLyricsResult::Unsupported {
            path: path.to_path_buf(),
            reason: "Lyrics file is empty.".to_string(),
        },
        Err(err) => LocalFileLyricsResult::Unsupported {
            path: path.to_path_buf(),
            reason: err.to_string(),
        },
    }
}

/// Discovers and loads the highest-precedence sidecar lyrics file matching `audio_path`.
pub fn load_sidecar_for_audio(audio_path: &Path) -> LocalFileLyricsResult {
    let Some(sidecar_path) = find_matching_sidecar(audio_path) else {
        return LocalFileLyricsResult::NotFound;
    };
    load_lyrics_file(&sidecar_path)
}
