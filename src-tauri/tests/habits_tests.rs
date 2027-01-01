use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

use orbit_lib::db::habits::{self, CreateHabitInput, HabitColorToken, UpdateHabitInput};
use orbit_lib::db::{migrations, Database};
use rusqlite::params;
use time::{Date, Month};
use uuid::Uuid;

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let path = std::env::temp_dir().join(format!("orbit-habits-{label}-{}", Uuid::new_v4()));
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
fn v10_upgrades_to_v11_with_backup_strict_tables_and_indexes() {
    let dir = TempDbDir::new("v10-to-v11");
    let db_path = dir.db_path();

    {
        let db = Database::open_at(&db_path).expect("open db");
        db.with_conn_mut(|conn| {
            conn.execute_batch(
                r#"
                DROP INDEX IF EXISTS idx_custom_themes_updated_at;
                DROP TABLE IF EXISTS custom_themes;
                DROP INDEX IF EXISTS idx_habit_logs_log_date;
                DROP TABLE IF EXISTS habit_logs;
                DROP INDEX IF EXISTS idx_habits_sort;
                DROP TABLE IF EXISTS habits;
                DELETE FROM schema_migrations WHERE version >= 11;
                PRAGMA user_version = 10;
                "#,
            )
            .unwrap();
            Ok(())
        })
        .unwrap();
    }

    let upgraded = Database::open_at(&db_path).expect("upgrade v10 -> v12");
    assert_eq!(migrations::LATEST_SCHEMA_VERSION, 12);
    assert_eq!(upgraded.health().schema_version, Some(12));

    let backups: Vec<String> = fs::read_dir(dir.path.join("backups"))
        .unwrap()
        .filter_map(|e| e.ok().and_then(|e| e.file_name().into_string().ok()))
        .collect();
    assert!(
        backups
            .iter()
            .any(|name| name.starts_with("orbit-pre-migration-v10-to-v12-")),
        "expected v10->v12 backup, got {backups:?}"
    );

    upgraded
        .with_conn_mut(|conn| {
            for table in ["habits", "habit_logs"] {
                let sql: String = conn
                    .query_row(
                        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?1",
                        params![table],
                        |r| r.get(0),
                    )
                    .unwrap();
                assert!(sql.contains("STRICT"), "{table} must be STRICT");
            }
            let log_idx: Option<String> = conn
                .query_row(
                    "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_habit_logs_log_date'",
                    [],
                    |r| r.get(0),
                )
                .ok();
            assert!(log_idx.is_some());

            let v = migrations::run_migrations(conn)?;
            assert_eq!(v, 12);
            Ok(())
        })
        .unwrap();
}

#[test]
fn habits_crud_validation_and_cascade_delete_logs() {
    let db = Database::open_in_memory().expect("open in-memory db");

    db.with_conn_mut(|conn| {
        // Validation errors.
        assert!(habits::create_habit(
            conn,
            CreateHabitInput {
                name: "   ".to_string(),
                description: None,
                icon: "book-open".to_string(),
                color_token: HabitColorToken::Blue,
                schedule_days: vec![1, 2, 3],
            }
        )
        .is_err());

        assert!(habits::create_habit(
            conn,
            CreateHabitInput {
                name: "Empty schedule".to_string(),
                description: None,
                icon: "book-open".to_string(),
                color_token: HabitColorToken::Blue,
                schedule_days: vec![],
            }
        )
        .is_err());

        let created = habits::create_habit(
            conn,
            CreateHabitInput {
                name: "Read".to_string(),
                description: Some("Read for 20 minutes".to_string()),
                icon: "book-open".to_string(),
                color_token: HabitColorToken::Blue,
                schedule_days: vec![5, 1, 3, 1],
            },
        )?;
        assert_eq!(created.schedule_days, vec![1, 3, 5]);

        let updated = habits::update_habit(
            conn,
            &created.id,
            UpdateHabitInput {
                name: Some("Read daily".to_string()),
                color_token: Some(HabitColorToken::Green),
                ..Default::default()
            },
        )?;
        assert_eq!(updated.name, "Read daily");
        assert_eq!(updated.color_token, HabitColorToken::Green);

        let on = habits::toggle_habit_log(conn, &created.id, "2027-01-01")?;
        assert!(on.completed);
        let off = habits::toggle_habit_log(conn, &created.id, "2027-01-01")?;
        assert!(!off.completed);
        habits::toggle_habit_log(conn, &created.id, "2027-01-01")?;

        assert!(habits::delete_habit(conn, &created.id)?);
        let remaining_logs: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM habit_logs WHERE habit_id = ?1",
                params![created.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(remaining_logs, 0);
        Ok(())
    })
    .unwrap();
}

#[test]
fn streak_respects_schedule_and_preserves_through_unchecked_today() {
    // 2027-01-01 is Friday (ISO weekday 5).
    let friday = Date::from_calendar_date(2027, Month::January, 1).unwrap();

    // Every day: Mon..Thu completed, Fri NOT yet checked -> streak must be 4.
    let mut daily_logs: HashSet<String> = [
        "2026-12-28",
        "2026-12-29",
        "2026-12-30",
        "2026-12-31",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    assert_eq!(
        habits::compute_current_streak(&[1, 2, 3, 4, 5, 6, 7], &daily_logs, friday),
        4
    );
    daily_logs.insert("2027-01-01".to_string());
    assert_eq!(
        habits::compute_current_streak(&[1, 2, 3, 4, 5, 6, 7], &daily_logs, friday),
        5
    );

    // Mon/Wed/Fri schedule: previous Fri, Mon, Wed completed; Tue/Thu skipped; today Fri unchecked -> 3.
    let mut mwf_logs: HashSet<String> = [
        "2026-12-25",
        "2026-12-28",
        "2026-12-30",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    assert_eq!(habits::compute_current_streak(&[1, 3, 5], &mwf_logs, friday), 3);
    mwf_logs.insert("2027-01-01".to_string());
    assert_eq!(habits::compute_current_streak(&[1, 3, 5], &mwf_logs, friday), 4);

    // Missing Wednesday breaks the streak -> Fri unchecked gives 0, Fri checked gives 1.
    mwf_logs.remove("2026-12-30");
    mwf_logs.remove("2027-01-01");
    assert_eq!(habits::compute_current_streak(&[1, 3, 5], &mwf_logs, friday), 0);
    mwf_logs.insert("2027-01-01".to_string());
    assert_eq!(habits::compute_current_streak(&[1, 3, 5], &mwf_logs, friday), 1);
}

#[test]
fn overview_computes_today_and_week_percentages_accurately() {
    let db = Database::open_in_memory().expect("open in-memory db");
    // 2027-01-01 is Friday (Mon 2026-12-28 .. Sun 2027-01-03).
    db.with_conn_mut(|conn| {
        let h1 = habits::create_habit(
            conn,
            CreateHabitInput {
                name: "Read".to_string(),
                description: Some("20 min".to_string()),
                icon: "book-open".to_string(),
                color_token: HabitColorToken::Blue,
                schedule_days: vec![1, 2, 3, 4, 5, 6, 7],
            },
        )?;
        let h2 = habits::create_habit(
            conn,
            CreateHabitInput {
                name: "Organize".to_string(),
                description: None,
                icon: "monitor".to_string(),
                color_token: HabitColorToken::Amber,
                schedule_days: vec![1, 3, 5],
            },
        )?;
        // Weekend-only habit -> must NOT count toward Friday today_total.
        habits::create_habit(
            conn,
            CreateHabitInput {
                name: "Long run".to_string(),
                description: None,
                icon: "dumbbell".to_string(),
                color_token: HabitColorToken::Green,
                schedule_days: vec![6, 7],
            },
        )?;

        // Mon..Fri elapsed scheduled slots: h1 (5 days) + h2 (Mon, Wed, Fri = 3 days) = 8 slots.
        // Complete h1 on Mon, Tue, Wed, Thu, Fri (5) and h2 on Mon (1) -> 6 / 8 = 75%.
        for d in ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"] {
            habits::toggle_habit_log(conn, &h1.id, d)?;
        }
        habits::toggle_habit_log(conn, &h2.id, "2026-12-28")?;

        let overview = habits::get_habits_overview(conn, "2027-01-01")?;
        assert_eq!(overview.summary.today_total, 2);
        assert_eq!(overview.summary.today_completed, 1);
        assert_eq!(overview.summary.today_remaining, 1);
        assert_eq!(overview.summary.today_percent, 50);
        assert_eq!(overview.summary.week_percent, 75);
        assert_eq!(overview.summary.week_days.len(), 7);
        assert!(overview.summary.week_days[4].is_today);
        assert!(overview.summary.week_days[5].is_future);
        assert_eq!(overview.habits[0].current_streak, 5);
        assert_eq!(overview.habits[1].current_streak, 0);
        assert!(!overview.habits[2].is_scheduled_today);
        Ok(())
    })
    .unwrap();
}
