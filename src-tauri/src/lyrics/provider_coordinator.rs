use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::db::lyrics as lyrics_db;
use crate::error::AppResult;
use crate::lyrics::http::CancellationToken;
use crate::lyrics::models::{
    LyricsSourceKind, LyricsStatus, LyricsUpsertOutcome, TrackLyricsRecord,
};
use crate::lyrics::providers::{
    list_provider_descriptors, LrclibProvider, LyricsLookupQuery, LyricsProvider,
    ProviderDescriptor, ProviderErrorKind, ProviderFetchOutcome, ProviderLyricsCandidate,
    LRCLIB_PROVIDER_ID,
};
use crate::validation::now_utc_iso;

const MIN_PACING_INTERVAL: Duration = Duration::from_millis(350);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRequestResult {
    pub request_id: u64,
    pub track_id: String,
    pub provider_id: String,
    pub outcome: ProviderFetchOutcome,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProviderPersistOutcome {
    Saved(TrackLyricsRecord),
    Unchanged(TrackLyricsRecord),
    SkippedProtected(TrackLyricsRecord),
    SkippedLocalPrecedence(TrackLyricsRecord),
    IgnoredNonPersistable,
}

struct ActiveRequest {
    request_id: u64,
    track_id: String,
    token: CancellationToken,
}

struct CoordinatorState {
    next_request_id: u64,
    active: Option<ActiveRequest>,
    cooldown_until: HashMap<String, Instant>,
    last_request_at: HashMap<String, Instant>,
}

/// Thread-safe manual/opt-in online lyrics request coordinator.
/// - Cancels any prior in-flight request when a new request starts or a track changes.
/// - Discards stale responses so they never overwrite newer results.
/// - Enforces conservative pacing and honors HTTP 429 `Retry-After` cooldowns.
/// - Completely isolated from the native audio actor and CPAL callback.
#[derive(Clone)]
pub struct LyricsProviderCoordinator {
    providers: Arc<HashMap<String, Arc<dyn LyricsProvider>>>,
    state: Arc<Mutex<CoordinatorState>>,
}

impl Default for LyricsProviderCoordinator {
    fn default() -> Self {
        Self::new(vec![Arc::new(LrclibProvider::default())])
    }
}

impl LyricsProviderCoordinator {
    pub fn new(provider_list: Vec<Arc<dyn LyricsProvider>>) -> Self {
        let mut map = HashMap::new();
        for p in provider_list {
            let desc = p.descriptor();
            map.insert(desc.id, p);
        }
        Self {
            providers: Arc::new(map),
            state: Arc::new(Mutex::new(CoordinatorState {
                next_request_id: 1,
                active: None,
                cooldown_until: HashMap::new(),
                last_request_at: HashMap::new(),
            })),
        }
    }

    pub fn list_providers(&self) -> Vec<ProviderDescriptor> {
        list_provider_descriptors()
    }

    fn begin_request(
        &self,
        provider_id: &str,
        track_id: &str,
    ) -> Result<(u64, CancellationToken), ProviderRequestResult> {
        let mut guard = self.state.lock().expect("lyrics coordinator lock");

        // Cancel any previously active request immediately.
        if let Some(prev) = guard.active.take() {
            prev.token.cancel();
        }

        let now = Instant::now();
        if let Some(until) = guard.cooldown_until.get(provider_id).copied() {
            if now < until {
                let remaining = until.saturating_duration_since(now).as_secs().max(1);
                return Err(ProviderRequestResult {
                    request_id: 0,
                    track_id: track_id.to_string(),
                    provider_id: provider_id.to_string(),
                    outcome: ProviderFetchOutcome::RateLimited {
                        retry_after_secs: Some(remaining),
                        message: format!("Provider cooldown active. Please retry in {remaining}s."),
                    },
                });
            }
        }

        if let Some(last) = guard.last_request_at.get(provider_id).copied() {
            if now.saturating_duration_since(last) < MIN_PACING_INTERVAL {
                return Err(ProviderRequestResult {
                    request_id: 0,
                    track_id: track_id.to_string(),
                    provider_id: provider_id.to_string(),
                    outcome: ProviderFetchOutcome::RateLimited {
                        retry_after_secs: Some(1),
                        message: "Please wait briefly before sending another provider request."
                            .to_string(),
                    },
                });
            }
        }

        let request_id = guard.next_request_id;
        guard.next_request_id = guard.next_request_id.wrapping_add(1).max(1);
        guard.last_request_at.insert(provider_id.to_string(), now);

        let token = CancellationToken::new();
        guard.active = Some(ActiveRequest {
            request_id,
            track_id: track_id.to_string(),
            token: token.clone(),
        });
        Ok((request_id, token))
    }

    fn finish_request(
        &self,
        request_id: u64,
        provider_id: &str,
        track_id: &str,
        outcome: ProviderFetchOutcome,
    ) -> ProviderRequestResult {
        let mut guard = self.state.lock().expect("lyrics coordinator lock");

        if let ProviderFetchOutcome::RateLimited {
            retry_after_secs, ..
        } = &outcome
        {
            let secs = retry_after_secs.unwrap_or(15).clamp(1, 3_600);
            guard.cooldown_until.insert(
                provider_id.to_string(),
                Instant::now() + Duration::from_secs(secs),
            );
        }

        let is_current = guard
            .active
            .as_ref()
            .is_some_and(|a| a.request_id == request_id);
        if is_current {
            guard.active = None;
            ProviderRequestResult {
                request_id,
                track_id: track_id.to_string(),
                provider_id: provider_id.to_string(),
                outcome,
            }
        } else {
            // Superseded or cancelled — never expose stale response as authoritative.
            ProviderRequestResult {
                request_id,
                track_id: track_id.to_string(),
                provider_id: provider_id.to_string(),
                outcome: ProviderFetchOutcome::Cancelled,
            }
        }
    }

    fn resolve_provider(
        &self,
        provider_id: &str,
    ) -> Result<Arc<dyn LyricsProvider>, ProviderFetchOutcome> {
        if let Some(p) = self.providers.get(provider_id) {
            return Ok(Arc::clone(p));
        }
        let desc = list_provider_descriptors()
            .into_iter()
            .find(|d| d.id == provider_id);
        let msg = match desc.and_then(|d| d.reason) {
            Some(reason) => reason,
            None => format!("Unknown lyrics provider '{provider_id}'."),
        };
        Err(ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::UnsupportedFormat,
            message: msg,
        })
    }

    pub fn get_exact(
        &self,
        provider_id: Option<&str>,
        query: LyricsLookupQuery,
    ) -> ProviderRequestResult {
        let pid = provider_id.unwrap_or(LRCLIB_PROVIDER_ID);
        let provider = match self.resolve_provider(pid) {
            Ok(p) => p,
            Err(outcome) => {
                return ProviderRequestResult {
                    request_id: 0,
                    track_id: query.track_id,
                    provider_id: pid.to_string(),
                    outcome,
                };
            }
        };
        let (request_id, token) = match self.begin_request(pid, &query.track_id) {
            Ok(v) => v,
            Err(res) => return res,
        };
        let outcome = provider.get_exact(&query, &token);
        self.finish_request(request_id, pid, &query.track_id, outcome)
    }

    pub fn search(
        &self,
        provider_id: Option<&str>,
        query: LyricsLookupQuery,
    ) -> ProviderRequestResult {
        let pid = provider_id.unwrap_or(LRCLIB_PROVIDER_ID);
        let provider = match self.resolve_provider(pid) {
            Ok(p) => p,
            Err(outcome) => {
                return ProviderRequestResult {
                    request_id: 0,
                    track_id: query.track_id,
                    provider_id: pid.to_string(),
                    outcome,
                };
            }
        };
        let (request_id, token) = match self.begin_request(pid, &query.track_id) {
            Ok(v) => v,
            Err(res) => return res,
        };
        let outcome = provider.search(&query, &token);
        self.finish_request(request_id, pid, &query.track_id, outcome)
    }

    pub fn get_by_id(
        &self,
        provider_id: Option<&str>,
        record_id: &str,
        context: LyricsLookupQuery,
    ) -> ProviderRequestResult {
        let pid = provider_id.unwrap_or(LRCLIB_PROVIDER_ID);
        let provider = match self.resolve_provider(pid) {
            Ok(p) => p,
            Err(outcome) => {
                return ProviderRequestResult {
                    request_id: 0,
                    track_id: context.track_id,
                    provider_id: pid.to_string(),
                    outcome,
                };
            }
        };
        let (request_id, token) = match self.begin_request(pid, &context.track_id) {
            Ok(v) => v,
            Err(res) => return res,
        };
        let outcome = provider.get_by_id(record_id, &context, &token);
        self.finish_request(request_id, pid, &context.track_id, outcome)
    }

    /// Explicitly cancels an in-flight request by ID. Returns `true` if cancelled.
    pub fn cancel_request(&self, request_id: u64) -> bool {
        let mut guard = self.state.lock().expect("lyrics coordinator lock");
        if guard
            .active
            .as_ref()
            .is_some_and(|a| a.request_id == request_id)
        {
            if let Some(active) = guard.active.take() {
                active.token.cancel();
                return true;
            }
        }
        false
    }

    /// Cancels any active request belonging to `track_id` (e.g., on track change).
    pub fn cancel_for_track(&self, track_id: &str) -> bool {
        let mut guard = self.state.lock().expect("lyrics coordinator lock");
        if guard
            .active
            .as_ref()
            .is_some_and(|a| a.track_id == track_id)
        {
            if let Some(active) = guard.active.take() {
                active.token.cancel();
                return true;
            }
        }
        false
    }

    /// Cancels any active request on app shutdown.
    pub fn cancel_all(&self) {
        if let Ok(mut guard) = self.state.lock() {
            if let Some(active) = guard.active.take() {
                active.token.cancel();
            }
        }
    }

    #[cfg(any(test, debug_assertions))]
    pub fn reset_pacing_for_test(&self) {
        if let Ok(mut guard) = self.state.lock() {
            guard.last_request_at.clear();
            guard.cooldown_until.clear();
        }
    }
}

fn is_local_lyrics_source(source: LyricsSourceKind) -> bool {
    matches!(
        source,
        LyricsSourceKind::UserCreated
            | LyricsSourceKind::ClipboardPaste
            | LyricsSourceKind::FileImport
            | LyricsSourceKind::Sidecar
            | LyricsSourceKind::Embedded
    )
}

fn candidate_matches_record(existing: &TrackLyricsRecord, cand: &ProviderLyricsCandidate) -> bool {
    existing.status == cand.status
        && existing.sync_kind == cand.sync_kind
        && existing.raw_format == cand.raw_format
        && existing.source_kind == LyricsSourceKind::OnlineProvider
        && existing.raw_text == cand.raw_text
        && existing.parsed == cand.parsed
        && existing.language == cand.language
        && existing.provenance.provider_id.as_deref() == Some(cand.provider_id.as_str())
        && existing.provenance.provider_track_ref.as_deref()
            == Some(cand.provider_track_ref.as_str())
        && existing.provenance.instrumental_evidence == cand.instrumental_evidence
}

/// Persists an online provider candidate into `music_track_lyrics`:
/// - Never persists transient `ProviderError`.
/// - When `replace_protected == false`, strictly protects user-edited, locked,
///   AND existing local (`user_created`, `clipboard_paste`, `file_import`, `sidecar`, `embedded`) records.
/// - Skips redundant DB writes when content and provider provenance match identically.
/// - Never writes back to audio files.
pub fn persist_provider_candidate(
    conn: &mut Connection,
    track_id: &str,
    candidate: &ProviderLyricsCandidate,
    replace_protected: bool,
) -> AppResult<ProviderPersistOutcome> {
    if candidate.status == LyricsStatus::ProviderError || !candidate.status.is_persistable() {
        return Ok(ProviderPersistOutcome::IgnoredNonPersistable);
    }

    if let Some(existing) = lyrics_db::get_track_lyrics(conn, track_id)? {
        if !replace_protected {
            if existing.is_protected_from_auto_overwrite() {
                return Ok(ProviderPersistOutcome::SkippedProtected(existing));
            }
            if is_local_lyrics_source(existing.source_kind)
                && existing.status == LyricsStatus::Available
            {
                return Ok(ProviderPersistOutcome::SkippedLocalPrecedence(existing));
            }
        }
        if candidate_matches_record(&existing, candidate) {
            return Ok(ProviderPersistOutcome::Unchanged(existing));
        }
    }

    let input = candidate.to_upsert_input(track_id, false, Some(now_utc_iso()));
    if replace_protected {
        let saved = lyrics_db::upsert_track_lyrics(conn, &input)?;
        Ok(ProviderPersistOutcome::Saved(saved))
    } else {
        match lyrics_db::apply_lyrics_if_unprotected(conn, &input)? {
            LyricsUpsertOutcome::Saved(saved) => Ok(ProviderPersistOutcome::Saved(saved)),
            LyricsUpsertOutcome::SkippedProtected(existing) => {
                Ok(ProviderPersistOutcome::SkippedProtected(existing))
            }
        }
    }
}
