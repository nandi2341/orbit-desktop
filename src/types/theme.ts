export type ThemeMode = 'dark' | 'light';
export type AppearanceThemeMode = 'dark' | 'light' | 'system';

export type ThemePresetId =
  | 'orbit-dark'
  | 'orbit-light'
  | 'deep-space'
  | 'aurora'
  | 'sunset'
  | 'monochrome';

/**
 * Semantic CSS Custom Property names editable by Theme Studio (Phase 9).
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
 * Canonical theme schema used by legacy Phase 5 theme records.
 */
export interface ThemeDefinition {
  id: string;
  name: string;
  mode: ThemeMode;
  builtIn: boolean;
  tokens: ThemeTokenOverrides;
}

export interface AppearanceSettings {
  themeMode: AppearanceThemeMode;
  activeThemeId: string;
  accentColorOverride: string | null;
  tokenOverrides: ThemeTokenOverrides;
  mountainBackdrop: boolean;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  updatedAt: string;
}

export interface UpdateAppearanceSettingsInput {
  themeMode?: AppearanceThemeMode;
  activeThemeId?: string;
  accentColorOverride?: string | null;
  tokenOverrides?: ThemeTokenOverrides;
  mountainBackdrop?: boolean;
  reduceTransparency?: boolean;
  reduceMotion?: boolean;
}

export interface CustomThemeRecord {
  id: string;
  name: string;
  baseMode: ThemeMode;
  basePresetId: string;
  accentColor: string;
  tokenOverrides: ThemeTokenOverrides;
  createdAt: string;
  updatedAt: string;
}

export interface SaveCustomThemeInput {
  id?: string | null;
  name: string;
  baseMode: ThemeMode;
  basePresetId: string;
  accentColor: string;
  tokenOverrides: ThemeTokenOverrides;
}
