use tauri::State;

use crate::error::{AppError, AppResult};
use crate::media::{
    ArtworkCacheStats, ArtworkClearResult, MediaMetadataService, ResolvedArtwork,
    TrackMetadataEditResult, TrackMetadataView, UpdateTrackMetadataInput,
};

async fn run_blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Metadata/artwork task failed."))?
}

#[tauri::command]
pub async fn media_get_track_metadata(
    media: State<'_, MediaMetadataService>,
    track_id: String,
) -> AppResult<TrackMetadataView> {
    let svc = media.inner().clone();
    run_blocking(move || svc.get_track_metadata(&track_id)).await
}

#[tauri::command]
pub async fn media_extract_track_metadata(
    media: State<'_, MediaMetadataService>,
    track_id: String,
    persist_refresh: Option<bool>,
) -> AppResult<TrackMetadataView> {
    let svc = media.inner().clone();
    let persist = persist_refresh.unwrap_or(false);
    run_blocking(move || svc.extract_track_metadata(&track_id, persist)).await
}

#[tauri::command]
pub async fn media_update_track_metadata(
    media: State<'_, MediaMetadataService>,
    input: UpdateTrackMetadataInput,
) -> AppResult<TrackMetadataEditResult> {
    let svc = media.inner().clone();
    run_blocking(move || svc.update_track_metadata(input)).await
}

#[tauri::command]
pub async fn media_resolve_track_artwork(
    media: State<'_, MediaMetadataService>,
    track_id: String,
) -> AppResult<ResolvedArtwork> {
    let svc = media.inner().clone();
    run_blocking(move || svc.resolve_track_artwork(&track_id)).await
}

#[tauri::command]
pub async fn media_refresh_track_artwork(
    media: State<'_, MediaMetadataService>,
    track_id: String,
) -> AppResult<ResolvedArtwork> {
    let svc = media.inner().clone();
    run_blocking(move || svc.refresh_track_artwork(&track_id)).await
}

#[tauri::command]
pub async fn media_get_artwork_cache_stats(
    media: State<'_, MediaMetadataService>,
) -> AppResult<ArtworkCacheStats> {
    let svc = media.inner().clone();
    run_blocking(move || svc.artwork_cache_stats()).await
}

#[tauri::command]
pub async fn media_clear_artwork_cache(
    media: State<'_, MediaMetadataService>,
) -> AppResult<ArtworkClearResult> {
    let svc = media.inner().clone();
    run_blocking(move || svc.clear_artwork_cache()).await
}
