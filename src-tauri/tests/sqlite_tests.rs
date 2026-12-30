use orbit_lib::db::{calendar, migrations, notes, settings, tasks, themes, Database};
use orbit_lib::error::ErrorCode;
use orbit_lib::models::{
    AccentTone, CalendarEventCategory, CalendarEventFilter, CreateCalendarEventInput,
    CreateNoteFolderInput, CreateNoteInput, CreateNoteTagInput, CreateTaskInput,
    CreateTaskProjectInput, NoteFilter, RecurrenceFrequency, RecurrenceRule, TaskFilter,
    TaskPriority, TaskStatus, ThemeDefinition, ThemeMode, UpdateAppSettingsInput,
    UpdateCalendarEventInput, UpdateNoteInput, UpdateTaskInput,
};
use rusqlite::Connection;
use serde_json::json;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

struct TempDbDir {
    path: PathBuf,
}

impl TempDbDir {
    fn new(label: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        let pid = std::process::id();
        let path = std::env::temp_dir().join(format!("orbit-sqlite-test-{label}-{pid}-{nanos}"));
        fs::create_dir_all(&path).expect("create temp test dir");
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
fn schema_migrations_are_versioned_idempotent_and_enforce_wal_and_fks() {
    let dir = TempDbDir::new("migrations");
    let db_path = dir.db_path();

    let db = Database::open_at(&db_path).expect("open db");
    let health = db.health();
    assert!(health.ready);
    assert_eq!(
        health.schema_version,
        Some(migrations::LATEST_SCHEMA_VERSION)
    );
    assert_eq!(health.journal_mode.as_deref(), Some("wal"));

    db.with_conn(|conn| {
        let fk: i64 = conn.query_row("PRAGMA foreign_keys;", [], |r| r.get(0)).unwrap();
        assert_eq!(fk, 1);

        let user_version: i64 = conn.query_row("PRAGMA user_version;", [], |r| r.get(0)).unwrap();
        assert_eq!(user_version, migrations::LATEST_SCHEMA_VERSION);

        let migration_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM schema_migrations;", [], |r| r.get(0))
            .unwrap();
        assert_eq!(migration_count, migrations::LATEST_SCHEMA_VERSION);

        // Ensure no premature deferred module tables (e.g. Phase 8 Productivity Suite) exist yet.
        let premature_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('focus_sessions', 'habits', 'habit_logs', 'widget_settings');",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(premature_count, 0);
        Ok(())
    })
    .unwrap();

    // Insert user data and verify re-running migrations preserves it cleanly.
    let created = db
        .with_conn_mut(|conn| {
            notes::create_note(
                conn,
                CreateNoteInput {
                    title: "Keep me across migrations".to_string(),
                    content: Some("# Safe".to_string()),
                    ..Default::default()
                },
            )
        })
        .unwrap();

    db.with_conn_mut(|conn| {
        let ver = migrations::run_migrations(conn)?;
        assert_eq!(ver, migrations::LATEST_SCHEMA_VERSION);
        Ok(())
    })
    .unwrap();

    let fetched = db
        .with_conn(|conn| notes::get_note(conn, &created.id))
        .unwrap()
        .expect("note must survive idempotent migration");
    assert_eq!(fetched.title, "Keep me across migrations");
}

#[test]
fn refuses_newer_schema_version_without_modifying_file() {
    let dir = TempDbDir::new("newer-version");
    let db_path = dir.db_path();

    {
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY NOT NULL, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT;
             INSERT INTO schema_migrations (version, name, applied_at) VALUES (999, 'future_schema', '2030-01-01T00:00:00.000Z');
             PRAGMA user_version = 999;",
        )
        .unwrap();
    }

    let err = match Database::open_at(&db_path) {
        Ok(_) => panic!("opening newer schema must fail"),
        Err(err) => err,
    };
    assert_eq!(err.code, ErrorCode::StorageError);
    assert!(err.message.contains("newer version"));
    assert!(!err.message.contains(&db_path.to_string_lossy().to_string()));
    assert!(db_path.exists());
}

#[test]
fn corrupted_database_is_preserved_and_reports_sanitized_error() {
    let dir = TempDbDir::new("corrupt");
    let db_path = dir.db_path();
    let garbage = b"not a valid sqlite database header at all -- preserve me!";
    fs::write(&db_path, garbage).unwrap();

    let err = match Database::open_at(&db_path) {
        Ok(_) => panic!("opening corrupt db must fail"),
        Err(err) => err,
    };
    assert_eq!(err.code, ErrorCode::StorageError);
    assert!(!err.message.contains(&db_path.to_string_lossy().to_string()));
    assert!(!err.message.to_lowercase().contains("select "));
    // Original file must NEVER be deleted or overwritten automatically.
    assert_eq!(fs::read(&db_path).unwrap(), garbage);
}

#[test]
fn notes_crud_tags_folders_search_escaping_and_fk_deletion() {
    let db = Database::open_in_memory().unwrap();

    let folder = db
        .with_conn_mut(|conn| {
            notes::create_folder(
                conn,
                CreateNoteFolderInput {
                    name: "Projects".to_string(),
                    parent_id: None,
                    color: Some(AccentTone::Accent),
                },
            )
        })
        .unwrap();

    // Case-insensitive duplicate folder conflict.
    let dup_err = db
        .with_conn_mut(|conn| {
            notes::create_folder(
                conn,
                CreateNoteFolderInput {
                    name: "projects".to_string(),
                    parent_id: None,
                    color: None,
                },
            )
        })
        .unwrap_err();
    assert_eq!(dup_err.code, ErrorCode::Conflict);

    let tag_a = db
        .with_conn_mut(|conn| {
            notes::create_tag(
                conn,
                CreateNoteTagInput {
                    name: "Design".to_string(),
                    color: Some(AccentTone::Secondary),
                },
            )
        })
        .unwrap();
    // Creating existing tag case-insensitively returns existing tag idempotently.
    let tag_a_again = db
        .with_conn_mut(|conn| {
            notes::create_tag(
                conn,
                CreateNoteTagInput {
                    name: "design".to_string(),
                    color: Some(AccentTone::Ready),
                },
            )
        })
        .unwrap();
    assert_eq!(tag_a.id, tag_a_again.id);

    let tag_b = db
        .with_conn_mut(|conn| {
            notes::create_tag(
                conn,
                CreateNoteTagInput {
                    name: "Specs".to_string(),
                    color: Some(AccentTone::Ready),
                },
            )
        })
        .unwrap();

    // Creating a note with an unknown tag rolls back atomically (zero partial note row).
    let tx_err = db
        .with_conn_mut(|conn| {
            notes::create_note(
                conn,
                CreateNoteInput {
                    title: "Should Rollback".to_string(),
                    content: Some("Atomic test".to_string()),
                    folder_id: Some(Some(folder.id.clone())),
                    tag_ids: Some(vec![tag_a.id.clone(), "missing-tag-id".to_string()]),
                    ..Default::default()
                },
            )
        })
        .unwrap_err();
    assert_eq!(tx_err.code, ErrorCode::NotFound);
    assert!(db
        .with_conn(|conn| notes::list_notes(conn, None))
        .unwrap()
        .is_empty());

    let note1 = db
        .with_conn_mut(|conn| {
            notes::create_note(
                conn,
                CreateNoteInput {
                    title: "ORBIT 100% Spec_Draft".to_string(),
                    content: Some("## Markdown\n- [ ] Check persistence".to_string()),
                    folder_id: Some(Some(folder.id.clone())),
                    tag_ids: Some(vec![tag_a.id.clone(), tag_a.id.clone(), tag_b.id.clone()]),
                    favorite: Some(true),
                    ..Default::default()
                },
            )
        })
        .unwrap();
    assert_eq!(note1.tag_ids.len(), 2);
    assert!(note1.favorite);

    let note2 = db
        .with_conn_mut(|conn| {
            notes::create_note(
                conn,
                CreateNoteInput {
                    title: "Pinned Overview".to_string(),
                    content: Some("Always listed first".to_string()),
                    pinned: Some(true),
                    ..Default::default()
                },
            )
        })
        .unwrap();

    let ordered = db.with_conn(|conn| notes::list_notes(conn, None)).unwrap();
    assert_eq!(ordered[0].id, note2.id);
    assert_eq!(ordered[1].id, note1.id);

    // Literal LIKE escaping: "100%" matches only note1, not wildcard.
    let escaped = db
        .with_conn(|conn| {
            notes::list_notes(
                conn,
                Some(NoteFilter {
                    search: Some("100%".to_string()),
                    ..Default::default()
                }),
            )
        })
        .unwrap();
    assert_eq!(escaped.len(), 1);
    assert_eq!(escaped[0].id, note1.id);

    let by_tag = db
        .with_conn(|conn| {
            notes::list_notes(
                conn,
                Some(NoteFilter {
                    tag_id: Some(tag_b.id.clone()),
                    ..Default::default()
                }),
            )
        })
        .unwrap();
    assert_eq!(by_tag.len(), 1);

    // Trash -> filter -> restore -> archive -> delete folder & tag (FK safety).
    let trashed = db
        .with_conn_mut(|conn| {
            notes::update_note(
                conn,
                &note1.id,
                UpdateNoteInput {
                    trashed_at: Some(Some("2026-12-27T10:00:00.000Z".to_string())),
                    pinned: Some(false),
                    ..Default::default()
                },
            )
        })
        .unwrap();
    assert!(trashed.trashed_at.is_some());

    let trash_list = db
        .with_conn(|conn| {
            notes::list_notes(
                conn,
                Some(NoteFilter {
                    trashed: Some(true),
                    ..Default::default()
                }),
            )
        })
        .unwrap();
    assert_eq!(trash_list.len(), 1);

    let restored = db
        .with_conn_mut(|conn| {
            notes::update_note(
                conn,
                &note1.id,
                UpdateNoteInput {
                    trashed_at: Some(None),
                    archived: Some(true),
                    ..Default::default()
                },
            )
        })
        .unwrap();
    assert!(restored.trashed_at.is_none());
    assert!(restored.archived);

    // Delete folder -> note.folder_id becomes NULL (ON DELETE SET NULL).
    db.with_conn_mut(|conn| notes::delete_folder(conn, &folder.id))
        .unwrap();
    let after_folder_del = db
        .with_conn(|conn| notes::get_note(conn, &note1.id))
        .unwrap()
        .unwrap();
    assert!(after_folder_del.folder_id.is_none());

    // Delete tag -> junction rows removed cleanly (ON DELETE CASCADE), note intact.
    db.with_conn_mut(|conn| notes::delete_tag(conn, &tag_b.id))
        .unwrap();
    let after_tag_del = db
        .with_conn(|conn| notes::get_note(conn, &note1.id))
        .unwrap()
        .unwrap();
    assert_eq!(after_tag_del.tag_ids, vec![tag_a.id.clone()]);

    // Permanent delete removes note and cascades its remaining note_tags.
    db.with_conn_mut(|conn| notes::delete_note(conn, &note1.id))
        .unwrap();
    assert!(db
        .with_conn(|conn| notes::get_note(conn, &note1.id))
        .unwrap()
        .is_none());
}

#[test]
fn tasks_projects_subtasks_reorder_completed_lifecycle_and_fk_cascade() {
    let db = Database::open_in_memory().unwrap();

    let project = db
        .with_conn_mut(|conn| {
            tasks::create_project(
                conn,
                CreateTaskProjectInput {
                    name: "ORBIT".to_string(),
                    color: Some(AccentTone::Accent),
                },
            )
        })
        .unwrap();

    let t1 = db
        .with_conn_mut(|conn| {
            tasks::create_task(
                conn,
                CreateTaskInput {
                    title: "First Task".to_string(),
                    priority: Some(TaskPriority::High),
                    project_id: Some(Some(project.id.clone())),
                    due_at: Some(Some("2026-12-28T15:00:00.000Z".to_string())),
                    ..Default::default()
                },
            )
        })
        .unwrap();
    let t2 = db
        .with_conn_mut(|conn| {
            tasks::create_task(
                conn,
                CreateTaskInput {
                    title: "Second Task".to_string(),
                    priority: Some(TaskPriority::Low),
                    ..Default::default()
                },
            )
        })
        .unwrap();

    assert_eq!(t1.completed_at, None);
    let done = db
        .with_conn_mut(|conn| {
            tasks::update_task(
                conn,
                &t1.id,
                UpdateTaskInput {
                    status: Some(TaskStatus::Done),
                    ..Default::default()
                },
            )
        })
        .unwrap();
    assert!(done.completed_at.is_some());

    let reopened = db
        .with_conn_mut(|conn| {
            tasks::update_task(
                conn,
                &t1.id,
                UpdateTaskInput {
                    status: Some(TaskStatus::InProgress),
                    ..Default::default()
                },
            )
        })
        .unwrap();
    assert!(reopened.completed_at.is_none());

    // Subtasks CRUD + sort_order compaction.
    let with_s1 = db
        .with_conn_mut(|conn| tasks::add_subtask(conn, &t1.id, "Sub 1", false))
        .unwrap();
    let with_s2 = db
        .with_conn_mut(|conn| tasks::add_subtask(conn, &t1.id, "Sub 2", false))
        .unwrap();
    let with_s3 = db
        .with_conn_mut(|conn| tasks::add_subtask(conn, &t1.id, "Sub 3", true))
        .unwrap();
    assert_eq!(with_s3.subtasks.len(), 3);

    let toggled = db
        .with_conn_mut(|conn| tasks::toggle_subtask(conn, &t1.id, &with_s1.subtasks[0].id))
        .unwrap();
    assert!(toggled.subtasks[0].completed);

    let after_del_sub = db
        .with_conn_mut(|conn| tasks::delete_subtask(conn, &t1.id, &with_s2.subtasks[1].id))
        .unwrap();
    assert_eq!(after_del_sub.subtasks.len(), 2);
    assert_eq!(after_del_sub.subtasks[0].sort_order, 0);
    assert_eq!(after_del_sub.subtasks[1].sort_order, 1);

    // Reorder atomically.
    let reordered = db
        .with_conn_mut(|conn| tasks::reorder_tasks(conn, &[t2.id.clone(), t1.id.clone()]))
        .unwrap();
    assert_eq!(reordered[0].id, t2.id);
    assert_eq!(reordered[1].id, t1.id);

    // Filter with due date.
    let with_due = db
        .with_conn(|conn| {
            tasks::list_tasks(
                conn,
                Some(TaskFilter {
                    has_due_date: Some(true),
                    ..Default::default()
                }),
            )
        })
        .unwrap();
    assert_eq!(with_due.len(), 1);
    assert_eq!(with_due[0].id, t1.id);

    // Delete project -> task.project_id becomes NULL.
    db.with_conn_mut(|conn| tasks::delete_project(conn, &project.id))
        .unwrap();
    let after_proj_del = db
        .with_conn(|conn| tasks::get_task(conn, &t1.id))
        .unwrap()
        .unwrap();
    assert!(after_proj_del.project_id.is_none());

    // Delete task -> subtasks cascade deleted.
    db.with_conn_mut(|conn| tasks::delete_task(conn, &t1.id))
        .unwrap();
    db.with_conn(|conn| {
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM subtasks WHERE task_id = ?1",
                [&t1.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
        Ok(())
    })
    .unwrap();
}

#[test]
fn calendar_crud_recurrence_validation_and_range_overlap() {
    let db = Database::open_in_memory().unwrap();

    let ev = db
        .with_conn_mut(|conn| {
            calendar::create_event(
                conn,
                CreateCalendarEventInput {
                    title: "Weekly Sync".to_string(),
                    description: Some("Team alignment".to_string()),
                    start_at: "2026-12-27T13:00:00.000Z".to_string(),
                    end_at: "2026-12-27T14:00:00.000Z".to_string(),
                    all_day: Some(false),
                    location: Some(Some("  Room B  ".to_string())),
                    label: Some(Some("Work".to_string())),
                    category: Some(CalendarEventCategory::Meeting),
                    recurrence: Some(Some(RecurrenceRule {
                        frequency: RecurrenceFrequency::Weekly,
                        interval: 1,
                        until: None,
                        count: Some(8),
                    })),
                },
            )
        })
        .unwrap();

    assert_eq!(ev.location.as_deref(), Some("Room B"));
    assert_eq!(ev.category, CalendarEventCategory::Meeting);
    assert_eq!(ev.recurrence.as_ref().unwrap().count, Some(8));

    // Invalid date range must fail validation.
    let bad_range = db
        .with_conn_mut(|conn| {
            calendar::create_event(
                conn,
                CreateCalendarEventInput {
                    title: "Bad Range".to_string(),
                    description: None,
                    start_at: "2026-12-27T15:00:00.000Z".to_string(),
                    end_at: "2026-12-27T14:00:00.000Z".to_string(),
                    all_day: None,
                    location: None,
                    label: None,
                    category: None,
                    recurrence: None,
                },
            )
        })
        .unwrap_err();
    assert_eq!(bad_range.code, ErrorCode::ValidationError);
    assert_eq!(bad_range.field.as_deref(), Some("endAt"));

    // Invalid recurrence interval.
    let bad_rec = db
        .with_conn_mut(|conn| {
            calendar::update_event(
                conn,
                &ev.id,
                UpdateCalendarEventInput {
                    recurrence: Some(Some(RecurrenceRule {
                        frequency: RecurrenceFrequency::Daily,
                        interval: 0,
                        until: None,
                        count: None,
                    })),
                    ..Default::default()
                },
            )
        })
        .unwrap_err();
    assert_eq!(bad_rec.code, ErrorCode::ValidationError);

    // Range overlap filter.
    let overlapping = db
        .with_conn(|conn| {
            calendar::list_events(
                conn,
                Some(CalendarEventFilter {
                    from: Some("2026-12-27T13:30:00.000Z".to_string()),
                    to: Some("2026-12-27T15:00:00.000Z".to_string()),
                    search: Some("room b".to_string()),
                }),
            )
        })
        .unwrap();
    assert_eq!(overlapping.len(), 1);

    let cleared = db
        .with_conn_mut(|conn| {
            calendar::update_event(
                conn,
                &ev.id,
                UpdateCalendarEventInput {
                    location: Some(None),
                    recurrence: Some(None),
                    ..Default::default()
                },
            )
        })
        .unwrap();
    assert!(cleared.location.is_none());
    assert!(cleared.recurrence.is_none());

    // Delete event cleanly.
    db.with_conn_mut(|conn| calendar::delete_event(conn, &ev.id))
        .unwrap();
    assert!(db
        .with_conn(|conn| calendar::get_event(conn, &ev.id))
        .unwrap()
        .is_none());
}

#[test]
fn settings_and_themes_persist_and_protect_builtins() {
    let db = Database::open_in_memory().unwrap();

    let defaults = db.with_conn(settings::get_settings).unwrap();
    assert_eq!(defaults.theme_mode, ThemeMode::Dark);
    assert_eq!(defaults.active_theme_id, "orbit-dark");

    let updated = db
        .with_conn_mut(|conn| {
            settings::update_settings(
                conn,
                UpdateAppSettingsInput {
                    theme_mode: Some(ThemeMode::Light),
                    sidebar_collapsed: Some(true),
                    reduced_motion_override: Some(Some(true)),
                    ..Default::default()
                },
            )
        })
        .unwrap();
    assert_eq!(updated.theme_mode, ThemeMode::Light);
    assert!(updated.sidebar_collapsed);
    assert_eq!(updated.reduced_motion_override, Some(true));

    // Built-in theme cannot be overwritten or deleted.
    let overwrite_err = db
        .with_conn_mut(|conn| {
            themes::save_theme(
                conn,
                ThemeDefinition {
                    id: "orbit-dark".to_string(),
                    name: "Hack".to_string(),
                    mode: ThemeMode::Dark,
                    built_in: false,
                    tokens: json!({}),
                },
            )
        })
        .unwrap_err();
    assert_eq!(overwrite_err.code, ErrorCode::Conflict);

    let delete_err = db
        .with_conn_mut(|conn| themes::delete_theme(conn, "orbit-dark"))
        .unwrap_err();
    assert_eq!(delete_err.code, ErrorCode::Conflict);

    let custom = db
        .with_conn_mut(|conn| {
            themes::save_theme(
                conn,
                ThemeDefinition {
                    id: "custom-midnight".to_string(),
                    name: "Midnight".to_string(),
                    mode: ThemeMode::Dark,
                    built_in: false,
                    tokens: json!({ "--color-accent": "#88AAFF" }),
                },
            )
        })
        .unwrap();
    assert_eq!(custom.id, "custom-midnight");
    db.with_conn_mut(|conn| themes::delete_theme(conn, &custom.id))
        .unwrap();
    assert!(db
        .with_conn(|conn| themes::get_theme(conn, &custom.id))
        .unwrap()
        .is_none());
}

#[test]
fn data_survives_database_restart_and_wal_backup_is_consistent() {
    let dir = TempDbDir::new("restart-backup");
    let db_path = dir.db_path();

    let (note_id, task_id, event_id) = {
        let db = Database::open_at(&db_path).unwrap();
        let note = db
            .with_conn_mut(|conn| {
                notes::create_note(
                    conn,
                    CreateNoteInput {
                        title: "Persisted Note".to_string(),
                        content: Some("Line 1\nLine 2".to_string()),
                        favorite: Some(true),
                        ..Default::default()
                    },
                )
            })
            .unwrap();
        let task = db
            .with_conn_mut(|conn| {
                tasks::create_task(
                    conn,
                    CreateTaskInput {
                        title: "Persisted Task".to_string(),
                        due_at: Some(Some("2026-12-31T10:00:00.000Z".to_string())),
                        ..Default::default()
                    },
                )
            })
            .unwrap();
        let event = db
            .with_conn_mut(|conn| {
                calendar::create_event(
                    conn,
                    CreateCalendarEventInput {
                        title: "Persisted Event".to_string(),
                        description: None,
                        start_at: "2026-12-30T09:00:00.000Z".to_string(),
                        end_at: "2026-12-30T10:00:00.000Z".to_string(),
                        all_day: None,
                        location: None,
                        label: None,
                        category: Some(CalendarEventCategory::Project),
                        recurrence: None,
                    },
                )
            })
            .unwrap();

        // Take WAL-consistent snapshot while connection is open!
        let summary = db.create_backup().unwrap();
        assert_eq!(summary.schema_version, migrations::LATEST_SCHEMA_VERSION);
        assert!(summary.size_bytes > 0);

        (note.id, task.id, event.id)
    };

    // Reopen fresh connection simulating full app restart.
    let reopened = Database::open_at(&db_path).unwrap();
    reopened.verify_integrity().unwrap();
    assert_eq!(
        reopened
            .with_conn(|c| notes::get_note(c, &note_id))
            .unwrap()
            .unwrap()
            .title,
        "Persisted Note"
    );
    assert_eq!(
        reopened
            .with_conn(|c| tasks::get_task(c, &task_id))
            .unwrap()
            .unwrap()
            .title,
        "Persisted Task"
    );
    assert_eq!(
        reopened
            .with_conn(|c| calendar::get_event(c, &event_id))
            .unwrap()
            .unwrap()
            .title,
        "Persisted Event"
    );

    // Verify backup file inside backups/ opens cleanly and contains identical records.
    let backup_dir = dir.path.join("backups");
    let backup_file = fs::read_dir(&backup_dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .find(|p| p.extension().and_then(|e| e.to_str()) == Some("db"))
        .expect("backup db file must exist");

    let backup_db = Database::open_at(&backup_file).unwrap();
    assert_eq!(
        backup_db
            .with_conn(|c| notes::get_note(c, &note_id))
            .unwrap()
            .unwrap()
            .title,
        "Persisted Note"
    );
    assert_eq!(
        backup_db
            .with_conn(|c| tasks::get_task(c, &task_id))
            .unwrap()
            .unwrap()
            .title,
        "Persisted Task"
    );
    assert_eq!(
        backup_db
            .with_conn(|c| calendar::get_event(c, &event_id))
            .unwrap()
            .unwrap()
            .title,
        "Persisted Event"
    );
}

#[test]
fn concurrent_threads_write_safely_without_corruption() {
    let db = Arc::new(Database::open_in_memory().unwrap());
    let mut handles = Vec::new();

    for t in 0..4 {
        let db_clone = Arc::clone(&db);
        handles.push(thread::spawn(move || {
            for i in 0..10 {
                db_clone
                    .with_conn_mut(|conn| {
                        tasks::create_task(
                            conn,
                            CreateTaskInput {
                                title: format!("Worker {t} Task {i}"),
                                ..Default::default()
                            },
                        )
                    })
                    .unwrap();
            }
        }));
    }

    for handle in handles {
        handle.join().unwrap();
    }

    let all = db.with_conn(|conn| tasks::list_tasks(conn, None)).unwrap();
    assert_eq!(all.len(), 40);
    db.verify_integrity().unwrap();
}
