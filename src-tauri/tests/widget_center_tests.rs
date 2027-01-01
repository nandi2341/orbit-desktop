use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

use orbit_lib::db::widget_center::{
    self, WidgetCenterConfig, WidgetCenterResetSection, WidgetId, WidgetLayoutProfile,
    WidgetLayoutSlot, WidgetPlacement, WidgetSize, WidgetStyleOverride, WidgetVisualStyle,
};
use orbit_lib::db::{migrations, Database};

static COUNTER: AtomicU64 = AtomicU64::new(0);

struct TempDbDir(PathBuf);

impl TempDbDir {
    fn new(label: &str) -> Self {
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "orbit-widget-center-test-{label}-{}-{id}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp test dir");
        Self(dir)
    }

    fn db_path(&self) -> PathBuf {
        self.0.join("orbit.db")
    }

    fn backup_names(&self) -> Vec<String> {
        let backup_dir = self.0.join("backups");
        let Ok(entries) = fs::read_dir(backup_dir) else {
            return Vec::new();
        };
        entries
            .filter_map(|entry| entry.ok())
            .filter_map(|entry| entry.file_name().into_string().ok())
            .collect()
    }
}

impl Drop for TempDbDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn v14_upgrades_to_v15_with_backup_and_strict_widget_center_table() {
    let dir = TempDbDir::new("v14-to-v15");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open latest db");
        db.with_conn_mut(|conn| {
            conn.execute_batch(
                r#"
                DROP TABLE IF EXISTS widget_center_settings;
                DELETE FROM schema_migrations WHERE version >= 15;
                PRAGMA user_version = 14;
                "#,
            )
            .expect("downgrade fixture to v14");
            Ok(())
        })
        .expect("prepare v14 fixture");
    }

    let upgraded = Database::open_at(&db_path).expect("upgrade v14 -> v15");
    assert_eq!(migrations::LATEST_SCHEMA_VERSION, 15);
    assert_eq!(upgraded.health().schema_version, Some(15));

    let backups = dir.backup_names();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with("orbit-pre-migration-v14-to-v15-")),
        "expected v14->v15 backup, got {backups:?}"
    );

    upgraded
        .with_conn(|conn| {
            let strict_table: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'widget_center_settings' AND sql LIKE '%STRICT%'",
                    [],
                    |r| r.get(0),
                )
                .expect("check strict table");
            assert_eq!(strict_table, 1);
            let v: i64 = conn
                .query_row("SELECT MAX(version) FROM schema_migrations", [], |r| r.get(0))
                .expect("check max version");
            assert_eq!(v, 15);
            Ok(())
        })
        .expect("verify v15 schema");
}

#[test]
fn get_widget_center_settings_falls_back_to_defaults_when_empty() {
    let db = Database::open_in_memory().expect("open memory db");
    let record = db
        .with_conn(widget_center::get_widget_center_settings)
        .expect("get defaults");

    assert_eq!(record.config.active_widgets.len(), 5);
    assert_eq!(
        record.config.active_widgets.iter().filter(|w| w.visible).count(),
        4
    );
    assert_eq!(
        record.config.active_widgets.iter().filter(|w| !w.visible).count(),
        1
    );
    assert_eq!(record.config.layouts.len(), 4);
    assert_eq!(record.config.active_layout_id, "productivity-workspace");
    assert!(!record.always_on_top_supported);
    assert!(!record.start_with_windows_supported);
    assert!(!record.click_through_supported);
}

#[test]
fn update_validates_ranges_hex_duplicates_and_layout_limits() {
    let db = Database::open_in_memory().expect("open memory db");

    // Invalid opacity (> 100)
    let mut bad_opacity = WidgetCenterConfig::default();
    bad_opacity.appearance.opacity = 120;
    let err = db
        .with_conn_mut(|conn| widget_center::update_widget_center_settings(conn, bad_opacity))
        .expect_err("reject opacity > 100");
    assert_eq!(err.code.as_str(), "VALIDATION_ERROR");

    // Invalid border radius (> 32)
    let mut bad_radius = WidgetCenterConfig::default();
    bad_radius.appearance.border_radius = 40;
    let err = db
        .with_conn_mut(|conn| widget_center::update_widget_center_settings(conn, bad_radius))
        .expect_err("reject borderRadius > 32");
    assert_eq!(err.code.as_str(), "VALIDATION_ERROR");

    // Invalid hex color
    let mut bad_hex = WidgetCenterConfig::default();
    bad_hex.appearance.accent_color = Some("not-a-hex".to_string());
    let err = db
        .with_conn_mut(|conn| widget_center::update_widget_center_settings(conn, bad_hex))
        .expect_err("reject invalid hex");
    assert_eq!(err.code.as_str(), "VALIDATION_ERROR");

    // Duplicate active widget ID
    let mut dup_widget = WidgetCenterConfig::default();
    dup_widget.active_widgets.push(WidgetPlacement {
        id: WidgetId::ClockDate,
        visible: true,
        size: WidgetSize::Small,
        x: 10.0,
        y: 10.0,
        custom_style: None,
    });
    let err = db
        .with_conn_mut(|conn| widget_center::update_widget_center_settings(conn, dup_widget))
        .expect_err("reject duplicate widget");
    assert_eq!(err.code.as_str(), "VALIDATION_ERROR");

    // Out-of-range coordinate
    let mut bad_coord = WidgetCenterConfig::default();
    bad_coord.active_widgets[0].x = 150.0;
    let err = db
        .with_conn_mut(|conn| widget_center::update_widget_center_settings(conn, bad_coord))
        .expect_err("reject coord > 100");
    assert_eq!(err.code.as_str(), "VALIDATION_ERROR");

    // Layout name too long (> 48 chars)
    let mut bad_layout_name = WidgetCenterConfig::default();
    bad_layout_name.layouts.push(WidgetLayoutProfile {
        id: "too-long".to_string(),
        name: "A".repeat(60),
        built_in: false,
        slots: vec![WidgetLayoutSlot {
            id: WidgetId::Notes,
            visible: true,
            size: WidgetSize::Medium,
            x: 10.0,
            y: 10.0,
        }],
    });
    let err = db
        .with_conn_mut(|conn| widget_center::update_widget_center_settings(conn, bad_layout_name))
        .expect_err("reject layout name > 48");
    assert_eq!(err.code.as_str(), "VALIDATION_ERROR");
}

#[test]
fn update_and_section_resets_persist_correctly() {
    let db = Database::open_in_memory().expect("open memory db");

    let mut cfg = WidgetCenterConfig::default();
    cfg.appearance.visual_style = WidgetVisualStyle::Solid;
    cfg.appearance.opacity = 82;
    cfg.appearance.accent_color = Some("#abc".to_string());
    cfg.appearance.border_radius = 24;
    cfg.behavior.eco_mode = true;
    cfg.behavior.start_with_windows = true;
    cfg.active_widgets[0].x = 22.44;
    cfg.active_widgets[0].y = 33.66;
    cfg.active_widgets[0].size = WidgetSize::Large;
    cfg.active_widgets[0].custom_style = Some(WidgetStyleOverride {
        opacity: Some(60),
        ..WidgetStyleOverride::default()
    });

    let saved = db
        .with_conn_mut(|conn| widget_center::update_widget_center_settings(conn, cfg))
        .expect("save config");
    assert_eq!(saved.config.appearance.accent_color.as_deref(), Some("#AABBCC"));
    assert_eq!(saved.config.active_widgets[0].x, 22.4);
    assert_eq!(saved.config.active_widgets[0].y, 33.7);
    assert!(saved.config.behavior.eco_mode);
    assert!(!saved.updated_at.is_empty());

    // Reset appearance only: positions & behavior remain intact.
    let after_appearance = db
        .with_conn_mut(|conn| {
            widget_center::reset_widget_center_settings(conn, WidgetCenterResetSection::Appearance)
        })
        .expect("reset appearance");
    assert_eq!(
        after_appearance.config.appearance.visual_style,
        WidgetVisualStyle::Glass
    );
    assert_eq!(after_appearance.config.appearance.accent_color, None);
    assert!(after_appearance.config.active_widgets[0].custom_style.is_none());
    assert_eq!(after_appearance.config.active_widgets[0].x, 22.4);
    assert!(after_appearance.config.behavior.eco_mode);

    // Reset positions only: widget coords/sizes reset, behavior preserved.
    let after_positions = db
        .with_conn_mut(|conn| {
            widget_center::reset_widget_center_settings(conn, WidgetCenterResetSection::Positions)
        })
        .expect("reset positions");
    assert_eq!(after_positions.config.active_widgets[0].x, 4.0);
    assert_eq!(after_positions.config.active_widgets[0].y, 6.0);
    assert_eq!(after_positions.config.active_widgets[0].size, WidgetSize::Medium);
    assert!(after_positions.config.behavior.eco_mode);

    // Reset all: restores factory defaults.
    let after_all = db
        .with_conn_mut(|conn| {
            widget_center::reset_widget_center_settings(conn, WidgetCenterResetSection::All)
        })
        .expect("reset all");
    assert_eq!(after_all.config, WidgetCenterConfig::default());
}
