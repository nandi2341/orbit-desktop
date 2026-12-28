import { create } from 'zustand';
import type { ThemeDefinition, ThemeMode } from '../types/theme.ts';
import { applyThemeMode, applyThemeOverrides, clearThemeOverrides } from '../utils/theme.ts';

/**
 * Built-in themes reference CSS Custom Properties directly (`tokens: {}`)
 * so src/styles/themes.css remains the single color source of truth.
 */
export const BUILT_IN_THEMES: readonly ThemeDefinition[] = [
  {
    id: 'orbit-dark',
    name: 'ORBIT Dark',
    mode: 'dark',
    builtIn: true,
    tokens: {},
  },
  {
    id: 'orbit-light',
    name: 'ORBIT Light (Provisional)',
    mode: 'light',
    builtIn: true,
    tokens: {},
  },
];

interface ThemeState {
  mode: ThemeMode;
  activeThemeId: string;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  applyTheme: (theme: ThemeDefinition) => void;
  resetTheme: () => void;
}

/**
 * In-memory theme state ready for pending SQLite settings/themes hydration
 * and Phase 9 Theme Studio live preview.
 */
export const useThemeStore = create<ThemeState>((set) => ({
  mode: 'dark',
  activeThemeId: 'orbit-dark',

  setMode: (mode) => {
    clearThemeOverrides();
    applyThemeMode(mode);
    set({
      mode,
      activeThemeId: mode === 'dark' ? 'orbit-dark' : 'orbit-light',
    });
  },

  toggleMode: () => {
    set((state) => {
      const nextMode: ThemeMode = state.mode === 'dark' ? 'light' : 'dark';
      clearThemeOverrides();
      applyThemeMode(nextMode);
      return {
        mode: nextMode,
        activeThemeId: nextMode === 'dark' ? 'orbit-dark' : 'orbit-light',
      };
    });
  },

  applyTheme: (theme) => {
    applyThemeMode(theme.mode);
    applyThemeOverrides(theme.tokens);
    set({
      mode: theme.mode,
      activeThemeId: theme.id,
    });
  },

  resetTheme: () => {
    clearThemeOverrides();
    applyThemeMode('dark');
    set({
      mode: 'dark',
      activeThemeId: 'orbit-dark',
    });
  },
}));
