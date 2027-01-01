import type { CSSProperties } from 'react';
import type { FocusTimerState } from '../../types/focus.ts';
import type {
  OrbitBarAutoCollapse,
  OrbitBarBehaviorConfig,
  OrbitBarConfig,
  OrbitBarModuleEntry,
  OrbitBarModuleId,
  OrbitBarPresetId,
  OrbitBarSize,
} from '../../types/orbitBar.ts';

export const ORBIT_BAR_MODULE_IDS: readonly OrbitBarModuleId[] = [
  'logo',
  'focus',
  'music',
  'datetime',
  'tasks',
  'calendar',
  'notifications',
  'system',
];

export const ORBIT_BAR_ACCENT_SWATCHES: readonly {
  id: string;
  label: string;
  hex: string;
}[] = [
  { id: 'cyan', label: 'Cyan', hex: '#38BDF8' },
  { id: 'periwinkle', label: 'Periwinkle', hex: '#7597D8' },
  { id: 'violet', label: 'Violet', hex: '#A78BFA' },
];

export const ORBIT_BAR_DEFAULT_ACCENT_PICKER_HEX = '#7597D8';
export const ORBIT_BAR_DEFAULT_TINT_PICKER_HEX = '#151E30';

export const ORBIT_BAR_LIMITS = {
  transparency: { min: 0, max: 100 },
  glassIntensity: { min: 0, max: 100 },
  blurIntensity: { min: 0, max: 40 },
  borderRadius: { min: 0, max: 40 },
  shadowIntensity: { min: 0, max: 100 },
  horizontalOffset: { min: -400, max: 400 },
  verticalOffset: { min: 0, max: 200 },
} as const;

export const DEFAULT_ORBIT_BAR_MODULES: readonly OrbitBarModuleEntry[] = [
  { id: 'logo', enabled: true, mode: 'detailed' },
  { id: 'focus', enabled: true, mode: 'detailed' },
  { id: 'music', enabled: true, mode: 'detailed' },
  { id: 'datetime', enabled: true, mode: 'expanded-only' },
  { id: 'tasks', enabled: true, mode: 'expanded-only' },
  { id: 'calendar', enabled: false, mode: 'detailed' },
  { id: 'notifications', enabled: false, mode: 'detailed' },
  { id: 'system', enabled: false, mode: 'detailed' },
];

export function cloneOrbitBarConfig(config: OrbitBarConfig): OrbitBarConfig {
  return {
    activePreset: config.activePreset,
    appearance: { ...config.appearance },
    position: { ...config.position },
    modules: config.modules.map((m) => ({ ...m })),
    behavior: { ...config.behavior },
    integration: { ...config.integration },
  };
}

export function createDefaultOrbitBarConfig(): OrbitBarConfig {
  return {
    activePreset: 'custom',
    appearance: {
      barSize: 'default',
      themeOverride: 'follow-app',
      accentColor: null,
      transparency: 7,
      glassIntensity: 44,
      blurIntensity: 24,
      borderRadius: 24,
      shadowIntensity: 36,
      backgroundTint: null,
      showBorder: true,
    },
    position: {
      anchor: 'top-center',
      horizontalOffset: 0,
      verticalOffset: 9,
      adaptivePositioning: false,
      alwaysOnTop: false,
    },
    modules: DEFAULT_ORBIT_BAR_MODULES.map((m) => ({ ...m })),
    behavior: {
      expandOn: 'click',
      collapseOnOutsideClick: true,
      collapseOnEscape: true,
      autoCollapseAfter: 'never',
      keepOpenWhileUsingControls: true,
      closeAfterQuickAction: true,
      enableTransitions: true,
      animationSpeed: 'default',
      pauseAnimationsWhenIdle: true,
      pauseAllAnimations: false,
      reducedMotion: false,
      reducedTransparency: false,
      compactVisualMode: false,
    },
    integration: {
      focusShowTimer: true,
      focusSessionStatus: true,
      focusRemainingTime: true,
      focusQuickAccess: true,
      musicShowIndicator: true,
      musicCurrentTrack: true,
      musicPlaybackState: true,
      musicQuickControls: true,
      tasksTodaySummary: true,
      tasksOpenFromSummary: true,
      calendarNextEvent: false,
      calendarShortcutAccess: true,
      notificationsShowIndicator: false,
      notificationsVisibility: 'always',
      widgetsManageActive: true,
      widgetsShowHideAll: true,
      widgetsArrangeDesktop: true,
    },
  };
}

export const DEFAULT_ORBIT_BAR_CONFIG: OrbitBarConfig = createDefaultOrbitBarConfig();

export interface OrbitBarPresetDef {
  id: OrbitBarPresetId;
  label: string;
  apply: (current: OrbitBarConfig) => OrbitBarConfig;
}

export const ORBIT_BAR_PRESETS: readonly OrbitBarPresetDef[] = [
  {
    id: 'minimal',
    label: 'Minimal',
    apply: (current) => {
      const next = cloneOrbitBarConfig(current);
      next.activePreset = 'minimal';
      next.appearance.barSize = 'compact';
      next.appearance.transparency = 4;
      next.appearance.glassIntensity = 24;
      next.appearance.blurIntensity = 12;
      next.appearance.borderRadius = 20;
      next.appearance.shadowIntensity = 22;
      next.appearance.showBorder = true;
      next.behavior.compactVisualMode = true;
      next.modules = [
        { id: 'logo', enabled: true, mode: 'detailed' },
        { id: 'focus', enabled: true, mode: 'compact' },
        { id: 'music', enabled: false, mode: 'compact' },
        { id: 'datetime', enabled: true, mode: 'expanded-only' },
        { id: 'tasks', enabled: false, mode: 'expanded-only' },
        { id: 'calendar', enabled: false, mode: 'detailed' },
        { id: 'notifications', enabled: false, mode: 'detailed' },
        { id: 'system', enabled: false, mode: 'detailed' },
      ];
      return next;
    },
  },
  {
    id: 'productivity',
    label: 'Productivity',
    apply: (current) => {
      const next = cloneOrbitBarConfig(current);
      next.activePreset = 'productivity';
      next.appearance.barSize = 'default';
      next.appearance.transparency = 6;
      next.appearance.glassIntensity = 38;
      next.appearance.blurIntensity = 20;
      next.appearance.borderRadius = 22;
      next.appearance.shadowIntensity = 32;
      next.appearance.showBorder = true;
      next.behavior.compactVisualMode = false;
      next.modules = [
        { id: 'logo', enabled: true, mode: 'detailed' },
        { id: 'focus', enabled: true, mode: 'detailed' },
        { id: 'tasks', enabled: true, mode: 'compact' },
        { id: 'calendar', enabled: true, mode: 'expanded-only' },
        { id: 'datetime', enabled: true, mode: 'expanded-only' },
        { id: 'music', enabled: false, mode: 'compact' },
        { id: 'notifications', enabled: false, mode: 'detailed' },
        { id: 'system', enabled: false, mode: 'detailed' },
      ];
      next.integration.focusShowTimer = true;
      next.integration.tasksTodaySummary = true;
      next.integration.calendarNextEvent = true;
      next.integration.calendarShortcutAccess = true;
      return next;
    },
  },
  {
    id: 'media',
    label: 'Media',
    apply: (current) => {
      const next = cloneOrbitBarConfig(current);
      next.activePreset = 'media';
      next.appearance.barSize = 'default';
      next.appearance.transparency = 10;
      next.appearance.glassIntensity = 52;
      next.appearance.blurIntensity = 28;
      next.appearance.borderRadius = 26;
      next.appearance.shadowIntensity = 40;
      next.appearance.showBorder = true;
      next.behavior.compactVisualMode = false;
      next.modules = [
        { id: 'logo', enabled: true, mode: 'detailed' },
        { id: 'music', enabled: true, mode: 'detailed' },
        { id: 'focus', enabled: true, mode: 'compact' },
        { id: 'datetime', enabled: true, mode: 'expanded-only' },
        { id: 'tasks', enabled: false, mode: 'expanded-only' },
        { id: 'calendar', enabled: false, mode: 'detailed' },
        { id: 'notifications', enabled: false, mode: 'detailed' },
        { id: 'system', enabled: false, mode: 'detailed' },
      ];
      next.integration.musicShowIndicator = true;
      next.integration.musicCurrentTrack = true;
      next.integration.musicPlaybackState = true;
      next.integration.musicQuickControls = true;
      return next;
    },
  },
  {
    id: 'full',
    label: 'Full',
    apply: (current) => {
      const next = cloneOrbitBarConfig(current);
      next.activePreset = 'full';
      next.appearance.barSize = 'expanded';
      next.appearance.transparency = 8;
      next.appearance.glassIntensity = 48;
      next.appearance.blurIntensity = 24;
      next.appearance.borderRadius = 24;
      next.appearance.shadowIntensity = 42;
      next.appearance.showBorder = true;
      next.behavior.compactVisualMode = false;
      next.modules = [
        { id: 'logo', enabled: true, mode: 'detailed' },
        { id: 'focus', enabled: true, mode: 'detailed' },
        { id: 'music', enabled: true, mode: 'detailed' },
        { id: 'datetime', enabled: true, mode: 'compact' },
        { id: 'tasks', enabled: true, mode: 'expanded-only' },
        { id: 'calendar', enabled: true, mode: 'expanded-only' },
        { id: 'notifications', enabled: true, mode: 'expanded-only' },
        { id: 'system', enabled: true, mode: 'expanded-only' },
      ];
      next.integration.focusShowTimer = true;
      next.integration.focusSessionStatus = true;
      next.integration.focusRemainingTime = true;
      next.integration.focusQuickAccess = true;
      next.integration.musicShowIndicator = true;
      next.integration.musicCurrentTrack = true;
      next.integration.musicPlaybackState = true;
      next.integration.musicQuickControls = true;
      next.integration.tasksTodaySummary = true;
      next.integration.tasksOpenFromSummary = true;
      next.integration.calendarNextEvent = true;
      next.integration.calendarShortcutAccess = true;
      next.integration.notificationsShowIndicator = true;
      next.integration.widgetsManageActive = true;
      next.integration.widgetsShowHideAll = true;
      next.integration.widgetsArrangeDesktop = true;
      return next;
    },
  },
  {
    id: 'custom',
    label: 'Custom',
    apply: (current) => {
      const next = cloneOrbitBarConfig(current);
      next.activePreset = 'custom';
      return next;
    },
  },
];

export function applyOrbitBarPreset(
  current: OrbitBarConfig,
  presetId: OrbitBarPresetId,
): OrbitBarConfig {
  const def = ORBIT_BAR_PRESETS.find((p) => p.id === presetId);
  return def ? def.apply(current) : cloneOrbitBarConfig(current);
}

export function getModuleEntry(
  config: OrbitBarConfig,
  id: OrbitBarModuleId,
): OrbitBarModuleEntry {
  return (
    config.modules.find((m) => m.id === id) ?? {
      id,
      enabled: false,
      mode: 'detailed',
    }
  );
}

export function isModuleAllowedByIntegration(
  config: OrbitBarConfig,
  id: OrbitBarModuleId,
  surface: 'compact' | 'expanded',
  hasUnreadNotifications = false,
): boolean {
  const { integration } = config;
  switch (id) {
    case 'focus':
      return integration.focusShowTimer;
    case 'music':
      return integration.musicShowIndicator;
    case 'tasks':
      return integration.tasksTodaySummary;
    case 'calendar':
      return surface === 'compact'
        ? integration.calendarNextEvent
        : integration.calendarNextEvent || integration.calendarShortcutAccess;
    case 'notifications':
      if (!integration.notificationsShowIndicator) return false;
      if (integration.notificationsVisibility === 'expanded-only' && surface === 'compact') {
        return false;
      }
      if (integration.notificationsVisibility === 'unread-only' && !hasUnreadNotifications) {
        return false;
      }
      return true;
    default:
      return true;
  }
}

export interface CompactModuleResolution {
  showLogo: boolean;
  items: OrbitBarModuleEntry[];
}

/**
 * Resolves which modules render beside the logo inside `OrbitBarCompact`:
 * - Maximum 2 items in priority order (1 item when `compactVisualMode` is enabled).
 * - Excludes disabled modules, `expanded-only` modules, and integration-hidden modules.
 * - During music playback (or stream loading), Music Indicator automatically replaces
 *   an idle Focus Timer (`ready` or `completed`).
 */
export function resolveCompactModules(
  config: OrbitBarConfig,
  options: {
    focusTimerState: FocusTimerState;
    isMusicActive: boolean;
    hasTrack: boolean;
    hasUnreadNotifications?: boolean;
  },
): CompactModuleResolution {
  const logoEntry = getModuleEntry(config, 'logo');
  const maxItems = config.behavior.compactVisualMode ? 1 : 2;
  const focusIsIdle =
    options.focusTimerState === 'ready' || options.focusTimerState === 'completed';

  const candidates = config.modules.filter((entry) => {
    if (entry.id === 'logo') return false;
    if (!entry.enabled) return false;
    if (entry.mode === 'expanded-only') return false;
    if (
      !isModuleAllowedByIntegration(
        config,
        entry.id,
        'compact',
        options.hasUnreadNotifications ?? false,
      )
    ) {
      return false;
    }
    if (entry.id === 'music' && !options.hasTrack && !options.isMusicActive) {
      return false;
    }
    return true;
  });

  const musicCandidate = candidates.find((c) => c.id === 'music');
  const shouldPromoteMusic = Boolean(musicCandidate && options.isMusicActive && focusIsIdle);

  const ordered: OrbitBarModuleEntry[] = [];
  if (shouldPromoteMusic && musicCandidate) {
    // Music takes the place of an idle timer during playback.
    const replacedFocusIndex = candidates.findIndex((c) => c.id === 'focus');
    if (replacedFocusIndex >= 0) {
      for (let i = 0; i < candidates.length; i += 1) {
        const entry = candidates[i];
        if (i === replacedFocusIndex) {
          ordered.push(musicCandidate);
        } else if (entry.id !== 'music') {
          ordered.push(entry);
        }
      }
    } else {
      ordered.push(...candidates);
    }
  } else {
    ordered.push(...candidates);
  }

  return {
    showLogo: logoEntry.enabled,
    items: ordered.slice(0, maxItems),
  };
}

export function getAutoCollapseMs(value: OrbitBarAutoCollapse): number | null {
  switch (value) {
    case '5s':
      return 5_000;
    case '10s':
      return 10_000;
    case '30s':
      return 30_000;
    default:
      return null;
  }
}

export function getOrbitBarTransitionDurationSec(
  behavior: OrbitBarBehaviorConfig,
): number {
  if (!behavior.enableTransitions || behavior.reducedMotion) {
    return 0;
  }
  switch (behavior.animationSpeed) {
    case 'fast':
      return 0.09;
    case 'slow':
      return 0.28;
    default:
      return 0.16;
  }
}

export function getOrbitBarCompactHeightClass(size: OrbitBarSize): string {
  switch (size) {
    case 'compact':
      return 'h-8 px-2.5 gap-2';
    case 'expanded':
      return 'h-10 px-4 gap-3';
    case 'custom':
      return 'h-9 px-3.5 gap-2.5';
    default:
      return 'h-9 px-3.5 gap-2.5';
  }
}

export function getOrbitBarExpandedWidthPx(size: OrbitBarSize): number {
  switch (size) {
    case 'compact':
      return 392;
    case 'expanded':
      return 472;
    default:
      return 436;
  }
}

export function clampOffsetToViewport(
  horizontalOffset: number,
  verticalOffset: number,
  viewportWidth = 1280,
): { x: number; y: number } {
  const maxX = Math.max(0, Math.min(400, Math.floor(viewportWidth * 0.32)));
  return {
    x: Math.max(-maxX, Math.min(maxX, Math.round(horizontalOffset))),
    y: Math.max(0, Math.min(200, Math.round(verticalOffset))),
  };
}

export function configsEqual(a: OrbitBarConfig, b: OrbitBarConfig): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Builds translucent matte surface styles WITHOUT `backdrop-filter: blur()`.
 * `blurIntensity` modulates a subtle inner top sheen and layered surface density
 * so WebView2 stays fast on Intel HD Graphics 530.
 */
export function buildOrbitBarSurfaceStyle(
  config: OrbitBarConfig,
  options?: {
    appReduceTransparency?: boolean;
    overrideThemeTokens?: Record<string, string>;
    isExpanded?: boolean;
  },
): CSSProperties {
  const { appearance, behavior } = config;
  const reduceTransparency =
    behavior.reducedTransparency || Boolean(options?.appReduceTransparency);

  const baseOpacity = reduceTransparency
    ? 100
    : Math.max(60, Math.min(100, 100 - Math.round(appearance.transparency * 0.38)));
  const tintColor = appearance.backgroundTint ?? 'var(--color-surface)';
  const baseSurface = options?.overrideThemeTokens?.['--color-surface'] ?? tintColor;
  const sheenAlpha = reduceTransparency
    ? 0
    : Math.round((appearance.glassIntensity * 0.14 + appearance.blurIntensity * 0.18));
  const shadowStrength = (appearance.shadowIntensity / 100).toFixed(2);
  const spreadPx = Math.round(10 + appearance.shadowIntensity * 0.18);
  const yPx = Math.round(3 + appearance.shadowIntensity * 0.08);
  const radius = options?.isExpanded
    ? Math.max(12, Math.min(28, Math.round(appearance.borderRadius * 0.8)))
    : Math.max(6, Math.min(40, appearance.borderRadius));

  const style: CSSProperties & Record<string, string> = {
    borderRadius: `${radius}px`,
    borderWidth: appearance.showBorder ? '1px' : '0px',
    borderStyle: appearance.showBorder ? 'solid' : 'none',
    backgroundColor: reduceTransparency
      ? baseSurface
      : `color-mix(in srgb, ${baseSurface} ${baseOpacity}%, transparent)`,
    backgroundImage: reduceTransparency
      ? 'none'
      : `linear-gradient(180deg, color-mix(in srgb, var(--color-text-primary) ${Math.min(12, Math.round(sheenAlpha / 2))}%, transparent) 0%, transparent 48%)`,
    boxShadow:
      appearance.shadowIntensity <= 0
        ? 'none'
        : `0 ${yPx}px ${spreadPx}px color-mix(in srgb, var(--color-bg) ${Math.min(82, Math.round(Number(shadowStrength) * 80))}%, transparent)`,
  };

  if (options?.overrideThemeTokens) {
    for (const [tokenKey, tokenVal] of Object.entries(options.overrideThemeTokens)) {
      style[tokenKey] = tokenVal;
    }
  }

  if (appearance.accentColor) {
    style['--color-accent'] = appearance.accentColor;
    style['--color-accent-border'] = `color-mix(in srgb, ${appearance.accentColor} 38%, transparent)`;
    style['--color-accent-soft'] = `color-mix(in srgb, ${appearance.accentColor} 16%, transparent)`;
  }

  return style;
}

export function normalizeHexInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return null;
}
