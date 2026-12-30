use serde::{Deserialize, Serialize};
use std::fmt;

/// Structured error codes for the experimental YouTube Music spike module.
/// Kept local to `youtube/` until UI/IPC contracts are finalized (no changes to `src/services/errors.ts`).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum YouTubeErrorCode {
    YtdlpNotFound,
    InvalidVideoId,
    Cancelled,
    Timeout,
    Network,
    Forbidden,
    SecurityRejected,
    InvalidResponse,
    ProcessFailed,
    StreamTooLarge,
    IoError,
}

impl YouTubeErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::YtdlpNotFound => "YTDLP_NOT_FOUND",
            Self::InvalidVideoId => "INVALID_VIDEO_ID",
            Self::Cancelled => "CANCELLED",
            Self::Timeout => "TIMEOUT",
            Self::Network => "NETWORK_ERROR",
            Self::Forbidden => "FORBIDDEN",
            Self::SecurityRejected => "SECURITY_REJECTED",
            Self::InvalidResponse => "INVALID_RESPONSE",
            Self::ProcessFailed => "PROCESS_FAILED",
            Self::StreamTooLarge => "STREAM_TOO_LARGE",
            Self::IoError => "IO_ERROR",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeError {
    pub code: YouTubeErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

impl YouTubeError {
    pub fn new(code: YouTubeErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn with_details(
        code: YouTubeErrorCode,
        message: impl Into<String>,
        details: impl Into<String>,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            details: Some(details.into()),
        }
    }

    pub fn ytdlp_not_found() -> Self {
        Self::new(
            YouTubeErrorCode::YtdlpNotFound,
            "yt-dlp executable was not found in PATH.",
        )
    }
}

impl fmt::Display for YouTubeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code.as_str(), self.message)
    }
}

impl std::error::Error for YouTubeError {}

pub type YouTubeResult<T> = Result<T, YouTubeError>;

/// Minimal song metadata returned by YouTube Music InnerTube search.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeTrackMetadata {
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<u64>,
    pub thumbnail_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album_browse_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artist_browse_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeTrackBrowseIds {
    pub video_id: String,
    pub album_browse_id: Option<String>,
    pub artist_browse_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeAlbumDetail {
    pub browse_id: String,
    pub title: String,
    pub artist: String,
    pub artist_browse_id: Option<String>,
    pub year: Option<String>,
    pub thumbnail_url: Option<String>,
    pub tracks: Vec<YouTubeTrackMetadata>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeArtistReleaseSummary {
    pub browse_id: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub thumbnail_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeArtistDetail {
    pub browse_id: String,
    pub name: String,
    pub thumbnail_url: Option<String>,
    pub top_songs: Vec<YouTubeTrackMetadata>,
    pub albums: Vec<YouTubeArtistReleaseSummary>,
    pub singles: Vec<YouTubeArtistReleaseSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecentYouTubeAlbumSummary {
    pub key: String,
    pub title: String,
    pub artist: String,
    pub browse_id: Option<String>,
    pub artist_browse_id: Option<String>,
    pub artwork_cache_key: Option<String>,
    pub thumbnail_url: Option<String>,
    pub track_count: usize,
    pub last_played_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecentYouTubeArtistSummary {
    pub key: String,
    pub name: String,
    pub browse_id: Option<String>,
    pub artwork_cache_key: Option<String>,
    pub thumbnail_url: Option<String>,
    pub track_count: usize,
    pub last_played_at: String,
}

/// Validates an InnerTube browse ID (`MPREb_...`, `UC...`, etc.) strictly.
pub fn validate_browse_id(raw: &str) -> YouTubeResult<String> {
    let trimmed = raw.trim();
    if !(6..=64).contains(&trimmed.len())
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(YouTubeError::new(
            YouTubeErrorCode::InvalidVideoId,
            "Invalid YouTube Music browse ID.",
        ));
    }
    Ok(trimmed.to_string())
}

/// Ephemeral resolved audio stream URL + format metadata.
/// Must NEVER be persisted to SQLite — keep only in short-TTL memory cache.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedAudioStream {
    pub video_id: String,
    pub url: String,
    pub format_id: Option<String>,
    pub ext: String,
    pub codec: Option<String>,
    pub bitrate_kbps: Option<f64>,
    pub content_length_bytes: Option<u64>,
    pub duration_ms: Option<u64>,
    pub expires_at_unix: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StreamCacheStats {
    pub entry_count: usize,
    pub total_bytes: u64,
    pub max_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct YtdlpStatus {
    pub available: bool,
    pub source: Option<String>, // "custom" | "path" | None
    pub version: Option<String>,
    pub custom_path: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
}

/// Validates a YouTube video ID strictly (`[A-Za-z0-9_-]{11}`) to prevent CLI or URL injection.
pub fn validate_video_id(raw: &str) -> YouTubeResult<String> {
    let trimmed = raw.trim();
    if trimmed.len() != 11
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(YouTubeError::new(
            YouTubeErrorCode::InvalidVideoId,
            "YouTube video ID must be exactly 11 URL-safe characters.",
        ));
    }
    Ok(trimmed.to_string())
}
