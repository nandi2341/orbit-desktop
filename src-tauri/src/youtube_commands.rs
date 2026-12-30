use std::sync::{Arc, Mutex};

use serde::Deserialize;
use tauri::State;

use crate::db::{music, playback, youtube as yt_db, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::lyrics::http::CancellationToken;
use crate::media::MediaMetadataService;
use crate::music_models::{AddMusicPlaylistEntryInput, MusicPlaylistEntry};
use crate::playback_coordinator::{PlaybackCoordinator, YOUTUBE_MUSIC_SOURCE_ID};
use crate::playback_models::{PlaybackTransitionResult, QueueItem, QueueLane};
use crate::youtube::{
    RecentYouTubeAlbumSummary, RecentYouTubeArtistSummary, StreamCacheStats, YouTubeAlbumDetail,
    YouTubeArtistDetail, YouTubeMusicService, YouTubeTrackBrowseIds, YouTubeTrackMetadata,
    YtdlpStatus,
};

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
    media: State<'_, MediaMetadataService>,
    service: State<'_, YouTubeMusicService>,
    input: yt_db::UpsertYouTubeTrackInput,
) -> AppResult<yt_db::ExternalTrackRecord> {
    let db_state = db.inner().clone();
    let media_svc = media.inner().clone();
    let yt_svc = service.inner().clone();
    run_blocking(move || {
        let mut ext = db_state
            .database()?
            .with_conn_mut(|conn| yt_db::upsert_youtube_track(conn, &input))?;
        if let Some(key) = yt_svc.ensure_track_artwork_cached(
            &db_state,
            &media_svc,
            &ext.track_id,
            input.thumbnail_url.as_deref(),
        ) {
            ext.artwork_cache_key = Some(key);
        }
        Ok(ext)
    })
    .await
}

#[tauri::command]
pub async fn youtube_ensure_artwork(
    db: State<'_, AppDatabaseState>,
    media: State<'_, MediaMetadataService>,
    service: State<'_, YouTubeMusicService>,
    track_id: String,
) -> AppResult<Option<String>> {
    let db_state = db.inner().clone();
    let media_svc = media.inner().clone();
    let yt_svc = service.inner().clone();
    run_blocking(move || {
        Ok(yt_svc.ensure_track_artwork_cached(&db_state, &media_svc, &track_id, None))
    })
    .await
}

#[tauri::command]
pub async fn youtube_get_album_detail(
    service: State<'_, YouTubeMusicService>,
    browse_id: String,
) -> AppResult<YouTubeAlbumDetail> {
    let svc = service.inner().clone();
    let token = CancellationToken::new();
    run_blocking(move || svc.get_album_detail(&browse_id, &token)).await
}

#[tauri::command]
pub async fn youtube_get_artist_detail(
    service: State<'_, YouTubeMusicService>,
    browse_id: String,
) -> AppResult<YouTubeArtistDetail> {
    let svc = service.inner().clone();
    let token = CancellationToken::new();
    run_blocking(move || svc.get_artist_detail(&browse_id, &token)).await
}

#[tauri::command]
pub fn youtube_get_track_browse_ids(
    service: State<'_, YouTubeMusicService>,
    video_id: String,
) -> Option<YouTubeTrackBrowseIds> {
    service.get_track_browse_ids(&video_id)
}

#[tauri::command]
pub async fn youtube_resolve_track_browse_ids(
    service: State<'_, YouTubeMusicService>,
    video_id: String,
    title: String,
    artist: String,
) -> AppResult<Option<YouTubeTrackBrowseIds>> {
    let svc = service.inner().clone();
    let token = CancellationToken::new();
    run_blocking(move || Ok(svc.resolve_track_browse_ids(&video_id, &title, &artist, &token))).await
}

#[tauri::command]
pub async fn youtube_list_recent_albums(
    db: State<'_, AppDatabaseState>,
    service: State<'_, YouTubeMusicService>,
    limit: Option<usize>,
) -> AppResult<Vec<RecentYouTubeAlbumSummary>> {
    let db_state = db.inner().clone();
    let yt_svc = service.inner().clone();
    let max_items = limit.unwrap_or(20).clamp(1, 20);
    run_blocking(move || {
        let rows = db_state
            .database()?
            .with_conn(|conn| yt_db::list_played_youtube_tracks(conn, 200))?;
        let mut by_key = std::collections::HashMap::<String, RecentYouTubeAlbumSummary>::new();
        let mut order = Vec::<String>::new();

        for row in rows {
            let album_title = row.album.trim();
            if album_title.is_empty() || album_title.eq_ignore_ascii_case("unknown album") {
                continue;
            }
            let artist_name = row.artist.trim();
            let cached_ids = yt_svc.get_track_browse_ids(&row.video_id);
            let album_bid = cached_ids.as_ref().and_then(|i| i.album_browse_id.clone());
            let artist_bid = cached_ids.as_ref().and_then(|i| i.artist_browse_id.clone());
            let key = album_bid.clone().unwrap_or_else(|| {
                format!(
                    "{}::{}",
                    album_title.to_ascii_lowercase(),
                    artist_name.to_ascii_lowercase()
                )
            });

            if let Some(existing) = by_key.get_mut(&key) {
                existing.track_count += 1;
                if existing.artwork_cache_key.is_none() {
                    existing.artwork_cache_key = row.artwork_cache_key;
                }
                if existing.thumbnail_url.is_none() {
                    existing.thumbnail_url = row.thumbnail_url;
                }
                if existing.browse_id.is_none() {
                    existing.browse_id = album_bid;
                }
                if existing.artist_browse_id.is_none() {
                    existing.artist_browse_id = artist_bid;
                }
            } else {
                if order.len() >= max_items {
                    continue;
                }
                order.push(key.clone());
                by_key.insert(
                    key.clone(),
                    RecentYouTubeAlbumSummary {
                        key,
                        title: album_title.to_string(),
                        artist: if artist_name.is_empty() {
                            "Unknown Artist".to_string()
                        } else {
                            artist_name.to_string()
                        },
                        browse_id: album_bid,
                        artist_browse_id: artist_bid,
                        artwork_cache_key: row.artwork_cache_key,
                        thumbnail_url: row.thumbnail_url,
                        track_count: 1,
                        last_played_at: row.last_played_at,
                    },
                );
            }
        }

        Ok(order
            .into_iter()
            .filter_map(|k| by_key.remove(&k))
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn youtube_list_recent_artists(
    db: State<'_, AppDatabaseState>,
    service: State<'_, YouTubeMusicService>,
    limit: Option<usize>,
) -> AppResult<Vec<RecentYouTubeArtistSummary>> {
    let db_state = db.inner().clone();
    let yt_svc = service.inner().clone();
    let max_items = limit.unwrap_or(20).clamp(1, 20);
    run_blocking(move || {
        let rows = db_state
            .database()?
            .with_conn(|conn| yt_db::list_played_youtube_tracks(conn, 200))?;
        let mut by_key = std::collections::HashMap::<String, RecentYouTubeArtistSummary>::new();
        let mut order = Vec::<String>::new();

        for row in rows {
            let artist_name = row.artist.trim();
            if artist_name.is_empty() {
                continue;
            }
            let cached_ids = yt_svc.get_track_browse_ids(&row.video_id);
            let artist_bid = cached_ids.as_ref().and_then(|i| i.artist_browse_id.clone());
            let key = artist_bid
                .clone()
                .unwrap_or_else(|| artist_name.to_ascii_lowercase());

            if let Some(existing) = by_key.get_mut(&key) {
                existing.track_count += 1;
                if existing.artwork_cache_key.is_none() {
                    existing.artwork_cache_key = row.artwork_cache_key;
                }
                if existing.thumbnail_url.is_none() {
                    existing.thumbnail_url = row.thumbnail_url;
                }
                if existing.browse_id.is_none() {
                    existing.browse_id = artist_bid;
                }
            } else {
                if order.len() >= max_items {
                    continue;
                }
                order.push(key.clone());
                by_key.insert(
                    key.clone(),
                    RecentYouTubeArtistSummary {
                        key,
                        name: artist_name.to_string(),
                        browse_id: artist_bid,
                        artwork_cache_key: row.artwork_cache_key,
                        thumbnail_url: row.thumbnail_url,
                        track_count: 1,
                        last_played_at: row.last_played_at,
                    },
                );
            }
        }

        Ok(order
            .into_iter()
            .filter_map(|k| by_key.remove(&k))
            .collect())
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
    media: State<'_, MediaMetadataService>,
    service: State<'_, YouTubeMusicService>,
    coordinator: State<'_, PlaybackCoordinator>,
    input: YouTubePlayInput,
) -> AppResult<PlaybackTransitionResult> {
    let db_state = db.inner().clone();
    let media_svc = media.inner().clone();
    let yt_svc = service.inner().clone();
    let coord = coordinator.inner().clone();
    let sid = source_or_youtube(input.source_id);
    let start_playing = input.start_playing.unwrap_or(true);
    run_blocking(move || {
        let ext = db_state
            .database()?
            .with_conn_mut(|conn| yt_db::upsert_youtube_track(conn, &input.track))?;
        let _ = yt_svc.ensure_track_artwork_cached(
            &db_state,
            &media_svc,
            &ext.track_id,
            input.track.thumbnail_url.as_deref(),
        );
        coord.select_track_or_resolve(&sid, &ext.track_id, None, None, start_playing)
    })
    .await
}

#[tauri::command]
pub async fn youtube_enqueue_track(
    db: State<'_, AppDatabaseState>,
    media: State<'_, MediaMetadataService>,
    service: State<'_, YouTubeMusicService>,
    input: YouTubeEnqueueInput,
) -> AppResult<QueueItem> {
    let db_state = db.inner().clone();
    let media_svc = media.inner().clone();
    let yt_svc = service.inner().clone();
    let sid = source_or_youtube(input.source_id);
    let lane = input.lane.unwrap_or(QueueLane::Regular);
    run_blocking(move || {
        let (ext, item) = db_state.database()?.with_conn_mut(|conn| {
            let ext = yt_db::upsert_youtube_track(conn, &input.track)?;
            let item = playback::enqueue_track(conn, &sid, &ext.track_id, lane)?;
            Ok((ext, item))
        })?;
        let _ = yt_svc.ensure_track_artwork_cached(
            &db_state,
            &media_svc,
            &ext.track_id,
            input.track.thumbnail_url.as_deref(),
        );
        Ok(item)
    })
    .await
}

#[tauri::command]
pub async fn youtube_add_to_playlist(
    db: State<'_, AppDatabaseState>,
    media: State<'_, MediaMetadataService>,
    service: State<'_, YouTubeMusicService>,
    input: YouTubeAddToPlaylistInput,
) -> AppResult<MusicPlaylistEntry> {
    let db_state = db.inner().clone();
    let media_svc = media.inner().clone();
    let yt_svc = service.inner().clone();
    run_blocking(move || {
        let (ext, entry) = db_state.database()?.with_conn_mut(|conn| {
            let ext = yt_db::upsert_youtube_track(conn, &input.track)?;
            let entry = music::add_playlist_entry(
                conn,
                AddMusicPlaylistEntryInput {
                    playlist_id: input.playlist_id,
                    track_id: ext.track_id.clone(),
                },
            )?;
            Ok((ext, entry))
        })?;
        let _ = yt_svc.ensure_track_artwork_cached(
            &db_state,
            &media_svc,
            &ext.track_id,
            input.track.thumbnail_url.as_deref(),
        );
        Ok(entry)
    })
    .await
}
