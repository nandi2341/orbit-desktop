use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use notify_debouncer_full::{
    new_debouncer,
    notify::{EventKind, RecommendedWatcher, RecursiveMode},
    DebounceEventResult, Debouncer, RecommendedCache,
};

use crate::db::{music, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::scanner::models::{ScanMode, WatcherStatus};
use crate::scanner::probe::is_candidate_audio_file;
use crate::scanner::service::LibraryScannerService;
use crate::validation::normalize_folder_or_file_path;

type ActiveDebouncer = Debouncer<RecommendedWatcher, RecommendedCache>;

#[derive(Default)]
struct WatcherState {
    enabled: bool,
    debouncer: Option<ActiveDebouncer>,
    /// Normalized folder root path -> folder ID
    watched_roots: HashMap<String, String>,
    /// Folder IDs currently running a watcher-triggered incremental scan.
    pending_scans: HashSet<String>,
    last_error: Option<String>,
}

/// Optional debounced filesystem watcher wrapping `notify` + `notify-debouncer-full`.
/// Gracefully degrades on watcher failure so manual scanning always remains available.
#[derive(Clone)]
pub struct LibraryWatcherService {
    db: AppDatabaseState,
    scanner: LibraryScannerService,
    debounce: Duration,
    state: Arc<Mutex<WatcherState>>,
}

impl LibraryWatcherService {
    pub fn new(db: AppDatabaseState, scanner: LibraryScannerService, debounce: Duration) -> Self {
        Self {
            db,
            scanner,
            debounce,
            state: Arc::new(Mutex::new(WatcherState::default())),
        }
    }

    pub fn status(&self) -> WatcherStatus {
        match self.state.lock() {
            Ok(guard) => WatcherStatus {
                enabled: guard.enabled,
                running: guard.debouncer.is_some(),
                watched_folders: guard.watched_roots.len(),
                last_error: guard.last_error.clone(),
            },
            Err(_) => WatcherStatus {
                enabled: false,
                running: false,
                watched_folders: 0,
                last_error: Some("Watcher state lock poisoned.".to_string()),
            },
        }
    }

    /// Enables or disables filesystem watching.
    /// When enabled, registers all existing registered folders that are currently accessible.
    /// Watcher initialization errors are recorded and returned without breaking manual scans.
    pub fn set_enabled(&self, enabled: bool) -> AppResult<WatcherStatus> {
        if !enabled {
            self.shutdown();
            if let Ok(mut guard) = self.state.lock() {
                guard.enabled = false;
                guard.last_error = None;
            }
            return Ok(self.status());
        }

        // Stop any previous debouncer outside the lock before starting fresh.
        let prev = {
            let mut guard = self
                .state
                .lock()
                .map_err(|_| AppError::storage("Watcher state lock poisoned."))?;
            guard.enabled = true;
            guard.last_error = None;
            guard.watched_roots.clear();
            guard.debouncer.take()
        };
        if let Some(d) = prev {
            d.stop();
        }

        let state_ref = Arc::clone(&self.state);
        let scanner_ref = self.scanner.clone();
        let watcher_result = new_debouncer(self.debounce, None, move |res: DebounceEventResult| {
            handle_debounced_events(&state_ref, &scanner_ref, res);
        });

        let mut debouncer = match watcher_result {
            Ok(d) => d,
            Err(err) => {
                let msg = format!("Filesystem watcher failed to initialize: {err}");
                if let Ok(mut guard) = self.state.lock() {
                    guard.last_error = Some(msg.clone());
                }
                return Err(AppError::storage(msg));
            }
        };

        let folders = self.db.database()?.with_conn(music::list_folders)?;
        let mut watched_roots = HashMap::new();
        let mut last_error = None;

        for folder in folders {
            let path = Path::new(&folder.path);
            if !path.exists() || !path.is_dir() {
                continue;
            }
            match debouncer.watch(path, RecursiveMode::Recursive) {
                Ok(()) => {
                    if let Ok((_, norm)) =
                        normalize_folder_or_file_path("MusicFolder", "path", &folder.path)
                    {
                        watched_roots.insert(norm, folder.id);
                    }
                }
                Err(err) => {
                    last_error = Some(format!("Could not watch folder '{}': {err}", folder.label));
                }
            }
        }

        let mut guard = self
            .state
            .lock()
            .map_err(|_| AppError::storage("Watcher state lock poisoned."))?;
        guard.debouncer = Some(debouncer);
        guard.watched_roots = watched_roots;
        guard.last_error = last_error;
        drop(guard);

        Ok(self.status())
    }

    /// Registers a single folder with the active watcher (no-op if watcher is disabled).
    pub fn watch_folder(&self, folder_id: &str, folder_path: &str) -> AppResult<()> {
        let path = Path::new(folder_path);
        if !path.exists() || !path.is_dir() {
            return Ok(());
        }
        let (_, norm) = normalize_folder_or_file_path("MusicFolder", "path", folder_path)?;
        let mut guard = self
            .state
            .lock()
            .map_err(|_| AppError::storage("Watcher state lock poisoned."))?;
        if let Some(debouncer) = guard.debouncer.as_mut() {
            if let Err(err) = debouncer.watch(path, RecursiveMode::Recursive) {
                let msg = format!("Could not watch folder: {err}");
                guard.last_error = Some(msg.clone());
                return Err(AppError::storage(msg));
            }
            guard.watched_roots.insert(norm, folder_id.to_string());
        }
        Ok(())
    }

    /// Unregisters a folder path from the active watcher.
    pub fn unwatch_folder(&self, folder_path: &str) {
        let norm_opt = normalize_folder_or_file_path("MusicFolder", "path", folder_path)
            .ok()
            .map(|(_, n)| n);
        if let Ok(mut guard) = self.state.lock() {
            if let Some(debouncer) = guard.debouncer.as_mut() {
                let _ = debouncer.unwatch(Path::new(folder_path));
            }
            if let Some(norm) = norm_opt {
                guard.watched_roots.remove(&norm);
            }
        }
    }

    /// Stops the watcher and waits for its thread cleanly (never deadlocks with handler).
    pub fn shutdown(&self) {
        let taken = if let Ok(mut guard) = self.state.lock() {
            guard.watched_roots.clear();
            guard.pending_scans.clear();
            guard.debouncer.take()
        } else {
            None
        };
        if let Some(debouncer) = taken {
            debouncer.stop();
        }
    }
}

fn strip_windows_verbatim_prefix(norm: &str) -> &str {
    norm.strip_prefix(r"\\?\").unwrap_or(norm)
}

fn find_folder_id_for_path(watched_roots: &HashMap<String, String>, path: &Path) -> Option<String> {
    let path_str = path.to_string_lossy();
    let (_, norm_path_raw) =
        normalize_folder_or_file_path("MusicFileAsset", "filePath", &path_str).ok()?;
    let norm_path = strip_windows_verbatim_prefix(&norm_path_raw);
    watched_roots
        .iter()
        .filter(|(root, _)| {
            let r = strip_windows_verbatim_prefix(root);
            norm_path == r || norm_path.starts_with(&format!(r"{r}\"))
        })
        .max_by_key(|(root, _)| root.len())
        .map(|(_, id)| id.clone())
}

fn is_relevant_event(kind: &EventKind, path: &Path) -> bool {
    if matches!(kind, EventKind::Access(_)) {
        return false;
    }
    if is_candidate_audio_file(path) {
        return true;
    }
    // Also react to directory creation/rename/removal or removed audio paths.
    if path.is_dir() {
        return true;
    }
    matches!(kind, EventKind::Remove(_) | EventKind::Create(_)) && path.extension().is_none()
}

fn handle_debounced_events(
    state: &Arc<Mutex<WatcherState>>,
    scanner: &LibraryScannerService,
    res: DebounceEventResult,
) {
    let events = match res {
        Ok(evts) => evts,
        Err(errors) => {
            if let Some(first) = errors.first() {
                if let Ok(mut guard) = state.lock() {
                    guard.last_error = Some(format!("Watcher event error: {first}"));
                }
            }
            return;
        }
    };

    let mut affected_folders: HashSet<String> = HashSet::new();
    let paths_to_check: Vec<(EventKind, PathBuf)> = events
        .into_iter()
        .flat_map(|ev| {
            let kind = ev.event.kind;
            ev.event.paths.into_iter().map(move |p| (kind, p))
        })
        .collect();

    {
        let Ok(guard) = state.lock() else {
            return;
        };
        for (kind, path) in &paths_to_check {
            if !is_relevant_event(kind, path) {
                continue;
            }
            if let Some(folder_id) = find_folder_id_for_path(&guard.watched_roots, path) {
                affected_folders.insert(folder_id);
            }
        }
    }

    for folder_id in affected_folders {
        // Deduplicate against both pending watcher dispatches and active scanner jobs.
        if scanner.is_folder_scanning(&folder_id) {
            continue;
        }
        let should_spawn = {
            let Ok(mut guard) = state.lock() else {
                continue;
            };
            guard.pending_scans.insert(folder_id.clone())
        };
        if !should_spawn {
            continue;
        }

        let scanner_clone = scanner.clone();
        let state_clone = Arc::clone(state);
        let fid = folder_id.clone();
        thread::spawn(move || {
            let _ = scanner_clone.scan_folder(&fid, ScanMode::Incremental);
            if let Ok(mut guard) = state_clone.lock() {
                guard.pending_scans.remove(&fid);
            }
        });
    }
}
