# ORBIT Development Roadmap

Status reflects what is **actually completed**, **in progress**, **blocked**, and **planned**. Phase 0 and Phases 1.1–1.3 are complete; **Phase 1.4 — Quality Gate & Integration** passed all static, unit test, build, and Tauri security gates, while desktop runtime launch (`npm run tauri dev`) and baseline performance measurement are **BLOCKED** by low free physical RAM (`0.86 GB` / `7.89 GB`). No business modules, SQLite persistence, or native Windows integrations have been implemented yet. Do not claim any planned or blocked item is complete until verified.

## Approved Architecture Decisions (Locked for Roadmap)
1. **Persistence**: Rust-side `rusqlite` with `bundled` SQLite, typed Tauri commands, and parameterized SQL (scheduled for Phase 5; not yet implemented).
2. **Design tokens**: Centralized CSS Custom Properties (`src/styles/`) as the global token architecture, supporting dark/light themes and the future Theme Studio.
3. **Windowing**: Single main Tauri window with an in-app Orbit Bar initially; defer secondary native WebView windows until real performance measurements on target hardware justify them.

## Phase Overview

| Phase | Name | Current Status | Primary Dependency |
|---|---|---|---|
| Phase 0 | Preparation and Alignment | Complete (audit, docs, Git baseline, and toolchain verified; design references tracked per module) | None |
| Phase 1 | Foundation | Static/frontend/security gates PASS; desktop runtime & baseline metrics **BLOCKED** (low free RAM) | Phase 0 toolchain readiness & Phase 1 approval |
| Phase 2 | Dashboard and Orbit Bar | Static/integration gates **PASS** (2.1, 2.2 & 2.3); live runtime & visual exit check **BLOCKED** (low free RAM) | Phase 1 + Phase 2 design references |
| Phase 3 | Notes and Tasks | Static/integration gates **PASS** (3.1, 3.2 & 3.3); live runtime & visual exit check **BLOCKED** (low free RAM) | Phase 2 + Phase 3 design references |
| Phase 4 | Calendar | Static/integration gates **PASS**; live runtime & visual exit check **BLOCKED** (low free RAM) | Phase 3 + Phase 4 design references |
| Phase 5 | SQLite Persistence | Static/unit/integration gates **PASS**; live desktop runtime & restart verification **PENDING** (`npm run tauri dev`) | Phases 1–4 + finalized database schema |
| Phase 6 | Additional Modules | Planned (gated per module) | Phases 1 & 5 + approved reference per module |
| Phase 7 | Windows Integration | Planned | Phase 2 (core shell/Orbit Bar) and Phase 5 (settings/state); Phase 6 where applicable |
| Phase 8 | Testing, Optimization, and Release Readiness | Planned | Phases 1–7 |

## Design Reference Workflow (Applies to Phases 2, 3, 4, and 6)
- Approved screenshots and relevant design specifications must be added to `design/reference/` **before implementation of each corresponding UI module**.
- **Do not** require all future module references before starting Phase 1 or the initial approved modules (Phases 2–4).
- If an important visual or interaction detail is missing from the supplied references, clarify it instead of guessing.

---

## Phase 0 — Preparation and Alignment
**Status**: Complete. Environment audit, documentation reconciliation, Git baseline, and toolchain verification are complete. Design reference collection remains a per-module gate starting with Phase 2.

**Dependencies**: None.

**Deliverables (separated into distinct tracks)**:
1. **Environment Audit** *(Completed)*
   - Recorded target hardware: Windows 10 Pro (`10.0.19045`, 64-bit), Intel Core i5-6440HQ, Intel HD Graphics 530, 7.89 GB RAM (`1.06 GB` free at audit), 256 GB SSD (`C:` had `20.54 GB` free at the initial audit; latest check recorded approximately `53 GB` free).
   - Verified installed tools at audit: Node.js `v24.18.0`, npm `11.16.0`, Git `2.53.0.windows.2`, WebView2 Evergreen `159.0.4402.72`.
   - Identified missing build prerequisites at initial audit: MSVC C++ Build Tools, Windows 10/11 SDK, and Rust (`rustup`, `rustc`, `cargo`, target `x86_64-pc-windows-msvc`).
2. **Documentation and Git Preparation** *(Completed; separate from toolchain installation)*
   - Reconciled `README.md` and `docs/` (`development-roadmap.md`, `architecture.md`, `design-system.md`, `design-reference.md`, `database-schema.md`, `interaction-guidelines.md`) with the approved architecture decisions and strict Phase 0–8 sequence.
   - Git repository initialized with `.gitignore` configured for Node, Vite, Rust/Tauri build artifacts, local SQLite files, logs, and secrets.
3. **Toolchain Readiness** *(Completed)*
   - Disk space on `C:` freed from the initial audit value (`20.54 GB`) to approximately **`53 GB` free** at the latest check.
   - Toolchain verified for Windows 10 x64 (`x86_64-pc-windows-msvc`).
4. **Design Reference Preparation** *(Pending; per-module gate)*
   - Create `design/reference/` and add approved screenshots plus relevant layout/interaction specifications incrementally before each corresponding UI phase, starting with Phase 2 (`dashboard.png`, `orbit-bar-compact.png`, `orbit-bar-expanded.png`).
   - Future module references (Phase 6) are **not** required to exit Phase 0 or begin Phases 1–4.

**Exit gates**:
- Documentation and `.gitignore` committed cleanly with consistent Phase 0–8 numbering and zero conflicting architecture guidance.
- `git`, `node`, `npm`, WebView2, `rustc`, `cargo`, and MSVC linker all verified as available on the development machine before starting Phase 1.
- Phase 2 design references placed in `design/reference/` before starting Phase 2 UI implementation (not required to start Phase 1).

---

## Phase 1 — Foundation
**Status**: Partially closed — **Phases 1.1–1.3 complete**; **Phase 1.4** static/typecheck/test/build/security gates **PASS**; desktop runtime smoke test (`npm run tauri dev`) and baseline cold-start/RAM/CPU measurement **BLOCKED** due to `0.86 GB` free physical RAM on the target 8 GB machine. Deferred items remain assigned to Phase 5 (SQLite persistence), Phase 7 (Windows integration), and Phase 8 (`.woff` trimming & `LazyMotion` optimization opportunities).

**Dependencies**:
- Phase 0 toolchain readiness exit gate passed.
- Explicit user approval to initialize Tauri and install project dependencies.

**Deliverables**:
- Scaffold Tauri 2 + React + TypeScript + Vite + Tailwind CSS + Zustand + Motion + Lucide (confirm exact versions at initialization).
- Establish directory skeleton: `src/features/`, `src/components/`, `src/stores/`, `src/services/`, `src/types/`, `src/styles/`, and `src-tauri/src/`.
- Set up centralized CSS Custom Properties (`src/styles/tokens.css`, `src/styles/themes.css`) with the approved dark theme defaults, structural `[data-theme="dark"]` / `[data-theme="light"]` slots, and a minimal theme store/schema (`ThemeDefinition`) ready for the future Theme Studio — **without building the Theme Studio UI**.
- Set up client-side routing inside the single main window application shell to host module workspaces cleanly.
- Bundle self-hosted `Inter` font weights (`400`, `500`, `600`, `700`) locally for offline-first startup with zero external CDN requests.
- Define canonical shared domain types (`src/types/`) and repository/service adapter interfaces (`src/services/`) initially backed by in-memory adapters so Phases 2–4 stay decoupled from persistence.
- Configure minimal Tauri 2 capabilities (least privilege) and lean Cargo/Vite build settings suitable for the target hardware.
- Set up baseline test tooling (Vitest) for unit testing shared selectors, actions, and repository contracts.

**Exit gates**:
- `tsc --noEmit` exits with `0` errors across `tsconfig.app.json`, `tsconfig.node.json`, and `tsconfig.test.json`. *(PASS)*
- Production Vite build succeeds cleanly (`dist/` `0.62 MB`, `15` files). *(PASS)*
- Unit tests (Vitest, Node environment) pass (`4` files, `20/20` tests). *(PASS)*
- Static audits pass: valid JSON configs, zero hardcoded hex colors outside `src/styles/themes.css`, zero external URLs/CDN requests, zero premature SQLite/plugin/storage imports, single main window, `withGlobalTauri: false`, `permissions: []`. *(PASS)*
- Baseline Tauri 2 desktop window launches successfully on Windows 10 (`10.0.19045`). *(BLOCKED — `0.86 GB` free RAM; run `npm run tauri dev` once RAM is freed)*
- Routing switches cleanly between placeholder routes without reloading the WebView. *(Unit tests PASS; live WebView check BLOCKED with runtime gate above)*
- Theme tokens apply via root CSS Custom Properties with no scattered hardcoded palette colors. *(PASS)*
- Initial cold start time and idle RAM/CPU baseline measured and recorded on the target hardware. *(BLOCKED — requires live desktop launch)*

---

## Phase 2 — Dashboard and Orbit Bar
**Status**: Static/integration gates **PASS** — **Phase 2.1 (Dashboard UI)** and **Phase 2.2 (Orbit Bar UI)** implemented as modular presentational UI inside the single main window using local references `design/reference/01-dashboard/dashboard.jpg` and `design/reference/02-orbit-bar/orbit-bar-{compact,expanded}.jpg` (Figma MCP not signed in). **Phase 2.3 (Integration Quality Gate)** passed typecheck (`0`), Vitest (`6` files, `31/31`), Vite build (`0.67 MB`), circular-import (`0`), unused feature files (`0`), hex/URL/listener audits, and resolved the inline trigger `pointerdown`/`click` race plus popover viewport height cap. **Desktop runtime (`npm run tauri dev`) and live visual verification remain `BLOCKED`** due to `1.19 GB / 7.89 GB` free physical RAM. Live shared business-store derivation for Tasks, Notes, Calendar, Focus, and Music awaits Phases 3–6.

**Dependencies**:
- Phase 1 exit gates passed.
- Approved design references added to `design/reference/`: `dashboard.png`, `orbit-bar-compact.png`, `orbit-bar-expanded.png`, plus relevant layout/interaction specs.

**Deliverables**:
- App shell and navigation matching approved references inside the single main window.
- Dashboard workspace displaying live derived summaries via memoized/granular Zustand selectors (task summary, upcoming events, and approved focus/playback status shell).
- In-app Orbit Bar (compact and expanded states) connected to shared state and quick-capture actions.
- `<MotionConfig reducedMotion="user">` with GPU-composited transitions only; favor solid elevated surfaces and 1px borders over heavy `backdrop-filter: blur()` on Intel HD Graphics 530.
- Keyboard navigation, focus management, and explicit empty, loading, and error states.
- Unit tests (Vitest) covering Dashboard/Orbit Bar selectors and shared quick-capture actions.

**Exit gates**:
- Side-by-side visual alignment confirmed against `dashboard.png`, `orbit-bar-compact.png`, and `orbit-bar-expanded.png`.
- Zero duplicated state between Dashboard, Orbit Bar, and shared stores.
- Keyboard shortcuts/navigation and empty, loading, and error states verified.
- Unit tests, `tsc --noEmit`, and production build all pass with no console errors.

---

## Phase 3 — Notes and Tasks
**Status**: Static/integration gates **PASS** — **Phase 3.1 (Notes UI)** and **Phase 3.2 (Tasks UI)** implemented inside the single main window using local fallback references `design/reference/03-notes/notes.jpg` and `design/reference/04-tasks/tasks.jpg`. **Phase 3.3 (Notes & Tasks Integration Quality Gate)** connected Dashboard (`StatSummaryCards`, `ProductivitySummaryBar`, `TodayTasksPanel`, `QuickNotesPanel`) and Orbit Bar (`OrbitBar` hydration, `OrbitBarExpanded` live progress meter & inline quick-capture for notes/tasks) to the single shared `useTasksStore` and `useNotesStore` sources of truth. All checks passed: `typecheck` (`0` errors), Vitest (`9` files, `46/46` tests), Vite build (`0.82 MB`, `15` files; advisory `542.10 kB` chunk warning deferred to Phase 8), circular-import (`0`), unused feature files (`0`), upward dependency (`0`), hex/URL/`dangerouslySetInnerHTML`/`setInterval` (`NONE`), and listener cleanup (`14/14`). Live desktop runtime verification (`npm run tauri dev`) remains **BLOCKED** (low free physical RAM). Data remains in-memory preview state until Phase 5 SQLite persistence.

**Dependencies**:
- Phase 2 exit gates passed.
- Approved design references added to `design/reference/`: `notes.png`, `tasks.png`, plus relevant layout/interaction specs.

**Deliverables**:
- Notes workspace matching `notes.png` (CRUD, folders/tags per approved design, search/filter, empty/loading/error states, delete confirmations).
- Tasks workspace matching `tasks.png` (CRUD, subtasks/projects/deadlines per approved design, status toggles, filtering, empty/loading/error states, delete confirmations).
- Dashboard and Orbit Bar quick-capture actions wired directly to the shared Notes and Tasks stores/repositories (in-memory adapter until Phase 5).
- Unit tests covering Notes/Tasks store actions, repository contracts, and derived Dashboard task summaries.

**Exit gates**:
- Side-by-side visual alignment confirmed against `notes.png` and `tasks.png`.
- Creating, editing, completing, or deleting a task updates Dashboard task summaries immediately from the single Tasks source of truth.
- Notes created via Dashboard/Orbit Bar quick actions appear immediately in the Notes workspace.
- Unit tests, `tsc --noEmit`, and production build all pass.

---

## Phase 4 — Calendar
**Status**: Static/integration gates **PASS** — Implemented inside the single main window using local references `design/reference/05-calendar/calendar_1.jpg` and `design/reference/05-calendar/calendar_2.jpg` (`design/reference/calendar.png` does not exist literally; repo uses numbered subfolders with `.jpg` fallbacks, matching Phases 2 and 3). Supports Month (Mon–Sun), Week, Day, and Agenda views, category legend filtering, search/display filters, Tasks deadline visibility toggle, event CRUD modal with date/time & recurrence validation, delete confirmation dialog, and selected-day split detail panel (`Events · N` + read-only `Tasks · N` navigating to Tasks). Wired Dashboard `CalendarPanel` (working week navigation + combined sorted schedule) and `StatSummaryCards` (`Upcoming Events`) directly to `useCalendarStore` and read-only `projectTaskDeadlines(useTasksStore.tasks)` with zero duplicated task records. Verified: `typecheck` (`0` errors), Vitest (`10` files, `53/53` tests), Vite build (`926,544 bytes` / `0.884 MB`, `15` files; main chunk `601.27 kB` minified / `168.34 kB` gzip; advisory chunk warning deferred to Phase 8), circular-import (`0`), hardcoded hex/URL/unsafe HTML (`NONE`), and listener cleanup (`18/18`). Live desktop runtime verification (`npm run tauri dev`) remains **BLOCKED** (`1.28 GB / 7.89 GB` free RAM). Data remains in-memory preview state until Phase 5 SQLite persistence.

**Dependencies**:
- Phase 3 exit gates passed (requires the shared Tasks source of truth).
- Approved design references added to `design/reference/`: `calendar.png`, plus relevant layout/interaction specs.

**Deliverables**:
- Calendar workspace matching `calendar.png` (event CRUD, views/navigation per approved design, empty/loading/error states, delete confirmations).
- Read task deadlines directly from the shared Tasks store — **single source of truth; never duplicate task records into calendar event records**.
- Feed Dashboard upcoming-events summary directly from combined Calendar and Tasks selectors.
- Unit tests covering event CRUD, deadline projection from Tasks, and Dashboard upcoming-events derivation.

**Exit gates**:
- Side-by-side visual alignment confirmed against `calendar.png`.
- Editing, rescheduling, or completing a task updates Tasks, Calendar deadline display, and Dashboard summaries consistently with zero duplicate task records.
- Unit tests, `tsc --noEmit`, and production build all pass.

---

## Phase 5 — SQLite Persistence
**Status**: Static/unit/integration gates **PASS** — Implemented Rust-side SQLite persistence via `rusqlite 0.44` (`default-features = false`, `features = ["bundled", "backup", "cache"]`), centralized `Database` behind `Mutex<Connection>` in `<Tauri app_data_dir>/orbit.db`, `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, `busy_timeout = 5000`, `PRAGMA quick_check(1)` integrity check, Online Backup API snapshots (`<app_data_dir>/backups/`), transactional versioned schema v1 (`001_initial_schema`) with `schema_migrations` + `PRAGMA user_version`, parameterized SQL queries only, typed Tauri IPC commands (`src-tauri/src/commands.rs`), and frontend SQLite IPC adapters (`src/services/sqlite/`) wired via `initializeDesktopServices()`. Non-Tauri web preview and unit tests remain on in-memory adapters; desktop SQLite mode skips preview seed data automatically. Verified: `cargo fmt --check`, `cargo check`, `cargo test` (`9/9` SQLite integration tests), `npm run typecheck` (`0` errors), `npm test` (`11` files, `59/59` tests), `npm run build` (`930,977 bytes` / `0.888 MB`, `15` files; main chunk `605.67 kB` / `169.82 kB` gzip). **Pending**: live desktop window launch (`npm run tauri dev`), visual inspection, and end-to-end WebView↔SQLite restart verification.

**Dependencies**:
- Phases 1–4 exit gates passed.
- Finalized `docs/database-schema.md` (tables, indexes, primary key and timestamp formats, soft/hard-delete policy, recurrence storage, transient vs persisted state boundary, backup/recovery strategy, and `themes`/settings tables for future Theme Studio).

**Deliverables**:
- Rust-side SQLite layer using `rusqlite` with `bundled` feature and centralized synchronized database access inside the Tauri app data directory.
- Enforcement of `PRAGMA foreign_keys = ON;`, `PRAGMA journal_mode = WAL;`, and parameterized SQL queries only.
- Explicit, versioned, idempotent schema migrations run inside transactions on startup, with user-data safety checks.
- Input validation and structured, typed error mapping across typed Tauri IPC commands — **zero raw SQL exposed to the WebView**.
- Swap frontend repository adapters (`src/services/`) from in-memory to SQLite IPC without rewriting feature UI components.
- Automated Rust database/migration tests and frontend repository integration tests.

**Exit gates**:
- All Notes, Tasks, Calendar events, and baseline settings persist reliably across full application restarts.
- Automated migration test passes both on a fresh database and when upgrading an existing populated database.
- Zero raw SQL commands or credentials exposed to the WebView; Tauri permissions remain least-privilege.
- Database error states surface cleanly in the UI without crashing or silently losing data.
- `cargo test`, frontend unit tests, `tsc --noEmit`, and production build all pass.

---

## Phase 6 — Additional Modules
**Status**: Planned (not started; **each module is individually gated on approved design references**).

**Dependencies**:
- Phase 1 (foundation, tokens, routing) and Phase 5 (persistence) exit gates passed.
- Approved screenshots and relevant design specifications added to `design/reference/` for each specific module **before** that module is implemented.

**Deliverables (implemented incrementally per approved reference)**:
- **Music**: playback workspace and shared playback state reflected in Orbit Bar and Dashboard.
- **Focus**: focus session workspace, timers, and shared focus state reflected in Orbit Bar and Dashboard; persisted session history.
- **System Monitor**: lightweight native metrics integration avoiding continuous heavy polling when hidden/inactive.
- **Habit Tracker**: habit definitions, logs, and streak/progress views persisted in SQLite.
- **Floating Widgets**: evaluate WebView2 per-window RAM overhead on the target 8 GB hardware **before** committing to separate always-on native windows; keep synchronized with shared state.
- **Settings and full Theme Studio**: app settings plus complete Theme Studio supporting Dark/Light modes, preset themes, manual color editing (HEX, RGB, HSL), dynamic palette generation, wallpaper-derived palettes, live preview via root CSS Custom Properties, save/rename/duplicate/delete custom themes, and import/export (`ThemeDefinition` JSON).

**Exit gates (per module)**:
- Side-by-side visual alignment confirmed against that module's approved reference in `design/reference/`.
- Shared state consistency verified across Dashboard, Orbit Bar, and the module.
- Persistence verified across restarts for persisted entities (and transient runtime state kept non-persisted as designed).
- Any secondary native WebView window decision backed by recorded RAM/CPU measurements on target hardware.
- Relevant tests, `tsc --noEmit`, and production build all pass.

---

## Phase 7 — Windows Integration
**Status**: Planned (not started).

**Dependencies**:
- Phase 2 (app shell and Orbit Bar) and Phase 5 (persisted settings/state) exit gates passed.
- Any Phase 6 modules that integrate with tray actions, hotkeys, or notifications completed (or scoped explicitly before integration).

**Deliverables**:
- System tray icon, tray menu, and configurable close-to-tray behavior.
- Global Windows hotkey to toggle/invoke Orbit Bar.
- Native Windows notifications (e.g., task deadlines, calendar reminders, focus completion as approved).
- Optional launch-at-startup (autostart) toggle controlled by user setting.
- Window position, size, and multi-monitor restoration handled safely on startup and display changes.
- Minimal Tauri 2 capability and permission audit covering all enabled native plugins/commands.

**Exit gates**:
- Tray, close-to-tray, global hotkey, notifications, optional autostart, and window-state restoration verified on Windows 10 (`10.0.19045`).
- Single-instance/focus behavior works reliably without orphaned background processes.
- Tauri capability audit confirms least-privilege permissions with zero unused plugins enabled.
- Tests, `tsc --noEmit`, and production build pass.

---

## Phase 8 — Testing, Optimization, and Release Readiness
**Status**: Planned (not started).

**Dependencies**:
- Phases 1–7 exit gates passed (or any deferred Phase 6 modules explicitly excluded from the release scope).

**Deliverables**:
- Full regression pass across all implemented modules and shared-state invariants.
- Performance profiling on target hardware (Windows 10 `10.0.19045`, 8 GB RAM, Intel Core i5-6440HQ, Intel HD Graphics 530, 256 GB SSD): cold start time, idle CPU, idle and active RAM, scroll/transition smoothness, and binary/installer size.
- Targeted optimizations for any measured bottlenecks (re-renders, bundle weight, SQLite query/index plans, GPU compositing).
- Clean production release build and packaged Windows installer smoke test (install, launch, restart persistence check, uninstall).
- Release documentation recording verified build metrics, supported OS requirements, and known limitations.

**Exit gates**:
- Zero critical/blocker bugs, zero TypeScript errors, zero Rust compiler errors, and zero known memory leaks or continuous idle polling loops.
- Release build and packaged installer smoke test pass on Windows 10 (`10.0.19045`).
- Verified performance and size metrics recorded and compared against the Phase 1 baseline.
