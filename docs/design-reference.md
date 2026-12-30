# ORBIT Design References

Status: Local `.jpg` design references exist in `design/reference/` for **Phases 2–4** and **Phase 6 — Music Workspace** (including the Phase 7 Lyrics & Editor visual direction). References for **Phases 8–10** have **not yet been supplied** and must be added before implementing each corresponding UI module.

Figma Make: https://www.figma.com/make/cggQflLYQzCIMZxF5yhzbd/ORBIT-Productivity-Desktop-App

## Verified local references (Phases 2–4)
- **Phase 2 — Dashboard & Orbit Bar**:
  - `design/reference/01-dashboard/dashboard.jpg`
  - `design/reference/02-orbit-bar/orbit-bar-compact.jpg`
  - `design/reference/02-orbit-bar/orbit-bar-expanded.jpg`
- **Phase 3 — Notes & Tasks**:
  - `design/reference/03-notes/notes.jpg`
  - `design/reference/04-tasks/tasks.jpg`
- **Phase 4 — Calendar**:
  - `design/reference/05-calendar/calendar_1.jpg`
  - `design/reference/05-calendar/calendar_2.jpg`

- **Phase 6 — Music Workspace** *(reference screenshots supplied; implementation not started)*:
  - `design/reference/06-music/music-home.jpg` (1918×825)
  - `design/reference/06-music/music-library.jpg` (1919×828)
  - `design/reference/06-music/music-album.jpg` (1917×825)
  - `design/reference/06-music/music-artist.jpg` (1919×831)
  - `design/reference/06-music/music-playlist.jpg` (1918×827)
  - `design/reference/06-music/music-queue.jpg` (1919×827)
  - `design/reference/06-music/music-sources.jpg` (1917×819)
- **Phase 7 — Lyrics & Music Editor** *(visual direction only; out of Phase 6 implementation scope)*:
  - `design/reference/06-music/music-lyrics_editor.jpg` (1919×831)

*(Side-by-side live desktop visual alignment against Phases 2–4 references remains pending until `npm run tauri dev` is verified.)*

## Pending references (Phases 8–10, per-module gate)
- **Phase 8 — Productivity Suite (Focus and Habits)**: approved Focus and Habit Tracker screenshots/specs.
- **Phase 9 — Theme Studio**: approved Settings and Theme Studio screenshots/specs (including finalized light-theme palette values if revised).
- **Phase 10 — Desktop Customization (Cursor Studio and ORBIT Singularity)**: approved Cursor Studio and ORBIT Singularity screenshots/specs.
- **Unassigned planned modules** (`System Monitor`, `Floating Widgets`): approved screenshots/specs required before implementation if scheduled into the roadmap.

## Implementation alignment notes
- Do not assume the Figma Make URL automatically exposes inspectable Figma design nodes through MCP. Rely on approved local screenshots and specifications when MCP node inspection is unavailable.
- Per the approved architecture decision, Orbit Bar (compact and expanded states) starts as an **in-app component inside the single main window**. Detached native WebView windows are deferred until performance measurements justify them.
- Do not rename or move existing reference files without updating `src/app/routes.ts` and this document together.
- Before implementing each Phase 6–10 module, record exact layout proportions, window dimensions, border/radius/spacing details, navigation structure, and theme token values alongside its screenshots in `design/reference/`.
- Note: The supplied `06-music/` screenshots come from a browser prototype; Phase 6 implementation must follow **Phase 6.1 Architecture Specification v1.2** where visual prototypes diverge (e.g., `Title A–Z` default sort, List/Grid toggle, separate Priority vs Regular Queue, app-wide adaptive Persistent Player, and distinct semantic source status colors).
