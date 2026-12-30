# ORBIT

**Everything you need, within your orbit.**

A premium, lightweight, local-first Windows productivity desktop application.

## Current status
ORBIT follows a **12-phase development roadmap** (Phases 1–12), preceded by **Phase 0** (preparation and alignment). Code and static/unit/integration gates for **Phases 1–5** were completed at checkpoint commit `d6d030c` (recorded metrics: `cargo fmt --check`, `cargo check`, `cargo test` `9/9`, `npm run typecheck` `0` errors, `npm test` `11` files / `59/59`, `npm run build` `0.888 MB` / main chunk `605.67 kB`; these were **not** re-executed during documentation audits).

**Still pending / unverified**:
- Live Tauri desktop runtime launch (`npm run tauri dev`), visual alignment checks, and cold-start / idle RAM / CPU baseline measurement (previously blocked by low free RAM on the 7.89 GB target machine).
- End-to-end WebView↔SQLite restart verification.
- UI/store wiring for `settings_get`/`settings_update`, `themes_*`, and `create_database_backup` (implemented at the Rust backend and `src/services/sqlite/` adapter layer only; `useThemeStore` remains in-memory).
- **Phases 6–12** have not started.

### Approved prototype modules (implemented through Phase 5)
- Dashboard
- Orbit Bar
- Notes
- Tasks
- Calendar

### Planned modules (not started)
- Music Workspace *(Phase 6 — approved architecture v1.2, implementation not started)*
- Lyrics & Music Editor *(Phase 7)*
- Focus & Habit Tracker *(Phase 8 — Productivity Suite)*
- Theme Studio / Settings *(Phase 9)*
- Cursor Studio & ORBIT Singularity *(Phase 10 — Desktop Customization)*
- System Monitor & Floating Widgets *(placeholder routes preserved; phase placement pending confirmation)*

## Technical direction
- Tauri 2 + Rust (single main window and in-app Orbit Bar initially; secondary native WebView windows deferred until justified by measurements)
- React 19, TypeScript, Vite 8
- Zustand (shared state)
- Tailwind CSS v4 with centralized CSS Custom Properties (ready for dark/light themes and Phase 9 Theme Studio)
- Motion (reduced-motion aware, GPU-composited transitions)
- Lucide (tree-shakeable icons)
- SQLite via Rust-side `rusqlite 0.44` (`bundled`, `backup`, `cache`), typed Tauri IPC commands, and parameterized SQL (backend & adapters implemented in Phase 5; live restart verification and settings/themes/backup UI wiring pending)

## Approved architecture decisions
1. **Persistence**: Rust-side `rusqlite` with bundled SQLite, typed Tauri commands, and parameterized SQL (implemented in Phase 5 backend/adapters; no raw SQL exposed to WebView).
2. **Design tokens**: Centralized CSS Custom Properties as the global token architecture, supporting dark/light themes and Phase 9 Theme Studio customization.
3. **Windowing**: Single main application window with an in-app Orbit Bar first; defer secondary native WebView windows until performance measurements justify them.

## Completed milestones (Phase 0 – Phase 5)
1. **Phase 0 — Preparation & Alignment** *(complete)*: `AGENTS.md`, `docs/`, `.gitignore`, hardware audit, and `x86_64-pc-windows-msvc` toolchain verified.
2. **Phase 1 — Foundation** *(static/security PASS; live runtime pending)*: Tauri 2 + React + TS + Vite + Tailwind v4 scaffold, self-hosted `@fontsource/inter`, centralized tokens/themes, hash routing, repository abstraction, and Vitest baseline.
3. **Phase 2 — Dashboard & Orbit Bar** *(static/integration PASS; live runtime/visual check pending)*: Dashboard overview and in-app Orbit Bar (compact/expanded) using `design/reference/01-dashboard/` and `02-orbit-bar/`. Focus/Music panels remain UI previews.
4. **Phase 3 — Notes & Tasks** *(static/integration PASS; live runtime/visual check pending)*: Notes and Tasks workspaces using `design/reference/03-notes/` and `04-tasks/`, wired to shared Zustand stores and Dashboard/Orbit Bar quick capture.
5. **Phase 4 — Calendar** *(static/integration PASS; live runtime/visual check pending)*: Month/Week/Day/Agenda views using `design/reference/05-calendar/`, projecting Tasks deadlines read-only without duplicating records.
6. **Phase 5 — SQLite Persistence** *(static/unit/integration PASS; live restart check & settings/themes/backup UI wiring pending)*: Rust `rusqlite 0.44` schema v1 (`001_initial_schema`), WAL, `foreign_keys = ON`, `quick_check(1)`, Online Backup API, 33 typed IPC commands, and frontend SQLite adapters. Browser preview/tests stay in-memory; desktop skips preview seeding.

See [docs/development-roadmap.md](docs/development-roadmap.md) for the complete Phase 0 + 12-phase sequence, dependencies, deliverables, and exit gates.

## Design reference
[Figma Make — ORBIT Productivity Desktop App](https://www.figma.com/make/cggQflLYQzCIMZxF5yhzbd/ORBIT-Productivity-Desktop-App)

Local verified references live under `design/reference/` (`01-dashboard/` through `05-calendar/`, plus `06-music/` for Phase 6 Music Workspace and Phase 7 Lyrics & Editor visual direction). See [docs/design-reference.md](docs/design-reference.md) for exact paths and Phase 8–10 gating.
