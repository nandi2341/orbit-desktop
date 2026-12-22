# ORBIT Architecture

Status: baseline decisions approved; **Phases 1.1–1.3** complete and **Phase 1.4** static/test/build/security gates **PASS**. Desktop runtime launch (`npm run tauri dev`) and idle RAM/CPU baseline measurements are **BLOCKED** pending free physical RAM. SQLite persistence (`rusqlite`, Phase 5), Windows integrations (Phase 7), and business UI modules (Phases 2–4, 6) are not yet implemented.

## Technology stack
- **Desktop runtime**: Tauri 2 + Rust
- **Frontend**: React + TypeScript + Vite
- **Styling**: Tailwind CSS + centralized CSS Custom Properties
- **State management**: Zustand (granular stores with selector subscriptions)
- **Animation**: Motion (GPU-composited properties only, respecting `prefers-reduced-motion`)
- **Icons**: Lucide (named, tree-shakeable imports)
- **Local persistence (planned, Phase 5)**: SQLite via Rust-side `rusqlite` with `bundled` SQLite

## Approved architecture decisions
1. **Rust-side SQLite (`rusqlite` bundled)**: Future persistence lives exclusively in the Rust backend behind typed Tauri commands with parameterized SQL. Raw SQL is never exposed to the WebView.
2. **Centralized CSS Custom Properties**: All styling consumes semantic CSS variables defined on `:root` / theme scopes so dark/light themes and the future Theme Studio can update palettes globally without refactoring components or triggering React re-renders.
3. **Single main window + in-app Orbit Bar first**: Avoid spawning multiple always-alive WebView2 processes early. Secondary native WebView windows (e.g., detached Orbit Bar or Floating Widgets) are deferred until real memory and CPU measurements on target hardware justify them.

## Directory boundaries
- `src/features/`: module-specific UI and feature logic (`dashboard`, `orbit-bar`, `notes`, `tasks`, `calendar`, and future approved modules)
- `src/components/`: reusable UI primitives consuming semantic tokens only
- `src/stores/`: shared client state (Zustand) with memoized/granular selectors
- `src/services/`: business logic, typed Tauri IPC wrappers, and repository/storage adapters
- `src/types/`: canonical domain types shared across modules
- `src/styles/`: centralized CSS Custom Properties (`tokens.css`, `themes.css`) and Tailwind entry
- `src-tauri/`: native commands, window management, capabilities, and future `rusqlite` database/migration modules

## Repository and service adapter boundary
Features and stores must interact with data through repository/service interfaces in `src/services/` (for example, tasks, notes, and calendar event repositories) rather than calling storage implementations directly:
- **Phases 2–4 (initial UI)**: backed by an in-memory adapter for rapid, verifiable UI and shared-state integration.
- **Phase 5 (SQLite persistence)**: swap in a Tauri IPC adapter backed by Rust-side `rusqlite` commands without rewriting feature components.

## Typed IPC and security boundary
- Frontend calls native functionality only through typed wrappers in `src/services/`.
- Rust command handlers validate inputs and return structured, typed errors.
- Tauri 2 capabilities stay scoped to least privilege — enable only required commands and plugins.
- Persistence, filesystem, and native OS privileges are not enabled until the corresponding phase requires them.

## Windowing model
- **Initial model**: one main application window containing the navigation shell, client-side routing (set up in Phase 1), active workspace, and the in-app **Orbit Bar**.
- **Deferred**: detached native Orbit Bar and Floating Widgets as separate WebView2 windows. Each WebView2 renderer process increases baseline RAM consumption, so secondary windows require measured validation on target hardware before adoption.

## Shared state invariants
- Dashboard task summaries derive from Tasks state.
- Calendar displays task deadlines by referencing Tasks state — never by duplicating task records.
- Dashboard upcoming events derive from Calendar and Tasks state.
- Orbit Bar and Dashboard share focus/playback state once those modules exist.
- Notes and tasks created via quick actions appear immediately in their respective workspaces.

## Performance constraints
Target hardware (Windows 10 `10.0.19045`, 8 GB RAM, Intel Core i5-6440HQ, Intel HD Graphics 530, 256 GB SSD):
- Prefer elevated solid surfaces and crisp 1px borders over large real-time `backdrop-filter: blur()` layers.
- Avoid continuous idle animation loops and background polling when hidden/inactive.
- Self-host only required `Inter` font weights locally (offline-first, no external CDN calls).
- Keep Rust dependencies minimal and avoid unnecessary plugins to control compile time, disk usage, and binary size.

## Principles
- One source of truth per domain entity
- Explicit frontend/backend boundaries
- Minimal native permissions
- Incremental implementation and regression testing
