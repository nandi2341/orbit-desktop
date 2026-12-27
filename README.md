# ORBIT

**Everything you need, within your orbit.**

A premium, lightweight, local-first Windows productivity desktop application.

## Current status
**Phase 0**, **Phases 1.1–1.4** (static/frontend/security gates), **Phases 2.1–2.3** (Dashboard & Orbit Bar), **Phases 3.1–3.3** (Notes UI, Tasks UI, and Notes & Tasks Integration Quality Gate), **Phase 4 — Calendar** (Calendar workspace, read-only Task deadline projections, and Dashboard Upcoming Events integration), and **Phase 5 — SQLite Persistence** (Rust-side `rusqlite 0.44` bundled SQLite, WAL mode, `PRAGMA foreign_keys = ON`, versioned schema v1 migrations, Online Backup API, typed Tauri IPC commands, and frontend SQLite repository adapters) all passed static, architecture, theme, security, Rust (`9/9` SQLite integration tests, `cargo fmt --check`, `cargo check`), frontend unit/integration test (`11` files, `59/59`), typecheck (`0` errors), and production build (`0.888 MB`, `930,977 bytes`, `15` files; main chunk `605.67 kB` / `169.82 kB` gzip) gates. **Desktop runtime verification (`npm run tauri dev`), live visual inspection, end-to-end WebView↔SQLite restart check, and cold start / idle RAM / CPU baseline measurement remain pending/unverified** (not executed in this session). Browser preview mode continues to use in-memory preview adapters; Tauri desktop mode uses local SQLite without auto-seeding preview data.

Approved prototype modules:
- Dashboard
- Orbit Bar
- Notes
- Tasks
- Calendar

Planned modules:
- Music
- Focus
- System Monitor
- Habit Tracker
- Floating Widgets
- Settings

## Technical direction
- Tauri 2 + Rust (single main window and in-app Orbit Bar initially; secondary native WebView windows deferred until justified by measurements)
- React, TypeScript, Vite
- Zustand (shared state)
- Tailwind CSS with centralized CSS Custom Properties (ready for future dark/light themes and Theme Studio)
- Motion (reduced-motion aware, GPU-composited transitions)
- Lucide (tree-shakeable icons)
- SQLite (planned for Phase 5 via Rust-side `rusqlite` with bundled SQLite, typed Tauri commands, and parameterized SQL)

## Approved architecture decisions
1. **Persistence**: Rust-side `rusqlite` with bundled SQLite, typed Tauri commands, and parameterized SQL (not yet implemented).
2. **Design tokens**: Centralized CSS Custom Properties as the global token architecture, supporting future dark/light themes and Theme Studio customization.
3. **Windowing**: Single main application window with an in-app Orbit Bar first; defer secondary native WebView windows until performance measurements justify them.

## Phase 0 & Phase 1.1 progress
1. **Documentation and Git preparation** *(complete)*: `AGENTS.md` and reconciled documents in `docs/`.
2. **Toolchain readiness** *(complete)*:
   - Disk space on `C:` was later freed to approximately **`53 GB` free** (original Phase 0 audit recorded `20.54 GB` free).
   - Required toolchain verified on target Windows 10 x64 (`x86_64-pc-windows-msvc`).
3. **Phase 1.1 — Project Scaffolding** *(complete)*: Minimal Tauri 2, React, TypeScript, Vite, Lucide, centralized CSS design tokens (`src/styles/`), modular `src/` layout, and single-window placeholder shell.
4. **Phase 1.2 — UI Foundation** *(complete)*: Tailwind CSS v4 (`@theme inline`), self-hosted `Inter` (`@fontsource/inter`, `latin-400/500/600/700`), Dark (default) and provisional Light themes via `data-theme`, Zustand shell/theme stores (in-memory), zero-dependency hash-synced client routing, Motion (`reducedMotion="user"`), and reusable `Button`, `Card`, `Badge`, `Divider`, `AppShell`, `Sidebar`, `TopBar`, and `ModulePlaceholder` primitives.
5. **Phase 1.3 — Application Architecture** *(complete)*: Canonical domain types (`src/types/`), repository contracts + structured `RepositoryError` + `projectTaskDeadlines` projection (`src/services/`), deterministic in-memory adapters (`src/services/in-memory/`), injectable `ServiceRegistry`, and Node-environment Vitest baseline (`tests/`).
6. **Phase 1.4 — Quality Gate & Integration** *(static/build/test PASS; desktop runtime `BLOCKED`)*: `typecheck` (3 tsconfigs), `vitest` (`20/20`), `vite build` (`0.62 MB`), JSON validation, Tauri security review, hex/CDN/scope audits, and `cargo check` (from Phase 1.1) all passed. Running `npm run tauri dev` and recording cold start / idle RAM / CPU baseline remain pending until sufficient physical RAM is freed.
7. **Design reference preparation** *(per-module workflow)*: Add approved screenshots and relevant design specifications to `design/reference/` before implementing each corresponding UI module (starting with Phase 2 — Dashboard and Orbit Bar). All future module references are **not** required before starting Phase 1 or the initial approved modules.

See [docs/development-roadmap.md](docs/development-roadmap.md) for the strict Phase 0–8 sequence, dependencies, deliverables, and exit gates.

## Design reference
[Figma Make — ORBIT Productivity Desktop App](https://www.figma.com/make/cggQflLYQzCIMZxF5yhzbd/ORBIT-Productivity-Desktop-App)
