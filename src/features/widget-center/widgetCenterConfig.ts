import type { CSSProperties } from 'react';
import type {
  WidgetAppearanceSettings,
  WidgetBehaviorSettings,
  WidgetCatalogItem,
  WidgetCenterConfig,
  WidgetId,
  WidgetLayoutProfile,
  WidgetPlacement,
  WidgetPresenceStatus,
  WidgetSize,
  WidgetStyleOverride,
  WidgetSwatchOption,
  WidgetVisualStyle,
} from '../../types/widgetCenter.ts';

export const WIDGET_CENTER_LIMITS = {
  opacity: { min: 0, max: 100 },
  glassTransparency: { min: 0, max: 100 },
  backgroundIntensity: { min: 0, max: 100 },
  borderRadius: { min: 0, max: 32 },
  shadowIntensity: { min: 0, max: 100 },
  coord: { min: 0, max: 100 },
  maxLayouts: 24,
  maxLayoutNameLength: 48,
} as const;

export const WIDGET_IDS: readonly WidgetId[] = [
  'clock-date',
  'calendar',
  'notes',
  'tasks',
  'music-player',
  'focus-timer',
  'habits',
  'system-monitor',
  'orbit-singularity',
];

export const WIDGET_CATALOG: readonly WidgetCatalogItem[] = [
  {
    id: 'clock-date',
    title: 'Clock & Date',
    description: 'Local time, date, and day of the week.',
    defaultSize: 'medium',
    defaultX: 4,
    defaultY: 6,
    previewTintHex: '#1D4ED8',
    previewTintAltHex: '#0F254A',
    accentHex: '#60A5FA',
    toneToken: 'info',
  },
  {
    id: 'calendar',
    title: 'Calendar',
    description: 'Your daily schedule and upcoming events.',
    defaultSize: 'medium',
    defaultX: 68,
    defaultY: 6,
    previewTintHex: '#6D28D9',
    previewTintAltHex: '#251548',
    accentHex: '#A78BFA',
    toneToken: 'accent-secondary',
  },
  {
    id: 'notes',
    title: 'Notes',
    description: 'Quick notes and recently edited ideas.',
    defaultSize: 'medium',
    defaultX: 4,
    defaultY: 68,
    previewTintHex: '#B45309',
    previewTintAltHex: '#331E0B',
    accentHex: '#FBBF24',
    toneToken: 'warning',
  },
  {
    id: 'tasks',
    title: 'Tasks',
    description: "Today's tasks and completion progress.",
    defaultSize: 'medium',
    defaultX: 68,
    defaultY: 42,
    previewTintHex: '#047857',
    previewTintAltHex: '#092B24',
    accentHex: '#34D399',
    toneToken: 'ready',
  },
  {
    id: 'music-player',
    title: 'Music Player',
    description: 'Now playing and playback controls.',
    defaultSize: 'medium',
    defaultX: 4,
    defaultY: 6,
    previewTintHex: '#BE185D',
    previewTintAltHex: '#341126',
    accentHex: '#F472B6',
    toneToken: 'danger',
  },
  {
    id: 'focus-timer',
    title: 'Focus Timer',
    description: 'Focus sessions, breaks, and timer controls.',
    defaultSize: 'medium',
    defaultX: 4,
    defaultY: 42,
    previewTintHex: '#4338CA',
    previewTintAltHex: '#1B1947',
    accentHex: '#A5B4FC',
    toneToken: 'accent-secondary',
  },
  {
    id: 'habits',
    title: 'Habits',
    description: 'Daily routines, progress, and streaks.',
    defaultSize: 'medium',
    defaultX: 36,
    defaultY: 52,
    previewTintHex: '#15803D',
    previewTintAltHex: '#0D291C',
    accentHex: '#6EE7B7',
    toneToken: 'ready',
  },
  {
    id: 'system-monitor',
    title: 'System Monitor',
    description: 'CPU, memory, GPU, and storage usage.',
    defaultSize: 'medium',
    defaultX: 4,
    defaultY: 6,
    previewTintHex: '#0E7490',
    previewTintAltHex: '#0B2436',
    accentHex: '#38BDF8',
    toneToken: 'info',
  },
  {
    id: 'orbit-singularity',
    title: 'ORBIT Singularity',
    description: 'A visual companion for your desktop.',
    defaultSize: 'medium',
    defaultX: 68,
    defaultY: 6,
    previewTintHex: '#4C1D95',
    previewTintAltHex: '#14112E',
    accentHex: '#A5B4FC',
    toneToken: 'accent',
  },
];

export const WIDGET_CATALOG_MAP = new Map<WidgetId, WidgetCatalogItem>(
  WIDGET_CATALOG.map((item) => [item.id, item]),
);

export function getWidgetCatalogItem(id: WidgetId): WidgetCatalogItem {
  return WIDGET_CATALOG_MAP.get(id) ?? WIDGET_CATALOG[0];
}

export const WIDGET_VISUAL_STYLE_OPTIONS: readonly {
  value: WidgetVisualStyle;
  label: string;
}[] = [
  { value: 'glass', label: 'Glass' },
  { value: 'solid', label: 'Solid' },
  { value: 'minimal', label: 'Minimal' },
];

export const WIDGET_SIZE_OPTIONS: readonly {
  value: WidgetSize;
  label: string;
}[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

export const WIDGET_ACCENT_SWATCHES: readonly WidgetSwatchOption[] = [
  { id: 'default', label: 'Default', value: null },
  { id: 'orbital-blue', label: 'Orbital Blue', value: '#7597D8' },
  { id: 'lavender', label: 'Lavender', value: '#A5B4FC' },
  { id: 'emerald', label: 'Emerald', value: '#6EE7B7' },
  { id: 'amber', label: 'Amber', value: '#FCD34D' },
  { id: 'rose', label: 'Rose', value: '#F472B6' },
];

export const WIDGET_TINT_SWATCHES: readonly WidgetSwatchOption[] = [
  { id: 'default', label: 'Default', value: null },
  { id: 'midnight', label: 'Midnight', value: '#0B1120' },
  { id: 'slate', label: 'Slate', value: '#151E30' },
  { id: 'indigo', label: 'Deep Indigo', value: '#1E1B4B' },
  { id: 'forest', label: 'Forest', value: '#0F2922' },
  { id: 'plum', label: 'Plum', value: '#2A1830' },
];

export function createDefaultWidgetAppearance(): WidgetAppearanceSettings {
  return {
    appearanceSource: 'theme-studio',
    visualStyle: 'glass',
    widgetSize: 'medium',
    opacity: 100,
    glassTransparency: 25,
    backgroundIntensity: 70,
    borderRadius: 16,
    shadowIntensity: 35,
    accentColor: null,
    backgroundTint: null,
  };
}

export function createDefaultWidgetBehavior(): WidgetBehaviorSettings {
  return {
    showWidgets: true,
    startWithWindows: false,
    alwaysOnTop: false,
    lockPosition: false,
    rememberPositions: true,
    snapToEdges: true,
    hideInFullscreen: true,
    clickThroughMode: false,
    pauseAnimations: false,
    reducedVisualEffects: false,
    ecoMode: false,
    reducedRefreshActivity: false,
  };
}

export function createDefaultActiveWidgets(): WidgetPlacement[] {
  return [
    { id: 'clock-date', visible: true, size: 'medium', x: 4, y: 6, customStyle: null },
    { id: 'calendar', visible: true, size: 'medium', x: 68, y: 6, customStyle: null },
    { id: 'tasks', visible: true, size: 'medium', x: 68, y: 42, customStyle: null },
    { id: 'focus-timer', visible: true, size: 'medium', x: 4, y: 42, customStyle: null },
    { id: 'habits', visible: false, size: 'medium', x: 36, y: 52, customStyle: null },
  ];
}

export function createDefaultLayoutProfiles(): WidgetLayoutProfile[] {
  return [
    {
      id: 'minimal-workspace',
      name: 'Minimal Workspace',
      builtIn: true,
      slots: [
        { id: 'clock-date', visible: true, size: 'medium', x: 4, y: 6 },
        { id: 'orbit-singularity', visible: true, size: 'medium', x: 68, y: 6 },
      ],
    },
    {
      id: 'productivity-workspace',
      name: 'Productivity Workspace',
      builtIn: true,
      slots: [
        { id: 'clock-date', visible: true, size: 'medium', x: 4, y: 6 },
        { id: 'calendar', visible: true, size: 'medium', x: 68, y: 6 },
        { id: 'tasks', visible: true, size: 'medium', x: 68, y: 42 },
        { id: 'focus-timer', visible: true, size: 'medium', x: 4, y: 42 },
        { id: 'habits', visible: false, size: 'medium', x: 36, y: 52 },
      ],
    },
    {
      id: 'monitoring-workspace',
      name: 'Monitoring Workspace',
      builtIn: true,
      slots: [
        { id: 'system-monitor', visible: true, size: 'medium', x: 4, y: 6 },
        { id: 'clock-date', visible: true, size: 'medium', x: 68, y: 6 },
        { id: 'habits', visible: true, size: 'medium', x: 68, y: 42 },
      ],
    },
    {
      id: 'entertainment-workspace',
      name: 'Entertainment Workspace',
      builtIn: true,
      slots: [
        { id: 'music-player', visible: true, size: 'medium', x: 4, y: 6 },
        { id: 'orbit-singularity', visible: true, size: 'medium', x: 68, y: 6 },
        { id: 'clock-date', visible: true, size: 'medium', x: 68, y: 42 },
      ],
    },
  ];
}

export function createDefaultWidgetCenterConfig(): WidgetCenterConfig {
  return {
    appearance: createDefaultWidgetAppearance(),
    behavior: createDefaultWidgetBehavior(),
    activeWidgets: createDefaultActiveWidgets(),
    activeLayoutId: 'productivity-workspace',
    layouts: createDefaultLayoutProfiles(),
  };
}

export function cloneWidgetCenterConfig(config: WidgetCenterConfig): WidgetCenterConfig {
  return {
    appearance: { ...config.appearance },
    behavior: { ...config.behavior },
    activeWidgets: config.activeWidgets.map((w) => ({
      ...w,
      customStyle: w.customStyle ? { ...w.customStyle } : null,
    })),
    activeLayoutId: config.activeLayoutId,
    layouts: config.layouts.map((layout) => ({
      ...layout,
      slots: layout.slots.map((slot) => ({ ...slot })),
    })),
  };
}

export function normalizeWidgetHex(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return null;
}

export function getWidgetPresenceStatus(
  config: WidgetCenterConfig,
  id: WidgetId,
): WidgetPresenceStatus {
  const entry = config.activeWidgets.find((w) => w.id === id);
  if (!entry) return 'inactive';
  return entry.visible ? 'active' : 'hidden';
}

export function getWidgetCenterCounts(config: WidgetCenterConfig): {
  available: number;
  active: number;
  hidden: number;
  inactive: number;
} {
  let active = 0;
  let hidden = 0;
  for (const w of config.activeWidgets) {
    if (w.visible) active += 1;
    else hidden += 1;
  }
  return {
    available: WIDGET_CATALOG.length,
    active,
    hidden,
    inactive: Math.max(0, WIDGET_CATALOG.length - config.activeWidgets.length),
  };
}

export function getLayoutSlotCounts(layout: WidgetLayoutProfile): {
  total: number;
  visible: number;
  hidden: number;
} {
  let hidden = 0;
  for (const slot of layout.slots) {
    if (!slot.visible) hidden += 1;
  }
  return {
    total: layout.slots.length,
    visible: layout.slots.length - hidden,
    hidden,
  };
}

export function resolveEffectiveAppearance(
  globalAppearance: WidgetAppearanceSettings,
  customStyle?: WidgetStyleOverride | null,
): WidgetAppearanceSettings {
  if (!customStyle) return globalAppearance;
  return {
    appearanceSource: globalAppearance.appearanceSource,
    visualStyle: customStyle.visualStyle ?? globalAppearance.visualStyle,
    widgetSize: globalAppearance.widgetSize,
    opacity: customStyle.opacity ?? globalAppearance.opacity,
    glassTransparency:
      customStyle.glassTransparency ?? globalAppearance.glassTransparency,
    backgroundIntensity:
      customStyle.backgroundIntensity ?? globalAppearance.backgroundIntensity,
    borderRadius: customStyle.borderRadius ?? globalAppearance.borderRadius,
    shadowIntensity:
      customStyle.shadowIntensity ?? globalAppearance.shadowIntensity,
    accentColor: customStyle.accentColor ?? globalAppearance.accentColor,
    backgroundTint: customStyle.backgroundTint ?? globalAppearance.backgroundTint,
  };
}

export function createEmptyStyleOverride(): WidgetStyleOverride {
  return {
    visualStyle: null,
    opacity: null,
    glassTransparency: null,
    backgroundIntensity: null,
    borderRadius: null,
    shadowIntensity: null,
    accentColor: null,
    backgroundTint: null,
  };
}

/**
 * Translucent matte surface style helper for all widgets.
 * Strictly avoids `backdrop-filter: blur()` to stay smooth on Intel HD Graphics 530.
 */
export function buildWidgetSurfaceStyle(
  globalAppearance: WidgetAppearanceSettings,
  options?: {
    customStyle?: WidgetStyleOverride | null;
    behavior?: WidgetBehaviorSettings;
    appReduceTransparency?: boolean;
    overrideThemeTokens?: Record<string, string>;
  },
): CSSProperties {
  const effective = resolveEffectiveAppearance(globalAppearance, options?.customStyle);
  const reducedFx = Boolean(
    options?.behavior?.reducedVisualEffects || options?.behavior?.ecoMode,
  );
  const reduceTransparency = Boolean(
    reducedFx || options?.appReduceTransparency,
  );

  const baseOpacity = Math.max(0.2, Math.min(1, effective.opacity / 100));
  const surfaceToken =
    options?.overrideThemeTokens?.['--color-surface'] ?? 'var(--color-surface)';
  const tintBase = effective.backgroundTint ?? surfaceToken;

  let mixPercent = 92;
  if (effective.visualStyle === 'glass' && !reduceTransparency) {
    const rawMix =
      effective.backgroundIntensity * 0.65 + (100 - effective.glassTransparency) * 0.35;
    mixPercent = Math.max(38, Math.min(94, Math.round(rawMix)));
  } else if (effective.visualStyle === 'solid' || reduceTransparency) {
    mixPercent = Math.max(88, Math.min(100, Math.round(70 + effective.backgroundIntensity * 0.3)));
  } else if (effective.visualStyle === 'minimal') {
    mixPercent = reduceTransparency ? 80 : Math.max(24, Math.round(effective.backgroundIntensity * 0.45));
  }

  const shadowValue =
    reducedFx || effective.shadowIntensity <= 0 || effective.visualStyle === 'minimal'
      ? 'none'
      : `0 ${Math.round(2 + effective.shadowIntensity * 0.1)}px ${Math.round(8 + effective.shadowIntensity * 0.22)}px color-mix(in srgb, var(--color-bg) ${Math.min(78, Math.round(effective.shadowIntensity * 0.78))}%, transparent)`;

  const sheenAlpha =
    reduceTransparency || effective.visualStyle !== 'glass'
      ? 0
      : Math.max(0, Math.min(14, Math.round((effective.glassTransparency * 0.22 + 4) * 0.55)));

  const style: CSSProperties & Record<string, string | number> = {
    opacity: baseOpacity,
    borderRadius: `${Math.max(0, Math.min(32, effective.borderRadius))}px`,
    borderWidth: effective.visualStyle === 'minimal' ? '1px' : '1px',
    borderStyle: 'solid',
    borderColor:
      effective.visualStyle === 'minimal'
        ? 'var(--color-border-subtle)'
        : 'var(--color-border-strong)',
    backgroundColor: `color-mix(in srgb, ${tintBase} ${mixPercent}%, transparent)`,
    backgroundImage:
      sheenAlpha <= 0
        ? 'none'
        : `linear-gradient(180deg, color-mix(in srgb, var(--color-text-primary) ${sheenAlpha}%, transparent) 0%, transparent 52%)`,
    boxShadow: shadowValue,
  };

  if (options?.overrideThemeTokens) {
    for (const [k, v] of Object.entries(options.overrideThemeTokens)) {
      style[k] = v;
    }
  }

  if (effective.accentColor) {
    style['--color-accent'] = effective.accentColor;
    style['--color-accent-border'] = `color-mix(in srgb, ${effective.accentColor} 40%, transparent)`;
    style['--color-accent-soft'] = `color-mix(in srgb, ${effective.accentColor} 16%, transparent)`;
  }

  return style;
}

/**
 * Generates a subtle ambient backdrop gradient for library/preview cards using
 * catalog palette data without relying on external raster images or blur filters.
 */
export function buildWidgetCardBackdropStyle(item: WidgetCatalogItem): CSSProperties {
  return {
    backgroundImage: `radial-gradient(ellipse 85% 75% at 22% 18%, color-mix(in srgb, ${item.previewTintHex} 68%, transparent) 0%, transparent 62%), radial-gradient(ellipse 80% 70% at 86% 84%, color-mix(in srgb, ${item.accentHex} 38%, transparent) 0%, transparent 60%), linear-gradient(135deg, ${item.previewTintAltHex} 0%, var(--color-bg) 100%)`,
  };
}

export function getWidgetWidthPx(size: WidgetSize): number {
  switch (size) {
    case 'small':
      return 228;
    case 'large':
      return 320;
    default:
      return 272;
  }
}

export function snapWidgetCoords(
  x: number,
  y: number,
  snapToEdges: boolean,
): { x: number; y: number } {
  const clamp = (val: number) => Math.max(0, Math.min(82, Math.round(val * 10) / 10));
  let nx = clamp(x);
  let ny = clamp(y);
  if (snapToEdges) {
    const snapTargetsX = [2, 4, 36, 68, 72];
    const snapTargetsY = [4, 6, 42, 66];
    let bestX = nx;
    let bestDistX = 3.21;
    for (const target of snapTargetsX) {
      const dist = Math.abs(nx - target);
      if (dist < bestDistX) {
        bestDistX = dist;
        bestX = target;
      }
    }
    let bestY = ny;
    let bestDistY = 3.21;
    for (const target of snapTargetsY) {
      const dist = Math.abs(ny - target);
      if (dist < bestDistY) {
        bestDistY = dist;
        bestY = target;
      }
    }
    nx = bestX;
    ny = bestY;
  }
  return { x: nx, y: ny };
}

export function isValidWidgetId(value: string): value is WidgetId {
  return WIDGET_IDS.includes(value as WidgetId);
}

export function isCurrentLayoutSynced(config: WidgetCenterConfig): boolean {
  const active = config.layouts.find((l) => l.id === config.activeLayoutId);
  if (!active) return false;
  if (active.slots.length !== config.activeWidgets.length) return false;
  for (let i = 0; i < active.slots.length; i += 1) {
    const a = active.slots[i];
    const b = config.activeWidgets[i];
    if (
      a.id !== b.id ||
      a.visible !== b.visible ||
      a.size !== b.size ||
      Math.abs(a.x - b.x) > 0.1 ||
      Math.abs(a.y - b.y) > 0.1
    ) {
      return false;
    }
  }
  return true;
}

export function createLayoutSlug(name: string, existingIds: readonly string[]): string {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'custom-layout';
  if (!existingIds.includes(base)) return base;
  let counter = 2;
  while (existingIds.includes(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}
