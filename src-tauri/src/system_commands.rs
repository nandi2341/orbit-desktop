use std::sync::Arc;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::system_monitor::{
    HardwareInfo, RunningApplication, SystemMonitorState, SystemSnapshot,
};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> T + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("System monitor task failed."))
}

#[tauri::command]
pub async fn get_system_snapshot(
    state: State<'_, Arc<SystemMonitorState>>,
) -> AppResult<SystemSnapshot> {
    let monitor = Arc::clone(state.inner());
    run_blocking(move || monitor.get_snapshot()).await
}

#[tauri::command]
pub async fn get_hardware_info(
    state: State<'_, Arc<SystemMonitorState>>,
) -> AppResult<HardwareInfo> {
    let monitor = Arc::clone(state.inner());
    run_blocking(move || monitor.get_hardware_info()).await
}

#[tauri::command]
pub async fn list_running_applications(
    state: State<'_, Arc<SystemMonitorState>>,
) -> AppResult<Vec<RunningApplication>> {
    let monitor = Arc::clone(state.inner());
    run_blocking(move || monitor.list_running_applications()).await
}
