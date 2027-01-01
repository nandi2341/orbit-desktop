import type { ThemeColorTokenKey, ThemeTokenOverrides } from '../../types/theme.ts';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
  a?: number;
}

export interface ContrastCheckPair {
  id: string;
  label: string;
  foreground: string;
  background: string;
  ratio: number;
  threshold: number;
  passes: boolean;
  kind: 'text' | 'focus';
}

export interface ContrastSummary {
  pairs: ContrastCheckPair[];
  allPass: boolean;
  failingCount: number;
}

export function normalizeHex(raw: string): string | null {
  const trimmed = raw.trim();
  const match3 = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (match3) {
    const [r, g, b] = match3[1];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const match6 = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (match6) {
    return `#${match6[1]}`.toUpperCase();
  }
  return null;
}

export function hexToRgb(hex: string): RgbColor | null {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  return { r, g, b, a: 1 };
}

export function rgbToHex({ r, g, b }: Pick<RgbColor, 'r' | 'g' | 'b'>): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Parses a hex color (`#RGB`, `#RRGGBB`) or `rgb()/rgba()` string into RGB components.
 */
export function parseColorToRgb(value: string): RgbColor | null {
  const trimmed = value.trim();
  const fromHex = hexToRgb(trimmed);
  if (fromHex) return fromHex;

  const rgbaMatch =
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(trimmed);
  if (rgbaMatch) {
    const r = Math.max(0, Math.min(255, Number.parseFloat(rgbaMatch[1])));
    const g = Math.max(0, Math.min(255, Number.parseFloat(rgbaMatch[2])));
    const b = Math.max(0, Math.min(255, Number.parseFloat(rgbaMatch[3])));
    const a =
      rgbaMatch[4] !== undefined ? Math.max(0, Math.min(1, Number.parseFloat(rgbaMatch[4]))) : 1;
    if ([r, g, b, a].some((n) => Number.isNaN(n))) return null;
    return { r, g, b, a };
  }
  return null;
}

export function compositeOverBackground(fg: RgbColor, bg: RgbColor): RgbColor {
  const alpha = fg.a ?? 1;
  if (alpha >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1,
  };
}

export function formatRgbTriplet(colorValue: string): string {
  const rgb = parseColorToRgb(colorValue);
  if (!rgb) return '0 · 0 · 0';
  return `${Math.round(rgb.r)} · ${Math.round(rgb.g)} · ${Math.round(rgb.b)}`;
}

export function relativeLuminance(rgb: Pick<RgbColor, 'r' | 'g' | 'b'>): number {
  const linearize = (channel: number): number => {
    const c = Math.max(0, Math.min(255, channel)) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const r = linearize(rgb.r);
  const g = linearize(rgb.g);
  const b = linearize(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Computes WCAG 2.1 contrast ratio between two CSS colors (`#hex` or `rgb()/rgba()`).
 * Returns unrounded numeric ratio in `[1, 21]`.
 */
export function getContrastRatio(foreground: string, background: string): number {
  const bgRgb = parseColorToRgb(background) ?? { r: 11, g: 17, b: 32, a: 1 };
  const rawFg = parseColorToRgb(foreground) ?? { r: 241, g: 245, b: 249, a: 1 };
  const fgRgb = compositeOverBackground(rawFg, bgRgb);
  const l1 = relativeLuminance(fgRgb);
  const l2 = relativeLuminance(bgRgb);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function formatContrastRatio(ratio: number): string {
  return `${ratio.toFixed(2)}:1`;
}

export function pickReadableTextOnColor(backgroundHex: string): string {
  const darkText = '#0B1120';
  const lightText = '#FFFFFF';
  return getContrastRatio(darkText, backgroundHex) >= getContrastRatio(lightText, backgroundHex)
    ? darkText
    : lightText;
}

export function withAlpha(hexOrRgb: string, alpha: number): string {
  const rgb = parseColorToRgb(hexOrRgb);
  if (!rgb) return hexOrRgb;
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${clamped})`;
}

export function shiftBrightness(hex: string, factor: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  if (factor >= 0) {
    return rgbToHex({
      r: rgb.r + (255 - rgb.r) * factor,
      g: rgb.g + (255 - rgb.g) * factor,
      b: rgb.b + (255 - rgb.b) * factor,
    });
  }
  const scale = 1 + factor;
  return rgbToHex({
    r: rgb.r * scale,
    g: rgb.g * scale,
    b: rgb.b * scale,
  });
}

export function colorToInputHex(value: string, fallback = '#0B1120'): string {
  const direct = normalizeHex(value);
  if (direct) return direct;
  const rgb = parseColorToRgb(value);
  if (rgb) return rgbToHex(rgb);
  return fallback;
}

function tokenOrDefault(
  tokens: ThemeTokenOverrides,
  key: ThemeColorTokenKey,
  fallback: string,
): string {
  const val = tokens[key];
  return typeof val === 'string' && val.trim().length > 0 ? val : fallback;
}

/**
 * Evaluates the 6 canonical Theme Studio WCAG 2.1 contrast pairs.
 */
export function evaluateThemeContrast(tokens: ThemeTokenOverrides): ContrastSummary {
  const bg = tokenOrDefault(tokens, '--color-bg', '#0B1120');
  const surface = tokenOrDefault(tokens, '--color-surface', '#151E30');
  const elevated = tokenOrDefault(tokens, '--color-surface-elevated', '#25334B');
  const textPrimary = tokenOrDefault(tokens, '--color-text-primary', '#F1F5F9');
  const textSecondary = tokenOrDefault(tokens, '--color-text-secondary', '#94A3B8');
  const textMuted = tokenOrDefault(tokens, '--color-text-muted', '#8B9BB5');
  const accent = tokenOrDefault(tokens, '--color-accent', '#91B6FF');
  const textOnAccent = tokenOrDefault(tokens, '--color-text-on-accent', '#0B1120');
  const focusRing = tokenOrDefault(tokens, '--color-focus-ring', accent);

  const specs: Array<{
    id: string;
    label: string;
    foreground: string;
    background: string;
    threshold: number;
    kind: 'text' | 'focus';
  }> = [
    {
      id: 'primary-on-panel',
      label: 'Primary text on panel',
      foreground: textPrimary,
      background: surface,
      threshold: 4.5,
      kind: 'text',
    },
    {
      id: 'secondary-on-card',
      label: 'Secondary text on card',
      foreground: textSecondary,
      background: elevated,
      threshold: 4.5,
      kind: 'text',
    },
    {
      id: 'muted-on-panel',
      label: 'Muted text on panel',
      foreground: textMuted,
      background: surface,
      threshold: 4.5,
      kind: 'text',
    },
    {
      id: 'button-text',
      label: 'Button text',
      foreground: textOnAccent,
      background: accent,
      threshold: 4.5,
      kind: 'text',
    },
    {
      id: 'accent-on-sidebar',
      label: 'Accent on sidebar',
      foreground: accent,
      background: bg,
      threshold: 4.5,
      kind: 'text',
    },
    {
      id: 'focus-ring-on-modal',
      label: 'Focus ring on modal',
      foreground: focusRing,
      background: surface,
      threshold: 3.0,
      kind: 'focus',
    },
  ];

  const pairs: ContrastCheckPair[] = specs.map((spec) => {
    const ratio = getContrastRatio(spec.foreground, spec.background);
    return {
      ...spec,
      ratio,
      passes: ratio >= spec.threshold,
    };
  });

  const failingCount = pairs.filter((p) => !p.passes).length;
  return {
    pairs,
    allPass: failingCount === 0,
    failingCount,
  };
}
