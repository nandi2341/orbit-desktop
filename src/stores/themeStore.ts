import { create } from 'zustand';
import {
  DEFAULT_PRESET_ID,
  getDefaultPresetForMode,
  getPresetById,
  resolveThemeTokens,
  THEME_PRESETS,
  type ThemePreset,
} from '../features/theme-studio/themePresets.ts';
import { getServices } from '../services/registry.ts';
import type {
  AppearanceThemeMode,
  CustomThemeRecord,
  ThemeColorTokenKey,
  ThemeDefinition,
  ThemeMode,
  ThemeTokenOverrides,
} from '../types/theme.ts';
import {
  applyAppearanceFlags,
  applyThemeMode,
  applyThemeOverrides,
  clearThemeOverrides,
} from '../utils/theme.ts';

/**
 * Built-in themes reference CSS Custom Properties directly (`tokens: {}`)
 * so src/styles/themes.css remains the baseline contract for legacy consumers.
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

function getSystemColorScheme(): ThemeMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'dark';
  }
}

export function resolveEffectiveMode(
  themeMode: AppearanceThemeMode,
  activeThemeId: string,
  customThemes: readonly CustomThemeRecord[],
): ThemeMode {
  if (themeMode === 'system') {
    return getSystemColorScheme();
  }
  const custom = customThemes.find((t) => t.id === activeThemeId);
  if (custom) {
    return themeMode;
  }
  return themeMode;
}

export function resolvePresetForSelection(
  themeMode: AppearanceThemeMode,
  activeThemeId: string,
  customThemes: readonly CustomThemeRecord[],
): ThemePreset {
  const custom = customThemes.find((t) => t.id === activeThemeId);
  if (custom) {
    return getPresetById(custom.basePresetId);
  }
  const preset = THEME_PRESETS.find((p) => p.id === activeThemeId);
  if (preset) {
    if (themeMode === 'system') {
      const sysMode = getSystemColorScheme();
      if (preset.baseMode !== sysMode) {
        return getDefaultPresetForMode(sysMode);
      }
    }
    return preset;
  }
  const effective = themeMode === 'system' ? getSystemColorScheme() : themeMode;
  return getDefaultPresetForMode(effective);
}

export function getDisplayThemeName(
  themeId: string,
  customThemes: readonly CustomThemeRecord[],
): string {
  const custom = customThemes.find((t) => t.id === themeId);
  if (custom) return custom.name;
  const preset = THEME_PRESETS.find((p) => p.id === themeId);
  if (preset) return preset.name;
  return 'Orbit Dark';
}

function overridesEqual(a: ThemeTokenOverrides, b: ThemeTokenOverrides): boolean {
  const keysA = Object.keys(a) as ThemeColorTokenKey[];
  const keysB = Object.keys(b) as ThemeColorTokenKey[];
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function computeIsDirty(state: {
  themeMode: AppearanceThemeMode;
  activeThemeId: string;
  accentColorOverride: string | null;
  tokenOverrides: ThemeTokenOverrides;
  draftThemeMode: AppearanceThemeMode;
  draftActiveThemeId: string;
  draftAccentColorOverride: string | null;
  draftTokenOverrides: ThemeTokenOverrides;
}): boolean {
  return (
    state.themeMode !== state.draftThemeMode ||
    state.activeThemeId !== state.draftActiveThemeId ||
    (state.accentColorOverride ?? null) !== (state.draftAccentColorOverride ?? null) ||
    !overridesEqual(state.tokenOverrides, state.draftTokenOverrides)
  );
}

function applyResolvedToDocument(state: {
  themeMode: AppearanceThemeMode;
  activeThemeId: string;
  accentColorOverride: string | null;
  tokenOverrides: ThemeTokenOverrides;
  mountainBackdrop: boolean;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  customThemes: readonly CustomThemeRecord[];
}): ThemeMode {
  const effectiveMode = resolveEffectiveMode(
    state.themeMode,
    state.activeThemeId,
    state.customThemes,
  );
  const preset = resolvePresetForSelection(
    state.themeMode,
    state.activeThemeId,
    state.customThemes,
  );
  const custom = state.customThemes.find((t) => t.id === state.activeThemeId);
  const mergedOverrides: ThemeTokenOverrides = custom
    ? { ...custom.tokenOverrides, ...state.tokenOverrides }
    : state.tokenOverrides;
  const effectiveAccent = state.accentColorOverride ?? custom?.accentColor ?? null;

  applyThemeMode(effectiveMode);
  applyAppearanceFlags({
    mountainBackdrop: state.mountainBackdrop,
    reduceTransparency: state.reduceTransparency,
    reduceMotion: state.reduceMotion,
  });

  // For plain default orbit-dark/orbit-light without overrides, keep clean CSS tokens.css
  // except when Studio applies a preset or overrides so root tokens always match preview.
  if (
    preset.id === 'orbit-dark' &&
    effectiveMode === 'dark' &&
    !effectiveAccent &&
    Object.keys(mergedOverrides).length === 0 &&
    !state.reduceTransparency
  ) {
    clearThemeOverrides();
  } else {
    const resolvedTokens = resolveThemeTokens(
      { ...preset, baseMode: effectiveMode },
      effectiveAccent,
      mergedOverrides,
      { reduceTransparency: state.reduceTransparency },
    );
    applyThemeOverrides(resolvedTokens);
  }

  return effectiveMode;
}

let mediaQueryCleanup: (() => void) | null = null;

function ensureSystemColorSchemeListener(onChange: () => void): void {
  if (mediaQueryCleanup !== null) return;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return;
  }
  try {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => onChange();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', listener);
      mediaQueryCleanup = () => mq.removeEventListener('change', listener);
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(listener);
      mediaQueryCleanup = () => mq.removeListener(listener);
    }
  } catch {
    // Ignore unsupported matchMedia environments.
  }
}

export interface ThemeState {
  // Applied state
  mode: ThemeMode;
  themeMode: AppearanceThemeMode;
  activeThemeId: string;
  accentColorOverride: string | null;
  tokenOverrides: ThemeTokenOverrides;
  mountainBackdrop: boolean;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  customThemes: CustomThemeRecord[];

  // Draft state (Theme Studio live preview)
  draftThemeMode: AppearanceThemeMode;
  draftActiveThemeId: string;
  draftAccentColorOverride: string | null;
  draftTokenOverrides: ThemeTokenOverrides;
  isDirty: boolean;

  // Async flags
  initialized: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;

  // Legacy helpers kept for TopBar & existing tests
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  applyTheme: (theme: ThemeDefinition) => void;
  resetTheme: () => void;

  // Phase 9 lifecycle & persistence
  hydrate: () => Promise<void>;
  setDraftThemeMode: (mode: AppearanceThemeMode) => void;
  selectDraftPreset: (presetId: string) => void;
  selectDraftCustomTheme: (theme: CustomThemeRecord) => void;
  setDraftAccentColor: (hex: string | null) => void;
  setDraftTokenOverride: (key: ThemeColorTokenKey, value: string) => void;
  resetDraftTokenOverride: (key: ThemeColorTokenKey) => void;
  restoreDraftDefaultColors: () => void;
  resetDraft: () => void;
  applyDraft: () => Promise<void>;
  setMountainBackdrop: (enabled: boolean) => Promise<void>;
  setReduceTransparency: (enabled: boolean) => Promise<void>;
  setReduceMotion: (enabled: boolean) => Promise<void>;
  saveCustomTheme: (name: string) => Promise<CustomThemeRecord>;
  deleteCustomTheme: (id: string) => Promise<void>;
  clearError: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'dark',
  themeMode: 'dark',
  activeThemeId: DEFAULT_PRESET_ID,
  accentColorOverride: null,
  tokenOverrides: {},
  mountainBackdrop: true,
  reduceTransparency: false,
  reduceMotion: false,
  customThemes: [],

  draftThemeMode: 'dark',
  draftActiveThemeId: DEFAULT_PRESET_ID,
  draftAccentColorOverride: null,
  draftTokenOverrides: {},
  isDirty: false,

  initialized: false,
  loading: false,
  saving: false,
  error: null,

  setMode: (mode) => {
    const activeThemeId = mode === 'dark' ? 'orbit-dark' : 'orbit-light';
    clearThemeOverrides();
    applyThemeMode(mode);
    set((state) => {
      const next = {
        mode,
        themeMode: mode as AppearanceThemeMode,
        activeThemeId,
        accentColorOverride: null,
        tokenOverrides: {},
        draftThemeMode: mode as AppearanceThemeMode,
        draftActiveThemeId: activeThemeId,
        draftAccentColorOverride: null,
        draftTokenOverrides: {},
        isDirty: false,
      };
      applyAppearanceFlags({
        mountainBackdrop: state.mountainBackdrop,
        reduceTransparency: state.reduceTransparency,
        reduceMotion: state.reduceMotion,
      });
      return next;
    });
    void getServices()
      .themeClient.updateAppearanceSettings({
        themeMode: mode,
        activeThemeId,
        accentColorOverride: null,
        tokenOverrides: {},
      })
      .catch(() => {
        // Non-fatal in preview/uninitialized contexts.
      });
  },

  toggleMode: () => {
    const nextMode: ThemeMode = get().mode === 'dark' ? 'light' : 'dark';
    get().setMode(nextMode);
  },

  applyTheme: (theme) => {
    applyThemeMode(theme.mode);
    applyThemeOverrides(theme.tokens);
    set({
      mode: theme.mode,
      themeMode: theme.mode,
      activeThemeId: theme.id,
      accentColorOverride: null,
      tokenOverrides: { ...theme.tokens },
      draftThemeMode: theme.mode,
      draftActiveThemeId: theme.id,
      draftAccentColorOverride: null,
      draftTokenOverrides: { ...theme.tokens },
      isDirty: false,
    });
  },

  resetTheme: () => {
    if (mediaQueryCleanup !== null) {
      mediaQueryCleanup();
      mediaQueryCleanup = null;
    }
    clearThemeOverrides();
    applyThemeMode('dark');
    applyAppearanceFlags({
      mountainBackdrop: true,
      reduceTransparency: false,
      reduceMotion: false,
    });
    set({
      mode: 'dark',
      themeMode: 'dark',
      activeThemeId: DEFAULT_PRESET_ID,
      accentColorOverride: null,
      tokenOverrides: {},
      mountainBackdrop: true,
      reduceTransparency: false,
      reduceMotion: false,
      customThemes: [],
      draftThemeMode: 'dark',
      draftActiveThemeId: DEFAULT_PRESET_ID,
      draftAccentColorOverride: null,
      draftTokenOverrides: {},
      isDirty: false,
      initialized: false,
      loading: false,
      saving: false,
      error: null,
    });
  },

  hydrate: async () => {
    ensureSystemColorSchemeListener(() => {
      const current = get();
      if (current.themeMode === 'system') {
        const effectiveMode = applyResolvedToDocument(current);
        set({ mode: effectiveMode });
      }
    });

    set({ loading: true, error: null });
    try {
      const client = getServices().themeClient;
      const [settings, customThemes] = await Promise.all([
        client.getAppearanceSettings(),
        client.listCustomThemes(),
      ]);

      const nextState = {
        themeMode: settings.themeMode,
        activeThemeId: settings.activeThemeId,
        accentColorOverride: settings.accentColorOverride,
        tokenOverrides: { ...settings.tokenOverrides },
        mountainBackdrop: settings.mountainBackdrop,
        reduceTransparency: settings.reduceTransparency,
        reduceMotion: settings.reduceMotion,
        customThemes,
      };
      const effectiveMode = applyResolvedToDocument(nextState);

      set({
        ...nextState,
        mode: effectiveMode,
        draftThemeMode: settings.themeMode,
        draftActiveThemeId: settings.activeThemeId,
        draftAccentColorOverride: settings.accentColorOverride,
        draftTokenOverrides: { ...settings.tokenOverrides },
        isDirty: false,
        initialized: true,
        loading: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load appearance settings.';
      set({ loading: false, initialized: true, error: message });
    }
  },

  setDraftThemeMode: (draftThemeMode) => {
    set((state) => {
      let draftActiveThemeId = state.draftActiveThemeId;
      let draftAccentColorOverride = state.draftAccentColorOverride;
      let draftTokenOverrides = state.draftTokenOverrides;

      const preset = THEME_PRESETS.find((p) => p.id === draftActiveThemeId);
      if (preset && draftThemeMode !== 'system' && preset.baseMode !== draftThemeMode) {
        draftActiveThemeId = getDefaultPresetForMode(draftThemeMode).id;
        draftAccentColorOverride = null;
        draftTokenOverrides = {};
      } else if (preset && draftThemeMode === 'system') {
        const sysMode = getSystemColorScheme();
        if (preset.baseMode !== sysMode) {
          draftActiveThemeId = getDefaultPresetForMode(sysMode).id;
          draftAccentColorOverride = null;
          draftTokenOverrides = {};
        }
      }

      const next = {
        draftThemeMode,
        draftActiveThemeId,
        draftAccentColorOverride,
        draftTokenOverrides,
      };
      return {
        ...next,
        isDirty: computeIsDirty({ ...state, ...next }),
      };
    });
  },

  selectDraftPreset: (presetId) => {
    const preset = getPresetById(presetId);
    set((state) => {
      const next = {
        draftThemeMode:
          state.draftThemeMode === 'system'
            ? ('system' as AppearanceThemeMode)
            : (preset.baseMode as AppearanceThemeMode),
        draftActiveThemeId: preset.id,
        draftAccentColorOverride: null,
        draftTokenOverrides: {},
      };
      return {
        ...next,
        isDirty: computeIsDirty({ ...state, ...next }),
      };
    });
  },

  selectDraftCustomTheme: (theme) => {
    set((state) => {
      const next = {
        draftThemeMode:
          state.draftThemeMode === 'system'
            ? ('system' as AppearanceThemeMode)
            : (theme.baseMode as AppearanceThemeMode),
        draftActiveThemeId: theme.id,
        draftAccentColorOverride: theme.accentColor,
        draftTokenOverrides: { ...theme.tokenOverrides },
      };
      return {
        ...next,
        isDirty: computeIsDirty({ ...state, ...next }),
      };
    });
  },

  setDraftAccentColor: (hex) => {
    set((state) => {
      const nextOverrides = { ...state.draftTokenOverrides };
      delete nextOverrides['--color-accent'];
      delete nextOverrides['--color-accent-hover'];
      delete nextOverrides['--color-focus-ring'];
      delete nextOverrides['--color-text-on-accent'];
      const next = {
        draftAccentColorOverride: hex,
        draftTokenOverrides: nextOverrides,
      };
      return {
        ...next,
        isDirty: computeIsDirty({ ...state, ...next }),
      };
    });
  },

  setDraftTokenOverride: (key, value) => {
    set((state) => {
      const nextOverrides: ThemeTokenOverrides = {
        ...state.draftTokenOverrides,
        [key]: value,
      };
      const next = { draftTokenOverrides: nextOverrides };
      return {
        ...next,
        isDirty: computeIsDirty({ ...state, ...next }),
      };
    });
  },

  resetDraftTokenOverride: (key) => {
    set((state) => {
      const nextOverrides: ThemeTokenOverrides = { ...state.draftTokenOverrides };
      delete nextOverrides[key];
      const next = { draftTokenOverrides: nextOverrides };
      return {
        ...next,
        isDirty: computeIsDirty({ ...state, ...next }),
      };
    });
  },

  restoreDraftDefaultColors: () => {
    set((state) => {
      const next = {
        draftAccentColorOverride: null,
        draftTokenOverrides: {},
      };
      return {
        ...next,
        isDirty: computeIsDirty({ ...state, ...next }),
      };
    });
  },

  resetDraft: () => {
    set((state) => ({
      draftThemeMode: state.themeMode,
      draftActiveThemeId: state.activeThemeId,
      draftAccentColorOverride: state.accentColorOverride,
      draftTokenOverrides: { ...state.tokenOverrides },
      isDirty: false,
      error: null,
    }));
  },

  applyDraft: async () => {
    const state = get();
    set({ saving: true, error: null });
    try {
      const updated = await getServices().themeClient.updateAppearanceSettings({
        themeMode: state.draftThemeMode,
        activeThemeId: state.draftActiveThemeId,
        accentColorOverride: state.draftAccentColorOverride,
        tokenOverrides: state.draftTokenOverrides,
      });

      const appliedState = {
        themeMode: updated.themeMode,
        activeThemeId: updated.activeThemeId,
        accentColorOverride: updated.accentColorOverride,
        tokenOverrides: { ...updated.tokenOverrides },
        mountainBackdrop: updated.mountainBackdrop,
        reduceTransparency: updated.reduceTransparency,
        reduceMotion: updated.reduceMotion,
        customThemes: state.customThemes,
      };
      const effectiveMode = applyResolvedToDocument(appliedState);

      set({
        ...appliedState,
        mode: effectiveMode,
        draftThemeMode: updated.themeMode,
        draftActiveThemeId: updated.activeThemeId,
        draftAccentColorOverride: updated.accentColorOverride,
        draftTokenOverrides: { ...updated.tokenOverrides },
        isDirty: false,
        saving: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to apply theme changes.';
      set({ saving: false, error: message });
      throw err;
    }
  },

  setMountainBackdrop: async (enabled) => {
    const prev = get().mountainBackdrop;
    set({ mountainBackdrop: enabled, error: null });
    applyResolvedToDocument({ ...get(), mountainBackdrop: enabled });
    try {
      await getServices().themeClient.updateAppearanceSettings({
        mountainBackdrop: enabled,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to update mountain backdrop setting.';
      set({ mountainBackdrop: prev, error: message });
      applyResolvedToDocument({ ...get(), mountainBackdrop: prev });
    }
  },

  setReduceTransparency: async (enabled) => {
    const prev = get().reduceTransparency;
    set({ reduceTransparency: enabled, error: null });
    applyResolvedToDocument({ ...get(), reduceTransparency: enabled });
    try {
      await getServices().themeClient.updateAppearanceSettings({
        reduceTransparency: enabled,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to update transparency setting.';
      set({ reduceTransparency: prev, error: message });
      applyResolvedToDocument({ ...get(), reduceTransparency: prev });
    }
  },

  setReduceMotion: async (enabled) => {
    const prev = get().reduceMotion;
    set({ reduceMotion: enabled, error: null });
    applyResolvedToDocument({ ...get(), reduceMotion: enabled });
    try {
      await getServices().themeClient.updateAppearanceSettings({
        reduceMotion: enabled,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to update reduced motion setting.';
      set({ reduceMotion: prev, error: message });
      applyResolvedToDocument({ ...get(), reduceMotion: prev });
    }
  },

  saveCustomTheme: async (name) => {
    const state = get();
    const basePreset = resolvePresetForSelection(
      state.draftThemeMode,
      state.draftActiveThemeId,
      state.customThemes,
    );
    const effectiveMode = resolveEffectiveMode(
      state.draftThemeMode,
      state.draftActiveThemeId,
      state.customThemes,
    );
    const resolved = resolveThemeTokens(
      { ...basePreset, baseMode: effectiveMode },
      state.draftAccentColorOverride,
      state.draftTokenOverrides,
    );

    set({ saving: true, error: null });
    try {
      const saved = await getServices().themeClient.saveCustomTheme({
        name: name.trim(),
        baseMode: effectiveMode,
        basePresetId: basePreset.id,
        accentColor: resolved['--color-accent'],
        tokenOverrides: { ...state.draftTokenOverrides },
      });
      const updatedList = await getServices().themeClient.listCustomThemes();
      set((curr) => {
        const next = {
          customThemes: updatedList,
          draftActiveThemeId: saved.id,
          draftAccentColorOverride: saved.accentColor,
          draftTokenOverrides: { ...saved.tokenOverrides },
        };
        return {
          ...next,
          saving: false,
          isDirty: computeIsDirty({ ...curr, ...next }),
        };
      });
      return saved;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to save custom theme.';
      set({ saving: false, error: message });
      throw err;
    }
  },

  deleteCustomTheme: async (id) => {
    set({ saving: true, error: null });
    try {
      const state = get();
      const target = state.customThemes.find((t) => t.id === id);
      await getServices().themeClient.deleteCustomTheme(id);
      const updatedList = await getServices().themeClient.listCustomThemes();

      const fallbackId = target?.basePresetId ?? DEFAULT_PRESET_ID;
      let nextActiveId = state.activeThemeId;
      let nextDraftId = state.draftActiveThemeId;
      let nextAccent = state.accentColorOverride;
      let nextOverrides = state.tokenOverrides;
      let nextDraftAccent = state.draftAccentColorOverride;
      let nextDraftOverrides = state.draftTokenOverrides;

      if (state.activeThemeId === id) {
        nextActiveId = fallbackId;
        nextAccent = null;
        nextOverrides = {};
        await getServices().themeClient.updateAppearanceSettings({
          activeThemeId: fallbackId,
          accentColorOverride: null,
          tokenOverrides: {},
        });
      }
      if (state.draftActiveThemeId === id) {
        nextDraftId = fallbackId;
        nextDraftAccent = null;
        nextDraftOverrides = {};
      }

      const appliedState = {
        themeMode: state.themeMode,
        activeThemeId: nextActiveId,
        accentColorOverride: nextAccent,
        tokenOverrides: nextOverrides,
        mountainBackdrop: state.mountainBackdrop,
        reduceTransparency: state.reduceTransparency,
        reduceMotion: state.reduceMotion,
        customThemes: updatedList,
      };
      const effectiveMode = applyResolvedToDocument(appliedState);

      set({
        ...appliedState,
        mode: effectiveMode,
        draftActiveThemeId: nextDraftId,
        draftAccentColorOverride: nextDraftAccent,
        draftTokenOverrides: nextDraftOverrides,
        isDirty: computeIsDirty({
          ...appliedState,
          draftThemeMode: state.draftThemeMode,
          draftActiveThemeId: nextDraftId,
          draftAccentColorOverride: nextDraftAccent,
          draftTokenOverrides: nextDraftOverrides,
        }),
        saving: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to delete custom theme.';
      set({ saving: false, error: message });
      throw err;
    }
  },

  clearError: () => set({ error: null }),
}));
