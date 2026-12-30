use std::sync::Arc;

use serde_json::{json, Value};

use crate::lyrics::http::CancellationToken;
use crate::youtube::http::{
    CurlPostTransport, PostRequest, PostTransport, DEFAULT_CONNECT_TIMEOUT_SECS,
    DEFAULT_SEARCH_MAX_BYTES, DEFAULT_SEARCH_TIMEOUT_SECS,
};
use crate::youtube::models::{
    validate_video_id, YouTubeError, YouTubeErrorCode, YouTubeResult, YouTubeTrackMetadata,
};

pub const YOUTUBE_MUSIC_ORIGIN: &str = "https://music.youtube.com";
pub const YOUTUBE_MUSIC_ALLOWED_HOSTS: &[&str] = &["music.youtube.com"];
pub const INNERTUBE_SEARCH_URL: &str = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";
pub const SONGS_FILTER_PARAMS: &str = "EgWKAQIIAWoQEAMQBBAJEAoQBRAREBAQFQ%3D%3D";
const INNERTUBE_CLIENT_NAME: &str = "WEB_REMIX";
const INNERTUBE_CLIENT_VERSION: &str = "1.20261201.01.00";
const BROWSER_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// Experimental unauthenticated YouTube Music InnerTube search client (songs filter).
pub struct YouTubeMusicSearchClient {
    transport: Arc<dyn PostTransport>,
    timeout_secs: u32,
}

impl Default for YouTubeMusicSearchClient {
    fn default() -> Self {
        Self::new(Arc::new(CurlPostTransport))
    }
}

impl YouTubeMusicSearchClient {
    pub fn new(transport: Arc<dyn PostTransport>) -> Self {
        Self {
            transport,
            timeout_secs: DEFAULT_SEARCH_TIMEOUT_SECS,
        }
    }

    pub fn with_timeout_secs(mut self, timeout_secs: u32) -> Self {
        self.timeout_secs = timeout_secs.clamp(3, 60);
        self
    }

    /// Searches YouTube Music songs via InnerTube without login or cookies.
    pub fn search_songs(
        &self,
        query: &str,
        limit: usize,
        token: &CancellationToken,
    ) -> YouTubeResult<Vec<YouTubeTrackMetadata>> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }
        if token.is_cancelled() {
            return Err(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Search request was cancelled.",
            ));
        }

        let payload = json!({
            "context": {
                "client": {
                    "clientName": INNERTUBE_CLIENT_NAME,
                    "clientVersion": INNERTUBE_CLIENT_VERSION,
                    "hl": "en",
                    "gl": "US"
                }
            },
            "query": trimmed,
            "params": SONGS_FILTER_PARAMS
        });

        let body = serde_json::to_vec(&payload).map_err(|err| {
            YouTubeError::with_details(
                YouTubeErrorCode::InvalidResponse,
                "Failed to serialize InnerTube search request.",
                err.to_string(),
            )
        })?;

        let req = PostRequest {
            url: INNERTUBE_SEARCH_URL.to_string(),
            body,
            content_type: "application/json",
            origin: Some(YOUTUBE_MUSIC_ORIGIN),
            user_agent: BROWSER_USER_AGENT,
            connect_timeout_secs: DEFAULT_CONNECT_TIMEOUT_SECS,
            total_timeout_secs: self.timeout_secs,
            max_bytes: DEFAULT_SEARCH_MAX_BYTES,
            allowed_hosts: YOUTUBE_MUSIC_ALLOWED_HOSTS,
        };

        let resp = self.transport.execute(&req, token)?;
        if !(200..300).contains(&resp.status_code) {
            return Err(YouTubeError::with_details(
                YouTubeErrorCode::Network,
                format!("YouTube Music search returned HTTP {}.", resp.status_code),
                resp.status_code.to_string(),
            ));
        }

        parse_search_response(&resp.body, limit.clamp(1, 50))
    }
}

/// Parses an InnerTube `search` JSON payload into normalized song metadata entries.
pub fn parse_search_response(body: &[u8], limit: usize) -> YouTubeResult<Vec<YouTubeTrackMetadata>> {
    let root: Value = serde_json::from_slice(body).map_err(|err| {
        YouTubeError::with_details(
            YouTubeErrorCode::InvalidResponse,
            "Could not parse InnerTube search JSON response.",
            err.to_string(),
        )
    })?;

    let mut results = Vec::new();
    let Some(sections) = root
        .pointer("/contents/tabbedSearchResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .and_then(Value::as_array)
    else {
        return Ok(results);
    };

    for section in sections {
        // Primary shelf containing song rows.
        if let Some(items) = section
            .pointer("/musicShelfRenderer/contents")
            .and_then(Value::as_array)
        {
            for item in items {
                if results.len() >= limit {
                    return Ok(results);
                }
                if let Some(renderer) = item.get("musicResponsiveListItemRenderer") {
                    if let Some(track) = parse_song_list_item(renderer) {
                        if !results
                            .iter()
                            .any(|existing: &YouTubeTrackMetadata| existing.video_id == track.video_id)
                        {
                            results.push(track);
                        }
                    }
                }
            }
        }
    }

    Ok(results)
}

fn parse_song_list_item(renderer: &Value) -> Option<YouTubeTrackMetadata> {
    let raw_video_id = renderer
        .pointer("/playlistItemData/videoId")
        .and_then(Value::as_str)
        .or_else(|| {
            renderer
                .pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId")
                .and_then(Value::as_str)
        })?;
    let video_id = validate_video_id(raw_video_id).ok()?;

    let title = renderer
        .pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs")
        .and_then(Value::as_array)
        .map(|runs| collect_runs_text(runs))
        .filter(|s| !s.is_empty())?;

    let mut artist = String::new();
    let mut album: Option<String> = None;
    let mut duration_ms: Option<u64> = None;

    if let Some(runs) = renderer
        .pointer("/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text/runs")
        .and_then(Value::as_array)
    {
        for run in runs {
            let text = run.get("text").and_then(Value::as_str).unwrap_or("").trim();
            if text.is_empty() || text == "•" || text == "·" || text == "," || text == "&" {
                continue;
            }
            let page_type = run
                .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
                .and_then(Value::as_str);

            match page_type {
                Some("MUSIC_PAGE_TYPE_ARTIST") | Some("MUSIC_PAGE_TYPE_USER_CHANNEL") => {
                    if artist.is_empty() {
                        artist = text.to_string();
                    } else if !artist.contains(text) {
                        artist.push_str(", ");
                        artist.push_str(text);
                    }
                }
                Some("MUSIC_PAGE_TYPE_ALBUM") => {
                    if album.is_none() {
                        album = Some(text.to_string());
                    }
                }
                _ => {
                    if duration_ms.is_none() {
                        if let Some(ms) = parse_duration_ms(text) {
                            duration_ms = Some(ms);
                        } else if artist.is_empty()
                            && !matches!(text.to_ascii_lowercase().as_str(), "song" | "video" | "single" | "ep")
                        {
                            // Fallback when InnerTube omits browseEndpoint on artist runs.
                            artist = text.to_string();
                        }
                    }
                }
            }
        }
    }

    if artist.is_empty() {
        artist = "Unknown Artist".to_string();
    }

    let thumbnail_url = renderer
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
        .and_then(Value::as_array)
        .and_then(|thumbs| {
            thumbs
                .iter()
                .filter_map(|t| {
                    let url = t.get("url").and_then(Value::as_str)?.trim();
                    if !url.starts_with("https://") {
                        return None;
                    }
                    let area = t.get("width").and_then(Value::as_u64).unwrap_or(0)
                        * t.get("height").and_then(Value::as_u64).unwrap_or(0);
                    Some((area, url.to_string()))
                })
                .max_by_key(|(area, _)| *area)
                .map(|(_, url)| url)
        });

    Some(YouTubeTrackMetadata {
        video_id,
        title,
        artist,
        album,
        duration_ms,
        thumbnail_url,
    })
}

fn collect_runs_text(runs: &[Value]) -> String {
    let mut out = String::new();
    for run in runs {
        if let Some(t) = run.get("text").and_then(Value::as_str) {
            out.push_str(t);
        }
    }
    out.trim().to_string()
}

/// Parses `"M:SS"` or `"H:MM:SS"` duration strings into milliseconds.
pub fn parse_duration_ms(text: &str) -> Option<u64> {
    let trimmed = text.trim();
    if trimmed.is_empty() || !trimmed.bytes().all(|b| b.is_ascii_digit() || b == b':') {
        return None;
    }
    let parts: Vec<u64> = trimmed
        .split(':')
        .map(|p| p.parse::<u64>().ok())
        .collect::<Option<Vec<_>>>()?;
    let total_secs = match parts.as_slice() {
        [m, s] if *s < 60 => m.checked_mul(60)?.checked_add(*s)?,
        [h, m, s] if *m < 60 && *s < 60 => h
            .checked_mul(3600)?
            .checked_add(m.checked_mul(60)?)?
            .checked_add(*s)?,
        _ => return None,
    };
    total_secs.checked_mul(1000)
}
