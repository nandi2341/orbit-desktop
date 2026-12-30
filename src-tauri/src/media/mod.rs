pub mod artwork_cache;
pub mod image;
pub mod metadata;
pub mod models;
pub mod remote;
pub mod service;

pub use artwork_cache::{build_protocol_url, validate_artwork_cache_key, ArtworkCache};
pub use image::{decode_base64_bounded, encode_base64, validate_artwork_bytes, ValidatedImage};
pub use metadata::{
    extract_embedded_artwork_bytes, extract_metadata_from_path, validate_metadata_patch,
    write_embedded_metadata_safely,
};
pub use models::{
    ArtistArtworkSearchResult, ArtistArtworkUpdateResult, ArtworkCacheStats, ArtworkClearResult,
    ArtworkOrigin, BackfillArtworkSummary, ExtractedTrackMetadata, MetadataEditMode,
    PlaylistArtworkUpdateResult, ResolvedArtwork, TrackMetadataEditResult, TrackMetadataPatch,
    TrackMetadataView, UpdateTrackMetadataInput, ARTWORK_CACHE_MAX_BYTES, ARTWORK_PROTOCOL_SCHEME,
    MAX_ARTWORK_BYTES, MAX_ARTWORK_DIMENSION, MAX_CONCURRENT_MEDIA_JOBS,
};
pub use service::MediaMetadataService;
