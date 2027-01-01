import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateThemeContrast,
  formatContrastRatio,
  getContrastRatio,
  hexToRgb,
  normalizeHex,
  rgbToHex,
} from '../src/features/theme-studio/contrast.ts';
import {
  resolveThemeTokens,
  THEME_PRESETS,
} from '../src/features/theme-studio/themePresets.ts';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/registry.ts';
import { useThemeStore } from '../src/stores/themeStore.ts';
import { clearThemeOverrides } from '../src/utils/theme.ts';

function createMockDocument() {
  const vars = new Map<string, string>();
  const dataset: Record<string, string> = {};
  return {
    vars,
    dataset,
    documentElement: {
      dataset,
      style: {
        setProperty(key: string, value: string) {
          vars.set(key, value);
        },
        removeProperty(key: string) {
          vars.delete(key);
        },
      },
    },
  };
}

function createMockMatchMedia(initialDark: boolean) {
  let matches = initialDark;
  const listeners = new Set<() => void>();
  const mediaQuery = {
    get matches() {
      return matches;
    },
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_event: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_event: string, cb: () => void) => listeners.delete(cb),
  };
  return {
    fn: () => mediaQuery,
    setDark(nextDark: boolean) {
      matches = nextDark;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

describe('Theme Studio contrast engine and presets', () => {
  it('converts hex and RGB accurately and calculates WCAG 2.1 contrast ratios', () => {
    expect(normalizeHex('#8ab')).toBe('#88AABB');
    expect(normalizeHex('invalid')).toBeNull();
    expect(hexToRgb('#0B1120')).toEqual({ r: 11, g: 17, b: 32, a: 1 });
    expect(rgbToHex({ r: 11, g: 17, b: 32 })).toBe('#0B1120');

    expect(getContrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 1);
    expect(getContrastRatio('#000000', '#000000')).toBeCloseTo(1, 2);
    expect(getContrastRatio('#FFFFFF', '#777777')).toBeLessThan(4.5);
    expect(formatContrastRatio(15.051)).toBe('15.05:1');
  });

  it('ships all 6 presets passing all 6 WCAG contrast pairs by default', () => {
    expect(THEME_PRESETS.map((p) => p.id)).toEqual([
      'orbit-dark',
      'orbit-light',
      'deep-space',
      'aurora',
      'sunset',
      'monochrome',
    ]);

    for (const preset of THEME_PRESETS) {
      const resolved = resolveThemeTokens(preset, null, {});
      const summary = evaluateThemeContrast(resolved);
      expect(summary.pairs).toHaveLength(6);
      expect(summary.allPass, `${preset.name} failed pairs: ${JSON.stringify(summary.pairs.filter((p) => !p.passes))}`).toBe(true);
    }
  });

  it('flags low contrast pairs immediately when overridden', () => {
    const orbitDark = THEME_PRESETS[0];
    const broken = resolveThemeTokens(orbitDark, null, {
      '--color-text-muted': '#232F44',
    });
    const summary = evaluateThemeContrast(broken);
    expect(summary.allPass).toBe(false);
    expect(summary.failingCount).toBeGreaterThanOrEqual(1);
    const mutedPair = summary.pairs.find((p) => p.id === 'muted-on-panel');
    expect(mutedPair?.passes).toBe(false);
  });
});

describe('Theme Studio store lifecycle, draft isolation, and persistence', () => {
  let mockDoc: ReturnType<typeof createMockDocument>;
  let mockMm: ReturnType<typeof createMockMatchMedia>;

  beforeEach(() => {
    mockDoc = createMockDocument();
    mockMm = createMockMatchMedia(true);
    vi.stubGlobal('document', mockDoc);
    vi.stubGlobal('window', { matchMedia: mockMm.fn });
    setServices(createInMemoryServiceRegistry());
    useThemeStore.getState().resetTheme();
  });

  afterEach(() => {
    clearThemeOverrides();
    resetServices();
    vi.unstubAllGlobals();
  });

  it('keeps draft changes isolated until Apply theme is called, and Reset restores active state', async () => {
    await useThemeStore.getState().hydrate();
    expect(useThemeStore.getState().activeThemeId).toBe('orbit-dark');
    expect(useThemeStore.getState().isDirty).toBe(false);

    // Selecting a preset and accent changes draft only, NOT root document vars or activeThemeId.
    useThemeStore.getState().selectDraftPreset('aurora');
    useThemeStore.getState().setDraftAccentColor('#52D19C');
    expect(useThemeStore.getState().draftActiveThemeId).toBe('aurora');
    expect(useThemeStore.getState().draftAccentColorOverride).toBe('#52D19C');
    expect(useThemeStore.getState().activeThemeId).toBe('orbit-dark');
    expect(useThemeStore.getState().isDirty).toBe(true);
    expect(mockDoc.vars.get('--color-accent')).toBeUndefined();

    // Reset discards draft cleanly.
    useThemeStore.getState().resetDraft();
    expect(useThemeStore.getState().draftActiveThemeId).toBe('orbit-dark');
    expect(useThemeStore.getState().draftAccentColorOverride).toBeNull();
    expect(useThemeStore.getState().isDirty).toBe(false);

    // Re-apply draft -> updates store, CSS root variables, and persists in repository.
    useThemeStore.getState().selectDraftPreset('sunset');
    useThemeStore.getState().setDraftAccentColor('#F8A07A');
    useThemeStore.getState().setDraftTokenOverride('--color-bg', '#120A0F');
    await useThemeStore.getState().applyDraft();

    expect(useThemeStore.getState().activeThemeId).toBe('sunset');
    expect(useThemeStore.getState().isDirty).toBe(false);
    expect(mockDoc.vars.get('--color-bg')).toBe('#120A0F');
    expect(mockDoc.vars.get('--color-accent')).toBe('#F8A07A');
    expect(mockDoc.dataset.theme).toBe('dark');
  });

  it('saves, selects, applies, and deletes custom themes', async () => {
    await useThemeStore.getState().hydrate();
    useThemeStore.getState().selectDraftPreset('deep-space');
    useThemeStore.getState().setDraftAccentColor('#B39DF7');
    useThemeStore.getState().setDraftTokenOverride('--color-surface', '#18102D');

    const saved = await useThemeStore.getState().saveCustomTheme('Cosmic Indigo');
    expect(saved.name).toBe('Cosmic Indigo');
    expect(saved.basePresetId).toBe('deep-space');
    expect(saved.accentColor).toBe('#B39DF7');
    expect(useThemeStore.getState().customThemes).toHaveLength(1);

    await useThemeStore.getState().applyDraft();
    expect(useThemeStore.getState().activeThemeId).toBe(saved.id);
    expect(mockDoc.vars.get('--color-surface')).toBe('#18102D');

    await useThemeStore.getState().deleteCustomTheme(saved.id);
    expect(useThemeStore.getState().customThemes).toHaveLength(0);
    expect(useThemeStore.getState().activeThemeId).toBe('deep-space');
  });

  it('syncs mountain backdrop, reduce transparency, and reduce motion toggles globally', async () => {
    await useThemeStore.getState().hydrate();
    expect(mockDoc.dataset.mountainBackdrop).toBe('true');
    expect(mockDoc.dataset.reduceTransparency).toBe('false');
    expect(mockDoc.dataset.reduceMotion).toBe('false');

    await useThemeStore.getState().setMountainBackdrop(false);
    expect(useThemeStore.getState().mountainBackdrop).toBe(false);
    expect(mockDoc.dataset.mountainBackdrop).toBe('false');

    await useThemeStore.getState().setReduceTransparency(true);
    expect(useThemeStore.getState().reduceTransparency).toBe(true);
    expect(mockDoc.dataset.reduceTransparency).toBe('true');
    // When reduceTransparency is on, glass token resolves to solid surface.
    expect(mockDoc.vars.get('--color-surface-glass')).toBe(
      mockDoc.vars.get('--color-surface'),
    );

    await useThemeStore.getState().setReduceMotion(true);
    expect(useThemeStore.getState().reduceMotion).toBe(true);
    expect(mockDoc.dataset.reduceMotion).toBe('true');
  });

  it('reacts to OS color scheme changes when themeMode is system', async () => {
    await useThemeStore.getState().hydrate();
    useThemeStore.getState().setDraftThemeMode('system');
    await useThemeStore.getState().applyDraft();

    expect(useThemeStore.getState().themeMode).toBe('system');
    expect(useThemeStore.getState().mode).toBe('dark');
    expect(mockDoc.dataset.theme).toBe('dark');

    mockMm.setDark(false);
    expect(useThemeStore.getState().mode).toBe('light');
    expect(mockDoc.dataset.theme).toBe('light');

    mockMm.setDark(true);
    expect(useThemeStore.getState().mode).toBe('dark');
    expect(mockDoc.dataset.theme).toBe('dark');
  });
});
