use std::path::Path;

use rusqlite::Connection;

use crate::db::lyrics as lyrics_db;
use crate::error::AppResult;
use crate::lyrics::embedded::{extract_embedded_lyrics, EmbeddedLyricsResult};
use crate::lyrics::models::{
    LyricsFormat, LyricsProvenance, LyricsSourceKind, LyricsStatus, LyricsSyncKind,
    LyricsUpsertOutcome, ParsedLyrics, TrackLyricsRecord, UpsertTrackLyricsInput,
};
use crate::lyrics::parser::LyricsMetadata;
use crate::lyrics::sidecar::{load_lyrics_file, load_sidecar_for_audio, LocalFileLyricsResult};

/// Structured result of resolving lyrics strictly from local sources.
/// Never triggers network requests and never classifies missing lyrics as instrumental.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalLyricsResolution {
    pub track_id: String,
    pub status: LyricsStatus,
    pub sync_kind: LyricsSyncKind,
    pub raw_format: Option<LyricsFormat>,
    pub source_kind: LyricsSourceKind,
    pub source_ref: Option<String>,
    pub raw_text: Option<String>,
    pub parsed: Option<ParsedLyrics>,
    pub metadata: LyricsMetadata,
    pub warnings: Vec<String>,
    pub status_detail: Option<String>,
}

/// Outcome of persisting a `LocalLyricsResolution` via M.7.1 DB contracts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LocalPersistOutcome {
    Saved(TrackLyricsRecord),
    Unchanged(TrackLyricsRecord),
    SkippedProtected(TrackLyricsRecord),
}

impl LocalLyricsResolution {
    fn unavailable(track_id: &str, source_kind: LyricsSourceKind, detail: Option<String>) -> Self {
        Self {
            track_id: track_id.to_string(),
            status: LyricsStatus::Unavailable,
            sync_kind: LyricsSyncKind::None,
            raw_format: None,
            source_kind,
            source_ref: None,
            raw_text: None,
            parsed: None,
            metadata: LyricsMetadata::default(),
            warnings: Vec::new(),
            status_detail: detail,
        }
    }

    fn unsupported(
        track_id: &str,
        source_kind: LyricsSourceKind,
        source_ref: Option<String>,
        reason: String,
    ) -> Self {
        Self {
            track_id: track_id.to_string(),
            status: LyricsStatus::UnsupportedFormat,
            sync_kind: LyricsSyncKind::None,
            raw_format: None,
            source_kind,
            source_ref,
            raw_text: None,
            parsed: None,
            metadata: LyricsMetadata::default(),
            warnings: Vec::new(),
            status_detail: Some(reason),
        }
    }

    /// Converts this local resolution into a validated `UpsertTrackLyricsInput` for M.7.1 storage.
    pub fn to_upsert_input(&self, user_initiated: bool) -> UpsertTrackLyricsInput {
        UpsertTrackLyricsInput {
            track_id: self.track_id.clone(),
            status: self.status,
            sync_kind: self.sync_kind,
            raw_format: self.raw_format,
            source_kind: self.source_kind,
            raw_text: self.raw_text.clone(),
            parsed: self.parsed.clone(),
            language: self.metadata.language.clone(),
            offset_ms: self.metadata.offset_ms,
            user_edited: user_initiated,
            lock_auto_overwrite: user_initiated,
            provenance: LyricsProvenance {
                provider_id: None,
                provider_name: None,
                provider_track_ref: None,
                source_ref: self.source_ref.clone(),
                attribution: None,
                instrumental_evidence: None,
            },
            status_detail: self.status_detail.clone(),
            last_checked_at: None,
        }
    }
}

/// Loads lyrics from a user-selected local file (`.lrc`, `.ttml`, `.txt`).
/// Highest precedence in local resolution.
pub fn resolve_from_user_file(track_id: &str, file_path: &Path) -> LocalLyricsResolution {
    match load_lyrics_file(file_path) {
        LocalFileLyricsResult::Found {
            path,
            raw_text,
            document,
        } => LocalLyricsResolution {
            track_id: track_id.to_string(),
            status: LyricsStatus::Available,
            sync_kind: document.sync_kind,
            raw_format: Some(document.format),
            source_kind: LyricsSourceKind::FileImport,
            source_ref: Some(path.to_string_lossy().to_string()),
            raw_text: Some(raw_text),
            parsed: Some(document.parsed),
            metadata: document.metadata,
            warnings: document.warnings,
            status_detail: None,
        },
        LocalFileLyricsResult::Unsupported { path, reason } => LocalLyricsResolution::unsupported(
            track_id,
            LyricsSourceKind::FileImport,
            Some(path.to_string_lossy().to_string()),
            reason,
        ),
        LocalFileLyricsResult::NotFound => LocalLyricsResolution::unavailable(
            track_id,
            LyricsSourceKind::FileImport,
            Some("Selected lyrics file was not found.".to_string()),
        ),
        LocalFileLyricsResult::IoError { path, reason } => LocalLyricsResolution::unsupported(
            track_id,
            LyricsSourceKind::FileImport,
            Some(path.to_string_lossy().to_string()),
            reason,
        ),
    }
}

/// Resolves lyrics automatically from local sources adjacent to or inside an audio file.
///
/// Explicit precedence:
/// 1. Matching sidecar lyrics file (`.lrc` > `.ttml` > `.txt`)
/// 2. Embedded audio metadata (`Lyrics` > `UnsyncLyrics`)
/// 3. `Unavailable` (never infers instrumental status)
pub fn resolve_local_lyrics(track_id: &str, audio_path: &Path) -> LocalLyricsResolution {
    let mut unsupported_fallback: Option<LocalLyricsResolution> = None;

    match load_sidecar_for_audio(audio_path) {
        LocalFileLyricsResult::Found {
            path,
            raw_text,
            document,
        } => {
            return LocalLyricsResolution {
                track_id: track_id.to_string(),
                status: LyricsStatus::Available,
                sync_kind: document.sync_kind,
                raw_format: Some(document.format),
                source_kind: LyricsSourceKind::Sidecar,
                source_ref: Some(path.to_string_lossy().to_string()),
                raw_text: Some(raw_text),
                parsed: Some(document.parsed),
                metadata: document.metadata,
                warnings: document.warnings,
                status_detail: None,
            };
        }
        LocalFileLyricsResult::Unsupported { path, reason } => {
            unsupported_fallback = Some(LocalLyricsResolution::unsupported(
                track_id,
                LyricsSourceKind::Sidecar,
                Some(path.to_string_lossy().to_string()),
                reason,
            ));
        }
        LocalFileLyricsResult::IoError { path, reason } => {
            unsupported_fallback = Some(LocalLyricsResolution::unsupported(
                track_id,
                LyricsSourceKind::Sidecar,
                Some(path.to_string_lossy().to_string()),
                reason,
            ));
        }
        LocalFileLyricsResult::NotFound => {}
    }

    match extract_embedded_lyrics(audio_path) {
        EmbeddedLyricsResult::Found {
            raw_text,
            document,
            item_key,
            ..
        } => LocalLyricsResolution {
            track_id: track_id.to_string(),
            status: LyricsStatus::Available,
            sync_kind: document.sync_kind,
            raw_format: Some(document.format),
            source_kind: LyricsSourceKind::Embedded,
            source_ref: Some(item_key),
            raw_text: Some(raw_text),
            parsed: Some(document.parsed),
            metadata: document.metadata,
            warnings: document.warnings,
            status_detail: None,
        },
        EmbeddedLyricsResult::Unsupported { reason, .. } => {
            unsupported_fallback.unwrap_or_else(|| {
                LocalLyricsResolution::unsupported(
                    track_id,
                    LyricsSourceKind::Embedded,
                    None,
                    reason,
                )
            })
        }
        EmbeddedLyricsResult::NotPresent | EmbeddedLyricsResult::FileUnavailable(_) => {
            unsupported_fallback.unwrap_or_else(|| {
                LocalLyricsResolution::unavailable(
                    track_id,
                    LyricsSourceKind::Embedded,
                    Some("No local sidecar or embedded lyrics found.".to_string()),
                )
            })
        }
    }
}

fn records_match_resolution(existing: &TrackLyricsRecord, res: &LocalLyricsResolution) -> bool {
    existing.status == res.status
        && existing.sync_kind == res.sync_kind
        && existing.raw_format == res.raw_format
        && existing.source_kind == res.source_kind
        && existing.raw_text == res.raw_text
        && existing.parsed == res.parsed
        && existing.language == res.metadata.language
        && existing.offset_ms == res.metadata.offset_ms
        && existing.provenance.source_ref == res.source_ref
        && existing.status_detail == res.status_detail
}

/// Persists a `LocalLyricsResolution` via existing M.7.1 database APIs.
///
/// - When `user_initiated == false`: refuses to overwrite `user_edited` or locked rows.
/// - Skips redundant writes when persisted content and provenance match identically.
/// - Never writes back to audio files.
pub fn persist_local_lyrics(
    conn: &mut Connection,
    resolution: &LocalLyricsResolution,
    user_initiated: bool,
) -> AppResult<LocalPersistOutcome> {
    if let Some(existing) = lyrics_db::get_track_lyrics(conn, &resolution.track_id)? {
        if !user_initiated && existing.is_protected_from_auto_overwrite() {
            return Ok(LocalPersistOutcome::SkippedProtected(existing));
        }
        if records_match_resolution(&existing, resolution)
            && (!user_initiated || existing.user_edited)
        {
            return Ok(LocalPersistOutcome::Unchanged(existing));
        }
    }

    let input = resolution.to_upsert_input(user_initiated);
    if user_initiated {
        let saved = lyrics_db::upsert_track_lyrics(conn, &input)?;
        Ok(LocalPersistOutcome::Saved(saved))
    } else {
        match lyrics_db::apply_lyrics_if_unprotected(conn, &input)? {
            LyricsUpsertOutcome::Saved(saved) => Ok(LocalPersistOutcome::Saved(saved)),
            LyricsUpsertOutcome::SkippedProtected(existing) => {
                Ok(LocalPersistOutcome::SkippedProtected(existing))
            }
        }
    }
}
