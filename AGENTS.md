# ORBIT — AI Agent Instructions

## 1. Project identity
- Product: ORBIT
- Tagline: Everything you need, within your orbit.
- Goal: premium, lightweight, local-first Windows productivity desktop app.
- Target: Windows 10 and compatible newer Windows versions.

## 2. Product modules
Approved design prototypes:
1. Dashboard
2. Orbit Bar
3. Notes
4. Tasks
5. Calendar

Planned modules (aligned with the 12-phase roadmap in `docs/development-roadmap.md`):
6. Music Workspace *(Phase 6 — approved architecture v1.2, implementation not started)*
7. Lyrics & Music Editor *(Phase 7)*
8. Focus *(Phase 8 — Productivity Suite)*
9. Habit Tracker *(Phase 8 — Productivity Suite)*
10. Settings & Theme Studio *(Phase 9)*
11. Cursor Studio & ORBIT Singularity *(Phase 10 — Desktop Customization)*
12. System Monitor *(Planned — TBD)*
13. Floating Widgets *(Planned — TBD; deferred pending RAM measurements)*

Windows integration (Phase 11) and optimization/final QA (Phase 12) are tracked as roadmap phases, not standalone product modules.

Do not invent or redesign unfinished module interfaces. Implement them only when approved references are supplied.

## 3. Technology direction
- Desktop: Tauri 2 + Rust
- Frontend: React + TypeScript + Vite
- Styling: Tailwind CSS
- State: Zustand
- Animation: Motion
- Icons: Lucide
- Persistence (Phase 5 backend/adapters implemented; live restart verification pending): SQLite via Rust-side `rusqlite` (`0.44`, bundled) with typed Tauri commands and parameterized SQL (`settings`, `themes`, and backup IPCs are not yet wired to UI/stores)

Inspect the actual repository before selecting or changing dependency versions. Do not install packages or change system configuration without approval.

## 4. Design source of truth
Figma Make project:
https://www.figma.com/make/cggQflLYQzCIMZxF5yhzbd/ORBIT-Productivity-Desktop-App

Local references belong in `design/reference/`.
Design documentation belongs in `docs/`.

Rules:
- Follow approved designs closely.
- Do not replace layouts with generic dashboard templates.
- Preserve layout proportions, typography, spacing, hierarchy, and interactions.
- Inspect Figma context when accessible; otherwise use supplied screenshots and documentation.
- If an important design detail is unavailable, ask instead of guessing.

## 5. Design system
Initial tokens:
- Background: #0B1120
- Surface: #151E30
- Elevated surface: #25334B
- Primary accent: #7597D8
- Secondary accent: #A5B4FC
- Primary text: #F1F5F9
- Secondary text: #94A3B8
- Muted text: #64748B
- Typography: Inter

Use centralized CSS Custom Properties as the global design token architecture (under `src/styles/`). All components must consume semantic tokens; avoid scattered hardcoded colors.

Future theme system must support:
- Dark and Light modes
- Preset themes
- Manual color editing (HEX, RGB, HSL)
- Dynamic palette generation
- Wallpaper-derived palettes
- Live preview
- Save, rename, duplicate, and delete custom themes
- Import/export themes

Do not build the full Theme Studio (Phase 9) until its approved design is available. Ensure the architecture can support global theme tokens.

## 6. Architecture
- Feature-specific code belongs in `src/features/`.
- Reusable UI belongs in `src/components/`.
- Shared state belongs in `src/stores/`.
- Business logic, typed IPC wrappers, and repository/service adapters belong in `src/services/`.
- Shared types belong in `src/types/`.
- Centralized design tokens and theme definitions belong in `src/styles/`.
- Native functionality, database access, and typed commands belong in `src-tauri/`.

Start with a single main application window and an in-app Orbit Bar. Defer secondary native WebView windows until real performance measurements justify them.

Keep UI decoupled from storage through repository/service adapters so browser preview/tests can use in-memory data and desktop uses SQLite IPC (Phase 5) without rewriting feature components.

Do not create duplicate sources of truth or unnecessary abstractions.

## 7. Shared state
Keep shared data consistent across modules:
- Dashboard task summaries reflect Tasks data.
- Calendar displays task deadlines without duplicating task records.
- Dashboard upcoming events reflect Calendar data.
- Orbit Bar and dashboard reflect shared focus/playback state.
- Notes created from quick actions appear in the Notes workspace.

## 8. Data and persistence
Use Rust-side `rusqlite` with bundled SQLite for persistent local data (Phase 5 backend/adapters implemented; live desktop restart verification and settings/themes/backup UI wiring remain pending).
Expose data operations only through typed Tauri commands using parameterized SQL; do not expose raw SQL to the WebView.
Provide centralized database access, `PRAGMA foreign_keys = ON`, WAL mode, and versioned schema migrations.
Do not claim persistence until it is implemented and tested.
Protect user data during schema migrations.

## 9. Performance
Development target hardware:
- 8 GB RAM
- Intel Core i5 6th generation
- Intel integrated graphics
- 256 GB SSD

Avoid unnecessary dependencies, excessive background processes, continuous animation loops, memory leaks, unnecessary polling, heavy real-time blur/backdrop-filter effects on integrated graphics, secondary WebView windows until measured, and avoidable React re-renders.

## 10. Required workflow
Before a substantial change:
1. Inspect the repository and relevant files.
2. Read applicable documentation.
3. Inspect approved design references.
4. Identify reusable components and affected modules.
5. Present a concise implementation plan for major changes.
6. Implement incrementally.
7. Run relevant tests and TypeScript checks.
8. Run a production build.
9. Perform regression checks.
10. Report changed files, results, and limitations.

Never rewrite working modules without a clear reason. Do not silently remove existing features.

## 11. Quality and security
- Maintain TypeScript correctness.
- Handle errors and loading/empty states.
- Apply minimal Tauri permissions.
- Validate frontend/backend inputs.
- Do not expose credentials, tokens, or secrets.
- Avoid unnecessary system privileges.
- Do not claim unverified functionality.

## 12. Communication
Before major work, explain affected modules and risks.
After work, report:
- What changed
- Files changed
- Verification performed and actual results
- Incomplete features and known limitations

## 13. Final principle
ORBIT must remain one cohesive application: one design language, shared state, maintainable architecture, and verified behavior. Build incrementally and preserve approved designs.
