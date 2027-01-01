use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::validation::{now_utc_iso, require_non_empty};

const ENTITY: &str = "WidgetCenterSettings";
const MAX_CONFIG_JSON_BYTES: usize = 65_536;
const MAX_LAYOUTS: usize = 24;
const MAX_LAYOUT_ID_CHARS: usize = 64;
const MAX_LAYOUT_NAME_CHARS: usize = 48;
const MAX_APPEARANCE_SOURCE_CHARS: usize = 64;
const MAX_BORDER_RADIUS: u8 = 32;
const MAX_COORD_PERCENT: f64 = 100.0;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum WidgetId {
    ClockDate,
    Calendar,
    Notes,
    Tasks,
    MusicPlayer,
    FocusTimer,
    Habits,
    SystemMonitor,
    OrbitSingularity,
}

impl WidgetId {
    pub const ALL: [WidgetId; 9] = [
        Self::ClockDate,
        Self::Calendar,
        Self::Notes,
        Self::Tasks,
        Self::MusicPlayer,
        Self::FocusTimer,
        Self::Habits,
        Self::SystemMonitor,
        Self::OrbitSingularity,
    ];
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum WidgetVisualStyle {
    #[default]
    Glass,
    Solid,
    Minimal,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum WidgetSize {
    Small,
    #[default]
    Medium,
    Large,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum WidgetCenterResetSection {
    Appearance,
    Positions,
    All,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetAppearanceSettings {
    pub appearance_source: String,
    pub visual_style: WidgetVisualStyle,
    pub widget_size: WidgetSize,
    pub opacity: u8,
    pub glass_transparency: u8,
    pub background_intensity: u8,
    pub border_radius: u8,
    pub shadow_intensity: u8,
    pub accent_color: Option<String>,
    pub background_tint: Option<String>,
}

impl Default for WidgetAppearanceSettings {
    fn default() -> Self {
        Self {
            appearance_source: "theme-studio".to_string(),
            visual_style: WidgetVisualStyle::Glass,
            widget_size: WidgetSize::Medium,
            opacity: 100,
            glass_transparency: 25,
            background_intensity: 70,
            border_radius: 16,
            shadow_intensity: 35,
            accent_color: None,
            background_tint: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct WidgetStyleOverride {
    pub visual_style: Option<WidgetVisualStyle>,
    pub opacity: Option<u8>,
    pub glass_transparency: Option<u8>,
    pub background_intensity: Option<u8>,
    pub border_radius: Option<u8>,
    pub shadow_intensity: Option<u8>,
    pub accent_color: Option<String>,
    pub background_tint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetPlacement {
    pub id: WidgetId,
    pub visible: bool,
    pub size: WidgetSize,
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub custom_style: Option<WidgetStyleOverride>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetBehaviorSettings {
    pub show_widgets: bool,
    pub start_with_windows: bool,
    pub always_on_top: bool,
    pub lock_position: bool,
    pub remember_positions: bool,
    pub snap_to_edges: bool,
    pub hide_in_fullscreen: bool,
    pub click_through_mode: bool,
    pub pause_animations: bool,
    pub reduced_visual_effects: bool,
    pub eco_mode: bool,
    pub reduced_refresh_activity: bool,
}

impl Default for WidgetBehaviorSettings {
    fn default() -> Self {
        Self {
            show_widgets: true,
            start_with_windows: false,
            always_on_top: false,
            lock_position: false,
            remember_positions: true,
            snap_to_edges: true,
            hide_in_fullscreen: true,
            click_through_mode: false,
            pause_animations: false,
            reduced_visual_effects: false,
            eco_mode: false,
            reduced_refresh_activity: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetLayoutSlot {
    pub id: WidgetId,
    pub visible: bool,
    pub size: WidgetSize,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetLayoutProfile {
    pub id: String,
    pub name: String,
    pub built_in: bool,
    pub slots: Vec<WidgetLayoutSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetCenterConfig {
    pub appearance: WidgetAppearanceSettings,
    pub behavior: WidgetBehaviorSettings,
    pub active_widgets: Vec<WidgetPlacement>,
    pub active_layout_id: String,
    pub layouts: Vec<WidgetLayoutProfile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetCenterSettingsRecord {
    pub config: WidgetCenterConfig,
    pub updated_at: String,
    pub always_on_top_supported: bool,
    pub start_with_windows_supported: bool,
    pub click_through_supported: bool,
}

pub fn default_position_for_widget(id: WidgetId) -> (f64, f64) {
    match id {
        WidgetId::ClockDate => (4.0, 6.0),
        WidgetId::Calendar => (68.0, 6.0),
        WidgetId::Notes => (4.0, 68.0),
        WidgetId::Tasks => (68.0, 42.0),
        WidgetId::MusicPlayer => (4.0, 6.0),
        WidgetId::FocusTimer => (4.0, 42.0),
        WidgetId::Habits => (36.0, 52.0),
        WidgetId::SystemMonitor => (4.0, 6.0),
        WidgetId::OrbitSingularity => (68.0, 6.0),
    }
}

pub fn default_active_widgets() -> Vec<WidgetPlacement> {
    vec![
        WidgetPlacement {
            id: WidgetId::ClockDate,
            visible: true,
            size: WidgetSize::Medium,
            x: 4.0,
            y: 6.0,
            custom_style: None,
        },
        WidgetPlacement {
            id: WidgetId::Calendar,
            visible: true,
            size: WidgetSize::Medium,
            x: 68.0,
            y: 6.0,
            custom_style: None,
        },
        WidgetPlacement {
            id: WidgetId::Tasks,
            visible: true,
            size: WidgetSize::Medium,
            x: 68.0,
            y: 42.0,
            custom_style: None,
        },
        WidgetPlacement {
            id: WidgetId::FocusTimer,
            visible: true,
            size: WidgetSize::Medium,
            x: 4.0,
            y: 42.0,
            custom_style: None,
        },
        WidgetPlacement {
            id: WidgetId::Habits,
            visible: false,
            size: WidgetSize::Medium,
            x: 36.0,
            y: 52.0,
            custom_style: None,
        },
    ]
}

pub fn default_layout_profiles() -> Vec<WidgetLayoutProfile> {
    vec![
        WidgetLayoutProfile {
            id: "minimal-workspace".to_string(),
            name: "Minimal Workspace".to_string(),
            built_in: true,
            slots: vec![
                WidgetLayoutSlot {
                    id: WidgetId::ClockDate,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 4.0,
                    y: 6.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::OrbitSingularity,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 68.0,
                    y: 6.0,
                },
            ],
        },
        WidgetLayoutProfile {
            id: "productivity-workspace".to_string(),
            name: "Productivity Workspace".to_string(),
            built_in: true,
            slots: vec![
                WidgetLayoutSlot {
                    id: WidgetId::ClockDate,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 4.0,
                    y: 6.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::Calendar,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 68.0,
                    y: 6.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::Tasks,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 68.0,
                    y: 42.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::FocusTimer,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 4.0,
                    y: 42.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::Habits,
                    visible: false,
                    size: WidgetSize::Medium,
                    x: 36.0,
                    y: 52.0,
                },
            ],
        },
        WidgetLayoutProfile {
            id: "monitoring-workspace".to_string(),
            name: "Monitoring Workspace".to_string(),
            built_in: true,
            slots: vec![
                WidgetLayoutSlot {
                    id: WidgetId::SystemMonitor,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 4.0,
                    y: 6.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::ClockDate,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 68.0,
                    y: 6.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::Habits,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 68.0,
                    y: 42.0,
                },
            ],
        },
        WidgetLayoutProfile {
            id: "entertainment-workspace".to_string(),
            name: "Entertainment Workspace".to_string(),
            built_in: true,
            slots: vec![
                WidgetLayoutSlot {
                    id: WidgetId::MusicPlayer,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 4.0,
                    y: 6.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::OrbitSingularity,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 68.0,
                    y: 6.0,
                },
                WidgetLayoutSlot {
                    id: WidgetId::ClockDate,
                    visible: true,
                    size: WidgetSize::Medium,
                    x: 68.0,
                    y: 42.0,
                },
            ],
        },
    ]
}

impl Default for WidgetCenterConfig {
    fn default() -> Self {
        Self {
            appearance: WidgetAppearanceSettings::default(),
            behavior: WidgetBehaviorSettings::default(),
            active_widgets: default_active_widgets(),
            active_layout_id: "productivity-workspace".to_string(),
            layouts: default_layout_profiles(),
        }
    }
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

fn validate_percent(field: &str, value: u8) -> AppResult<()> {
    if value > 100 {
        return Err(AppError::validation(
            ENTITY,
            field,
            "Value must be between 0 and 100.",
        ));
    }
    Ok(())
}

fn validate_radius(field: &str, value: u8) -> AppResult<()> {
    if value > MAX_BORDER_RADIUS {
        return Err(AppError::validation(
            ENTITY,
            field,
            "Border radius must be between 0 and 32 px.",
        ));
    }
    Ok(())
}

fn validate_coord(field: &str, value: f64) -> AppResult<f64> {
    if !value.is_finite() || !(0.0..=MAX_COORD_PERCENT).contains(&value) {
        return Err(AppError::validation(
            ENTITY,
            field,
            "Widget coordinates must be finite values between 0 and 100.",
        ));
    }
    Ok((value * 10.0).round() / 10.0)
}

fn validate_style_override(
    prefix: &str,
    mut style: WidgetStyleOverride,
) -> AppResult<WidgetStyleOverride> {
    if let Some(v) = style.opacity {
        validate_percent(&format!("{prefix}.opacity"), v)?;
    }
    if let Some(v) = style.glass_transparency {
        validate_percent(&format!("{prefix}.glassTransparency"), v)?;
    }
    if let Some(v) = style.background_intensity {
        validate_percent(&format!("{prefix}.backgroundIntensity"), v)?;
    }
    if let Some(v) = style.border_radius {
        validate_radius(&format!("{prefix}.borderRadius"), v)?;
    }
    if let Some(v) = style.shadow_intensity {
        validate_percent(&format!("{prefix}.shadowIntensity"), v)?;
    }
    style.accent_color =
        validate_optional_hex(&format!("{prefix}.accentColor"), style.accent_color)?;
    style.background_tint =
        validate_optional_hex(&format!("{prefix}.backgroundTint"), style.background_tint)?;
    Ok(style)
}

pub fn validate_and_normalize_config(
    mut config: WidgetCenterConfig,
) -> AppResult<WidgetCenterConfig> {
    config.appearance.appearance_source = require_non_empty(
        ENTITY,
        "appearance.appearanceSource",
        &config.appearance.appearance_source,
        MAX_APPEARANCE_SOURCE_CHARS,
    )?;
    validate_percent("appearance.opacity", config.appearance.opacity)?;
    validate_percent(
        "appearance.glassTransparency",
        config.appearance.glass_transparency,
    )?;
    validate_percent(
        "appearance.backgroundIntensity",
        config.appearance.background_intensity,
    )?;
    validate_radius("appearance.borderRadius", config.appearance.border_radius)?;
    validate_percent(
        "appearance.shadowIntensity",
        config.appearance.shadow_intensity,
    )?;
    config.appearance.accent_color =
        validate_optional_hex("appearance.accentColor", config.appearance.accent_color)?;
    config.appearance.background_tint = validate_optional_hex(
        "appearance.backgroundTint",
        config.appearance.background_tint,
    )?;

    if config.active_widgets.len() > WidgetId::ALL.len() {
        return Err(AppError::validation(
            ENTITY,
            "activeWidgets",
            "Active widgets list cannot contain more than 9 widgets.",
        ));
    }
    let mut seen_active = HashSet::with_capacity(config.active_widgets.len());
    for (idx, widget) in config.active_widgets.iter_mut().enumerate() {
        if !seen_active.insert(widget.id) {
            return Err(AppError::validation(
                ENTITY,
                "activeWidgets",
                "Duplicate widget ID detected in active widgets stack.",
            ));
        }
        widget.x = validate_coord(&format!("activeWidgets[{idx}].x"), widget.x)?;
        widget.y = validate_coord(&format!("activeWidgets[{idx}].y"), widget.y)?;
        if let Some(style) = widget.custom_style.take() {
            widget.custom_style = Some(validate_style_override(
                &format!("activeWidgets[{idx}].customStyle"),
                style,
            )?);
        }
    }

    if config.layouts.len() > MAX_LAYOUTS {
        return Err(AppError::validation(
            ENTITY,
            "layouts",
            "Maximum of 24 layout profiles is allowed.",
        ));
    }
    if config.layouts.is_empty() {
        config.layouts = default_layout_profiles();
    }

    let mut seen_layouts = HashSet::with_capacity(config.layouts.len());
    for (idx, layout) in config.layouts.iter_mut().enumerate() {
        layout.id = require_non_empty(
            ENTITY,
            &format!("layouts[{idx}].id"),
            &layout.id,
            MAX_LAYOUT_ID_CHARS,
        )?;
        layout.name = require_non_empty(
            ENTITY,
            &format!("layouts[{idx}].name"),
            &layout.name,
            MAX_LAYOUT_NAME_CHARS,
        )?;
        if !seen_layouts.insert(layout.id.clone()) {
            return Err(AppError::validation(
                ENTITY,
                "layouts",
                "Duplicate layout profile ID detected.",
            ));
        }
        if layout.slots.len() > WidgetId::ALL.len() {
            return Err(AppError::validation(
                ENTITY,
                &format!("layouts[{idx}].slots"),
                "A layout profile cannot contain more than 9 widgets.",
            ));
        }
        let mut seen_slots = HashSet::with_capacity(layout.slots.len());
        for (s_idx, slot) in layout.slots.iter_mut().enumerate() {
            if !seen_slots.insert(slot.id) {
                return Err(AppError::validation(
                    ENTITY,
                    &format!("layouts[{idx}].slots"),
                    "Duplicate widget ID detected in layout profile.",
                ));
            }
            slot.x = validate_coord(&format!("layouts[{idx}].slots[{s_idx}].x"), slot.x)?;
            slot.y = validate_coord(&format!("layouts[{idx}].slots[{s_idx}].y"), slot.y)?;
        }
    }

    config.active_layout_id = require_non_empty(
        ENTITY,
        "activeLayoutId",
        &config.active_layout_id,
        MAX_LAYOUT_ID_CHARS,
    )?;
    if !seen_layouts.contains(&config.active_layout_id) {
        if let Some(first) = config.layouts.first() {
            config.active_layout_id = first.id.clone();
        }
    }

    let serialized = serde_json::to_string(&config)
        .map_err(|_| AppError::validation(ENTITY, "config", "Invalid Widget Center config JSON."))?;
    if serialized.len() > MAX_CONFIG_JSON_BYTES {
        return Err(AppError::validation(
            ENTITY,
            "config",
            "Widget Center configuration payload is too large.",
        ));
    }

    Ok(config)
}

fn build_record(config: WidgetCenterConfig, updated_at: String) -> WidgetCenterSettingsRecord {
    WidgetCenterSettingsRecord {
        config,
        updated_at,
        always_on_top_supported: false,
        start_with_windows_supported: false,
        click_through_supported: false,
    }
}

pub fn get_widget_center_settings(conn: &Connection) -> AppResult<WidgetCenterSettingsRecord> {
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT config_json, updated_at FROM widget_center_settings WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    match row {
        Some((raw_json, updated_at)) => {
            let parsed = serde_json::from_str::<WidgetCenterConfig>(&raw_json).ok();
            let normalized = parsed
                .and_then(|cfg| validate_and_normalize_config(cfg).ok())
                .unwrap_or_default();
            Ok(build_record(normalized, updated_at))
        }
        None => Ok(build_record(WidgetCenterConfig::default(), String::new())),
    }
}

pub fn update_widget_center_settings(
    conn: &mut Connection,
    config: WidgetCenterConfig,
) -> AppResult<WidgetCenterSettingsRecord> {
    let normalized = validate_and_normalize_config(config)?;
    let config_json = serde_json::to_string(&normalized)
        .map_err(|_| AppError::validation(ENTITY, "config", "Invalid Widget Center config JSON."))?;
    let updated_at = now_utc_iso();

    conn.execute(
        r#"
        INSERT INTO widget_center_settings (id, config_json, updated_at)
        VALUES (1, ?1, ?2)
        ON CONFLICT(id) DO UPDATE SET
            config_json = excluded.config_json,
            updated_at = excluded.updated_at
        "#,
        params![config_json, updated_at],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    Ok(build_record(normalized, updated_at))
}

pub fn reset_widget_center_settings(
    conn: &mut Connection,
    section: WidgetCenterResetSection,
) -> AppResult<WidgetCenterSettingsRecord> {
    let current = get_widget_center_settings(conn)?;
    let mut next = current.config;

    match section {
        WidgetCenterResetSection::Appearance => {
            next.appearance = WidgetAppearanceSettings::default();
            for widget in &mut next.active_widgets {
                widget.custom_style = None;
            }
        }
        WidgetCenterResetSection::Positions => {
            for widget in &mut next.active_widgets {
                let (x, y) = default_position_for_widget(widget.id);
                widget.x = x;
                widget.y = y;
                widget.size = WidgetSize::Medium;
            }
        }
        WidgetCenterResetSection::All => {
            next = WidgetCenterConfig::default();
        }
    }

    update_widget_center_settings(conn, next)
}
