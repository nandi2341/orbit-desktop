use tauri::State;

use crate::db::{playback, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::playback_coordinator::{PlaybackCoordinator, DEFAULT_SOURCE_ID};
use crate::playback_models::{
    EnqueueTrackInput, NavigationHistoryEntry, PlaybackCoordinatorSnapshot, PlaybackHistoryEntry,
    PlaybackTransitionResult, QueueItem, QueueLane, QueueSessionSnapshot, RecentlyPlayedEntry,
    RepeatMode, SelectTrackInput, SetSourceVolumeInput, SourceSwitchResult, TrackPlayStatistics,
};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Playback database/coordinator task failed."))?
}

fn source_or_default(source_id: Option<String>) -> String {
    source_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_SOURCE_ID.to_string())
}

#[tauri::command]
pub async fn playback_get_queue(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
) -> AppResult<QueueSessionSnapshot> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?
            .with_conn(|conn| playback::get_queue_snapshot(conn, &sid))
    })
    .await
}

#[tauri::command]
pub async fn playback_enqueue_regular(
    state: State<'_, AppDatabaseState>,
    input: EnqueueTrackInput,
) -> AppResult<QueueItem> {
    let db = state.inner().clone();
    let sid = source_or_default(input.source_id);
    run_blocking(move || {
        db.database()?.with_conn_mut(|conn| {
            playback::enqueue_track(conn, &sid, &input.track_id, QueueLane::Regular)
        })
    })
    .await
}

#[tauri::command]
pub async fn playback_enqueue_priority(
    state: State<'_, AppDatabaseState>,
    input: EnqueueTrackInput,
) -> AppResult<QueueItem> {
    let db = state.inner().clone();
    let sid = source_or_default(input.source_id);
    run_blocking(move || {
        db.database()?.with_conn_mut(|conn| {
            playback::enqueue_track(conn, &sid, &input.track_id, QueueLane::Priority)
        })
    })
    .await
}

#[tauri::command]
pub async fn playback_remove_queue_item(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
    queue_item_id: String,
) -> AppResult<QueueSessionSnapshot> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| playback::remove_queue_item(conn, &sid, &queue_item_id))
    })
    .await
}

#[tauri::command]
pub async fn playback_reorder_queue(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
    lane: QueueLane,
    ordered_item_ids: Vec<String>,
) -> AppResult<QueueSessionSnapshot> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?.with_conn_mut(|conn| {
            playback::reorder_queue_items(conn, &sid, lane, &ordered_item_ids)
        })
    })
    .await
}

#[tauri::command]
pub async fn playback_move_queue_item(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
    queue_item_id: String,
    target_lane: QueueLane,
    target_index: usize,
) -> AppResult<QueueSessionSnapshot> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?.with_conn_mut(|conn| {
            playback::move_queue_item(conn, &sid, &queue_item_id, target_lane, target_index)
        })
    })
    .await
}

#[tauri::command]
pub async fn playback_clear_queue(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
    lane: Option<QueueLane>,
) -> AppResult<QueueSessionSnapshot> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| playback::clear_queue(conn, &sid, lane))
    })
    .await
}

#[tauri::command]
pub async fn playback_set_shuffle(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
    enabled: bool,
) -> AppResult<QueueSessionSnapshot> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| playback::set_shuffle(conn, &sid, enabled, None))
    })
    .await
}

#[tauri::command]
pub async fn playback_set_repeat(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
    repeat_mode: RepeatMode,
) -> AppResult<QueueSessionSnapshot> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?
            .with_conn_mut(|conn| playback::set_repeat_mode(conn, &sid, repeat_mode))
    })
    .await
}

#[tauri::command]
pub async fn playback_get_navigation_history(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
) -> AppResult<Vec<NavigationHistoryEntry>> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?
            .with_conn(|conn| playback::list_navigation_history(conn, &sid))
    })
    .await
}

#[tauri::command]
pub async fn playback_get_history(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
    limit: Option<i64>,
) -> AppResult<Vec<PlaybackHistoryEntry>> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?
            .with_conn(|conn| playback::list_playback_history(conn, &sid, limit))
    })
    .await
}

#[tauri::command]
pub async fn playback_get_recently_played(
    state: State<'_, AppDatabaseState>,
    source_id: Option<String>,
    limit: Option<i64>,
) -> AppResult<Vec<RecentlyPlayedEntry>> {
    let db = state.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || {
        db.database()?
            .with_conn(|conn| playback::list_recently_played(conn, &sid, limit))
    })
    .await
}

#[tauri::command]
pub async fn playback_get_track_stats(
    state: State<'_, AppDatabaseState>,
    track_id: String,
) -> AppResult<TrackPlayStatistics> {
    let db = state.inner().clone();
    run_blocking(move || {
        db.database()?
            .with_conn(|conn| playback::get_track_play_statistics(conn, &track_id))
    })
    .await
}

#[tauri::command]
pub async fn playback_restore_session(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: Option<String>,
) -> AppResult<PlaybackCoordinatorSnapshot> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || coord.restore_session(&sid)).await
}

#[tauri::command]
pub async fn playback_next(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: Option<String>,
) -> AppResult<PlaybackTransitionResult> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || coord.next_track(&sid)).await
}

#[tauri::command]
pub async fn playback_previous(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: Option<String>,
    current_position_ms: u64,
) -> AppResult<PlaybackTransitionResult> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || coord.previous_track(&sid, current_position_ms)).await
}

#[tauri::command]
pub async fn playback_get_state(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: Option<String>,
) -> AppResult<PlaybackCoordinatorSnapshot> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || coord.snapshot(&sid)).await
}

#[tauri::command]
pub async fn playback_select_track(
    coordinator: State<'_, PlaybackCoordinator>,
    input: SelectTrackInput,
) -> AppResult<PlaybackTransitionResult> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(input.source_id);
    let start_playing = input.start_playing.unwrap_or(false);
    run_blocking(move || {
        coord.select_track_or_resolve(
            &sid,
            &input.track_id,
            input.queue_item_id.as_deref(),
            input.file_path.as_deref(),
            start_playing,
        )
    })
    .await
}

#[tauri::command]
pub async fn playback_play(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: Option<String>,
) -> AppResult<PlaybackCoordinatorSnapshot> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || coord.play_current(&sid)).await
}

#[tauri::command]
pub async fn playback_pause(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: Option<String>,
) -> AppResult<PlaybackCoordinatorSnapshot> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || coord.pause_current(&sid)).await
}

#[tauri::command]
pub async fn playback_stop(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: Option<String>,
) -> AppResult<PlaybackCoordinatorSnapshot> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || coord.stop_current(&sid)).await
}

#[tauri::command]
pub async fn playback_seek(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: Option<String>,
    position_ms: u64,
) -> AppResult<PlaybackCoordinatorSnapshot> {
    let coord = coordinator.inner().clone();
    let sid = source_or_default(source_id);
    run_blocking(move || coord.seek_current(&sid, position_ms)).await
}

#[tauri::command]
pub async fn playback_switch_source(
    coordinator: State<'_, PlaybackCoordinator>,
    source_id: String,
) -> AppResult<SourceSwitchResult> {
    let coord = coordinator.inner().clone();
    run_blocking(move || coord.switch_source(&source_id)).await
}

#[tauri::command]
pub async fn playback_set_source_volume(
    coordinator: State<'_, PlaybackCoordinator>,
    input: SetSourceVolumeInput,
) -> AppResult<(i64, bool)> {
    let coord = coordinator.inner().clone();
    run_blocking(move || coord.set_source_volume(&input.source_id, input.volume, input.muted)).await
}
