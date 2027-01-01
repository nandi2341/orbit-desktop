pub mod calendar;
pub mod desktop_customization;
pub mod focus;
pub mod habits;
pub mod listening_stats;
pub mod lyrics;
pub mod media;
pub mod migrations;
pub mod music;
pub mod notes;
pub mod orbit_bar;
pub mod playback;
pub mod scanner;
pub mod settings;
pub mod tasks;
pub mod themes;
pub mod widget_center;
pub mod youtube;

use rusqlite::backup::Backup;
use rusqlite::Connection;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crate::error::{AppError, AppResult};
use crate::models::{BackupSummary, DatabaseHealth};
use crate::validation::now_utc_iso;

pub const DATABASE_FILENAME: &str = "orbit.db";
const BACKUPS_DIRNAME: &str = "backups";
const BUSY_TIMEOUT_MS: u64 = 5_000;

/// Thread-safe, centralized SQLite connection manager.
/// Keeps the filesystem path private so it is never exposed across IPC.
pub struct Database {
    conn: Mutex<Connection>,
    db_path: Option<PathBuf>,
}

/// Managed Tauri state holding either the initialized database or a sanitized
/// startup error so the desktop window can report recovery information instead
/// of panicking, deleting, or silently overwriting a damaged database file.
/// Uses `Arc` so async IPC commands can offload blocking SQLite calls safely
/// via `tauri::async_runtime::spawn_blocking`.
#[derive(Clone)]
pub struct AppDatabaseState {
    inner: Arc<Result<Database, AppError>>,
}

impl AppDatabaseState {
    pub fn ready(db: Database) -> Self {
        Self {
            inner: Arc::new(Ok(db)),
        }
    }

    pub fn failed(err: AppError) -> Self {
        Self {
            inner: Arc::new(Err(err)),
        }
    }

    pub fn database(&self) -> AppResult<&Database> {
        match self.inner.as_ref() {
            Ok(db) => Ok(db),
            Err(err) => Err(err.clone()),
        }
    }

    pub fn health(&self) -> DatabaseHealth {
        match self.inner.as_ref() {
            Ok(db) => db.health(),
            Err(err) => DatabaseHealth {
                ready: false,
                schema_version: None,
                journal_mode: None,
                error_code: Some(err.code.as_str().to_string()),
                message: Some(err.message.clone()),
            },
        }
    }
}

impl Database {
    /// Opens (or safely creates) the SQLite database inside the provided file path,
    /// applies PRAGMAs, verifies integrity, takes a WAL-consistent backup prior to
    /// schema upgrades, and executes transactional migrations.
    pub fn open_at(path: &Path) -> AppResult<Self> {
        let parent = path
            .parent()
            .ok_or_else(|| AppError::storage("Could not resolve local database directory."))?;

        fs::create_dir_all(parent)
            .map_err(|_| AppError::storage("Could not create local application data directory."))?;

        let existed_with_data = fs::metadata(path)
            .map(|meta| meta.len() > 0)
            .unwrap_or(false);

        let mut conn =
            Connection::open(path).map_err(|err| AppError::from_sqlite(err, "database open"))?;

        configure_connection(&conn, true)?;

        if existed_with_data {
            verify_quick_integrity(&conn)?;
        }

        let (current_version, needs_migration) = migrations::inspect_schema_compatibility(&conn)?;

        if existed_with_data && current_version > 0 && needs_migration {
            let backup_dir = parent.join(BACKUPS_DIRNAME);
            let stamp = compact_timestamp_for_filename(&now_utc_iso());
            let backup_name = format!(
                "orbit-pre-migration-v{current_version}-to-v{}-{stamp}.db",
                migrations::LATEST_SCHEMA_VERSION
            );
            create_backup_file(&conn, &backup_dir, &backup_name)?;
        }

        migrations::run_migrations(&mut conn)?;

        Ok(Self {
            conn: Mutex::new(conn),
            db_path: Some(path.to_path_buf()),
        })
    }

    /// Opens an isolated in-memory SQLite database for automated Rust unit tests.
    pub fn open_in_memory() -> AppResult<Self> {
        let mut conn = Connection::open_in_memory()
            .map_err(|err| AppError::from_sqlite(err, "in-memory database open"))?;
        configure_connection(&conn, false)?;
        migrations::run_migrations(&mut conn)?;

        Ok(Self {
            conn: Mutex::new(conn),
            db_path: None,
        })
    }

    pub fn with_conn<T>(&self, f: impl FnOnce(&Connection) -> AppResult<T>) -> AppResult<T> {
        let guard = self
            .conn
            .lock()
            .map_err(|_| AppError::storage("Database connection lock became unavailable."))?;
        f(&guard)
    }

    pub fn with_conn_mut<T>(
        &self,
        f: impl FnOnce(&mut Connection) -> AppResult<T>,
    ) -> AppResult<T> {
        let mut guard = self
            .conn
            .lock()
            .map_err(|_| AppError::storage("Database connection lock became unavailable."))?;
        f(&mut guard)
    }

    pub fn health(&self) -> DatabaseHealth {
        match self.with_conn(|conn| {
            let version = migrations::current_schema_version(conn)?;
            let journal_mode: String = conn
                .query_row("PRAGMA journal_mode", [], |row| row.get(0))
                .map_err(|err| AppError::from_sqlite(err, "journal_mode check"))?;
            Ok((version, journal_mode))
        }) {
            Ok((version, journal_mode)) => DatabaseHealth {
                ready: true,
                schema_version: Some(version),
                journal_mode: Some(journal_mode),
                error_code: None,
                message: None,
            },
            Err(err) => DatabaseHealth {
                ready: false,
                schema_version: None,
                journal_mode: None,
                error_code: Some(err.code.as_str().to_string()),
                message: Some(err.message),
            },
        }
    }

    /// Creates a WAL-consistent snapshot backup in `<app_data_dir>/backups/`
    /// using the SQLite Online Backup API and atomic temp-file rename.
    pub fn create_backup(&self) -> AppResult<BackupSummary> {
        let db_path = self.db_path.as_ref().ok_or_else(|| {
            AppError::storage("Backups are only available for file-backed databases.")
        })?;
        let parent = db_path
            .parent()
            .ok_or_else(|| AppError::storage("Could not resolve local backup directory."))?;
        let backup_dir = parent.join(BACKUPS_DIRNAME);

        let created_at = now_utc_iso();
        let stamp = compact_timestamp_for_filename(&created_at);
        let filename = format!("orbit-backup-{stamp}.db");

        self.with_conn(|conn| {
            let schema_version = migrations::current_schema_version(conn)?;
            let size_bytes = create_backup_file(conn, &backup_dir, &filename)?;
            Ok(BackupSummary {
                created_at,
                schema_version,
                size_bytes,
            })
        })
    }

    /// Test/diagnostic helper to verify foreign key enforcement and integrity on the live connection.
    pub fn verify_integrity(&self) -> AppResult<()> {
        self.with_conn(verify_quick_integrity)
    }
}

fn configure_connection(conn: &Connection, file_backed: bool) -> AppResult<()> {
    conn.busy_timeout(Duration::from_millis(BUSY_TIMEOUT_MS))
        .map_err(|err| AppError::from_sqlite(err, "busy_timeout"))?;

    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA temp_store = MEMORY;")
        .map_err(|err| AppError::from_sqlite(err, "database PRAGMA setup"))?;

    if file_backed {
        let _journal: String = conn
            .query_row("PRAGMA journal_mode = WAL;", [], |row| row.get(0))
            .map_err(|err| AppError::from_sqlite(err, "WAL journal mode"))?;
        conn.execute_batch("PRAGMA synchronous = NORMAL;")
            .map_err(|err| AppError::from_sqlite(err, "synchronous mode"))?;
    }

    let fk_enabled: i64 = conn
        .query_row("PRAGMA foreign_keys;", [], |row| row.get(0))
        .map_err(|err| AppError::from_sqlite(err, "foreign_keys verification"))?;
    if fk_enabled != 1 {
        return Err(AppError::storage(
            "SQLite foreign key enforcement could not be enabled.",
        ));
    }

    Ok(())
}

fn verify_quick_integrity(conn: &Connection) -> AppResult<()> {
    let result: String = conn
        .query_row("PRAGMA quick_check(1);", [], |row| row.get(0))
        .map_err(|err| AppError::from_sqlite(err, "database integrity check"))?;

    if result.eq_ignore_ascii_case("ok") {
        Ok(())
    } else {
        Err(AppError::storage(
            "Local database integrity check failed. Your original database file has been preserved untouched.",
        ))
    }
}

fn compact_timestamp_for_filename(iso: &str) -> String {
    iso.chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .collect()
}

fn create_backup_file(
    src_conn: &Connection,
    backup_dir: &Path,
    final_name: &str,
) -> AppResult<u64> {
    fs::create_dir_all(backup_dir)
        .map_err(|_| AppError::storage("Could not create local backup directory."))?;

    let final_path = backup_dir.join(final_name);
    let temp_path = backup_dir.join(format!("{final_name}.tmp"));

    let backup_result: AppResult<()> = (|| {
        let mut dst_conn = Connection::open(&temp_path)
            .map_err(|err| AppError::from_sqlite(err, "backup file"))?;
        let backup = Backup::new(src_conn, &mut dst_conn)
            .map_err(|err| AppError::from_sqlite(err, "backup initialization"))?;
        backup
            .run_to_completion(64, Duration::from_millis(25), None)
            .map_err(|err| AppError::from_sqlite(err, "backup copy"))?;
        drop(backup);
        drop(dst_conn);
        Ok(())
    })();

    if let Err(err) = backup_result {
        let _ = fs::remove_file(&temp_path);
        return Err(err);
    }

    if let Err(_) = fs::rename(&temp_path, &final_path) {
        let _ = fs::remove_file(&temp_path);
        return Err(AppError::storage(
            "Could not finalize local database backup file.",
        ));
    }

    let size_bytes = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
    Ok(size_bytes)
}
