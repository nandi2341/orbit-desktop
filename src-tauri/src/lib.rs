pub mod commands;
pub mod db;
pub mod error;
pub mod models;
pub mod validation;

use tauri::Manager;

use crate::db::{AppDatabaseState, Database, DATABASE_FILENAME};
use crate::error::AppError;

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let db_state = match app.path().app_data_dir() {
                Ok(app_dir) => {
                    let db_path = app_dir.join(DATABASE_FILENAME);
                    match Database::open_at(&db_path) {
                        Ok(db) => AppDatabaseState::ready(db),
                        Err(err) => AppDatabaseState::failed(err),
                    }
                }
                Err(_) => AppDatabaseState::failed(AppError::storage(
                    "Could not resolve the per-user application data directory.",
                )),
            };
            app.manage(db_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_database_health,
            commands::create_database_backup,
            commands::notes_list,
            commands::notes_get,
            commands::notes_create,
            commands::notes_update,
            commands::notes_delete,
            commands::notes_list_folders,
            commands::notes_create_folder,
            commands::notes_list_tags,
            commands::notes_create_tag,
            commands::tasks_list,
            commands::tasks_get,
            commands::tasks_create,
            commands::tasks_update,
            commands::tasks_delete,
            commands::tasks_list_projects,
            commands::tasks_create_project,
            commands::tasks_add_subtask,
            commands::tasks_toggle_subtask,
            commands::tasks_delete_subtask,
            commands::tasks_reorder,
            commands::calendar_list,
            commands::calendar_get,
            commands::calendar_create,
            commands::calendar_update,
            commands::calendar_delete,
            commands::settings_get,
            commands::settings_update,
            commands::themes_list,
            commands::themes_get,
            commands::themes_save,
            commands::themes_delete,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ORBIT desktop application");
}
