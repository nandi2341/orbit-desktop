use serde::{Deserialize, Serialize};

use crate::models::deserialize_double_option;

// --- Enums aligned with SQLite CHECK constraints in migration 002 ---

macro_rules! db_string_enum {
    (
        $(#[$meta:meta])*
        pub enum $name:ident {
            $( $variant:ident => $db_val:literal ),+ $(,)?
        }
    ) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
        #[serde(rename_all = "snake_case")]
        pub enum $name {
            $( $variant ),+
        }

        impl $name {
            pub fn as_str(self) -> &'static str {
                match self {
                    $( Self::$variant => $db_val ),+
                }
            }

            pub fn from_db(value: &str) -> Result<Self, ()> {
                match value {
                    $( $db_val => Ok(Self::$variant), )+
                    _ => Err(()),
                }
            }
        }
    };
}

db_string_enum! {
    pub enum MusicSourceType {
        Local => "local",
        YoutubeMusic => "youtube_music",
        Spotify => "spotify",
        WindowsMedia => "windows_media",
    }
}

db_string_enum! {
    pub enum MusicSourceStatus {
        Ready => "ready",
        Connected => "connected",
        Disconnected => "disconnected",
        Unavailable => "unavailable",
        Error => "error",
    }
}

db_string_enum! {
    pub enum MusicEcoMode {
        Auto => "auto",
        ManualOn => "manual_on",
        ManualOff => "manual_off",
    }
}

db_string_enum! {
    pub enum MusicLayoutMode {
        List => "list",
        Grid => "grid",
    }
}

db_string_enum! {
    pub enum MusicFolderAvailability {
        Ready => "ready",
        Unavailable => "unavailable",
        Missing => "missing",
    }
}

db_string_enum! {
    pub enum MusicAlbumGroupingSource {
        Metadata => "metadata",
        Folder => "folder",
    }
}

db_string_enum! {
    pub enum MusicFormatStatus {
        Supported => "supported",
        Unsupported => "unsupported",
    }
}

db_string_enum! {
    pub enum MusicFileStatus {
        Ready => "ready",
        Scanning => "scanning",
        Unsupported => "unsupported",
        Missing => "missing",
        Unavailable => "unavailable",
        Corrupted => "corrupted",
    }
}

db_string_enum! {
    pub enum MusicMetadataSource {
        Embedded => "embedded",
        Manual => "manual",
        External => "external",
    }
}

db_string_enum! {
    pub enum MusicPlaylistEntryAvailability {
        Ready => "ready",
        Unavailable => "unavailable",
        Missing => "missing",
    }
}

db_string_enum! {
    pub enum MusicViewKey {
        Home => "home",
        Library => "library",
        Albums => "albums",
        Artists => "artists",
        Playlists => "playlists",
        Queue => "queue",
        Sources => "sources",
    }
}

db_string_enum! {
    pub enum MusicSortDirection {
        Asc => "asc",
        Desc => "desc",
    }
}

db_string_enum! {
    pub enum MusicTrackSortBy {
        Title => "title",
        Artist => "artist",
        Album => "album",
        Duration => "duration",
        Year => "year",
        CreatedAt => "created_at",
    }
}

db_string_enum! {
    pub enum MusicArtworkSourceKind {
        Track => "track",
        Album => "album",
        Source => "source",
        Playlist => "playlist",
    }
}

db_string_enum! {
    pub enum MusicArtistArtworkSource {
        Manual => "manual",
        Online => "online",
        Auto => "auto",
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum MusicArtworkMimeType {
    #[serde(rename = "image/jpeg")]
    Jpeg,
    #[serde(rename = "image/png")]
    Png,
    #[serde(rename = "image/webp")]
    Webp,
}

impl MusicArtworkMimeType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Jpeg => "image/jpeg",
            Self::Png => "image/png",
            Self::Webp => "image/webp",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "image/jpeg" => Ok(Self::Jpeg),
            "image/png" => Ok(Self::Png),
            "image/webp" => Ok(Self::Webp),
            _ => Err(()),
        }
    }
}

// --- Sources & Settings ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicSourceRecord {
    pub id: String,
    pub source_type: MusicSourceType,
    pub display_name: String,
    pub enabled: bool,
    pub status: MusicSourceStatus,
    pub last_error: Option<String>,
    pub volume: i64,
    pub muted: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMusicSourcePreferenceInput {
    pub volume: Option<i64>,
    pub muted: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicSettings {
    pub active_source_id: String,
    pub eco_mode: MusicEcoMode,
    pub crossfade_enabled: bool,
    pub crossfade_duration_ms: i64,
    pub watcher_enabled: bool,
    pub windows_media_enabled: bool,
    pub output_device_id: Option<String>,
    pub library_view_mode: MusicLayoutMode,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMusicSettingsInput {
    pub active_source_id: Option<String>,
    pub eco_mode: Option<MusicEcoMode>,
    pub crossfade_enabled: Option<bool>,
    pub crossfade_duration_ms: Option<i64>,
    pub watcher_enabled: Option<bool>,
    pub windows_media_enabled: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub output_device_id: Option<Option<String>>,
    pub library_view_mode: Option<MusicLayoutMode>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicViewPreference {
    pub view_key: MusicViewKey,
    pub sort_by: String,
    pub sort_dir: MusicSortDirection,
    pub layout_mode: MusicLayoutMode,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertMusicViewPreferenceInput {
    pub view_key: MusicViewKey,
    pub sort_by: String,
    pub sort_dir: MusicSortDirection,
    pub layout_mode: MusicLayoutMode,
}

// --- Folders ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicFolder {
    pub id: String,
    pub path: String,
    pub label: String,
    pub enabled: bool,
    pub availability: MusicFolderAvailability,
    pub last_scanned_at: Option<String>,
    pub track_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterMusicFolderInput {
    pub path: String,
    pub label: Option<String>,
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMusicFolderInput {
    pub label: Option<String>,
    pub enabled: Option<bool>,
    pub availability: Option<MusicFolderAvailability>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub last_scanned_at: Option<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoveMusicFolderSummary {
    pub removed_folder_id: String,
    pub affected_track_count: i64,
    pub updated_playlist_entry_count: i64,
}

// --- Artists & Albums ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicArtistSummary {
    pub id: String,
    pub name: String,
    pub artwork_cache_key: Option<String>,
    pub artwork_source: Option<String>,
    pub artwork_attribution: Option<String>,
    pub artwork_source_url: Option<String>,
    pub track_count: i64,
    pub album_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicAlbumSummary {
    pub id: String,
    pub title: String,
    pub artist_id: Option<String>,
    pub album_artist: Option<String>,
    pub year: Option<i64>,
    pub grouping_source: MusicAlbumGroupingSource,
    pub artwork_cache_key: Option<String>,
    pub track_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicBrowseQuery {
    pub search: Option<String>,
    pub artist_id: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

// --- Tracks, Assets & Provenance ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicTrackMetadataField {
    pub track_id: String,
    pub field_name: String,
    pub source: MusicMetadataSource,
    pub value_text: Option<String>,
    pub synced: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicMetadataFieldInput {
    pub field_name: String,
    pub source: MusicMetadataSource,
    pub value_text: Option<String>,
    pub synced: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicFileAsset {
    pub id: String,
    pub track_id: String,
    pub folder_id: Option<String>,
    pub file_path: String,
    pub file_size_bytes: i64,
    pub modified_at_ms: Option<i64>,
    pub content_hash_sha256: Option<String>,
    pub format_container: Option<String>,
    pub codec: Option<String>,
    pub bitrate_kbps: Option<i64>,
    pub sample_rate_hz: Option<i64>,
    pub channels: Option<i64>,
    pub is_primary: bool,
    pub status: MusicFileStatus,
    pub last_verified_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMusicFileAssetInput {
    pub folder_id: Option<String>,
    pub file_path: String,
    pub file_size_bytes: Option<i64>,
    pub modified_at_ms: Option<i64>,
    pub content_hash_sha256: Option<String>,
    pub format_container: Option<String>,
    pub codec: Option<String>,
    pub bitrate_kbps: Option<i64>,
    pub sample_rate_hz: Option<i64>,
    pub channels: Option<i64>,
    pub is_primary: Option<bool>,
    pub status: Option<MusicFileStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicTrack {
    pub id: String,
    pub source_id: String,
    pub folder_id: Option<String>,
    pub title: String,
    pub artist_id: Option<String>,
    pub artist_name: String,
    pub album_id: Option<String>,
    pub album_title: String,
    pub album_artist: Option<String>,
    pub genre: Option<String>,
    pub track_number: Option<i64>,
    pub disc_number: Option<i64>,
    pub year: Option<i64>,
    pub duration_ms: Option<i64>,
    pub format_container: Option<String>,
    pub codec: Option<String>,
    pub format_status: MusicFormatStatus,
    pub file_status: MusicFileStatus,
    pub in_library: bool,
    pub is_favorite: bool,
    pub artwork_cache_key: Option<String>,
    pub last_error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicTrackDetail {
    #[serde(flatten)]
    pub track: MusicTrack,
    pub assets: Vec<MusicFileAsset>,
    pub metadata_fields: Vec<MusicTrackMetadataField>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMusicTrackInput {
    pub source_id: Option<String>,
    pub folder_id: Option<String>,
    pub title: String,
    pub artist_name: Option<String>,
    pub album_title: Option<String>,
    pub album_artist: Option<String>,
    pub album_grouping_source: Option<MusicAlbumGroupingSource>,
    pub album_folder_key: Option<String>,
    pub genre: Option<String>,
    pub track_number: Option<i64>,
    pub disc_number: Option<i64>,
    pub year: Option<i64>,
    pub duration_ms: Option<i64>,
    pub format_container: Option<String>,
    pub codec: Option<String>,
    pub format_status: Option<MusicFormatStatus>,
    pub file_status: Option<MusicFileStatus>,
    pub in_library: Option<bool>,
    pub artwork_cache_key: Option<String>,
    pub last_error: Option<String>,
    pub primary_asset: Option<CreateMusicFileAssetInput>,
    pub metadata_fields: Option<Vec<MusicMetadataFieldInput>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMusicTrackInput {
    pub title: Option<String>,
    pub artist_name: Option<String>,
    pub album_title: Option<String>,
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
    pub duration_ms: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub format_container: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub codec: Option<Option<String>>,
    pub format_status: Option<MusicFormatStatus>,
    pub file_status: Option<MusicFileStatus>,
    pub in_library: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub artwork_cache_key: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub last_error: Option<Option<String>>,
    pub metadata_fields: Option<Vec<MusicMetadataFieldInput>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicTrackFilter {
    pub source_id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub folder_id: Option<Option<String>>,
    pub artist_id: Option<String>,
    pub album_id: Option<String>,
    pub favorite: Option<bool>,
    pub in_library: Option<bool>,
    pub file_status: Option<MusicFileStatus>,
    pub format_status: Option<MusicFormatStatus>,
    pub sort_by: Option<MusicTrackSortBy>,
    pub sort_dir: Option<MusicSortDirection>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicPage<T> {
    pub items: Vec<T>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
    pub has_more: bool,
}

// --- Playlists ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicPlaylistSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub custom_artwork_cache_key: Option<String>,
    pub entry_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicPlaylistEntry {
    pub id: String,
    pub playlist_id: String,
    pub track_id: Option<String>,
    pub position: i64,
    pub snapshot_title: String,
    pub snapshot_artist: String,
    pub snapshot_duration_ms: Option<i64>,
    pub availability: MusicPlaylistEntryAvailability,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicPlaylistDetail {
    #[serde(flatten)]
    pub playlist: MusicPlaylistSummary,
    pub entries: Vec<MusicPlaylistEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMusicPlaylistInput {
    pub name: String,
    pub description: Option<String>,
    pub custom_artwork_cache_key: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMusicPlaylistInput {
    pub name: Option<String>,
    pub description: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub custom_artwork_cache_key: Option<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddMusicPlaylistEntryInput {
    pub playlist_id: String,
    pub track_id: String,
}

// --- Artwork Cache Metadata ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicArtworkCacheEntry {
    pub cache_key: String,
    pub relative_path: String,
    pub mime_type: MusicArtworkMimeType,
    pub byte_size: i64,
    pub width_px: Option<i64>,
    pub height_px: Option<i64>,
    pub source_kind: MusicArtworkSourceKind,
    pub last_accessed_at: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertMusicArtworkCacheInput {
    pub cache_key: String,
    pub relative_path: String,
    pub mime_type: MusicArtworkMimeType,
    pub byte_size: i64,
    pub width_px: Option<i64>,
    pub height_px: Option<i64>,
    pub source_kind: MusicArtworkSourceKind,
}

// --- Global Music Search (FTS5 + ranked fallback) ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MusicSearchResults {
    pub query: String,
    pub used_fts: bool,
    pub tracks: Vec<MusicTrack>,
    pub albums: Vec<MusicAlbumSummary>,
    pub artists: Vec<MusicArtistSummary>,
    pub playlists: Vec<MusicPlaylistSummary>,
}
