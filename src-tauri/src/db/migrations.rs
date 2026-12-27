use rusqlite::types::Value;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use std::collections::HashSet;

use crate::error::{AppError, AppResult};
use crate::validation::now_utc_iso;

pub const LATEST_SCHEMA_VERSION: i64 = 1;

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[Migration {
    version: 1,
    name: "001_initial_schema",
    sql: r#"
CREATE TABLE IF NOT EXISTS note_folders (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    parent_id TEXT NULL REFERENCES note_folders(id) ON DELETE SET NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT 'accent' CHECK (color IN ('accent', 'secondary', 'ready', 'warning')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_note_folders_name_ci
    ON note_folders (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_note_folders_parent_id
    ON note_folders (parent_id);
CREATE INDEX IF NOT EXISTS idx_note_folders_sort
    ON note_folders (sort_order ASC, name COLLATE NOCASE ASC);

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    color TEXT NOT NULL DEFAULT 'accent' CHECK (color IN ('accent', 'secondary', 'ready', 'warning'))
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_name_ci
    ON tags (LOWER(name));

CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    content TEXT NOT NULL DEFAULT '',
    folder_id TEXT NULL REFERENCES note_folders(id) ON DELETE SET NULL,
    pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    trashed_at TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_notes_folder_id
    ON notes (folder_id);
CREATE INDEX IF NOT EXISTS idx_notes_list_sort
    ON notes (pinned DESC, updated_at DESC, id ASC);
CREATE INDEX IF NOT EXISTS idx_notes_trashed_archived
    ON notes (trashed_at, archived);
CREATE INDEX IF NOT EXISTS idx_notes_favorite
    ON notes (favorite) WHERE favorite = 1;

CREATE TABLE IF NOT EXISTS note_tags (
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, tag_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_note_tags_tag_id
    ON note_tags (tag_id);

CREATE TABLE IF NOT EXISTS task_projects (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    sort_order INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT 'accent' CHECK (color IN ('accent', 'secondary', 'ready', 'warning')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_task_projects_name_ci
    ON task_projects (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_task_projects_sort
    ON task_projects (sort_order ASC, name COLLATE NOCASE ASC);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    project_id TEXT NULL REFERENCES task_projects(id) ON DELETE SET NULL,
    due_at TEXT NULL,
    completed_at TEXT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_tasks_project_id
    ON tasks (project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status
    ON tasks (status);
CREATE INDEX IF NOT EXISTS idx_tasks_priority
    ON tasks (priority);
CREATE INDEX IF NOT EXISTS idx_tasks_due_at
    ON tasks (due_at) WHERE due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_sort
    ON tasks (sort_order ASC, updated_at DESC, id ASC);

CREATE TABLE IF NOT EXISTS subtasks (
    id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_subtasks_task_order
    ON subtasks (task_id, sort_order ASC, created_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS calendar_events (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    description TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL CHECK (end_at >= start_at),
    all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
    location TEXT NULL,
    label TEXT NULL,
    category TEXT NOT NULL DEFAULT 'work' CHECK (category IN ('work', 'meeting', 'personal', 'study', 'project', 'other')),
    recurrence_json TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_calendar_events_start_at
    ON calendar_events (start_at ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_calendar_events_range
    ON calendar_events (start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_category
    ON calendar_events (category);

CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light')),
    active_theme_id TEXT NOT NULL DEFAULT 'orbit-dark' CHECK (length(trim(active_theme_id)) > 0),
    sidebar_collapsed INTEGER NOT NULL DEFAULT 0 CHECK (sidebar_collapsed IN (0, 1)),
    reduced_motion_override INTEGER NULL CHECK (reduced_motion_override IS NULL OR reduced_motion_override IN (0, 1)),
    updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS themes (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    mode TEXT NOT NULL CHECK (mode IN ('dark', 'light')),
    built_in INTEGER NOT NULL DEFAULT 0 CHECK (built_in IN (0, 1)),
    tokens_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;
"#,
}];

pub fn ensure_migrations_table(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        ) STRICT;
        "#,
    )
    .map_err(|err| AppError::from_sqlite(err, "schema_migrations"))
}

pub fn current_schema_version(conn: &Connection) -> AppResult<i64> {
    let has_table: Option<String> = conn
        .query_row(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, "schema inspection"))?;

    if has_table.is_none() {
        let user_version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(|err| AppError::from_sqlite(err, "schema version check"))?;
        return Ok(user_version);
    }

    let version: Option<i64> = conn
        .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .map_err(|err| AppError::from_sqlite(err, "schema version check"))?;
    Ok(version.unwrap_or(0))
}

fn applied_versions(tx: &Transaction<'_>) -> AppResult<HashSet<i64>> {
    let mut stmt = tx
        .prepare("SELECT version FROM schema_migrations ORDER BY version ASC")
        .map_err(|err| AppError::from_sqlite(err, "schema_migrations"))?;
    let rows = stmt
        .query_map([], |row| row.get::<_, i64>(0))
        .map_err(|err| AppError::from_sqlite(err, "schema_migrations"))?;

    let mut set = HashSet::new();
    for row in rows {
        set.insert(row.map_err(|err| AppError::from_sqlite(err, "schema_migrations"))?);
    }
    Ok(set)
}

fn seed_baseline_config_rows(tx: &Transaction<'_>, timestamp: &str) -> AppResult<()> {
    tx.execute(
        r#"
        INSERT OR IGNORE INTO app_settings
            (id, theme_mode, active_theme_id, sidebar_collapsed, reduced_motion_override, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        "#,
        params![1_i64, "dark", "orbit-dark", 0_i64, Value::Null, timestamp],
    )
    .map_err(|err| AppError::from_sqlite(err, "app_settings seed"))?;

    tx.execute(
        r#"
        INSERT OR IGNORE INTO themes
            (id, name, mode, built_in, tokens_json, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        "#,
        params![
            "orbit-dark",
            "ORBIT Dark",
            "dark",
            1_i64,
            "{}",
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, "themes seed"))?;

    tx.execute(
        r#"
        INSERT OR IGNORE INTO themes
            (id, name, mode, built_in, tokens_json, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        "#,
        params![
            "orbit-light",
            "ORBIT Light (Provisional)",
            "light",
            1_i64,
            "{}",
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, "themes seed"))?;

    Ok(())
}

/// Checks whether the database schema version is compatible with this app binary
/// and returns `(current_version, needs_migration)`.
pub fn inspect_schema_compatibility(conn: &Connection) -> AppResult<(i64, bool)> {
    let version = current_schema_version(conn)?;
    if version > LATEST_SCHEMA_VERSION {
        return Err(AppError::storage(
            "This local database was created by a newer version of ORBIT. Please update ORBIT before opening it.",
        ));
    }
    Ok((version, version < LATEST_SCHEMA_VERSION))
}

/// Applies pending schema migrations idempotently inside atomic transactions.
/// Refuses to downgrade databases written by newer application versions.
pub fn run_migrations(conn: &mut Connection) -> AppResult<i64> {
    let (version, _) = inspect_schema_compatibility(conn)?;
    if version == LATEST_SCHEMA_VERSION {
        ensure_migrations_table(conn)?;
        // Ensure baseline config rows exist without overwriting any existing user rows.
        let tx = conn
            .transaction()
            .map_err(|err| AppError::from_sqlite(err, "migration transaction"))?;
        seed_baseline_config_rows(&tx, &now_utc_iso())?;
        tx.commit()
            .map_err(|err| AppError::from_sqlite(err, "migration commit"))?;
        return Ok(version);
    }

    ensure_migrations_table(conn)?;

    for migration in MIGRATIONS {
        let tx = conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|err| AppError::from_sqlite(err, "migration transaction"))?;

        let applied = applied_versions(&tx)?;
        if applied.contains(&migration.version) {
            continue;
        }

        tx.execute_batch(migration.sql)
            .map_err(|err| AppError::from_sqlite(err, migration.name))?;

        let timestamp = now_utc_iso();
        if migration.version == 1 {
            seed_baseline_config_rows(&tx, &timestamp)?;
        }

        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
            params![migration.version, migration.name, timestamp],
        )
        .map_err(|err| AppError::from_sqlite(err, "schema_migrations"))?;

        // `PRAGMA user_version` does not accept bound parameters in SQLite;
        // `migration.version` is a compile-time constant integer literal.
        let pragma_sql = format!("PRAGMA user_version = {}", migration.version);
        tx.execute_batch(&pragma_sql)
            .map_err(|err| AppError::from_sqlite(err, "schema version update"))?;

        tx.commit()
            .map_err(|err| AppError::from_sqlite(err, "migration commit"))?;
    }

    current_schema_version(conn)
}
