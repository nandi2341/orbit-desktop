use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;

use crate::db::{youtube as yt_db, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::lyrics::http::CancellationToken;
use crate::youtube::innertube::YouTubeMusicSearchClient;
use crate::youtube::models::{
    StreamCacheStats, YouTubeErrorCode, YouTubeTrackMetadata, YtdlpStatus,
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
        self.search_client
            .search_songs(query, limit, token)
            .map_err(|e| AppError::storage(format!("[{}] {}", e.code.as_str(), e.message)))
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
