use std::net::{IpAddr, ToSocketAddrs};
use std::process::Command;

use serde_json::Value;

use crate::error::{AppError, AppResult};
use crate::media::image::{encode_base64, validate_artwork_bytes};
use crate::media::models::{ArtistArtworkSearchResult, MAX_ARTWORK_BYTES};

const ENTITY: &str = "ArtistArtworkRemote";
const MAX_RESULTS: usize = 8;
const MAX_QUERY_LEN: usize = 120;
const MAX_URL_LEN: usize = 2048;

fn is_disallowed_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_unspecified()
                || v4.is_multicast()
                || v4.octets()[0] == 0
        }
        IpAddr::V6(v6) => {
            v6.is_loopback() || v6.is_unspecified() || v6.is_multicast()
                || (v6.segments()[0] & 0xFE00) == 0xFC00 // unique local
                || (v6.segments()[0] & 0xFFC0) == 0xFE80 // link local
        }
    }
}

/// Validates an external image URL strictly (`http`/`https` only, no credentials,
/// no control chars, no `.localhost`, and no loopback/private/link-local DNS targets).
pub fn validate_remote_image_url(raw_url: &str) -> AppResult<String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_URL_LEN {
        return Err(AppError::validation(
            ENTITY,
            "imageUrl",
            "Enter a valid http:// or https:// image URL.",
        ));
    }
    if trimmed.bytes().any(|b| b <= 0x20 || b == 0x7F) {
        return Err(AppError::validation(
            ENTITY,
            "imageUrl",
            "URL must not contain spaces or control characters.",
        ));
    }
    let lower = trimmed.to_ascii_lowercase();
    let rest = if let Some(r) = lower.strip_prefix("https://") {
        (443u16, r)
    } else if let Some(r) = lower.strip_prefix("http://") {
        (80u16, r)
    } else {
        return Err(AppError::validation(
            ENTITY,
            "imageUrl",
            "Only http:// and https:// URLs are supported.",
        ));
    };

    let authority = rest.1.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(AppError::validation(
            ENTITY,
            "imageUrl",
            "URL host is invalid or contains embedded credentials.",
        ));
    }
    let (host, port) = if let Some(stripped) = authority.strip_prefix('[') {
        let Some(end) = stripped.find(']') else {
            return Err(AppError::validation(
                ENTITY,
                "imageUrl",
                "Invalid IPv6 host in URL.",
            ));
        };
        let h = &stripped[..end];
        let p = stripped[end + 1..]
            .strip_prefix(':')
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(rest.0);
        (h, p)
    } else if let Some((h, p_str)) = authority.rsplit_once(':') {
        let p = p_str.parse::<u16>().map_err(|_| {
            AppError::validation(ENTITY, "imageUrl", "Invalid port in image URL.")
        })?;
        (h, p)
    } else {
        (authority, rest.0)
    };

    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return Err(AppError::validation(
            ENTITY,
            "imageUrl",
            "Local network URLs are not permitted.",
        ));
    }

    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_disallowed_ip(ip) {
            return Err(AppError::validation(
                ENTITY,
                "imageUrl",
                "Private or loopback IP addresses are not permitted.",
            ));
        }
    } else {
        let addrs = (host, port).to_socket_addrs().map_err(|_| {
            AppError::file_unavailable(ENTITY, "Could not resolve the image host.")
        })?;
        let mut found_any = false;
        for addr in addrs {
            found_any = true;
            if is_disallowed_ip(addr.ip()) {
                return Err(AppError::validation(
                    ENTITY,
                    "imageUrl",
                    "Image host resolves to a disallowed private or loopback address.",
                ));
            }
        }
        if !found_any {
            return Err(AppError::file_unavailable(
                ENTITY,
                "Could not resolve the image host.",
            ));
        }
    }

    Ok(trimmed.to_string())
}

fn curl_executable() -> String {
    #[cfg(target_os = "windows")]
    {
        if let Ok(windir) = std::env::var("WINDIR") {
            let sys_curl = format!(r"{windir}\System32\curl.exe");
            if std::path::Path::new(&sys_curl).exists() {
                return sys_curl;
            }
        }
        "curl.exe".to_string()
    }
    #[cfg(not(target_os = "windows"))]
    {
        "curl".to_string()
    }
}

fn run_curl_bytes(url: &str, max_bytes: usize, timeout_secs: u32) -> AppResult<Vec<u8>> {
    let mut cmd = Command::new(curl_executable());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd
        .args([
            "--silent",
            "--show-error",
            "--fail",
            "--location",
            "--max-redirs",
            "3",
            "--proto",
            "=http,https",
            "--max-time",
            &timeout_secs.to_string(),
            "--max-filesize",
            &max_bytes.to_string(),
            "--user-agent",
            "ORBIT-Desktop/0.1 (local music artwork importer)",
            "--",
            url,
        ])
        .output()
        .map_err(|_| {
            AppError::file_unavailable(ENTITY, "Could not start the system HTTP client.")
        })?;

    if !output.status.success() {
        return Err(AppError::file_unavailable(
            ENTITY,
            "Remote server returned an error or the URL could not be reached.",
        ));
    }
    if output.stdout.len() > max_bytes {
        return Err(AppError::validation(
            ENTITY,
            "data",
            "Downloaded image exceeds the 10 MB safety limit.",
        ));
    }
    Ok(output.stdout)
}

fn encode_query_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else if b == b' ' {
            out.push('+');
        } else {
            use std::fmt::Write;
            let _ = write!(&mut out, "%{b:02X}");
        }
    }
    out
}

fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Fetches and validates remote image bytes (JPEG/PNG/WebP, <= 10 MB).
pub fn fetch_remote_image_bytes(raw_url: &str) -> AppResult<(String, Vec<u8>)> {
    let safe_url = validate_remote_image_url(raw_url)?;
    let bytes = run_curl_bytes(&safe_url, MAX_ARTWORK_BYTES, 15)?;
    let _ = validate_artwork_bytes(&bytes)?;
    Ok((safe_url, bytes))
}

/// Fetches a validated remote preview image and returns a `data:<mime>;base64,...` URI
/// so WebView2 CSP stays locked down with zero external `img-src` origins.
pub fn fetch_remote_image_data_uri(raw_url: &str) -> AppResult<String> {
    let (_, bytes) = fetch_remote_image_bytes(raw_url)?;
    let validated = validate_artwork_bytes(&bytes)?;
    Ok(format!(
        "data:{};base64,{}",
        validated.mime_type.as_str(),
        encode_base64(&bytes)
    ))
}

/// Searches Wikimedia Commons for artist imagery with explicit attribution and license metadata.
/// Never downloads or applies any image automatically; user must inspect and confirm.
pub fn search_wikimedia_artist_images(raw_query: &str) -> AppResult<Vec<ArtistArtworkSearchResult>> {
    let trimmed = raw_query.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "query",
            "Enter an artist name to search.",
        ));
    }
    if trimmed.chars().count() > MAX_QUERY_LEN {
        return Err(AppError::validation(
            ENTITY,
            "query",
            "Search query is too long (max 120 characters).",
        ));
    }

    let encoded = encode_query_component(&format!("{trimmed} musician OR singer OR band"));
    let api_url = format!(
        "https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch={encoded}&gsrlimit={MAX_RESULTS}&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=600&format=json"
    );

    let body = run_curl_bytes(&api_url, 2 * 1024 * 1024, 15)?;
    let json: Value = serde_json::from_slice(&body)
        .map_err(|_| AppError::storage("Received invalid JSON from Wikimedia Commons."))?;

    let Some(pages) = json
        .get("query")
        .and_then(|q| q.get("pages"))
        .and_then(|p| p.as_object())
    else {
        return Ok(Vec::new());
    };

    let mut results = Vec::new();
    for page in pages.values() {
        let title = page
            .get("title")
            .and_then(|t| t.as_str())
            .unwrap_or("Untitled")
            .strip_prefix("File:")
            .unwrap_or("Untitled")
            .to_string();
        let Some(info) = page
            .get("imageinfo")
            .and_then(|a| a.as_array())
            .and_then(|a| a.first())
        else {
            continue;
        };
        let mime = info.get("mime").and_then(|m| m.as_str()).unwrap_or("");
        if !matches!(mime, "image/jpeg" | "image/png" | "image/webp") {
            continue;
        }
        let preview_url = info
            .get("thumburl")
            .or_else(|| info.get("url"))
            .and_then(|u| u.as_str())
            .unwrap_or("")
            .to_string();
        let download_url = info
            .get("thumburl")
            .or_else(|| info.get("url"))
            .and_then(|u| u.as_str())
            .unwrap_or("")
            .to_string();
        if preview_url.is_empty() || download_url.is_empty() {
            continue;
        }
        let source_url = info
            .get("descriptionurl")
            .and_then(|u| u.as_str())
            .map(str::to_string);
        let width_px = info
            .get("thumbwidth")
            .or_else(|| info.get("width"))
            .and_then(|n| n.as_i64());
        let height_px = info
            .get("thumbheight")
            .or_else(|| info.get("height"))
            .and_then(|n| n.as_i64());
        let ext = info.get("extmetadata");
        let artist_raw = ext
            .and_then(|e| e.get("Artist"))
            .and_then(|v| v.get("value"))
            .and_then(|v| v.as_str());
        let license = ext
            .and_then(|e| e.get("LicenseShortName"))
            .and_then(|v| v.get("value"))
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let attribution = artist_raw
            .map(strip_html_tags)
            .filter(|s| !s.is_empty());

        results.push(ArtistArtworkSearchResult {
            title,
            preview_url,
            download_url,
            source_name: "Wikimedia Commons".to_string(),
            source_url,
            attribution,
            license,
            width_px,
            height_px,
        });
    }

    Ok(results)
}
