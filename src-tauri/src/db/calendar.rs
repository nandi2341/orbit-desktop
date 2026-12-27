use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};

use crate::error::{AppError, AppResult};
use crate::models::{
    CalendarEvent, CalendarEventCategory, CalendarEventFilter, CreateCalendarEventInput,
    RecurrenceRule, UpdateCalendarEventInput,
};
use crate::validation::{
    assert_date_range, escape_like_pattern, new_id, normalize_optional_trimmed,
    normalize_text_limit, now_utc_iso, parse_and_normalize_timestamp, require_non_empty,
    validate_recurrence, MAX_CONTENT_CHARS, MAX_SHORT_TEXT_CHARS, MAX_TITLE_CHARS,
};

const ENTITY: &str = "CalendarEvent";

fn serialize_recurrence(rule: &Option<RecurrenceRule>) -> AppResult<Option<String>> {
    match rule {
        None => Ok(None),
        Some(r) => serde_json::to_string(r)
            .map(Some)
            .map_err(|_| AppError::validation(ENTITY, "recurrence", "Invalid recurrence rule.")),
    }
}

fn read_event_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CalendarEvent> {
    let category_raw: String = row.get(8)?;
    let category = CalendarEventCategory::from_db(&category_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            8,
            rusqlite::types::Type::Text,
            "Invalid calendar event category in storage".into(),
        )
    })?;

    let recurrence_json: Option<String> = row.get(9)?;
    let recurrence = match recurrence_json {
        None => None,
        Some(raw) => serde_json::from_str::<RecurrenceRule>(&raw)
            .map(Some)
            .map_err(|_| {
                rusqlite::Error::FromSqlConversionFailure(
                    9,
                    rusqlite::types::Type::Text,
                    "Invalid recurrence rule in storage".into(),
                )
            })?,
    };

    Ok(CalendarEvent {
        id: row.get(0)?,
        title: row.get(1)?,
        description: row.get(2)?,
        start_at: row.get(3)?,
        end_at: row.get(4)?,
        all_day: row.get::<_, i64>(5)? != 0,
        location: row.get(6)?,
        label: row.get(7)?,
        category,
        recurrence,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

pub fn list_events(
    conn: &Connection,
    filter: Option<CalendarEventFilter>,
) -> AppResult<Vec<CalendarEvent>> {
    let mut clauses: Vec<String> = Vec::new();
    let mut bind_values: Vec<Value> = Vec::new();

    if let Some(f) = filter {
        if let Some(from) = f.from {
            let from_iso = parse_and_normalize_timestamp(ENTITY, "filter.from", &from)?;
            clauses.push("end_at >= ?".to_string());
            bind_values.push(Value::Text(from_iso));
        }
        if let Some(to) = f.to {
            let to_iso = parse_and_normalize_timestamp(ENTITY, "filter.to", &to)?;
            clauses.push("start_at <= ?".to_string());
            bind_values.push(Value::Text(to_iso));
        }
        if let Some(search) = f.search {
            let trimmed = search.trim().to_lowercase();
            if !trimmed.is_empty() {
                let pattern = escape_like_pattern(&trimmed);
                clauses.push(
                    "(LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(description) LIKE ? ESCAPE '\\' \
                     OR LOWER(COALESCE(location, '')) LIKE ? ESCAPE '\\' \
                     OR LOWER(COALESCE(label, '')) LIKE ? ESCAPE '\\')"
                        .to_string(),
                );
                for _ in 0..4 {
                    bind_values.push(Value::Text(pattern.clone()));
                }
            }
        }
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let sql = format!(
        "SELECT id, title, description, start_at, end_at, all_day, location, label, category, recurrence_json, created_at, updated_at \
         FROM calendar_events {where_sql} \
         ORDER BY start_at ASC, id ASC"
    );

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let rows = stmt
        .query_map(params_from_iter(bind_values), read_event_row)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut events = Vec::new();
    for row in rows {
        events.push(row.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }
    Ok(events)
}

pub fn get_event(conn: &Connection, id: &str) -> AppResult<Option<CalendarEvent>> {
    conn.query_row(
        "SELECT id, title, description, start_at, end_at, all_day, location, label, category, recurrence_json, created_at, updated_at \
         FROM calendar_events WHERE id = ?1",
        params![id],
        read_event_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn create_event(
    conn: &mut Connection,
    input: CreateCalendarEventInput,
) -> AppResult<CalendarEvent> {
    let title = require_non_empty(ENTITY, "title", &input.title, MAX_TITLE_CHARS)?;
    let description = normalize_text_limit(
        ENTITY,
        "description",
        input.description.as_deref().unwrap_or(""),
        MAX_CONTENT_CHARS,
    )?;
    let start_at = parse_and_normalize_timestamp(ENTITY, "startAt", &input.start_at)?;
    let end_at = parse_and_normalize_timestamp(ENTITY, "endAt", &input.end_at)?;
    assert_date_range(ENTITY, &start_at, &end_at)?;

    let all_day = input.all_day.unwrap_or(false);
    let location = normalize_optional_trimmed(
        ENTITY,
        "location",
        input.location.flatten(),
        MAX_SHORT_TEXT_CHARS,
    )?;
    let label =
        normalize_optional_trimmed(ENTITY, "label", input.label.flatten(), MAX_SHORT_TEXT_CHARS)?;
    let category = input.category.unwrap_or(CalendarEventCategory::Work);
    let recurrence = validate_recurrence(ENTITY, input.recurrence.flatten())?;
    let recurrence_json = serialize_recurrence(&recurrence)?;
    let timestamp = now_utc_iso();
    let id = new_id("event");

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.execute(
        r#"
        INSERT INTO calendar_events
            (id, title, description, start_at, end_at, all_day, location, label, category, recurrence_json, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        "#,
        params![
            id,
            title,
            description,
            start_at,
            end_at,
            if all_day { 1_i64 } else { 0_i64 },
            location,
            label,
            category.as_str(),
            recurrence_json,
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_event(conn, &id)?.ok_or_else(|| AppError::storage("Failed to read back created event."))
}

pub fn update_event(
    conn: &mut Connection,
    id: &str,
    input: UpdateCalendarEventInput,
) -> AppResult<CalendarEvent> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let existing = get_event(&tx, id)?.ok_or_else(|| AppError::not_found(ENTITY, id))?;

    let title = match input.title {
        Some(raw) => require_non_empty(ENTITY, "title", &raw, MAX_TITLE_CHARS)?,
        None => existing.title,
    };
    let description = match input.description {
        Some(raw) => normalize_text_limit(ENTITY, "description", &raw, MAX_CONTENT_CHARS)?,
        None => existing.description,
    };
    let start_at = match input.start_at {
        Some(raw) => parse_and_normalize_timestamp(ENTITY, "startAt", &raw)?,
        None => existing.start_at,
    };
    let end_at = match input.end_at {
        Some(raw) => parse_and_normalize_timestamp(ENTITY, "endAt", &raw)?,
        None => existing.end_at,
    };
    assert_date_range(ENTITY, &start_at, &end_at)?;

    let all_day = input.all_day.unwrap_or(existing.all_day);
    let location = match input.location {
        None => existing.location,
        Some(val) => normalize_optional_trimmed(ENTITY, "location", val, MAX_SHORT_TEXT_CHARS)?,
    };
    let label = match input.label {
        None => existing.label,
        Some(val) => normalize_optional_trimmed(ENTITY, "label", val, MAX_SHORT_TEXT_CHARS)?,
    };
    let category = input.category.unwrap_or(existing.category);
    let recurrence = match input.recurrence {
        None => existing.recurrence,
        Some(val) => validate_recurrence(ENTITY, val)?,
    };
    let recurrence_json = serialize_recurrence(&recurrence)?;
    let timestamp = now_utc_iso();

    tx.execute(
        r#"
        UPDATE calendar_events
        SET title = ?1, description = ?2, start_at = ?3, end_at = ?4, all_day = ?5,
            location = ?6, label = ?7, category = ?8, recurrence_json = ?9, updated_at = ?10
        WHERE id = ?11
        "#,
        params![
            title,
            description,
            start_at,
            end_at,
            if all_day { 1_i64 } else { 0_i64 },
            location,
            label,
            category.as_str(),
            recurrence_json,
            timestamp,
            id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_event(conn, id)?.ok_or_else(|| AppError::storage("Failed to read back updated event."))
}

pub fn delete_event(conn: &mut Connection, id: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let affected = tx
        .execute("DELETE FROM calendar_events WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    if affected == 0 {
        return Err(AppError::not_found(ENTITY, id));
    }
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))
}
