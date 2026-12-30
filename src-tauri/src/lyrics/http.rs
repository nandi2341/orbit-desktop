use std::io::Read;
use std::net::{IpAddr, ToSocketAddrs};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use time::format_description;
use time::{OffsetDateTime, PrimitiveDateTime};

pub const DEFAULT_CONNECT_TIMEOUT_SECS: u32 = 5;
pub const DEFAULT_TOTAL_TIMEOUT_SECS: u32 = 15;
pub const DEFAULT_MAX_RESPONSE_BYTES: usize = 512 * 1024; // 512 KiB
const MAX_REDIRECTS: usize = 3;
const MAX_URL_LEN: usize = 2048;
const MAX_HEADER_BYTES: usize = 64 * 1024;
const READ_CHUNK_BYTES: usize = 8 * 1024;

#[derive(Debug, Clone)]
pub struct HttpRequest {
    pub url: String,
    pub user_agent: String,
    pub accept: Option<String>,
    pub connect_timeout_secs: u32,
    pub total_timeout_secs: u32,
    pub max_bytes: usize,
    pub allowed_hosts: &'static [&'static str],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpResponse {
    pub status_code: u16,
    pub content_type: Option<String>,
    pub retry_after_secs: Option<u64>,
    pub location: Option<String>,
    pub body: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HttpError {
    Cancelled,
    Timeout,
    Network(String),
    SecurityRejected(String),
    ResponseTooLarge,
    InvalidResponse(String),
}

impl std::fmt::Display for HttpError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Cancelled => f.write_str("Request was cancelled."),
            Self::Timeout => f.write_str("Request timed out."),
            Self::Network(msg) => write!(f, "Network error: {msg}"),
            Self::SecurityRejected(msg) => write!(f, "Request blocked by security policy: {msg}"),
            Self::ResponseTooLarge => f.write_str("Provider response exceeded size limit."),
            Self::InvalidResponse(msg) => write!(f, "Invalid HTTP response: {msg}"),
        }
    }
}

impl std::error::Error for HttpError {}

/// Thread-safe cooperative + process-killing cancellation token.
/// When `cancel()` is invoked, any attached `Child` process is killed immediately
/// and reaped by the request thread (or here if not yet taken).
#[derive(Clone, Default)]
pub struct CancellationToken {
    cancelled: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
}

/// Validated HTTPS provider target carrying the DNS-pinned IP used for curl `--resolve`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedProviderTarget {
    pub url: String,
    pub host: String,
    pub port: u16,
    pub pinned_ip: Option<IpAddr>,
}

/// Formats curl's `--resolve <host>:<port>:<ip>` argument (brackets IPv6 literals per curl syntax).
/// Keeps the original URL intact so TLS certificate verification, SNI, and `Host` header stay valid.
pub fn format_curl_resolve_arg(host: &str, port: u16, ip: IpAddr) -> String {
    match ip {
        IpAddr::V4(v4) => format!("{host}:{port}:{v4}"),
        IpAddr::V6(v6) => format!("{host}:{port}:[{v6}]"),
    }
}

/// Parses an HTTP `Retry-After` header value (integer seconds or RFC 9110 IMF-fixdate),
/// bounded to `[0, 3600]` seconds.
pub fn parse_retry_after_header(value: &str, now_utc: OffsetDateTime) -> Option<u64> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(secs) = trimmed.parse::<u64>() {
        return Some(secs.min(3_600));
    }
    let imf_fixdate = format_description::parse_borrowed::<2>(
        "[weekday repr:short], [day padding:zero] [month repr:short] [year] [hour]:[minute]:[second] GMT",
    )
    .ok()?;
    if let Ok(target_utc) = PrimitiveDateTime::parse(trimmed, &imf_fixdate) {
        let target = target_utc.assume_utc();
        let delta = (target - now_utc).whole_seconds();
        if delta <= 0 {
            return Some(0);
        }
        return Some((delta as u64).min(3_600));
    }
    None
}

impl CancellationToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Acquire)
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
        if let Ok(mut guard) = self.child.lock() {
            if let Some(child) = guard.as_mut() {
                let _ = child.kill();
            }
        }
    }

    pub fn attach_child(&self, child: Child) -> Result<(), Child> {
        if let Ok(mut guard) = self.child.lock() {
            if self.is_cancelled() {
                return Err(child);
            }
            *guard = Some(child);
            Ok(())
        } else {
            Err(child)
        }
    }

    pub fn take_child(&self) -> Option<Child> {
        self.child.lock().ok().and_then(|mut g| g.take())
    }
}

/// Injectable transport trait enabling deterministic unit/integration testing
/// without live external network calls.
pub trait HttpTransport: Send + Sync {
    fn execute(
        &self,
        request: &HttpRequest,
        token: &CancellationToken,
    ) -> Result<HttpResponse, HttpError>;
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

/// Strictly validates outbound provider URLs and resolves/pins allowed DNS targets:
/// - HTTPS only (port 443, no HTTP downgrade or non-HTTPS schemes)
/// - Exact host allowlist match
/// - No credentials, spaces, or control characters
/// - Rejects localhost, `.localhost`, `.local`, and private/loopback/link-local IPs
/// - Fails closed if ANY DNS answer resolves to a disallowed IP
pub fn validate_and_resolve_provider_url(
    raw_url: &str,
    allowed_hosts: &[&str],
    verify_dns: bool,
) -> Result<ValidatedProviderTarget, HttpError> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_URL_LEN {
        return Err(HttpError::SecurityRejected(
            "URL is empty or exceeds maximum length.".to_string(),
        ));
    }
    if trimmed.bytes().any(|b| b <= 0x20 || b == 0x7F) {
        return Err(HttpError::SecurityRejected(
            "URL must not contain whitespace or control characters.".to_string(),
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
        return Err(HttpError::SecurityRejected(
            "Only https:// URLs are permitted for lyrics providers.".to_string(),
        ));
    };

    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(HttpError::SecurityRejected(
            "URL host is missing or contains embedded credentials.".to_string(),
        ));
    }

    let (host_raw, port) = if let Some(stripped) = authority.strip_prefix('[') {
        let Some(end) = stripped.find(']') else {
            return Err(HttpError::SecurityRejected(
                "Invalid IPv6 host syntax.".to_string(),
            ));
        };
        let h = &stripped[..end];
        let p = stripped[end + 1..]
            .strip_prefix(':')
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(443);
        (h, p)
    } else if let Some((h, p_str)) = authority.rsplit_once(':') {
        let p = p_str
            .parse::<u16>()
            .map_err(|_| HttpError::SecurityRejected("Invalid port in URL.".to_string()))?;
        (h, p)
    } else {
        (authority, 443)
    };

    if port != 443 {
        return Err(HttpError::SecurityRejected(
            "Only standard HTTPS port 443 is permitted.".to_string(),
        ));
    }

    let host = host_raw.to_ascii_lowercase();
    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return Err(HttpError::SecurityRejected(
            "Local network hosts are not permitted.".to_string(),
        ));
    }

    if !allowed_hosts
        .iter()
        .any(|allowed| host == allowed.to_ascii_lowercase())
    {
        return Err(HttpError::SecurityRejected(format!(
            "Host '{host}' is not in the provider allowlist."
        )));
    }

    let pinned_ip = if let Ok(ip) = host.parse::<IpAddr>() {
        if is_disallowed_ip(ip) {
            return Err(HttpError::SecurityRejected(
                "Private or loopback IP addresses are not permitted.".to_string(),
            ));
        }
        Some(ip)
    } else if verify_dns {
        let addrs = (host.as_str(), port)
            .to_socket_addrs()
            .map_err(|_| HttpError::Network("Could not resolve provider host.".to_string()))?;
        let mut preferred_v4: Option<IpAddr> = None;
        let mut preferred_v6: Option<IpAddr> = None;
        for addr in addrs {
            let ip = addr.ip();
            if is_disallowed_ip(ip) {
                return Err(HttpError::SecurityRejected(
                    "Provider host resolved to a disallowed private or loopback IP.".to_string(),
                ));
            }
            match ip {
                IpAddr::V4(_) if preferred_v4.is_none() => preferred_v4 = Some(ip),
                IpAddr::V6(_) if preferred_v6.is_none() => preferred_v6 = Some(ip),
                _ => {}
            }
        }
        let chosen = preferred_v4.or(preferred_v6).ok_or_else(|| {
            HttpError::Network("Provider host resolved to no addresses.".to_string())
        })?;
        Some(chosen)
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

/// Validates an outbound provider URL and returns the normalized URL string.
pub fn validate_provider_url(
    raw_url: &str,
    allowed_hosts: &[&str],
    verify_dns: bool,
) -> Result<String, HttpError> {
    validate_and_resolve_provider_url(raw_url, allowed_hosts, verify_dns).map(|t| t.url)
}

fn resolve_redirect_url(base_url: &str, location: &str) -> Result<String, HttpError> {
    let trimmed = location.trim();
    if trimmed.is_empty() {
        return Err(HttpError::InvalidResponse(
            "Redirect response missing Location header.".to_string(),
        ));
    }
    if trimmed.contains("://") {
        return Ok(trimmed.to_string());
    }
    if trimmed.starts_with('/') {
        let after_scheme = base_url
            .strip_prefix("https://")
            .ok_or_else(|| HttpError::SecurityRejected("Base URL is not HTTPS.".to_string()))?;
        let origin_end = after_scheme.find('/').unwrap_or(after_scheme.len());
        return Ok(format!(
            "https://{}{}",
            &after_scheme[..origin_end],
            trimmed
        ));
    }
    Err(HttpError::SecurityRejected(
        "Unsupported relative redirect Location.".to_string(),
    ))
}

/// Parses raw `curl --include` stdout (one or more HTTP header blocks + body).
/// Selects the final HTTP response block, extracts status, Content-Type, Retry-After, and Location.
pub fn parse_raw_http_response(raw: &[u8]) -> Result<HttpResponse, HttpError> {
    let header_sep = find_header_end(raw)
        .ok_or_else(|| HttpError::InvalidResponse("Missing HTTP header terminator.".to_string()))?;
    let (hdr_bytes, body_bytes) = raw.split_at(header_sep.0);
    let body = body_bytes[header_sep.1..].to_vec();

    let hdr_text = std::str::from_utf8(hdr_bytes).map_err(|_| {
        HttpError::InvalidResponse("HTTP headers contain invalid UTF-8.".to_string())
    })?;
    let mut lines = hdr_text
        .split(|c| c == '\n')
        .map(|l| l.trim_end_matches('\r'));
    let status_line = lines
        .next()
        .ok_or_else(|| HttpError::InvalidResponse("Missing HTTP status line.".to_string()))?;
    let status_code = parse_status_code(status_line)
        .ok_or_else(|| HttpError::InvalidResponse("Malformed HTTP status line.".to_string()))?;

    let mut content_type = None;
    let mut retry_after_secs = None;
    let mut location = None;

    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            let name_lower = name.trim().to_ascii_lowercase();
            let val = value.trim();
            match name_lower.as_str() {
                "content-type" => content_type = Some(val.to_string()),
                "retry-after" => {
                    retry_after_secs = parse_retry_after_header(val, OffsetDateTime::now_utc());
                }
                "location" => location = Some(val.to_string()),
                _ => {}
            }
        }
    }

    Ok(HttpResponse {
        status_code,
        content_type,
        retry_after_secs,
        location,
        body,
    })
}

fn find_header_end(buf: &[u8]) -> Option<(usize, usize)> {
    // Handle CRLFCRLF (`\r\n\r\n`) or LFLF (`\n\n`).
    for i in 0..buf.len() {
        if i + 4 <= buf.len() && &buf[i..i + 4] == b"\r\n\r\n" {
            return Some((i, 4));
        }
        if i + 2 <= buf.len() && &buf[i..i + 2] == b"\n\n" {
            return Some((i, 2));
        }
    }
    None
}

fn parse_status_code(status_line: &str) -> Option<u16> {
    let mut parts = status_line.split_whitespace();
    let proto = parts.next()?;
    if !proto.starts_with("HTTP/") {
        return None;
    }
    parts.next()?.parse::<u16>().ok()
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

/// Cancellable HTTPS transport backed by Windows built-in `curl.exe` using `Command::spawn()`.
/// Zero extra HTTP/TLS crates required; kills and reaps cancelled child processes cleanly.
#[derive(Debug, Default, Clone, Copy)]
pub struct CurlHttpTransport;

impl CurlHttpTransport {
    fn execute_once(
        &self,
        target: &ValidatedProviderTarget,
        request: &HttpRequest,
        token: &CancellationToken,
    ) -> Result<HttpResponse, HttpError> {
        if token.is_cancelled() {
            return Err(HttpError::Cancelled);
        }

        let mut cmd = Command::new(curl_executable());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        cmd.args([
            "--silent",
            "--show-error",
            "--include",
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
            &request.user_agent,
        ]);
        // Pin DNS resolution to the pre-validated IP so curl cannot re-resolve
        // to a different IP (eliminating DNS-rebinding TOCTOU) while preserving
        // TLS certificate verification, SNI, and the original Host header.
        if let Some(ip) = target.pinned_ip {
            let resolve_arg = format_curl_resolve_arg(&target.host, target.port, ip);
            cmd.args(["--resolve", &resolve_arg]);
        }
        if let Some(accept) = request.accept.as_deref() {
            cmd.args(["--header", &format!("Accept: {accept}")]);
        }
        cmd.args(["--", &target.url]);
        cmd.stdin(Stdio::null());
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|_| HttpError::Network("Could not start system curl client.".to_string()))?;

        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| HttpError::Network("Could not capture HTTP stdout pipe.".to_string()))?;
        let stderr = child.stderr.take();

        if let Err(mut orphan) = token.attach_child(child) {
            let _ = orphan.kill();
            let _ = orphan.wait();
            return Err(HttpError::Cancelled);
        }

        let deadline =
            Instant::now() + Duration::from_secs(u64::from(request.total_timeout_secs) + 2);
        let max_total = request.max_bytes.saturating_add(MAX_HEADER_BYTES);
        let mut raw = Vec::new();
        let mut chunk = [0u8; READ_CHUNK_BYTES];
        let mut read_err: Option<HttpError> = None;

        loop {
            if token.is_cancelled() {
                read_err = Some(HttpError::Cancelled);
                break;
            }
            if Instant::now() >= deadline {
                read_err = Some(HttpError::Timeout);
                break;
            }
            match stdout.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    if raw.len().saturating_add(n) > max_total {
                        read_err = Some(HttpError::ResponseTooLarge);
                        break;
                    }
                    raw.extend_from_slice(&chunk[..n]);
                }
                Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => {
                    read_err = Some(if token.is_cancelled() {
                        HttpError::Cancelled
                    } else {
                        HttpError::Network("Failed reading provider response stream.".to_string())
                    });
                    break;
                }
            }
        }

        // Always kill (if still running) and reap the child process so zero zombies remain.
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
            return Err(HttpError::Cancelled);
        }

        let Some(status) = exit_status else {
            return Err(HttpError::Network(
                "Could not determine HTTP client exit status.".to_string(),
            ));
        };

        if !status.success() {
            // Drain a small bounded snippet of stderr only to classify curl exit codes cleanly.
            let _ = stderr.map(|mut s| {
                let mut err_buf = [0u8; 512];
                let _ = s.read(&mut err_buf);
            });
            return match status.code() {
                Some(28) => Err(HttpError::Timeout),
                _ => Err(HttpError::Network(
                    "Could not reach the lyrics provider.".to_string(),
                )),
            };
        }

        let parsed = parse_raw_http_response(&raw)?;
        if parsed.body.len() > request.max_bytes {
            return Err(HttpError::ResponseTooLarge);
        }
        Ok(parsed)
    }
}

impl HttpTransport for CurlHttpTransport {
    fn execute(
        &self,
        request: &HttpRequest,
        token: &CancellationToken,
    ) -> Result<HttpResponse, HttpError> {
        let mut target =
            validate_and_resolve_provider_url(&request.url, request.allowed_hosts, true)?;

        for _ in 0..=MAX_REDIRECTS {
            let response = self.execute_once(&target, request, token)?;
            if matches!(response.status_code, 301 | 302 | 303 | 307 | 308) {
                let loc = response.location.as_deref().ok_or_else(|| {
                    HttpError::InvalidResponse(
                        "Redirect response missing Location header.".to_string(),
                    )
                })?;
                let next = resolve_redirect_url(&target.url, loc)?;
                target = validate_and_resolve_provider_url(&next, request.allowed_hosts, true)?;
                continue;
            }
            return Ok(response);
        }

        Err(HttpError::SecurityRejected(
            "Too many HTTP redirects from provider.".to_string(),
        ))
    }
}

/// Validates and follows redirects for ANY `HttpTransport` (useful in tests and adapters).
pub fn execute_with_redirect_policy(
    transport: &dyn HttpTransport,
    request: &HttpRequest,
    token: &CancellationToken,
    verify_dns: bool,
) -> Result<HttpResponse, HttpError> {
    let mut current_url = validate_provider_url(&request.url, request.allowed_hosts, verify_dns)?;

    for _ in 0..=MAX_REDIRECTS {
        if token.is_cancelled() {
            return Err(HttpError::Cancelled);
        }
        let mut step = request.clone();
        step.url = current_url.clone();
        let response = transport.execute(&step, token)?;
        if matches!(response.status_code, 301 | 302 | 303 | 307 | 308) {
            let loc = response.location.as_deref().ok_or_else(|| {
                HttpError::InvalidResponse("Redirect response missing Location header.".to_string())
            })?;
            let next = resolve_redirect_url(&current_url, loc)?;
            current_url = validate_provider_url(&next, request.allowed_hosts, verify_dns)?;
            continue;
        }
        if response.body.len() > request.max_bytes {
            return Err(HttpError::ResponseTooLarge);
        }
        return Ok(response);
    }

    Err(HttpError::SecurityRejected(
        "Too many HTTP redirects from provider.".to_string(),
    ))
}

/// Encodes a query parameter value according to RFC 3986 unreserved characters.
pub fn encode_query_component(input: &str) -> String {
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
