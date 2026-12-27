use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::error::{AppError, AppResult};
use crate::models::{ThemeDefinition, ThemeMode};
use crate::validation::{now_utc_iso, require_non_empty, MAX_NAME_CHARS};

const ENTITY: &str = "ThemeDefinition";

fn read_theme_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ThemeDefinition> {
    let mode_raw: String = row.get(2)?;
    let mode = ThemeMode::from_db(&mode_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            2,
            rusqlite::types::Type::Text,
            "Invalid theme mode in storage".into(),
        )
    })?;
    let tokens_raw: String = row.get(4)?;
    let tokens = serde_json::from_str::<Value>(&tokens_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            4,
            rusqlite::types::Type::Text,
            "Invalid theme tokens JSON in storage".into(),
        )
    })?;

    Ok(ThemeDefinition {
        id: row.get(0)?,
        name: row.get(1)?,
        mode,
        built_in: row.get::<_, i64>(3)? != 0,
        tokens,
    })
}

pub fn list_themes(conn: &Connection) -> AppResult<Vec<ThemeDefinition>> {
    let mut stmt = conn
        .prepare("SELECT id, name, mode, built_in, tokens_json FROM themes ORDER BY name COLLATE NOCASE ASC")
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let rows = stmt
        .query_map([], read_theme_row)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }
    Ok(items)
}

pub fn get_theme(conn: &Connection, id: &str) -> AppResult<Option<ThemeDefinition>> {
    conn.query_row(
        "SELECT id, name, mode, built_in, tokens_json FROM themes WHERE id = ?1",
        params![id],
        read_theme_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn save_theme(conn: &mut Connection, theme: ThemeDefinition) -> AppResult<ThemeDefinition> {
    let id = require_non_empty(ENTITY, "id", &theme.id, MAX_NAME_CHARS)?;
    let name = require_non_empty(ENTITY, "name", &theme.name, MAX_NAME_CHARS)?;
    if !theme.tokens.is_object() {
        return Err(AppError::validation(
            ENTITY,
            "tokens",
            "Theme tokens must be a JSON object.",
        ));
    }
    let tokens_json = serde_json::to_string(&theme.tokens)
        .map_err(|_| AppError::validation(ENTITY, "tokens", "Invalid theme tokens."))?;
    let timestamp = now_utc_iso();

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let existing = get_theme(&tx, &id)?;
    if let Some(ref record) = existing {
        if record.built_in {
            return Err(AppError::conflict(
                ENTITY,
                format!("Built-in theme \"{id}\" cannot be overwritten."),
                Some(id),
            ));
        }
        tx.execute(
            "UPDATE themes SET name = ?1, mode = ?2, tokens_json = ?3, updated_at = ?4 WHERE id = ?5",
            params![name, theme.mode.as_str(), tokens_json, timestamp, id],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    } else {
        tx.execute(
            r#"
            INSERT INTO themes (id, name, mode, built_in, tokens_json, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            "#,
            params![
                id,
                name,
                theme.mode.as_str(),
                if theme.built_in { 1_i64 } else { 0_i64 },
                tokens_json,
                timestamp,
                timestamp
            ],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_theme(conn, &id)?.ok_or_else(|| AppError::storage("Failed to read back saved theme."))
}

pub fn delete_theme(conn: &mut Connection, id: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let existing = get_theme(&tx, id)?.ok_or_else(|| AppError::not_found(ENTITY, id))?;
    if existing.built_in {
        return Err(AppError::conflict(
            ENTITY,
            format!("Built-in theme \"{id}\" cannot be deleted."),
            Some(id.to_string()),
        ));
    }

    tx.execute("DELETE FROM themes WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))
}
