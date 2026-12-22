# ORBIT Design References

Status: `design/reference/` does not exist yet. Approved screenshots and relevant design specifications must be added to `design/reference/` **before implementation of each corresponding UI module**. Do **not** require all future module references before starting Phase 1 or the initial approved modules (Phases 2–4).

Figma Make: https://www.figma.com/make/cggQflLYQzCIMZxF5yhzbd/ORBIT-Productivity-Desktop-App

## Required references by phase
- **Phase 2 — Dashboard and Orbit Bar** *(required before starting Phase 2)*:
  - `dashboard.png`
  - `orbit-bar-compact.png`
  - `orbit-bar-expanded.png`
  - Relevant layout, spacing, navigation, and interaction specifications
- **Phase 3 — Notes and Tasks** *(required before starting Phase 3)*:
  - `notes.png`
  - `tasks.png`
  - Relevant CRUD, filtering, and empty/confirmation state specifications
- **Phase 4 — Calendar** *(required before starting Phase 4)*:
  - `calendar.png`
  - Relevant view, navigation, event, and task-deadline display specifications
- **Phase 6 — Additional Modules** *(required individually before each module)*:
  - Add approved screenshots and specifications for each module (Music, Focus, System Monitor, Habit Tracker, Floating Widgets, Settings and full Theme Studio) only before implementing that specific module.

## Implementation alignment notes
- Do not assume the Figma Make URL automatically exposes inspectable Figma design nodes through MCP. Rely on approved local screenshots and specifications when MCP node inspection is unavailable.
- Per the approved architecture decision, Orbit Bar (compact and expanded states) starts as an **in-app component inside the single main window**. Detached native WebView windows are deferred until performance measurements justify them.
- Before implementing each corresponding UI module, record exact layout proportions, window dimensions, border/radius/spacing details, navigation structure, and light-theme values (if approved) alongside the screenshots in `design/reference/` or in this file.
