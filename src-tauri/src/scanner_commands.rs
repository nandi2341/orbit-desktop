use tauri::State;

use crate::db::music;
use crate::db::AppDatabaseState;
use crate::error::{AppError, AppResult};
use crate::music_models::UpdateMusicSettingsInput;
use crate::scanner::models::{
    AvailabilityRefreshSummary, DuplicateGroup, DuplicateMatchKind, FileAvailabilityInfo,
    ScanJobSnapshot, ScanMode, WatcherStatus,
};
use crate::scanner::service::LibraryScannerService;
use crate::scanner::watcher::LibraryWatcherService;

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Library scanner task failed."))?
}

#[tauri::command]
pub async fn scanner_scan_folder(
    scanner: State<'_, LibraryScannerService>,
    folder_id: String,
    mode: Option<ScanMode>,
) -> AppResult<ScanJobSnapshot> {
    let svc = scanner.inner().clone();
    let scan_mode = mode.unwrap_or(ScanMode::Incremental);
    run_blocking(move || svc.scan_folder(&folder_id, scan_mode)).await
}

#[tauri::command]
pub async fn scanner_scan_all_folders(
    scanner: State<'_, LibraryScannerService>,
    mode: Option<ScanMode>,
) -> AppResult<ScanJobSnapshot> {
    let svc = scanner.inner().clone();
    let scan_mode = mode.unwrap_or(ScanMode::Incremental);
    run_blocking(move || svc.scan_all_folders(scan_mode)).await
}

#[tauri::command]
pub async fn scanner_cancel_job(
    scanner: State<'_, LibraryScannerService>,
    job_id: String,
) -> AppResult<bool> {
    Ok(scanner.cancel_job(&job_id))
}

#[tauri::command]
pub async fn scanner_get_job(
    scanner: State<'_, LibraryScannerService>,
    job_id: String,
) -> AppResult<Option<ScanJobSnapshot>> {
    let svc = scanner.inner().clone();
    run_blocking(move || svc.get_job(&job_id)).await
}

#[tauri::command]
pub async fn scanner_list_jobs(
    scanner: State<'_, LibraryScannerService>,
    limit: Option<i64>,
) -> AppResult<Vec<ScanJobSnapshot>> {
    let svc = scanner.inner().clone();
    run_blocking(move || svc.list_jobs(limit)).await
}

#[tauri::command]
pub async fn scanner_detect_duplicates(
    scanner: State<'_, LibraryScannerService>,
) -> AppResult<Vec<DuplicateGroup>> {
    let svc = scanner.inner().clone();
    run_blocking(move || svc.detect_duplicates()).await
}

#[tauri::command]
pub async fn scanner_list_duplicate_groups(
    scanner: State<'_, LibraryScannerService>,
    match_kind: Option<DuplicateMatchKind>,
) -> AppResult<Vec<DuplicateGroup>> {
    let svc = scanner.inner().clone();
    run_blocking(move || svc.list_duplicate_groups(match_kind)).await
}

#[tauri::command]
pub async fn scanner_list_file_availability(
    scanner: State<'_, LibraryScannerService>,
    folder_id: Option<String>,
) -> AppResult<Vec<FileAvailabilityInfo>> {
    let svc = scanner.inner().clone();
    run_blocking(move || svc.list_file_availability(folder_id.as_deref())).await
}

#[tauri::command]
pub async fn scanner_refresh_availability(
    scanner: State<'_, LibraryScannerService>,
) -> AppResult<AvailabilityRefreshSummary> {
    let svc = scanner.inner().clone();
    run_blocking(move || svc.refresh_availability()).await
}

#[tauri::command]
pub async fn scanner_set_watcher_enabled(
    db_state: State<'_, AppDatabaseState>,
    watcher: State<'_, LibraryWatcherService>,
    enabled: bool,
) -> AppResult<WatcherStatus> {
    let db = db_state.inner().clone();
    let w = watcher.inner().clone();
    run_blocking(move || {
        db.database()?.with_conn_mut(|conn| {
            music::update_music_settings(
                conn,
                UpdateMusicSettingsInput {
                    active_source_id: None,
                    eco_mode: None,
                    crossfade_enabled: None,
                    crossfade_duration_ms: None,
                    watcher_enabled: Some(enabled),
                    windows_media_enabled: None,
                    output_device_id: None,
                    library_view_mode: None,
                },
            )
        })?;
        w.set_enabled(enabled)
    })
    .await
}

#[tauri::command]
pub async fn scanner_get_watcher_status(
    watcher: State<'_, LibraryWatcherService>,
) -> AppResult<WatcherStatus> {
    Ok(watcher.status())
}
