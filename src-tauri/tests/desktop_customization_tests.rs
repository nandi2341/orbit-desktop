use std::fs;
use std::path::PathBuf;

use orbit_lib::db::desktop_customization::{
    self, CursorConfig, CursorPackId, CursorPreviewBg, CursorStateId,
    DesktopCustomizationResetSection, DesktopCustomizationSettings, GeneralPreferencesConfig,
    NotificationsPreferencesConfig, SingularityActivityState, SingularityConfig,
    SingularityPresetId,
};
use orbit_lib::db::{migrations, Database};
use uuid::Uuid;

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let path = std::env::temp_dir().join(format!(
            "orbit-desktop-custom-{label}-{}",
            Uuid::new_v4()
        ));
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
fn v13_upgrades_to_v14_with_backup_and_strict_desktop_customization_table() {
    let dir = TempDbDir::new("v13-to-v14");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open db");
        db.with_conn_mut(|conn| {
            conn.execute_batch(
                r#"
                DROP TABLE IF EXISTS desktop_customization_settings;
                DELETE FROM schema_migrations WHERE version >= 14;
                PRAGMA user_version = 13;
                "#,
            )
            .unwrap();
            Ok(())
        })
        .unwrap();
    }

    let upgraded = Database::open_at(&db_path).expect("upgrade v13 -> v14");
    assert_eq!(migrations::LATEST_SCHEMA_VERSION, 14);
    assert_eq!(upgraded.health().schema_version, Some(14));

    let backups: Vec<String> = fs::read_dir(dir.path.join("backups"))
        .unwrap()
        .filter_map(|e| e.ok().and_then(|e| e.file_name().into_string().ok()))
        .collect();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with("orbit-pre-migration-v13-to-v14-")),
        "expected v13->v14 backup, got {backups:?}"
    );

    upgraded
        .with_conn_mut(|conn| {
            let table_sql: String = conn
                .query_row(
                    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'desktop_customization_settings'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(
                table_sql.contains("STRICT"),
                "desktop_customization_settings must be STRICT"
            );

            // Idempotent re-run of migrations.
            let v = migrations::run_migrations(conn)?;
            assert_eq!(v, 14);
            Ok(())
        })
        .unwrap();
}

#[test]
fn desktop_customization_settings_falls_back_to_default_when_missing() {
    let db = Database::open_in_memory().expect("open in-memory db");
    db.with_conn(|conn| {
        let record = desktop_customization::get_desktop_customization_settings(conn)?;
        assert_eq!(record.cursor, CursorConfig::default());
        assert_eq!(record.singularity, SingularityConfig::default());
        assert_eq!(record.general, GeneralPreferencesConfig::default());
        assert_eq!(
            record.notifications,
            NotificationsPreferencesConfig::default()
        );
        assert!(record.updated_at.is_empty());
        assert!(!record.always_on_top_supported);
        Ok(())
    })
    .unwrap();
}

#[test]
fn desktop_customization_settings_validates_ranges_hex_and_names() {
    let db = Database::open_in_memory().expect("open in-memory db");
    db.with_conn_mut(|conn| {
        // Cursor size out of bounds (16..=48).
        let mut bad_cursor_small = DesktopCustomizationSettings::default();
        bad_cursor_small.cursor.size = 15;
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_cursor_small)
                .is_err()
        );

        let mut bad_cursor_large = DesktopCustomizationSettings::default();
        bad_cursor_large.cursor.size = 49;
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_cursor_large)
                .is_err()
        );

        // Invalid hex color.
        let mut bad_hex = DesktopCustomizationSettings::default();
        bad_hex.cursor.accent_color = "rgb(1,2,3)".to_string();
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_hex).is_err()
        );

        let mut bad_hex_len = DesktopCustomizationSettings::default();
        bad_hex_len.cursor.accent_color = "#12345".to_string();
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_hex_len)
                .is_err()
        );

        // Cursor percentage out of bounds.
        let mut bad_glow = DesktopCustomizationSettings::default();
        bad_glow.cursor.glow_intensity = 101;
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_glow).is_err()
        );

        // Singularity size out of bounds (80..=280).
        let mut bad_sing_small = DesktopCustomizationSettings::default();
        bad_sing_small.singularity.size = 79;
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_sing_small)
                .is_err()
        );

        let mut bad_sing_large = DesktopCustomizationSettings::default();
        bad_sing_large.singularity.size = 281;
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_sing_large)
                .is_err()
        );

        // Grid position out of bounds (0..=8).
        let mut bad_pos = DesktopCustomizationSettings::default();
        bad_pos.singularity.desktop_position = 9;
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_pos).is_err()
        );

        // Singularity percentage out of bounds.
        let mut bad_disk = DesktopCustomizationSettings::default();
        bad_disk.singularity.accretion_disk_intensity = 120;
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_disk).is_err()
        );

        // Empty general display name.
        let mut bad_name = DesktopCustomizationSettings::default();
        bad_name.general.display_name = "   ".to_string();
        assert!(
            desktop_customization::update_desktop_customization_settings(conn, bad_name).is_err()
        );

        Ok(())
    })
    .unwrap();
}

#[test]
fn desktop_customization_settings_persists_across_reopen_and_resets_per_section() {
    let dir = TempDbDir::new("persist-reset");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open db");
        db.with_conn_mut(|conn| {
            let mut settings = DesktopCustomizationSettings::default();
            settings.cursor.pack = CursorPackId::Aurora;
            settings.cursor.preview_state = CursorStateId::Link;
            settings.cursor.preview_background = CursorPreviewBg::Contrast;
            settings.cursor.preview_zoomed = true;
            settings.cursor.size = 40;
            settings.cursor.accent_color = "#3af".to_string();
            settings.cursor.high_visibility = true;

            settings.singularity.preset = SingularityPresetId::DeepSpace;
            settings.singularity.preview_activity_state = SingularityActivityState::MusicPlaying;
            settings.singularity.desktop_position = 2;
            settings.singularity.size = 220;
            settings.singularity.show_companion = true;
            settings.singularity.eco_mode = true;

            settings.general.display_name = "Orbit User".to_string();
            settings.general.show_orbit_bar = false;
            settings.general.focus_widget = true;

            settings.notifications.unread_indicator = false;
            settings.notifications.daily_habits = false;

            let saved =
                desktop_customization::update_desktop_customization_settings(conn, settings)?;
            assert_eq!(saved.cursor.accent_color, "#33AAFF");
            assert!(!saved.updated_at.is_empty());
            Ok(())
        })
        .unwrap();
    }

    let reopened = Database::open_at(&db_path).expect("reopen db");
    reopened
        .with_conn_mut(|conn| {
            let loaded = desktop_customization::get_desktop_customization_settings(conn)?;
            assert_eq!(loaded.cursor.pack, CursorPackId::Aurora);
            assert_eq!(loaded.cursor.preview_state, CursorStateId::Link);
            assert_eq!(loaded.cursor.size, 40);
            assert_eq!(loaded.cursor.accent_color, "#33AAFF");
            assert!(loaded.cursor.high_visibility);
            assert_eq!(loaded.singularity.preset, SingularityPresetId::DeepSpace);
            assert_eq!(loaded.singularity.desktop_position, 2);
            assert_eq!(loaded.singularity.size, 220);
            assert!(loaded.singularity.show_companion);
            assert!(loaded.singularity.eco_mode);
            assert_eq!(loaded.general.display_name, "Orbit User");
            assert!(!loaded.general.show_orbit_bar);
            assert!(loaded.general.focus_widget);
            assert!(!loaded.notifications.unread_indicator);
            assert!(!loaded.notifications.daily_habits);

            // Reset cursor only; singularity/general/notifications must remain intact.
            let after_cursor = desktop_customization::reset_desktop_customization_settings(
                conn,
                DesktopCustomizationResetSection::Cursor,
            )?;
            assert_eq!(after_cursor.cursor, CursorConfig::default());
            assert_eq!(
                after_cursor.singularity.preset,
                SingularityPresetId::DeepSpace
            );
            assert_eq!(after_cursor.general.display_name, "Orbit User");
            assert!(!after_cursor.notifications.unread_indicator);

            // Reset singularity only.
            let after_sing = desktop_customization::reset_desktop_customization_settings(
                conn,
                DesktopCustomizationResetSection::Singularity,
            )?;
            assert_eq!(after_sing.singularity, SingularityConfig::default());
            assert_eq!(after_sing.general.display_name, "Orbit User");

            // Reset all.
            let after_all = desktop_customization::reset_desktop_customization_settings(
                conn,
                DesktopCustomizationResetSection::All,
            )?;
            assert_eq!(after_all.cursor, CursorConfig::default());
            assert_eq!(after_all.singularity, SingularityConfig::default());
            assert_eq!(after_all.general, GeneralPreferencesConfig::default());
            assert_eq!(
                after_all.notifications,
                NotificationsPreferencesConfig::default()
            );
            Ok(())
        })
        .unwrap();
}
