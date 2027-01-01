use tauri::State;

use crate::db::focus::{
    self, FocusSessionPage, FocusSessionRecord, FocusStats, RecordFocusSessionInput,
};
use crate::db::AppDatabaseState;
use crate::error::{AppError, AppResult};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Focus database task failed."))?
}

#[tauri::command]
pub async fn record_focus_session(
    state: State<'_, AppDatabaseState>,
    input: RecordFocusSessionInput,
) -> AppResult<FocusSessionRecord> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| focus::record_focus_session(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn list_focus_sessions(
    state: State<'_, AppDatabaseState>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> AppResult<FocusSessionPage> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn(|conn| focus::list_focus_sessions(conn, limit, offset))
    })
    .await
}

#[tauri::command]
pub async fn delete_focus_session(
    state: State<'_, AppDatabaseState>,
    id: String,
) -> AppResult<bool> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| focus::delete_focus_session(conn, &id))
    })
    .await
}

#[tauri::command]
pub async fn get_focus_stats(
    state: State<'_, AppDatabaseState>,
    tz_offset_minutes: i32,
) -> AppResult<FocusStats> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn(|conn| focus::get_focus_stats(conn, tz_offset_minutes))
    })
    .await
}

#[tauri::command]
pub async fn get_focus_daily_goal(state: State<'_, AppDatabaseState>) -> AppResult<i64> {
    let db = state.inner().clone();
    run_blocking(move || db.database()?.with_conn(focus::get_focus_daily_goal)).await
}

#[tauri::command]
pub async fn set_focus_daily_goal(
    state: State<'_, AppDatabaseState>,
    minutes: i64,
) -> AppResult<i64> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| focus::set_focus_daily_goal(conn, minutes))
    })
    .await
}
