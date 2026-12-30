use tauri::State;

use crate::error::{AppError, AppResult};
use crate::media::{
    ArtistArtworkSearchResult, ArtistArtworkUpdateResult, ArtworkCacheStats, ArtworkClearResult,
    BackfillArtworkSummary, MediaMetadataService, PlaylistArtworkUpdateResult, ResolvedArtwork,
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

#[tauri::command]
pub async fn media_backfill_missing_artwork(
    media: State<'_, MediaMetadataService>,
) -> AppResult<BackfillArtworkSummary> {
    let svc = media.inner().clone();
    run_blocking(move || svc.backfill_missing_artwork()).await
}

#[tauri::command]
pub async fn media_set_artist_artwork_base64(
    media: State<'_, MediaMetadataService>,
    artist_id: String,
    image_base64: String,
) -> AppResult<ArtistArtworkUpdateResult> {
    let svc = media.inner().clone();
    run_blocking(move || svc.set_artist_artwork_base64(&artist_id, &image_base64)).await
}

#[tauri::command]
pub async fn media_search_artist_artwork(
    media: State<'_, MediaMetadataService>,
    query: String,
) -> AppResult<Vec<ArtistArtworkSearchResult>> {
    let svc = media.inner().clone();
    run_blocking(move || svc.search_artist_artwork(&query)).await
}

#[tauri::command]
pub async fn media_fetch_artist_artwork_preview(
    media: State<'_, MediaMetadataService>,
    image_url: String,
) -> AppResult<String> {
    let svc = media.inner().clone();
    run_blocking(move || svc.fetch_artist_artwork_preview(&image_url)).await
}

#[tauri::command]
pub async fn media_import_artist_artwork_url(
    media: State<'_, MediaMetadataService>,
    artist_id: String,
    image_url: String,
    attribution: Option<String>,
    source_url: Option<String>,
) -> AppResult<ArtistArtworkUpdateResult> {
    let svc = media.inner().clone();
    run_blocking(move || {
        svc.import_artist_artwork_url(&artist_id, &image_url, attribution, source_url)
    })
    .await
}

#[tauri::command]
pub async fn media_clear_artist_artwork(
    media: State<'_, MediaMetadataService>,
    artist_id: String,
) -> AppResult<ArtistArtworkUpdateResult> {
    let svc = media.inner().clone();
    run_blocking(move || svc.clear_artist_artwork(&artist_id)).await
}

#[tauri::command]
pub async fn media_set_playlist_artwork_base64(
    media: State<'_, MediaMetadataService>,
    playlist_id: String,
    image_base64: String,
) -> AppResult<PlaylistArtworkUpdateResult> {
    let svc = media.inner().clone();
    run_blocking(move || svc.set_playlist_artwork_base64(&playlist_id, &image_base64)).await
}

#[tauri::command]
pub async fn media_clear_playlist_artwork(
    media: State<'_, MediaMetadataService>,
    playlist_id: String,
) -> AppResult<PlaylistArtworkUpdateResult> {
    let svc = media.inner().clone();
    run_blocking(move || svc.clear_playlist_artwork(&playlist_id)).await
}
