import { create } from 'zustand';
import { applyCursorConfigToDocument } from '../features/desktop-customization/cursorEngine.ts';
import { getServices } from '../services/registry.ts';
import {
  applySingularityPreset,
  cloneDesktopCustomizationSettings,
  createDefaultCursorConfig,
  createDefaultDesktopCustomizationSettings,
  createDefaultGeneralPreferencesConfig,
  createDefaultNotificationsPreferencesConfig,
  createDefaultSingularityConfig,
  type CursorConfig,
  type CursorPackId,
  type DesktopCustomizationResetSection,
  type DesktopCustomizationSettings,
  type GeneralPreferencesConfig,
  type NotificationsPreferencesConfig,
  type SingularityConfig,
  type SingularityPresetId,
} from '../types/desktopCustomization.ts';

function shallowEqualJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function toSettings(
  state: Pick<
    DesktopCustomizationStoreState,
    'cursor' | 'singularity' | 'general' | 'notifications'
  >,
): DesktopCustomizationSettings {
  return {
    cursor: { ...state.cursor },
    singularity: { ...state.singularity },
    general: { ...state.general },
    notifications: { ...state.notifications },
  };
}

export interface DesktopCustomizationStoreState {
  // Applied state (live in-app behavior)
  cursor: CursorConfig;
  singularity: SingularityConfig;
  general: GeneralPreferencesConfig;
  notifications: NotificationsPreferencesConfig;
  updatedAt: string;
  alwaysOnTopSupported: boolean;

  // Draft state for Cursor Studio & ORBIT Singularity
  draftCursor: CursorConfig;
  cursorDirty: boolean;
  draftSingularity: SingularityConfig;
  singularityDirty: boolean;

  // Async flags
  initialized: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;

  // Lifecycle
  hydrate: () => Promise<void>;
  clearError: () => void;
  resetStore: () => void;

  // Cursor Studio actions
  updateDraftCursor: (patch: Partial<CursorConfig>) => void;
  selectDraftCursorPack: (pack: CursorPackId) => void;
  applyCursorDraft: () => Promise<void>;
  resetCursorDraft: () => void;
  restoreDefaultCursor: () => Promise<void>;

  // ORBIT Singularity actions
  updateDraftSingularity: (patch: Partial<SingularityConfig>) => void;
  selectDraftSingularityPreset: (preset: SingularityPresetId) => void;
  applySingularityDraft: () => Promise<void>;
  resetSingularityDraft: () => void;

  // Instant-save preferences (General & Notifications)
  updateGeneral: (patch: Partial<GeneralPreferencesConfig>) => Promise<void>;
  updateNotifications: (
    patch: Partial<NotificationsPreferencesConfig>,
  ) => Promise<void>;

  // Reset helper
  resetSection: (section: DesktopCustomizationResetSection) => Promise<void>;
}

const initialDefaults = createDefaultDesktopCustomizationSettings();

export const useDesktopCustomizationStore = create<DesktopCustomizationStoreState>(
  (set, get) => ({
    cursor: { ...initialDefaults.cursor },
    singularity: { ...initialDefaults.singularity },
    general: { ...initialDefaults.general },
    notifications: { ...initialDefaults.notifications },
    updatedAt: '',
    alwaysOnTopSupported: false,

    draftCursor: { ...initialDefaults.cursor },
    cursorDirty: false,
    draftSingularity: { ...initialDefaults.singularity },
    singularityDirty: false,

    initialized: false,
    loading: false,
    saving: false,
    error: null,

    hydrate: async () => {
      set({ loading: true, error: null });
      try {
        const record = await getServices().desktopCustomization.getSettings();
        applyCursorConfigToDocument(record.cursor);
        set({
          cursor: { ...record.cursor },
          singularity: { ...record.singularity },
          general: { ...record.general },
          notifications: { ...record.notifications },
          draftCursor: { ...record.cursor },
          draftSingularity: { ...record.singularity },
          cursorDirty: false,
          singularityDirty: false,
          updatedAt: record.updatedAt,
          alwaysOnTopSupported: record.alwaysOnTopSupported,
          initialized: true,
          loading: false,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load desktop customization settings.';
        set({ loading: false, initialized: true, error: message });
      }
    },

    clearError: () => set({ error: null }),

    resetStore: () => {
      const defaults = createDefaultDesktopCustomizationSettings();
      applyCursorConfigToDocument(defaults.cursor);
      set({
        cursor: { ...defaults.cursor },
        singularity: { ...defaults.singularity },
        general: { ...defaults.general },
        notifications: { ...defaults.notifications },
        draftCursor: { ...defaults.cursor },
        draftSingularity: { ...defaults.singularity },
        cursorDirty: false,
        singularityDirty: false,
        updatedAt: '',
        alwaysOnTopSupported: false,
        initialized: false,
        loading: false,
        saving: false,
        error: null,
      });
    },

    updateDraftCursor: (patch) => {
      set((state) => {
        const draftCursor = { ...state.draftCursor, ...patch };
        return {
          draftCursor,
          cursorDirty: !shallowEqualJson(state.cursor, draftCursor),
          error: null,
        };
      });
    },

    selectDraftCursorPack: (pack) => {
      set((state) => {
        const draftCursor = { ...state.draftCursor, pack };
        return {
          draftCursor,
          cursorDirty: !shallowEqualJson(state.cursor, draftCursor),
          error: null,
        };
      });
    },

    applyCursorDraft: async () => {
      const state = get();
      const payload = toSettings(state);
      payload.cursor = { ...state.draftCursor };
      set({ saving: true, error: null });
      try {
        const record =
          await getServices().desktopCustomization.updateSettings(payload);
        applyCursorConfigToDocument(record.cursor);
        set({
          cursor: { ...record.cursor },
          draftCursor: { ...record.cursor },
          cursorDirty: false,
          updatedAt: record.updatedAt,
          alwaysOnTopSupported: record.alwaysOnTopSupported,
          saving: false,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to apply cursor settings.';
        set({ saving: false, error: message });
        throw err;
      }
    },

    resetCursorDraft: () => {
      set((state) => ({
        draftCursor: { ...state.cursor },
        cursorDirty: false,
        error: null,
      }));
    },

    restoreDefaultCursor: async () => {
      const defaultCursor = createDefaultCursorConfig();
      const state = get();
      const payload = toSettings(state);
      payload.cursor = defaultCursor;
      set({ saving: true, error: null });
      try {
        const record =
          await getServices().desktopCustomization.updateSettings(payload);
        applyCursorConfigToDocument(record.cursor);
        set({
          cursor: { ...record.cursor },
          draftCursor: { ...record.cursor },
          cursorDirty: false,
          updatedAt: record.updatedAt,
          alwaysOnTopSupported: record.alwaysOnTopSupported,
          saving: false,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to restore default cursor.';
        set({ saving: false, error: message });
        throw err;
      }
    },

    updateDraftSingularity: (patch) => {
      set((state) => {
        const nextPreset: SingularityPresetId =
          patch.preset !== undefined
            ? patch.preset
            : isAppearancePatch(patch)
              ? 'custom'
              : state.draftSingularity.preset;
        const draftSingularity: SingularityConfig = {
          ...state.draftSingularity,
          ...patch,
          preset: nextPreset,
        };
        return {
          draftSingularity,
          singularityDirty: !shallowEqualJson(
            state.singularity,
            draftSingularity,
          ),
          error: null,
        };
      });
    },

    selectDraftSingularityPreset: (preset) => {
      set((state) => {
        const draftSingularity = applySingularityPreset(
          state.draftSingularity,
          preset,
        );
        return {
          draftSingularity,
          singularityDirty: !shallowEqualJson(
            state.singularity,
            draftSingularity,
          ),
          error: null,
        };
      });
    },

    applySingularityDraft: async () => {
      const state = get();
      const payload = toSettings(state);
      payload.singularity = { ...state.draftSingularity };
      set({ saving: true, error: null });
      try {
        const record =
          await getServices().desktopCustomization.updateSettings(payload);
        set({
          singularity: { ...record.singularity },
          draftSingularity: { ...record.singularity },
          singularityDirty: false,
          updatedAt: record.updatedAt,
          alwaysOnTopSupported: record.alwaysOnTopSupported,
          saving: false,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to apply Singularity settings.';
        set({ saving: false, error: message });
        throw err;
      }
    },

    resetSingularityDraft: () => {
      set((state) => ({
        draftSingularity: { ...state.singularity },
        singularityDirty: false,
        error: null,
      }));
    },

    updateGeneral: async (patch) => {
      const state = get();
      const prevGeneral = { ...state.general };
      const nextGeneral = { ...state.general, ...patch };
      set({ general: nextGeneral, error: null });
      try {
        const payload = cloneDesktopCustomizationSettings({
          ...toSettings(state),
          general: nextGeneral,
        });
        const record =
          await getServices().desktopCustomization.updateSettings(payload);
        set({
          general: { ...record.general },
          updatedAt: record.updatedAt,
          alwaysOnTopSupported: record.alwaysOnTopSupported,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to save general settings.';
        set({ general: prevGeneral, error: message });
      }
    },

    updateNotifications: async (patch) => {
      const state = get();
      const prevNotif = { ...state.notifications };
      const nextNotif = { ...state.notifications, ...patch };
      set({ notifications: nextNotif, error: null });
      try {
        const payload = cloneDesktopCustomizationSettings({
          ...toSettings(state),
          notifications: nextNotif,
        });
        const record =
          await getServices().desktopCustomization.updateSettings(payload);
        set({
          notifications: { ...record.notifications },
          updatedAt: record.updatedAt,
          alwaysOnTopSupported: record.alwaysOnTopSupported,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to save notification settings.';
        set({ notifications: prevNotif, error: message });
      }
    },

    resetSection: async (section) => {
      set({ saving: true, error: null });
      try {
        const record =
          await getServices().desktopCustomization.resetSettings(section);
        if (section === 'cursor' || section === 'all') {
          applyCursorConfigToDocument(record.cursor);
        }
        set({
          cursor: { ...record.cursor },
          singularity: { ...record.singularity },
          general: { ...record.general },
          notifications: { ...record.notifications },
          draftCursor:
            section === 'cursor' || section === 'all'
              ? { ...createDefaultCursorConfig(), ...record.cursor }
              : get().draftCursor,
          draftSingularity:
            section === 'singularity' || section === 'all'
              ? { ...createDefaultSingularityConfig(), ...record.singularity }
              : get().draftSingularity,
          cursorDirty:
            section === 'cursor' || section === 'all'
              ? false
              : get().cursorDirty,
          singularityDirty:
            section === 'singularity' || section === 'all'
              ? false
              : get().singularityDirty,
          updatedAt: record.updatedAt,
          alwaysOnTopSupported: record.alwaysOnTopSupported,
          saving: false,
        });
        if (section === 'general') {
          set({ general: createDefaultGeneralPreferencesConfig() });
        }
        if (section === 'notifications') {
          set({ notifications: createDefaultNotificationsPreferencesConfig() });
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to reset settings.';
        set({ saving: false, error: message });
        throw err;
      }
    },
  }),
);

function isAppearancePatch(patch: Partial<SingularityConfig>): boolean {
  return (
    patch.size !== undefined ||
    patch.accretionDiskIntensity !== undefined ||
    patch.animationSpeed !== undefined ||
    patch.glowIntensity !== undefined ||
    patch.visualEffects !== undefined ||
    patch.transparency !== undefined
  );
}
