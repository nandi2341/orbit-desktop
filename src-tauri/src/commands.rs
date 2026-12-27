use tauri::State;

use crate::db::{calendar, notes, settings, tasks, themes, AppDatabaseState};
use crate::error::AppResult;
use crate::models::{
    AppSettings, BackupSummary, CalendarEvent, CalendarEventFilter, CreateCalendarEventInput,
    CreateNoteFolderInput, CreateNoteInput, CreateNoteTagInput, CreateTaskInput,
    CreateTaskProjectInput, DatabaseHealth, Note, NoteFilter, NoteFolder, NoteTag, Task,
    TaskFilter, TaskProject, ThemeDefinition, UpdateAppSettingsInput, UpdateCalendarEventInput,
    UpdateNoteInput, UpdateTaskInput,
};

// --- Database Health & Safe Backup ---

#[tauri::command]
pub fn get_database_health(state: State<'_, AppDatabaseState>) -> DatabaseHealth {
    state.health()
}

#[tauri::command]
pub fn create_database_backup(state: State<'_, AppDatabaseState>) -> AppResult<BackupSummary> {
    state.database()?.create_backup()
}

// --- Notes ---

#[tauri::command]
pub fn notes_list(
    state: State<'_, AppDatabaseState>,
    filter: Option<NoteFilter>,
) -> AppResult<Vec<Note>> {
    state
        .database()?
        .with_conn(|conn| notes::list_notes(conn, filter))
}

#[tauri::command]
pub fn notes_get(state: State<'_, AppDatabaseState>, id: String) -> AppResult<Option<Note>> {
    state
        .database()?
        .with_conn(|conn| notes::get_note(conn, &id))
}

#[tauri::command]
pub fn notes_create(state: State<'_, AppDatabaseState>, input: CreateNoteInput) -> AppResult<Note> {
    state
        .database()?
        .with_conn_mut(|conn| notes::create_note(conn, input))
}

#[tauri::command]
pub fn notes_update(
    state: State<'_, AppDatabaseState>,
    id: String,
    input: UpdateNoteInput,
) -> AppResult<Note> {
    state
        .database()?
        .with_conn_mut(|conn| notes::update_note(conn, &id, input))
}

#[tauri::command]
pub fn notes_delete(state: State<'_, AppDatabaseState>, id: String) -> AppResult<()> {
    state
        .database()?
        .with_conn_mut(|conn| notes::delete_note(conn, &id))
}

#[tauri::command]
pub fn notes_list_folders(state: State<'_, AppDatabaseState>) -> AppResult<Vec<NoteFolder>> {
    state.database()?.with_conn(notes::list_folders)
}

#[tauri::command]
pub fn notes_create_folder(
    state: State<'_, AppDatabaseState>,
    input: CreateNoteFolderInput,
) -> AppResult<NoteFolder> {
    state
        .database()?
        .with_conn_mut(|conn| notes::create_folder(conn, input))
}

#[tauri::command]
pub fn notes_list_tags(state: State<'_, AppDatabaseState>) -> AppResult<Vec<NoteTag>> {
    state.database()?.with_conn(notes::list_tags)
}

#[tauri::command]
pub fn notes_create_tag(
    state: State<'_, AppDatabaseState>,
    input: CreateNoteTagInput,
) -> AppResult<NoteTag> {
    state
        .database()?
        .with_conn_mut(|conn| notes::create_tag(conn, input))
}

// --- Tasks ---

#[tauri::command]
pub fn tasks_list(
    state: State<'_, AppDatabaseState>,
    filter: Option<TaskFilter>,
) -> AppResult<Vec<Task>> {
    state
        .database()?
        .with_conn(|conn| tasks::list_tasks(conn, filter))
}

#[tauri::command]
pub fn tasks_get(state: State<'_, AppDatabaseState>, id: String) -> AppResult<Option<Task>> {
    state
        .database()?
        .with_conn(|conn| tasks::get_task(conn, &id))
}

#[tauri::command]
pub fn tasks_create(state: State<'_, AppDatabaseState>, input: CreateTaskInput) -> AppResult<Task> {
    state
        .database()?
        .with_conn_mut(|conn| tasks::create_task(conn, input))
}

#[tauri::command]
pub fn tasks_update(
    state: State<'_, AppDatabaseState>,
    id: String,
    input: UpdateTaskInput,
) -> AppResult<Task> {
    state
        .database()?
        .with_conn_mut(|conn| tasks::update_task(conn, &id, input))
}

#[tauri::command]
pub fn tasks_delete(state: State<'_, AppDatabaseState>, id: String) -> AppResult<()> {
    state
        .database()?
        .with_conn_mut(|conn| tasks::delete_task(conn, &id))
}

#[tauri::command]
pub fn tasks_list_projects(state: State<'_, AppDatabaseState>) -> AppResult<Vec<TaskProject>> {
    state.database()?.with_conn(tasks::list_projects)
}

#[tauri::command]
pub fn tasks_create_project(
    state: State<'_, AppDatabaseState>,
    input: CreateTaskProjectInput,
) -> AppResult<TaskProject> {
    state
        .database()?
        .with_conn_mut(|conn| tasks::create_project(conn, input))
}

#[tauri::command]
pub fn tasks_add_subtask(
    state: State<'_, AppDatabaseState>,
    task_id: String,
    title: String,
    completed: Option<bool>,
) -> AppResult<Task> {
    state.database()?.with_conn_mut(|conn| {
        tasks::add_subtask(conn, &task_id, &title, completed.unwrap_or(false))
    })
}

#[tauri::command]
pub fn tasks_toggle_subtask(
    state: State<'_, AppDatabaseState>,
    task_id: String,
    subtask_id: String,
) -> AppResult<Task> {
    state
        .database()?
        .with_conn_mut(|conn| tasks::toggle_subtask(conn, &task_id, &subtask_id))
}

#[tauri::command]
pub fn tasks_delete_subtask(
    state: State<'_, AppDatabaseState>,
    task_id: String,
    subtask_id: String,
) -> AppResult<Task> {
    state
        .database()?
        .with_conn_mut(|conn| tasks::delete_subtask(conn, &task_id, &subtask_id))
}

#[tauri::command]
pub fn tasks_reorder(
    state: State<'_, AppDatabaseState>,
    ordered_ids: Vec<String>,
) -> AppResult<Vec<Task>> {
    state
        .database()?
        .with_conn_mut(|conn| tasks::reorder_tasks(conn, &ordered_ids))
}

// --- Calendar ---

#[tauri::command]
pub fn calendar_list(
    state: State<'_, AppDatabaseState>,
    filter: Option<CalendarEventFilter>,
) -> AppResult<Vec<CalendarEvent>> {
    state
        .database()?
        .with_conn(|conn| calendar::list_events(conn, filter))
}

#[tauri::command]
pub fn calendar_get(
    state: State<'_, AppDatabaseState>,
    id: String,
) -> AppResult<Option<CalendarEvent>> {
    state
        .database()?
        .with_conn(|conn| calendar::get_event(conn, &id))
}

#[tauri::command]
pub fn calendar_create(
    state: State<'_, AppDatabaseState>,
    input: CreateCalendarEventInput,
) -> AppResult<CalendarEvent> {
    state
        .database()?
        .with_conn_mut(|conn| calendar::create_event(conn, input))
}

#[tauri::command]
pub fn calendar_update(
    state: State<'_, AppDatabaseState>,
    id: String,
    input: UpdateCalendarEventInput,
) -> AppResult<CalendarEvent> {
    state
        .database()?
        .with_conn_mut(|conn| calendar::update_event(conn, &id, input))
}

#[tauri::command]
pub fn calendar_delete(state: State<'_, AppDatabaseState>, id: String) -> AppResult<()> {
    state
        .database()?
        .with_conn_mut(|conn| calendar::delete_event(conn, &id))
}

// --- Settings ---

#[tauri::command]
pub fn settings_get(state: State<'_, AppDatabaseState>) -> AppResult<AppSettings> {
    state.database()?.with_conn(settings::get_settings)
}

#[tauri::command]
pub fn settings_update(
    state: State<'_, AppDatabaseState>,
    input: UpdateAppSettingsInput,
) -> AppResult<AppSettings> {
    state
        .database()?
        .with_conn_mut(|conn| settings::update_settings(conn, input))
}

// --- Themes ---

#[tauri::command]
pub fn themes_list(state: State<'_, AppDatabaseState>) -> AppResult<Vec<ThemeDefinition>> {
    state.database()?.with_conn(themes::list_themes)
}

#[tauri::command]
pub fn themes_get(
    state: State<'_, AppDatabaseState>,
    id: String,
) -> AppResult<Option<ThemeDefinition>> {
    state
        .database()?
        .with_conn(|conn| themes::get_theme(conn, &id))
}

#[tauri::command]
pub fn themes_save(
    state: State<'_, AppDatabaseState>,
    theme: ThemeDefinition,
) -> AppResult<ThemeDefinition> {
    state
        .database()?
        .with_conn_mut(|conn| themes::save_theme(conn, theme))
}

#[tauri::command]
pub fn themes_delete(state: State<'_, AppDatabaseState>, id: String) -> AppResult<()> {
    state
        .database()?
        .with_conn_mut(|conn| themes::delete_theme(conn, &id))
}
