# ORBIT Interaction Guidelines

Status: active baseline applied to implemented Phases 2–4 prototypes; live desktop runtime interaction verification and open details below remain pending.

- Keep navigation and shared controls consistent across modules.
- Provide clear hover, focus, active, disabled, loading, and empty states.
- Use confirmations for destructive actions.
- Keep keyboard interactions predictable, including clear focus management for dialogs and the Orbit Bar.
- Respect user motion preferences (`prefers-reduced-motion`) and animate GPU-composited properties only.
- Orbit Bar starts as an in-app experience within the single main window and must reflect shared application state.
- Future floating widgets and detached windows must also reflect shared state once justified by performance measurements and approved designs.
- Global OS shortcuts, system tray / close-to-tray behavior, and Windows notifications are deferred to Phase 11 — Windows Integration and must not be claimed until implemented in Tauri and verified on Windows 10.

## Open details to confirm with approved designs
- Complete keyboard shortcut table (including Orbit Bar toggle inside the app and future global hotkey)
- Undo toast vs confirmation dialog rules per destructive action
- Exact navigation collapse/expand behavior and focus trapping rules
