export const ORBIT_BAR_FOCUS_PRESETS = [25, 45, 60] as const;

export type OrbitBarFocusPreset = (typeof ORBIT_BAR_FOCUS_PRESETS)[number];

export const ORBIT_BAR_DEFAULT_PRESET: OrbitBarFocusPreset = 25;
export const ORBIT_BAR_DEFAULT_VOLUME = 65;

export function formatPresetDuration(minutes: number): string {
  const safeMinutes = Math.max(0, Math.floor(minutes));
  const padded = safeMinutes < 10 ? `0${safeMinutes}` : String(safeMinutes);
  return `${padded}:00`;
}

export function formatOrbitBarTime(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const hh = hours < 10 ? `0${hours}` : String(hours);
  const mm = minutes < 10 ? `0${minutes}` : String(minutes);
  return `${hh}:${mm}`;
}

export function formatOrbitBarDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function clampVolumePercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export interface ShortcutKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Internal in-app Orbit Bar shortcut: Ctrl+K (Cmd+K on macOS).
 * Intentionally avoids Alt+Space (Windows system menu) and global OS hotkeys (Phase 11).
 */
export function isOrbitBarToggleShortcut(event: ShortcutKeyEvent): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'k'
  );
}

/**
 * Checks whether an event target is an editable form control or contenteditable element
 * so internal shortcuts never hijack user text entry.
 */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const candidate = target as { tagName?: unknown; isContentEditable?: unknown };
  if (candidate.isContentEditable === true) return true;
  if (typeof candidate.tagName !== 'string') return false;
  const tag = candidate.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
