pub mod embedded;
pub mod http;
pub mod models;
pub mod parser;
pub mod provider_coordinator;
pub mod providers;
pub mod service;
pub mod sidecar;

pub use embedded::{embedded_status_hint, extract_embedded_lyrics, EmbeddedLyricsResult};
pub use http::{
    encode_query_component, execute_with_redirect_policy, format_curl_resolve_arg,
    parse_raw_http_response, parse_retry_after_header, validate_and_resolve_provider_url,
    validate_provider_url, CancellationToken, CurlHttpTransport, HttpError, HttpRequest,
    HttpResponse, HttpTransport, ValidatedProviderTarget, DEFAULT_CONNECT_TIMEOUT_SECS,
    DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_TOTAL_TIMEOUT_SECS,
};
pub use models::{
    validate_lyrics_input, LyricsFormat, LyricsInstrumentalEvidence, LyricsProvenance,
    LyricsSourceKind, LyricsStatus, LyricsSyncKind, LyricsUpsertOutcome, ParsedLyrics,
    ParsedLyricsLine, ParsedLyricsWord, TrackLyricsRecord, UpsertTrackLyricsInput,
    MAX_LYRICS_OFFSET_MS, MAX_RAW_LYRICS_BYTES, MIN_LYRICS_OFFSET_MS, PARSED_LYRICS_SCHEMA_VERSION,
};
pub use parser::{
    normalize_lyrics_text, parse_enhanced_lrc_lyrics, parse_lrc_lyrics, parse_lyrics_auto,
    parse_plain_lyrics, parse_ttml_lyrics, serialize_enhanced_lrc, serialize_lrc, LyricsMetadata,
    LyricsParseError, ParsedLyricsDocument,
};
pub use provider_coordinator::{
    persist_provider_candidate, LyricsProviderCoordinator, ProviderPersistOutcome,
    ProviderRequestResult,
};
pub use providers::{
    compute_match_confidence, list_provider_descriptors, LrclibProvider, LyricsLookupQuery,
    LyricsProvider, MatchConfidence, ProviderAvailability, ProviderDescriptor, ProviderErrorKind,
    ProviderFetchOutcome, ProviderLyricsCandidate, LRCLIB_ALLOWED_HOSTS, LRCLIB_BASE_URL,
    LRCLIB_PROVIDER_ID, LRCLIB_PROVIDER_NAME, ORBIT_USER_AGENT,
};
pub use service::{
    persist_local_lyrics, resolve_from_user_file, resolve_local_lyrics, LocalLyricsResolution,
    LocalPersistOutcome,
};
pub use sidecar::{
    find_matching_sidecar, load_lyrics_file, load_sidecar_for_audio, LocalFileLyricsResult,
    SUPPORTED_SIDECAR_EXTENSIONS,
};
