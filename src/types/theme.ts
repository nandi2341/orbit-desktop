export type ThemeMode = 'dark' | 'light';

/**
 * Semantic CSS Custom Property names editable by the future Theme Studio (Phase 9).
 * Every key maps 1:1 to a CSS variable defined in src/styles/themes.css.
 */
export type ThemeColorTokenKey =
  | '--color-bg'
  | '--color-surface'
  | '--color-surface-elevated'
  | '--color-surface-hover'
  | '--color-surface-active'
  | '--color-surface-glass'
  | '--color-accent'
  | '--color-accent-hover'
  | '--color-accent-soft'
  | '--color-accent-border'
  | '--color-accent-secondary'
  | '--color-accent-secondary-soft'
  | '--color-accent-secondary-border'
  | '--color-text-primary'
  | '--color-text-secondary'
  | '--color-text-muted'
  | '--color-text-on-accent'
  | '--color-border'
  | '--color-border-subtle'
  | '--color-border-strong'
  | '--color-focus-ring'
  | '--color-status-ready'
  | '--color-status-warning'
  | '--color-status-danger'
  | '--color-status-info';

export type ThemeTokenOverrides = Partial<Record<ThemeColorTokenKey, string>>;

/**
 * Canonical theme schema designed for future Theme Studio presets,
 * custom theme CRUD, SQLite persistence (Phase 5 backend/adapters ready; UI wiring pending Phase 9), and JSON import/export.
 */
export interface ThemeDefinition {
  id: string;
  name: string;
  mode: ThemeMode;
  builtIn: boolean;
  tokens: ThemeTokenOverrides;
}
