use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, AppResult};
use crate::models::{ThemeDefinition, ThemeMode};
use crate::validation::{new_id, now_utc_iso, require_non_empty, MAX_NAME_CHARS};

const ENTITY: &str = "ThemeDefinition";
const CUSTOM_THEME_ENTITY: &str = "CustomTheme";
const APPEARANCE_ENTITY: &str = "AppearanceSettings";
const MAX_OVERRIDES_JSON_BYTES: usize = 32_768;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AppearanceThemeMode {
    Dark,
    Light,
    System,
}

impl AppearanceThemeMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Dark => "dark",
            Self::Light => "light",
            Self::System => "system",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "dark" => Ok(Self::Dark),
            "light" => Ok(Self::Light),
            "system" => Ok(Self::System),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    pub theme_mode: AppearanceThemeMode,
    pub active_theme_id: String,
    pub accent_color_override: Option<String>,
    pub token_overrides: Value,
    pub mountain_backdrop: bool,
    pub reduce_transparency: bool,
    pub reduce_motion: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAppearanceSettingsInput {
    pub theme_mode: Option<AppearanceThemeMode>,
    pub active_theme_id: Option<String>,
    #[serde(default, deserialize_with = "crate::models::deserialize_double_option")]
    pub accent_color_override: Option<Option<String>>,
    pub token_overrides: Option<Value>,
    pub mountain_backdrop: Option<bool>,
    pub reduce_transparency: Option<bool>,
    pub reduce_motion: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomThemeRecord {
    pub id: String,
    pub name: String,
    pub base_mode: ThemeMode,
    pub base_preset_id: String,
    pub accent_color: String,
    pub token_overrides: Value,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCustomThemeInput {
    pub id: Option<String>,
    pub name: String,
    pub base_mode: ThemeMode,
    pub base_preset_id: String,
    pub accent_color: String,
    pub token_overrides: Value,
}

fn validate_hex_color(entity: &str, field: &str, raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    let valid_len = bytes.len() == 4 || bytes.len() == 7;
    if !valid_len || bytes[0] != b'#' || !bytes[1..].iter().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::validation(
            entity,
            field,
            "Color must be a valid hex value (#RGB or #RRGGBB).",
        ));
    }
    if bytes.len() == 4 {
        let r = trimmed.chars().nth(1).unwrap();
        let g = trimmed.chars().nth(2).unwrap();
        let b = trimmed.chars().nth(3).unwrap();
        Ok(format!("#{r}{r}{g}{g}{b}{b}").to_ascii_uppercase())
    } else {
        Ok(trimmed.to_ascii_uppercase())
    }
}

fn validate_token_overrides(entity: &str, overrides: &Value) -> AppResult<String> {
    let Some(obj) = overrides.as_object() else {
        return Err(AppError::validation(
            entity,
            "tokenOverrides",
            "Token overrides must be a JSON object.",
        ));
    };
    for (key, value) in obj {
        if !key.starts_with("--") || key.len() > 64 {
            return Err(AppError::validation(
                entity,
                "tokenOverrides",
                "Token override keys must be valid CSS custom property names.",
            ));
        }
        let Some(val_str) = value.as_str() else {
            return Err(AppError::validation(
                entity,
                "tokenOverrides",
                "Token override values must be strings.",
            ));
        };
        if val_str.trim().is_empty() || val_str.len() > 64 {
            return Err(AppError::validation(
                entity,
                "tokenOverrides",
                "Token override values must be non-empty color strings.",
            ));
        }
    }
    let serialized = serde_json::to_string(overrides)
        .map_err(|_| AppError::validation(entity, "tokenOverrides", "Invalid token overrides JSON."))?;
    if serialized.len() > MAX_OVERRIDES_JSON_BYTES {
        return Err(AppError::validation(
            entity,
            "tokenOverrides",
            "Token overrides payload is too large.",
        ));
    }
    Ok(serialized)
}

fn read_custom_theme_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CustomThemeRecord> {
    let mode_raw: String = row.get(2)?;
    let base_mode = ThemeMode::from_db(&mode_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            2,
            rusqlite::types::Type::Text,
            "Invalid base_mode in custom_themes".into(),
        )
    })?;
    let overrides_raw: String = row.get(5)?;
    let token_overrides = serde_json::from_str::<Value>(&overrides_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            5,
            rusqlite::types::Type::Text,
            "Invalid token_overrides_json in custom_themes".into(),
        )
    })?;
    Ok(CustomThemeRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        base_mode,
        base_preset_id: row.get(3)?,
        accent_color: row.get(4)?,
        token_overrides,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

pub fn get_appearance_settings(conn: &Connection) -> AppResult<AppearanceSettings> {
    conn.query_row(
        "SELECT theme_mode, active_theme_id, accent_color_override, token_overrides_json, \
                mountain_backdrop, reduce_transparency, reduce_motion, updated_at \
         FROM app_settings WHERE id = 1",
        [],
        |row| {
            let mode_raw: String = row.get(0)?;
            let theme_mode = AppearanceThemeMode::from_db(&mode_raw).map_err(|_| {
                rusqlite::Error::FromSqlConversionFailure(
                    0,
                    rusqlite::types::Type::Text,
                    "Invalid theme_mode in app_settings".into(),
                )
            })?;
            let overrides_raw: String = row.get(3)?;
            let token_overrides = serde_json::from_str::<Value>(&overrides_raw).map_err(|_| {
                rusqlite::Error::FromSqlConversionFailure(
                    3,
                    rusqlite::types::Type::Text,
                    "Invalid token_overrides_json in app_settings".into(),
                )
            })?;
            Ok(AppearanceSettings {
                theme_mode,
                active_theme_id: row.get(1)?,
                accent_color_override: row.get(2)?,
                token_overrides,
                mountain_backdrop: row.get::<_, i64>(4)? != 0,
                reduce_transparency: row.get::<_, i64>(5)? != 0,
                reduce_motion: row.get::<_, i64>(6)? != 0,
                updated_at: row.get(7)?,
            })
        },
    )
    .map_err(|err| AppError::from_sqlite(err, APPEARANCE_ENTITY))
}

pub fn update_appearance_settings(
    conn: &mut Connection,
    input: UpdateAppearanceSettingsInput,
) -> AppResult<AppearanceSettings> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, APPEARANCE_ENTITY))?;

    let existing = get_appearance_settings(&tx)?;
    let theme_mode = input.theme_mode.unwrap_or(existing.theme_mode);
    let active_theme_id = match input.active_theme_id {
        Some(raw) => require_non_empty(APPEARANCE_ENTITY, "activeThemeId", &raw, MAX_NAME_CHARS)?,
        None => existing.active_theme_id,
    };
    let accent_color_override = match input.accent_color_override {
        None => existing.accent_color_override,
        Some(None) => None,
        Some(Some(raw)) => Some(validate_hex_color(
            APPEARANCE_ENTITY,
            "accentColorOverride",
            &raw,
        )?),
    };
    let token_overrides_json = match input.token_overrides {
        Some(ref val) => validate_token_overrides(APPEARANCE_ENTITY, val)?,
        None => validate_token_overrides(APPEARANCE_ENTITY, &existing.token_overrides)?,
    };
    let mountain_backdrop = input
        .mountain_backdrop
        .unwrap_or(existing.mountain_backdrop);
    let reduce_transparency = input
        .reduce_transparency
        .unwrap_or(existing.reduce_transparency);
    let reduce_motion = input.reduce_motion.unwrap_or(existing.reduce_motion);
    let timestamp = now_utc_iso();

    tx.execute(
        r#"
        UPDATE app_settings
        SET theme_mode = ?1,
            active_theme_id = ?2,
            accent_color_override = ?3,
            token_overrides_json = ?4,
            mountain_backdrop = ?5,
            reduce_transparency = ?6,
            reduce_motion = ?7,
            updated_at = ?8
        WHERE id = 1
        "#,
        params![
            theme_mode.as_str(),
            active_theme_id,
            accent_color_override,
            token_overrides_json,
            if mountain_backdrop { 1_i64 } else { 0_i64 },
            if reduce_transparency { 1_i64 } else { 0_i64 },
            if reduce_motion { 1_i64 } else { 0_i64 },
            timestamp,
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, APPEARANCE_ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, APPEARANCE_ENTITY))?;

    get_appearance_settings(conn)
}

pub fn list_custom_themes(conn: &Connection) -> AppResult<Vec<CustomThemeRecord>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, base_mode, base_preset_id, accent_color, token_overrides_json, created_at, updated_at \
             FROM custom_themes ORDER BY updated_at DESC, name COLLATE NOCASE ASC",
        )
        .map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))?;
    let rows = stmt
        .query_map([], read_custom_theme_row)
        .map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))?);
    }
    Ok(items)
}

pub fn get_custom_theme(conn: &Connection, id: &str) -> AppResult<Option<CustomThemeRecord>> {
    conn.query_row(
        "SELECT id, name, base_mode, base_preset_id, accent_color, token_overrides_json, created_at, updated_at \
         FROM custom_themes WHERE id = ?1",
        params![id],
        read_custom_theme_row,
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))
}

pub fn save_custom_theme(
    conn: &mut Connection,
    input: SaveCustomThemeInput,
) -> AppResult<CustomThemeRecord> {
    let id = match input.id {
        Some(raw) if !raw.trim().is_empty() => {
            require_non_empty(CUSTOM_THEME_ENTITY, "id", &raw, MAX_NAME_CHARS)?
        }
        _ => new_id("custom"),
    };
    let name = require_non_empty(CUSTOM_THEME_ENTITY, "name", &input.name, MAX_NAME_CHARS)?;
    let base_preset_id = require_non_empty(
        CUSTOM_THEME_ENTITY,
        "basePresetId",
        &input.base_preset_id,
        MAX_NAME_CHARS,
    )?;
    let accent_color = validate_hex_color(CUSTOM_THEME_ENTITY, "accentColor", &input.accent_color)?;
    let token_overrides_json =
        validate_token_overrides(CUSTOM_THEME_ENTITY, &input.token_overrides)?;
    let timestamp = now_utc_iso();

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))?;

    let exists = get_custom_theme(&tx, &id)?.is_some();
    if exists {
        tx.execute(
            r#"
            UPDATE custom_themes
            SET name = ?1,
                base_mode = ?2,
                base_preset_id = ?3,
                accent_color = ?4,
                token_overrides_json = ?5,
                updated_at = ?6
            WHERE id = ?7
            "#,
            params![
                name,
                input.base_mode.as_str(),
                base_preset_id,
                accent_color,
                token_overrides_json,
                timestamp,
                id,
            ],
        )
        .map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))?;
    } else {
        tx.execute(
            r#"
            INSERT INTO custom_themes
                (id, name, base_mode, base_preset_id, accent_color, token_overrides_json, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            "#,
            params![
                id,
                name,
                input.base_mode.as_str(),
                base_preset_id,
                accent_color,
                token_overrides_json,
                timestamp,
                timestamp,
            ],
        )
        .map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))?;
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))?;

    get_custom_theme(conn, &id)?
        .ok_or_else(|| AppError::storage("Failed to read back saved custom theme."))
}

pub fn delete_custom_theme(conn: &mut Connection, id: &str) -> AppResult<bool> {
    let trimmed = require_non_empty(CUSTOM_THEME_ENTITY, "id", id, MAX_NAME_CHARS)?;
    let affected = conn
        .execute("DELETE FROM custom_themes WHERE id = ?1", params![trimmed])
        .map_err(|err| AppError::from_sqlite(err, CUSTOM_THEME_ENTITY))?;
    Ok(affected > 0)
}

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
