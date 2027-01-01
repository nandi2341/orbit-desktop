use tauri::{AppHandle, Manager, State};

use crate::db::orbit_bar::{self, OrbitBarConfig, OrbitBarSettingsRecord};
use crate::db::AppDatabaseState;
use crate::error::{AppError, AppResult};

const ORBIT_BAR_WINDOW_LABEL: &str = "orbit-bar";

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Orbit Bar database task failed."))?
}

fn sync_native_always_on_top(app: &AppHandle, record: &mut OrbitBarSettingsRecord) {
    if let Some(window) = app.get_webview_window(ORBIT_BAR_WINDOW_LABEL) {
        record.always_on_top_supported = true;
        let _ = window.set_always_on_top(record.config.position.always_on_top);
    } else {
        record.always_on_top_supported = false;
    }
}

#[tauri::command]
pub async fn get_orbit_bar_settings(
    app: AppHandle,
    state: State<'_, AppDatabaseState>,
) -> AppResult<OrbitBarSettingsRecord> {
    let db = state.inner().clone();
    let mut record =
        run_blocking(move || db.database()?.with_conn(orbit_bar::get_orbit_bar_settings)).await?;
    sync_native_always_on_top(&app, &mut record);
    Ok(record)
}

#[tauri::command]
pub async fn update_orbit_bar_settings(
    app: AppHandle,
    state: State<'_, AppDatabaseState>,
    config: OrbitBarConfig,
) -> AppResult<OrbitBarSettingsRecord> {
    let db = state.inner().clone();
    let mut record = run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| orbit_bar::update_orbit_bar_settings(conn, config))
    })
    .await?;
    sync_native_always_on_top(&app, &mut record);
    Ok(record)
}

#[tauri::command]
pub async fn reset_orbit_bar_settings(
    app: AppHandle,
    state: State<'_, AppDatabaseState>,
) -> AppResult<OrbitBarSettingsRecord> {
    let db = state.inner().clone();
    let mut record = run_blocking(move || {
        db.database()?
            .with_conn_mut(orbit_bar::reset_orbit_bar_settings)
    })
    .await?;
    sync_native_always_on_top(&app, &mut record);
    Ok(record)
}
