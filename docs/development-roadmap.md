# ORBIT Development Roadmap

Status reflects what is **actually completed** vs **planned**. Do not build unfinished or unapproved modules from assumptions.

## Completed / In Preparation
- **Phase 0 — Environment and Project Audit** *(Completed)*
  - Verified Windows 10 Pro (`10.0.19045`, 64-bit), Intel Core i5-6440HQ, Intel HD Graphics 530, 7.89 GB RAM (`1.06 GB` free at audit), `C:` drive (`20.54 GB` free at audit).
  - Verified installed: Node.js `v24.18.0`, npm `11.16.0`, Git `2.53.0.windows.2`, WebView2 Evergreen `159.0.4402.72`.
  - Identified missing prerequisites: Rust/`rustup`/`cargo`, MSVC C++ Build Tools, Windows 10/11 SDK.
- **Pre-Phase 1 — Documentation, `.gitignore`, Git Baseline & Prerequisite Prep** *(Docs/Git complete; prerequisites pending)*
  - Reconciled docs with the three approved architecture decisions (`rusqlite` bundled on Rust, centralized CSS Custom Properties, single main window + in-app Orbit Bar first).
  - **Pending user action before Phase 1**: free disk space on `C:` (target `30–35+ GB` free), install minimal MSVC C++ Build Tools + Windows SDK + Rust (`x86_64-pc-windows-msvc`), and place approved screenshots in `design/reference/` prior to Phase 2.

## Planned (Not Yet Implemented)
1. **Phase 1 — Foundation**
   - Initialize Tauri 2 + React + TypeScript + Vite + Tailwind CSS + Zustand + Motion + Lucide.
   - Set up folder skeleton (`features/`, `components/`, `stores/`, `services/`, `types/`, `styles/`), CSS Custom Property token files (dark default + light/Theme Studio structure without building Theme Studio UI), offline-first `Inter` weights, repository adapter interfaces (in-memory first), and minimal Tauri capabilities.
   - Record cold start and idle RAM/CPU baseline.
2. **Phase 2 — Dashboard and Orbit Bar** *(requires approved screenshots)*
   - Build app shell, navigation, Dashboard, and in-app Orbit Bar inside the single main window.
   - Wire shared Zustand state and reduced-motion-safe Motion transitions.
3. **Phase 3 — Notes and Tasks** *(requires approved screenshots)*
   - Build Notes and Tasks workspaces with shared state linked to Dashboard and Orbit Bar quick actions.
4. **Phase 4 — Calendar** *(requires approved screenshots)*
   - Build Calendar workspace referencing task deadlines directly (no duplicated task records) and feeding Dashboard upcoming events.
5. **Phase 5 — SQLite Persistence**
   - Finalize `docs/database-schema.md`.
   - Implement Rust-side `rusqlite` (`bundled`) database layer, parameterized queries, foreign keys, WAL mode, versioned migrations, and typed Tauri commands.
   - Swap frontend repository adapters from in-memory to SQLite IPC without rewriting feature UI.
6. **Phase 6 — Future Modules** *(gated on approved designs)*
   - Music, Focus, System Monitor, Habit Tracker.
   - Settings and full Theme Studio (Dark/Light, presets, HEX/RGB/HSL, dynamic & wallpaper palettes, live preview, CRUD, import/export).
   - Floating Widgets (evaluate WebView2 RAM overhead before adding secondary windows).
7. **Phase 7 — Windows Integration**
   - System tray / close-to-tray, global hotkey for native Orbit Bar, Windows notifications, optional autostart, and least-privilege capability audit.
8. **Phase 8 — Testing, Optimization, and Release Readiness**
   - Full regression pass, Windows 10 (`10.0.19045`) verification, performance profiling on target hardware (8 GB RAM / i5-6440HQ / Intel HD Graphics 530), and production installer verification.

Implement incrementally. Never claim planned features or persistence are complete until implemented and verified.
