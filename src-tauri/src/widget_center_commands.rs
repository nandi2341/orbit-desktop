use tauri::State;

use crate::db::widget_center::{
    self, WidgetCenterConfig, WidgetCenterResetSection, WidgetCenterSettingsRecord,
};
use crate::db::AppDatabaseState;
use crate::error::{AppError, AppResult};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Widget Center database task failed."))?
}

#[tauri::command]
pub async fn get_widget_center_settings(
    state: State<'_, AppDatabaseState>,
) -> AppResult<WidgetCenterSettingsRecord> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn(widget_center::get_widget_center_settings)
    })
    .await
}

#[tauri::command]
pub async fn update_widget_center_settings(
    state: State<'_, AppDatabaseState>,
    config: WidgetCenterConfig,
) -> AppResult<WidgetCenterSettingsRecord> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| widget_center::update_widget_center_settings(conn, config))
    })
    .await
}

#[tauri::command]
pub async fn reset_widget_center_settings(
    state: State<'_, AppDatabaseState>,
    section: WidgetCenterResetSection,
) -> AppResult<WidgetCenterSettingsRecord> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| widget_center::reset_widget_center_settings(conn, section))
    })
    .await
}
