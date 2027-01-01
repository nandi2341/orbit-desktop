use tauri::{AppHandle, Manager, State};

use crate::db::desktop_customization::{
    self, DesktopCustomizationResetSection, DesktopCustomizationSettings,
    DesktopCustomizationSettingsRecord,
};
use crate::db::AppDatabaseState;
use crate::error::{AppError, AppResult};

const SINGULARITY_WINDOW_LABEL: &str = "singularity-companion";

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Desktop customization database task failed."))?
}

fn sync_native_always_on_top(app: &AppHandle, record: &mut DesktopCustomizationSettingsRecord) {
    if let Some(window) = app.get_webview_window(SINGULARITY_WINDOW_LABEL) {
        record.always_on_top_supported = true;
        let _ = window.set_always_on_top(record.singularity.always_on_top);
    } else {
        record.always_on_top_supported = false;
    }
}

#[tauri::command]
pub async fn get_desktop_customization_settings(
    app: AppHandle,
    state: State<'_, AppDatabaseState>,
) -> AppResult<DesktopCustomizationSettingsRecord> {
    let db = state.inner().clone();
    let mut record = run_blocking(move || {
        db.database()?
            .with_conn(desktop_customization::get_desktop_customization_settings)
    })
    .await?;
    sync_native_always_on_top(&app, &mut record);
    Ok(record)
}

#[tauri::command]
pub async fn update_desktop_customization_settings(
    app: AppHandle,
    state: State<'_, AppDatabaseState>,
    settings: DesktopCustomizationSettings,
) -> AppResult<DesktopCustomizationSettingsRecord> {
    let db = state.inner().clone();
    let mut record = run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| desktop_customization::update_desktop_customization_settings(conn, settings))
    })
    .await?;
    sync_native_always_on_top(&app, &mut record);
    Ok(record)
}

#[tauri::command]
pub async fn reset_desktop_customization_settings(
    app: AppHandle,
    state: State<'_, AppDatabaseState>,
    section: DesktopCustomizationResetSection,
) -> AppResult<DesktopCustomizationSettingsRecord> {
    let db = state.inner().clone();
    let mut record = run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| desktop_customization::reset_desktop_customization_settings(conn, section))
    })
    .await?;
    sync_native_always_on_top(&app, &mut record);
    Ok(record)
}
