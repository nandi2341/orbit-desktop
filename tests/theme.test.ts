import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_THEMES, useThemeStore } from '../src/stores/themeStore.ts';
import type { ThemeDefinition } from '../src/types/theme.ts';
import {
  applyThemeMode,
  applyThemeOverrides,
  clearThemeOverrides,
} from '../src/utils/theme.ts';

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

describe('theme utilities and theme store', () => {
  let mockDoc: ReturnType<typeof createMockDocument>;

  beforeEach(() => {
    mockDoc = createMockDocument();
    vi.stubGlobal('document', mockDoc);
    useThemeStore.getState().resetTheme();
  });

  afterEach(() => {
    clearThemeOverrides();
    vi.unstubAllGlobals();
  });

  it('applies dark/light mode to documentElement.dataset.theme', () => {
    applyThemeMode('light');
    expect(mockDoc.dataset.theme).toBe('light');

    applyThemeMode('dark');
    expect(mockDoc.dataset.theme).toBe('dark');
  });

  it('applies and clears custom CSS variable overrides cleanly', () => {
    applyThemeOverrides({
      '--color-bg': '#101020',
      '--color-accent': '#5588EE',
    });
    expect(mockDoc.vars.get('--color-bg')).toBe('#101020');
    expect(mockDoc.vars.get('--color-accent')).toBe('#5588EE');

    applyThemeOverrides({ '--color-accent': '#3366CC' });
    expect(mockDoc.vars.has('--color-bg')).toBe(false);
    expect(mockDoc.vars.get('--color-accent')).toBe('#3366CC');

    clearThemeOverrides();
    expect(mockDoc.vars.size).toBe(0);
  });

  it('defaults to built-in dark theme without duplicated color literals', () => {
    const state = useThemeStore.getState();
    expect(state.mode).toBe('dark');
    expect(state.activeThemeId).toBe('orbit-dark');
    expect(BUILT_IN_THEMES.every((theme) => Object.keys(theme.tokens).length === 0)).toBe(true);
  });

  it('toggles and sets theme modes cleanly', () => {
    useThemeStore.getState().toggleMode();
    expect(useThemeStore.getState().mode).toBe('light');
    expect(useThemeStore.getState().activeThemeId).toBe('orbit-light');
    expect(mockDoc.dataset.theme).toBe('light');

    useThemeStore.getState().setMode('dark');
    expect(useThemeStore.getState().mode).toBe('dark');
    expect(useThemeStore.getState().activeThemeId).toBe('orbit-dark');
    expect(mockDoc.dataset.theme).toBe('dark');
  });

  it('applies custom ThemeDefinition overrides and clears them on resetTheme', () => {
    const customTheme: ThemeDefinition = {
      id: 'custom-midnight',
      name: 'Midnight Fixture',
      mode: 'dark',
      builtIn: false,
      tokens: {
        '--color-bg': '#05080F',
        '--color-accent': '#8BA8E8',
      },
    };

    useThemeStore.getState().applyTheme(customTheme);
    expect(useThemeStore.getState().activeThemeId).toBe('custom-midnight');
    expect(mockDoc.vars.get('--color-bg')).toBe('#05080F');

    useThemeStore.getState().resetTheme();
    expect(useThemeStore.getState().activeThemeId).toBe('orbit-dark');
    expect(useThemeStore.getState().mode).toBe('dark');
    expect(mockDoc.vars.size).toBe(0);
  });
});
