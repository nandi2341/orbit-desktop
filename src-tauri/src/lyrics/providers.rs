use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::lyrics::http::{
    encode_query_component, execute_with_redirect_policy, CancellationToken, CurlHttpTransport,
    HttpError, HttpRequest, HttpTransport, DEFAULT_CONNECT_TIMEOUT_SECS,
    DEFAULT_MAX_RESPONSE_BYTES, DEFAULT_TOTAL_TIMEOUT_SECS,
};
use crate::lyrics::models::{
    LyricsFormat, LyricsInstrumentalEvidence, LyricsProvenance, LyricsSourceKind, LyricsStatus,
    LyricsSyncKind, ParsedLyrics, UpsertTrackLyricsInput, MAX_RAW_LYRICS_BYTES,
};
use crate::lyrics::parser::{parse_lrc_lyrics, parse_plain_lyrics};

pub const LRCLIB_PROVIDER_ID: &str = "lrclib";
pub const LRCLIB_PROVIDER_NAME: &str = "LRCLIB";
pub const LRCLIB_BASE_URL: &str = "https://lrclib.net";
pub const LRCLIB_ALLOWED_HOSTS: &[&str] = &["lrclib.net"];
pub const ORBIT_USER_AGENT: &str = "ORBIT/0.1.0 (https://github.com/nandi2341/orbit-desktop)";
const LRCLIB_MAX_SEARCH_RESULTS: usize = 20;
const MAX_FIELD_LEN: usize = 512;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderAvailability {
    Ready,
    Deferred,
    Unsupported,
}

/// Static capability metadata for supported/evaluated online lyrics providers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderDescriptor {
    pub id: String,
    pub display_name: String,
    pub availability: ProviderAvailability,
    pub reason: Option<String>,
    pub attribution_required: bool,
    pub homepage_url: Option<String>,
}

/// Returns the authoritative M.7.4 provider catalog.
/// - LRCLIB: Ready (primary, documented official REST API).
/// - LRC.red: Deferred (official API workflow/schema could not be authoritatively verified).
/// - Spotify: Unsupported (official Spotify Web API exposes no lyrics endpoint).
pub fn list_provider_descriptors() -> Vec<ProviderDescriptor> {
    vec![
        ProviderDescriptor {
            id: LRCLIB_PROVIDER_ID.to_string(),
            display_name: LRCLIB_PROVIDER_NAME.to_string(),
            availability: ProviderAvailability::Ready,
            reason: None,
            attribution_required: false,
            homepage_url: Some(LRCLIB_BASE_URL.to_string()),
        },
        ProviderDescriptor {
            id: "lrc_red".to_string(),
            display_name: "LRC.red".to_string(),
            availability: ProviderAvailability::Deferred,
            reason: Some(
                "Deferred: official https://lrc.red/api schema and search-to-retrieval contract could not be authoritatively verified without scraping or guessing endpoints."
                    .to_string(),
            ),
            attribution_required: true,
            homepage_url: Some("https://lrc.red".to_string()),
        },
        ProviderDescriptor {
            id: "spotify".to_string(),
            display_name: "Spotify".to_string(),
            availability: ProviderAvailability::Unsupported,
            reason: Some(
                "Unsupported: the official Spotify Web API does not expose a lyrics endpoint. Unofficial/private APIs are prohibited."
                    .to_string(),
            ),
            attribution_required: false,
            homepage_url: Some("https://developer.spotify.com".to_string()),
        },
    ]
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LyricsLookupQuery {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<u64>,
    pub free_text_query: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MatchConfidence {
    Strong,
    Medium,
    Weak,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderErrorKind {
    Timeout,
    Network,
    ServerError,
    InvalidResponse,
    UnsupportedContentType,
    SecurityRejected,
    ResponseTooLarge,
    UnsupportedFormat,
}

/// Normalized online lyrics candidate suitable for preview/selection and DB persistence.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderLyricsCandidate {
    pub provider_id: String,
    pub provider_name: String,
    pub provider_track_ref: String,
    pub source_url: Option<String>,
    pub attribution: Option<String>,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: Option<u64>,
    pub status: LyricsStatus,
    pub sync_kind: LyricsSyncKind,
    pub raw_format: Option<LyricsFormat>,
    pub raw_text: Option<String>,
    pub parsed: Option<ParsedLyrics>,
    pub language: Option<String>,
    pub instrumental_evidence: Option<LyricsInstrumentalEvidence>,
    pub match_confidence: MatchConfidence,
    pub match_score: u8,
    pub warnings: Vec<String>,
}

impl ProviderLyricsCandidate {
    /// Converts a user-selected or auto-eligible online candidate into a validated M.7.1 write input.
    pub fn to_upsert_input(
        &self,
        track_id: &str,
        lock_auto_overwrite: bool,
        last_checked_at: Option<String>,
    ) -> UpsertTrackLyricsInput {
        UpsertTrackLyricsInput {
            track_id: track_id.to_string(),
            status: self.status,
            sync_kind: self.sync_kind,
            raw_format: self.raw_format,
            source_kind: LyricsSourceKind::OnlineProvider,
            raw_text: self.raw_text.clone(),
            parsed: self.parsed.clone(),
            language: self.language.clone(),
            offset_ms: 0,
            user_edited: false,
            lock_auto_overwrite,
            provenance: LyricsProvenance {
                provider_id: Some(self.provider_id.clone()),
                provider_name: Some(self.provider_name.clone()),
                provider_track_ref: Some(self.provider_track_ref.clone()),
                source_ref: self.source_url.clone(),
                attribution: self.attribution.clone(),
                instrumental_evidence: self.instrumental_evidence,
            },
            status_detail: if self.warnings.is_empty() {
                None
            } else {
                Some(self.warnings.join(" | "))
            },
            last_checked_at,
        }
    }
}

/// Structured outcome distinguishing matches, not-found, cancellation, rate limits, and errors.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProviderFetchOutcome {
    Found {
        candidate: Box<ProviderLyricsCandidate>,
    },
    Candidates {
        candidates: Vec<ProviderLyricsCandidate>,
    },
    NotFound,
    Cancelled,
    RateLimited {
        retry_after_secs: Option<u64>,
        message: String,
    },
    Error {
        error_kind: ProviderErrorKind,
        message: String,
    },
}

/// Provider interface isolating HTTP/response parsing from local sources and playback.
pub trait LyricsProvider: Send + Sync {
    fn descriptor(&self) -> ProviderDescriptor;
    fn get_exact(
        &self,
        query: &LyricsLookupQuery,
        token: &CancellationToken,
    ) -> ProviderFetchOutcome;
    fn get_by_id(
        &self,
        record_id: &str,
        context: &LyricsLookupQuery,
        token: &CancellationToken,
    ) -> ProviderFetchOutcome;
    fn search(&self, query: &LyricsLookupQuery, token: &CancellationToken) -> ProviderFetchOutcome;
}

/// LRCLIB official REST API adapter (`GET /api/get`, `GET /api/get/{id}`, `GET /api/search`).
/// Read-only: never publishes lyrics and never calls beta `/api/v2/*` endpoints.
pub struct LrclibProvider {
    transport: Arc<dyn HttpTransport>,
    verify_dns: bool,
}

impl Default for LrclibProvider {
    fn default() -> Self {
        Self::new(Arc::new(CurlHttpTransport))
    }
}

impl LrclibProvider {
    pub fn new(transport: Arc<dyn HttpTransport>) -> Self {
        Self {
            transport,
            verify_dns: true,
        }
    }

    #[cfg(any(test, debug_assertions))]
    pub fn with_transport_no_dns(transport: Arc<dyn HttpTransport>) -> Self {
        Self {
            transport,
            verify_dns: false,
        }
    }

    fn build_request(&self, url: String) -> HttpRequest {
        HttpRequest {
            url,
            user_agent: ORBIT_USER_AGENT.to_string(),
            accept: Some("application/json".to_string()),
            connect_timeout_secs: DEFAULT_CONNECT_TIMEOUT_SECS,
            total_timeout_secs: DEFAULT_TOTAL_TIMEOUT_SECS,
            max_bytes: DEFAULT_MAX_RESPONSE_BYTES,
            allowed_hosts: LRCLIB_ALLOWED_HOSTS,
        }
    }

    fn execute_json(
        &self,
        url: String,
        token: &CancellationToken,
    ) -> Result<Option<Value>, ProviderFetchOutcome> {
        let req = self.build_request(url);
        let response = match execute_with_redirect_policy(
            self.transport.as_ref(),
            &req,
            token,
            self.verify_dns,
        ) {
            Ok(r) => r,
            Err(HttpError::Cancelled) => return Err(ProviderFetchOutcome::Cancelled),
            Err(HttpError::Timeout) => {
                return Err(ProviderFetchOutcome::Error {
                    error_kind: ProviderErrorKind::Timeout,
                    message: "LRCLIB request timed out.".to_string(),
                });
            }
            Err(HttpError::SecurityRejected(msg)) => {
                return Err(ProviderFetchOutcome::Error {
                    error_kind: ProviderErrorKind::SecurityRejected,
                    message: msg,
                });
            }
            Err(HttpError::ResponseTooLarge) => {
                return Err(ProviderFetchOutcome::Error {
                    error_kind: ProviderErrorKind::ResponseTooLarge,
                    message: "LRCLIB response exceeded the 512 KiB safety limit.".to_string(),
                });
            }
            Err(HttpError::InvalidResponse(msg)) => {
                return Err(ProviderFetchOutcome::Error {
                    error_kind: ProviderErrorKind::InvalidResponse,
                    message: msg,
                });
            }
            Err(HttpError::Network(msg)) => {
                return Err(ProviderFetchOutcome::Error {
                    error_kind: ProviderErrorKind::Network,
                    message: msg,
                });
            }
        };

        if token.is_cancelled() {
            return Err(ProviderFetchOutcome::Cancelled);
        }

        match response.status_code {
            404 => return Ok(None),
            429 => {
                return Err(ProviderFetchOutcome::RateLimited {
                    retry_after_secs: response.retry_after_secs,
                    message: "LRCLIB rate limit reached. Please try again later.".to_string(),
                });
            }
            503 | 500..=599 => {
                return Err(ProviderFetchOutcome::Error {
                    error_kind: ProviderErrorKind::ServerError,
                    message: format!("LRCLIB returned HTTP {}.", response.status_code),
                });
            }
            200..=299 => {}
            other => {
                return Err(ProviderFetchOutcome::Error {
                    error_kind: ProviderErrorKind::ServerError,
                    message: format!("LRCLIB returned unexpected HTTP {other}."),
                });
            }
        }

        let is_json = response
            .content_type
            .as_deref()
            .is_some_and(|ct| ct.to_ascii_lowercase().contains("application/json"));
        if !is_json {
            return Err(ProviderFetchOutcome::Error {
                error_kind: ProviderErrorKind::UnsupportedContentType,
                message: "LRCLIB returned a non-JSON Content-Type.".to_string(),
            });
        }

        let parsed: Value =
            serde_json::from_slice(&response.body).map_err(|_| ProviderFetchOutcome::Error {
                error_kind: ProviderErrorKind::InvalidResponse,
                message: "LRCLIB returned malformed JSON.".to_string(),
            })?;
        Ok(Some(parsed))
    }
}

impl LyricsProvider for LrclibProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: LRCLIB_PROVIDER_ID.to_string(),
            display_name: LRCLIB_PROVIDER_NAME.to_string(),
            availability: ProviderAvailability::Ready,
            reason: None,
            attribution_required: false,
            homepage_url: Some(LRCLIB_BASE_URL.to_string()),
        }
    }

    fn get_exact(
        &self,
        query: &LyricsLookupQuery,
        token: &CancellationToken,
    ) -> ProviderFetchOutcome {
        let title = query.title.trim();
        let artist = query.artist.trim();
        if title.is_empty() || artist.is_empty() {
            return ProviderFetchOutcome::Error {
                error_kind: ProviderErrorKind::InvalidResponse,
                message: "Exact LRCLIB lookup requires both title and artist.".to_string(),
            };
        }

        let mut url = format!(
            "{LRCLIB_BASE_URL}/api/get?track_name={}&artist_name={}",
            encode_query_component(title),
            encode_query_component(artist),
        );
        if let Some(album) = query
            .album
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            url.push_str("&album_name=");
            url.push_str(&encode_query_component(album));
        }
        if let Some(dur_ms) = query.duration_ms.filter(|d| *d > 0) {
            let secs = (dur_ms + 500) / 1000;
            url.push_str("&duration=");
            url.push_str(&secs.to_string());
        }

        let json = match self.execute_json(url, token) {
            Ok(Some(v)) => v,
            Ok(None) => return ProviderFetchOutcome::NotFound,
            Err(outcome) => return outcome,
        };

        match normalize_lrclib_record(&json, query) {
            Ok(candidate) => ProviderFetchOutcome::Found {
                candidate: Box::new(candidate),
            },
            Err(msg) => ProviderFetchOutcome::Error {
                error_kind: ProviderErrorKind::InvalidResponse,
                message: msg,
            },
        }
    }

    fn get_by_id(
        &self,
        record_id: &str,
        context: &LyricsLookupQuery,
        token: &CancellationToken,
    ) -> ProviderFetchOutcome {
        let trimmed = record_id.trim();
        if trimmed.is_empty() || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
            return ProviderFetchOutcome::Error {
                error_kind: ProviderErrorKind::SecurityRejected,
                message: "LRCLIB record ID must be numeric.".to_string(),
            };
        }

        let url = format!("{LRCLIB_BASE_URL}/api/get/{trimmed}");
        let json = match self.execute_json(url, token) {
            Ok(Some(v)) => v,
            Ok(None) => return ProviderFetchOutcome::NotFound,
            Err(outcome) => return outcome,
        };

        match normalize_lrclib_record(&json, context) {
            Ok(candidate) => ProviderFetchOutcome::Found {
                candidate: Box::new(candidate),
            },
            Err(msg) => ProviderFetchOutcome::Error {
                error_kind: ProviderErrorKind::InvalidResponse,
                message: msg,
            },
        }
    }

    fn search(&self, query: &LyricsLookupQuery, token: &CancellationToken) -> ProviderFetchOutcome {
        let free_q = query
            .free_text_query
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let title = query.title.trim();

        let url = if let Some(q) = free_q {
            format!(
                "{LRCLIB_BASE_URL}/api/search?q={}",
                encode_query_component(q)
            )
        } else if !title.is_empty() {
            let mut u = format!(
                "{LRCLIB_BASE_URL}/api/search?track_name={}",
                encode_query_component(title)
            );
            if !query.artist.trim().is_empty() {
                u.push_str("&artist_name=");
                u.push_str(&encode_query_component(query.artist.trim()));
            }
            if let Some(album) = query
                .album
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                u.push_str("&album_name=");
                u.push_str(&encode_query_component(album));
            }
            u
        } else {
            return ProviderFetchOutcome::Error {
                error_kind: ProviderErrorKind::InvalidResponse,
                message: "Enter a search query or track title to search LRCLIB.".to_string(),
            };
        };

        let json = match self.execute_json(url, token) {
            Ok(Some(v)) => v,
            Ok(None) => return ProviderFetchOutcome::NotFound,
            Err(outcome) => return outcome,
        };

        let Some(arr) = json.as_array() else {
            return ProviderFetchOutcome::Error {
                error_kind: ProviderErrorKind::InvalidResponse,
                message: "LRCLIB search response was not a JSON array.".to_string(),
            };
        };

        let mut candidates = Vec::new();
        for item in arr.iter().take(LRCLIB_MAX_SEARCH_RESULTS) {
            if let Ok(candidate) = normalize_lrclib_record(item, query) {
                candidates.push(candidate);
            }
        }

        if candidates.is_empty() {
            return ProviderFetchOutcome::NotFound;
        }

        // Rank deterministically: higher score first, then synced over plain, then shorter ID.
        candidates.sort_by(|a, b| {
            b.match_score
                .cmp(&a.match_score)
                .then_with(|| sync_rank(b.sync_kind).cmp(&sync_rank(a.sync_kind)))
                .then_with(|| a.provider_track_ref.cmp(&b.provider_track_ref))
        });

        ProviderFetchOutcome::Candidates { candidates }
    }
}

fn sync_rank(kind: LyricsSyncKind) -> u8 {
    match kind {
        LyricsSyncKind::WordSynced => 3,
        LyricsSyncKind::LineSynced => 2,
        LyricsSyncKind::Plain => 1,
        LyricsSyncKind::None => 0,
    }
}

fn clean_bounded_str(val: Option<&Value>, max_len: usize) -> Option<String> {
    let s = val?.as_str()?.trim();
    if s.is_empty() {
        return None;
    }
    Some(s.chars().take(max_len).collect())
}

fn normalize_match_text(input: &str) -> String {
    input
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Computes match confidence between a local track query and an online candidate.
/// Strong match requires exact/near-exact title AND artist AND compatible duration (<= 5s when known).
pub fn compute_match_confidence(
    query: &LyricsLookupQuery,
    cand_title: &str,
    cand_artist: &str,
    cand_album: Option<&str>,
    cand_duration_ms: Option<u64>,
) -> (MatchConfidence, u8) {
    let qt = normalize_match_text(&query.title);
    let ct = normalize_match_text(cand_title);
    let qa = normalize_match_text(&query.artist);
    let ca = normalize_match_text(cand_artist);

    let title_exact = !qt.is_empty() && qt == ct;
    let artist_exact = !qa.is_empty() && qa == ca;

    let mut score: i32 = 0;
    if title_exact {
        score += 45;
    } else if !qt.is_empty() && !ct.is_empty() && (ct.contains(&qt) || qt.contains(&ct)) {
        score += 20;
    }

    if artist_exact {
        score += 35;
    } else if !qa.is_empty() && !ca.is_empty() && (ca.contains(&qa) || qa.contains(&ca)) {
        score += 15;
    }

    let mut duration_ok = true;
    if let (Some(qd), Some(cd)) = (query.duration_ms.filter(|d| *d > 0), cand_duration_ms) {
        let diff_ms = qd.abs_diff(cd);
        if diff_ms <= 2_000 {
            score += 15;
        } else if diff_ms <= 5_000 {
            score += 8;
        } else if diff_ms > 10_000 {
            score -= 15;
            duration_ok = false;
        } else {
            duration_ok = false;
        }
    }

    if let (Some(qal), Some(cal)) = (
        query
            .album
            .as_deref()
            .map(normalize_match_text)
            .filter(|s| !s.is_empty()),
        cand_album
            .map(normalize_match_text)
            .filter(|s| !s.is_empty()),
    ) {
        if qal == cal {
            score += 5;
        }
    }

    let clamped = score.clamp(0, 100) as u8;
    let confidence = if clamped >= 80 && title_exact && artist_exact && duration_ok {
        MatchConfidence::Strong
    } else if clamped >= 55 {
        MatchConfidence::Medium
    } else {
        MatchConfidence::Weak
    };
    (confidence, clamped)
}

fn normalize_lrclib_record(
    value: &Value,
    query: &LyricsLookupQuery,
) -> Result<ProviderLyricsCandidate, String> {
    let obj = value
        .as_object()
        .ok_or_else(|| "LRCLIB record must be a JSON object.".to_string())?;

    let id = obj
        .get("id")
        .and_then(|v| {
            v.as_u64()
                .map(|n| n.to_string())
                .or_else(|| v.as_str().map(str::to_string))
        })
        .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        .ok_or_else(|| "LRCLIB record missing numeric id.".to_string())?;

    let title = clean_bounded_str(
        obj.get("trackName").or_else(|| obj.get("name")),
        MAX_FIELD_LEN,
    )
    .ok_or_else(|| "LRCLIB record missing trackName.".to_string())?;
    let artist = clean_bounded_str(obj.get("artistName"), MAX_FIELD_LEN)
        .ok_or_else(|| "LRCLIB record missing artistName.".to_string())?;
    let album = clean_bounded_str(obj.get("albumName"), MAX_FIELD_LEN);
    let language = clean_bounded_str(obj.get("lang"), 64);

    let duration_ms = obj
        .get("duration")
        .and_then(Value::as_f64)
        .filter(|d| d.is_finite() && *d > 0.0 && *d < 86_400.0)
        .map(|d| (d * 1000.0).round() as u64);

    let instrumental_flag = obj
        .get("instrumental")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let synced_raw = obj
        .get("syncedLyrics")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= MAX_RAW_LYRICS_BYTES)
        .map(str::to_string);
    let plain_raw = obj
        .get("plainLyrics")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= MAX_RAW_LYRICS_BYTES)
        .map(str::to_string);

    let (match_confidence, match_score) =
        compute_match_confidence(query, &title, &artist, album.as_deref(), duration_ms);

    let mut warnings = Vec::new();
    let (status, sync_kind, raw_format, raw_text, parsed, instrumental_evidence) =
        if let Some(synced) = synced_raw {
            match parse_lrc_lyrics(&synced) {
                Ok(doc) => {
                    warnings.extend(doc.warnings);
                    (
                        LyricsStatus::Available,
                        doc.sync_kind,
                        Some(doc.format),
                        Some(synced),
                        Some(doc.parsed),
                        None,
                    )
                }
                Err(err) => {
                    warnings.push(format!("Synced lyrics could not be parsed: {err}"));
                    if let Some(plain) = plain_raw {
                        match parse_plain_lyrics(&plain) {
                            Ok(doc) => (
                                LyricsStatus::Available,
                                doc.sync_kind,
                                Some(doc.format),
                                Some(plain),
                                Some(doc.parsed),
                                None,
                            ),
                            Err(_) => (
                                LyricsStatus::UnsupportedFormat,
                                LyricsSyncKind::None,
                                None,
                                None,
                                None,
                                None,
                            ),
                        }
                    } else {
                        (
                            LyricsStatus::UnsupportedFormat,
                            LyricsSyncKind::None,
                            None,
                            None,
                            None,
                            None,
                        )
                    }
                }
            }
        } else if let Some(plain) = plain_raw {
            match parse_plain_lyrics(&plain) {
                Ok(doc) => (
                    LyricsStatus::Available,
                    doc.sync_kind,
                    Some(doc.format),
                    Some(plain),
                    Some(doc.parsed),
                    None,
                ),
                Err(err) => {
                    warnings.push(format!("Plain lyrics could not be parsed: {err}"));
                    (
                        LyricsStatus::UnsupportedFormat,
                        LyricsSyncKind::None,
                        None,
                        None,
                        None,
                        None,
                    )
                }
            }
        } else if instrumental_flag {
            if match_confidence == MatchConfidence::Strong {
                (
                    LyricsStatus::ProviderInstrumental,
                    LyricsSyncKind::None,
                    None,
                    None,
                    None,
                    Some(LyricsInstrumentalEvidence::ProviderFlag),
                )
            } else {
                warnings.push(
                "Provider flagged candidate as instrumental, but match confidence is below Strong."
                    .to_string(),
            );
                (
                    LyricsStatus::Unavailable,
                    LyricsSyncKind::None,
                    None,
                    None,
                    None,
                    None,
                )
            }
        } else {
            (
                LyricsStatus::Unavailable,
                LyricsSyncKind::None,
                None,
                None,
                None,
                None,
            )
        };

    let source_url = Some(format!("{LRCLIB_BASE_URL}/api/get/{id}"));
    Ok(ProviderLyricsCandidate {
        provider_id: LRCLIB_PROVIDER_ID.to_string(),
        provider_name: LRCLIB_PROVIDER_NAME.to_string(),
        provider_track_ref: id,
        source_url,
        attribution: Some("Lyrics provided by LRCLIB (lrclib.net)".to_string()),
        title,
        artist,
        album,
        duration_ms,
        status,
        sync_kind,
        raw_format,
        raw_text,
        parsed,
        language,
        instrumental_evidence,
        match_confidence,
        match_score,
        warnings,
    })
}
