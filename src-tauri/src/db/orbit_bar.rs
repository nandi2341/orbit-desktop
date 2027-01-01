use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::validation::{now_utc_iso, require_non_empty, MAX_NAME_CHARS};

const ENTITY: &str = "OrbitBarSettings";
const MAX_CONFIG_JSON_BYTES: usize = 32_768;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum OrbitBarPreset {
    Minimal,
    Productivity,
    Media,
    Full,
    #[default]
    Custom,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum OrbitBarSize {
    Compact,
    #[default]
    Default,
    Expanded,
    Custom,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum OrbitBarPositionAnchor {
    TopLeft,
    #[default]
    TopCenter,
    TopRight,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum OrbitBarModuleId {
    Logo,
    Focus,
    Music,
    Datetime,
    Tasks,
    Calendar,
    Notifications,
    System,
}

impl OrbitBarModuleId {
    pub const ALL: [OrbitBarModuleId; 8] = [
        Self::Logo,
        Self::Focus,
        Self::Music,
        Self::Datetime,
        Self::Tasks,
        Self::Calendar,
        Self::Notifications,
        Self::System,
    ];
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum OrbitBarModuleMode {
    #[default]
    Detailed,
    Compact,
    ExpandedOnly,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum OrbitBarExpandOn {
    #[default]
    Click,
    Hover,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
pub enum OrbitBarAutoCollapse {
    #[default]
    #[serde(rename = "never")]
    Never,
    #[serde(rename = "5s")]
    FiveSeconds,
    #[serde(rename = "10s")]
    TenSeconds,
    #[serde(rename = "30s")]
    ThirtySeconds,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum OrbitBarAnimationSpeed {
    Fast,
    #[default]
    Default,
    Slow,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum OrbitBarNotificationVisibility {
    #[default]
    Always,
    UnreadOnly,
    ExpandedOnly,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrbitBarAppearanceConfig {
    pub bar_size: OrbitBarSize,
    pub theme_override: String,
    pub accent_color: Option<String>,
    pub transparency: u8,
    pub glass_intensity: u8,
    pub blur_intensity: u8,
    pub border_radius: u8,
    pub shadow_intensity: u8,
    pub background_tint: Option<String>,
    pub show_border: bool,
}

impl Default for OrbitBarAppearanceConfig {
    fn default() -> Self {
        Self {
            bar_size: OrbitBarSize::Default,
            theme_override: "follow-app".to_string(),
            accent_color: None,
            transparency: 7,
            glass_intensity: 44,
            blur_intensity: 24,
            border_radius: 24,
            shadow_intensity: 36,
            background_tint: None,
            show_border: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrbitBarPositionConfig {
    pub anchor: OrbitBarPositionAnchor,
    pub horizontal_offset: i32,
    pub vertical_offset: i32,
    pub adaptive_positioning: bool,
    pub always_on_top: bool,
}

impl Default for OrbitBarPositionConfig {
    fn default() -> Self {
        Self {
            anchor: OrbitBarPositionAnchor::TopCenter,
            horizontal_offset: 0,
            vertical_offset: 9,
            adaptive_positioning: false,
            always_on_top: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrbitBarModuleEntry {
    pub id: OrbitBarModuleId,
    pub enabled: bool,
    pub mode: OrbitBarModuleMode,
}

pub fn default_modules() -> Vec<OrbitBarModuleEntry> {
    vec![
        OrbitBarModuleEntry {
            id: OrbitBarModuleId::Logo,
            enabled: true,
            mode: OrbitBarModuleMode::Detailed,
        },
        OrbitBarModuleEntry {
            id: OrbitBarModuleId::Focus,
            enabled: true,
            mode: OrbitBarModuleMode::Detailed,
        },
        OrbitBarModuleEntry {
            id: OrbitBarModuleId::Music,
            enabled: true,
            mode: OrbitBarModuleMode::Detailed,
        },
        OrbitBarModuleEntry {
            id: OrbitBarModuleId::Datetime,
            enabled: true,
            mode: OrbitBarModuleMode::ExpandedOnly,
        },
        OrbitBarModuleEntry {
            id: OrbitBarModuleId::Tasks,
            enabled: true,
            mode: OrbitBarModuleMode::ExpandedOnly,
        },
        OrbitBarModuleEntry {
            id: OrbitBarModuleId::Calendar,
            enabled: false,
            mode: OrbitBarModuleMode::Detailed,
        },
        OrbitBarModuleEntry {
            id: OrbitBarModuleId::Notifications,
            enabled: false,
            mode: OrbitBarModuleMode::Detailed,
        },
        OrbitBarModuleEntry {
            id: OrbitBarModuleId::System,
            enabled: false,
            mode: OrbitBarModuleMode::Detailed,
        },
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrbitBarBehaviorConfig {
    pub expand_on: OrbitBarExpandOn,
    pub collapse_on_outside_click: bool,
    pub collapse_on_escape: bool,
    pub auto_collapse_after: OrbitBarAutoCollapse,
    pub keep_open_while_using_controls: bool,
    pub close_after_quick_action: bool,
    pub enable_transitions: bool,
    pub animation_speed: OrbitBarAnimationSpeed,
    pub pause_animations_when_idle: bool,
    pub pause_all_animations: bool,
    pub reduced_motion: bool,
    pub reduced_transparency: bool,
    pub compact_visual_mode: bool,
}

impl Default for OrbitBarBehaviorConfig {
    fn default() -> Self {
        Self {
            expand_on: OrbitBarExpandOn::Click,
            collapse_on_outside_click: true,
            collapse_on_escape: true,
            auto_collapse_after: OrbitBarAutoCollapse::Never,
            keep_open_while_using_controls: true,
            close_after_quick_action: true,
            enable_transitions: true,
            animation_speed: OrbitBarAnimationSpeed::Default,
            pause_animations_when_idle: true,
            pause_all_animations: false,
            reduced_motion: false,
            reduced_transparency: false,
            compact_visual_mode: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrbitBarIntegrationConfig {
    pub focus_show_timer: bool,
    pub focus_session_status: bool,
    pub focus_remaining_time: bool,
    pub focus_quick_access: bool,
    pub music_show_indicator: bool,
    pub music_current_track: bool,
    pub music_playback_state: bool,
    pub music_quick_controls: bool,
    pub tasks_today_summary: bool,
    pub tasks_open_from_summary: bool,
    pub calendar_next_event: bool,
    pub calendar_shortcut_access: bool,
    pub notifications_show_indicator: bool,
    pub notifications_visibility: OrbitBarNotificationVisibility,
    pub widgets_manage_active: bool,
    pub widgets_show_hide_all: bool,
    pub widgets_arrange_desktop: bool,
}

impl Default for OrbitBarIntegrationConfig {
    fn default() -> Self {
        Self {
            focus_show_timer: true,
            focus_session_status: true,
            focus_remaining_time: true,
            focus_quick_access: true,
            music_show_indicator: true,
            music_current_track: true,
            music_playback_state: true,
            music_quick_controls: true,
            tasks_today_summary: true,
            tasks_open_from_summary: true,
            calendar_next_event: false,
            calendar_shortcut_access: true,
            notifications_show_indicator: false,
            notifications_visibility: OrbitBarNotificationVisibility::Always,
            widgets_manage_active: true,
            widgets_show_hide_all: true,
            widgets_arrange_desktop: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrbitBarConfig {
    pub active_preset: OrbitBarPreset,
    pub appearance: OrbitBarAppearanceConfig,
    pub position: OrbitBarPositionConfig,
    pub modules: Vec<OrbitBarModuleEntry>,
    pub behavior: OrbitBarBehaviorConfig,
    pub integration: OrbitBarIntegrationConfig,
}

impl Default for OrbitBarConfig {
    fn default() -> Self {
        Self {
            active_preset: OrbitBarPreset::Custom,
            appearance: OrbitBarAppearanceConfig::default(),
            position: OrbitBarPositionConfig::default(),
            modules: default_modules(),
            behavior: OrbitBarBehaviorConfig::default(),
            integration: OrbitBarIntegrationConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrbitBarSettingsRecord {
    pub config: OrbitBarConfig,
    pub updated_at: String,
    pub always_on_top_supported: bool,
}

fn validate_optional_hex(field: &str, raw: Option<String>) -> AppResult<Option<String>> {
    let Some(value) = raw else {
        return Ok(None);
    };
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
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
        Ok(Some(format!("#{r}{r}{g}{g}{b}{b}").to_ascii_uppercase()))
    } else {
        Ok(Some(trimmed.to_ascii_uppercase()))
    }
}

pub fn validate_and_normalize_config(mut config: OrbitBarConfig) -> AppResult<OrbitBarConfig> {
    config.appearance.theme_override = require_non_empty(
        ENTITY,
        "appearance.themeOverride",
        &config.appearance.theme_override,
        MAX_NAME_CHARS,
    )?;
    config.appearance.accent_color =
        validate_optional_hex("appearance.accentColor", config.appearance.accent_color)?;
    config.appearance.background_tint = validate_optional_hex(
        "appearance.backgroundTint",
        config.appearance.background_tint,
    )?;

    if config.appearance.transparency > 100 {
        return Err(AppError::validation(
            ENTITY,
            "appearance.transparency",
            "Transparency must be between 0 and 100.",
        ));
    }
    if config.appearance.glass_intensity > 100 {
        return Err(AppError::validation(
            ENTITY,
            "appearance.glassIntensity",
            "Glass intensity must be between 0 and 100.",
        ));
    }
    if config.appearance.blur_intensity > 40 {
        return Err(AppError::validation(
            ENTITY,
            "appearance.blurIntensity",
            "Blur intensity must be between 0 and 40.",
        ));
    }
    if config.appearance.border_radius > 40 {
        return Err(AppError::validation(
            ENTITY,
            "appearance.borderRadius",
            "Border radius must be between 0 and 40.",
        ));
    }
    if config.appearance.shadow_intensity > 100 {
        return Err(AppError::validation(
            ENTITY,
            "appearance.shadowIntensity",
            "Shadow intensity must be between 0 and 100.",
        ));
    }

    if !(-400..=400).contains(&config.position.horizontal_offset) {
        return Err(AppError::validation(
            ENTITY,
            "position.horizontalOffset",
            "Horizontal offset must be between -400 and 400.",
        ));
    }
    if !(0..=200).contains(&config.position.vertical_offset) {
        return Err(AppError::validation(
            ENTITY,
            "position.verticalOffset",
            "Vertical offset must be between 0 and 200.",
        ));
    }

    if config.modules.len() != OrbitBarModuleId::ALL.len() {
        return Err(AppError::validation(
            ENTITY,
            "modules",
            "Modules list must include all 8 Orbit Bar modules exactly once.",
        ));
    }
    let mut seen = std::collections::HashSet::with_capacity(OrbitBarModuleId::ALL.len());
    for entry in &config.modules {
        if !seen.insert(entry.id) {
            return Err(AppError::validation(
                ENTITY,
                "modules",
                "Duplicate module ID detected in modules list.",
            ));
        }
    }
    for required in OrbitBarModuleId::ALL {
        if !seen.contains(&required) {
            return Err(AppError::validation(
                ENTITY,
                "modules",
                "Modules list is missing a required Orbit Bar module.",
            ));
        }
    }

    let serialized = serde_json::to_string(&config)
        .map_err(|_| AppError::validation(ENTITY, "config", "Invalid Orbit Bar config JSON."))?;
    if serialized.len() > MAX_CONFIG_JSON_BYTES {
        return Err(AppError::validation(
            ENTITY,
            "config",
            "Orbit Bar configuration payload is too large.",
        ));
    }

    Ok(config)
}

pub fn get_orbit_bar_settings(conn: &Connection) -> AppResult<OrbitBarSettingsRecord> {
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT config_json, updated_at FROM orbit_bar_settings WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    match row {
        Some((raw_json, updated_at)) => {
            let config = serde_json::from_str::<OrbitBarConfig>(&raw_json).map_err(|_| {
                AppError::storage("Stored Orbit Bar settings JSON could not be parsed.")
            })?;
            let normalized = validate_and_normalize_config(config)?;
            Ok(OrbitBarSettingsRecord {
                config: normalized,
                updated_at,
                always_on_top_supported: false,
            })
        }
        None => Ok(OrbitBarSettingsRecord {
            config: OrbitBarConfig::default(),
            updated_at: String::new(),
            always_on_top_supported: false,
        }),
    }
}

pub fn update_orbit_bar_settings(
    conn: &mut Connection,
    config: OrbitBarConfig,
) -> AppResult<OrbitBarSettingsRecord> {
    let normalized = validate_and_normalize_config(config)?;
    let config_json = serde_json::to_string(&normalized)
        .map_err(|_| AppError::validation(ENTITY, "config", "Invalid Orbit Bar config JSON."))?;
    let updated_at = now_utc_iso();

    conn.execute(
        r#"
        INSERT INTO orbit_bar_settings (id, config_json, updated_at)
        VALUES (1, ?1, ?2)
        ON CONFLICT(id) DO UPDATE SET
            config_json = excluded.config_json,
            updated_at = excluded.updated_at
        "#,
        params![config_json, updated_at],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    Ok(OrbitBarSettingsRecord {
        config: normalized,
        updated_at,
        always_on_top_supported: false,
    })
}

pub fn reset_orbit_bar_settings(conn: &mut Connection) -> AppResult<OrbitBarSettingsRecord> {
    update_orbit_bar_settings(conn, OrbitBarConfig::default())
}
