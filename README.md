# ORBIT

**Everything you need, within your orbit.**

A premium, lightweight, local-first Windows productivity desktop application.

## Current status
This repository is in **Pre-Phase 1 (documentation and Git preparation)**. It is **not** yet an initialized or runnable Tauri application, and no persistence or application features are implemented yet.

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

## Before Phase 1 implementation
1. Read `AGENTS.md` and the updated documents in `docs/`.
2. Free disk space on `C:` (audit recorded `20.54 GB` free; recommend `30–35+ GB` free before installing Build Tools and compiling Tauri).
3. Install missing prerequisites: MSVC C++ Build Tools + Windows 10/11 SDK, then Rust (`x86_64-pc-windows-msvc`).
4. Add approved screenshots to `design/reference/` before Phase 2 UI implementation.
5. Initialize Tauri and frontend dependencies only after prerequisites and Phase 1 plan are approved.

## Design reference
[Figma Make — ORBIT Productivity Desktop App](https://www.figma.com/make/cggQflLYQzCIMZxF5yhzbd/ORBIT-Productivity-Desktop-App)
