use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;

use crate::db::{youtube as yt_db, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::lyrics::http::CancellationToken;
use crate::media::MediaMetadataService;
use crate::music_models::MusicArtworkSourceKind;
use crate::youtube::http::{download_youtube_thumbnail_bytes, upscale_google_thumbnail_url};
use crate::youtube::innertube::YouTubeMusicSearchClient;
use crate::youtube::models::{
    StreamCacheStats, YouTubeAlbumDetail, YouTubeArtistDetail, YouTubeErrorCode,
    YouTubeTrackBrowseIds, YouTubeTrackMetadata, YtdlpStatus,
};
use crate::youtube::stream_cache::{
    StreamFileCache, DEFAULT_MAX_STREAM_CACHE_BYTES, DEFAULT_MAX_TRACK_BYTES,
};
use crate::youtube::ytdlp::YouTubeStreamResolver;

/// Prepared local temp stream file + fallback duration metadata for `AudioEngine`.
#[derive(Debug, Clone)]
pub struct PreparedYouTubeStream {
    pub file_path: PathBuf,
    pub duration_ms: Option<u64>,
    pub bytes: u64,
    pub from_file_cache: bool,
}

/// Thread-safe backend service coordinating InnerTube search, `yt-dlp` stream resolution,
/// short-TTL in-memory URL caching, bounded temp file caching, cancellation, and pre-resolve.
#[derive(Clone)]
pub struct YouTubeMusicService {
    search_client: Arc<YouTubeMusicSearchClient>,
    resolver: Arc<YouTubeStreamResolver>,
    file_cache: Arc<StreamFileCache>,
    active_token: Arc<Mutex<Option<CancellationToken>>>,
    pre_resolve_token: Arc<Mutex<Option<CancellationToken>>>,
    pre_resolved_video_id: Arc<Mutex<Option<String>>>,
    browse_ids_cache: Arc<Mutex<HashMap<String, YouTubeTrackBrowseIds>>>,
}

impl YouTubeMusicService {
    pub fn new(db: &AppDatabaseState, stream_cache_dir: PathBuf) -> AppResult<Self> {
        let file_cache = StreamFileCache::new(
            stream_cache_dir,
            DEFAULT_MAX_STREAM_CACHE_BYTES,
            DEFAULT_MAX_TRACK_BYTES,
        )
        .map_err(|e| AppError::storage(e.message))?;

        let resolver = YouTubeStreamResolver::new();
        if let Ok(database) = db.database() {
            if let Ok(settings) = database.with_conn(yt_db::get_youtube_settings) {
                resolver.set_custom_executable(settings.ytdlp_custom_path.map(PathBuf::from));
            }
        }

        Ok(Self {
            search_client: Arc::new(YouTubeMusicSearchClient::default()),
            resolver: Arc::new(resolver),
            file_cache: Arc::new(file_cache),
            active_token: Arc::new(Mutex::new(None)),
            pre_resolve_token: Arc::new(Mutex::new(None)),
            pre_resolved_video_id: Arc::new(Mutex::new(None)),
            browse_ids_cache: Arc::new(Mutex::new(HashMap::new())),
        })
    }

    pub fn from_parts(
        resolver: Arc<YouTubeStreamResolver>,
        file_cache: Arc<StreamFileCache>,
    ) -> Self {
        Self {
            search_client: Arc::new(YouTubeMusicSearchClient::default()),
            resolver,
            file_cache,
            active_token: Arc::new(Mutex::new(None)),
            pre_resolve_token: Arc::new(Mutex::new(None)),
            pre_resolved_video_id: Arc::new(Mutex::new(None)),
            browse_ids_cache: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn ytdlp_status(&self) -> YtdlpStatus {
        self.resolver.probe_status()
    }

    pub fn set_ytdlp_custom_path(&self, path: Option<String>) -> YtdlpStatus {
        let cleaned = path
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);
        self.resolver.set_custom_executable(cleaned);
        self.resolver.probe_status()
    }

    pub fn search_songs(
        &self,
        query: &str,
        limit: usize,
        token: &CancellationToken,
    ) -> AppResult<Vec<YouTubeTrackMetadata>> {
        let items = self
            .search_client
            .search_songs(query, limit, token)
            .map_err(|e| AppError::storage(format!("[{}] {}", e.code.as_str(), e.message)))?;
        self.remember_tracks_browse_ids(&items);
        Ok(items)
    }

    pub fn get_album_detail(
        &self,
        browse_id: &str,
        token: &CancellationToken,
    ) -> AppResult<YouTubeAlbumDetail> {
        let detail = self
            .search_client
            .get_album_detail(browse_id, token)
            .map_err(|e| AppError::storage(format!("[{}] {}", e.code.as_str(), e.message)))?;
        self.remember_tracks_browse_ids(&detail.tracks);
        Ok(detail)
    }

    pub fn get_artist_detail(
        &self,
        browse_id: &str,
        token: &CancellationToken,
    ) -> AppResult<YouTubeArtistDetail> {
        let detail = self
            .search_client
            .get_artist_detail(browse_id, token)
            .map_err(|e| AppError::storage(format!("[{}] {}", e.code.as_str(), e.message)))?;
        self.remember_tracks_browse_ids(&detail.top_songs);
        Ok(detail)
    }

    pub fn remember_browse_ids(
        &self,
        video_id: &str,
        album_browse_id: Option<String>,
        artist_browse_id: Option<String>,
    ) {
        if album_browse_id.is_none() && artist_browse_id.is_none() {
            return;
        }
        if let Ok(mut guard) = self.browse_ids_cache.lock() {
            if guard.len() >= 256 && !guard.contains_key(video_id) {
                if let Some(first_key) = guard.keys().next().cloned() {
                    guard.remove(&first_key);
                }
            }
            let entry = guard.entry(video_id.to_string()).or_insert_with(|| YouTubeTrackBrowseIds {
                video_id: video_id.to_string(),
                album_browse_id: None,
                artist_browse_id: None,
            });
            if album_browse_id.is_some() {
                entry.album_browse_id = album_browse_id;
            }
            if artist_browse_id.is_some() {
                entry.artist_browse_id = artist_browse_id;
            }
        }
    }

    fn remember_tracks_browse_ids(&self, tracks: &[YouTubeTrackMetadata]) {
        for t in tracks {
            self.remember_browse_ids(
                &t.video_id,
                t.album_browse_id.clone(),
                t.artist_browse_id.clone(),
            );
        }
    }

    pub fn get_track_browse_ids(&self, video_id: &str) -> Option<YouTubeTrackBrowseIds> {
        self.browse_ids_cache
            .lock()
            .ok()
            .and_then(|g| g.get(video_id).cloned())
    }

    /// Resolves `album_browse_id` and `artist_browse_id` for a YouTube Music track,
    /// checking the in-memory cache first and falling back to an InnerTube song search
    /// by `title` + `artist` (matching `video_id` first, then best title/artist match).
    pub fn resolve_track_browse_ids(
        &self,
        video_id: &str,
        title: &str,
        artist: &str,
        token: &CancellationToken,
    ) -> Option<YouTubeTrackBrowseIds> {
        if let Some(cached) = self.get_track_browse_ids(video_id) {
            if cached.album_browse_id.is_some() && cached.artist_browse_id.is_some() {
                return Some(cached);
            }
        }

        let query = format!("{} {}", title.trim(), artist.trim()).trim().to_string();
        if query.is_empty() {
            return self.get_track_browse_ids(video_id);
        }

        let results = self.search_songs(&query, 8, token).ok()?;
        let matched = results
            .iter()
            .find(|r| r.video_id == video_id)
            .or_else(|| {
                let t_low = title.trim().to_ascii_lowercase();
                let a_low = artist.trim().to_ascii_lowercase();
                results.iter().find(|r| {
                    r.title.to_ascii_lowercase() == t_low
                        && (!a_low.is_empty() && r.artist.to_ascii_lowercase().contains(&a_low))
                })
            })
            .or_else(|| results.first())?;

        self.remember_browse_ids(
            video_id,
            matched.album_browse_id.clone(),
            matched.artist_browse_id.clone(),
        );
        self.get_track_browse_ids(video_id).or_else(|| {
            Some(YouTubeTrackBrowseIds {
                video_id: video_id.to_string(),
                album_browse_id: matched.album_browse_id.clone(),
                artist_browse_id: matched.artist_browse_id.clone(),
            })
        })
    }

    /// Downloads the upscaled YouTube Music thumbnail (`=w544-h544`) via HTTPS Rust transport,
    /// stores it inside ORBIT's local `artwork_cache`, and links `artwork_cache_key` onto both
    /// `music_external_tracks` and `music_tracks`. Best-effort (never blocks playback on failure).
    pub fn ensure_track_artwork_cached(
        &self,
        db: &AppDatabaseState,
        media: &MediaMetadataService,
        track_id: &str,
        thumbnail_url_hint: Option<&str>,
    ) -> Option<String> {
        let existing = db
            .database()
            .ok()
            .and_then(|d| d.with_conn(|conn| yt_db::get_external_track_by_track_id(conn, track_id)).ok())
            .flatten();

        if let Some(ref rec) = existing {
            if let Some(ref key) = rec.artwork_cache_key {
                if media.cache().get_live_entry(key).ok().flatten().is_some() {
                    return Some(key.clone());
                }
            }
        }

        let raw_url = thumbnail_url_hint
            .or_else(|| existing.as_ref().and_then(|r| r.thumbnail_url.as_deref()))?;
        let upscaled = upscale_google_thumbnail_url(raw_url);
        let token = CancellationToken::new();
        let bytes = download_youtube_thumbnail_bytes(&upscaled, &token).ok()?;
        let entry = media
            .cache()
            .store_bytes(&bytes, MusicArtworkSourceKind::Track)
            .ok()?;
        let _ = db.database().and_then(|d| {
            d.with_conn_mut(|conn| {
                yt_db::update_external_track_artwork_cache_key(conn, track_id, Some(&entry.cache_key))
            })
        });
        Some(entry.cache_key)
    }

    pub fn cache_stats(&self) -> StreamCacheStats {
        self.file_cache.stats()
    }

    pub fn clear_cache(&self) -> StreamCacheStats {
        self.resolver.cache().clear();
        self.file_cache.cleanup_all();
        if let Ok(mut g) = self.pre_resolved_video_id.lock() {
            *g = None;
        }
        self.file_cache.stats()
    }

    /// Cancels any active resolve/download operation (used when user rapidly skips/changes songs).
    pub fn cancel_active(&self) {
        if let Ok(mut guard) = self.active_token.lock() {
            if let Some(tok) = guard.take() {
                tok.cancel();
            }
        }
    }

    pub fn cancel_pre_resolve(&self) {
        if let Ok(mut guard) = self.pre_resolve_token.lock() {
            if let Some(tok) = guard.take() {
                tok.cancel();
            }
        }
    }

    pub fn cancel_all(&self) {
        self.cancel_active();
        self.cancel_pre_resolve();
    }

    /// Installs a fresh cancellation token as the active playback load token,
    /// immediately cancelling any prior in-flight `yt-dlp` or `curl` child process.
    pub fn begin_active_token(&self) -> CancellationToken {
        let fresh = CancellationToken::new();
        if let Ok(mut guard) = self.active_token.lock() {
            if let Some(prev) = guard.replace(fresh.clone()) {
                prev.cancel();
            }
        }
        fresh
    }

    /// Resolves (with short-TTL in-memory URL cache) and downloads a YouTube Music stream
    /// into the bounded temp file cache. Invalidates the cached URL and re-resolves ONCE
    /// if the CDN responds with HTTP `403`.
    pub fn prepare_track_for_playback(
        &self,
        video_id: &str,
        duration_hint_ms: Option<u64>,
        token: &CancellationToken,
    ) -> AppResult<PreparedYouTubeStream> {
        for attempt in 0..=1 {
            if token.is_cancelled() {
                return Err(AppError::file_unavailable(
                    "YouTubeStream",
                    "Audio stream loading was cancelled.",
                ));
            }
            let (resolved, _) = self
                .resolver
                .resolve_audio_stream(video_id, token)
                .map_err(|e| {
                    AppError::file_unavailable(
                        "YouTubeStream",
                        format!("[{}] {}", e.code.as_str(), e.message),
                    )
                })?;

            match self.file_cache.get_or_download(&resolved, token) {
                Ok((path, bytes, from_cache)) => {
                    let duration_ms = duration_hint_ms.or(resolved.duration_ms);
                    return Ok(PreparedYouTubeStream {
                        file_path: path,
                        duration_ms,
                        bytes,
                        from_file_cache: from_cache,
                    });
                }
                Err(err) if err.code == YouTubeErrorCode::Forbidden && attempt == 0 => {
                    // Evict stale signed URL from memory cache and re-resolve once via yt-dlp.
                    self.resolver.invalidate(video_id);
                    continue;
                }
                Err(err) => {
                    return Err(AppError::file_unavailable(
                        "YouTubeStream",
                        format!("[{}] {}", err.code.as_str(), err.message),
                    ));
                }
            }
        }

        Err(AppError::file_unavailable(
            "YouTubeStream",
            "Could not prepare YouTube Music stream for playback.",
        ))
    }

    /// Schedules a lightweight background `yt-dlp` URL pre-resolve for the upcoming
    /// queue item (~15–20s before EOF) so transitions start immediately.
    /// Deduplicated per `video_id`; cancels any previous pre-resolve.
    pub fn pre_resolve_next(&self, video_id: String) {
        if let Ok(mut last) = self.pre_resolved_video_id.lock() {
            if last.as_deref() == Some(video_id.as_str())
                && self.resolver.cache().get(&video_id).is_some()
            {
                return;
            }
            *last = Some(video_id.clone());
        }

        let token = CancellationToken::new();
        if let Ok(mut guard) = self.pre_resolve_token.lock() {
            if let Some(prev) = guard.replace(token.clone()) {
                prev.cancel();
            }
        }

        let resolver = Arc::clone(&self.resolver);
        let _ = thread::Builder::new()
            .name("orbit-yt-preresolve".to_string())
            .spawn(move || {
                let _ = resolver.resolve_audio_stream(&video_id, &token);
            });
    }

    pub fn shutdown(&self) {
        self.cancel_all();
        self.file_cache.cleanup_all();
    }
}
