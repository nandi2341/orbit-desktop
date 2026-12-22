# ORBIT

**Everything you need, within your orbit.**

A premium, lightweight, local-first Windows productivity desktop application.

## Current status
This repository is in **Phase 0 — Preparation and Alignment**. Environment audit, documentation reconciliation, and Git baseline are complete; toolchain installation and design references remain pending. This repository is **not** yet an initialized or runnable Tauri application, and no routing, UI modules, or persistence are implemented yet.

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
1. **Documentation and Git preparation** *(complete)*: Review `AGENTS.md` and the reconciled documents in `docs/`.
2. **Toolchain readiness** *(pending user action; separate from documentation and Git preparation)*:
   - Free disk space on `C:` (audit recorded `20.54 GB` free; `30–35+ GB` free is a **practical recommendation** for Build Tools, SDK, Rust, and caches — not a strict Tauri requirement).
   - Install minimal MSVC C++ Build Tools + Windows 10/11 SDK, then Rust (`x86_64-pc-windows-msvc`).
3. **Design reference preparation** *(per-module workflow)*: Add approved screenshots and relevant design specifications to `design/reference/` before implementing each corresponding UI module (starting with Phase 2 — Dashboard and Orbit Bar). All future module references are **not** required before starting Phase 1 or the initial approved modules.
4. **Phase 1 start**: Initialize Tauri, client-side routing, tokens, repository interfaces, and frontend dependencies only after Phase 0 toolchain readiness and the Phase 1 plan are approved.

See [docs/development-roadmap.md](docs/development-roadmap.md) for the strict Phase 0–8 sequence, dependencies, deliverables, and exit gates.

## Design reference
[Figma Make — ORBIT Productivity Desktop App](https://www.figma.com/make/cggQflLYQzCIMZxF5yhzbd/ORBIT-Productivity-Desktop-App)
