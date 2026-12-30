pub mod http;
pub mod innertube;
pub mod models;
pub mod stream_cache;
pub mod ytdlp;

pub use http::{
    download_https_stream_to_file, validate_googlevideo_url, CurlPostTransport, PostRequest,
    PostTransport, DEFAULT_CONNECT_TIMEOUT_SECS, DEFAULT_SEARCH_MAX_BYTES,
    DEFAULT_SEARCH_TIMEOUT_SECS,
};
pub use innertube::{
    parse_duration_ms, parse_search_response, YouTubeMusicSearchClient, INNERTUBE_SEARCH_URL,
    SONGS_FILTER_PARAMS, YOUTUBE_MUSIC_ALLOWED_HOSTS, YOUTUBE_MUSIC_ORIGIN,
};
pub use models::{
    validate_video_id, ResolvedAudioStream, StreamCacheStats, YouTubeError, YouTubeErrorCode,
    YouTubeResult, YouTubeTrackMetadata,
};
pub use stream_cache::{
    StreamFileCache, DEFAULT_DOWNLOAD_TIMEOUT_SECS, DEFAULT_MAX_STREAM_CACHE_BYTES,
    DEFAULT_MAX_TRACK_BYTES,
};
pub use ytdlp::{
    detect_ytdlp_executable, detect_ytdlp_in_paths, extract_expire_unix, parse_ytdlp_print_output,
    StreamUrlCache, YouTubeStreamResolver, DEFAULT_FORMAT_SELECTOR, DEFAULT_RESOLVE_TIMEOUT_SECS,
    DEFAULT_STREAM_URL_TTL, MAX_URL_CACHE_ENTRIES,
};
