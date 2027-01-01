import type { ThemeMode, ThemeTokenOverrides } from '../types/theme.ts';

const appliedOverrideKeys = new Set<string>();

export interface AppearanceFlags {
  mountainBackdrop: boolean;
  reduceTransparency: boolean;
  reduceMotion: boolean;
}

/**
 * Applies the active theme scope to `<html>` (`data-theme="dark" | "light"`).
 * Updates CSS variables directly without forcing React component subtrees to restyle.
 */
export function applyThemeMode(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = mode;
}

/**
 * Applies global appearance flags onto `<html>` dataset attributes:
 * `data-mountain-backdrop`, `data-reduce-transparency`, and `data-reduce-motion`.
 */
export function applyAppearanceFlags(flags: AppearanceFlags): void {
  if (typeof document === 'undefined') return;
  const dataset = document.documentElement.dataset;
  dataset.mountainBackdrop = flags.mountainBackdrop ? 'true' : 'false';
  dataset.reduceTransparency = flags.reduceTransparency ? 'true' : 'false';
  dataset.reduceMotion = flags.reduceMotion ? 'true' : 'false';
}

/**
 * Applies custom semantic CSS token overrides on `:root` for live preview
 * and applied themes in Theme Studio (Phase 9). Tracks applied keys for clean resets.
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
