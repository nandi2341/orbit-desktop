use serde::{Deserialize, Serialize};

use crate::models::deserialize_double_option;
use crate::music_models::{
    MusicArtworkMimeType, MusicFileStatus, MusicFormatStatus, MusicTrackDetail,
    MusicTrackMetadataField,
};

pub const MAX_CONCURRENT_MEDIA_JOBS: usize = 2;
pub const ARTWORK_CACHE_MAX_BYTES: u64 = 250 * 1024 * 1024;
pub const MAX_ARTWORK_BYTES: usize = 10 * 1024 * 1024;
pub const MAX_ARTWORK_DIMENSION: u32 = 8_192;
pub const ARTWORK_PROTOCOL_SCHEME: &str = "orbit-artwork";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MetadataEditMode {
    DatabaseOnly,
    EmbeddedAndDatabase,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedTrackMetadata {
    pub track_id: Option<String>,
    pub title: Option<String>,
    pub artist_name: Option<String>,
    pub album_title: Option<String>,
    pub album_artist: Option<String>,
    pub genre: Option<String>,
    pub track_number: Option<i64>,
    pub disc_number: Option<i64>,
    pub year: Option<i64>,
    pub comment: Option<String>,
    pub duration_ms: Option<i64>,
    pub bitrate_kbps: Option<i64>,
    pub sample_rate_hz: Option<i64>,
    pub channels: Option<i64>,
    pub format_container: Option<String>,
    pub codec: Option<String>,
    pub has_embedded_artwork: bool,
    pub format_status: MusicFormatStatus,
    pub file_status: MusicFileStatus,
    pub unavailable_fields: Vec<String>,
    pub extraction_error: Option<String>,
}

/// Partial patch for metadata editing; `None` leaves the field untouched,
/// `Some(None)` clears an optional field, `Some(Some(v))` sets it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackMetadataPatch {
    pub title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub artist_name: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub album_title: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub album_artist: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub genre: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub track_number: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub disc_number: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub year: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub comment: Option<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTrackMetadataInput {
    pub track_id: String,
    pub mode: MetadataEditMode,
    pub patch: TrackMetadataPatch,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrackMetadataView {
    pub track: MusicTrackDetail,
    pub metadata_fields: Vec<MusicTrackMetadataField>,
    pub unsynced_fields: Vec<String>,
    pub extracted: Option<ExtractedTrackMetadata>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrackMetadataEditResult {
    pub track: MusicTrackDetail,
    pub mode_applied: MetadataEditMode,
    pub embedded_written: bool,
    pub unsynced_fields: Vec<String>,
    pub updated_fields: Vec<String>,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ArtworkOrigin {
    Track,
    Album,
    Source,
    Placeholder,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedArtwork {
    pub track_id: String,
    pub origin: ArtworkOrigin,
    pub cache_key: Option<String>,
    pub protocol_url: Option<String>,
    pub mime_type: Option<MusicArtworkMimeType>,
    pub byte_size: Option<i64>,
    pub width_px: Option<i64>,
    pub height_px: Option<i64>,
    pub is_placeholder: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkCacheStats {
    pub entry_count: i64,
    pub total_bytes: u64,
    pub max_bytes: u64,
    pub max_concurrent_jobs: usize,
    pub active_jobs: usize,
    pub missing_file_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkClearResult {
    pub removed_entries: i64,
    pub removed_files: i64,
    pub freed_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackfillArtworkSummary {
    pub checked_count: i64,
    pub extracted_count: i64,
    pub backfilled_album_count: i64,
    pub skipped_count: i64,
    pub failed_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArtistArtworkUpdateResult {
    pub artist_id: String,
    pub cache_key: Option<String>,
    pub protocol_url: Option<String>,
    pub artwork_source: Option<String>,
    pub artwork_attribution: Option<String>,
    pub artwork_source_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistArtworkUpdateResult {
    pub playlist_id: String,
    pub cache_key: Option<String>,
    pub protocol_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArtistArtworkSearchResult {
    pub title: String,
    pub preview_url: String,
    pub download_url: String,
    pub source_name: String,
    pub source_url: Option<String>,
    pub attribution: Option<String>,
    pub license: Option<String>,
    pub width_px: Option<i64>,
    pub height_px: Option<i64>,
}
