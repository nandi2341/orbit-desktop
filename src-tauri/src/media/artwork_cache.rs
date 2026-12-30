use std::fs;
use std::path::{Path, PathBuf};

use crate::db::{media as media_db, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::media::image::validate_artwork_bytes;
use crate::media::models::{ArtworkCacheStats, ArtworkClearResult, ARTWORK_PROTOCOL_SCHEME};
use crate::music_models::{MusicArtworkCacheEntry, MusicArtworkMimeType, MusicArtworkSourceKind};
use crate::validation::new_id;

const ENTITY: &str = "MusicArtworkCache";

/// Strictly validates deterministic cache keys (`art_<64 lowercase hex>`).
/// Guarantees zero path traversal across IPC and custom URI protocol requests.
pub fn validate_artwork_cache_key(key: &str) -> AppResult<()> {
    let valid = key.len() == 68
        && key.starts_with("art_")
        && key
            .bytes()
            .skip(4)
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase());
    if !valid {
        return Err(AppError::validation(
            ENTITY,
            "cacheKey",
            "Invalid artwork cache key format.",
        ));
    }
    Ok(())
}

/// Builds the platform-appropriate custom-protocol URL for WebView delivery.
/// Tauri 2 on Windows (WebView2) and Android serves custom schemes under
/// `http://<scheme>.localhost/<path>` (unless `use_https_scheme(true)` is set),
/// while macOS/iOS/Linux serve `<scheme>://localhost/<path>`.
pub fn build_protocol_url(cache_key: &str) -> String {
    if cfg!(any(target_os = "windows", target_os = "android")) {
        format!("http://{ARTWORK_PROTOCOL_SCHEME}.localhost/{cache_key}")
    } else {
        format!("{ARTWORK_PROTOCOL_SCHEME}://localhost/{cache_key}")
    }
}

#[derive(Clone)]
pub struct ArtworkCache {
    db: AppDatabaseState,
    cache_root: PathBuf,
    max_bytes: u64,
}

impl ArtworkCache {
    pub fn new(db: AppDatabaseState, cache_root: PathBuf, max_bytes: u64) -> Self {
        Self {
            db,
            cache_root,
            max_bytes,
        }
    }

    pub fn max_bytes(&self) -> u64 {
        self.max_bytes
    }

    fn ensure_root_dir(&self) -> AppResult<PathBuf> {
        fs::create_dir_all(&self.cache_root)
            .map_err(|_| AppError::storage("Could not create artwork cache directory."))?;
        fs::canonicalize(&self.cache_root)
            .map_err(|_| AppError::storage("Could not resolve artwork cache directory."))
    }

    fn resolve_contained_path(&self, relative_path: &str) -> AppResult<PathBuf> {
        let root = self.ensure_root_dir()?;
        let normalized_rel = relative_path.replace('\\', "/");
        if normalized_rel.starts_with('/')
            || normalized_rel.contains(':')
            || normalized_rel
                .split('/')
                .any(|seg| seg.is_empty() || seg == "." || seg == "..")
        {
            return Err(AppError::validation(
                ENTITY,
                "relativePath",
                "Rejected unsafe artwork cache path.",
            ));
        }
        let candidate = root.join(normalized_rel);
        // If file exists, verify canonical path stays strictly within cache root.
        if candidate.exists() {
            let canon = fs::canonicalize(&candidate)
                .map_err(|_| AppError::storage("Failed resolving artwork cache file."))?;
            if !canon.starts_with(&root) || !canon.is_file() {
                return Err(AppError::validation(
                    ENTITY,
                    "relativePath",
                    "Artwork cache path escaped allowed root directory.",
                ));
            }
            return Ok(canon);
        }
        if !candidate.starts_with(&root) {
            return Err(AppError::validation(
                ENTITY,
                "relativePath",
                "Artwork cache path escaped allowed root directory.",
            ));
        }
        Ok(candidate)
    }

    /// Validates, deduplicates (by SHA-256), atomically stores image bytes inside the cache,
    /// updates LRU order, and evicts oldest entries when exceeding `max_bytes`.
    pub fn store_bytes(
        &self,
        raw_bytes: &[u8],
        source_kind: MusicArtworkSourceKind,
    ) -> AppResult<MusicArtworkCacheEntry> {
        let validated = validate_artwork_bytes(raw_bytes)?;
        let cache_key = format!("art_{}", validated.sha256);
        let rel_path = format!(
            "{}/{cache_key}.{}",
            &validated.sha256[..2],
            validated.extension
        );

        // Deduplicate: if same content hash is already cached and present on disk, just touch LRU!
        if let Some(existing) = self
            .db
            .database()?
            .with_conn(|conn| media_db::get_artwork_row(conn, &cache_key))?
        {
            if let Ok(path) = self.resolve_contained_path(&existing.entry.relative_path) {
                if path.exists() && path.is_file() {
                    let _ = self
                        .db
                        .database()?
                        .with_conn_mut(|conn| media_db::touch_artwork_lru(conn, &cache_key));
                    return Ok(self
                        .db
                        .database()?
                        .with_conn(|conn| media_db::get_artwork_row(conn, &cache_key))?
                        .map(|r| r.entry)
                        .unwrap_or(existing.entry));
                }
            }
        }

        let target_path = self.resolve_contained_path(&rel_path)?;
        if let Some(parent) = target_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|_| AppError::storage("Could not create artwork cache subdirectory."))?;
        }

        // Write atomically via temp file in same subdirectory.
        let tmp_path =
            target_path.with_extension(format!("{}.tmp_{}", validated.extension, new_id("aw")));
        fs::write(&tmp_path, raw_bytes)
            .map_err(|_| AppError::storage("Failed writing artwork cache file."))?;
        if let Err(_) = fs::rename(&tmp_path, &target_path) {
            let _ = fs::remove_file(&target_path);
            fs::rename(&tmp_path, &target_path).map_err(|_| {
                let _ = fs::remove_file(&tmp_path);
                AppError::storage("Failed finalizing artwork cache file.")
            })?;
        }

        let row = self.db.database()?.with_conn_mut(|conn| {
            media_db::upsert_artwork_row(
                conn,
                &cache_key,
                &rel_path,
                validated.mime_type,
                validated.byte_size as i64,
                validated.width_px as i64,
                validated.height_px as i64,
                source_kind,
                &validated.sha256,
            )
        })?;

        self.evict_to_limit()?;
        Ok(row.entry)
    }

    /// Reads and validates a cached artwork entry for UI/custom-URI delivery.
    /// Touches LRU on cache hit and cleans up stale DB rows if the cache file disappeared.
    pub fn read_entry(
        &self,
        cache_key: &str,
    ) -> AppResult<Option<(MusicArtworkCacheEntry, Vec<u8>)>> {
        if validate_artwork_cache_key(cache_key).is_err() {
            return Ok(None);
        }
        let Some(row) = self
            .db
            .database()?
            .with_conn(|conn| media_db::get_artwork_row(conn, cache_key))?
        else {
            return Ok(None);
        };

        let Ok(path) = self.resolve_contained_path(&row.entry.relative_path) else {
            let _ = self
                .db
                .database()?
                .with_conn_mut(|conn| media_db::delete_artwork_row(conn, cache_key));
            return Ok(None);
        };
        if !path.exists() || !path.is_file() {
            let _ = self
                .db
                .database()?
                .with_conn_mut(|conn| media_db::delete_artwork_row(conn, cache_key));
            return Ok(None);
        }

        let Ok(bytes) = fs::read(&path) else {
            return Ok(None);
        };
        let _ = self
            .db
            .database()?
            .with_conn_mut(|conn| media_db::touch_artwork_lru(conn, cache_key));
        Ok(Some((row.entry, bytes)))
    }

    /// Checks if a cache key exists both in SQLite and as a valid file inside cache root,
    /// touching LRU when valid or pruning the stale DB row when missing.
    pub fn get_live_entry(&self, cache_key: &str) -> AppResult<Option<MusicArtworkCacheEntry>> {
        if validate_artwork_cache_key(cache_key).is_err() {
            return Ok(None);
        }
        let Some(row) = self
            .db
            .database()?
            .with_conn(|conn| media_db::get_artwork_row(conn, cache_key))?
        else {
            return Ok(None);
        };
        let valid_file = self
            .resolve_contained_path(&row.entry.relative_path)
            .map(|p| p.exists() && p.is_file())
            .unwrap_or(false);
        if !valid_file {
            let _ = self
                .db
                .database()?
                .with_conn_mut(|conn| media_db::delete_artwork_row(conn, cache_key));
            return Ok(None);
        }
        let _ = self
            .db
            .database()?
            .with_conn_mut(|conn| media_db::touch_artwork_lru(conn, cache_key));
        Ok(Some(row.entry))
    }

    pub fn evict_to_limit(&self) -> AppResult<i64> {
        let mut total = self
            .db
            .database()?
            .with_conn(media_db::total_artwork_bytes)?;
        if total <= self.max_bytes {
            return Ok(0);
        }
        let entries = self
            .db
            .database()?
            .with_conn(media_db::list_all_artwork_rows)?;
        let pinned_playlist_keys = self
            .db
            .database()?
            .with_conn(media_db::list_pinned_playlist_artwork_keys)?;
        let mut evicted = 0_i64;
        for row in entries {
            if total <= self.max_bytes {
                break;
            }
            if pinned_playlist_keys.contains(&row.entry.cache_key) {
                continue;
            }
            if let Ok(path) = self.resolve_contained_path(&row.entry.relative_path) {
                let _ = fs::remove_file(&path);
            }
            self.db
                .database()?
                .with_conn_mut(|conn| media_db::delete_artwork_row(conn, &row.entry.cache_key))?;
            total = total.saturating_sub(row.entry.byte_size.max(0) as u64);
            evicted += 1;
        }
        Ok(evicted)
    }

    pub fn stats(
        &self,
        active_jobs: usize,
        max_concurrent_jobs: usize,
    ) -> AppResult<ArtworkCacheStats> {
        let rows = self
            .db
            .database()?
            .with_conn(media_db::list_all_artwork_rows)?;
        let mut total_bytes = 0_u64;
        let mut missing_file_count = 0_i64;
        for row in &rows {
            total_bytes = total_bytes.saturating_add(row.entry.byte_size.max(0) as u64);
            let exists = self
                .resolve_contained_path(&row.entry.relative_path)
                .map(|p| p.exists() && p.is_file())
                .unwrap_or(false);
            if !exists {
                missing_file_count += 1;
            }
        }
        Ok(ArtworkCacheStats {
            entry_count: rows.len() as i64,
            total_bytes,
            max_bytes: self.max_bytes,
            max_concurrent_jobs,
            active_jobs,
            missing_file_count,
        })
    }

    /// Removes all cached artwork files strictly inside `cache_root` and clears DB rows/references.
    /// Never deletes original audio files or embedded artwork!
    pub fn clear_all(&self) -> AppResult<ArtworkClearResult> {
        let rows = self
            .db
            .database()?
            .with_conn(media_db::list_all_artwork_rows)?;
        let pinned_playlist_keys = self
            .db
            .database()?
            .with_conn(media_db::list_pinned_playlist_artwork_keys)?;
        let mut removed_files = 0_i64;
        let mut freed_bytes = 0_u64;
        for row in rows {
            if pinned_playlist_keys.contains(&row.entry.cache_key) {
                continue;
            }
            if let Ok(path) = self.resolve_contained_path(&row.entry.relative_path) {
                if path.exists() && path.is_file() {
                    let len = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                    if fs::remove_file(&path).is_ok() {
                        removed_files += 1;
                        freed_bytes = freed_bytes.saturating_add(len);
                    }
                }
            }
        }
        let removed_entries = self
            .db
            .database()?
            .with_conn_mut(media_db::clear_all_artwork_rows)?;
        // Clean up any empty fanout subdirs safely.
        if let Ok(root) = self.ensure_root_dir() {
            clean_empty_subdirs(&root);
        }
        Ok(ArtworkClearResult {
            removed_entries,
            removed_files,
            freed_bytes,
        })
    }
}

fn clean_empty_subdirs(root: &Path) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            let _ = fs::remove_dir(&p); // only succeeds if empty
        }
    }
}

pub fn mime_to_header(mime: MusicArtworkMimeType) -> &'static str {
    mime.as_str()
}
