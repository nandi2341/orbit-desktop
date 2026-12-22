# ORBIT Database Schema

Status: **planning only — persistence is NOT implemented yet.** Scheduled for Phase 5. Do not claim local database persistence until implemented, migrated, and tested.

## Approved persistence direction
- Engine: **SQLite** on the Rust backend via **`rusqlite` with the `bundled` feature** (zero external SQLite DLL dependency on Windows 10; compiled natively with MSVC).
- Access boundary: All database operations run inside the Rust backend behind **typed Tauri commands**. Raw SQL is never exposed to the WebView frontend.
- Query safety: **Parameterized SQL queries only** — never interpolate user input into SQL strings.
- Integrity and concurrency:
  - Enforce relational integrity with `PRAGMA foreign_keys = ON;`.
  - Enable Write-Ahead Logging (`PRAGMA journal_mode = WAL;`) for reliable local-first writes and crash resilience.
  - Centralize database connection management in Rust with safe synchronized access.
- Schema migrations:
  - Maintain an explicit, versioned migrations table (e.g., `schema_migrations`).
  - Run migrations idempotently inside transactions on startup when implemented.
  - Protect existing user data during upgrades (validate migration paths and support backup before destructive changes).
- Error handling:
  - Map Rust/SQLite errors into structured, typed error responses over IPC (without leaking sensitive internals).
  - Surface recoverable, user-facing error states in the frontend rather than failing silently.

## Candidate domains (to be finalized in Phase 5)
- Notes and folders/tags
- Tasks, subtasks, and projects
- Calendar events and recurrence rules
- Focus sessions
- Habits and habit logs
- App settings and widget settings
- Themes (custom/preset `ThemeDefinition` records and active theme ID for future Theme Studio)

## Domain integrity rule
Tasks and calendar events are **separate entities**. Calendar may reference task deadlines directly; it must **not** duplicate task records.

## Decisions to finalize before Phase 5 implementation
- Primary key format (UUIDv4, ULID, or integer)
- Timestamp format (ISO-8601 UTC string vs Unix milliseconds)
- Soft-delete vs hard-delete policy and undo behavior
- Recurrence rule storage format
- Exact distinction between persisted state and transient runtime state (e.g., Music playback position, System Monitor metrics)
- Backup/recovery strategy and SQLite database file location inside the Tauri app data directory
