use tauri::State;

use crate::db::habits::{
    self, CreateHabitInput, HabitRecord, HabitsOverview, ToggleHabitLogResult, UpdateHabitInput,
};
use crate::db::AppDatabaseState;
use crate::error::{AppError, AppResult};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Habits database task failed."))?
}

#[tauri::command]
pub async fn get_habits_overview(
    state: State<'_, AppDatabaseState>,
    today_date: String,
) -> AppResult<HabitsOverview> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn(|conn| habits::get_habits_overview(conn, &today_date))
    })
    .await
}

#[tauri::command]
pub async fn create_habit(
    state: State<'_, AppDatabaseState>,
    input: CreateHabitInput,
) -> AppResult<HabitRecord> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| habits::create_habit(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn update_habit(
    state: State<'_, AppDatabaseState>,
    id: String,
    input: UpdateHabitInput,
) -> AppResult<HabitRecord> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| habits::update_habit(conn, &id, input))
    })
    .await
}

#[tauri::command]
pub async fn delete_habit(state: State<'_, AppDatabaseState>, id: String) -> AppResult<bool> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| habits::delete_habit(conn, &id))
    })
    .await
}

#[tauri::command]
pub async fn toggle_habit_log(
    state: State<'_, AppDatabaseState>,
    habit_id: String,
    log_date: String,
) -> AppResult<ToggleHabitLogResult> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| habits::toggle_habit_log(conn, &habit_id, &log_date))
    })
    .await
}
