use std::collections::HashSet;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::models::RecurrenceRule;

pub const MAX_TITLE_CHARS: usize = 500;
pub const MAX_NAME_CHARS: usize = 120;
pub const MAX_CONTENT_CHARS: usize = 500_000;
pub const MAX_SHORT_TEXT_CHARS: usize = 500;
pub const MAX_RECURRENCE_COUNT: i64 = 10_000;
pub const MAX_RECURRENCE_INTERVAL: i64 = 1_000;

/// Generates a new UUIDv4 identifier prefixed cleanly by entity type for debuggability.
pub fn new_id(prefix: &str) -> String {
    format!("{prefix}-{}", Uuid::new_v4())
}

/// Current UTC timestamp formatted as fixed-width RFC 3339 / ISO-8601 (`YYYY-MM-DDTHH:MM:SS.sssZ`).
/// Fixed-width UTC enables exact lexicographical sorting and SQLite CHECK comparisons.
pub fn now_utc_iso() -> String {
    let dt = OffsetDateTime::now_utc();
    format_utc_millis(dt)
}

pub fn format_utc_millis(dt: OffsetDateTime) -> String {
    let utc = dt.to_offset(time::UtcOffset::UTC);
    let millis = utc.millisecond();
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        utc.year(),
        u8::from(utc.month()),
        utc.day(),
        utc.hour(),
        utc.minute(),
        utc.second(),
        millis
    )
}

pub fn require_non_empty(
    entity: &str,
    field: &str,
    value: &str,
    max_chars: usize,
) -> AppResult<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} must not be empty."),
        ));
    }
    if trimmed.chars().count() > max_chars {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} must be at most {max_chars} characters."),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn normalize_text_limit(
    entity: &str,
    field: &str,
    value: &str,
    max_chars: usize,
) -> AppResult<String> {
    if value.chars().count() > max_chars {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} must be at most {max_chars} characters."),
        ));
    }
    Ok(value.to_string())
}

pub fn normalize_optional_trimmed(
    entity: &str,
    field: &str,
    value: Option<String>,
    max_chars: usize,
) -> AppResult<Option<String>> {
    match value {
        None => Ok(None),
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return Ok(None);
            }
            if trimmed.chars().count() > max_chars {
                return Err(AppError::validation(
                    entity,
                    field,
                    format!("{entity} {field} must be at most {max_chars} characters."),
                ));
            }
            Ok(Some(trimmed.to_string()))
        }
    }
}

/// Parses an ISO-8601 / RFC 3339 timestamp string and normalizes it to fixed-width UTC millis.
pub fn parse_and_normalize_timestamp(entity: &str, field: &str, value: &str) -> AppResult<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} must be a valid ISO timestamp."),
        ));
    }
    let dt = OffsetDateTime::parse(trimmed, &Rfc3339).map_err(|_| {
        AppError::validation(
            entity,
            field,
            format!("{entity} {field} must be a valid ISO timestamp."),
        )
    })?;
    Ok(format_utc_millis(dt))
}

pub fn assert_date_range(entity: &str, start_iso: &str, end_iso: &str) -> AppResult<()> {
    let start_dt = OffsetDateTime::parse(start_iso, &Rfc3339)
        .map_err(|_| AppError::validation(entity, "startAt", "Invalid start timestamp."))?;
    let end_dt = OffsetDateTime::parse(end_iso, &Rfc3339)
        .map_err(|_| AppError::validation(entity, "endAt", "Invalid end timestamp."))?;

    if end_dt < start_dt {
        return Err(AppError::validation(
            entity,
            "endAt",
            format!("{entity} endAt must be greater than or equal to startAt."),
        ));
    }
    Ok(())
}

pub fn validate_recurrence(
    entity: &str,
    rule: Option<RecurrenceRule>,
) -> AppResult<Option<RecurrenceRule>> {
    let Some(rule) = rule else {
        return Ok(None);
    };

    if rule.interval < 1 || rule.interval > MAX_RECURRENCE_INTERVAL {
        return Err(AppError::validation(
            entity,
            "recurrence.interval",
            format!("Recurrence interval must be between 1 and {MAX_RECURRENCE_INTERVAL}."),
        ));
    }

    let until = match rule.until {
        Some(raw) => Some(parse_and_normalize_timestamp(
            entity,
            "recurrence.until",
            &raw,
        )?),
        None => None,
    };

    if let Some(count) = rule.count {
        if count < 1 || count > MAX_RECURRENCE_COUNT {
            return Err(AppError::validation(
                entity,
                "recurrence.count",
                format!("Recurrence count must be between 1 and {MAX_RECURRENCE_COUNT}."),
            ));
        }
    }

    Ok(Some(RecurrenceRule {
        frequency: rule.frequency,
        interval: rule.interval,
        until,
        count: rule.count,
    }))
}

pub fn deduplicate_ids(ids: &[String]) -> Vec<String> {
    let mut seen = HashSet::with_capacity(ids.len());
    let mut out = Vec::with_capacity(ids.len());
    for raw in ids {
        let trimmed = raw.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
            out.push(trimmed.to_string());
        }
    }
    out
}

/// Escapes SQL LIKE wildcards (`\`, `%`, `_`) so literal user searches never behave as globs.
pub fn escape_like_pattern(raw: &str) -> String {
    let mut escaped = String::with_capacity(raw.len() + 2);
    escaped.push('%');
    for ch in raw.chars() {
        match ch {
            '\\' | '%' | '_' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            other => escaped.push(other),
        }
    }
    escaped.push('%');
    escaped
}

/// Normalizes a filesystem path into a case-insensitive key for Windows deduplication.
/// Preserves display paths separately; never mutates disk files.
pub fn normalize_folder_or_file_path(entity: &str, field: &str, raw: &str) -> AppResult<(String, String)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} must not be empty."),
        ));
    }
    if trimmed.contains('\0') {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} contains invalid characters."),
        ));
    }
    if trimmed.chars().count() > 2_048 {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} is too long."),
        ));
    }
    let display = trimmed.trim_end_matches(['\\', '/']).to_string();
    let display = if display.is_empty() {
        trimmed.to_string()
    } else {
        display
    };
    let normalized = display.replace('/', "\\").to_lowercase();
    Ok((display, normalized))
}

/// Validates a relative artwork cache path (rejects absolute paths, drive prefixes, and `..`).
pub fn validate_relative_cache_path(entity: &str, field: &str, raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} must be a valid relative path."),
        ));
    }
    let normalized = trimmed.replace('\\', "/");
    if normalized.starts_with('/')
        || normalized.contains(':')
        || normalized.split('/').any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} must stay inside the artwork cache directory."),
        ));
    }
    if normalized.chars().count() > MAX_SHORT_TEXT_CHARS {
        return Err(AppError::validation(
            entity,
            field,
            format!("{entity} {field} must be at most {MAX_SHORT_TEXT_CHARS} characters."),
        ));
    }
    Ok(normalized)
}

/// Converts arbitrary user search text into a safe FTS5 MATCH prefix expression
/// (quoted tokens joined by implicit AND, never letting operators or syntax break queries).
pub fn build_fts5_prefix_query(raw: &str) -> Option<String> {
    let tokens: Vec<String> = raw
        .split(|ch: char| !ch.is_alphanumeric() && ch != '\'')
        .map(str::trim)
        .filter(|tok| !tok.is_empty())
        .take(12)
        .map(|tok| {
            let escaped = tok.replace('"', "\"\"");
            format!("\"{escaped}\"*")
        })
        .collect();
    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" "))
    }
}

/// Clamps pagination parameters to safe bounded IPC payload sizes.
pub fn normalize_pagination(limit: Option<i64>, offset: Option<i64>) -> (i64, i64) {
    let safe_limit = limit.unwrap_or(50).clamp(1, 200);
    let safe_offset = offset.unwrap_or(0).max(0);
    (safe_limit, safe_offset)
}
