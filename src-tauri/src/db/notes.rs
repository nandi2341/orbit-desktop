use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use std::collections::HashMap;

use crate::error::{AppError, AppResult};
use crate::models::{
    AccentTone, CreateNoteFolderInput, CreateNoteInput, CreateNoteTagInput, Note, NoteFilter,
    NoteFolder, NoteTag, UpdateNoteInput,
};
use crate::validation::{
    deduplicate_ids, escape_like_pattern, new_id, normalize_optional_trimmed, normalize_text_limit,
    now_utc_iso, parse_and_normalize_timestamp, require_non_empty, MAX_CONTENT_CHARS,
    MAX_NAME_CHARS, MAX_TITLE_CHARS,
};

const ENTITY: &str = "Note";
const FOLDER_ENTITY: &str = "NoteFolder";
const TAG_ENTITY: &str = "NoteTag";

fn ensure_folder_exists(conn: &Connection, folder_id: &str) -> AppResult<()> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM note_folders WHERE id = ?1",
            params![folder_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    if exists.is_none() {
        return Err(AppError::not_found(FOLDER_ENTITY, folder_id));
    }
    Ok(())
}

fn ensure_tags_exist(conn: &Connection, tag_ids: &[String]) -> AppResult<()> {
    if tag_ids.is_empty() {
        return Ok(());
    }
    let placeholders = std::iter::repeat("?")
        .take(tag_ids.len())
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!("SELECT id FROM tags WHERE id IN ({placeholders})");
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;
    let rows = stmt
        .query_map(params_from_iter(tag_ids.iter()), |row| {
            row.get::<_, String>(0)
        })
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;

    let mut found = std::collections::HashSet::with_capacity(tag_ids.len());
    for row in rows {
        found.insert(row.map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?);
    }

    for id in tag_ids {
        if !found.contains(id) {
            return Err(AppError::not_found(TAG_ENTITY, id));
        }
    }
    Ok(())
}

fn load_tag_ids_for_notes(
    conn: &Connection,
    note_ids: &[String],
) -> AppResult<HashMap<String, Vec<String>>> {
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    if note_ids.is_empty() {
        return Ok(map);
    }

    let placeholders = std::iter::repeat("?")
        .take(note_ids.len())
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!(
        "SELECT nt.note_id, nt.tag_id FROM note_tags nt INNER JOIN tags t ON t.id = nt.tag_id WHERE nt.note_id IN ({placeholders}) ORDER BY LOWER(t.name) ASC, nt.tag_id ASC"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, "note_tags"))?;
    let rows = stmt
        .query_map(params_from_iter(note_ids.iter()), |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|err| AppError::from_sqlite(err, "note_tags"))?;

    for row in rows {
        let (note_id, tag_id) = row.map_err(|err| AppError::from_sqlite(err, "note_tags"))?;
        map.entry(note_id).or_default().push(tag_id);
    }
    Ok(map)
}

fn read_note_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Note> {
    Ok(Note {
        id: row.get(0)?,
        title: row.get(1)?,
        content: row.get(2)?,
        folder_id: row.get(3)?,
        tag_ids: Vec::new(),
        pinned: row.get::<_, i64>(4)? != 0,
        favorite: row.get::<_, i64>(5)? != 0,
        archived: row.get::<_, i64>(6)? != 0,
        trashed_at: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

pub fn list_notes(conn: &Connection, filter: Option<NoteFilter>) -> AppResult<Vec<Note>> {
    let mut clauses: Vec<String> = Vec::new();
    let mut bind_values: Vec<Value> = Vec::new();

    if let Some(f) = filter {
        if let Some(trashed) = f.trashed {
            if trashed {
                clauses.push("n.trashed_at IS NOT NULL".to_string());
            } else {
                clauses.push("n.trashed_at IS NULL".to_string());
            }
        }
        if let Some(archived) = f.archived {
            clauses.push("n.archived = ?".to_string());
            bind_values.push(Value::Integer(if archived { 1 } else { 0 }));
        }
        if let Some(favorite) = f.favorite {
            clauses.push("n.favorite = ?".to_string());
            bind_values.push(Value::Integer(if favorite { 1 } else { 0 }));
        }
        if let Some(pinned) = f.pinned {
            clauses.push("n.pinned = ?".to_string());
            bind_values.push(Value::Integer(if pinned { 1 } else { 0 }));
        }
        if let Some(folder_filter) = f.folder_id {
            match folder_filter {
                Some(folder_id) => {
                    clauses.push("n.folder_id = ?".to_string());
                    bind_values.push(Value::Text(folder_id));
                }
                None => {
                    clauses.push("n.folder_id IS NULL".to_string());
                }
            }
        }
        if let Some(tag_id) = f.tag_id {
            clauses.push(
                "EXISTS (SELECT 1 FROM note_tags nt WHERE nt.note_id = n.id AND nt.tag_id = ?)"
                    .to_string(),
            );
            bind_values.push(Value::Text(tag_id));
        }
        if let Some(search) = f.search {
            let trimmed = search.trim().to_lowercase();
            if !trimmed.is_empty() {
                let pattern = escape_like_pattern(&trimmed);
                clauses.push(
                    "(LOWER(n.title) LIKE ? ESCAPE '\\' OR LOWER(n.content) LIKE ? ESCAPE '\\')"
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
        "SELECT n.id, n.title, n.content, n.folder_id, n.pinned, n.favorite, n.archived, n.trashed_at, n.created_at, n.updated_at \
         FROM notes n {where_sql} \
         ORDER BY n.pinned DESC, n.updated_at DESC, n.id ASC"
    );

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let rows = stmt
        .query_map(params_from_iter(bind_values), read_note_row)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut notes = Vec::new();
    for row in rows {
        notes.push(row.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }

    let note_ids: Vec<String> = notes.iter().map(|n| n.id.clone()).collect();
    let mut tags_map = load_tag_ids_for_notes(conn, &note_ids)?;
    for note in &mut notes {
        if let Some(ids) = tags_map.remove(&note.id) {
            note.tag_ids = ids;
        }
    }

    Ok(notes)
}

pub fn get_note(conn: &Connection, id: &str) -> AppResult<Option<Note>> {
    let mut note = conn
        .query_row(
            "SELECT id, title, content, folder_id, pinned, favorite, archived, trashed_at, created_at, updated_at \
             FROM notes WHERE id = ?1",
            params![id],
            read_note_row,
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    if let Some(ref mut record) = note {
        let mut tags_map = load_tag_ids_for_notes(conn, &[record.id.clone()])?;
        if let Some(ids) = tags_map.remove(&record.id) {
            record.tag_ids = ids;
        }
    }
    Ok(note)
}

pub fn create_note(conn: &mut Connection, input: CreateNoteInput) -> AppResult<Note> {
    let title = require_non_empty(ENTITY, "title", &input.title, MAX_TITLE_CHARS)?;
    let content = normalize_text_limit(
        ENTITY,
        "content",
        input.content.as_deref().unwrap_or(""),
        MAX_CONTENT_CHARS,
    )?;
    let folder_id = match input.folder_id.flatten() {
        Some(raw) => normalize_optional_trimmed(ENTITY, "folderId", Some(raw), MAX_NAME_CHARS)?,
        None => None,
    };
    let tag_ids = deduplicate_ids(&input.tag_ids.unwrap_or_default());
    let trashed_at = match input.trashed_at.flatten() {
        Some(raw) => Some(parse_and_normalize_timestamp(ENTITY, "trashedAt", &raw)?),
        None => None,
    };
    let pinned = input.pinned.unwrap_or(false);
    let favorite = input.favorite.unwrap_or(false);
    let archived = input.archived.unwrap_or(false);
    let id = new_id("note");
    let timestamp = now_utc_iso();

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    if let Some(ref fid) = folder_id {
        ensure_folder_exists(&tx, fid)?;
    }
    ensure_tags_exist(&tx, &tag_ids)?;

    tx.execute(
        r#"
        INSERT INTO notes
            (id, title, content, folder_id, pinned, favorite, archived, trashed_at, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        "#,
        params![
            id,
            title,
            content,
            folder_id,
            if pinned { 1_i64 } else { 0_i64 },
            if favorite { 1_i64 } else { 0_i64 },
            if archived { 1_i64 } else { 0_i64 },
            trashed_at,
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    if !tag_ids.is_empty() {
        let mut stmt = tx
            .prepare("INSERT INTO note_tags (note_id, tag_id) VALUES (?1, ?2)")
            .map_err(|err| AppError::from_sqlite(err, "note_tags"))?;
        for tag_id in &tag_ids {
            stmt.execute(params![id, tag_id])
                .map_err(|err| AppError::from_sqlite(err, "note_tags"))?;
        }
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_note(conn, &id)?.ok_or_else(|| AppError::storage("Failed to read back created note."))
}

pub fn update_note(conn: &mut Connection, id: &str, input: UpdateNoteInput) -> AppResult<Note> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let existing = get_note(&tx, id)?.ok_or_else(|| AppError::not_found(ENTITY, id))?;

    let title = match input.title {
        Some(raw) => require_non_empty(ENTITY, "title", &raw, MAX_TITLE_CHARS)?,
        None => existing.title,
    };
    let content = match input.content {
        Some(raw) => normalize_text_limit(ENTITY, "content", &raw, MAX_CONTENT_CHARS)?,
        None => existing.content,
    };
    let folder_id = match input.folder_id {
        None => existing.folder_id,
        Some(None) => None,
        Some(Some(raw)) => {
            normalize_optional_trimmed(ENTITY, "folderId", Some(raw), MAX_NAME_CHARS)?
        }
    };
    let trashed_at = match input.trashed_at {
        None => existing.trashed_at,
        Some(None) => None,
        Some(Some(raw)) => Some(parse_and_normalize_timestamp(ENTITY, "trashedAt", &raw)?),
    };
    let pinned = input.pinned.unwrap_or(existing.pinned);
    let favorite = input.favorite.unwrap_or(existing.favorite);
    let archived = input.archived.unwrap_or(existing.archived);
    let next_tag_ids = input.tag_ids.map(|ids| deduplicate_ids(&ids));
    let timestamp = now_utc_iso();

    if let Some(ref fid) = folder_id {
        ensure_folder_exists(&tx, fid)?;
    }
    if let Some(ref tags) = next_tag_ids {
        ensure_tags_exist(&tx, tags)?;
    }

    tx.execute(
        r#"
        UPDATE notes
        SET title = ?1, content = ?2, folder_id = ?3, pinned = ?4, favorite = ?5,
            archived = ?6, trashed_at = ?7, updated_at = ?8
        WHERE id = ?9
        "#,
        params![
            title,
            content,
            folder_id,
            if pinned { 1_i64 } else { 0_i64 },
            if favorite { 1_i64 } else { 0_i64 },
            if archived { 1_i64 } else { 0_i64 },
            trashed_at,
            timestamp,
            id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    if let Some(ref tags) = next_tag_ids {
        tx.execute("DELETE FROM note_tags WHERE note_id = ?1", params![id])
            .map_err(|err| AppError::from_sqlite(err, "note_tags"))?;
        let mut stmt = tx
            .prepare("INSERT INTO note_tags (note_id, tag_id) VALUES (?1, ?2)")
            .map_err(|err| AppError::from_sqlite(err, "note_tags"))?;
        for tag_id in tags {
            stmt.execute(params![id, tag_id])
                .map_err(|err| AppError::from_sqlite(err, "note_tags"))?;
        }
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_note(conn, id)?.ok_or_else(|| AppError::storage("Failed to read back updated note."))
}

pub fn delete_note(conn: &mut Connection, id: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let affected = tx
        .execute("DELETE FROM notes WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    if affected == 0 {
        return Err(AppError::not_found(ENTITY, id));
    }
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

pub fn list_folders(conn: &Connection) -> AppResult<Vec<NoteFolder>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, parent_id, sort_order, color, created_at, updated_at \
             FROM note_folders ORDER BY sort_order ASC, name COLLATE NOCASE ASC",
        )
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    let rows = stmt
        .query_map([], |row| {
            let color_raw: String = row.get(4)?;
            Ok(NoteFolder {
                id: row.get(0)?,
                name: row.get(1)?,
                parent_id: row.get(2)?,
                sort_order: row.get(3)?,
                color: AccentTone::from_db(&color_raw),
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    let mut folders = Vec::new();
    for row in rows {
        folders.push(row.map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?);
    }
    Ok(folders)
}

pub fn create_folder(conn: &mut Connection, input: CreateNoteFolderInput) -> AppResult<NoteFolder> {
    let name = require_non_empty(FOLDER_ENTITY, "name", &input.name, MAX_NAME_CHARS)?;
    let parent_id =
        normalize_optional_trimmed(FOLDER_ENTITY, "parentId", input.parent_id, MAX_NAME_CHARS)?;
    let color = input.color.unwrap_or(AccentTone::Accent);
    let timestamp = now_utc_iso();
    let id = new_id("folder");

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    let duplicate: Option<String> = tx
        .query_row(
            "SELECT id FROM note_folders WHERE LOWER(name) = LOWER(?1)",
            params![name],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    if let Some(existing_id) = duplicate {
        return Err(AppError::conflict(
            FOLDER_ENTITY,
            format!("Folder \"{name}\" already exists."),
            Some(existing_id),
        ));
    }

    if let Some(ref pid) = parent_id {
        ensure_folder_exists(&tx, pid)?;
    }

    let next_order: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM note_folders",
            [],
            |row| row.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    tx.execute(
        r#"
        INSERT INTO note_folders (id, name, parent_id, sort_order, color, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        "#,
        params![
            id,
            name,
            parent_id,
            next_order,
            color.as_str(),
            timestamp,
            timestamp
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;

    Ok(NoteFolder {
        id,
        name,
        parent_id,
        sort_order: next_order,
        color,
        created_at: timestamp.clone(),
        updated_at: timestamp,
    })
}

#[allow(dead_code)]
pub fn delete_folder(conn: &mut Connection, id: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    let affected = tx
        .execute("DELETE FROM note_folders WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))?;
    if affected == 0 {
        return Err(AppError::not_found(FOLDER_ENTITY, id));
    }
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, FOLDER_ENTITY))
}

pub fn list_tags(conn: &Connection) -> AppResult<Vec<NoteTag>> {
    let mut stmt = conn
        .prepare("SELECT id, name, color FROM tags ORDER BY name COLLATE NOCASE ASC")
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;

    let rows = stmt
        .query_map([], |row| {
            let color_raw: String = row.get(2)?;
            Ok(NoteTag {
                id: row.get(0)?,
                name: row.get(1)?,
                color: AccentTone::from_db(&color_raw),
            })
        })
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;

    let mut tags = Vec::new();
    for row in rows {
        tags.push(row.map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?);
    }
    Ok(tags)
}

pub fn create_tag(conn: &mut Connection, input: CreateNoteTagInput) -> AppResult<NoteTag> {
    let name = require_non_empty(TAG_ENTITY, "name", &input.name, MAX_NAME_CHARS)?;
    let color = input.color.unwrap_or(AccentTone::Accent);

    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;

    // Match in-memory contract: creating a tag whose name already exists (case-insensitive)
    // returns the existing tag idempotently.
    let existing: Option<NoteTag> = tx
        .query_row(
            "SELECT id, name, color FROM tags WHERE LOWER(name) = LOWER(?1)",
            params![name],
            |row| {
                let color_raw: String = row.get(2)?;
                Ok(NoteTag {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    color: AccentTone::from_db(&color_raw),
                })
            },
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;

    if let Some(tag) = existing {
        return Ok(tag);
    }

    let id = new_id("tag");
    tx.execute(
        "INSERT INTO tags (id, name, color) VALUES (?1, ?2, ?3)",
        params![id, name, color.as_str()],
    )
    .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;

    Ok(NoteTag { id, name, color })
}

#[allow(dead_code)]
pub fn delete_tag(conn: &mut Connection, id: &str) -> AppResult<()> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;
    let affected = tx
        .execute("DELETE FROM tags WHERE id = ?1", params![id])
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))?;
    if affected == 0 {
        return Err(AppError::not_found(TAG_ENTITY, id));
    }
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, TAG_ENTITY))
}
