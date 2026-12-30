use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use walkdir::WalkDir;

use crate::db::{music, scanner, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::media::MediaMetadataService;
use crate::music_models::{MusicFileStatus, MusicFolderAvailability};
use crate::scanner::models::{
    AvailabilityRefreshSummary, DuplicateGroup, DuplicateMatchKind, FileAvailabilityInfo,
    ScanErrorEntry, ScanJobSnapshot, ScanJobStatus, ScanMode,
};
use crate::scanner::probe::{
    compute_file_sha256, file_mtime_ms, is_candidate_audio_file, probe_audio_file,
    wait_for_stable_file,
};
use crate::validation::{normalize_folder_or_file_path, now_utc_iso};

/// Architecture cap (Decision #87): maximum 2 concurrent background scan jobs.
pub const MAX_CONCURRENT_SCANS: usize = 2;

const MAX_STORED_ERRORS: usize = 50;
const PROGRESS_EMIT_INTERVAL: i64 = 10;

pub type ScanProgressCallback = Arc<dyn Fn(ScanJobSnapshot) + Send + Sync>;

#[derive(Debug, Clone, Copy)]
pub struct StabilityConfig {
    pub interval: Duration,
    pub max_checks: u32,
}

impl Default for StabilityConfig {
    fn default() -> Self {
        Self {
            interval: Duration::from_millis(120),
            max_checks: 4,
        }
    }
}

#[derive(Default)]
struct ScannerRuntimeState {
    active_count: usize,
    active_folders: HashSet<String>,
    cancel_tokens: HashMap<String, Arc<AtomicBool>>,
}

struct ScanSlotGuard {
    state: Arc<Mutex<ScannerRuntimeState>>,
    folder_id: Option<String>,
    job_id: Option<String>,
}

impl ScanSlotGuard {
    fn attach_job(&mut self, job_id: String, token: Arc<AtomicBool>) {
        if let Ok(mut guard) = self.state.lock() {
            guard.cancel_tokens.insert(job_id.clone(), token);
            self.job_id = Some(job_id);
        }
    }
}

impl Drop for ScanSlotGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.state.lock() {
            if guard.active_count > 0 {
                guard.active_count -= 1;
            }
            if let Some(fid) = self.folder_id.take() {
                guard.active_folders.remove(&fid);
            }
            if let Some(jid) = self.job_id.take() {
                guard.cancel_tokens.remove(&jid);
            }
        }
    }
}

#[derive(Clone)]
pub struct LibraryScannerService {
    db: AppDatabaseState,
    on_progress: Option<ScanProgressCallback>,
    stability: StabilityConfig,
    runtime: Arc<Mutex<ScannerRuntimeState>>,
    media: Option<MediaMetadataService>,
}

impl LibraryScannerService {
    pub fn new(
        db: AppDatabaseState,
        on_progress: Option<ScanProgressCallback>,
        stability: StabilityConfig,
    ) -> Self {
        Self {
            db,
            on_progress,
            stability,
            runtime: Arc::new(Mutex::new(ScannerRuntimeState::default())),
            media: None,
        }
    }

    pub fn with_media(mut self, media: MediaMetadataService) -> Self {
        self.media = Some(media);
        self
    }

    pub fn active_job_count(&self) -> usize {
        self.runtime.lock().map(|g| g.active_count).unwrap_or(0)
    }

    pub fn is_folder_scanning(&self, folder_id: &str) -> bool {
        self.runtime
            .lock()
            .map(|g| g.active_folders.contains(folder_id))
            .unwrap_or(false)
    }

    pub fn cancel_job(&self, job_id: &str) -> bool {
        if let Ok(guard) = self.runtime.lock() {
            if let Some(token) = guard.cancel_tokens.get(job_id) {
                token.store(true, Ordering::SeqCst);
                return true;
            }
        }
        false
    }

    pub fn cancel_all(&self) {
        if let Ok(guard) = self.runtime.lock() {
            for token in guard.cancel_tokens.values() {
                token.store(true, Ordering::SeqCst);
            }
        }
    }

    pub fn get_job(&self, job_id: &str) -> AppResult<Option<ScanJobSnapshot>> {
        self.db
            .database()?
            .with_conn(|conn| scanner::get_scan_job(conn, job_id))
    }

    pub fn list_jobs(&self, limit: Option<i64>) -> AppResult<Vec<ScanJobSnapshot>> {
        self.db
            .database()?
            .with_conn(|conn| scanner::list_scan_jobs(conn, limit))
    }

    pub fn list_duplicate_groups(
        &self,
        match_kind: Option<DuplicateMatchKind>,
    ) -> AppResult<Vec<DuplicateGroup>> {
        self.db
            .database()?
            .with_conn(|conn| scanner::list_duplicate_groups(conn, match_kind))
    }

    pub fn list_file_availability(
        &self,
        folder_id: Option<&str>,
    ) -> AppResult<Vec<FileAvailabilityInfo>> {
        self.db
            .database()?
            .with_conn(|conn| scanner::list_file_availability(conn, folder_id))
    }

    pub fn refresh_availability(&self) -> AppResult<AvailabilityRefreshSummary> {
        self.db
            .database()?
            .with_conn_mut(scanner::refresh_all_availability)
    }

    /// Computes SHA-256 selectively ONLY for assets sharing the same non-zero byte size,
    /// then rebuilds `exact_bytes` and `metadata_candidate` duplicate groups.
    /// Never deletes files or merges distinct tracks automatically.
    pub fn detect_duplicates(&self) -> AppResult<Vec<DuplicateGroup>> {
        let collisions = self
            .db
            .database()?
            .with_conn(scanner::list_size_collision_assets)?;

        for (asset_id, file_path, _size, existing_hash) in collisions {
            if existing_hash.is_some() {
                continue;
            }
            let path = Path::new(&file_path);
            if !path.exists() || !path.is_file() {
                continue;
            }
            if let Ok(hash) = compute_file_sha256(path) {
                let _ = self
                    .db
                    .database()?
                    .with_conn_mut(|conn| scanner::set_asset_sha256(conn, &asset_id, &hash));
            }
        }

        self.db
            .database()?
            .with_conn_mut(scanner::rebuild_duplicate_groups)
    }

    fn acquire_slot(&self, folder_id: Option<&str>) -> AppResult<ScanSlotGuard> {
        let mut guard = self
            .runtime
            .lock()
            .map_err(|_| AppError::storage("Scanner state lock poisoned."))?;
        if let Some(fid) = folder_id {
            if guard.active_folders.contains(fid) {
                return Err(AppError::conflict(
                    "MusicScanJob",
                    "A scan is already running for this folder.",
                    Some(fid.to_string()),
                ));
            }
        }
        if guard.active_count >= MAX_CONCURRENT_SCANS {
            return Err(AppError::conflict(
                "MusicScanJob",
                "Maximum concurrent library scans (2) are already running. Please try again shortly.",
                None,
            ));
        }
        guard.active_count += 1;
        if let Some(fid) = folder_id {
            guard.active_folders.insert(fid.to_string());
        }
        Ok(ScanSlotGuard {
            state: Arc::clone(&self.runtime),
            folder_id: folder_id.map(str::to_string),
            job_id: None,
        })
    }

    fn emit_and_persist(&self, job: &mut ScanJobSnapshot) -> AppResult<()> {
        job.updated_at = now_utc_iso();
        let snapshot = job.clone();
        self.db
            .database()?
            .with_conn_mut(|conn| scanner::update_scan_job(conn, &snapshot))?;
        if let Some(cb) = &self.on_progress {
            cb(snapshot);
        }
        Ok(())
    }

    fn push_error(job: &mut ScanJobSnapshot, path: Option<String>, code: &str, message: String) {
        job.failed_count += 1;
        if job.errors.len() < MAX_STORED_ERRORS {
            job.errors.push(ScanErrorEntry {
                path,
                code: code.to_string(),
                message,
            });
        }
    }

    /// Scans a single registered folder in `initial`, `incremental`, or `full` mode.
    pub fn scan_folder(&self, folder_id: &str, mode: ScanMode) -> AppResult<ScanJobSnapshot> {
        let folder = self
            .db
            .database()?
            .with_conn(|conn| music::get_folder(conn, folder_id))?
            .ok_or_else(|| AppError::not_found("MusicFolder", folder_id))?;

        let mut slot = self.acquire_slot(Some(folder_id))?;
        let cancel = Arc::new(AtomicBool::new(false));
        let mut job = self
            .db
            .database()?
            .with_conn_mut(|conn| scanner::create_scan_job(conn, Some(folder_id), mode))?;
        slot.attach_job(job.id.clone(), Arc::clone(&cancel));
        if let Some(cb) = &self.on_progress {
            cb(job.clone());
        }

        self.scan_folder_into_job(
            &folder.id,
            &folder.path,
            folder.availability,
            mode,
            &cancel,
            &mut job,
        )?;

        if cancel.load(Ordering::SeqCst) {
            job.status = ScanJobStatus::Cancelled;
        } else if job.status == ScanJobStatus::Running {
            job.status = ScanJobStatus::Completed;
        }
        job.current_path = None;
        job.finished_at = Some(now_utc_iso());
        self.emit_and_persist(&mut job)?;
        Ok(job)
    }

    /// Scans all registered folders sequentially under a single bounded scan job.
    /// Folders already being scanned by another job are skipped cleanly without deadlock.
    pub fn scan_all_folders(&self, mode: ScanMode) -> AppResult<ScanJobSnapshot> {
        let folders = self.db.database()?.with_conn(music::list_folders)?;
        let mut slot = self.acquire_slot(None)?;
        let cancel = Arc::new(AtomicBool::new(false));
        let mut job = self
            .db
            .database()?
            .with_conn_mut(|conn| scanner::create_scan_job(conn, None, mode))?;
        slot.attach_job(job.id.clone(), Arc::clone(&cancel));
        if let Some(cb) = &self.on_progress {
            cb(job.clone());
        }

        for folder in folders {
            if cancel.load(Ordering::SeqCst) {
                break;
            }
            // Reserve this folder briefly if not already active in another job.
            let reserved = if let Ok(mut guard) = self.runtime.lock() {
                if guard.active_folders.contains(&folder.id) {
                    false
                } else {
                    guard.active_folders.insert(folder.id.clone());
                    true
                }
            } else {
                false
            };
            if !reserved {
                job.skipped_count += 1;
                continue;
            }

            let res = self.scan_folder_into_job(
                &folder.id,
                &folder.path,
                folder.availability,
                mode,
                &cancel,
                &mut job,
            );
            if let Ok(mut guard) = self.runtime.lock() {
                guard.active_folders.remove(&folder.id);
            }
            if let Err(err) = res {
                Self::push_error(&mut job, Some(folder.path), err.code.as_str(), err.message);
            }
        }

        job.status = if cancel.load(Ordering::SeqCst) {
            ScanJobStatus::Cancelled
        } else {
            ScanJobStatus::Completed
        };
        job.current_path = None;
        job.finished_at = Some(now_utc_iso());
        self.emit_and_persist(&mut job)?;
        Ok(job)
    }

    fn scan_folder_into_job(
        &self,
        folder_id: &str,
        folder_path: &str,
        availability: MusicFolderAvailability,
        mode: ScanMode,
        cancel: &AtomicBool,
        job: &mut ScanJobSnapshot,
    ) -> AppResult<()> {
        let root = Path::new(folder_path);
        if !root.exists() || !root.is_dir() {
            let _ = self
                .db
                .database()?
                .with_conn_mut(|conn| scanner::mark_folder_unavailable(conn, folder_id));
            Self::push_error(
                job,
                Some(folder_path.to_string()),
                "FOLDER_UNAVAILABLE",
                "Registered folder is unavailable or not accessible.".to_string(),
            );
            if job.folder_id.is_some() {
                job.status = ScanJobStatus::Failed;
            }
            return Ok(());
        }

        if let Err(err) = std::fs::read_dir(root) {
            let _ = self
                .db
                .database()?
                .with_conn_mut(|conn| scanner::mark_folder_unavailable(conn, folder_id));
            let code = if err.kind() == std::io::ErrorKind::PermissionDenied {
                "PERMISSION_DENIED"
            } else {
                "IO_ERROR"
            };
            Self::push_error(
                job,
                Some(folder_path.to_string()),
                code,
                format!("Could not read registered folder ({code})."),
            );
            if job.folder_id.is_some() {
                job.status = ScanJobStatus::Failed;
            }
            return Ok(());
        }

        if availability != MusicFolderAvailability::Ready {
            let _ = self
                .db
                .database()?
                .with_conn_mut(|conn| scanner::mark_folder_ready(conn, folder_id));
        }

        let existing_assets = self
            .db
            .database()?
            .with_conn(|conn| scanner::list_folder_assets(conn, folder_id))?;
        let existing_by_norm: HashMap<String, scanner::ExistingAssetRecord> = existing_assets
            .into_iter()
            .map(|a| (a.normalized_path.clone(), a))
            .collect();

        // Phase 1: Discover candidate audio files cleanly.
        let mut discovered_files: Vec<(PathBuf, String)> = Vec::new();
        let mut seen_norm: HashSet<String> = HashSet::new();

        for entry in WalkDir::new(root).follow_links(false) {
            if cancel.load(Ordering::SeqCst) {
                return Ok(());
            }
            match entry {
                Ok(dir_entry) => {
                    if !dir_entry.file_type().is_file() {
                        continue;
                    }
                    let path = dir_entry.path();
                    if !is_candidate_audio_file(path) {
                        continue;
                    }
                    let path_str = path.to_string_lossy();
                    if let Ok((_display, norm)) =
                        normalize_folder_or_file_path("MusicFileAsset", "filePath", &path_str)
                    {
                        seen_norm.insert(norm.clone());
                        discovered_files.push((path.to_path_buf(), norm));
                    }
                }
                Err(err) => {
                    let err_path = err.path().map(|p| p.to_string_lossy().to_string());
                    let code = err
                        .io_error()
                        .map(|io| {
                            if io.kind() == std::io::ErrorKind::PermissionDenied {
                                "PERMISSION_DENIED"
                            } else {
                                "IO_ERROR"
                            }
                        })
                        .unwrap_or("WALK_ERROR");
                    Self::push_error(
                        job,
                        err_path,
                        code,
                        "Failed to traverse directory entry during scan.".to_string(),
                    );
                }
            }
        }

        // Phase 2: Mark files vanished from this accessible folder as `missing`
        // BEFORE probing new paths, so hash-verified moves can relink cleanly.
        for (norm, asset) in &existing_by_norm {
            if cancel.load(Ordering::SeqCst) {
                return Ok(());
            }
            if !seen_norm.contains(norm) && asset.status != MusicFileStatus::Missing {
                let _ = self.db.database()?.with_conn_mut(|conn| {
                    scanner::mark_asset_and_track_missing(conn, &asset.asset_id, &asset.track_id)
                });
            }
        }

        // Track known byte sizes of missing assets to decide when selective SHA-256 relink is worth it.
        let missing_sizes: HashSet<i64> = self
            .db
            .database()?
            .with_conn(|conn| {
                let mut stmt = conn
                    .prepare(
                        "SELECT file_size_bytes FROM music_file_assets WHERE status = 'missing' AND content_hash_sha256 IS NOT NULL AND file_size_bytes > 0",
                    )
                    .map_err(|e| AppError::from_sqlite(e, "MusicFileAsset"))?;
                let rows = stmt
                    .query_map([], |r| r.get::<_, i64>(0))
                    .map_err(|e| AppError::from_sqlite(e, "MusicFileAsset"))?;
                rows.collect::<Result<HashSet<_>, _>>()
                    .map_err(|e| AppError::from_sqlite(e, "MusicFileAsset"))
            })
            .unwrap_or_default();

        // Phase 3: Probe and upsert each discovered file.
        for (path, norm) in discovered_files {
            if cancel.load(Ordering::SeqCst) {
                return Ok(());
            }
            let path_str = path.to_string_lossy().to_string();
            job.discovered_count += 1;
            job.current_path = Some(path_str.clone());

            let meta = match std::fs::metadata(&path) {
                Ok(m) => m,
                Err(err) => {
                    let code = if err.kind() == std::io::ErrorKind::PermissionDenied {
                        "PERMISSION_DENIED"
                    } else {
                        "FILE_UNAVAILABLE"
                    };
                    Self::push_error(
                        job,
                        Some(path_str),
                        code,
                        "Could not read file metadata during scan.".to_string(),
                    );
                    continue;
                }
            };
            let file_size = meta.len() as i64;
            let mtime_ms = file_mtime_ms(&meta);

            // Incremental shortcut: skip re-probing unchanged Ready files,
            // but still recover missing embedded artwork lazily (fast-skips if already live).
            if mode == ScanMode::Incremental {
                if let Some(existing) = existing_by_norm.get(&norm) {
                    if existing.status == MusicFileStatus::Ready
                        && existing.file_size_bytes == file_size
                        && existing.modified_at_ms == mtime_ms
                    {
                        if let Some(media) = &self.media {
                            if let Err(err) =
                                media.ensure_scanned_track_artwork(&existing.track_id, &path)
                            {
                                eprintln!(
                                    "[orbit-scanner] incremental artwork backfill skipped for track {}: {}",
                                    existing.track_id,
                                    err.code.as_str()
                                );
                            }
                        }
                        job.skipped_count += 1;
                        if job.discovered_count % PROGRESS_EMIT_INTERVAL == 0 {
                            let _ = self.emit_and_persist(job);
                        }
                        continue;
                    }
                }
            }

            // Wait until file stops changing and can be opened reliably.
            let (stable_size, stable_mtime) = match wait_for_stable_file(
                &path,
                self.stability.interval,
                self.stability.max_checks,
            ) {
                Ok(v) => (v.0 as i64, v.1),
                Err(err) => {
                    Self::push_error(job, Some(path_str), err.code.as_str(), err.message);
                    continue;
                }
            };

            // Selective move-relink check for brand-new paths matching a hashed missing file's size.
            if !existing_by_norm.contains_key(&norm) && missing_sizes.contains(&stable_size) {
                if let Ok(sha) = compute_file_sha256(&path) {
                    let relinked = self.db.database()?.with_conn_mut(|conn| {
                        scanner::try_relink_moved_asset(
                            conn,
                            folder_id,
                            &path_str,
                            stable_size,
                            stable_mtime,
                            &sha,
                        )
                    });
                    if matches!(relinked, Ok(Some(_))) {
                        job.indexed_count += 1;
                        if job.discovered_count % PROGRESS_EMIT_INTERVAL == 0 {
                            let _ = self.emit_and_persist(job);
                        }
                        continue;
                    }
                }
            }

            let probed = probe_audio_file(&path);
            let is_corrupted = probed.file_status == MusicFileStatus::Corrupted;
            let probe_err = probed.last_error.clone();

            match self.db.database()?.with_conn_mut(|conn| {
                scanner::upsert_scanned_file(
                    conn,
                    folder_id,
                    &path_str,
                    stable_size,
                    stable_mtime,
                    &probed,
                )
            }) {
                Ok(track_id) => {
                    job.indexed_count += 1;
                    if is_corrupted {
                        Self::push_error(
                            job,
                            Some(path_str),
                            "CORRUPTED_FILE",
                            probe_err
                                .unwrap_or_else(|| "Audio file could not be decoded.".to_string()),
                        );
                    } else if let Some(media) = &self.media {
                        if let Err(err) = media.ensure_scanned_track_artwork(&track_id, &path) {
                            eprintln!(
                                "[orbit-scanner] artwork extraction skipped for track {track_id}: {} ({})",
                                err.code.as_str(),
                                err.message
                            );
                        }
                    }
                }
                Err(err) => {
                    Self::push_error(job, Some(path_str), err.code.as_str(), err.message);
                }
            }

            if job.discovered_count % PROGRESS_EMIT_INTERVAL == 0 {
                let _ = self.emit_and_persist(job);
            }
        }

        let _ = self
            .db
            .database()?
            .with_conn_mut(|conn| scanner::mark_folder_ready(conn, folder_id));

        Ok(())
    }
}
