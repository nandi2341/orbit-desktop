use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use crate::db::{media as media_db, music, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::media::artwork_cache::{build_protocol_url, ArtworkCache};
use crate::media::metadata::{
    extract_embedded_artwork_bytes, extract_metadata_from_path, validate_metadata_patch,
    write_embedded_metadata_safely,
};
use crate::media::models::{
    ArtworkCacheStats, ArtworkClearResult, ArtworkOrigin, ExtractedTrackMetadata, MetadataEditMode,
    ResolvedArtwork, TrackMetadataEditResult, TrackMetadataView, UpdateTrackMetadataInput,
    ARTWORK_CACHE_MAX_BYTES, MAX_CONCURRENT_MEDIA_JOBS,
};
use crate::music_models::{
    MusicArtworkCacheEntry, MusicArtworkSourceKind, MusicMetadataFieldInput, MusicMetadataSource,
    UpdateMusicTrackInput,
};

struct MediaSlotGuard {
    active_jobs: Arc<Mutex<usize>>,
}

impl Drop for MediaSlotGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.active_jobs.lock() {
            if *guard > 0 {
                *guard -= 1;
            }
        }
    }
}

/// Coordinates M.6 metadata extraction/editing and artwork resolution/caching.
/// Strictly isolated from the audio actor thread and bounded to `MAX_CONCURRENT_MEDIA_JOBS = 2`.
#[derive(Clone)]
pub struct MediaMetadataService {
    db: AppDatabaseState,
    cache: ArtworkCache,
    active_jobs: Arc<Mutex<usize>>,
}

impl MediaMetadataService {
    pub fn new(db: AppDatabaseState, cache_root: PathBuf) -> Self {
        Self::with_cache_limit(db, cache_root, ARTWORK_CACHE_MAX_BYTES)
    }

    pub fn with_cache_limit(db: AppDatabaseState, cache_root: PathBuf, max_bytes: u64) -> Self {
        Self {
            cache: ArtworkCache::new(db.clone(), cache_root, max_bytes),
            db,
            active_jobs: Arc::new(Mutex::new(0)),
        }
    }

    pub fn cache(&self) -> &ArtworkCache {
        &self.cache
    }

    pub fn active_jobs(&self) -> usize {
        self.active_jobs.lock().map(|g| *g).unwrap_or(0)
    }

    fn acquire_job_slot(&self) -> AppResult<MediaSlotGuard> {
        let mut guard = self
            .active_jobs
            .lock()
            .map_err(|_| AppError::storage("Media job concurrency lock poisoned."))?;
        if *guard >= MAX_CONCURRENT_MEDIA_JOBS {
            return Err(AppError::conflict(
                "MediaJob",
                "Maximum concurrent metadata/artwork jobs (2) are already running. Please try again shortly.",
                None,
            ));
        }
        *guard += 1;
        Ok(MediaSlotGuard {
            active_jobs: Arc::clone(&self.active_jobs),
        })
    }

    pub fn get_track_metadata(&self, track_id: &str) -> AppResult<TrackMetadataView> {
        let detail = self
            .db
            .database()?
            .with_conn(|conn| music::get_track_detail(conn, track_id))?
            .ok_or_else(|| AppError::not_found("MusicTrack", track_id))?;
        let unsynced_fields = self
            .db
            .database()?
            .with_conn(|conn| media_db::list_unsynced_field_names(conn, track_id))?;
        Ok(TrackMetadataView {
            metadata_fields: detail.metadata_fields.clone(),
            track: detail,
            unsynced_fields,
            extracted: None,
        })
    }

    /// Re-extracts metadata from the track's primary local file (never interrupts playback).
    /// When `persist_refresh` is true, updates DB fields that are NOT manually overridden.
    pub fn extract_track_metadata(
        &self,
        track_id: &str,
        persist_refresh: bool,
    ) -> AppResult<TrackMetadataView> {
        let _slot = self.acquire_job_slot()?;
        let detail = self
            .db
            .database()?
            .with_conn(|conn| music::get_track_detail(conn, track_id))?
            .ok_or_else(|| AppError::not_found("MusicTrack", track_id))?;

        let path_opt = self
            .db
            .database()?
            .with_conn(|conn| media_db::get_primary_asset_path(conn, track_id))?;

        let extracted: ExtractedTrackMetadata = match path_opt {
            Some(p) => extract_metadata_from_path(Path::new(&p), Some(track_id.to_string())),
            None => {
                return Err(AppError::file_unavailable(
                    "MusicTrack",
                    "Track has no associated local file asset.",
                ));
            }
        };

        if persist_refresh {
            // Respect manual ORBIT edits (Decision #73) and preserve existing fields when absent in file.
            let manual_set: std::collections::HashSet<String> = detail
                .metadata_fields
                .iter()
                .filter(|f| f.source == MusicMetadataSource::Manual)
                .map(|f| f.field_name.clone())
                .collect();

            let update = UpdateMusicTrackInput {
                title: if !manual_set.contains("title") {
                    extracted.title.clone()
                } else {
                    None
                },
                artist_name: if !manual_set.contains("artist_name") {
                    extracted.artist_name.clone()
                } else {
                    None
                },
                album_title: if !manual_set.contains("album_title") {
                    extracted.album_title.clone()
                } else {
                    None
                },
                album_artist: if !manual_set.contains("album_artist") {
                    extracted.album_artist.clone().map(Some)
                } else {
                    None
                },
                genre: if !manual_set.contains("genre") {
                    extracted.genre.clone().map(Some)
                } else {
                    None
                },
                track_number: if !manual_set.contains("track_number") {
                    extracted.track_number.map(Some)
                } else {
                    None
                },
                disc_number: if !manual_set.contains("disc_number") {
                    extracted.disc_number.map(Some)
                } else {
                    None
                },
                year: if !manual_set.contains("year") {
                    extracted.year.map(Some)
                } else {
                    None
                },
                duration_ms: extracted.duration_ms.map(Some),
                format_container: extracted.format_container.clone().map(Some),
                codec: extracted.codec.clone().map(Some),
                format_status: Some(extracted.format_status),
                file_status: Some(extracted.file_status),
                in_library: None,
                artwork_cache_key: None,
                last_error: Some(extracted.extraction_error.clone()),
                metadata_fields: None,
            };
            self.db
                .database()?
                .with_conn_mut(|conn| music::update_track(conn, track_id, update))?;
        }

        let refreshed = self
            .db
            .database()?
            .with_conn(|conn| music::get_track_detail(conn, track_id))?
            .ok_or_else(|| AppError::not_found("MusicTrack", track_id))?;
        let unsynced_fields = self
            .db
            .database()?
            .with_conn(|conn| media_db::list_unsynced_field_names(conn, track_id))?;

        Ok(TrackMetadataView {
            metadata_fields: refreshed.metadata_fields.clone(),
            track: refreshed,
            unsynced_fields,
            extracted: Some(extracted),
        })
    }

    /// Dual-mode metadata editor:
    /// - `DatabaseOnly`: updates SQLite only, marking changed fields `source = 'manual', synced = 0`.
    /// - `EmbeddedAndDatabase`: safely writes tags into a verified temp copy & swaps atomically FIRST;
    ///   if writing fails, returns error WITHOUT mutating the DB or claiming the file was updated.
    ///   Never changes Track ID, queue identity, or playback history.
    pub fn update_track_metadata(
        &self,
        input: UpdateTrackMetadataInput,
    ) -> AppResult<TrackMetadataEditResult> {
        let _slot = self.acquire_job_slot()?;
        validate_metadata_patch(&input.patch)?;

        // Confirm track exists.
        let _ = self
            .db
            .database()?
            .with_conn(|conn| music::get_track_detail(conn, &input.track_id))?
            .ok_or_else(|| AppError::not_found("MusicTrack", &input.track_id))?;

        let mut embedded_written = false;
        let synced = match input.mode {
            MetadataEditMode::DatabaseOnly => false,
            MetadataEditMode::EmbeddedAndDatabase => {
                let path_str = self
                    .db
                    .database()?
                    .with_conn(|conn| media_db::get_primary_asset_path(conn, &input.track_id))?
                    .ok_or_else(|| {
                        AppError::file_unavailable(
                            "MusicMetadata",
                            "Track has no local file asset to write embedded tags into.",
                        )
                    })?;
                write_embedded_metadata_safely(Path::new(&path_str), &input.patch)?;
                embedded_written = true;
                true
            }
        };

        let mut updated_fields = Vec::new();
        let mut field_inputs: Vec<MusicMetadataFieldInput> = Vec::new();

        macro_rules! track_opt_text {
            ($name:literal, $val:expr) => {
                if let Some(opt) = &$val {
                    updated_fields.push($name.to_string());
                    field_inputs.push(MusicMetadataFieldInput {
                        field_name: $name.to_string(),
                        source: if embedded_written {
                            MusicMetadataSource::Embedded
                        } else {
                            MusicMetadataSource::Manual
                        },
                        value_text: opt
                            .as_deref()
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty()),
                        synced: Some(synced),
                    });
                }
            };
        }
        macro_rules! track_opt_num {
            ($name:literal, $val:expr) => {
                if let Some(opt) = $val {
                    updated_fields.push($name.to_string());
                    field_inputs.push(MusicMetadataFieldInput {
                        field_name: $name.to_string(),
                        source: if embedded_written {
                            MusicMetadataSource::Embedded
                        } else {
                            MusicMetadataSource::Manual
                        },
                        value_text: opt.map(|n| n.to_string()),
                        synced: Some(synced),
                    });
                }
            };
        }

        if let Some(title) = &input.patch.title {
            updated_fields.push("title".to_string());
            field_inputs.push(MusicMetadataFieldInput {
                field_name: "title".to_string(),
                source: if embedded_written {
                    MusicMetadataSource::Embedded
                } else {
                    MusicMetadataSource::Manual
                },
                value_text: Some(title.trim().to_string()),
                synced: Some(synced),
            });
        }
        track_opt_text!("artist_name", input.patch.artist_name);
        track_opt_text!("album_title", input.patch.album_title);
        track_opt_text!("album_artist", input.patch.album_artist);
        track_opt_text!("genre", input.patch.genre);
        track_opt_num!("track_number", input.patch.track_number);
        track_opt_num!("disc_number", input.patch.disc_number);
        track_opt_num!("year", input.patch.year);
        track_opt_text!("comment", input.patch.comment);

        let db_update = UpdateMusicTrackInput {
            title: input.patch.title.as_ref().map(|t| t.trim().to_string()),
            artist_name: input
                .patch
                .artist_name
                .as_ref()
                .map(|o| o.as_deref().unwrap_or("").trim().to_string()),
            album_title: input
                .patch
                .album_title
                .as_ref()
                .map(|o| o.as_deref().unwrap_or("").trim().to_string()),
            album_artist: input.patch.album_artist.as_ref().map(|o| {
                o.as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
            }),
            genre: input.patch.genre.as_ref().map(|o| {
                o.as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
            }),
            track_number: input.patch.track_number,
            disc_number: input.patch.disc_number,
            year: input.patch.year,
            duration_ms: None,
            format_container: None,
            codec: None,
            format_status: None,
            file_status: None,
            in_library: None,
            artwork_cache_key: None,
            last_error: None,
            metadata_fields: if field_inputs.is_empty() {
                None
            } else {
                Some(field_inputs)
            },
        };

        let track = self
            .db
            .database()?
            .with_conn_mut(|conn| music::update_track(conn, &input.track_id, db_update))?;
        let unsynced_fields = self
            .db
            .database()?
            .with_conn(|conn| media_db::list_unsynced_field_names(conn, &input.track_id))?;

        let warning = if input.mode == MetadataEditMode::DatabaseOnly && !updated_fields.is_empty()
        {
            Some("Saved to ORBIT database only; original audio file was not modified.".to_string())
        } else {
            None
        };

        Ok(TrackMetadataEditResult {
            track,
            mode_applied: input.mode,
            embedded_written,
            unsynced_fields,
            updated_fields,
            warning,
        })
    }

    /// Resolves artwork using the exact approved priority (Decision 1B):
    /// 1. Track Artwork  2. Album Artwork  3. Source Artwork  4. ORBIT Placeholder
    pub fn resolve_track_artwork(&self, track_id: &str) -> AppResult<ResolvedArtwork> {
        let keys = self
            .db
            .database()?
            .with_conn(|conn| media_db::get_artwork_resolution_keys(conn, track_id))?;

        if let Some(k) = keys.track_key.as_deref() {
            if let Some(entry) = self.cache.get_live_entry(k)? {
                return Ok(resolved_from_entry(track_id, ArtworkOrigin::Track, entry));
            }
        }
        if let Some(k) = keys.album_key.as_deref() {
            if let Some(entry) = self.cache.get_live_entry(k)? {
                return Ok(resolved_from_entry(track_id, ArtworkOrigin::Album, entry));
            }
        }
        if let Some(k) = keys.source_key.as_deref() {
            if let Some(entry) = self.cache.get_live_entry(k)? {
                return Ok(resolved_from_entry(track_id, ArtworkOrigin::Source, entry));
            }
        }

        Ok(ResolvedArtwork {
            track_id: track_id.to_string(),
            origin: ArtworkOrigin::Placeholder,
            cache_key: None,
            protocol_url: None,
            mime_type: None,
            byte_size: None,
            width_px: None,
            height_px: None,
            is_placeholder: true,
        })
    }

    /// Extracts embedded artwork from the track's file, validates & caches it, and updates the track link.
    /// Never fails playback if artwork is missing, corrupt, oversized, or unsupported.
    pub fn refresh_track_artwork(&self, track_id: &str) -> AppResult<ResolvedArtwork> {
        let _slot = self.acquire_job_slot()?;
        let path_opt = self
            .db
            .database()?
            .with_conn(|conn| media_db::get_primary_asset_path(conn, track_id))?;

        if let Some(path_str) = path_opt {
            if let Ok(Some(bytes)) = extract_embedded_artwork_bytes(Path::new(&path_str)) {
                let entry = self
                    .cache
                    .store_bytes(&bytes, MusicArtworkSourceKind::Track)?;
                self.db.database()?.with_conn_mut(|conn| {
                    media_db::set_track_artwork_key(conn, track_id, Some(&entry.cache_key))
                })?;
                return Ok(resolved_from_entry(track_id, ArtworkOrigin::Track, entry));
            }
        }

        // Fall back through Album -> Source -> Placeholder if track has no valid embedded image.
        self.resolve_track_artwork(track_id)
    }

    pub fn set_track_artwork_bytes(
        &self,
        track_id: &str,
        raw_bytes: &[u8],
    ) -> AppResult<MusicArtworkCacheEntry> {
        let _slot = self.acquire_job_slot()?;
        let entry = self
            .cache
            .store_bytes(raw_bytes, MusicArtworkSourceKind::Track)?;
        self.db.database()?.with_conn_mut(|conn| {
            media_db::set_track_artwork_key(conn, track_id, Some(&entry.cache_key))
        })?;
        Ok(entry)
    }

    pub fn set_album_artwork_bytes(
        &self,
        album_id: &str,
        raw_bytes: &[u8],
    ) -> AppResult<MusicArtworkCacheEntry> {
        let _slot = self.acquire_job_slot()?;
        let entry = self
            .cache
            .store_bytes(raw_bytes, MusicArtworkSourceKind::Album)?;
        self.db.database()?.with_conn_mut(|conn| {
            media_db::set_album_artwork_key(conn, album_id, Some(&entry.cache_key))
        })?;
        Ok(entry)
    }

    pub fn set_source_artwork_bytes(
        &self,
        source_id: &str,
        raw_bytes: &[u8],
    ) -> AppResult<MusicArtworkCacheEntry> {
        let _slot = self.acquire_job_slot()?;
        let entry = self
            .cache
            .store_bytes(raw_bytes, MusicArtworkSourceKind::Source)?;
        self.db.database()?.with_conn_mut(|conn| {
            media_db::set_source_artwork_key(conn, source_id, Some(&entry.cache_key))
        })?;
        Ok(entry)
    }

    pub fn artwork_cache_stats(&self) -> AppResult<ArtworkCacheStats> {
        self.cache
            .stats(self.active_jobs(), MAX_CONCURRENT_MEDIA_JOBS)
    }

    pub fn clear_artwork_cache(&self) -> AppResult<ArtworkClearResult> {
        self.cache.clear_all()
    }
}

fn resolved_from_entry(
    track_id: &str,
    origin: ArtworkOrigin,
    entry: MusicArtworkCacheEntry,
) -> ResolvedArtwork {
    let url = build_protocol_url(&entry.cache_key);
    ResolvedArtwork {
        track_id: track_id.to_string(),
        origin,
        cache_key: Some(entry.cache_key),
        protocol_url: Some(url),
        mime_type: Some(entry.mime_type),
        byte_size: Some(entry.byte_size),
        width_px: entry.width_px,
        height_px: entry.height_px,
        is_placeholder: false,
    }
}
