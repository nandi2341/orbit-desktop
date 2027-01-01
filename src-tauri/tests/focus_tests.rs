use std::fs;
use std::path::PathBuf;

use orbit_lib::db::focus::{
    self, FocusSessionStatus, RecordFocusSessionInput, DEFAULT_FOCUS_DAILY_GOAL_MINUTES,
};
use orbit_lib::db::{migrations, tasks, Database};
use orbit_lib::models::CreateTaskInput;
use time::{Date, Month, OffsetDateTime, Time, UtcOffset};
use uuid::Uuid;

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let path = std::env::temp_dir().join(format!("orbit-focus-{label}-{}", Uuid::new_v4()));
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
fn v9_upgrades_to_v10_with_backup_strict_table_indexes_and_default_goal() {
    let dir = TempDbDir::new("v9-to-v10");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open db");
        db.with_conn_mut(|conn| {
            // Simulate a v9 database without focus_sessions or focus_daily_goal_minutes.
            conn.execute_batch(
                r#"
                DROP INDEX IF EXISTS idx_custom_themes_updated_at;
                DROP TABLE IF EXISTS custom_themes;
                DROP INDEX IF EXISTS idx_habit_logs_log_date;
                DROP TABLE IF EXISTS habit_logs;
                DROP INDEX IF EXISTS idx_habits_sort;
                DROP TABLE IF EXISTS habits;
                DROP INDEX IF EXISTS idx_focus_sessions_ended_at;
                DROP INDEX IF EXISTS idx_focus_sessions_started_at;
                DROP TABLE IF EXISTS focus_sessions;
                CREATE TABLE app_settings_v9 (
                    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
                    theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light')),
                    active_theme_id TEXT NOT NULL DEFAULT 'orbit-dark' CHECK (length(trim(active_theme_id)) > 0),
                    sidebar_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (sidebar_collapsed IN (0, 1)),
                    reduced_motion_override INTEGER NULL CHECK (reduced_motion_override IS NULL OR reduced_motion_override IN (0, 1)),
                    updated_at TEXT NOT NULL
                ) STRICT;
                INSERT INTO app_settings_v9 SELECT id, theme_mode, active_theme_id, sidebar_collapsed, reduced_motion_override, updated_at FROM app_settings;
                DROP TABLE app_settings;
                ALTER TABLE app_settings_v9 RENAME TO app_settings;
                DELETE FROM schema_migrations WHERE version >= 10;
                PRAGMA user_version = 9;
                "#,
            )
            .unwrap();
            Ok(())
        })
        .unwrap();
    }

    let upgraded = Database::open_at(&db_path).expect("upgrade v9 -> v13");
    assert_eq!(migrations::LATEST_SCHEMA_VERSION, 13);
    assert_eq!(upgraded.health().schema_version, Some(13));

    let backups: Vec<String> = fs::read_dir(dir.path.join("backups"))
        .unwrap()
        .filter_map(|e| e.ok().and_then(|e| e.file_name().into_string().ok()))
        .collect();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with("orbit-pre-migration-v9-to-v13-")),
        "expected v9->v13 backup, got {backups:?}"
    );

    upgraded
        .with_conn_mut(|conn| {
            let table_sql: String = conn
                .query_row(
                    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'focus_sessions'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(table_sql.contains("STRICT"));

            let indexes: Vec<String> = {
                let mut stmt = conn
                    .prepare(
                        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'focus_sessions'",
                    )
                    .unwrap();
                stmt.query_map([], |r| r.get(0))
                    .unwrap()
                    .map(|r| r.unwrap())
                    .collect()
            };
            assert!(indexes.contains(&"idx_focus_sessions_started_at".to_string()));
            assert!(indexes.contains(&"idx_focus_sessions_ended_at".to_string()));

            let goal = focus::get_focus_daily_goal(conn)?;
            assert_eq!(goal, DEFAULT_FOCUS_DAILY_GOAL_MINUTES);

            let v = migrations::run_migrations(conn)?;
            assert_eq!(v, 13);
            Ok(())
        })
        .unwrap();
}

#[test]
fn focus_sessions_crud_validation_goal_and_linked_task_survival() {
    let db = Database::open_in_memory().expect("open in-memory db");

    db.with_conn_mut(|conn| {
        let task = tasks::create_task(
            conn,
            CreateTaskInput {
                title: "Write Phase 8 spec".to_string(),
                ..Default::default()
            },
        )?;

        // Validation errors.
        assert!(focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "   ".to_string(),
                planned_duration_secs: 1500,
                elapsed_secs: 1500,
                status: FocusSessionStatus::Completed,
                linked_task_id: None,
                started_at: "2027-01-01T08:00:00Z".to_string(),
                ended_at: "2027-01-01T08:25:00Z".to_string(),
            }
        )
        .is_err());

        assert!(focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "Bad order".to_string(),
                planned_duration_secs: 1500,
                elapsed_secs: 1500,
                status: FocusSessionStatus::Completed,
                linked_task_id: None,
                started_at: "2027-01-01T09:00:00Z".to_string(),
                ended_at: "2027-01-01T08:25:00Z".to_string(),
            }
        )
        .is_err());

        let saved = focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "Deep work".to_string(),
                planned_duration_secs: 1500,
                elapsed_secs: 1500,
                status: FocusSessionStatus::Completed,
                linked_task_id: Some(task.id.clone()),
                started_at: "2027-01-01T08:00:00Z".to_string(),
                ended_at: "2027-01-01T08:25:00Z".to_string(),
            },
        )?;
        assert_eq!(saved.linked_task_title.as_deref(), Some("Write Phase 8 spec"));

        // Nonexistent linked_task_id is safely cleared rather than losing the session.
        let orphan = focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "Orphan task session".to_string(),
                planned_duration_secs: 900,
                elapsed_secs: 900,
                status: FocusSessionStatus::Completed,
                linked_task_id: Some("missing-task-id".to_string()),
                started_at: "2027-01-01T09:00:00Z".to_string(),
                ended_at: "2027-01-01T09:15:00Z".to_string(),
            },
        )?;
        assert!(orphan.linked_task_id.is_none());

        // Delete linked task -> focus session survives with linked_task_id NULL.
        tasks::delete_task(conn, &task.id)?;
        let fetched = focus::get_focus_session(conn, &saved.id)?.expect("session survives");
        assert!(fetched.linked_task_id.is_none());
        assert!(fetched.linked_task_title.is_none());

        // Pagination ordering (newest ended_at first).
        let page1 = focus::list_focus_sessions(conn, Some(1), Some(0))?;
        assert_eq!(page1.total, 2);
        assert_eq!(page1.items.len(), 1);
        assert_eq!(page1.items[0].id, orphan.id);

        let page2 = focus::list_focus_sessions(conn, Some(1), Some(1))?;
        assert_eq!(page2.items.len(), 1);
        assert_eq!(page2.items[0].id, saved.id);

        // Delete session.
        assert!(focus::delete_focus_session(conn, &orphan.id)?);
        assert!(!focus::delete_focus_session(conn, &orphan.id)?);

        // Goal update & bounds validation.
        assert_eq!(focus::get_focus_daily_goal(conn)?, 240);
        assert_eq!(focus::set_focus_daily_goal(conn, 180)?, 180);
        assert!(focus::set_focus_daily_goal(conn, 5).is_err());
        assert!(focus::set_focus_daily_goal(conn, 900).is_err());
        Ok(())
    })
    .unwrap();
}

#[test]
fn focus_stats_aggregates_today_last_7_days_and_previous_week_in_local_timezone() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let wib = UtcOffset::from_hms(7, 0, 0).unwrap();
    // Local time: 2027-01-01 14:00:00+07:00 == 2027-01-01 07:00:00Z
    let now_utc = OffsetDateTime::new_in_offset(
        Date::from_calendar_date(2027, Month::January, 1).unwrap(),
        Time::from_hms(14, 0, 0).unwrap(),
        wib,
    )
    .to_offset(UtcOffset::UTC);

    db.with_conn_mut(|conn| {
        // Today in UTC+7 (2027-01-01 00:30 local == 2026-12-31 17:30Z) -> must count as TODAY.
        focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "Midnight sprint".to_string(),
                planned_duration_secs: 3600,
                elapsed_secs: 3600,
                status: FocusSessionStatus::Completed,
                linked_task_id: None,
                started_at: "2026-12-31T16:30:00Z".to_string(),
                ended_at: "2026-12-31T17:30:00Z".to_string(),
            },
        )?;
        // Today daytime (2027-01-01 10:00 local == 2027-01-01 03:00Z).
        focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "Morning block".to_string(),
                planned_duration_secs: 1800,
                elapsed_secs: 1800,
                status: FocusSessionStatus::Completed,
                linked_task_id: None,
                started_at: "2027-01-01T02:30:00Z".to_string(),
                ended_at: "2027-01-01T03:00:00Z".to_string(),
            },
        )?;
        // Cancelled session today -> must be ignored in stats.
        focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "Interrupted".to_string(),
                planned_duration_secs: 1800,
                elapsed_secs: 600,
                status: FocusSessionStatus::Cancelled,
                linked_task_id: None,
                started_at: "2027-01-01T04:00:00Z".to_string(),
                ended_at: "2027-01-01T04:10:00Z".to_string(),
            },
        )?;
        // 3 days ago (2026-12-29 12:00 local == 2026-12-29 05:00Z).
        focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "Mid-week work".to_string(),
                planned_duration_secs: 3600,
                elapsed_secs: 3600,
                status: FocusSessionStatus::Completed,
                linked_task_id: None,
                started_at: "2026-12-29T04:00:00Z".to_string(),
                ended_at: "2026-12-29T05:00:00Z".to_string(),
            },
        )?;
        // Previous 7-day window (2026-12-23 12:00 local == 2026-12-23 05:00Z): 6000s.
        focus::record_focus_session(
            conn,
            RecordFocusSessionInput {
                title: "Last week focus".to_string(),
                planned_duration_secs: 6000,
                elapsed_secs: 6000,
                status: FocusSessionStatus::Completed,
                linked_task_id: None,
                started_at: "2026-12-23T03:20:00Z".to_string(),
                ended_at: "2026-12-23T05:00:00Z".to_string(),
            },
        )?;

        let stats = focus::get_focus_stats_at(conn, 420, now_utc)?;
        assert_eq!(stats.today_total_secs, 5400);
        assert_eq!(stats.today_completed_sessions, 2);
        assert_eq!(stats.daily_goal_minutes, 240);
        assert_eq!(stats.week_total_secs, 9000);
        assert_eq!(stats.previous_week_total_secs, 6000);
        assert_eq!(stats.week_delta_percent, Some(50));
        assert_eq!(stats.daily_buckets.len(), 7);
        assert!(stats.daily_buckets[6].is_today);
        assert_eq!(stats.daily_buckets[6].date_key, "2027-01-01");
        assert_eq!(stats.daily_buckets[6].total_secs, 5400);
        assert_eq!(stats.daily_buckets[6].session_count, 2);
        assert_eq!(stats.daily_buckets[3].date_key, "2026-12-29");
        assert_eq!(stats.daily_buckets[3].total_secs, 3600);
        Ok(())
    })
    .unwrap();
}
