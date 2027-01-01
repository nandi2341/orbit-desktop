use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::validation::{now_utc_iso, require_non_empty};

const ENTITY: &str = "DesktopCustomizationSettings";
const MAX_SECTION_JSON_BYTES: usize = 16_384;
const MAX_DISPLAY_NAME_CHARS: usize = 64;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum CursorPackId {
    #[default]
    OrbitalGlass,
    Singularity,
    Aurora,
    MinimalOrbit,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum CursorStateId {
    #[default]
    Default,
    Link,
    Text,
    Busy,
    Working,
    Precision,
    Move,
    Horizontal,
    Vertical,
    Diagonal,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum CursorPreviewBg {
    #[default]
    Dark,
    Light,
    Contrast,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum SingularityPresetId {
    #[default]
    Standard,
    Quiet,
    DeepSpace,
    AuroraCore,
    MinimalHorizon,
    Custom,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum SingularityActivityState {
    #[default]
    Idle,
    FocusActive,
    MusicPlaying,
    TaskCompleted,
    NotificationAvailable,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DesktopCustomizationResetSection {
    Cursor,
    Singularity,
    General,
    Notifications,
    All,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CursorConfig {
    pub pack: CursorPackId,
    pub preview_state: CursorStateId,
    pub preview_background: CursorPreviewBg,
    pub preview_zoomed: bool,
    pub size: u8,
    pub accent_color: String,
    pub transparency: u8,
    pub glow_intensity: u8,
    pub animation_intensity: u8,
    pub reduce_motion: bool,
    pub reduce_transparency: bool,
    pub high_visibility: bool,
}

impl Default for CursorConfig {
    fn default() -> Self {
        Self {
            pack: CursorPackId::OrbitalGlass,
            preview_state: CursorStateId::Default,
            preview_background: CursorPreviewBg::Dark,
            preview_zoomed: false,
            size: 32,
            accent_color: "#7597D8".to_string(),
            transparency: 15,
            glow_intensity: 45,
            animation_intensity: 60,
            reduce_motion: false,
            reduce_transparency: false,
            high_visibility: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SingularityConfig {
    pub preset: SingularityPresetId,
    pub activity_awareness: bool,
    pub preview_activity_state: SingularityActivityState,
    pub desktop_position: u8,
    pub drag_to_move: bool,
    pub always_on_top: bool,
    pub show_companion: bool,
    pub size: u16,
    pub accretion_disk_intensity: u8,
    pub animation_speed: u8,
    pub glow_intensity: u8,
    pub visual_effects: u8,
    pub transparency: u8,
    pub enable_interaction: bool,
    pub cursor_proximity: bool,
    pub click_response: bool,
    pub eco_mode: bool,
    pub pause_animation: bool,
}

impl Default for SingularityConfig {
    fn default() -> Self {
        Self {
            preset: SingularityPresetId::Standard,
            activity_awareness: true,
            preview_activity_state: SingularityActivityState::Idle,
            desktop_position: 8,
            drag_to_move: true,
            always_on_top: false,
            show_companion: false,
            size: 160,
            accretion_disk_intensity: 75,
            animation_speed: 50,
            glow_intensity: 60,
            visual_effects: 70,
            transparency: 10,
            enable_interaction: true,
            cursor_proximity: true,
            click_response: true,
            eco_mode: false,
            pause_animation: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GeneralPreferencesConfig {
    pub display_name: String,
    pub workspace_label: String,
    pub show_orbit_bar: bool,
    pub focus_widget: bool,
    pub music_widget: bool,
}

impl Default for GeneralPreferencesConfig {
    fn default() -> Self {
        Self {
            display_name: "Nandi".to_string(),
            workspace_label: "Personal workspace".to_string(),
            show_orbit_bar: true,
            focus_widget: false,
            music_widget: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NotificationsPreferencesConfig {
    pub unread_indicator: bool,
    pub upcoming_events: bool,
    pub daily_habits: bool,
}

impl Default for NotificationsPreferencesConfig {
    fn default() -> Self {
        Self {
            unread_indicator: true,
            upcoming_events: true,
            daily_habits: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct DesktopCustomizationSettings {
    pub cursor: CursorConfig,
    pub singularity: SingularityConfig,
    pub general: GeneralPreferencesConfig,
    pub notifications: NotificationsPreferencesConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopCustomizationSettingsRecord {
    pub cursor: CursorConfig,
    pub singularity: SingularityConfig,
    pub general: GeneralPreferencesConfig,
    pub notifications: NotificationsPreferencesConfig,
    pub updated_at: String,
    pub always_on_top_supported: bool,
}

fn validate_hex_color(field: &str, raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    let bytes = trimmed.as_bytes();
    let valid_len = bytes.len() == 4 || bytes.len() == 7;
    if !valid_len || bytes[0] != b'#' || !bytes[1..].iter().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::validation(
            ENTITY,
            field,
            "Color must be a valid hex value (#RGB or #RRGGBB).",
        ));
    }
    if bytes.len() == 4 {
        let mut chars = trimmed.chars().skip(1);
        let r = chars.next().unwrap();
        let g = chars.next().unwrap();
        let b = chars.next().unwrap();
        Ok(format!("#{r}{r}{g}{g}{b}{b}").to_ascii_uppercase())
    } else {
        Ok(trimmed.to_ascii_uppercase())
    }
}

fn validate_percent(field: &str, value: u8) -> AppResult<()> {
    if value > 100 {
        return Err(AppError::validation(
            ENTITY,
            field,
            "Percentage must be between 0 and 100.",
        ));
    }
    Ok(())
}

fn serialize_bounded<T: Serialize>(field: &str, value: &T) -> AppResult<String> {
    let json = serde_json::to_string(value)
        .map_err(|_| AppError::validation(ENTITY, field, "Invalid JSON payload."))?;
    if json.len() > MAX_SECTION_JSON_BYTES {
        return Err(AppError::validation(
            ENTITY,
            field,
            "Configuration section payload is too large.",
        ));
    }
    Ok(json)
}

pub fn validate_and_normalize_settings(
    mut settings: DesktopCustomizationSettings,
) -> AppResult<DesktopCustomizationSettings> {
    // Cursor validation
    if !(16..=48).contains(&settings.cursor.size) {
        return Err(AppError::validation(
            ENTITY,
            "cursor.size",
            "Cursor size must be between 16 and 48 px.",
        ));
    }
    settings.cursor.accent_color =
        validate_hex_color("cursor.accentColor", &settings.cursor.accent_color)?;
    validate_percent("cursor.transparency", settings.cursor.transparency)?;
    validate_percent("cursor.glowIntensity", settings.cursor.glow_intensity)?;
    validate_percent(
        "cursor.animationIntensity",
        settings.cursor.animation_intensity,
    )?;

    // Singularity validation
    if !(80..=280).contains(&settings.singularity.size) {
        return Err(AppError::validation(
            ENTITY,
            "singularity.size",
            "Singularity size must be between 80 and 280 px.",
        ));
    }
    if settings.singularity.desktop_position > 8 {
        return Err(AppError::validation(
            ENTITY,
            "singularity.desktopPosition",
            "Desktop position must be a grid index between 0 and 8.",
        ));
    }
    validate_percent(
        "singularity.accretionDiskIntensity",
        settings.singularity.accretion_disk_intensity,
    )?;
    validate_percent(
        "singularity.animationSpeed",
        settings.singularity.animation_speed,
    )?;
    validate_percent(
        "singularity.glowIntensity",
        settings.singularity.glow_intensity,
    )?;
    validate_percent(
        "singularity.visualEffects",
        settings.singularity.visual_effects,
    )?;
    validate_percent(
        "singularity.transparency",
        settings.singularity.transparency,
    )?;

    // General preferences validation
    settings.general.display_name = require_non_empty(
        ENTITY,
        "general.displayName",
        &settings.general.display_name,
        MAX_DISPLAY_NAME_CHARS,
    )?;
    settings.general.workspace_label = require_non_empty(
        ENTITY,
        "general.workspaceLabel",
        &settings.general.workspace_label,
        MAX_DISPLAY_NAME_CHARS,
    )?;

    Ok(settings)
}

fn parse_or_default<T: for<'de> Deserialize<'de> + Default>(raw: &str) -> T {
    serde_json::from_str::<T>(raw).unwrap_or_default()
}

pub fn get_desktop_customization_settings(
    conn: &Connection,
) -> AppResult<DesktopCustomizationSettingsRecord> {
    let row: Option<(String, String, String, String, String)> = conn
        .query_row(
            r#"
            SELECT
                cursor_config_json,
                singularity_config_json,
                general_config_json,
                notifications_config_json,
                updated_at
            FROM desktop_customization_settings
            WHERE id = 1
            "#,
            [],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                ))
            },
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    match row {
        Some((cursor_json, singularity_json, general_json, notifications_json, updated_at)) => {
            let parsed = DesktopCustomizationSettings {
                cursor: parse_or_default(&cursor_json),
                singularity: parse_or_default(&singularity_json),
                general: parse_or_default(&general_json),
                notifications: parse_or_default(&notifications_json),
            };
            let normalized = validate_and_normalize_settings(parsed).unwrap_or_default();
            Ok(DesktopCustomizationSettingsRecord {
                cursor: normalized.cursor,
                singularity: normalized.singularity,
                general: normalized.general,
                notifications: normalized.notifications,
                updated_at,
                always_on_top_supported: false,
            })
        }
        None => {
            let defaults = DesktopCustomizationSettings::default();
            Ok(DesktopCustomizationSettingsRecord {
                cursor: defaults.cursor,
                singularity: defaults.singularity,
                general: defaults.general,
                notifications: defaults.notifications,
                updated_at: String::new(),
                always_on_top_supported: false,
            })
        }
    }
}

pub fn update_desktop_customization_settings(
    conn: &mut Connection,
    settings: DesktopCustomizationSettings,
) -> AppResult<DesktopCustomizationSettingsRecord> {
    let normalized = validate_and_normalize_settings(settings)?;
    let cursor_json = serialize_bounded("cursor", &normalized.cursor)?;
    let singularity_json = serialize_bounded("singularity", &normalized.singularity)?;
    let general_json = serialize_bounded("general", &normalized.general)?;
    let notifications_json = serialize_bounded("notifications", &normalized.notifications)?;
    let updated_at = now_utc_iso();

    conn.execute(
        r#"
        INSERT INTO desktop_customization_settings (
            id,
            cursor_config_json,
            singularity_config_json,
            general_config_json,
            notifications_config_json,
            updated_at
        )
        VALUES (1, ?1, ?2, ?3, ?4, ?5)
        ON CONFLICT(id) DO UPDATE SET
            cursor_config_json = excluded.cursor_config_json,
            singularity_config_json = excluded.singularity_config_json,
            general_config_json = excluded.general_config_json,
            notifications_config_json = excluded.notifications_config_json,
            updated_at = excluded.updated_at
        "#,
        params![
            cursor_json,
            singularity_json,
            general_json,
            notifications_json,
            updated_at
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    Ok(DesktopCustomizationSettingsRecord {
        cursor: normalized.cursor,
        singularity: normalized.singularity,
        general: normalized.general,
        notifications: normalized.notifications,
        updated_at,
        always_on_top_supported: false,
    })
}

pub fn reset_desktop_customization_settings(
    conn: &mut Connection,
    section: DesktopCustomizationResetSection,
) -> AppResult<DesktopCustomizationSettingsRecord> {
    let current = get_desktop_customization_settings(conn)?;
    let mut next = DesktopCustomizationSettings {
        cursor: current.cursor,
        singularity: current.singularity,
        general: current.general,
        notifications: current.notifications,
    };

    match section {
        DesktopCustomizationResetSection::Cursor => {
            next.cursor = CursorConfig::default();
        }
        DesktopCustomizationResetSection::Singularity => {
            next.singularity = SingularityConfig::default();
        }
        DesktopCustomizationResetSection::General => {
            next.general = GeneralPreferencesConfig::default();
        }
        DesktopCustomizationResetSection::Notifications => {
            next.notifications = NotificationsPreferencesConfig::default();
        }
        DesktopCustomizationResetSection::All => {
            next = DesktopCustomizationSettings::default();
        }
    }

    update_desktop_customization_settings(conn, next)
}
