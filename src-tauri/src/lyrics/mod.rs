pub mod embedded;
pub mod models;
pub mod parser;
pub mod service;
pub mod sidecar;

pub use embedded::{embedded_status_hint, extract_embedded_lyrics, EmbeddedLyricsResult};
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
pub use service::{
    persist_local_lyrics, resolve_from_user_file, resolve_local_lyrics, LocalLyricsResolution,
    LocalPersistOutcome,
};
pub use sidecar::{
    find_matching_sidecar, load_lyrics_file, load_sidecar_for_audio, LocalFileLyricsResult,
    SUPPORTED_SIDECAR_EXTENSIONS,
};
