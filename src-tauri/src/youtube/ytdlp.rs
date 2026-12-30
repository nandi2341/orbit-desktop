use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::lyrics::http::CancellationToken;
use crate::youtube::http::{apply_no_window, validate_googlevideo_url};
use crate::youtube::models::{
    validate_video_id, ResolvedAudioStream, YouTubeError, YouTubeErrorCode, YouTubeResult,
};

pub const DEFAULT_FORMAT_SELECTOR: &str = "bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio";
pub const DEFAULT_RESOLVE_TIMEOUT_SECS: u64 = 25;
pub const DEFAULT_STREAM_URL_TTL: Duration = Duration::from_secs(300); // 5 minutes
pub const MAX_URL_CACHE_ENTRIES: usize = 32;
const EXPIRE_SAFETY_MARGIN_SECS: u64 = 60;
const YTDLP_PRINT_TEMPLATE: &str =
    "%(format_id)s\t%(ext)s\t%(acodec)s\t%(abr)s\t%(filesize)s\t%(duration)s\t%(url)s";

/// Checks whether `yt-dlp` is available in `PATH`, falling back on Windows to standard
/// WinGet installation directories (`%LOCALAPPDATA%\Microsoft\WinGet\Links\yt-dlp.exe`
/// and `%LOCALAPPDATA%\Microsoft\WinGet\Packages\yt-dlp.yt-dlp_*\yt-dlp.exe`).
/// Returns `YouTubeErrorCode::YtdlpNotFound` (`YTDLP_NOT_FOUND`) when missing.
pub fn detect_ytdlp_executable() -> YouTubeResult<PathBuf> {
    if let Some(path_var) = std::env::var_os("PATH") {
        if let Ok(found) = detect_ytdlp_in_paths(std::env::split_paths(&path_var)) {
            return Ok(found);
        }
    }

    #[cfg(target_os = "windows")]
    {
        let extra = winget_ytdlp_candidate_dirs();
        if !extra.is_empty() {
            if let Ok(found) = detect_ytdlp_in_paths(extra) {
                return Ok(found);
            }
        }
    }

    Err(YouTubeError::ytdlp_not_found())
}

#[cfg(target_os = "windows")]
pub fn winget_ytdlp_candidate_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let Some(local_app_data) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) else {
        return dirs;
    };
    let links_dir = local_app_data.join("Microsoft").join("WinGet").join("Links");
    if links_dir.is_dir() {
        dirs.push(links_dir);
    }
    let packages_dir = local_app_data.join("Microsoft").join("WinGet").join("Packages");
    if let Ok(entries) = std::fs::read_dir(packages_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if name.starts_with("yt-dlp.yt-dlp_") && entry.path().is_dir() {
                dirs.push(entry.path());
            }
        }
    }
    dirs
}

/// Testable directory scan helper looking for `yt-dlp.exe` (Windows) or `yt-dlp`.
pub fn detect_ytdlp_in_paths(dirs: impl IntoIterator<Item = PathBuf>) -> YouTubeResult<PathBuf> {
    #[cfg(target_os = "windows")]
    const CANDIDATES: &[&str] = &["yt-dlp.exe", "yt-dlp.cmd", "yt-dlp.bat"];
    #[cfg(not(target_os = "windows"))]
    const CANDIDATES: &[&str] = &["yt-dlp"];

    for dir in dirs {
        for name in CANDIDATES {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }
    Err(YouTubeError::ytdlp_not_found())
}

/// Extracts the `expire=<unix_secs>` query parameter from a Google Video CDN URL, if present.
pub fn extract_expire_unix(url: &str) -> Option<u64> {
    let query = url.split_once('?')?.1;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == "expire" {
                return v.parse::<u64>().ok();
            }
        }
    }
    None
}

fn current_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[derive(Debug, Clone)]
struct CachedStreamEntry {
    stream: ResolvedAudioStream,
    inserted_at: Instant,
    expires_at: Instant,
}

/// Bounded, short-TTL **in-memory** cache for ephemeral stream URLs.
/// Never writes URLs to SQLite or disk.
pub struct StreamUrlCache {
    entries: Mutex<HashMap<String, CachedStreamEntry>>,
    ttl: Duration,
    max_entries: usize,
}

impl Default for StreamUrlCache {
    fn default() -> Self {
        Self::new(DEFAULT_STREAM_URL_TTL, MAX_URL_CACHE_ENTRIES)
    }
}

impl StreamUrlCache {
    pub fn new(ttl: Duration, max_entries: usize) -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
            ttl,
            max_entries: max_entries.max(1),
        }
    }

    pub fn get(&self, video_id: &str) -> Option<ResolvedAudioStream> {
        let now = Instant::now();
        let mut guard = self.entries.lock().ok()?;
        if let Some(entry) = guard.get(video_id) {
            if now < entry.expires_at {
                return Some(entry.stream.clone());
            }
            guard.remove(video_id);
        }
        None
    }

    pub fn insert(&self, stream: ResolvedAudioStream) {
        let now = Instant::now();
        let effective_ttl = match stream.expires_at_unix {
            Some(expire_unix) => {
                let now_unix = current_unix_secs();
                if expire_unix <= now_unix.saturating_add(EXPIRE_SAFETY_MARGIN_SECS) {
                    return; // Already expiring soon; do not cache.
                }
                let remaining = Duration::from_secs(expire_unix - now_unix - EXPIRE_SAFETY_MARGIN_SECS);
                self.ttl.min(remaining)
            }
            None => self.ttl,
        };

        if let Ok(mut guard) = self.entries.lock() {
            guard.retain(|_, entry| now < entry.expires_at);
            if guard.len() >= self.max_entries && !guard.contains_key(&stream.video_id) {
                if let Some(oldest_key) = guard
                    .iter()
                    .min_by_key(|(_, e)| e.inserted_at)
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest_key);
                }
            }
            guard.insert(
                stream.video_id.clone(),
                CachedStreamEntry {
                    stream,
                    inserted_at: now,
                    expires_at: now + effective_ttl,
                },
            );
        }
    }

    pub fn len(&self) -> usize {
        self.entries.lock().map(|g| g.len()).unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn remove(&self, video_id: &str) {
        if let Ok(mut guard) = self.entries.lock() {
            guard.remove(video_id);
        }
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.entries.lock() {
            guard.clear();
        }
    }
}

/// Parses tab-separated stdout from `yt-dlp --print "%(format_id)s\t%(ext)s\t..."`.
pub fn parse_ytdlp_print_output(
    video_id: &str,
    stdout: &str,
    verify_dns: bool,
) -> YouTubeResult<ResolvedAudioStream> {
    let line = stdout
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .ok_or_else(|| {
            YouTubeError::new(
                YouTubeErrorCode::InvalidResponse,
                "yt-dlp returned empty output.",
            )
        })?;

    let parts: Vec<&str> = line.split('\t').collect();
    if parts.len() < 7 {
        return Err(YouTubeError::new(
            YouTubeErrorCode::InvalidResponse,
            "yt-dlp output did not match expected format metadata template.",
        ));
    }

    fn parse_opt(s: &str) -> Option<&str> {
        let t = s.trim();
        if t.is_empty() || t == "NA" || t == "None" {
            None
        } else {
            Some(t)
        }
    }

    let format_id = parse_opt(parts[0]).map(ToString::to_string);
    let ext = parse_opt(parts[1]).unwrap_or("webm").to_ascii_lowercase();
    let codec = parse_opt(parts[2]).map(ToString::to_string);
    let bitrate_kbps = parse_opt(parts[3]).and_then(|s| s.parse::<f64>().ok());
    let content_length_bytes = parse_opt(parts[4]).and_then(|s| s.parse::<u64>().ok());
    let duration_ms = parse_opt(parts[5])
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|secs| secs.is_finite() && *secs >= 0.0)
        .map(|secs| (secs * 1000.0).round() as u64);

    let raw_url = parts[6].trim();
    let target = validate_googlevideo_url(raw_url, verify_dns)?;
    let expires_at_unix = extract_expire_unix(&target.url);

    Ok(ResolvedAudioStream {
        video_id: video_id.to_string(),
        url: target.url,
        format_id,
        ext,
        codec,
        bitrate_kbps,
        content_length_bytes,
        duration_ms,
        expires_at_unix,
    })
}

/// On-demand audio stream resolver backed by `yt-dlp` and a short-TTL in-memory cache.
pub struct YouTubeStreamResolver {
    cache: StreamUrlCache,
    explicit_executable: Mutex<Option<PathBuf>>,
    format_selector: String,
    timeout: Duration,
}

impl Default for YouTubeStreamResolver {
    fn default() -> Self {
        Self::new()
    }
}

impl YouTubeStreamResolver {
    pub fn new() -> Self {
        Self {
            cache: StreamUrlCache::default(),
            explicit_executable: Mutex::new(None),
            format_selector: DEFAULT_FORMAT_SELECTOR.to_string(),
            timeout: Duration::from_secs(DEFAULT_RESOLVE_TIMEOUT_SECS),
        }
    }

    pub fn with_executable(self, path: PathBuf) -> Self {
        self.set_custom_executable(Some(path));
        self
    }

    pub fn set_custom_executable(&self, path: Option<PathBuf>) {
        if let Ok(mut guard) = self.explicit_executable.lock() {
            *guard = path;
        }
    }

    pub fn custom_executable(&self) -> Option<PathBuf> {
        self.explicit_executable.lock().ok().and_then(|g| g.clone())
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    pub fn cache(&self) -> &StreamUrlCache {
        &self.cache
    }

    pub fn invalidate(&self, video_id: &str) {
        self.cache.remove(video_id);
    }

    /// Detects `yt-dlp` (custom path if configured, otherwise `PATH`) and runs `--version`
    /// directly without a shell (`Command::new(path).arg("--version")`).
    pub fn probe_status(&self) -> crate::youtube::models::YtdlpStatus {
        let custom = self.custom_executable();
        let (exe_result, source) = if let Some(ref p) = custom {
            if p.is_file() {
                (Ok(p.clone()), Some("custom".to_string()))
            } else {
                (Err(YouTubeError::ytdlp_not_found()), None)
            }
        } else {
            match detect_ytdlp_executable() {
                Ok(p) => {
                    let src = if p
                        .to_string_lossy()
                        .to_ascii_lowercase()
                        .contains("winget")
                    {
                        "winget"
                    } else {
                        "path"
                    };
                    (Ok(p), Some(src.to_string()))
                }
                Err(e) => (Err(e), None),
            }
        };

        let custom_str = custom.map(|p| p.to_string_lossy().to_string());
        match exe_result {
            Ok(exe) => {
                let mut cmd = Command::new(&exe);
                apply_no_window(&mut cmd);
                cmd.arg("--version");
                cmd.stdin(Stdio::null());
                cmd.stdout(Stdio::piped());
                cmd.stderr(Stdio::null());
                let version = cmd.output().ok().and_then(|out| {
                    if out.status.success() {
                        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                        (!s.is_empty()).then_some(s)
                    } else {
                        None
                    }
                });
                crate::youtube::models::YtdlpStatus {
                    available: true,
                    source,
                    version,
                    custom_path: custom_str,
                    error_code: None,
                    error_message: None,
                }
            }
            Err(err) => crate::youtube::models::YtdlpStatus {
                available: false,
                source: None,
                version: None,
                custom_path: custom_str,
                error_code: Some(err.code.as_str().to_string()),
                error_message: Some(err.message),
            },
        }
    }

    fn resolve_executable(&self) -> YouTubeResult<PathBuf> {
        if let Some(p) = self.custom_executable() {
            if p.is_file() {
                return Ok(p);
            }
            return Err(YouTubeError::ytdlp_not_found());
        }
        detect_ytdlp_executable()
    }

    /// Resolves a direct HTTPS audio stream URL on demand via `yt-dlp`.
    /// Checks in-memory short-TTL cache first; never writes stream URLs to SQLite.
    pub fn resolve_audio_stream(
        &self,
        raw_video_id: &str,
        token: &CancellationToken,
    ) -> YouTubeResult<(ResolvedAudioStream, bool)> {
        let video_id = validate_video_id(raw_video_id)?;
        if token.is_cancelled() {
            return Err(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Audio stream resolve was cancelled.",
            ));
        }

        if let Some(cached) = self.cache.get(&video_id) {
            return Ok((cached, true));
        }

        let executable = self.resolve_executable()?;
        let stream = self.run_ytdlp(&executable, &video_id, token)?;
        self.cache.insert(stream.clone());
        Ok((stream, false))
    }

    fn run_ytdlp(
        &self,
        executable: &Path,
        video_id: &str,
        token: &CancellationToken,
    ) -> YouTubeResult<ResolvedAudioStream> {
        let watch_url = format!("https://music.youtube.com/watch?v={video_id}");
        let mut cmd = Command::new(executable);
        apply_no_window(&mut cmd);
        cmd.args([
            "--no-playlist",
            "--no-warnings",
            "--no-cache-dir",
            "-f",
            &self.format_selector,
            "--print",
            YTDLP_PRINT_TEMPLATE,
            "--",
            &watch_url,
        ]);
        cmd.stdin(Stdio::null());
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());

        let mut child = cmd.spawn().map_err(|err| {
            YouTubeError::with_details(
                YouTubeErrorCode::ProcessFailed,
                "Failed to launch yt-dlp process.",
                err.to_string(),
            )
        })?;

        let mut stdout = child.stdout.take().ok_or_else(|| {
            YouTubeError::new(
                YouTubeErrorCode::ProcessFailed,
                "Could not capture yt-dlp stdout pipe.",
            )
        })?;
        let stderr = child.stderr.take();

        if let Err(mut orphan) = token.attach_child(child) {
            let _ = orphan.kill();
            let _ = orphan.wait();
            return Err(YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "Audio stream resolve was cancelled.",
            ));
        }

        let deadline = Instant::now() + self.timeout;
        let mut out_bytes = Vec::new();
        let mut chunk = [0u8; 4096];
        let mut read_err: Option<YouTubeError> = None;

        loop {
            if token.is_cancelled() {
                read_err = Some(YouTubeError::new(
                    YouTubeErrorCode::Cancelled,
                    "Audio stream resolve was cancelled.",
                ));
                break;
            }
            if Instant::now() >= deadline {
                read_err = Some(YouTubeError::new(
                    YouTubeErrorCode::Timeout,
                    "yt-dlp stream resolve timed out.",
                ));
                break;
            }
            match stdout.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    if out_bytes.len().saturating_add(n) > 64 * 1024 {
                        read_err = Some(YouTubeError::new(
                            YouTubeErrorCode::InvalidResponse,
                            "yt-dlp output exceeded size limit.",
                        ));
                        break;
                    }
                    out_bytes.extend_from_slice(&chunk[..n]);
                }
                Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => {
                    read_err = Some(if token.is_cancelled() {
                        YouTubeError::new(
                            YouTubeErrorCode::Cancelled,
                            "Audio stream resolve was cancelled.",
                        )
                    } else {
                        YouTubeError::new(
                            YouTubeErrorCode::ProcessFailed,
                            "Failed reading yt-dlp output stream.",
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
                "Audio stream resolve was cancelled.",
            ));
        }

        let Some(status) = exit_status else {
            return Err(YouTubeError::new(
                YouTubeErrorCode::ProcessFailed,
                "Could not determine yt-dlp exit status.",
            ));
        };

        if !status.success() {
            let mut err_buf = [0u8; 512];
            let snippet = stderr
                .and_then(|mut s| s.read(&mut err_buf).ok())
                .map(|n| String::from_utf8_lossy(&err_buf[..n]).trim().to_string())
                .unwrap_or_default();
            return Err(YouTubeError::with_details(
                YouTubeErrorCode::ProcessFailed,
                "yt-dlp failed to resolve audio stream URL.",
                snippet,
            ));
        }

        let stdout_text = String::from_utf8(out_bytes).map_err(|_| {
            YouTubeError::new(
                YouTubeErrorCode::InvalidResponse,
                "yt-dlp output contained invalid UTF-8.",
            )
        })?;

        parse_ytdlp_print_output(video_id, &stdout_text, true)
    }
}
