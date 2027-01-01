import { create } from 'zustand';
import {
  applyOrbitBarPreset,
  cloneOrbitBarConfig,
  configsEqual,
  createDefaultOrbitBarConfig,
} from '../features/orbit-bar/orbitBarConfig.ts';
import { getServices } from '../services/registry.ts';
import type {
  OrbitBarAppearanceConfig,
  OrbitBarBehaviorConfig,
  OrbitBarConfig,
  OrbitBarIntegrationConfig,
  OrbitBarModuleId,
  OrbitBarModuleMode,
  OrbitBarPositionConfig,
  OrbitBarPresetId,
} from '../types/orbitBar.ts';

export interface OrbitBarStoreState {
  // Applied state (used by live OrbitBar)
  config: OrbitBarConfig;
  updatedAt: string;
  alwaysOnTopSupported: boolean;

  // Draft state (used by Orbit Bar Settings + Live Preview)
  draftConfig: OrbitBarConfig;
  isDirty: boolean;

  // Async flags
  initialized: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;

  // Actions
  hydrate: () => Promise<void>;
  applyDraft: () => Promise<void>;
  resetDraft: () => void;
  resetToDefaults: () => Promise<void>;
  selectPreset: (presetId: OrbitBarPresetId) => void;
  updateDraftAppearance: (patch: Partial<OrbitBarAppearanceConfig>) => void;
  updateDraftPosition: (patch: Partial<OrbitBarPositionConfig>) => void;
  resetDraftPosition: () => void;
  updateDraftBehavior: (patch: Partial<OrbitBarBehaviorConfig>) => void;
  updateDraftIntegration: (patch: Partial<OrbitBarIntegrationConfig>) => void;
  toggleDraftModule: (id: OrbitBarModuleId, enabled: boolean) => void;
  setDraftModuleMode: (id: OrbitBarModuleId, mode: OrbitBarModuleMode) => void;
  moveDraftModule: (id: OrbitBarModuleId, direction: 'up' | 'down') => void;
  clearError: () => void;
  resetStore: () => void;
}

function mutateDraftAsCustom(
  state: OrbitBarStoreState,
  updater: (draft: OrbitBarConfig) => void,
): Partial<OrbitBarStoreState> {
  const draftConfig = cloneOrbitBarConfig(state.draftConfig);
  updater(draftConfig);
  draftConfig.activePreset = 'custom';
  return {
    draftConfig,
    isDirty: !configsEqual(state.config, draftConfig),
    error: null,
  };
}

export const useOrbitBarStore = create<OrbitBarStoreState>((set, get) => ({
  config: createDefaultOrbitBarConfig(),
  updatedAt: '',
  alwaysOnTopSupported: false,

  draftConfig: createDefaultOrbitBarConfig(),
  isDirty: false,

  initialized: false,
  loading: false,
  saving: false,
  error: null,

  hydrate: async () => {
    set({ loading: true, error: null });
    try {
      const record = await getServices().orbitBar.getSettings();
      set({
        config: cloneOrbitBarConfig(record.config),
        draftConfig: cloneOrbitBarConfig(record.config),
        updatedAt: record.updatedAt,
        alwaysOnTopSupported: record.alwaysOnTopSupported,
        isDirty: false,
        initialized: true,
        loading: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load Orbit Bar settings.';
      set({ loading: false, initialized: true, error: message });
    }
  },

  applyDraft: async () => {
    const draft = cloneOrbitBarConfig(get().draftConfig);
    set({ saving: true, error: null });
    try {
      const record = await getServices().orbitBar.updateSettings(draft);
      set({
        config: cloneOrbitBarConfig(record.config),
        draftConfig: cloneOrbitBarConfig(record.config),
        updatedAt: record.updatedAt,
        alwaysOnTopSupported: record.alwaysOnTopSupported,
        isDirty: false,
        saving: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to apply Orbit Bar settings.';
      set({ saving: false, error: message });
      throw err;
    }
  },

  resetDraft: () => {
    set((state) => ({
      draftConfig: cloneOrbitBarConfig(state.config),
      isDirty: false,
      error: null,
    }));
  },

  resetToDefaults: async () => {
    set({ saving: true, error: null });
    try {
      const record = await getServices().orbitBar.resetSettings();
      set({
        config: cloneOrbitBarConfig(record.config),
        draftConfig: cloneOrbitBarConfig(record.config),
        updatedAt: record.updatedAt,
        alwaysOnTopSupported: record.alwaysOnTopSupported,
        isDirty: false,
        saving: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reset Orbit Bar settings.';
      set({ saving: false, error: message });
      throw err;
    }
  },

  selectPreset: (presetId) => {
    set((state) => {
      const draftConfig = applyOrbitBarPreset(state.draftConfig, presetId);
      return {
        draftConfig,
        isDirty: !configsEqual(state.config, draftConfig),
        error: null,
      };
    });
  },

  updateDraftAppearance: (patch) => {
    set((state) =>
      mutateDraftAsCustom(state, (draft) => {
        Object.assign(draft.appearance, patch);
      }),
    );
  },

  updateDraftPosition: (patch) => {
    set((state) =>
      mutateDraftAsCustom(state, (draft) => {
        Object.assign(draft.position, patch);
      }),
    );
  },

  resetDraftPosition: () => {
    set((state) =>
      mutateDraftAsCustom(state, (draft) => {
        draft.position.anchor = 'top-center';
        draft.position.horizontalOffset = 0;
        draft.position.verticalOffset = 9;
      }),
    );
  },

  updateDraftBehavior: (patch) => {
    set((state) =>
      mutateDraftAsCustom(state, (draft) => {
        Object.assign(draft.behavior, patch);
      }),
    );
  },

  updateDraftIntegration: (patch) => {
    set((state) =>
      mutateDraftAsCustom(state, (draft) => {
        Object.assign(draft.integration, patch);
      }),
    );
  },

  toggleDraftModule: (id, enabled) => {
    set((state) =>
      mutateDraftAsCustom(state, (draft) => {
        const entry = draft.modules.find((m) => m.id === id);
        if (entry) {
          entry.enabled = enabled;
        }
      }),
    );
  },

  setDraftModuleMode: (id, mode) => {
    set((state) =>
      mutateDraftAsCustom(state, (draft) => {
        if (id === 'logo') return;
        const entry = draft.modules.find((m) => m.id === id);
        if (entry) {
          entry.mode = mode;
        }
      }),
    );
  },

  moveDraftModule: (id, direction) => {
    set((state) =>
      mutateDraftAsCustom(state, (draft) => {
        if (id === 'logo') return;
        const idx = draft.modules.findIndex((m) => m.id === id);
        if (idx < 0) return;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= draft.modules.length) return;
        if (draft.modules[targetIdx].id === 'logo') return;
        const [moved] = draft.modules.splice(idx, 1);
        draft.modules.splice(targetIdx, 0, moved);
      }),
    );
  },

  clearError: () => set({ error: null }),

  resetStore: () => {
    const defaults = createDefaultOrbitBarConfig();
    set({
      config: defaults,
      draftConfig: cloneOrbitBarConfig(defaults),
      updatedAt: '',
      alwaysOnTopSupported: false,
      isDirty: false,
      initialized: false,
      loading: false,
      saving: false,
      error: null,
    });
  },
}));
