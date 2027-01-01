use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use time::format_description::well_known::Rfc3339;
use time::{Date, Duration, OffsetDateTime, UtcOffset};

use crate::error::{AppError, AppResult};
use crate::validation::{
    format_utc_millis, new_id, normalize_pagination, parse_and_normalize_timestamp,
    require_non_empty,
};

const ENTITY: &str = "FocusSession";
const GOAL_ENTITY: &str = "FocusGoal";

pub const DEFAULT_FOCUS_DAILY_GOAL_MINUTES: i64 = 240;
pub const MIN_FOCUS_DAILY_GOAL_MINUTES: i64 = 15;
pub const MAX_FOCUS_DAILY_GOAL_MINUTES: i64 = 720;
const MAX_FOCUS_TITLE_CHARS: usize = 200;
const MAX_DURATION_SECS: i64 = 24 * 60 * 60;
const MIN_TZ_OFFSET_MINUTES: i32 = -14 * 60;
const MAX_TZ_OFFSET_MINUTES: i32 = 14 * 60;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FocusSessionStatus {
    Completed,
    Cancelled,
}

impl FocusSessionStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Completed => "completed",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "completed" => Ok(Self::Completed),
            "cancelled" => Ok(Self::Cancelled),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FocusSessionRecord {
    pub id: String,
    pub title: String,
    pub planned_duration_secs: i64,
    pub elapsed_secs: i64,
    pub status: FocusSessionStatus,
    pub linked_task_id: Option<String>,
    pub linked_task_title: Option<String>,
    pub started_at: String,
    pub ended_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordFocusSessionInput {
    pub title: String,
    pub planned_duration_secs: i64,
    pub elapsed_secs: i64,
    pub status: FocusSessionStatus,
    pub linked_task_id: Option<String>,
    pub started_at: String,
    pub ended_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FocusSessionPage {
    pub items: Vec<FocusSessionRecord>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FocusDailyBucket {
    pub date_key: String,
    pub day_label: String,
    pub total_secs: i64,
    pub session_count: i64,
    pub is_today: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FocusStats {
    pub today_total_secs: i64,
    pub today_completed_sessions: i64,
    pub daily_goal_minutes: i64,
    pub week_total_secs: i64,
    pub previous_week_total_secs: i64,
    pub week_delta_percent: Option<i64>,
    pub daily_buckets: Vec<FocusDailyBucket>,
}

fn clamp_tz_offset(tz_offset_minutes: i32) -> UtcOffset {
    let clamped = tz_offset_minutes.clamp(MIN_TZ_OFFSET_MINUTES, MAX_TZ_OFFSET_MINUTES);
    UtcOffset::from_whole_seconds(clamped * 60).unwrap_or(UtcOffset::UTC)
}

fn date_key(date: Date) -> String {
    format!(
        "{:04}-{:02}-{:02}",
        date.year(),
        u8::from(date.month()),
        date.day()
    )
}

fn short_weekday(date: Date) -> &'static str {
    match date.weekday() {
        time::Weekday::Monday => "Mon",
        time::Weekday::Tuesday => "Tue",
        time::Weekday::Wednesday => "Wed",
        time::Weekday::Thursday => "Thu",
        time::Weekday::Friday => "Fri",
        time::Weekday::Saturday => "Sat",
        time::Weekday::Sunday => "Sun",
    }
}

fn map_session_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<FocusSessionRecord> {
    let status_raw: String = row.get(4)?;
    let status = FocusSessionStatus::from_db(&status_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            4,
            rusqlite::types::Type::Text,
            "Invalid focus session status in storage".into(),
        )
    })?;
    Ok(FocusSessionRecord {
        id: row.get(0)?,
        title: row.get(1)?,
        planned_duration_secs: row.get(2)?,
        elapsed_secs: row.get(3)?,
        status,
        linked_task_id: row.get(5)?,
        linked_task_title: row.get(6)?,
        started_at: row.get(7)?,
        ended_at: row.get(8)?,
    })
}

pub fn record_focus_session(
    conn: &mut Connection,
    input: RecordFocusSessionInput,
) -> AppResult<FocusSessionRecord> {
    let title = require_non_empty(ENTITY, "title", &input.title, MAX_FOCUS_TITLE_CHARS)?;

    if input.planned_duration_secs <= 0 || input.planned_duration_secs > MAX_DURATION_SECS {
        return Err(AppError::validation(
            ENTITY,
            "plannedDurationSecs",
            format!("Planned duration must be between 1 and {MAX_DURATION_SECS} seconds."),
        ));
    }

    if input.elapsed_secs < 0 || input.elapsed_secs > MAX_DURATION_SECS {
        return Err(AppError::validation(
            ENTITY,
            "elapsedSecs",
            format!("Elapsed duration must be between 0 and {MAX_DURATION_SECS} seconds."),
        ));
    }

    let started_at = parse_and_normalize_timestamp(ENTITY, "startedAt", &input.started_at)?;
    let ended_at = parse_and_normalize_timestamp(ENTITY, "endedAt", &input.ended_at)?;
    if ended_at < started_at {
        return Err(AppError::validation(
            ENTITY,
            "endedAt",
            "Session end timestamp must be on or after start timestamp.",
        ));
    }

    // Preserve the completed focus session even if the linked task was deleted concurrently.
    let linked_task_id = match input.linked_task_id {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                let exists: Option<String> = conn
                    .query_row(
                        "SELECT id FROM tasks WHERE id = ?1",
                        params![trimmed],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
                exists
            }
        }
        None => None,
    };

    let id = new_id("focus");
    conn.execute(
        r#"
        INSERT INTO focus_sessions (
            id, title, planned_duration_secs, elapsed_secs, status,
            linked_task_id, started_at, ended_at
        )
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        "#,
        params![
            id,
            title,
            input.planned_duration_secs,
            input.elapsed_secs,
            input.status.as_str(),
            linked_task_id,
            started_at,
            ended_at,
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_focus_session(conn, &id)?.ok_or_else(|| AppError::storage("Failed to read saved focus session."))
}

pub fn get_focus_session(conn: &Connection, id: &str) -> AppResult<Option<FocusSessionRecord>> {
    conn.query_row(
        r#"
        SELECT
            fs.id, fs.title, fs.planned_duration_secs, fs.elapsed_secs, fs.status,
            fs.linked_task_id, t.title, fs.started_at, fs.ended_at
        FROM focus_sessions fs
        LEFT JOIN tasks t ON t.id = fs.linked_task_id
        WHERE fs.id = ?1
        "#,
        params![id],
        map_session_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn list_focus_sessions(
    conn: &Connection,
    limit: Option<i64>,
    offset: Option<i64>,
) -> AppResult<FocusSessionPage> {
    let (safe_limit, safe_offset) = normalize_pagination(limit, offset);

    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM focus_sessions", [], |row| row.get(0))
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut stmt = conn
        .prepare(
            r#"
            SELECT
                fs.id, fs.title, fs.planned_duration_secs, fs.elapsed_secs, fs.status,
                fs.linked_task_id, t.title, fs.started_at, fs.ended_at
            FROM focus_sessions fs
            LEFT JOIN tasks t ON t.id = fs.linked_task_id
            ORDER BY fs.ended_at DESC, fs.id DESC
            LIMIT ?1 OFFSET ?2
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let rows = stmt
        .query_map(params![safe_limit, safe_offset], map_session_row)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }

    Ok(FocusSessionPage {
        items,
        total,
        limit: safe_limit,
        offset: safe_offset,
    })
}

pub fn delete_focus_session(conn: &mut Connection, id: &str) -> AppResult<bool> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "id",
            "Focus session ID must not be empty.",
        ));
    }
    let deleted = conn
        .execute("DELETE FROM focus_sessions WHERE id = ?1", params![trimmed])
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    Ok(deleted > 0)
}

pub fn get_focus_daily_goal(conn: &Connection) -> AppResult<i64> {
    let goal: i64 = conn
        .query_row(
            "SELECT focus_daily_goal_minutes FROM app_settings WHERE id = 1",
            [],
            |row| row.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, GOAL_ENTITY))?;
    Ok(goal)
}

pub fn set_focus_daily_goal(conn: &mut Connection, minutes: i64) -> AppResult<i64> {
    if !(MIN_FOCUS_DAILY_GOAL_MINUTES..=MAX_FOCUS_DAILY_GOAL_MINUTES).contains(&minutes) {
        return Err(AppError::validation(
            GOAL_ENTITY,
            "dailyGoalMinutes",
            format!(
                "Daily focus goal must be between {MIN_FOCUS_DAILY_GOAL_MINUTES} and {MAX_FOCUS_DAILY_GOAL_MINUTES} minutes."
            ),
        ));
    }
    conn.execute(
        "UPDATE app_settings SET focus_daily_goal_minutes = ?1 WHERE id = 1",
        params![minutes],
    )
    .map_err(|err| AppError::from_sqlite(err, GOAL_ENTITY))?;
    get_focus_daily_goal(conn)
}

pub fn get_focus_stats(conn: &Connection, tz_offset_minutes: i32) -> AppResult<FocusStats> {
    let now_utc = OffsetDateTime::now_utc();
    get_focus_stats_at(conn, tz_offset_minutes, now_utc)
}

pub fn get_focus_stats_at(
    conn: &Connection,
    tz_offset_minutes: i32,
    now_utc: OffsetDateTime,
) -> AppResult<FocusStats> {
    let offset = clamp_tz_offset(tz_offset_minutes);
    let today_local = now_utc.to_offset(offset).date();
    let week_start_date = today_local - Duration::days(6);
    let prev_week_start_date = today_local - Duration::days(13);
    let tomorrow_date = today_local + Duration::days(1);

    let prev_week_start_utc = format_utc_millis(prev_week_start_date.midnight().assume_offset(offset));
    let tomorrow_utc = format_utc_millis(tomorrow_date.midnight().assume_offset(offset));

    let daily_goal_minutes = get_focus_daily_goal(conn)?;

    let mut stmt = conn
        .prepare(
            r#"
            SELECT elapsed_secs, ended_at
            FROM focus_sessions
            WHERE status = 'completed'
              AND ended_at >= ?1
              AND ended_at < ?2
            ORDER BY ended_at ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let rows = stmt
        .query_map(params![prev_week_start_utc, tomorrow_utc], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut today_total_secs = 0_i64;
    let mut today_completed_sessions = 0_i64;
    let mut week_total_secs = 0_i64;
    let mut previous_week_total_secs = 0_i64;
    let mut day_totals: HashMap<Date, (i64, i64)> = HashMap::new();

    for row in rows {
        let (elapsed_secs, ended_at_raw) = row.map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        let Ok(ended_dt) = OffsetDateTime::parse(&ended_at_raw, &Rfc3339) else {
            continue;
        };
        let local_date = ended_dt.to_offset(offset).date();

        if local_date >= week_start_date && local_date <= today_local {
            week_total_secs += elapsed_secs;
            let entry = day_totals.entry(local_date).or_insert((0, 0));
            entry.0 += elapsed_secs;
            entry.1 += 1;
            if local_date == today_local {
                today_total_secs += elapsed_secs;
                today_completed_sessions += 1;
            }
        } else if local_date >= prev_week_start_date && local_date < week_start_date {
            previous_week_total_secs += elapsed_secs;
        }
    }

    let mut daily_buckets = Vec::with_capacity(7);
    for days_ago in (0..=6).rev() {
        let day = today_local - Duration::days(days_ago);
        let (total_secs, session_count) = day_totals.get(&day).copied().unwrap_or((0, 0));
        daily_buckets.push(FocusDailyBucket {
            date_key: date_key(day),
            day_label: short_weekday(day).to_string(),
            total_secs,
            session_count,
            is_today: day == today_local,
        });
    }

    let week_delta_percent = if previous_week_total_secs > 0 {
        let diff = (week_total_secs - previous_week_total_secs) as f64;
        let pct = (diff / previous_week_total_secs as f64) * 100.0;
        Some(pct.round() as i64)
    } else {
        None
    };

    Ok(FocusStats {
        today_total_secs,
        today_completed_sessions,
        daily_goal_minutes,
        week_total_secs,
        previous_week_total_secs,
        week_delta_percent,
        daily_buckets,
    })
}
