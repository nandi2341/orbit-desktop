# ORBIT Development Roadmap

Status reflects what is **implemented and statically verified**, **pending live runtime verification**, **blocked**, and **planned**. **Phase 0** remains a preparation/alignment stage outside the **12 main development phases (Phases 1–12)**. Phases 1–5 have completed code and static/unit/integration gates (last recorded at commit `d6d030c`; not re-executed in every documentation pass). Live desktop runtime launch (`npm run tauri dev`), visual alignment checks, baseline cold-start/RAM/CPU measurement, and end-to-end WebView↔SQLite restart verification remain **pending / unverified** (previously blocked by low free physical RAM on the target 8 GB machine). Phases 6–12 have **not started**. Do not claim any planned, unwired, or pending item is complete until verified.

## Approved Architecture Decisions (Locked for Roadmap)
1. **Persistence**: Rust-side `rusqlite` (`0.44`, `bundled`, `backup`, `cache`) with typed Tauri IPC commands and parameterized SQL (backend, schema v1, and frontend adapters implemented in Phase 5; live desktop restart verification pending; `settings`/`themes`/`create_database_backup` backend/adapter-ready only, not yet wired to UI/stores).
2. **Design tokens**: Centralized CSS Custom Properties (`src/styles/`) as the global token architecture, supporting dark/light themes and the future Theme Studio (Phase 9).
3. **Windowing**: Single main Tauri window with an in-app Orbit Bar initially; defer secondary native WebView windows until real performance measurements on target hardware justify them.

## Phase Overview

| Stage | Name | Current Status | Primary Dependency |
|---|---|---|---|
| Phase 0 *(prep)* | Preparation and Alignment | Complete (audit, docs, Git baseline, toolchain verified; per-module references collected for Phases 2–4) | None |
| Phase 1 | Foundation | Static/frontend/security gates **PASS**; desktop runtime & baseline metrics **PENDING / BLOCKED** (low free RAM) | Phase 0 toolchain readiness |
| Phase 2 | Dashboard & Orbit Bar | Static/integration gates **PASS**; live runtime & visual exit check **PENDING / BLOCKED** (low free RAM) | Phase 1 + Phase 2 references |
| Phase 3 | Notes & Tasks | Static/integration gates **PASS**; live runtime & visual exit check **PENDING / BLOCKED** (low free RAM) | Phase 2 + Phase 3 references |
| Phase 4 | Calendar | Static/integration gates **PASS**; live runtime & visual exit check **PENDING / BLOCKED** (low free RAM) | Phase 3 + Phase 4 references |
| Phase 5 | SQLite Persistence | Backend/schema v1/IPC/adapters **PASS** static/unit/integration gates; settings/themes/backup UI wiring & live desktop restart check **PENDING** | Phases 1–4 + finalized database schema |
| Phase 6 | Music Workspace | Planned (not started; architecture v1.2 approved, references supplied under `design/reference/06-music/`, pending M.1 spikes & authorization) | Phases 1 & 5 + approved Music references + M.1 technical spikes |
| Phase 7 | Lyrics & Music Editor | Planned (not started; gated on Phase 6 & approved references) | Phase 6 + approved Lyrics & Music Editor references |
| Phase 8 | Productivity Suite (Focus and Habits) | Planned (not started; gated on approved references) | Phases 1 & 5 + approved Focus/Habits references |
| Phase 9 | Theme Studio | Planned (not started; backend `themes` table/IPC ready in Phase 5, UI/hydration/editing pending) | Phases 1 & 5 + approved Theme Studio references |
| Phase 10 | Desktop Customization (Cursor Studio and ORBIT Singularity) | Planned (not started; gated on approved references) | Phases 1, 2 & 5 + approved customization references |
| Phase 11 | Windows Integration | Planned (not started) | Phase 2 (shell/Orbit Bar), Phase 5 (persisted state), relevant Phases 6–10 integrations |
| Phase 12 | Optimization & Final QA | Planned (not started) | Phases 1–11 |

### Unassigned Planned Modules (Pending Phase Placement)
The following existing placeholder routes are preserved in `src/app/routes.ts` and `AGENTS.md` §2 without inventing implementation status or forcing unapproved phase assignments:
- **System Monitor** (`#/system`): lightweight native hardware metrics avoiding idle polling when hidden/inactive.
- **Floating Widgets** (`#/widgets`): deferred until WebView2 per-window RAM overhead is measured on target 8 GB hardware.

**Authorization policy**: No implementation phase (Phases 6–12) may begin without explicit user authorization, even when design references or documentation prerequisites are available.

## Design Reference Workflow
- Approved screenshots and relevant design specifications must be added to `design/reference/` **before implementing each corresponding UI module**.
- Phases 2–4 currently use verified local `.jpg` references in numbered subfolders (`design/reference/01-dashboard/` through `05-calendar/`).
- Phase 6 Music references are now supplied in `design/reference/06-music/` (8 `.jpg` screenshots, including the Phase 7 Lyrics & Editor visual reference). Phases 8–10 references remain unsupplied per-module entry gates.
- If an important visual or interaction detail is missing from supplied references, clarify it instead of guessing.

---

## Phase 0 — Preparation and Alignment *(Prep Stage Outside Phases 1–12)*
**Status**: Complete. Environment audit, documentation reconciliation, Git baseline, and toolchain verification are complete. Design reference collection remains an ongoing per-module gate for Phases 6–10.

**Deliverables**:
1. **Environment Audit** *(Completed)*: Windows 10 Pro (`10.0.19045`, 64-bit), Intel Core i5-6440HQ, Intel HD Graphics 530, 7.89 GB RAM (`1.06 GB` free at initial audit), 256 GB SSD (`20.54 GB` free at initial audit; `~53 GB` free at later check). Verified Node.js `v24.18.0`, npm `11.16.0`, Git `2.53.0.windows.2`, WebView2 Evergreen `159.0.4402.72`.
2. **Documentation & Git Preparation** *(Completed)*: `AGENTS.md`, `README.md`, `docs/`, and `.gitignore` committed cleanly.
3. **Toolchain Readiness** *(Completed)*: MSVC Build Tools, Windows SDK, and Rust toolchain verified for `x86_64-pc-windows-msvc`.
4. **Design Reference Preparation** *(Completed for Phases 2–4; pending per module for Phases 6–10)*: Local `.jpg` references added under `design/reference/01-dashboard/` through `05-calendar/`.

---

## Phase 1 — Foundation
**Status**: Static/typecheck/test/build/security gates **PASS** (Phases 1.1–1.4); desktop runtime launch (`npm run tauri dev`) and baseline cold-start/RAM/CPU measurement remain **PENDING / BLOCKED** (previously `0.86 GB` free physical RAM on 7.89 GB machine).

**Completed deliverables**:
- Tauri 2 + React + TypeScript + Vite + Tailwind CSS v4 + Zustand + Motion + Lucide scaffold.
- Directory skeleton: `src/features/`, `src/components/`, `src/stores/`, `src/services/`, `src/types/`, `src/styles/`, `src-tauri/src/`.
- Centralized CSS Custom Properties (`src/styles/tokens.css`, `src/styles/themes.css`), dark defaults, provisional `[data-theme="light"]`, and minimal `useThemeStore` / `ThemeDefinition` ready for Phase 9 Theme Studio.
- Single-window hash-synced client routing (`src/app/routes.ts`).
- Self-hosted `@fontsource/inter` (`400`–`700`, latin) with zero external CDN requests.
- Canonical shared domain types (`src/types/`), repository contracts (`src/services/`), in-memory adapters, minimal Tauri capability (`permissions: []`), strict CSP, `withGlobalTauri: false`, and Vitest baseline.

**Pending exit gates**:
- Baseline Tauri 2 desktop window launch on Windows 10 (`10.0.19045`).
- Live WebView routing verification and recorded cold-start / idle RAM / CPU baseline.

---

## Phase 2 — Dashboard & Orbit Bar
**Status**: Static/integration gates **PASS** (2.1 Dashboard UI, 2.2 Orbit Bar UI, 2.3 Integration Quality Gate); live desktop runtime (`npm run tauri dev`) and visual exit check remain **PENDING / BLOCKED** (previously `1.19 GB / 7.89 GB` free RAM). Focus Timer and Music panels remain presentational UI previews (no `setInterval` loop or audio engine).

**References**:
- `design/reference/01-dashboard/dashboard.jpg`
- `design/reference/02-orbit-bar/orbit-bar-compact.jpg`
- `design/reference/02-orbit-bar/orbit-bar-expanded.jpg`

**Completed deliverables**:
- Dashboard workspace and in-app Orbit Bar (compact/expanded) inside the single main window.
- `<MotionConfig reducedMotion="user">` with GPU-composited transitions and restrained glass styling.
- Keyboard shortcuts (`Ctrl+K` / `Esc` in-app), focus handling, and empty/loading/error states.
- Unit tests covering Dashboard/Orbit Bar selectors and quick-capture actions.

**Pending exit gates**:
- Live side-by-side visual alignment against the three `.jpg` references above.
- Shared Music (Phase 6) and Focus/Habits (Phase 8) state wiring once those phases land.

---

## Phase 3 — Notes & Tasks
**Status**: Static/integration gates **PASS** (3.1 Notes UI, 3.2 Tasks UI, 3.3 Integration Quality Gate); live desktop runtime (`npm run tauri dev`) and visual exit check remain **PENDING / BLOCKED**. Connected to shared `useNotesStore` and `useTasksStore` (desktop uses SQLite IPC via Phase 5; browser preview/tests remain in-memory).

**References**:
- `design/reference/03-notes/notes.jpg`
- `design/reference/04-tasks/tasks.jpg`

**Completed deliverables**:
- Notes workspace (CRUD, folders/tags, search/filter, markdown editor, trash/archive, delete confirmation).
- Tasks workspace (CRUD, projects/subtasks/deadlines, status toggles, list/board/calendar views, filtering, delete confirmation).
- Dashboard and Orbit Bar quick-capture wired directly to shared Notes and Tasks stores.
- Unit tests covering store actions, repository contracts, and Dashboard summaries.

**Pending exit gates**:
- Live desktop runtime and visual alignment against `notes.jpg` and `tasks.jpg`.

---

## Phase 4 — Calendar
**Status**: Static/integration gates **PASS**; live desktop runtime (`npm run tauri dev`) and visual exit check remain **PENDING / BLOCKED** (previously `1.28 GB / 7.89 GB` free RAM). Connected to `useCalendarStore` and read-only `projectTaskDeadlines(useTasksStore.tasks)` (zero duplicated task records). Desktop uses SQLite IPC via Phase 5; browser preview/tests remain in-memory.

**References**:
- `design/reference/05-calendar/calendar_1.jpg`
- `design/reference/05-calendar/calendar_2.jpg`

**Completed deliverables**:
- Month (Mon–Sun), Week, Day, and Agenda views; category legend filtering; search/display filters; task deadline visibility toggle.
- Event CRUD modal with date/time & recurrence validation, delete confirmation, and split selected-day panel (`Events · N` + read-only `Tasks · N`).
- Dashboard `CalendarPanel` and `StatSummaryCards` (`Upcoming Events`) wired directly to combined Calendar and Tasks selectors.

**Pending exit gates**:
- Live desktop runtime and visual alignment against `calendar_1.jpg` and `calendar_2.jpg`.

---

## Phase 5 — SQLite Persistence
**Status**: Backend, schema v1, typed IPC, and frontend SQLite adapters **PASS** static/unit/integration gates (last recorded at commit `d6d030c`: `cargo fmt --check`, `cargo check`, `cargo test` `9/9`, `npm run typecheck` `0` errors, `npm test` `11` files / `59/59`, `npm run build` `0.888 MB` / main chunk `605.67 kB`). **PENDING**: live desktop runtime launch (`npm run tauri dev`), end-to-end WebView↔SQLite restart verification, and UI/store wiring for `settings`, `themes`, and `create_database_backup`.

**Completed deliverables**:
- Rust-side `rusqlite 0.44` (`default-features = false`, `features = ["bundled", "backup", "cache"]`), centralized `Mutex<Connection>` in `<Tauri app_data_dir>/orbit.db`.
- `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, `busy_timeout = 5000`, `PRAGMA quick_check(1)`, and transactional versioned schema v1 (`001_initial_schema`) with `schema_migrations` + `PRAGMA user_version`.
- Online Backup API (`Database::create_backup()`) with atomic `.tmp` rename into `<app_data_dir>/backups/` and automatic pre-migration backups for existing DBs with `0 < version < LATEST_SCHEMA_VERSION`.
- Parameterized SQL only; 33 typed `#[tauri::command]` handlers registered in `src-tauri/src/lib.rs`; zero raw SQL exposed to the WebView.
- Frontend SQLite IPC adapters (`src/services/sqlite/`) wired via `initializeDesktopServices()` for desktop runtime; non-Tauri preview/tests stay in-memory. Stores (`notesStore`, `tasksStore`, `calendarStore`) skip preview seed data when `persistenceMode === 'sqlite'`.

**Backend/adapter-ready only (not yet wired to UI/stores)**:
- `settings_get` / `settings_update` (`src/services/sqlite/settingsRepository.ts`) — settings hydration into UI/stores is **pending**.
- `themes_list` / `themes_get` / `themes_save` / `themes_delete` (`src/services/sqlite/themesRepository.ts`) — `useThemeStore` remains in-memory; UI theme persistence is **pending** (Phase 9).
- `create_database_backup` (`DatabaseClient.createBackup()`) — backup UI integration is **pending**.
- Note: `delete_folder`, `delete_tag`, and `delete_project` exist in Rust `src-tauri/src/db/` but are not registered as `#[tauri::command]` handlers.

**Pending exit gates**:
- Notes, Tasks, and Calendar restart persistence verified end-to-end in a live Tauri desktop session.
- Settings/theme hydration & backup UI triggers wired (currently pending; do not claim complete end-to-end persistence for them).

---

## Phase 6 — Music Workspace
**Status**: Planned (not started; **Phase 6.1 Architecture Specification v1.2 approved; implementation not authorized**).

**Dependencies**: Phases 1 & 5 + supplied Music references in `design/reference/06-music/` + M.1 technical validation spikes.

**Planned scope**: Local-first multi-source music workspace backed by a Rust native audio engine, library scanner/watcher, queue/shuffle/repeat/history, playlists/albums/artists, metadata/artwork cache (250 MB LRU, custom URI protocol), optional Windows Media Session and optional Spotify adapters, adaptive Persistent Player, and compact Orbit Bar controls.

**Exit gates**: Local playback, format detection, non-blocking scanning, queue/history/shuffle/repeat invariants, paused session restore, metadata/artwork safety, resource limits/Eco Mode, source isolation, automated & targeted manual tests, and documented limitations.

---

## Phase 7 — Lyrics & Music Editor
**Status**: Planned (not started; **gated on Phase 6 and explicit user authorization**).

**Dependencies**: Phase 6 + approved Lyrics & Music Editor references (`music-lyrics_editor.jpg` provides initial visual direction).

**Planned scope**: Synchronized lyrics view and music metadata/editor capabilities per approved design, building on Phase 6's playback foundation.

**Exit gates**: Visual alignment against approved references, verified local-first storage/editing behavior, tests/typecheck/build passing.

---

## Phase 8 — Productivity Suite (Focus and Habits)
**Status**: Planned (not started; **gated on explicit authorization and approved design references**).

**Dependencies**: Phases 1 & 5 + approved Focus and Habit Tracker references in `design/reference/`.

**Planned scope**:
- **Focus**: focus session workspace, timers, and shared focus state reflected in Orbit Bar and Dashboard; persisted session history (`focus_sessions` migration).
- **Habits**: habit definitions, logs, and streak/progress views persisted in SQLite (`habits`, `habit_logs` migration).

**Exit gates**: Visual alignment against approved references, shared Dashboard/Orbit Bar state consistency, verified restart persistence, tests/typecheck/build passing.

---

## Phase 9 — Theme Studio
**Status**: Planned (not started; **gated on explicit user authorization and approved design references**). Backend `themes` table and IPC commands exist from Phase 5; `useThemeStore` remains in-memory.

**Dependencies**: Phases 1 & 5 + approved Theme Studio / Settings references in `design/reference/`.

**Planned scope**: Wire `settings`/`themes` hydration and full Theme Studio supporting Dark/Light modes, preset themes, manual color editing (HEX, RGB, HSL), dynamic palette generation, wallpaper-derived palettes, live preview via root CSS Custom Properties, save/rename/duplicate/delete custom themes, and `ThemeDefinition` JSON import/export.

**Exit gates**: Visual alignment against approved references, persisted theme/settings verified across restarts, WCAG contrast checks, tests/typecheck/build passing.

---

## Phase 10 — Desktop Customization (Cursor Studio and ORBIT Singularity)
**Status**: Planned (not started; **gated on explicit user authorization and approved design references**).

**Dependencies**: Phases 1, 2 & 5 + approved Cursor Studio and ORBIT Singularity references in `design/reference/`.

**Planned scope**: Desktop customization features covering Cursor Studio and ORBIT Singularity per approved references, respecting hardware performance budgets on Intel HD Graphics 530 and keeping native permissions minimal.

**Exit gates**: Visual alignment against approved references, verified performance impact on target hardware, minimal permissions audit, tests/typecheck/build passing.

---

## Phase 11 — Windows Integration
**Status**: Planned (not started; **gated on explicit user authorization**).

**Dependencies**: Phase 2 (app shell/Orbit Bar), Phase 5 (persisted state), and relevant Phases 6–10 modules.

**Planned scope**: System tray icon/menu and configurable close-to-tray behavior, global Windows hotkey for Orbit Bar, native Windows notifications, optional launch-at-startup (autostart), safe window position/size/multi-monitor restoration, and least-privilege Tauri 2 capability/permission audit.

**Exit gates**: Verified on Windows 10 (`10.0.19045`), single-instance/no orphaned processes, capability audit clean, tests/typecheck/build passing.

---

## Phase 12 — Optimization & Final QA
**Status**: Planned (not started; **gated on explicit user authorization**).

**Dependencies**: Phases 1–11 (plus explicit placement decision for System Monitor and Floating Widgets if included in release scope).

**Planned scope**: Full regression pass across implemented modules and shared-state invariants, target-hardware profiling (cold start, idle CPU, idle/active RAM, scroll/transition smoothness, binary/installer size), targeted optimizations (including bundle chunk splitting / advisory `605.67 kB` warning, `NotesEditorPane.tsx` review, SQLite query plans), clean release build, Windows 10 installer smoke test (install, launch, restart persistence, uninstall), and release documentation.

**Exit gates**: Zero critical/blocker bugs, zero TypeScript/Rust errors, zero memory leaks or idle polling loops, verified release build & installer smoke test, recorded metrics compared against baseline.
