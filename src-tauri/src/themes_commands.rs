use tauri::State;

use crate::db::themes::{
    self, AppearanceSettings, CustomThemeRecord, SaveCustomThemeInput,
    UpdateAppearanceSettingsInput,
};
use crate::db::AppDatabaseState;
use crate::error::{AppError, AppResult};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Themes database task failed."))?
}

#[tauri::command]
pub async fn get_appearance_settings(
    state: State<'_, AppDatabaseState>,
) -> AppResult<AppearanceSettings> {
    let db = state.inner().clone();
    run_blocking(move || db.database()?.with_conn(themes::get_appearance_settings)).await
}

#[tauri::command]
pub async fn update_appearance_settings(
    state: State<'_, AppDatabaseState>,
    input: UpdateAppearanceSettingsInput,
) -> AppResult<AppearanceSettings> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| themes::update_appearance_settings(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn list_custom_themes(
    state: State<'_, AppDatabaseState>,
) -> AppResult<Vec<CustomThemeRecord>> {
    let db = state.inner().clone();
    run_blocking(move || db.database()?.with_conn(themes::list_custom_themes)).await
}

#[tauri::command]
pub async fn save_custom_theme(
    state: State<'_, AppDatabaseState>,
    input: SaveCustomThemeInput,
) -> AppResult<CustomThemeRecord> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| themes::save_custom_theme(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn delete_custom_theme(
    state: State<'_, AppDatabaseState>,
    id: String,
) -> AppResult<bool> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| themes::delete_custom_theme(conn, &id))
    })
    .await
}
