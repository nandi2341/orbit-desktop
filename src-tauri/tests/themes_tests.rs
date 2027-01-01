use std::fs;
use std::path::PathBuf;

use orbit_lib::db::focus;
use orbit_lib::db::themes::{
    self, AppearanceThemeMode, SaveCustomThemeInput, UpdateAppearanceSettingsInput,
};
use orbit_lib::db::{migrations, Database};
use orbit_lib::models::ThemeMode;
use rusqlite::params;
use serde_json::json;
use uuid::Uuid;

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let path = std::env::temp_dir().join(format!("orbit-themes-{label}-{}", Uuid::new_v4()));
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
fn v11_upgrades_to_v12_with_backup_strict_custom_themes_and_preserves_focus_goal() {
    let dir = TempDbDir::new("v11-to-v12");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open db");
        db.with_conn_mut(|conn| {
            // Simulate a v11 database with a customized focus daily goal.
            conn.execute_batch(
                r#"
                DROP INDEX IF EXISTS idx_custom_themes_updated_at;
                DROP TABLE IF EXISTS custom_themes;
                CREATE TABLE app_settings_v11 (
                    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
                    theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light')),
                    active_theme_id TEXT NOT NULL DEFAULT 'orbit-dark' CHECK (length(trim(active_theme_id)) > 0),
                    sidebar_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (sidebar_collapsed IN (0, 1)),
                    reduced_motion_override INTEGER NULL CHECK (reduced_motion_override IS NULL OR reduced_motion_override IN (0, 1)),
                    focus_daily_goal_minutes INTEGER NOT NULL DEFAULT 240 CHECK (focus_daily_goal_minutes BETWEEN 15 AND 720),
                    updated_at TEXT NOT NULL
                ) STRICT;
                INSERT INTO app_settings_v11 (
                    id, theme_mode, active_theme_id, sidebar_collapsed,
                    reduced_motion_override, focus_daily_goal_minutes, updated_at
                )
                VALUES (1, 'light', 'orbit-light', 1, 1, 180, '2027-01-01T00:00:00.000Z');
                DROP TABLE app_settings;
                ALTER TABLE app_settings_v11 RENAME TO app_settings;
                DELETE FROM schema_migrations WHERE version >= 12;
                PRAGMA user_version = 11;
                "#,
            )
            .unwrap();
            Ok(())
        })
        .unwrap();
    }

    let upgraded = Database::open_at(&db_path).expect("upgrade v11 -> v13");
    assert_eq!(migrations::LATEST_SCHEMA_VERSION, 13);
    assert_eq!(upgraded.health().schema_version, Some(13));

    let backups: Vec<String> = fs::read_dir(dir.path.join("backups"))
        .unwrap()
        .filter_map(|e| e.ok().and_then(|e| e.file_name().into_string().ok()))
        .collect();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with("orbit-pre-migration-v11-to-v13-")),
        "expected v11->v13 backup, got {backups:?}"
    );

    upgraded
        .with_conn_mut(|conn| {
            let table_sql: String = conn
                .query_row(
                    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'custom_themes'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(table_sql.contains("STRICT"), "custom_themes must be STRICT");

            // Focus daily goal from v11 must survive app_settings rebuild.
            assert_eq!(focus::get_focus_daily_goal(conn)?, 180);

            // Appearance defaults are populated cleanly.
            let appearance = themes::get_appearance_settings(conn)?;
            assert_eq!(appearance.theme_mode, AppearanceThemeMode::Light);
            assert_eq!(appearance.active_theme_id, "orbit-light");
            assert!(appearance.accent_color_override.is_none());
            assert_eq!(appearance.token_overrides, json!({}));
            assert!(appearance.mountain_backdrop);
            assert!(!appearance.reduce_transparency);
            assert!(!appearance.reduce_motion);

            let v = migrations::run_migrations(conn)?;
            assert_eq!(v, 13);
            Ok(())
        })
        .unwrap();
}

#[test]
fn appearance_settings_supports_system_mode_overrides_and_toggles() {
    let dir = TempDbDir::new("appearance-persist");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open db");
        db.with_conn_mut(|conn| {
            let defaults = themes::get_appearance_settings(conn)?;
            assert_eq!(defaults.theme_mode, AppearanceThemeMode::Dark);
            assert_eq!(defaults.active_theme_id, "orbit-dark");
            assert!(defaults.mountain_backdrop);
            assert!(!defaults.reduce_transparency);
            assert!(!defaults.reduce_motion);

            // Invalid accent color must fail validation.
            assert!(themes::update_appearance_settings(
                conn,
                UpdateAppearanceSettingsInput {
                    accent_color_override: Some(Some("not-a-hex".to_string())),
                    ..Default::default()
                }
            )
            .is_err());

            // Invalid token override key must fail validation.
            assert!(themes::update_appearance_settings(
                conn,
                UpdateAppearanceSettingsInput {
                    token_overrides: Some(json!({ "color-bg": "#000000" })),
                    ..Default::default()
                }
            )
            .is_err());

            let updated = themes::update_appearance_settings(
                conn,
                UpdateAppearanceSettingsInput {
                    theme_mode: Some(AppearanceThemeMode::System),
                    active_theme_id: Some("aurora".to_string()),
                    accent_color_override: Some(Some("#3ecfb2".to_string())),
                    token_overrides: Some(json!({ "--color-bg": "#071315" })),
                    mountain_backdrop: Some(false),
                    reduce_transparency: Some(true),
                    reduce_motion: Some(true),
                },
            )?;

            assert_eq!(updated.theme_mode, AppearanceThemeMode::System);
            assert_eq!(updated.active_theme_id, "aurora");
            assert_eq!(updated.accent_color_override.as_deref(), Some("#3ECFB2"));
            assert_eq!(updated.token_overrides, json!({ "--color-bg": "#071315" }));
            assert!(!updated.mountain_backdrop);
            assert!(updated.reduce_transparency);
            assert!(updated.reduce_motion);
            Ok(())
        })
        .unwrap();
    }

    // Reopen to confirm persistence across restart.
    let reopened = Database::open_at(&db_path).expect("reopen db");
    reopened
        .with_conn(|conn| {
            let loaded = themes::get_appearance_settings(conn)?;
            assert_eq!(loaded.theme_mode, AppearanceThemeMode::System);
            assert_eq!(loaded.active_theme_id, "aurora");
            assert_eq!(loaded.accent_color_override.as_deref(), Some("#3ECFB2"));
            assert!(!loaded.mountain_backdrop);
            assert!(loaded.reduce_transparency);
            assert!(loaded.reduce_motion);

            // Legacy settings_get must not crash when theme_mode is 'system'.
            let legacy = orbit_lib::db::settings::get_settings(conn)?;
            assert_eq!(legacy.active_theme_id, "aurora");
            Ok(())
        })
        .unwrap();
}

#[test]
fn custom_themes_crud_and_validation() {
    let db = Database::open_in_memory().expect("open in-memory db");

    db.with_conn_mut(|conn| {
        assert!(themes::list_custom_themes(conn)?.is_empty());

        // Validation errors.
        assert!(themes::save_custom_theme(
            conn,
            SaveCustomThemeInput {
                id: None,
                name: "   ".to_string(),
                base_mode: ThemeMode::Dark,
                base_preset_id: "orbit-dark".to_string(),
                accent_color: "#7597D8".to_string(),
                token_overrides: json!({}),
            }
        )
        .is_err());

        assert!(themes::save_custom_theme(
            conn,
            SaveCustomThemeInput {
                id: None,
                name: "Bad Accent".to_string(),
                base_mode: ThemeMode::Dark,
                base_preset_id: "orbit-dark".to_string(),
                accent_color: "blue".to_string(),
                token_overrides: json!({}),
            }
        )
        .is_err());

        let created = themes::save_custom_theme(
            conn,
            SaveCustomThemeInput {
                id: None,
                name: "Nordic Slate".to_string(),
                base_mode: ThemeMode::Dark,
                base_preset_id: "deep-space".to_string(),
                accent_color: "#8ab".to_string(),
                token_overrides: json!({
                    "--color-bg": "#0A101C",
                    "--color-surface": "#121B2B"
                }),
            },
        )?;
        assert_eq!(created.name, "Nordic Slate");
        assert_eq!(created.accent_color, "#88AABB");
        assert_eq!(created.base_preset_id, "deep-space");

        let updated = themes::save_custom_theme(
            conn,
            SaveCustomThemeInput {
                id: Some(created.id.clone()),
                name: "Nordic Slate v2".to_string(),
                base_mode: ThemeMode::Dark,
                base_preset_id: "deep-space".to_string(),
                accent_color: "#91B6FF".to_string(),
                token_overrides: json!({ "--color-bg": "#080D17" }),
            },
        )?;
        assert_eq!(updated.id, created.id);
        assert_eq!(updated.name, "Nordic Slate v2");
        assert_eq!(updated.accent_color, "#91B6FF");

        let list = themes::list_custom_themes(conn)?;
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, created.id);

        assert!(themes::delete_custom_theme(conn, &created.id)?);
        assert!(!themes::delete_custom_theme(conn, &created.id)?);

        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM custom_themes WHERE id = ?1",
                params![created.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
        Ok(())
    })
    .unwrap();
}
