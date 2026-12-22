# ORBIT Design References

Status: `design/reference/` does not exist yet. Place approved screenshots there before starting Phase 2 UI implementation.

Figma Make: https://www.figma.com/make/cggQflLYQzCIMZxF5yhzbd/ORBIT-Productivity-Desktop-App

Place approved screenshots in `design/reference/` using descriptive filenames:
- `dashboard.png`
- `orbit-bar-compact.png`
- `orbit-bar-expanded.png`
- `notes.png`
- `tasks.png`
- `calendar.png`

## Implementation alignment notes
- Do not assume the Figma Make URL automatically exposes inspectable Figma design nodes through MCP. Rely on approved local screenshots when MCP node inspection is unavailable.
- Per the approved architecture decision, Orbit Bar (compact and expanded states) starts as an **in-app component inside the single main window**. Detached native WebView windows are deferred until performance measurements justify them.
- Before implementing Phase 2–4 UI, record exact layout proportions, window dimensions, border/radius/spacing details, navigation structure, and light-theme values (if approved) in this file.
