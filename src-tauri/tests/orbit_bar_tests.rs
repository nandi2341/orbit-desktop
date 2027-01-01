use std::fs;
use std::path::PathBuf;

use orbit_lib::db::orbit_bar::{
    self, OrbitBarAutoCollapse, OrbitBarConfig, OrbitBarExpandOn, OrbitBarModuleEntry,
    OrbitBarModuleId, OrbitBarModuleMode, OrbitBarPositionAnchor, OrbitBarPreset, OrbitBarSize,
};
use orbit_lib::db::{migrations, Database};
use uuid::Uuid;

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let path = std::env::temp_dir().join(format!("orbit-bar-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }

    fn db_path(&self) -> PathBuf {
        self.path.join("orbit.db")
    }
}

impl Drop for TempDbDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[test]
fn v12_upgrades_to_v13_with_backup_and_strict_orbit_bar_settings_table() {
    let dir = TempDbDir::new("v12-to-v13");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open db");
        db.with_conn_mut(|conn| {
            conn.execute_batch(
                r#"
                DROP TABLE IF EXISTS orbit_bar_settings;
                DELETE FROM schema_migrations WHERE version >= 13;
                PRAGMA user_version = 12;
                "#,
            )
            .unwrap();
            Ok(())
        })
        .unwrap();
    }

    let upgraded = Database::open_at(&db_path).expect("upgrade v12 -> v14");
    assert_eq!(migrations::LATEST_SCHEMA_VERSION, 14);
    assert_eq!(upgraded.health().schema_version, Some(14));

    let backups: Vec<String> = fs::read_dir(dir.path.join("backups"))
        .unwrap()
        .filter_map(|e| e.ok().and_then(|e| e.file_name().into_string().ok()))
        .collect();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with("orbit-pre-migration-v12-to-v14-")),
        "expected v12->v14 backup, got {backups:?}"
    );

    upgraded
        .with_conn_mut(|conn| {
            let table_sql: String = conn
                .query_row(
                    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orbit_bar_settings'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(
                table_sql.contains("STRICT"),
                "orbit_bar_settings must be STRICT"
            );

            // Idempotent re-run of migrations.
            let v = migrations::run_migrations(conn)?;
            assert_eq!(v, 14);
            Ok(())
        })
        .unwrap();
}

#[test]
fn orbit_bar_settings_falls_back_to_default_when_row_is_missing() {
    let db = Database::open_in_memory().expect("open in-memory db");
    db.with_conn(|conn| {
        let record = orbit_bar::get_orbit_bar_settings(conn)?;
        assert_eq!(record.config, OrbitBarConfig::default());
        assert_eq!(record.config.active_preset, OrbitBarPreset::Custom);
        assert_eq!(record.config.appearance.bar_size, OrbitBarSize::Default);
        assert_eq!(
            record.config.position.anchor,
            OrbitBarPositionAnchor::TopCenter
        );
        assert_eq!(record.config.position.vertical_offset, 9);
        assert_eq!(record.config.modules.len(), 8);
        assert!(record.updated_at.is_empty());
        assert!(!record.always_on_top_supported);
        Ok(())
    })
    .unwrap();
}

#[test]
fn orbit_bar_settings_validates_ranges_hex_and_module_uniqueness() {
    let db = Database::open_in_memory().expect("open in-memory db");
    db.with_conn_mut(|conn| {
        // Invalid hex accent color.
        let mut bad_accent = OrbitBarConfig::default();
        bad_accent.appearance.accent_color = Some("not-a-hex".to_string());
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_accent).is_err());

        // Invalid hex background tint.
        let mut bad_tint = OrbitBarConfig::default();
        bad_tint.appearance.background_tint = Some("#12345".to_string());
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_tint).is_err());

        // Out-of-range transparency.
        let mut bad_transparency = OrbitBarConfig::default();
        bad_transparency.appearance.transparency = 101;
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_transparency).is_err());

        // Out-of-range blur intensity.
        let mut bad_blur = OrbitBarConfig::default();
        bad_blur.appearance.blur_intensity = 41;
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_blur).is_err());

        // Out-of-range border radius.
        let mut bad_radius = OrbitBarConfig::default();
        bad_radius.appearance.border_radius = 45;
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_radius).is_err());

        // Out-of-range shadow intensity.
        let mut bad_shadow = OrbitBarConfig::default();
        bad_shadow.appearance.shadow_intensity = 105;
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_shadow).is_err());

        // Out-of-range horizontal offset.
        let mut bad_h_offset = OrbitBarConfig::default();
        bad_h_offset.position.horizontal_offset = -450;
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_h_offset).is_err());

        // Out-of-range vertical offset.
        let mut bad_v_offset = OrbitBarConfig::default();
        bad_v_offset.position.vertical_offset = 250;
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_v_offset).is_err());

        // Empty theme override.
        let mut bad_theme = OrbitBarConfig::default();
        bad_theme.appearance.theme_override = "   ".to_string();
        assert!(orbit_bar::update_orbit_bar_settings(conn, bad_theme).is_err());

        // Missing module entry.
        let mut missing_mod = OrbitBarConfig::default();
        missing_mod.modules.pop();
        assert!(orbit_bar::update_orbit_bar_settings(conn, missing_mod).is_err());

        // Duplicate module entry.
        let mut dup_mod = OrbitBarConfig::default();
        dup_mod.modules[7] = OrbitBarModuleEntry {
            id: OrbitBarModuleId::Focus,
            enabled: true,
            mode: OrbitBarModuleMode::Compact,
        };
        assert!(orbit_bar::update_orbit_bar_settings(conn, dup_mod).is_err());

        Ok(())
    })
    .unwrap();
}

#[test]
fn orbit_bar_settings_persists_across_reopen_normalizes_hex_and_resets() {
    let dir = TempDbDir::new("persist-reset");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open db");
        db.with_conn_mut(|conn| {
            let mut cfg = OrbitBarConfig::default();
            cfg.active_preset = OrbitBarPreset::Media;
            cfg.appearance.bar_size = OrbitBarSize::Expanded;
            cfg.appearance.theme_override = "aurora".to_string();
            cfg.appearance.accent_color = Some("#3af".to_string());
            cfg.appearance.background_tint = Some("#101a2a".to_string());
            cfg.appearance.transparency = 18;
            cfg.appearance.glass_intensity = 62;
            cfg.appearance.blur_intensity = 30;
            cfg.appearance.border_radius = 16;
            cfg.appearance.shadow_intensity = 55;
            cfg.appearance.show_border = false;
            cfg.position.anchor = OrbitBarPositionAnchor::TopRight;
            cfg.position.horizontal_offset = -24;
            cfg.position.vertical_offset = 14;
            cfg.position.adaptive_positioning = true;
            cfg.position.always_on_top = true;
            cfg.behavior.expand_on = OrbitBarExpandOn::Hover;
            cfg.behavior.auto_collapse_after = OrbitBarAutoCollapse::TenSeconds;
            cfg.behavior.collapse_on_escape = false;
            cfg.behavior.compact_visual_mode = true;
            cfg.integration.notifications_show_indicator = true;
            cfg.integration.calendar_next_event = true;

            let saved = orbit_bar::update_orbit_bar_settings(conn, cfg)?;
            assert_eq!(saved.config.appearance.accent_color.as_deref(), Some("#33AAFF"));
            assert_eq!(
                saved.config.appearance.background_tint.as_deref(),
                Some("#101A2A")
            );
            assert!(!saved.updated_at.is_empty());
            Ok(())
        })
        .unwrap();
    }

    let reopened = Database::open_at(&db_path).expect("reopen db");
    reopened
        .with_conn_mut(|conn| {
            let loaded = orbit_bar::get_orbit_bar_settings(conn)?;
            assert_eq!(loaded.config.active_preset, OrbitBarPreset::Media);
            assert_eq!(loaded.config.appearance.bar_size, OrbitBarSize::Expanded);
            assert_eq!(loaded.config.appearance.theme_override, "aurora");
            assert_eq!(
                loaded.config.appearance.accent_color.as_deref(),
                Some("#33AAFF")
            );
            assert_eq!(loaded.config.position.anchor, OrbitBarPositionAnchor::TopRight);
            assert_eq!(loaded.config.position.horizontal_offset, -24);
            assert_eq!(loaded.config.position.vertical_offset, 14);
            assert!(loaded.config.position.adaptive_positioning);
            assert!(loaded.config.position.always_on_top);
            assert_eq!(loaded.config.behavior.expand_on, OrbitBarExpandOn::Hover);
            assert_eq!(
                loaded.config.behavior.auto_collapse_after,
                OrbitBarAutoCollapse::TenSeconds
            );
            assert!(!loaded.config.behavior.collapse_on_escape);
            assert!(loaded.config.behavior.compact_visual_mode);
            assert!(loaded.config.integration.notifications_show_indicator);
            assert!(loaded.config.integration.calendar_next_event);

            let reset = orbit_bar::reset_orbit_bar_settings(conn)?;
            assert_eq!(reset.config, OrbitBarConfig::default());
            assert!(!reset.updated_at.is_empty());
            Ok(())
        })
        .unwrap();
}
