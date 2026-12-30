use std::sync::{Arc, Mutex};

use serde::Deserialize;
use tauri::State;

use crate::db::{music, playback, youtube as yt_db, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::lyrics::http::CancellationToken;
use crate::music_models::{AddMusicPlaylistEntryInput, MusicPlaylistEntry};
use crate::playback_coordinator::{PlaybackCoordinator, YOUTUBE_MUSIC_SOURCE_ID};
use crate::playback_models::{PlaybackTransitionResult, QueueItem, QueueLane};
use crate::youtube::{StreamCacheStats, YouTubeMusicService, YouTubeTrackMetadata, YtdlpStatus};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("YouTube Music task failed."))?
}

/// Manages active InnerTube search cancellation token without touching playback load cancellation.
#[derive(Clone, Default)]
pub struct YouTubeSearchState {
    active: Arc<Mutex<Option<CancellationToken>>>,
}

impl YouTubeSearchState {
    pub fn begin(&self) -> CancellationToken {
        let token = CancellationToken::new();
        if let Ok(mut guard) = self.active.lock() {
            if let Some(prev) = guard.replace(token.clone()) {
                prev.cancel();
            }
        }
        token
    }

    pub fn cancel(&self) -> bool {
        if let Ok(mut guard) = self.active.lock() {
            if let Some(prev) = guard.take() {
                prev.cancel();
                return true;
            }
        }
        false
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeEnqueueInput {
    pub track: yt_db::UpsertYouTubeTrackInput,
    pub source_id: Option<String>,
    pub lane: Option<QueueLane>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubePlayInput {
    pub track: yt_db::UpsertYouTubeTrackInput,
    pub source_id: Option<String>,
    pub start_playing: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeAddToPlaylistInput {
    pub playlist_id: String,
    pub track: yt_db::UpsertYouTubeTrackInput,
}

fn source_or_youtube(source_id: Option<String>) -> String {
    source_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| YOUTUBE_MUSIC_SOURCE_ID.to_string())
}

#[tauri::command]
pub async fn youtube_get_ytdlp_status(
    service: State<'_, YouTubeMusicService>,
) -> AppResult<YtdlpStatus> {
    let svc = service.inner().clone();
    run_blocking(move || Ok(svc.ytdlp_status())).await
}

#[tauri::command]
pub async fn youtube_set_ytdlp_custom_path(
    db: State<'_, AppDatabaseState>,
    service: State<'_, YouTubeMusicService>,
    path: Option<String>,
) -> AppResult<YtdlpStatus> {
    let db_state = db.inner().clone();
    let svc = service.inner().clone();
    run_blocking(move || {
        let saved = db_state
            .database()?
            .with_conn_mut(|conn| yt_db::set_ytdlp_custom_path(conn, path.as_deref()))?;
        Ok(svc.set_ytdlp_custom_path(saved.ytdlp_custom_path))
    })
    .await
}

#[tauri::command]
pub async fn youtube_search_songs(
    service: State<'_, YouTubeMusicService>,
    search_state: State<'_, YouTubeSearchState>,
    query: String,
    limit: Option<usize>,
) -> AppResult<Vec<YouTubeTrackMetadata>> {
    let svc = service.inner().clone();
    let token = search_state.begin();
    let lim = limit.unwrap_or(20).clamp(1, 50);
    run_blocking(move || svc.search_songs(&query, lim, &token)).await
}

#[tauri::command]
pub fn youtube_cancel_search(search_state: State<'_, YouTubeSearchState>) -> bool {
    search_state.cancel()
}

#[tauri::command]
pub fn youtube_get_cache_stats(service: State<'_, YouTubeMusicService>) -> StreamCacheStats {
    service.cache_stats()
}

#[tauri::command]
pub async fn youtube_clear_cache(
    service: State<'_, YouTubeMusicService>,
) -> AppResult<StreamCacheStats> {
    let svc = service.inner().clone();
    run_blocking(move || {
        svc.cancel_all();
        Ok(svc.clear_cache())
    })
    .await
}

#[tauri::command]
pub async fn youtube_upsert_track(
    db: State<'_, AppDatabaseState>,
    input: yt_db::UpsertYouTubeTrackInput,
) -> AppResult<yt_db::ExternalTrackRecord> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state
            .database()?
            .with_conn_mut(|conn| yt_db::upsert_youtube_track(conn, &input))
    })
    .await
}

#[tauri::command]
pub async fn youtube_list_saved_tracks(
    db: State<'_, AppDatabaseState>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> AppResult<Vec<yt_db::ExternalTrackRecord>> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state
            .database()?
            .with_conn(|conn| yt_db::list_external_tracks(conn, limit.unwrap_or(50), offset.unwrap_or(0)))
    })
    .await
}

#[tauri::command]
pub async fn youtube_get_external_track(
    db: State<'_, AppDatabaseState>,
    track_id: String,
) -> AppResult<Option<yt_db::ExternalTrackRecord>> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state
            .database()?
            .with_conn(|conn| yt_db::get_external_track_by_track_id(conn, &track_id))
    })
    .await
}

#[tauri::command]
pub async fn youtube_play_track(
    db: State<'_, AppDatabaseState>,
    coordinator: State<'_, PlaybackCoordinator>,
    input: YouTubePlayInput,
) -> AppResult<PlaybackTransitionResult> {
    let db_state = db.inner().clone();
    let coord = coordinator.inner().clone();
    let sid = source_or_youtube(input.source_id);
    let start_playing = input.start_playing.unwrap_or(true);
    run_blocking(move || {
        let ext = db_state
            .database()?
            .with_conn_mut(|conn| yt_db::upsert_youtube_track(conn, &input.track))?;
        coord.select_track_or_resolve(&sid, &ext.track_id, None, None, start_playing)
    })
    .await
}

#[tauri::command]
pub async fn youtube_enqueue_track(
    db: State<'_, AppDatabaseState>,
    input: YouTubeEnqueueInput,
) -> AppResult<QueueItem> {
    let db_state = db.inner().clone();
    let sid = source_or_youtube(input.source_id);
    let lane = input.lane.unwrap_or(QueueLane::Regular);
    run_blocking(move || {
        db_state.database()?.with_conn_mut(|conn| {
            let ext = yt_db::upsert_youtube_track(conn, &input.track)?;
            playback::enqueue_track(conn, &sid, &ext.track_id, lane)
        })
    })
    .await
}

#[tauri::command]
pub async fn youtube_add_to_playlist(
    db: State<'_, AppDatabaseState>,
    input: YouTubeAddToPlaylistInput,
) -> AppResult<MusicPlaylistEntry> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state.database()?.with_conn_mut(|conn| {
            let ext = yt_db::upsert_youtube_track(conn, &input.track)?;
            music::add_playlist_entry(
                conn,
                AddMusicPlaylistEntryInput {
                    playlist_id: input.playlist_id,
                    track_id: ext.track_id,
                },
            )
        })
    })
    .await
}
