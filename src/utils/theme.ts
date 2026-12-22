import type { ThemeMode, ThemeTokenOverrides } from '../types/theme.ts';

const appliedOverrideKeys = new Set<string>();

/**
 * Applies the active theme scope to `<html>` (`data-theme="dark" | "light"`).
 * Updates CSS variables directly without forcing React component subtrees to restyle.
 */
export function applyThemeMode(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = mode;
}

/**
 * Applies custom semantic CSS token overrides on `:root` for future live preview
 * in Theme Studio (Phase 6). Tracks applied keys for clean resets.
 */
export function applyThemeOverrides(overrides: ThemeTokenOverrides): void {
  if (typeof document === 'undefined') return;
  clearThemeOverrides();
  const rootStyle = document.documentElement.style;
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === 'string' && value.trim().length > 0) {
      rootStyle.setProperty(key, value);
      appliedOverrideKeys.add(key);
    }
  }
}

export function clearThemeOverrides(): void {
  if (typeof document === 'undefined') return;
  const rootStyle = document.documentElement.style;
  for (const key of appliedOverrideKeys) {
    rootStyle.removeProperty(key);
  }
  appliedOverrideKeys.clear();
}
