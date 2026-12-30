use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Instant;

use crate::lyrics::http::CancellationToken;
use crate::youtube::http::{download_https_stream_to_file, DEFAULT_CONNECT_TIMEOUT_SECS};
use crate::youtube::models::{
    validate_video_id, ResolvedAudioStream, StreamCacheStats, YouTubeError, YouTubeErrorCode,
    YouTubeResult,
};

pub const DEFAULT_MAX_STREAM_CACHE_BYTES: u64 = 150 * 1024 * 1024; // 150 MiB total cap
pub const DEFAULT_MAX_TRACK_BYTES: u64 = 30 * 1024 * 1024; // 30 MiB per track cap
pub const DEFAULT_DOWNLOAD_TIMEOUT_SECS: u32 = 45;

#[derive(Debug, Clone)]
struct CachedFileEntry {
    path: PathBuf,
    size_bytes: u64,
    last_used: Instant,
}

/// Bounded temporary stream cache storing downloaded audio streams strictly as
/// disposable local temp files (never in SQLite). Supports LRU eviction and auto-cleanup.
pub struct StreamFileCache {
    dir: PathBuf,
    max_cache_bytes: u64,
    max_track_bytes: u64,
    auto_cleanup_on_drop: bool,
    entries: Mutex<HashMap<String, CachedFileEntry>>,
}

impl StreamFileCache {
    pub fn new(dir: PathBuf, max_cache_bytes: u64, max_track_bytes: u64) -> YouTubeResult<Self> {
        fs::create_dir_all(&dir).map_err(|err| {
            YouTubeError::with_details(
                YouTubeErrorCode::IoError,
                "Could not initialize temporary stream cache directory.",
                err.to_string(),
            )
        })?;
        // Remove any leftover temp files from a prior session/crash.
        cleanup_cache_dir(&dir);

        Ok(Self {
            dir,
            max_cache_bytes: max_cache_bytes.max(1024 * 1024),
            max_track_bytes: max_track_bytes.max(1024 * 1024),
            auto_cleanup_on_drop: true,
            entries: Mutex::new(HashMap::new()),
        })
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn stats(&self) -> StreamCacheStats {
        let Ok(guard) = self.entries.lock() else {
            return StreamCacheStats {
                entry_count: 0,
                total_bytes: 0,
                max_bytes: self.max_cache_bytes,
            };
        };
        let total_bytes = guard.values().map(|e| e.size_bytes).sum();
        StreamCacheStats {
            entry_count: guard.len(),
            total_bytes,
            max_bytes: self.max_cache_bytes,
        }
    }

    /// Returns a cached temp file path if present on disk, otherwise downloads the stream
    /// into a `.part` file, validates non-empty bounded size, renames atomically, and evicts LRU entries.
    pub fn get_or_download(
        &self,
        stream: &ResolvedAudioStream,
        token: &CancellationToken,
    ) -> YouTubeResult<(PathBuf, u64, bool)> {
        let video_id = validate_video_id(&stream.video_id)?;

        // Fast hit check.
        if let Ok(mut guard) = self.entries.lock() {
            if let Some(entry) = guard.get_mut(&video_id) {
                if entry.path.is_file() {
                    entry.last_used = Instant::now();
                    return Ok((entry.path.clone(), entry.size_bytes, true));
                }
                guard.remove(&video_id);
            }
        }

        if let Some(len) = stream.content_length_bytes {
            if len > self.max_track_bytes {
                return Err(YouTubeError::new(
                    YouTubeErrorCode::StreamTooLarge,
                    "Audio stream content length exceeds maximum cache file size.",
                ));
            }
        }

        let safe_ext = sanitize_ext(&stream.ext);
        let final_path = self.dir.join(format!("{video_id}.{safe_ext}"));
        let part_path = self.dir.join(format!("{video_id}.{safe_ext}.part"));

        let downloaded_bytes = download_https_stream_to_file(
            &stream.url,
            &part_path,
            stream.content_length_bytes,
            self.max_track_bytes,
            DEFAULT_CONNECT_TIMEOUT_SECS,
            DEFAULT_DOWNLOAD_TIMEOUT_SECS,
            token,
        )?;

        if final_path.exists() {
            let _ = fs::remove_file(&final_path);
        }
        fs::rename(&part_path, &final_path).map_err(|err| {
            let _ = fs::remove_file(&part_path);
            YouTubeError::with_details(
                YouTubeErrorCode::IoError,
                "Failed finalizing downloaded stream cache file.",
                err.to_string(),
            )
        })?;

        if let Ok(mut guard) = self.entries.lock() {
            // Evict least-recently-used files until total cache fits under max_cache_bytes.
            let mut total: u64 = guard.values().map(|e| e.size_bytes).sum();
            while total.saturating_add(downloaded_bytes) > self.max_cache_bytes {
                let Some(lru_key) = guard
                    .iter()
                    .min_by_key(|(_, e)| e.last_used)
                    .map(|(k, _)| k.clone())
                else {
                    break;
                };
                if let Some(removed) = guard.remove(&lru_key) {
                    total = total.saturating_sub(removed.size_bytes);
                    let _ = fs::remove_file(&removed.path);
                }
            }

            guard.insert(
                video_id,
                CachedFileEntry {
                    path: final_path.clone(),
                    size_bytes: downloaded_bytes,
                    last_used: Instant::now(),
                },
            );
        }

        Ok((final_path, downloaded_bytes, false))
    }

    pub fn cleanup_all(&self) {
        if let Ok(mut guard) = self.entries.lock() {
            for (_, entry) in guard.drain() {
                let _ = fs::remove_file(&entry.path);
            }
        }
        cleanup_cache_dir(&self.dir);
    }
}

impl Drop for StreamFileCache {
    fn drop(&mut self) {
        if self.auto_cleanup_on_drop {
            self.cleanup_all();
        }
    }
}

fn sanitize_ext(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "webm" => "webm",
        "m4a" => "m4a",
        "mp4" => "mp4",
        "opus" => "opus",
        "ogg" => "ogg",
        "mp3" => "mp3",
        _ => "bin",
    }
}

fn cleanup_cache_dir(dir: &Path) {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    for entry in read_dir.flatten() {
        let path = entry.path();
        if path.is_file() {
            let _ = fs::remove_file(&path);
        }
    }
}
