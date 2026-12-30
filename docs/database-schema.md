# ORBIT Database Schema

Status: **Schema v1 (`001_initial_schema`) implemented and tested in Rust (`rusqlite 0.44` with `bundled`, `backup`, `cache` features) behind typed Tauri IPC commands.** Frontend SQLite IPC adapters (`src/services/sqlite/`) are wired for desktop runtime detection. **Desktop runtime end-to-end launch (`npm run tauri dev`) remains unverified** until run in a live Windows desktop session with sufficient free RAM.

## Storage engine and location
- Engine: **SQLite** via Rust-side **`rusqlite` (`0.44`, `default-features = false`, `features = ["bundled", "backup", "cache"]`)** — compiled natively with MSVC, zero external SQLite DLL dependency, and avoids the default `bundled-wasm` feature.
- Location: `<Tauri app_data_dir>/orbit.db` (per-user OS application data directory resolved exclusively in Rust via `app.path().app_data_dir()`). Never placed inside the source repo, project folder, executable directory, or temp directory.
- Backups directory: `<Tauri app_data_dir>/backups/` (created safely on demand; paths are never accepted from or leaked to the WebView).
- Access boundary: All SQLite access is serialized in Rust behind `Mutex<Connection>` inside Tauri managed state (`AppDatabaseState`). Raw SQL and arbitrary filesystem paths are never exposed to the WebView.

## Connection PRAGMAs & lifecycle
Applied on every connection open:
- `PRAGMA foreign_keys = ON;` (verified `== 1`)
- `PRAGMA journal_mode = WAL;` (file-backed databases)
- `PRAGMA synchronous = NORMAL;`
- `PRAGMA busy_timeout = 5000;` (via `Connection::busy_timeout`)
- `PRAGMA temp_store = MEMORY;`
- On existing non-empty database files: `PRAGMA quick_check(1);` runs prior to migrations. Damaged databases are preserved untouched and return a sanitized `STORAGE_ERROR`.

## Finalized persistence decisions
- **Primary keys**: Prefixed UUIDv4 opaque strings (`note-<uuid>`, `folder-<uuid>`, `tag-<uuid>`, `task-<uuid>`, `project-<uuid>`, `subtask-<uuid>`, `event-<uuid>`).
- **Timestamps**: Fixed-width UTC ISO-8601 / RFC 3339 strings (`YYYY-MM-DDTHH:MM:SS.sssZ`). Validated and normalized in Rust so lexicographical ordering and SQLite `CHECK (end_at >= start_at)` match chronological order.
- **Deletion semantics**:
  - Notes: soft trash (`trashed_at IS NOT NULL`) + archive (`archived = 1`) + permanent hard delete (`DELETE FROM notes`).
  - `notes.folder_id` → `ON DELETE SET NULL`
  - `note_folders.parent_id` → `ON DELETE SET NULL`
  - `note_tags` → `ON DELETE CASCADE` on both `note_id` and `tag_id`
  - `tasks.project_id` → `ON DELETE SET NULL`
  - `subtasks.task_id` → `ON DELETE CASCADE`
- **Recurrence storage**: Validated JSON object stored in `calendar_events.recurrence_json` matching `RecurrenceRule` (`{ frequency, interval, until, count }`).
- **Task deadlines invariant**: Tasks and Calendar events are strictly separate tables. Task deadlines remain read-only projections derived from `tasks` — never duplicated into `calendar_events`.
- **Seed-data policy**: Preview seed data (`NOTES_PREVIEW_SEED`, `TASKS_PREVIEW_SEED`, `CALENDAR_PREVIEW_SEED`) runs only in non-Tauri in-memory preview/test mode. Desktop SQLite databases start cleanly empty and are never auto-seeded or overwritten.
- **Transient vs persisted state**: UI filter/search/active-route/popover states, Focus timer preview ticks, and Music playback preview remain transient in-memory client state.

## Schema version 1 (`001_initial_schema`)
Tracked by both `schema_migrations` (`version`, `name`, `applied_at`) and `PRAGMA user_version`. Migrations run inside `IMMEDIATE` transactions and refuse to open databases written by newer schema versions.

| Table | Purpose | Key constraints & indexes |
|---|---|---|
| `schema_migrations` | Versioned migration ledger | `STRICT`; `version PK` |
| `note_folders` | Hierarchical note folders | `STRICT`; `parent_id` self-FK `SET NULL`; unique `LOWER(name)`, `idx_note_folders_parent_id`, `idx_note_folders_sort` |
| `tags` | Normalized note tags | `STRICT`; unique `LOWER(name)` |
| `notes` | Markdown notes + lifecycle flags | `STRICT`; `folder_id` FK `SET NULL`; `CHECK (length(trim(title)) > 0)`; indexes on `folder_id`, `(pinned DESC, updated_at DESC, id ASC)`, `(trashed_at, archived)`, partial `favorite = 1` |
| `note_tags` | Note↔Tag junction table | `STRICT`; composite PK `(note_id, tag_id)`; `ON DELETE CASCADE` on both; `idx_note_tags_tag_id` |
| `task_projects` | Task grouping projects | `STRICT`; unique `LOWER(name)`; `idx_task_projects_sort` |
| `tasks` | Tasks + priority/status/due dates | `STRICT`; `project_id` FK `SET NULL`; status/priority `CHECK` enums; indexes on `project_id`, `status`, `priority`, partial `due_at IS NOT NULL`, `(sort_order ASC, updated_at DESC, id ASC)` |
| `subtasks` | Ordered subtasks per task | `STRICT`; `task_id` FK `CASCADE`; `idx_subtasks_task_order` |
| `calendar_events` | Calendar events + recurrence JSON | `STRICT`; `CHECK (end_at >= start_at)`; category `CHECK` enum; indexes on `(start_at ASC, id ASC)`, `(start_at, end_at)`, `category` |
| `app_settings` | Singleton baseline app settings | `STRICT`; `id INTEGER PK CHECK (id = 1)`; seeded via `INSERT OR IGNORE` |
| `themes` | Built-in/custom theme definitions | `STRICT`; built-ins (`orbit-dark`, `orbit-light`) seeded via `INSERT OR IGNORE` and protected from overwrite/delete |

## Backup and recovery strategy
- **Online Backup API**: `Database::create_backup()` uses `rusqlite::backup::Backup` to produce a WAL-consistent snapshot written to a `.tmp` file and atomically renamed into `<app_data_dir>/backups/`.
- **Pre-migration backups**: Automatically created when opening an existing populated database whose `schema_version` is `> 0` and `< LATEST_SCHEMA_VERSION`.
- **Safe failure handling**: If initialization, integrity check, or migration fails, ORBIT preserves the original database file untouched (never deletes or recreates it) and surfaces a sanitized error banner via `get_database_health`. Automated repair of corrupt SQLite files is intentionally not attempted.

## Backend/adapter-ready only (not yet wired to UI/stores)
- `settings_get` / `settings_update` (`app_settings` table) and `themes_list` / `themes_get` / `themes_save` / `themes_delete` (`themes` table) are implemented in Rust and `src/services/sqlite/`, but **no UI or store currently calls them** (`useThemeStore` remains in-memory; settings hydration and UI theme persistence remain pending).
- `create_database_backup` is implemented in Rust and `DatabaseClient.createBackup()`, but **not yet triggered by any UI control**.
- `delete_folder`, `delete_tag` (`src-tauri/src/db/notes.rs`), and `delete_project` (`src-tauri/src/db/tasks.rs`) exist as internal Rust helpers without registered `#[tauri::command]` handlers.

## Deferred tables (Phase 6+)
Music workspace tables (Phase 6 — schema DDL pending M.2), lyrics metadata tables (Phase 7), `focus_sessions`, `habits`, and `habit_logs` (Phase 8 — Productivity Suite), desktop customization tables (Phase 10), and `widget_settings` (Floating Widgets, phase placement pending) are intentionally deferred to future versioned migrations when their approved modules are implemented.
