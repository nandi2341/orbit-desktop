use tauri::State;

use crate::db::listening_stats::{
    self, ListeningStatsRange, ListeningStatsReport, ListeningStatsSourceFilter,
    ListeningStatsSummary,
};
use crate::db::AppDatabaseState;
use crate::error::{AppError, AppResult};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Listening stats database task failed."))?
}

/// Returns the compact listening stats summary for quick cards (e.g. Home view).
/// `tz_offset_minutes` uses standard UTC-offset sign (minutes east of UTC, e.g. `+420` for UTC+7).
#[tauri::command]
pub async fn music_get_listening_stats_summary(
    state: State<'_, AppDatabaseState>,
    range: ListeningStatsRange,
    source_filter: ListeningStatsSourceFilter,
    tz_offset_minutes: i32,
) -> AppResult<ListeningStatsSummary> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?.with_conn(|conn| {
            listening_stats::get_listening_stats_summary(
                conn,
                range,
                source_filter,
                tz_offset_minutes,
            )
        })
    })
    .await
}

/// Returns the full listening stats report including sessions, 7x6 heatmap, and top rankings.
/// `tz_offset_minutes` uses standard UTC-offset sign (minutes east of UTC, e.g. `+420` for UTC+7).
#[tauri::command]
pub async fn music_get_listening_stats(
    state: State<'_, AppDatabaseState>,
    range: ListeningStatsRange,
    source_filter: ListeningStatsSourceFilter,
    tz_offset_minutes: i32,
) -> AppResult<ListeningStatsReport> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?.with_conn(|conn| {
            listening_stats::get_listening_stats(conn, range, source_filter, tz_offset_minutes)
        })
    })
    .await
}
