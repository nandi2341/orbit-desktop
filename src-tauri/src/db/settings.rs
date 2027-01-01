use rusqlite::{params, Connection};

use crate::error::{AppError, AppResult};
use crate::models::{AppSettings, ThemeMode, UpdateAppSettingsInput};
use crate::validation::{now_utc_iso, require_non_empty, MAX_NAME_CHARS};

const ENTITY: &str = "AppSettings";

pub fn get_settings(conn: &Connection) -> AppResult<AppSettings> {
    conn.query_row(
        "SELECT theme_mode, active_theme_id, sidebar_collapsed, reduced_motion_override, updated_at \
         FROM app_settings WHERE id = 1",
        [],
        |row| {
            let mode_raw: String = row.get(0)?;
            let mode = match mode_raw.as_str() {
                "system" => ThemeMode::Dark,
                other => ThemeMode::from_db(other).map_err(|_| {
                    rusqlite::Error::FromSqlConversionFailure(
                        0,
                        rusqlite::types::Type::Text,
                        "Invalid theme mode in storage".into(),
                    )
                })?,
            };
            let reduced: Option<i64> = row.get(3)?;
            Ok(AppSettings {
                theme_mode: mode,
                active_theme_id: row.get(1)?,
                sidebar_collapsed: row.get::<_, i64>(2)? != 0,
                reduced_motion_override: reduced.map(|v| v != 0),
                updated_at: row.get(4)?,
            })
        },
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn update_settings(
    conn: &mut Connection,
    input: UpdateAppSettingsInput,
) -> AppResult<AppSettings> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let existing = get_settings(&tx)?;
    let theme_mode = input.theme_mode.unwrap_or(existing.theme_mode);
    let active_theme_id = match input.active_theme_id {
        Some(raw) => require_non_empty(ENTITY, "activeThemeId", &raw, MAX_NAME_CHARS)?,
        None => existing.active_theme_id,
    };
    let sidebar_collapsed = input
        .sidebar_collapsed
        .unwrap_or(existing.sidebar_collapsed);
    let reduced_motion_override = match input.reduced_motion_override {
        None => existing.reduced_motion_override,
        Some(val) => val,
    };
    let timestamp = now_utc_iso();

    tx.execute(
        r#"
        UPDATE app_settings
        SET theme_mode = ?1, active_theme_id = ?2, sidebar_collapsed = ?3,
            reduced_motion_override = ?4, updated_at = ?5
        WHERE id = 1
        "#,
        params![
            theme_mode.as_str(),
            active_theme_id,
            if sidebar_collapsed { 1_i64 } else { 0_i64 },
            reduced_motion_override.map(|v| if v { 1_i64 } else { 0_i64 }),
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_settings(conn)
}
