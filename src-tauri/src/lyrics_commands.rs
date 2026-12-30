use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::{lyrics as lyrics_db, media as media_db, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::lyrics::{
    parse_lyrics_auto, persist_provider_candidate, resolve_local_lyrics, LyricsFormat,
    LyricsLookupQuery, LyricsMetadata, LyricsProviderCoordinator, LyricsSourceKind, LyricsStatus,
    LyricsSyncKind, ParsedLyrics, ParsedLyricsDocument, ProviderDescriptor,
    ProviderLyricsCandidate, ProviderPersistOutcome, ProviderRequestResult, TrackLyricsRecord,
    UpsertTrackLyricsInput,
};

async fn run_blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| AppError::storage("Lyrics task failed."))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ApplyProviderCandidateResult {
    pub outcome: String,
    pub record: Option<TrackLyricsRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalLyricsResolutionDto {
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

#[tauri::command]
pub fn lyrics_list_providers(
    coordinator: State<'_, LyricsProviderCoordinator>,
) -> Vec<ProviderDescriptor> {
    coordinator.list_providers()
}

#[tauri::command]
pub async fn lyrics_get_track(
    db: State<'_, AppDatabaseState>,
    track_id: String,
) -> AppResult<Option<TrackLyricsRecord>> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state
            .database()?
            .with_conn(|conn| lyrics_db::get_track_lyrics(conn, &track_id))
    })
    .await?
}

#[tauri::command]
pub async fn lyrics_parse_text(
    raw_text: String,
    extension_hint: Option<String>,
) -> AppResult<ParsedLyricsDocument> {
    run_blocking(move || {
        parse_lyrics_auto(&raw_text, extension_hint.as_deref())
            .map_err(|err| err.to_app_error("MusicTrackLyrics"))
    })
    .await?
}

#[tauri::command]
pub async fn lyrics_resolve_local(
    db: State<'_, AppDatabaseState>,
    track_id: String,
) -> AppResult<LocalLyricsResolutionDto> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        let primary_path = db_state
            .database()?
            .with_conn(|conn| media_db::get_primary_asset_path(conn, &track_id))?;
        let Some(audio_path) = primary_path else {
            return Ok(LocalLyricsResolutionDto {
                track_id,
                status: LyricsStatus::Unavailable,
                sync_kind: LyricsSyncKind::None,
                raw_format: None,
                source_kind: LyricsSourceKind::Embedded,
                source_ref: None,
                raw_text: None,
                parsed: None,
                metadata: LyricsMetadata::default(),
                warnings: Vec::new(),
                status_detail: Some("No local audio file is linked to this track.".to_string()),
            });
        };
        let resolved = resolve_local_lyrics(&track_id, Path::new(&audio_path));
        Ok(LocalLyricsResolutionDto {
            track_id: resolved.track_id,
            status: resolved.status,
            sync_kind: resolved.sync_kind,
            raw_format: resolved.raw_format,
            source_kind: resolved.source_kind,
            source_ref: resolved.source_ref,
            raw_text: resolved.raw_text,
            parsed: resolved.parsed,
            metadata: resolved.metadata,
            warnings: resolved.warnings,
            status_detail: resolved.status_detail,
        })
    })
    .await?
}

#[tauri::command]
pub async fn lyrics_save_local(
    db: State<'_, AppDatabaseState>,
    input: UpsertTrackLyricsInput,
) -> AppResult<TrackLyricsRecord> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state
            .database()?
            .with_conn_mut(|conn| lyrics_db::upsert_track_lyrics(conn, &input))
    })
    .await?
}

#[tauri::command]
pub async fn lyrics_set_offset(
    db: State<'_, AppDatabaseState>,
    track_id: String,
    offset_ms: i64,
) -> AppResult<TrackLyricsRecord> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state
            .database()?
            .with_conn_mut(|conn| lyrics_db::set_lyrics_offset(conn, &track_id, offset_ms))
    })
    .await?
}

#[tauri::command]
pub async fn lyrics_set_protection(
    db: State<'_, AppDatabaseState>,
    track_id: String,
    lock_auto_overwrite: bool,
) -> AppResult<TrackLyricsRecord> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state.database()?.with_conn_mut(|conn| {
            lyrics_db::set_lyrics_protection(conn, &track_id, lock_auto_overwrite)
        })
    })
    .await?
}

#[tauri::command]
pub async fn lyrics_delete(db: State<'_, AppDatabaseState>, track_id: String) -> AppResult<bool> {
    let db_state = db.inner().clone();
    run_blocking(move || {
        db_state
            .database()?
            .with_conn_mut(|conn| lyrics_db::delete_track_lyrics(conn, &track_id))
    })
    .await?
}

#[tauri::command]
pub async fn lyrics_provider_get_exact(
    coordinator: State<'_, LyricsProviderCoordinator>,
    provider_id: Option<String>,
    query: LyricsLookupQuery,
) -> AppResult<ProviderRequestResult> {
    let coord = coordinator.inner().clone();
    run_blocking(move || coord.get_exact(provider_id.as_deref(), query)).await
}

#[tauri::command]
pub async fn lyrics_provider_search(
    coordinator: State<'_, LyricsProviderCoordinator>,
    provider_id: Option<String>,
    query: LyricsLookupQuery,
) -> AppResult<ProviderRequestResult> {
    let coord = coordinator.inner().clone();
    run_blocking(move || coord.search(provider_id.as_deref(), query)).await
}

#[tauri::command]
pub async fn lyrics_provider_get_by_id(
    coordinator: State<'_, LyricsProviderCoordinator>,
    provider_id: Option<String>,
    record_id: String,
    context: LyricsLookupQuery,
) -> AppResult<ProviderRequestResult> {
    let coord = coordinator.inner().clone();
    run_blocking(move || coord.get_by_id(provider_id.as_deref(), &record_id, context)).await
}

#[tauri::command]
pub fn lyrics_provider_cancel(
    coordinator: State<'_, LyricsProviderCoordinator>,
    request_id: u64,
) -> bool {
    coordinator.cancel_request(request_id)
}

#[tauri::command]
pub fn lyrics_provider_cancel_track(
    coordinator: State<'_, LyricsProviderCoordinator>,
    track_id: String,
) -> bool {
    coordinator.cancel_for_track(&track_id)
}

#[tauri::command]
pub async fn lyrics_apply_provider_candidate(
    db: State<'_, AppDatabaseState>,
    track_id: String,
    candidate: ProviderLyricsCandidate,
    replace_protected: Option<bool>,
) -> AppResult<ApplyProviderCandidateResult> {
    let db_state = db.inner().clone();
    let replace = replace_protected.unwrap_or(false);
    run_blocking(move || {
        let outcome = db_state.database()?.with_conn_mut(|conn| {
            persist_provider_candidate(conn, &track_id, &candidate, replace)
        })?;
        let dto = match outcome {
            ProviderPersistOutcome::Saved(rec) => ApplyProviderCandidateResult {
                outcome: "saved".to_string(),
                record: Some(rec),
            },
            ProviderPersistOutcome::Unchanged(rec) => ApplyProviderCandidateResult {
                outcome: "unchanged".to_string(),
                record: Some(rec),
            },
            ProviderPersistOutcome::SkippedProtected(rec) => ApplyProviderCandidateResult {
                outcome: "skipped_protected".to_string(),
                record: Some(rec),
            },
            ProviderPersistOutcome::SkippedLocalPrecedence(rec) => ApplyProviderCandidateResult {
                outcome: "skipped_local_precedence".to_string(),
                record: Some(rec),
            },
            ProviderPersistOutcome::IgnoredNonPersistable => ApplyProviderCandidateResult {
                outcome: "ignored_non_persistable".to_string(),
                record: None,
            },
        };
        Ok::<_, AppError>(dto)
    })
    .await?
}
