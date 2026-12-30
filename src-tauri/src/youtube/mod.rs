pub mod http;
pub mod innertube;
pub mod models;
pub mod service;
pub mod stream_cache;
pub mod ytdlp;

pub use http::{
    download_https_stream_to_file, download_youtube_thumbnail_bytes,
    execute_stream_download_policy, resolve_and_validate_stream_redirect,
    upscale_google_thumbnail_url, validate_googlevideo_url, validate_youtube_thumbnail_url,
    CurlPostTransport, PostRequest, PostTransport, StreamAttemptOutcome,
    DEFAULT_CONNECT_TIMEOUT_SECS, DEFAULT_SEARCH_MAX_BYTES, DEFAULT_SEARCH_TIMEOUT_SECS,
    MAX_STREAM_REDIRECTS, MAX_TRANSIENT_RETRIES,
};
pub use innertube::{
    parse_album_browse_response, parse_artist_browse_response, parse_duration_ms,
    parse_search_response, YouTubeMusicSearchClient, INNERTUBE_BROWSE_URL, INNERTUBE_SEARCH_URL,
    SONGS_FILTER_PARAMS, YOUTUBE_MUSIC_ALLOWED_HOSTS, YOUTUBE_MUSIC_ORIGIN,
};
pub use models::{
    validate_browse_id, validate_video_id, RecentYouTubeAlbumSummary,
    RecentYouTubeArtistSummary, ResolvedAudioStream, StreamCacheStats, YouTubeAlbumDetail,
    YouTubeArtistDetail, YouTubeArtistReleaseSummary, YouTubeError, YouTubeErrorCode,
    YouTubeResult, YouTubeTrackBrowseIds, YouTubeTrackMetadata, YtdlpStatus,
};
pub use service::{PreparedYouTubeStream, YouTubeMusicService};
pub use stream_cache::{
    StreamFileCache, DEFAULT_DOWNLOAD_TIMEOUT_SECS, DEFAULT_MAX_STREAM_CACHE_BYTES,
    DEFAULT_MAX_TRACK_BYTES,
};
pub use ytdlp::{
    detect_ytdlp_executable, detect_ytdlp_in_paths, extract_expire_unix, parse_ytdlp_print_output,
    StreamUrlCache, YouTubeStreamResolver, DEFAULT_FORMAT_SELECTOR, DEFAULT_RESOLVE_TIMEOUT_SECS,
    DEFAULT_STREAM_URL_TTL, MAX_URL_CACHE_ENTRIES,
};
