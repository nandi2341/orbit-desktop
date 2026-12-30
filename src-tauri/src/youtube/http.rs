use std::fs::{self, File};
use std::io::{Read, Write};
use std::net::{IpAddr, ToSocketAddrs};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use crate::lyrics::http::{
    format_curl_resolve_arg, parse_raw_http_response, validate_and_resolve_provider_url,
    CancellationToken, HttpError, HttpResponse, ValidatedProviderTarget,
};
use crate::youtube::models::{YouTubeError, YouTubeErrorCode, YouTubeResult};

pub const DEFAULT_CONNECT_TIMEOUT_SECS: u32 = 5;
pub const DEFAULT_SEARCH_TIMEOUT_SECS: u32 = 15;
pub const DEFAULT_SEARCH_MAX_BYTES: usize = 2 * 1024 * 1024; // 2 MiB
const MAX_HEADER_BYTES: usize = 64 * 1024;
const READ_CHUNK_BYTES: usize = 16 * 1024;
const MAX_STREAM_URL_LEN: usize = 4096;

#[derive(Debug, Clone)]
pub struct PostRequest {
    pub url: String,
    pub body: Vec<u8>,
    pub content_type: &'static str,
    pub origin: Option<&'static str>,
    pub user_agent: &'static str,
    pub connect_timeout_secs: u32,
    pub total_timeout_secs: u32,
    pub max_bytes: usize,
    pub allowed_hosts: &'static [&'static str],
}

/// Injectable POST transport trait so InnerTube tests run deterministically without network access.
pub trait PostTransport: Send + Sync {
    fn execute(
        &self,
        request: &PostRequest,
        token: &CancellationToken,
    ) -> YouTubeResult<HttpResponse>;
}

pub(crate) fn curl_executable() -> String {
    #[cfg(target_os = "windows")]
    {
        if let Ok(windir) = std::env::var("WINDIR") {
            let sys_curl = format!(r"{windir}\System32\curl.exe");
            if Path::new(&sys_curl).exists() {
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

pub(crate) fn apply_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    let _ = cmd;
}

fn map_http_error(err: HttpError) -> YouTubeError {
    match err {
        HttpError::Cancelled => YouTubeError::new(YouTubeErrorCode::Cancelled, err.to_string()),
        HttpError::Timeout => YouTubeError::new(YouTubeErrorCode::Timeout, err.to_string()),
        HttpError::SecurityRejected(_) => {
            YouTubeError::new(YouTubeErrorCode::SecurityRejected, err.to_string())
        }
        HttpError::ResponseTooLarge => {
            YouTubeError::new(YouTubeErrorCode::StreamTooLarge, err.to_string())
        }
        HttpError::InvalidResponse(_) => {
            YouTubeError::new(YouTubeErrorCode::InvalidResponse, err.to_string())
        }
        HttpError::Network(_) => YouTubeError::new(YouTubeErrorCode::Network, err.to_string()),
    }
}

/// Cancellable HTTPS POST transport backed by Windows built-in `curl.exe`.
/// Zero extra HTTP/TLS dependencies; reuses ORBIT's HTTPS-only + DNS-pinning validation.
#[derive(Debug, Default, Clone, Copy)]
pub struct CurlPostTransport;

impl PostTransport for CurlPostTransport {
    fn execute(
        &self,
        request: &PostRequest,
        token: &CancellationToken,
    ) -> YouTubeResult<HttpResponse> {
        if token.is_cancelled() {
            return Err(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Search request was cancelled.",
            ));
        }

        let target =
            validate_and_resolve_provider_url(&request.url, request.allowed_hosts, true)
                .map_err(map_http_error)?;

        let mut cmd = Command::new(curl_executable());
        apply_no_window(&mut cmd);
        cmd.args([
            "--silent",
            "--show-error",
            "--include",
            "--request",
            "POST",
            "--max-redirs",
            "0",
            "--proto",
            "=https",
            "--tlsv1.2",
            "--connect-timeout",
            &request.connect_timeout_secs.to_string(),
            "--max-time",
            &request.total_timeout_secs.to_string(),
            "--user-agent",
            request.user_agent,
            "--header",
            &format!("Content-Type: {}", request.content_type),
        ]);
        if let Some(origin) = request.origin {
            cmd.args(["--header", &format!("Origin: {origin}")]);
            cmd.args(["--header", &format!("Referer: {origin}/")]);
        }
        if let Some(ip) = target.pinned_ip {
            let resolve_arg = format_curl_resolve_arg(&target.host, target.port, ip);
            cmd.args(["--resolve", &resolve_arg]);
        }
        cmd.args(["--data-binary", "@-", "--", &target.url]);
        cmd.stdin(Stdio::piped());
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());

        let mut child = cmd.spawn().map_err(|_| {
            YouTubeError::new(
                YouTubeErrorCode::Network,
                "Could not start system curl client.",
            )
        })?;

        let mut stdin = child.stdin.take();
        let mut stdout = child.stdout.take().ok_or_else(|| {
            YouTubeError::new(
                YouTubeErrorCode::Network,
                "Could not capture curl stdout pipe.",
            )
        })?;
        let stderr = child.stderr.take();

        if let Err(mut orphan) = token.attach_child(child) {
            let _ = orphan.kill();
            let _ = orphan.wait();
            return Err(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Search request was cancelled.",
            ));
        }

        // Write JSON body via stdin (avoids Windows command-line quoting issues & length caps).
        if let Some(mut pipe) = stdin.take() {
            if let Err(err) = pipe.write_all(&request.body) {
                if let Some(mut c) = token.take_child() {
                    let _ = c.kill();
                    let _ = c.wait();
                }
                return Err(YouTubeError::new(
                    YouTubeErrorCode::Network,
                    format!("Failed writing request body to curl: {err}"),
                ));
            }
            drop(pipe);
        }

        let deadline =
            Instant::now() + Duration::from_secs(u64::from(request.total_timeout_secs) + 2);
        let max_total = request.max_bytes.saturating_add(MAX_HEADER_BYTES);
        let mut raw = Vec::new();
        let mut chunk = [0u8; READ_CHUNK_BYTES];
        let mut read_err: Option<YouTubeError> = None;

        loop {
            if token.is_cancelled() {
                read_err = Some(YouTubeError::new(
                    YouTubeErrorCode::Cancelled,
                    "Search request was cancelled.",
                ));
                break;
            }
            if Instant::now() >= deadline {
                read_err = Some(YouTubeError::new(
                    YouTubeErrorCode::Timeout,
                    "InnerTube search request timed out.",
                ));
                break;
            }
            match stdout.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    if raw.len().saturating_add(n) > max_total {
                        read_err = Some(YouTubeError::new(
                            YouTubeErrorCode::StreamTooLarge,
                            "InnerTube response exceeded maximum allowed size.",
                        ));
                        break;
                    }
                    raw.extend_from_slice(&chunk[..n]);
                }
                Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => {
                    read_err = Some(if token.is_cancelled() {
                        YouTubeError::new(
                            YouTubeErrorCode::Cancelled,
                            "Search request was cancelled.",
                        )
                    } else {
                        YouTubeError::new(
                            YouTubeErrorCode::Network,
                            "Failed reading InnerTube response stream.",
                        )
                    });
                    break;
                }
            }
        }

        let exit_status = if let Some(mut c) = token.take_child() {
            if read_err.is_some() {
                let _ = c.kill();
            }
            c.wait().ok()
        } else {
            None
        };

        if let Some(err) = read_err {
            return Err(err);
        }
        if token.is_cancelled() {
            return Err(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Search request was cancelled.",
            ));
        }

        let Some(status) = exit_status else {
            return Err(YouTubeError::new(
                YouTubeErrorCode::Network,
                "Could not determine curl exit status.",
            ));
        };

        if !status.success() {
            let mut err_buf = [0u8; 512];
            let err_snippet = stderr
                .and_then(|mut s| s.read(&mut err_buf).ok())
                .map(|n| String::from_utf8_lossy(&err_buf[..n]).trim().to_string())
                .unwrap_or_default();
            return match status.code() {
                Some(28) => Err(YouTubeError::new(
                    YouTubeErrorCode::Timeout,
                    "InnerTube search request timed out.",
                )),
                _ => Err(YouTubeError::with_details(
                    YouTubeErrorCode::Network,
                    "Could not reach YouTube Music InnerTube endpoint.",
                    err_snippet,
                )),
            };
        }

        let parsed = parse_raw_http_response(&raw).map_err(map_http_error)?;
        if parsed.body.len() > request.max_bytes {
            return Err(YouTubeError::new(
                YouTubeErrorCode::StreamTooLarge,
                "InnerTube response body exceeded maximum allowed size.",
            ));
        }
        Ok(parsed)
    }
}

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
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (v6.segments()[0] & 0xFE00) == 0xFC00
                || (v6.segments()[0] & 0xFFC0) == 0xFE80
        }
    }
}

/// Validates a resolved Google Video CDN audio URL strictly:
/// - `https://` only, standard port 443
/// - No credentials, whitespace, or control chars
/// - Host must be a subdomain of `.googlevideo.com`
/// - Rejects any DNS answer pointing to loopback/private/link-local IPs
pub fn validate_googlevideo_url(
    raw_url: &str,
    verify_dns: bool,
) -> YouTubeResult<ValidatedProviderTarget> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_STREAM_URL_LEN {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Audio stream URL is empty or exceeds maximum length.",
        ));
    }
    if trimmed.bytes().any(|b| b <= 0x20 || b == 0x7F) {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Audio stream URL must not contain whitespace or control characters.",
        ));
    }

    let Some(rest) = trimmed.strip_prefix("https://").or_else(|| {
        let prefix = &trimmed[..trimmed.len().min(8)];
        if prefix.eq_ignore_ascii_case("https://") {
            Some(&trimmed[8..])
        } else {
            None
        }
    }) else {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Audio stream URL must use https://.",
        ));
    };

    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Audio stream URL host is missing or contains embedded credentials.",
        ));
    }

    let (host_raw, port) = if let Some((h, p_str)) = authority.rsplit_once(':') {
        let p = p_str.parse::<u16>().map_err(|_| {
            YouTubeError::new(
                YouTubeErrorCode::SecurityRejected,
                "Invalid port in audio stream URL.",
            )
        })?;
        (h, p)
    } else {
        (authority, 443)
    };

    if port != 443 {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Audio stream URL must use standard HTTPS port 443.",
        ));
    }

    let host = host_raw.to_ascii_lowercase();
    if !host.ends_with(".googlevideo.com") || host.len() <= ".googlevideo.com".len() {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            format!("Audio stream host '{host}' is not an allowed *.googlevideo.com host."),
        ));
    }

    let pinned_ip = if verify_dns {
        let addrs = (host.as_str(), port).to_socket_addrs().map_err(|_| {
            YouTubeError::new(
                YouTubeErrorCode::Network,
                "Could not resolve audio stream CDN host.",
            )
        })?;
        let mut preferred_v4: Option<IpAddr> = None;
        let mut preferred_v6: Option<IpAddr> = None;
        for addr in addrs {
            let ip = addr.ip();
            if is_disallowed_ip(ip) {
                return Err(YouTubeError::new(
                    YouTubeErrorCode::SecurityRejected,
                    "Audio stream host resolved to a disallowed private or loopback IP.",
                ));
            }
            match ip {
                IpAddr::V4(_) if preferred_v4.is_none() => preferred_v4 = Some(ip),
                IpAddr::V6(_) if preferred_v6.is_none() => preferred_v6 = Some(ip),
                _ => {}
            }
        }
        Some(preferred_v4.or(preferred_v6).ok_or_else(|| {
            YouTubeError::new(
                YouTubeErrorCode::Network,
                "Audio stream host resolved to no addresses.",
            )
        })?)
    } else {
        None
    };

    Ok(ValidatedProviderTarget {
        url: trimmed.to_string(),
        host,
        port,
        pinned_ip,
    })
}

pub const MAX_STREAM_REDIRECTS: usize = 2;
pub const MAX_TRANSIENT_RETRIES: usize = 1;

/// Outcome of a single low-level HTTP stream download attempt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StreamAttemptOutcome {
    Complete(u64),
    Redirect(String),
    Forbidden,
}

/// Validates a redirect target URL against `*.googlevideo.com` (resolving absolute-path redirects
/// against the current HTTPS origin when needed). Rejects non-HTTPS, credentials, or off-host hops.
pub fn resolve_and_validate_stream_redirect(
    current_url: &str,
    location: &str,
    verify_dns: bool,
) -> YouTubeResult<ValidatedProviderTarget> {
    let trimmed = location.trim();
    if trimmed.is_empty() {
        return Err(YouTubeError::new(
            YouTubeErrorCode::InvalidResponse,
            "Redirect response missing Location header.",
        ));
    }
    let next_url = if trimmed.contains("://") {
        trimmed.to_string()
    } else if trimmed.starts_with('/') {
        let after_scheme = current_url.strip_prefix("https://").ok_or_else(|| {
            YouTubeError::new(
                YouTubeErrorCode::SecurityRejected,
                "Current stream URL is not HTTPS.",
            )
        })?;
        let origin_end = after_scheme.find('/').unwrap_or(after_scheme.len());
        format!("https://{}{}", &after_scheme[..origin_end], trimmed)
    } else {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Unsupported relative redirect Location.",
        ));
    };
    validate_googlevideo_url(&next_url, verify_dns)
}

/// Executes a bounded-redirect, 1× transient-retry loop using any attempt runner
/// (enabling deterministic unit testing of redirect limits, off-host rejection, 403, and retries).
pub fn execute_stream_download_policy(
    initial_url: &str,
    verify_dns: bool,
    token: &CancellationToken,
    mut attempt_fn: impl FnMut(&ValidatedProviderTarget, &CancellationToken) -> YouTubeResult<StreamAttemptOutcome>,
) -> YouTubeResult<u64> {
    let mut target = validate_googlevideo_url(initial_url, verify_dns)?;
    let mut redirects_used = 0usize;
    let mut retries_used = 0usize;

    loop {
        if token.is_cancelled() {
            return Err(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Audio stream download was cancelled.",
            ));
        }

        match attempt_fn(&target, token) {
            Ok(StreamAttemptOutcome::Complete(bytes)) => return Ok(bytes),
            Ok(StreamAttemptOutcome::Forbidden) => {
                return Err(YouTubeError::new(
                    YouTubeErrorCode::Forbidden,
                    "CDN rejected stream request with HTTP 403.",
                ));
            }
            Ok(StreamAttemptOutcome::Redirect(location)) => {
                if redirects_used >= MAX_STREAM_REDIRECTS {
                    return Err(YouTubeError::new(
                        YouTubeErrorCode::SecurityRejected,
                        "Audio stream exceeded maximum allowed redirects.",
                    ));
                }
                redirects_used += 1;
                target = resolve_and_validate_stream_redirect(&target.url, &location, verify_dns)?;
            }
            Err(err)
                if matches!(err.code, YouTubeErrorCode::Network | YouTubeErrorCode::Timeout)
                    && retries_used < MAX_TRANSIENT_RETRIES
                    && !token.is_cancelled() =>
            {
                retries_used += 1;
                continue;
            }
            Err(err) => return Err(err),
        }
    }
}

fn parse_status_and_location(header_bytes: &[u8]) -> (Option<u16>, Option<String>) {
    let text = String::from_utf8_lossy(header_bytes);
    let mut status = None;
    let mut location = None;
    for (idx, raw_line) in text.lines().enumerate() {
        let line = raw_line.trim_end_matches('\r');
        if idx == 0 {
            let mut parts = line.split_whitespace();
            if let Some(proto) = parts.next() {
                if proto.starts_with("HTTP/") {
                    status = parts.next().and_then(|s| s.parse::<u16>().ok());
                }
            }
            continue;
        }
        if let Some((name, val)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("location") {
                let v = val.trim();
                if !v.is_empty() {
                    location = Some(v.to_string());
                }
            }
        }
    }
    (status, location)
}

fn download_stream_once(
    target: &ValidatedProviderTarget,
    dest_path: &Path,
    expected_size_bytes: Option<u64>,
    max_bytes: u64,
    connect_timeout_secs: u32,
    total_timeout_secs: u32,
    token: &CancellationToken,
) -> YouTubeResult<StreamAttemptOutcome> {
    let range_header = match expected_size_bytes.filter(|&n| n > 0) {
        Some(len) => format!("Range: bytes=0-{}", len - 1),
        None => "Range: bytes=0-".to_string(),
    };

    let header_path = dest_path.with_extension("hdr");
    let _ = fs::remove_file(&header_path);

    let mut cmd = Command::new(curl_executable());
    apply_no_window(&mut cmd);
    cmd.args([
        "--silent",
        "--show-error",
        "--max-redirs",
        "0",
        "--proto",
        "=https",
        "--tlsv1.2",
        "--dump-header",
        &header_path.to_string_lossy(),
        "--header",
        &range_header,
        "--connect-timeout",
        &connect_timeout_secs.to_string(),
        "--max-time",
        &total_timeout_secs.to_string(),
    ]);
    if let Some(ip) = target.pinned_ip {
        let resolve_arg = format_curl_resolve_arg(&target.host, target.port, ip);
        cmd.args(["--resolve", &resolve_arg]);
    }
    cmd.args(["--", &target.url]);
    cmd.stdin(Stdio::null());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());

    let mut file = File::create(dest_path).map_err(|err| {
        let _ = fs::remove_file(&header_path);
        YouTubeError::with_details(
            YouTubeErrorCode::IoError,
            "Could not create temporary stream cache file.",
            err.to_string(),
        )
    })?;

    let mut child = cmd.spawn().map_err(|_| {
        let _ = fs::remove_file(dest_path);
        let _ = fs::remove_file(&header_path);
        YouTubeError::new(
            YouTubeErrorCode::Network,
            "Could not start system curl client for audio download.",
        )
    })?;

    let mut stdout = match child.stdout.take() {
        Some(s) => s,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            let _ = fs::remove_file(dest_path);
            let _ = fs::remove_file(&header_path);
            return Err(YouTubeError::new(
                YouTubeErrorCode::Network,
                "Could not capture curl stdout pipe for audio download.",
            ));
        }
    };
    let stderr = child.stderr.take();

    if let Err(mut orphan) = token.attach_child(child) {
        let _ = orphan.kill();
        let _ = orphan.wait();
        let _ = fs::remove_file(dest_path);
        let _ = fs::remove_file(&header_path);
        return Err(YouTubeError::new(
            YouTubeErrorCode::Cancelled,
            "Audio stream download was cancelled.",
        ));
    }

    let deadline = Instant::now() + Duration::from_secs(u64::from(total_timeout_secs) + 2);
    let mut chunk = [0u8; READ_CHUNK_BYTES];
    let mut written: u64 = 0;
    let mut read_err: Option<YouTubeError> = None;

    loop {
        if token.is_cancelled() {
            read_err = Some(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Audio stream download was cancelled.",
            ));
            break;
        }
        if Instant::now() >= deadline {
            read_err = Some(YouTubeError::new(
                YouTubeErrorCode::Timeout,
                "Audio stream download timed out.",
            ));
            break;
        }
        match stdout.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                written = written.saturating_add(n as u64);
                if written > max_bytes {
                    read_err = Some(YouTubeError::new(
                        YouTubeErrorCode::StreamTooLarge,
                        "Audio stream exceeded maximum allowed temp file size.",
                    ));
                    break;
                }
                if let Err(err) = file.write_all(&chunk[..n]) {
                    read_err = Some(YouTubeError::with_details(
                        YouTubeErrorCode::IoError,
                        "Failed writing downloaded audio bytes to cache file.",
                        err.to_string(),
                    ));
                    break;
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => {
                read_err = Some(if token.is_cancelled() {
                    YouTubeError::new(
                        YouTubeErrorCode::Cancelled,
                        "Audio stream download was cancelled.",
                    )
                } else {
                    YouTubeError::new(
                        YouTubeErrorCode::Network,
                        "Failed reading audio stream bytes from CDN.",
                    )
                });
                break;
            }
        }
    }

    let _ = file.flush();
    drop(file);

    let exit_status = if let Some(mut c) = token.take_child() {
        if read_err.is_some() {
            let _ = c.kill();
        }
        c.wait().ok()
    } else {
        None
    };

    let header_bytes = fs::read(&header_path).unwrap_or_default();
    let _ = fs::remove_file(&header_path);
    let (status_code, location) = parse_status_and_location(&header_bytes);

    if let Some(err) = read_err {
        let _ = fs::remove_file(dest_path);
        return Err(err);
    }
    if token.is_cancelled() {
        let _ = fs::remove_file(dest_path);
        return Err(YouTubeError::new(
            YouTubeErrorCode::Cancelled,
            "Audio stream download was cancelled.",
        ));
    }

    let Some(status) = exit_status else {
        let _ = fs::remove_file(dest_path);
        return Err(YouTubeError::new(
            YouTubeErrorCode::Network,
            "Could not determine curl exit status for audio download.",
        ));
    };

    if !status.success() {
        let _ = fs::remove_file(dest_path);
        let mut err_buf = [0u8; 512];
        let err_snippet = stderr
            .and_then(|mut s| s.read(&mut err_buf).ok())
            .map(|n| String::from_utf8_lossy(&err_buf[..n]).trim().to_string())
            .unwrap_or_default();
        return match status.code() {
            Some(28) => Err(YouTubeError::new(
                YouTubeErrorCode::Timeout,
                "Audio stream download timed out.",
            )),
            _ => Err(YouTubeError::with_details(
                YouTubeErrorCode::Network,
                "Failed to download audio stream from CDN.",
                err_snippet,
            )),
        };
    }

    match status_code {
        Some(301 | 302 | 303 | 307 | 308) => {
            let _ = fs::remove_file(dest_path);
            let loc = location.ok_or_else(|| {
                YouTubeError::new(
                    YouTubeErrorCode::InvalidResponse,
                    "CDN redirect response missing Location header.",
                )
            })?;
            Ok(StreamAttemptOutcome::Redirect(loc))
        }
        Some(403) => {
            let _ = fs::remove_file(dest_path);
            Ok(StreamAttemptOutcome::Forbidden)
        }
        Some(code) if !(200..300).contains(&code) => {
            let _ = fs::remove_file(dest_path);
            Err(YouTubeError::with_details(
                YouTubeErrorCode::Network,
                format!("CDN returned HTTP {code} while downloading audio stream."),
                code.to_string(),
            ))
        }
        _ => {
            if written == 0 {
                let _ = fs::remove_file(dest_path);
                return Err(YouTubeError::new(
                    YouTubeErrorCode::InvalidResponse,
                    "Audio stream download returned zero bytes.",
                ));
            }
            Ok(StreamAttemptOutcome::Complete(written))
        }
    }
}

/// Downloads an HTTPS `*.googlevideo.com` audio stream directly to `dest_path` using a bounded
/// 16 KiB buffer (low RAM footprint, cancellable, enforces `max_bytes` cap).
/// Sends an explicit HTTP `Range` header because YouTube `gvs 1.0` CDN rejects or stalls
/// non-ranged full GET requests on `itag=251` `audio/webm` streams.
/// Follows up to `MAX_STREAM_REDIRECTS` (2) strictly validated `*.googlevideo.com` redirects
/// and performs up to `MAX_TRANSIENT_RETRIES` (1) retry on transient network/timeout errors.
pub fn download_https_stream_to_file(
    raw_url: &str,
    dest_path: &Path,
    expected_size_bytes: Option<u64>,
    max_bytes: u64,
    connect_timeout_secs: u32,
    total_timeout_secs: u32,
    token: &CancellationToken,
) -> YouTubeResult<u64> {
    execute_stream_download_policy(raw_url, true, token, |target, tok| {
        download_stream_once(
            target,
            dest_path,
            expected_size_bytes,
            max_bytes,
            connect_timeout_secs,
            total_timeout_secs,
            tok,
        )
    })
}

const MAX_THUMBNAIL_BYTES: usize = 5 * 1024 * 1024; // 5 MiB
const THUMBNAIL_ALLOWED_SUFFIXES: &[&str] = &[".googleusercontent.com", ".ytimg.com", ".ggpht.com"];

/// Upscales Google/YouTube Music square thumbnail URL size suffixes (e.g. `=w60-h60-l90-rj`
/// or `=w120-h120-l90-rj`) to `=w544-h544` for crisp display in player and lightbox views.
pub fn upscale_google_thumbnail_url(raw_url: &str) -> String {
    let trimmed = raw_url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.contains("googleusercontent.com") || lower.contains("ggpht.com")) {
        return trimmed.to_string();
    }
    if let Some(eq_idx) = trimmed.rfind("=w") {
        let suffix = &trimmed[eq_idx + 2..];
        if let Some(h_idx) = suffix.find("-h") {
            let w_part = &suffix[..h_idx];
            let after_h = &suffix[h_idx + 2..];
            let h_digits_len = after_h.bytes().take_while(|b| b.is_ascii_digit()).count();
            if !w_part.is_empty()
                && w_part.bytes().all(|b| b.is_ascii_digit())
                && h_digits_len > 0
            {
                let rest = &after_h[h_digits_len..];
                return format!("{}=w544-h544{}", &trimmed[..eq_idx], rest);
            }
        }
    }
    trimmed.to_string()
}

/// Validates a YouTube Music thumbnail URL strictly (`https://`, port 443, official Google/YouTube
/// image CDN subdomains only, no credentials/whitespace/control chars, rejects private/loopback DNS).
pub fn validate_youtube_thumbnail_url(
    raw_url: &str,
    verify_dns: bool,
) -> YouTubeResult<ValidatedProviderTarget> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_STREAM_URL_LEN {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Thumbnail URL is empty or exceeds maximum length.",
        ));
    }
    if trimmed.bytes().any(|b| b <= 0x20 || b == 0x7F) {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Thumbnail URL must not contain whitespace or control characters.",
        ));
    }
    let Some(rest) = trimmed.strip_prefix("https://").or_else(|| {
        let prefix = &trimmed[..trimmed.len().min(8)];
        if prefix.eq_ignore_ascii_case("https://") {
            Some(&trimmed[8..])
        } else {
            None
        }
    }) else {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Thumbnail URL must use https://.",
        ));
    };

    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Thumbnail URL host is missing or contains embedded credentials.",
        ));
    }
    let (host_raw, port) = if let Some((h, p_str)) = authority.rsplit_once(':') {
        let p = p_str.parse::<u16>().map_err(|_| {
            YouTubeError::new(
                YouTubeErrorCode::SecurityRejected,
                "Invalid port in thumbnail URL.",
            )
        })?;
        (h, p)
    } else {
        (authority, 443)
    };
    if port != 443 {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            "Thumbnail URL must use standard HTTPS port 443.",
        ));
    }

    let host = host_raw.to_ascii_lowercase();
    let allowed = THUMBNAIL_ALLOWED_SUFFIXES
        .iter()
        .any(|sfx| host.ends_with(sfx) && host.len() > sfx.len());
    if !allowed {
        return Err(YouTubeError::new(
            YouTubeErrorCode::SecurityRejected,
            format!("Thumbnail host '{host}' is not an allowed Google/YouTube image host."),
        ));
    }

    let pinned_ip = if verify_dns {
        let addrs = (host.as_str(), port).to_socket_addrs().map_err(|_| {
            YouTubeError::new(
                YouTubeErrorCode::Network,
                "Could not resolve thumbnail CDN host.",
            )
        })?;
        let mut preferred_v4: Option<IpAddr> = None;
        let mut preferred_v6: Option<IpAddr> = None;
        for addr in addrs {
            let ip = addr.ip();
            if is_disallowed_ip(ip) {
                return Err(YouTubeError::new(
                    YouTubeErrorCode::SecurityRejected,
                    "Thumbnail host resolved to a disallowed private or loopback IP.",
                ));
            }
            match ip {
                IpAddr::V4(_) if preferred_v4.is_none() => preferred_v4 = Some(ip),
                IpAddr::V6(_) if preferred_v6.is_none() => preferred_v6 = Some(ip),
                _ => {}
            }
        }
        Some(preferred_v4.or(preferred_v6).ok_or_else(|| {
            YouTubeError::new(
                YouTubeErrorCode::Network,
                "Thumbnail host resolved to no addresses.",
            )
        })?)
    } else {
        None
    };

    Ok(ValidatedProviderTarget {
        url: trimmed.to_string(),
        host,
        port,
        pinned_ip,
    })
}

/// Downloads validated YouTube/Google thumbnail bytes over HTTPS with DNS pinning and a 5 MiB cap.
pub fn download_youtube_thumbnail_bytes(
    raw_url: &str,
    token: &CancellationToken,
) -> YouTubeResult<Vec<u8>> {
    if token.is_cancelled() {
        return Err(YouTubeError::new(
            YouTubeErrorCode::Cancelled,
            "Thumbnail download was cancelled.",
        ));
    }
    let upscaled = upscale_google_thumbnail_url(raw_url);
    let target = validate_youtube_thumbnail_url(&upscaled, true)?;

    let mut cmd = Command::new(curl_executable());
    apply_no_window(&mut cmd);
    cmd.args([
        "--silent",
        "--show-error",
        "--fail",
        "--max-redirs",
        "0",
        "--proto",
        "=https",
        "--tlsv1.2",
        "--connect-timeout",
        "5",
        "--max-time",
        "12",
    ]);
    if let Some(ip) = target.pinned_ip {
        let resolve_arg = format_curl_resolve_arg(&target.host, target.port, ip);
        cmd.args(["--resolve", &resolve_arg]);
    }
    cmd.args(["--", &target.url]);
    cmd.stdin(Stdio::null());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::null());

    let mut child = cmd.spawn().map_err(|_| {
        YouTubeError::new(
            YouTubeErrorCode::Network,
            "Could not start curl for thumbnail download.",
        )
    })?;
    let mut stdout = child.stdout.take().ok_or_else(|| {
        YouTubeError::new(
            YouTubeErrorCode::Network,
            "Could not capture curl stdout for thumbnail download.",
        )
    })?;

    let mut bytes = Vec::new();
    let mut chunk = [0u8; READ_CHUNK_BYTES];
    loop {
        if token.is_cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Thumbnail download was cancelled.",
            ));
        }
        match stdout.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                if bytes.len().saturating_add(n) > MAX_THUMBNAIL_BYTES {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(YouTubeError::new(
                        YouTubeErrorCode::StreamTooLarge,
                        "Thumbnail exceeded 5 MiB limit.",
                    ));
                }
                bytes.extend_from_slice(&chunk[..n]);
            }
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(YouTubeError::new(
                    YouTubeErrorCode::Network,
                    "Failed reading thumbnail bytes.",
                ));
            }
        }
    }

    let status = child.wait().map_err(|_| {
        YouTubeError::new(
            YouTubeErrorCode::Network,
            "Could not determine thumbnail download exit status.",
        )
    })?;
    if !status.success() || bytes.is_empty() {
        return Err(YouTubeError::new(
            YouTubeErrorCode::Network,
            "Thumbnail download failed or returned empty data.",
        ));
    }
    Ok(bytes)
}
