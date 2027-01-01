import type {
  ThemeColorTokenKey,
  ThemeMode,
  ThemePresetId,
  ThemeTokenOverrides,
} from '../../types/theme.ts';
import {
  normalizeHex,
  pickReadableTextOnColor,
  shiftBrightness,
  withAlpha,
} from './contrast.ts';

export type AdvancedColorCategory =
  | 'background'
  | 'surfaces'
  | 'text'
  | 'accent'
  | 'borders';

export interface ThemeTokenFieldMeta {
  key: ThemeColorTokenKey;
  label: string;
  category: AdvancedColorCategory;
}

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  baseMode: ThemeMode;
  defaultAccent: string;
  secondaryAccent: string;
  previewDots: readonly [string, string, string];
  backdropStops: readonly [string, string, string, string];
  tokens: Record<ThemeColorTokenKey, string>;
}

export interface AccentSwatch {
  id: string;
  label: string;
  hex: string;
}

export const CURATED_ACCENT_SWATCHES: readonly AccentSwatch[] = [
  { id: 'orbit-blue', label: 'Orbit Blue', hex: '#91B6FF' },
  { id: 'cyan', label: 'Glacier Cyan', hex: '#49CBE3' },
  { id: 'azure', label: 'Sky Azure', hex: '#4D9BF5' },
  { id: 'indigo', label: 'Twilight Indigo', hex: '#7A88F5' },
  { id: 'lavender', label: 'Soft Lavender', hex: '#B39DF7' },
  { id: 'emerald', label: 'Mint Emerald', hex: '#52D19C' },
  { id: 'amber', label: 'Warm Amber', hex: '#F6BA5A' },
  { id: 'rose', label: 'Coral Rose', hex: '#F67F8D' },
];

export const ADVANCED_COLOR_CATEGORIES: readonly {
  id: AdvancedColorCategory;
  label: string;
}[] = [
  { id: 'background', label: 'Background' },
  { id: 'surfaces', label: 'Surfaces' },
  { id: 'text', label: 'Text' },
  { id: 'accent', label: 'Accent' },
  { id: 'borders', label: 'Borders & effects' },
];

export const ADVANCED_COLOR_FIELDS: readonly ThemeTokenFieldMeta[] = [
  // Background
  { key: '--color-bg', label: 'Main background', category: 'background' },
  { key: '--color-surface', label: 'Secondary background', category: 'background' },
  { key: '--color-surface-elevated', label: 'Elevated background', category: 'background' },
  // Surfaces
  { key: '--color-surface-hover', label: 'Card hover surface', category: 'surfaces' },
  { key: '--color-surface-active', label: 'Active surface', category: 'surfaces' },
  { key: '--color-surface-glass', label: 'Overlay surface', category: 'surfaces' },
  // Text
  { key: '--color-text-primary', label: 'Primary text', category: 'text' },
  { key: '--color-text-secondary', label: 'Secondary text', category: 'text' },
  { key: '--color-text-muted', label: 'Muted text', category: 'text' },
  { key: '--color-text-on-accent', label: 'Button text on accent', category: 'text' },
  // Accent
  { key: '--color-accent', label: 'Primary accent', category: 'accent' },
  { key: '--color-accent-hover', label: 'Accent hover', category: 'accent' },
  { key: '--color-accent-secondary', label: 'Secondary accent', category: 'accent' },
  { key: '--color-focus-ring', label: 'Focus ring', category: 'accent' },
  // Borders & effects
  { key: '--color-border', label: 'Default border', category: 'borders' },
  { key: '--color-border-subtle', label: 'Subtle border', category: 'borders' },
  { key: '--color-border-strong', label: 'Strong border', category: 'borders' },
  { key: '--color-status-ready', label: 'Ready status', category: 'borders' },
  { key: '--color-status-warning', label: 'Warning status', category: 'borders' },
  { key: '--color-status-danger', label: 'Danger status', category: 'borders' },
  { key: '--color-status-info', label: 'Info status', category: 'borders' },
];

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'orbit-dark',
    name: 'Orbit Dark',
    baseMode: 'dark',
    defaultAccent: '#91B6FF',
    secondaryAccent: '#A5B4FC',
    previewDots: ['#25334B', '#91B6FF', '#A5B4FC'],
    backdropStops: ['#0B1120', '#182A4D', '#2D4A7C', '#142038'],
    tokens: {
      '--color-bg': '#0B1120',
      '--color-surface': '#121C2E',
      '--color-surface-elevated': '#1E2B42',
      '--color-surface-hover': '#18243A',
      '--color-surface-active': '#22314B',
      '--color-surface-glass': 'rgba(18, 28, 46, 0.90)',
      '--color-accent': '#91B6FF',
      '--color-accent-hover': '#A6C4FF',
      '--color-accent-soft': 'rgba(145, 182, 255, 0.14)',
      '--color-accent-border': 'rgba(145, 182, 255, 0.36)',
      '--color-accent-secondary': '#A5B4FC',
      '--color-accent-secondary-soft': 'rgba(165, 180, 252, 0.12)',
      '--color-accent-secondary-border': 'rgba(165, 180, 252, 0.30)',
      '--color-text-primary': '#F1F5F9',
      '--color-text-secondary': '#B4C3D6',
      '--color-text-muted': '#8B9BB5',
      '--color-text-on-accent': '#0B1120',
      '--color-border': '#25334B',
      '--color-border-subtle': 'rgba(148, 163, 184, 0.16)',
      '--color-border-strong': 'rgba(148, 163, 184, 0.30)',
      '--color-focus-ring': '#91B6FF',
      '--color-status-ready': '#6EE7B7',
      '--color-status-warning': '#FCD34D',
      '--color-status-danger': '#FCA5A5',
      '--color-status-info': '#93C5FD',
    },
  },
  {
    id: 'orbit-light',
    name: 'Orbit Light',
    baseMode: 'light',
    defaultAccent: '#2B4E96',
    secondaryAccent: '#4338CA',
    previewDots: ['#FFFFFF', '#2B4E96', '#4338CA'],
    backdropStops: ['#E4EEF8', '#C6D9EC', '#9FBAD6', '#D9E6F2'],
    tokens: {
      '--color-bg': '#F3F6FA',
      '--color-surface': '#FFFFFF',
      '--color-surface-elevated': '#E8EEF5',
      '--color-surface-hover': '#EDF2F8',
      '--color-surface-active': '#E0E8F2',
      '--color-surface-glass': 'rgba(255, 255, 255, 0.92)',
      '--color-accent': '#2B4E96',
      '--color-accent-hover': '#223E78',
      '--color-accent-soft': 'rgba(43, 78, 150, 0.10)',
      '--color-accent-border': 'rgba(43, 78, 150, 0.30)',
      '--color-accent-secondary': '#4338CA',
      '--color-accent-secondary-soft': 'rgba(67, 56, 202, 0.09)',
      '--color-accent-secondary-border': 'rgba(67, 56, 202, 0.24)',
      '--color-text-primary': '#0F172A',
      '--color-text-secondary': '#334155',
      '--color-text-muted': '#526074',
      '--color-text-on-accent': '#FFFFFF',
      '--color-border': '#CBD5E1',
      '--color-border-subtle': 'rgba(15, 23, 42, 0.10)',
      '--color-border-strong': 'rgba(15, 23, 42, 0.24)',
      '--color-focus-ring': '#2B4E96',
      '--color-status-ready': '#047857',
      '--color-status-warning': '#B45309',
      '--color-status-danger': '#B91C1C',
      '--color-status-info': '#1D4ED8',
    },
  },
  {
    id: 'deep-space',
    name: 'Deep Space',
    baseMode: 'dark',
    defaultAccent: '#C084FC',
    secondaryAccent: '#E879F9',
    previewDots: ['#231736', '#C084FC', '#E879F9'],
    backdropStops: ['#0A0614', '#1E1138', '#4A216B', '#180E2B'],
    tokens: {
      '--color-bg': '#0A0714',
      '--color-surface': '#130E24',
      '--color-surface-elevated': '#21193B',
      '--color-surface-hover': '#1B1432',
      '--color-surface-active': '#291E48',
      '--color-surface-glass': 'rgba(19, 14, 36, 0.90)',
      '--color-accent': '#C084FC',
      '--color-accent-hover': '#D0A1FD',
      '--color-accent-soft': 'rgba(192, 132, 252, 0.15)',
      '--color-accent-border': 'rgba(192, 132, 252, 0.36)',
      '--color-accent-secondary': '#E879F9',
      '--color-accent-secondary-soft': 'rgba(232, 121, 249, 0.12)',
      '--color-accent-secondary-border': 'rgba(232, 121, 249, 0.28)',
      '--color-text-primary': '#F5F3FF',
      '--color-text-secondary': '#C6BBE0',
      '--color-text-muted': '#9A8DBA',
      '--color-text-on-accent': '#0A0714',
      '--color-border': '#2D224D',
      '--color-border-subtle': 'rgba(196, 181, 253, 0.15)',
      '--color-border-strong': 'rgba(196, 181, 253, 0.30)',
      '--color-focus-ring': '#C084FC',
      '--color-status-ready': '#6EE7B7',
      '--color-status-warning': '#FCD34D',
      '--color-status-danger': '#FDA4AF',
      '--color-status-info': '#93C5FD',
    },
  },
  {
    id: 'aurora',
    name: 'Aurora',
    baseMode: 'dark',
    defaultAccent: '#4ED6B4',
    secondaryAccent: '#67E8F9',
    previewDots: ['#133330', '#4ED6B4', '#67E8F9'],
    backdropStops: ['#071416', '#0D2C2B', '#186352', '#0B2220'],
    tokens: {
      '--color-bg': '#071315',
      '--color-surface': '#0D2023',
      '--color-surface-elevated': '#153136',
      '--color-surface-hover': '#11282C',
      '--color-surface-active': '#1A3B41',
      '--color-surface-glass': 'rgba(13, 32, 35, 0.90)',
      '--color-accent': '#4ED6B4',
      '--color-accent-hover': '#6FE0C4',
      '--color-accent-soft': 'rgba(78, 214, 180, 0.14)',
      '--color-accent-border': 'rgba(78, 214, 180, 0.36)',
      '--color-accent-secondary': '#67E8F9',
      '--color-accent-secondary-soft': 'rgba(103, 232, 249, 0.12)',
      '--color-accent-secondary-border': 'rgba(103, 232, 249, 0.28)',
      '--color-text-primary': '#ECFEFA',
      '--color-text-secondary': '#B0D2CE',
      '--color-text-muted': '#81AAA6',
      '--color-text-on-accent': '#071315',
      '--color-border': '#1E4147',
      '--color-border-subtle': 'rgba(148, 216, 210, 0.15)',
      '--color-border-strong': 'rgba(148, 216, 210, 0.30)',
      '--color-focus-ring': '#4ED6B4',
      '--color-status-ready': '#6EE7B7',
      '--color-status-warning': '#FCD34D',
      '--color-status-danger': '#FCA5A5',
      '--color-status-info': '#67E8F9',
    },
  },
  {
    id: 'sunset',
    name: 'Sunset',
    baseMode: 'dark',
    defaultAccent: '#F8A07A',
    secondaryAccent: '#F48FB1',
    previewDots: ['#3B222D', '#F8A07A', '#F48FB1'],
    backdropStops: ['#160E14', '#381B25', '#91463E', '#2A161E'],
    tokens: {
      '--color-bg': '#150D12',
      '--color-surface': '#21151D',
      '--color-surface-elevated': '#32212D',
      '--color-surface-hover': '#291B24',
      '--color-surface-active': '#3C2835',
      '--color-surface-glass': 'rgba(33, 21, 29, 0.90)',
      '--color-accent': '#F8A07A',
      '--color-accent-hover': '#FAB496',
      '--color-accent-soft': 'rgba(248, 160, 122, 0.15)',
      '--color-accent-border': 'rgba(248, 160, 122, 0.36)',
      '--color-accent-secondary': '#F48FB1',
      '--color-accent-secondary-soft': 'rgba(244, 143, 177, 0.12)',
      '--color-accent-secondary-border': 'rgba(244, 143, 177, 0.28)',
      '--color-text-primary': '#FDF2F4',
      '--color-text-secondary': '#D8BDC4',
      '--color-text-muted': '#B4949E',
      '--color-text-on-accent': '#150D12',
      '--color-border': '#432C3A',
      '--color-border-subtle': 'rgba(244, 194, 194, 0.15)',
      '--color-border-strong': 'rgba(244, 194, 194, 0.30)',
      '--color-focus-ring': '#F8A07A',
      '--color-status-ready': '#6EE7B7',
      '--color-status-warning': '#FCD34D',
      '--color-status-danger': '#FDA4AF',
      '--color-status-info': '#93C5FD',
    },
  },
  {
    id: 'monochrome',
    name: 'Monochrome',
    baseMode: 'dark',
    defaultAccent: '#CBD5E1',
    secondaryAccent: '#E2E8F0',
    previewDots: ['#272B33', '#94A3B8', '#E2E8F0'],
    backdropStops: ['#0D0E10', '#1E2126', '#464C56', '#181A1E'],
    tokens: {
      '--color-bg': '#0D0E10',
      '--color-surface': '#16181C',
      '--color-surface-elevated': '#24272D',
      '--color-surface-hover': '#1D2025',
      '--color-surface-active': '#2B2F36',
      '--color-surface-glass': 'rgba(22, 24, 28, 0.92)',
      '--color-accent': '#CBD5E1',
      '--color-accent-hover': '#E2E8F0',
      '--color-accent-soft': 'rgba(203, 213, 225, 0.14)',
      '--color-accent-border': 'rgba(203, 213, 225, 0.34)',
      '--color-accent-secondary': '#E2E8F0',
      '--color-accent-secondary-soft': 'rgba(226, 232, 240, 0.10)',
      '--color-accent-secondary-border': 'rgba(226, 232, 240, 0.24)',
      '--color-text-primary': '#F8FAFC',
      '--color-text-secondary': '#C1C8D1',
      '--color-text-muted': '#969FA9',
      '--color-text-on-accent': '#0D0E10',
      '--color-border': '#32363E',
      '--color-border-subtle': 'rgba(203, 213, 225, 0.14)',
      '--color-border-strong': 'rgba(203, 213, 225, 0.28)',
      '--color-focus-ring': '#CBD5E1',
      '--color-status-ready': '#6EE7B7',
      '--color-status-warning': '#FCD34D',
      '--color-status-danger': '#FCA5A5',
      '--color-status-info': '#BFDBFE',
    },
  },
];

export const DEFAULT_PRESET_ID: ThemePresetId = 'orbit-dark';

export function getPresetById(id: string | null | undefined): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0];
}

export function getDefaultPresetForMode(mode: ThemeMode): ThemePreset {
  return mode === 'light' ? getPresetById('orbit-light') : getPresetById('orbit-dark');
}

/**
 * Resolves the complete semantic token map from a preset + accent override + manual token overrides.
 * When `reduceTransparency` is enabled, glass surface tokens resolve to solid surface tokens.
 */
export function resolveThemeTokens(
  preset: ThemePreset,
  accentColorOverride: string | null,
  tokenOverrides: ThemeTokenOverrides,
  options?: { reduceTransparency?: boolean },
): Record<ThemeColorTokenKey, string> {
  const resolved: Record<ThemeColorTokenKey, string> = { ...preset.tokens };

  const normalizedAccent = accentColorOverride ? normalizeHex(accentColorOverride) : null;
  if (normalizedAccent) {
    resolved['--color-accent'] = normalizedAccent;
    resolved['--color-accent-hover'] = shiftBrightness(
      normalizedAccent,
      preset.baseMode === 'dark' ? 0.14 : -0.14,
    );
    resolved['--color-accent-soft'] = withAlpha(
      normalizedAccent,
      preset.baseMode === 'dark' ? 0.14 : 0.10,
    );
    resolved['--color-accent-border'] = withAlpha(normalizedAccent, 0.36);
    resolved['--color-focus-ring'] = normalizedAccent;
    resolved['--color-text-on-accent'] = pickReadableTextOnColor(normalizedAccent);
  }

  for (const [key, value] of Object.entries(tokenOverrides) as Array<
    [ThemeColorTokenKey, string | undefined]
  >) {
    if (typeof value === 'string' && value.trim().length > 0) {
      resolved[key] = value.trim();
    }
  }

  if (options?.reduceTransparency) {
    resolved['--color-surface-glass'] = resolved['--color-surface'];
  }

  return resolved;
}
