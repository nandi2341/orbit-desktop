use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::{lyrics as lyrics_db, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::lyrics::{
    persist_provider_candidate, LyricsLookupQuery, LyricsProviderCoordinator, ProviderDescriptor,
    ProviderLyricsCandidate, ProviderPersistOutcome, ProviderRequestResult, TrackLyricsRecord,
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
