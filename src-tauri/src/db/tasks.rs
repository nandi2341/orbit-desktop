use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};

use crate::error::{AppError, AppResult};
use crate::models::{
    AccentTone, CreateTaskInput, CreateTaskProjectInput, Subtask, Task, TaskFilter, TaskPriority,
    TaskProject, TaskStatus, UpdateTaskInput,
};
use crate::validation::{
    escape_like_pattern, new_id, normalize_optional_trimmed, normalize_text_limit, now_utc_iso,
    parse_and_normalize_timestamp, require_non_empty, MAX_CONTENT_CHARS, MAX_NAME_CHARS,
    MAX_TITLE_CHARS,
};

const ENTITY: &str = "Task";
const PROJECT_ENTITY: &str = "TaskProject";
const SUBTASK_ENTITY: &str = "Subtask";

fn ensure_project_exists(conn: &Connection, project_id: &str) -> AppResult<()> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM task_projects WHERE id = ?1",
            params![project_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;

    if exists.is_none() {
        return Err(AppError::not_found(PROJECT_ENTITY, project_id));
    }
    Ok(())
}

fn load_subtasks_for_tasks(
    conn: &Connection,
    task_ids: &[String],
) -> AppResult<HashMap<String, Vec<Subtask>>> {
    let mut map: HashMap<String, Vec<Subtask>> = HashMap::new();
    if task_ids.is_empty() {
        return Ok(map);
    }

    let placeholders = std::iter::repeat("?")
        .take(task_ids.len())
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!(
        "SELECT id, task_id, title, completed, sort_order, created_at, updated_at \
         FROM subtasks WHERE task_id IN ({placeholders}) \
         ORDER BY sort_order ASC, created_at ASC, id ASC"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;
    let rows = stmt
        .query_map(params_from_iter(task_ids.iter()), |row| {
            Ok(Subtask {
                id: row.get(0)?,
                task_id: row.get(1)?,
                title: row.get(2)?,
                completed: row.get::<_, i64>(3)? != 0,
                sort_order: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    for row in rows {
        let subtask = row.map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;
        map.entry(subtask.task_id.clone())
            .or_default()
            .push(subtask);
    }

    Ok(map)
}

fn read_task_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Task> {
    let status_raw: String = row.get(3)?;
    let priority_raw: String = row.get(4)?;
    let status = TaskStatus::from_db(&status_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            3,
            rusqlite::types::Type::Text,
            "Invalid task status in storage".into(),
        )
    })?;
    let priority = TaskPriority::from_db(&priority_raw).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            4,
            rusqlite::types::Type::Text,
            "Invalid task priority in storage".into(),
        )
    })?;

    Ok(Task {
        id: row.get(0)?,
        title: row.get(1)?,
        description: row.get(2)?,
        status,
        priority,
        project_id: row.get(5)?,
        due_at: row.get(6)?,
        completed_at: row.get(7)?,
        subtasks: Vec::new(),
        sort_order: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

pub fn list_tasks(conn: &Connection, filter: Option<TaskFilter>) -> AppResult<Vec<Task>> {
    let mut clauses: Vec<String> = Vec::new();
    let mut bind_values: Vec<Value> = Vec::new();

    if let Some(f) = filter {
        if let Some(status) = f.status {
            clauses.push("status = ?".to_string());
            bind_values.push(Value::Text(status.as_str().to_string()));
        }
        if let Some(priority) = f.priority {
            clauses.push("priority = ?".to_string());
            bind_values.push(Value::Text(priority.as_str().to_string()));
        }
        if let Some(project_filter) = f.project_id {
            match project_filter {
                Some(project_id) => {
                    clauses.push("project_id = ?".to_string());
                    bind_values.push(Value::Text(project_id));
                }
                None => {
                    clauses.push("project_id IS NULL".to_string());
                }
            }
        }
        if let Some(has_due) = f.has_due_date {
            if has_due {
                clauses.push("due_at IS NOT NULL".to_string());
            } else {
                clauses.push("due_at IS NULL".to_string());
            }
        }
        if let Some(search) = f.search {
            let trimmed = search.trim().to_lowercase();
            if !trimmed.is_empty() {
                let pattern = escape_like_pattern(&trimmed);
                clauses.push(
                    "(LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(description) LIKE ? ESCAPE '\\')"
                        .to_string(),
                );
                bind_values.push(Value::Text(pattern.clone()));
                bind_values.push(Value::Text(pattern));
            }
        }
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let sql = format!(
        "SELECT id, title, description, status, priority, project_id, due_at, completed_at, sort_order, created_at, updated_at \
         FROM tasks {where_sql} \
         ORDER BY sort_order ASC, updated_at DESC, id ASC"
    );

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let rows = stmt
        .query_map(params_from_iter(bind_values), read_task_row)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut tasks = Vec::new();
    for row in rows {
        tasks.push(row.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }

    let task_ids: Vec<String> = tasks.iter().map(|t| t.id.clone()).collect();
    let mut subtask_map = load_subtasks_for_tasks(conn, &task_ids)?;
    for task in &mut tasks {
        if let Some(items) = subtask_map.remove(&task.id) {
            task.subtasks = items;
        }
    }

    Ok(tasks)
}

pub fn get_task(conn: &Connection, id: &str) -> AppResult<Option<Task>> {
    let mut task = conn
        .query_row(
            "SELECT id, title, description, status, priority, project_id, due_at, completed_at, sort_order, created_at, updated_at \
             FROM tasks WHERE id = ?1",
            params![id],
            read_task_row,
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    if let Some(ref mut record) = task {
        let mut map = load_subtasks_for_tasks(conn, &[record.id.clone()])?;
        if let Some(items) = map.remove(&record.id) {
            record.subtasks = items;
        }
    }

    Ok(task)
}

pub fn create_task(conn: &mut Connection, input: CreateTaskInput) -> AppResult<Task> {
    let title = require_non_empty(ENTITY, "title", &input.title, MAX_TITLE_CHARS)?;
    let description = normalize_text_limit(
        ENTITY,
        "description",
        input.description.as_deref().unwrap_or(""),
        MAX_CONTENT_CHARS,
    )?;
    let status = input.status.unwrap_or(TaskStatus::Todo);
    let priority = input.priority.unwrap_or(TaskPriority::Medium);
    let project_id = match input.project_id.flatten() {
        Some(raw) => normalize_optional_trimmed(ENTITY, "projectId", Some(raw), MAX_NAME_CHARS)?,
        None => None,
    };
    let due_at = match input.due_at.flatten() {
        Some(raw) => Some(parse_and_normalize_timestamp(ENTITY, "dueAt", &raw)?),
        None => None,
    };
    let timestamp = now_utc_iso();
    let completed_at = if status == TaskStatus::Done {
        Some(timestamp.clone())
    } else {
        None
    };
    let id = new_id("task");

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    if let Some(ref pid) = project_id {
        ensure_project_exists(&tx, pid)?;
    }

    let sort_order = match input.sort_order {
        Some(order) => order,
        None => tx
            .query_row(
                "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM tasks",
                [],
                |row| row.get(0),
            )
            .map_err(|err| AppError::from_sqlite(err, ENTITY))?,
    };

    tx.execute(
        r#"
        INSERT INTO tasks
            (id, title, description, status, priority, project_id, due_at, completed_at, sort_order, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        "#,
        params![
            id,
            title,
            description,
            status.as_str(),
            priority.as_str(),
            project_id,
            due_at,
            completed_at,
            sort_order,
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_task(conn, &id)?.ok_or_else(|| AppError::storage("Failed to read back created task."))
}

pub fn update_task(conn: &mut Connection, id: &str, input: UpdateTaskInput) -> AppResult<Task> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let existing = get_task(&tx, id)?.ok_or_else(|| AppError::not_found(ENTITY, id))?;

    let title = match input.title {
        Some(raw) => require_non_empty(ENTITY, "title", &raw, MAX_TITLE_CHARS)?,
        None => existing.title,
    };
    let description = match input.description {
        Some(raw) => normalize_text_limit(ENTITY, "description", &raw, MAX_CONTENT_CHARS)?,
        None => existing.description,
    };
    let next_status = input.status.unwrap_or(existing.status);
    let priority = input.priority.unwrap_or(existing.priority);
    let project_id = match input.project_id {
        None => existing.project_id,
        Some(None) => None,
        Some(Some(raw)) => {
            normalize_optional_trimmed(ENTITY, "projectId", Some(raw), MAX_NAME_CHARS)?
        }
    };
    let due_at = match input.due_at {
        None => existing.due_at,
        Some(None) => None,
        Some(Some(raw)) => Some(parse_and_normalize_timestamp(ENTITY, "dueAt", &raw)?),
    };
    let sort_order = input.sort_order.unwrap_or(existing.sort_order);
    let timestamp = now_utc_iso();

    let next_completed_at =
        if next_status == TaskStatus::Done && existing.status != TaskStatus::Done {
            Some(timestamp.clone())
        } else if next_status != TaskStatus::Done && existing.status == TaskStatus::Done {
            None
        } else {
            existing.completed_at
        };

    if let Some(ref pid) = project_id {
        ensure_project_exists(&tx, pid)?;
    }

    tx.execute(
        r#"
        UPDATE tasks
        SET title = ?1, description = ?2, status = ?3, priority = ?4, project_id = ?5,
            due_at = ?6, completed_at = ?7, sort_order = ?8, updated_at = ?9
        WHERE id = ?10
        "#,
        params![
            title,
            description,
            next_status.as_str(),
            priority.as_str(),
            project_id,
            due_at,
            next_completed_at,
            sort_order,
            timestamp,
            id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_task(conn, id)?.ok_or_else(|| AppError::storage("Failed to read back updated task."))
}

pub fn delete_task(conn: &mut Connection, id: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let affected = tx
        .execute("DELETE FROM tasks WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    if affected == 0 {
        return Err(AppError::not_found(ENTITY, id));
    }
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn list_projects(conn: &Connection) -> AppResult<Vec<TaskProject>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, sort_order, color, created_at, updated_at \
             FROM task_projects ORDER BY sort_order ASC, name COLLATE NOCASE ASC",
        )
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;

    let rows = stmt
        .query_map([], |row| {
            let color_raw: String = row.get(3)?;
            Ok(TaskProject {
                id: row.get(0)?,
                name: row.get(1)?,
                sort_order: row.get(2)?,
                color: AccentTone::from_db(&color_raw),
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;

    let mut projects = Vec::new();
    for row in rows {
        projects.push(row.map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?);
    }
    Ok(projects)
}

pub fn create_project(
    conn: &mut Connection,
    input: CreateTaskProjectInput,
) -> AppResult<TaskProject> {
    let name = require_non_empty(PROJECT_ENTITY, "name", &input.name, MAX_NAME_CHARS)?;
    let color = input.color.unwrap_or(AccentTone::Accent);
    let timestamp = now_utc_iso();
    let id = new_id("project");

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;

    let duplicate: Option<String> = tx
        .query_row(
            "SELECT id FROM task_projects WHERE LOWER(name) = LOWER(?1)",
            params![name],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;

    if let Some(existing_id) = duplicate {
        return Err(AppError::conflict(
            PROJECT_ENTITY,
            format!("Project \"{name}\" already exists."),
            Some(existing_id),
        ));
    }

    let next_order: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM task_projects",
            [],
            |row| row.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;

    tx.execute(
        r#"
        INSERT INTO task_projects (id, name, sort_order, color, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        "#,
        params![id, name, next_order, color.as_str(), timestamp, timestamp],
    )
    .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;

    Ok(TaskProject {
        id,
        name,
        sort_order: next_order,
        color,
        created_at: timestamp.clone(),
        updated_at: timestamp,
    })
}

#[allow(dead_code)]
pub fn delete_project(conn: &mut Connection, id: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;
    let affected = tx
        .execute("DELETE FROM task_projects WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))?;
    if affected == 0 {
        return Err(AppError::not_found(PROJECT_ENTITY, id));
    }
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, PROJECT_ENTITY))
}

pub fn add_subtask(
    conn: &mut Connection,
    task_id: &str,
    title: &str,
    completed: bool,
) -> AppResult<Task> {
    let clean_title = require_non_empty(SUBTASK_ENTITY, "title", title, MAX_TITLE_CHARS)?;
    let timestamp = now_utc_iso();
    let subtask_id = new_id("subtask");

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    let task_exists: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM tasks WHERE id = ?1",
            params![task_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    if task_exists.is_none() {
        return Err(AppError::not_found(ENTITY, task_id));
    }

    let next_order: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM subtasks WHERE task_id = ?1",
            params![task_id],
            |row| row.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    tx.execute(
        r#"
        INSERT INTO subtasks (id, task_id, title, completed, sort_order, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        "#,
        params![
            subtask_id,
            task_id,
            clean_title,
            if completed { 1_i64 } else { 0_i64 },
            next_order,
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    tx.execute(
        "UPDATE tasks SET updated_at = ?1 WHERE id = ?2",
        params![timestamp, task_id],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    get_task(conn, task_id)?.ok_or_else(|| AppError::not_found(ENTITY, task_id))
}

pub fn toggle_subtask(conn: &mut Connection, task_id: &str, subtask_id: &str) -> AppResult<Task> {
    let timestamp = now_utc_iso();

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    let task_exists: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM tasks WHERE id = ?1",
            params![task_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    if task_exists.is_none() {
        return Err(AppError::not_found(ENTITY, task_id));
    }

    let affected = tx
        .execute(
            "UPDATE subtasks SET completed = CASE WHEN completed = 0 THEN 1 ELSE 0 END, updated_at = ?1 \
             WHERE id = ?2 AND task_id = ?3",
            params![timestamp, subtask_id, task_id],
        )
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;
    if affected == 0 {
        return Err(AppError::not_found(SUBTASK_ENTITY, subtask_id));
    }

    tx.execute(
        "UPDATE tasks SET updated_at = ?1 WHERE id = ?2",
        params![timestamp, task_id],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    get_task(conn, task_id)?.ok_or_else(|| AppError::not_found(ENTITY, task_id))
}

pub fn delete_subtask(conn: &mut Connection, task_id: &str, subtask_id: &str) -> AppResult<Task> {
    let timestamp = now_utc_iso();

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    let task_exists: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM tasks WHERE id = ?1",
            params![task_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    if task_exists.is_none() {
        return Err(AppError::not_found(ENTITY, task_id));
    }

    let affected = tx
        .execute(
            "DELETE FROM subtasks WHERE id = ?1 AND task_id = ?2",
            params![subtask_id, task_id],
        )
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;
    if affected == 0 {
        return Err(AppError::not_found(SUBTASK_ENTITY, subtask_id));
    }

    // Compact sort_order values atomically inside the same transaction.
    let remaining_ids: Vec<String> = {
        let mut stmt = tx
            .prepare(
                "SELECT id FROM subtasks WHERE task_id = ?1 ORDER BY sort_order ASC, created_at ASC, id ASC",
            )
            .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;
        let rows = stmt
            .query_map(params![task_id], |row| row.get::<_, String>(0))
            .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;
        let mut ids = Vec::new();
        for row in rows {
            ids.push(row.map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?);
        }
        ids
    };

    {
        let mut update_stmt = tx
            .prepare("UPDATE subtasks SET sort_order = ?1 WHERE id = ?2 AND task_id = ?3")
            .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;
        for (idx, sid) in remaining_ids.iter().enumerate() {
            update_stmt
                .execute(params![idx as i64, sid, task_id])
                .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;
        }
    }

    tx.execute(
        "UPDATE tasks SET updated_at = ?1 WHERE id = ?2",
        params![timestamp, task_id],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, SUBTASK_ENTITY))?;

    get_task(conn, task_id)?.ok_or_else(|| AppError::not_found(ENTITY, task_id))
}

pub fn reorder_tasks(conn: &mut Connection, ordered_ids: &[String]) -> AppResult<Vec<Task>> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let current_ids: Vec<String> = {
        let mut stmt = tx
            .prepare("SELECT id FROM tasks ORDER BY sort_order ASC, updated_at DESC, id ASC")
            .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        let mut ids = Vec::new();
        for row in rows {
            ids.push(row.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
        }
        ids
    };

    let mut rank: HashMap<String, i64> = HashMap::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (idx, id) in ordered_ids.iter().enumerate() {
        if seen.insert(id.clone()) {
            rank.insert(id.clone(), idx as i64);
        }
    }

    let mut next_fallback = ordered_ids.len() as i64;
    {
        let mut stmt = tx
            .prepare("UPDATE tasks SET sort_order = ?1 WHERE id = ?2")
            .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        for id in &current_ids {
            let order = match rank.get(id) {
                Some(&assigned) => assigned,
                None => {
                    let val = next_fallback;
                    next_fallback += 1;
                    val
                }
            };
            stmt.execute(params![order, id])
                .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
        }
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    list_tasks(conn, None)
}
