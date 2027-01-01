use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use time::{Date, Duration, Month};

use crate::error::{AppError, AppResult};
use crate::validation::{new_id, now_utc_iso, require_non_empty};

const ENTITY: &str = "Habit";
const MAX_HABIT_NAME_CHARS: usize = 120;
const MAX_HABIT_DESC_CHARS: usize = 300;
const MAX_HABIT_ICON_CHARS: usize = 40;
const MAX_STREAK_LOOKBACK_DAYS: i64 = 3_660;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum HabitColorToken {
    Blue,
    Purple,
    Green,
    Amber,
    Rose,
    Cyan,
}

impl HabitColorToken {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Blue => "blue",
            Self::Purple => "purple",
            Self::Green => "green",
            Self::Amber => "amber",
            Self::Rose => "rose",
            Self::Cyan => "cyan",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "blue" => Ok(Self::Blue),
            "purple" => Ok(Self::Purple),
            "green" => Ok(Self::Green),
            "amber" => Ok(Self::Amber),
            "rose" => Ok(Self::Rose),
            "cyan" => Ok(Self::Cyan),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HabitRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub icon: String,
    pub color_token: HabitColorToken,
    /// ISO weekday numbers: 1 = Mon .. 7 = Sun
    pub schedule_days: Vec<u8>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateHabitInput {
    pub name: String,
    pub description: Option<String>,
    pub icon: String,
    pub color_token: HabitColorToken,
    pub schedule_days: Vec<u8>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateHabitInput {
    pub name: Option<String>,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub color_token: Option<HabitColorToken>,
    pub schedule_days: Option<Vec<u8>>,
    pub sort_order: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HabitWeekDayStatus {
    pub date: String,
    pub weekday: u8,
    pub label: String,
    pub scheduled: bool,
    pub completed: bool,
    pub is_today: bool,
    pub is_future: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HabitWithStatus {
    pub habit: HabitRecord,
    pub is_scheduled_today: bool,
    pub completed_today: bool,
    pub current_streak: i64,
    pub week_days: Vec<HabitWeekDayStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HabitWeekDayProgress {
    pub date: String,
    pub weekday: u8,
    pub label: String,
    pub scheduled_count: i64,
    pub completed_count: i64,
    pub percent: i64,
    pub is_today: bool,
    pub is_future: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HabitsSummary {
    pub today_date: String,
    pub today_total: i64,
    pub today_completed: i64,
    pub today_remaining: i64,
    pub today_percent: i64,
    pub week_percent: i64,
    pub week_days: Vec<HabitWeekDayProgress>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HabitsOverview {
    pub habits: Vec<HabitWithStatus>,
    pub summary: HabitsSummary,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ToggleHabitLogResult {
    pub habit_id: String,
    pub log_date: String,
    pub completed: bool,
}

fn parse_date_key(field: &str, raw: &str) -> AppResult<Date> {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return Err(AppError::validation(
            ENTITY,
            field,
            format!("{field} must use YYYY-MM-DD format."),
        ));
    }
    let year: i32 = trimmed[0..4]
        .parse()
        .map_err(|_| AppError::validation(ENTITY, field, format!("Invalid year in {field}.")))?;
    let month_num: u8 = trimmed[5..7]
        .parse()
        .map_err(|_| AppError::validation(ENTITY, field, format!("Invalid month in {field}.")))?;
    let day_num: u8 = trimmed[8..10]
        .parse()
        .map_err(|_| AppError::validation(ENTITY, field, format!("Invalid day in {field}.")))?;
    let month = Month::try_from(month_num)
        .map_err(|_| AppError::validation(ENTITY, field, format!("Invalid month in {field}.")))?;
    Date::from_calendar_date(year, month, day_num)
        .map_err(|_| AppError::validation(ENTITY, field, format!("Invalid calendar date in {field}.")))
}

fn format_date_key(date: Date) -> String {
    format!(
        "{:04}-{:02}-{:02}",
        date.year(),
        u8::from(date.month()),
        date.day()
    )
}

fn weekday_label(iso_weekday: u8) -> &'static str {
    match iso_weekday {
        1 => "Mon",
        2 => "Tue",
        3 => "Wed",
        4 => "Thu",
        5 => "Fri",
        6 => "Sat",
        7 => "Sun",
        _ => "Day",
    }
}

fn normalize_schedule_days(days: &[u8]) -> AppResult<Vec<u8>> {
    let mut set = BTreeSet::new();
    for &d in days {
        if !(1..=7).contains(&d) {
            return Err(AppError::validation(
                ENTITY,
                "scheduleDays",
                "Schedule days must contain ISO weekday numbers between 1 (Mon) and 7 (Sun).",
            ));
        }
        set.insert(d);
    }
    if set.is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "scheduleDays",
            "Select at least one day of the week.",
        ));
    }
    Ok(set.into_iter().collect())
}

fn serialize_schedule_days(days: &[u8]) -> String {
    days.iter()
        .map(|d| d.to_string())
        .collect::<Vec<_>>()
        .join(",")
}

fn parse_schedule_days_db(raw: &str) -> Vec<u8> {
    let mut set = BTreeSet::new();
    for part in raw.split(',') {
        if let Ok(d) = part.trim().parse::<u8>() {
            if (1..=7).contains(&d) {
                set.insert(d);
            }
        }
    }
    if set.is_empty() {
        vec![1, 2, 3, 4, 5, 6, 7]
    } else {
        set.into_iter().collect()
    }
}

fn normalize_description(raw: Option<String>) -> AppResult<String> {
    let value = raw.unwrap_or_default().trim().to_string();
    if value.chars().count() > MAX_HABIT_DESC_CHARS {
        return Err(AppError::validation(
            ENTITY,
            "description",
            format!("Habit description must be at most {MAX_HABIT_DESC_CHARS} characters."),
        ));
    }
    Ok(value)
}

fn map_habit_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<HabitRecord> {
    let color_raw: String = row.get(4)?;
    let color_token = HabitColorToken::from_db(&color_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            4,
            rusqlite::types::Type::Text,
            "Invalid habit color token in storage".into(),
        )
    })?;
    let schedule_raw: String = row.get(5)?;
    Ok(HabitRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        icon: row.get(3)?,
        color_token,
        schedule_days: parse_schedule_days_db(&schedule_raw),
        sort_order: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

pub fn compute_current_streak(
    schedule_days: &[u8],
    completed_dates: &HashSet<String>,
    today: Date,
) -> i64 {
    let schedule_set: HashSet<u8> = schedule_days.iter().copied().collect();
    if schedule_set.is_empty() {
        return 0;
    }

    let mut streak = 0_i64;
    for days_ago in 0..=MAX_STREAK_LOOKBACK_DAYS {
        let day = today - Duration::days(days_ago);
        let iso_day = day.weekday().number_from_monday();
        if !schedule_set.contains(&iso_day) {
            continue;
        }
        let key = format_date_key(day);
        if completed_dates.contains(&key) {
            streak += 1;
        } else if days_ago == 0 {
            // Preserve streak through the day until today is completed or missed.
            continue;
        } else {
            break;
        }
    }
    streak
}

pub fn list_habits(conn: &Connection) -> AppResult<Vec<HabitRecord>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, name, description, icon, color_token, schedule_days, sort_order, created_at, updated_at
            FROM habits
            ORDER BY sort_order ASC, created_at ASC, id ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let rows = stmt
        .query_map([], map_habit_row)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }
    Ok(out)
}

pub fn get_habit(conn: &Connection, id: &str) -> AppResult<Option<HabitRecord>> {
    conn.query_row(
        r#"
        SELECT id, name, description, icon, color_token, schedule_days, sort_order, created_at, updated_at
        FROM habits
        WHERE id = ?1
        "#,
        params![id],
        map_habit_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn create_habit(conn: &mut Connection, input: CreateHabitInput) -> AppResult<HabitRecord> {
    let name = require_non_empty(ENTITY, "name", &input.name, MAX_HABIT_NAME_CHARS)?;
    let description = normalize_description(input.description)?;
    let icon = require_non_empty(ENTITY, "icon", &input.icon, MAX_HABIT_ICON_CHARS)?;
    let schedule_days = normalize_schedule_days(&input.schedule_days)?;
    let schedule_str = serialize_schedule_days(&schedule_days);

    let next_order: i64 = conn
        .query_row("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM habits", [], |r| {
            r.get(0)
        })
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let id = new_id("habit");
    let now = now_utc_iso();

    conn.execute(
        r#"
        INSERT INTO habits (id, name, description, icon, color_token, schedule_days, sort_order, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        "#,
        params![
            id,
            name,
            description,
            icon,
            input.color_token.as_str(),
            schedule_str,
            next_order,
            now,
            now,
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_habit(conn, &id)?.ok_or_else(|| AppError::storage("Failed to read created habit."))
}

pub fn update_habit(
    conn: &mut Connection,
    id: &str,
    input: UpdateHabitInput,
) -> AppResult<HabitRecord> {
    let existing = get_habit(conn, id)?
        .ok_or_else(|| AppError::not_found(ENTITY, "Habit not found."))?;

    let name = match input.name {
        Some(raw) => require_non_empty(ENTITY, "name", &raw, MAX_HABIT_NAME_CHARS)?,
        None => existing.name,
    };
    let description = match input.description {
        Some(raw) => normalize_description(Some(raw))?,
        None => existing.description,
    };
    let icon = match input.icon {
        Some(raw) => require_non_empty(ENTITY, "icon", &raw, MAX_HABIT_ICON_CHARS)?,
        None => existing.icon,
    };
    let color_token = input.color_token.unwrap_or(existing.color_token);
    let schedule_days = match input.schedule_days {
        Some(days) => normalize_schedule_days(&days)?,
        None => existing.schedule_days,
    };
    let sort_order = input.sort_order.unwrap_or(existing.sort_order);
    let schedule_str = serialize_schedule_days(&schedule_days);
    let now = now_utc_iso();

    conn.execute(
        r#"
        UPDATE habits
        SET name = ?1, description = ?2, icon = ?3, color_token = ?4,
            schedule_days = ?5, sort_order = ?6, updated_at = ?7
        WHERE id = ?8
        "#,
        params![
            name,
            description,
            icon,
            color_token.as_str(),
            schedule_str,
            sort_order,
            now,
            id,
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_habit(conn, id)?.ok_or_else(|| AppError::storage("Failed to read updated habit."))
}

pub fn delete_habit(conn: &mut Connection, id: &str) -> AppResult<bool> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "id",
            "Habit ID must not be empty.",
        ));
    }
    let deleted = conn
        .execute("DELETE FROM habits WHERE id = ?1", params![trimmed])
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    Ok(deleted > 0)
}

pub fn toggle_habit_log(
    conn: &mut Connection,
    habit_id: &str,
    log_date: &str,
) -> AppResult<ToggleHabitLogResult> {
    let trimmed_id = habit_id.trim();
    if trimmed_id.is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "habitId",
            "Habit ID must not be empty.",
        ));
    }
    let parsed_date = parse_date_key("logDate", log_date)?;
    let date_str = format_date_key(parsed_date);

    let exists_habit: Option<String> = conn
        .query_row("SELECT id FROM habits WHERE id = ?1", params![trimmed_id], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    if exists_habit.is_none() {
        return Err(AppError::not_found(ENTITY, "Habit not found."));
    }

    let existing_log: Option<String> = conn
        .query_row(
            "SELECT log_date FROM habit_logs WHERE habit_id = ?1 AND log_date = ?2",
            params![trimmed_id, date_str],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    if existing_log.is_some() {
        conn.execute(
            "DELETE FROM habit_logs WHERE habit_id = ?1 AND log_date = ?2",
            params![trimmed_id, date_str],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        Ok(ToggleHabitLogResult {
            habit_id: trimmed_id.to_string(),
            log_date: date_str,
            completed: false,
        })
    } else {
        let now = now_utc_iso();
        conn.execute(
            "INSERT INTO habit_logs (habit_id, log_date, completed_at) VALUES (?1, ?2, ?3)",
            params![trimmed_id, date_str, now],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        Ok(ToggleHabitLogResult {
            habit_id: trimmed_id.to_string(),
            log_date: date_str,
            completed: true,
        })
    }
}

pub fn get_habits_overview(conn: &Connection, today_date: &str) -> AppResult<HabitsOverview> {
    let today = parse_date_key("todayDate", today_date)?;
    let today_key = format_date_key(today);
    let today_iso_weekday = today.weekday().number_from_monday();
    let monday = today - Duration::days(i64::from(today_iso_weekday - 1));
    let week_dates: Vec<Date> = (0..7).map(|i| monday + Duration::days(i)).collect();
    let sunday_key = format_date_key(week_dates[6]);

    let habits = list_habits(conn)?;

    let mut logs_by_habit: HashMap<String, HashSet<String>> = HashMap::new();
    let mut stmt = conn
        .prepare(
            "SELECT habit_id, log_date FROM habit_logs WHERE log_date <= ?1",
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let log_rows = stmt
        .query_map(params![sunday_key], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    for row in log_rows {
        let (hid, ldate) = row.map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        logs_by_habit.entry(hid).or_default().insert(ldate);
    }

    let mut today_total = 0_i64;
    let mut today_completed = 0_i64;
    let mut day_scheduled = [0_i64; 7];
    let mut day_completed = [0_i64; 7];

    let mut habit_items = Vec::with_capacity(habits.len());
    for habit in habits {
        let completed_set = logs_by_habit.remove(&habit.id).unwrap_or_default();
        let is_scheduled_today = habit.schedule_days.contains(&today_iso_weekday);
        let completed_today = completed_set.contains(&today_key);
        let current_streak = compute_current_streak(&habit.schedule_days, &completed_set, today);

        if is_scheduled_today {
            today_total += 1;
            if completed_today {
                today_completed += 1;
            }
        }

        let mut week_days = Vec::with_capacity(7);
        for (idx, &date) in week_dates.iter().enumerate() {
            let weekday = date.weekday().number_from_monday();
            let date_str = format_date_key(date);
            let scheduled = habit.schedule_days.contains(&weekday);
            let completed = completed_set.contains(&date_str);
            let is_today = date == today;
            let is_future = date > today;

            if scheduled {
                day_scheduled[idx] += 1;
                if completed {
                    day_completed[idx] += 1;
                }
            }

            week_days.push(HabitWeekDayStatus {
                date: date_str,
                weekday,
                label: weekday_label(weekday).to_string(),
                scheduled,
                completed,
                is_today,
                is_future,
            });
        }

        habit_items.push(HabitWithStatus {
            habit,
            is_scheduled_today,
            completed_today,
            current_streak,
            week_days,
        });
    }

    let today_remaining = (today_total - today_completed).max(0);
    let today_percent = if today_total > 0 {
        ((today_completed as f64 / today_total as f64) * 100.0).round() as i64
    } else {
        0
    };

    let mut week_scheduled_elapsed = 0_i64;
    let mut week_completed_elapsed = 0_i64;
    let mut summary_week_days = Vec::with_capacity(7);

    for (idx, &date) in week_dates.iter().enumerate() {
        let weekday = date.weekday().number_from_monday();
        let is_today = date == today;
        let is_future = date > today;
        let scheduled_count = day_scheduled[idx];
        let completed_count = day_completed[idx];

        if !is_future {
            week_scheduled_elapsed += scheduled_count;
            week_completed_elapsed += completed_count;
        }

        let percent = if !is_future && scheduled_count > 0 {
            ((completed_count as f64 / scheduled_count as f64) * 100.0).round() as i64
        } else {
            0
        };

        summary_week_days.push(HabitWeekDayProgress {
            date: format_date_key(date),
            weekday,
            label: weekday_label(weekday).to_string(),
            scheduled_count,
            completed_count,
            percent,
            is_today,
            is_future,
        });
    }

    let week_percent = if week_scheduled_elapsed > 0 {
        ((week_completed_elapsed as f64 / week_scheduled_elapsed as f64) * 100.0).round() as i64
    } else {
        0
    };

    Ok(HabitsOverview {
        habits: habit_items,
        summary: HabitsSummary {
            today_date: today_key,
            today_total,
            today_completed,
            today_remaining,
            today_percent,
            week_percent,
            week_days: summary_week_days,
        },
    })
}
