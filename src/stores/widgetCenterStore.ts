import { create } from 'zustand';
import {
  cloneWidgetCenterConfig,
  createDefaultWidgetCenterConfig,
  createLayoutSlug,
  getWidgetCatalogItem,
  snapWidgetCoords,
  WIDGET_CENTER_LIMITS,
} from '../features/widget-center/widgetCenterConfig.ts';
import { getServices } from '../services/registry.ts';
import type {
  WidgetAppearanceSettings,
  WidgetBehaviorSettings,
  WidgetCenterConfig,
  WidgetCenterResetSection,
  WidgetCenterSubTabId,
  WidgetId,
  WidgetLayoutProfile,
  WidgetSize,
  WidgetStyleOverride,
} from '../types/widgetCenter.ts';

export interface WidgetCenterStoreState {
  config: WidgetCenterConfig;
  updatedAt: string;
  alwaysOnTopSupported: boolean;
  startWithWindowsSupported: boolean;
  clickThroughSupported: boolean;

  // UI coordination across Settings, Arrange Overlay, and OrbitBarExpanded
  activeSubTab: WidgetCenterSubTabId;
  arrangeOverlayOpen: boolean;
  configureWidgetId: WidgetId | null;

  initialized: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;

  // Navigation / overlay actions
  setActiveSubTab: (tab: WidgetCenterSubTabId) => void;
  openArrangeOverlay: () => void;
  closeArrangeOverlay: () => void;
  openConfigureModal: (id: WidgetId) => void;
  closeConfigureModal: () => void;

  // Persistence actions
  hydrate: () => Promise<void>;
  persistConfig: (next: WidgetCenterConfig) => Promise<void>;
  resetSection: (section: WidgetCenterResetSection) => Promise<void>;

  // Widget stack mutations
  addWidget: (id: WidgetId) => Promise<void>;
  removeWidget: (id: WidgetId) => Promise<void>;
  toggleWidgetVisible: (id: WidgetId, visible?: boolean) => Promise<void>;
  setAllWidgetsVisible: (visible: boolean) => Promise<void>;
  moveWidgetOrder: (id: WidgetId, direction: 'up' | 'down') => Promise<void>;
  bringWidgetToFront: (id: WidgetId) => Promise<void>;
  updateWidgetPosition: (
    id: WidgetId,
    x: number,
    y: number,
    options?: { persist?: boolean; snap?: boolean },
  ) => Promise<void>;
  updateWidgetConfig: (
    id: WidgetId,
    patch: { size?: WidgetSize; visible?: boolean; customStyle?: WidgetStyleOverride | null },
  ) => Promise<void>;
  resetWidgetStyle: (id: WidgetId) => Promise<void>;

  // Appearance & behavior mutations
  updateAppearance: (patch: Partial<WidgetAppearanceSettings>) => Promise<void>;
  updateBehavior: (patch: Partial<WidgetBehaviorSettings>) => Promise<void>;
  toggleShowWidgets: () => Promise<void>;
  restoreDefaultPositions: () => Promise<void>;

  // Layout profile mutations
  applyLayout: (layoutId: string) => Promise<void>;
  saveCurrentLayout: () => Promise<void>;
  saveLayoutAsNew: (name: string) => Promise<WidgetLayoutProfile | null>;
  renameLayout: (layoutId: string, name: string) => Promise<boolean>;
  duplicateLayout: (layoutId: string) => Promise<WidgetLayoutProfile | null>;
  deleteLayout: (layoutId: string) => Promise<boolean>;

  clearError: () => void;
  resetStore: () => void;
}

export const useWidgetCenterStore = create<WidgetCenterStoreState>((set, get) => ({
  config: createDefaultWidgetCenterConfig(),
  updatedAt: '',
  alwaysOnTopSupported: false,
  startWithWindowsSupported: false,
  clickThroughSupported: false,

  activeSubTab: 'library',
  arrangeOverlayOpen: false,
  configureWidgetId: null,

  initialized: false,
  loading: false,
  saving: false,
  error: null,

  setActiveSubTab: (tab) => set({ activeSubTab: tab }),
  openArrangeOverlay: () => set({ arrangeOverlayOpen: true }),
  closeArrangeOverlay: () => set({ arrangeOverlayOpen: false }),
  openConfigureModal: (id) => set({ configureWidgetId: id }),
  closeConfigureModal: () => set({ configureWidgetId: null }),

  hydrate: async () => {
    set({ loading: true, error: null });
    try {
      const record = await getServices().widgetCenter.getSettings();
      set({
        config: cloneWidgetCenterConfig(record.config),
        updatedAt: record.updatedAt,
        alwaysOnTopSupported: record.alwaysOnTopSupported,
        startWithWindowsSupported: record.startWithWindowsSupported,
        clickThroughSupported: record.clickThroughSupported,
        initialized: true,
        loading: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load Widget Center settings.';
      set({ initialized: true, loading: false, error: message });
    }
  },

  persistConfig: async (next) => {
    const previous = get().config;
    set({ config: cloneWidgetCenterConfig(next), saving: true, error: null });
    try {
      const record = await getServices().widgetCenter.updateSettings(next);
      set({
        config: cloneWidgetCenterConfig(record.config),
        updatedAt: record.updatedAt,
        alwaysOnTopSupported: record.alwaysOnTopSupported,
        startWithWindowsSupported: record.startWithWindowsSupported,
        clickThroughSupported: record.clickThroughSupported,
        saving: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to save Widget Center settings.';
      set({ config: previous, saving: false, error: message });
    }
  },

  resetSection: async (section) => {
    set({ saving: true, error: null });
    try {
      const record = await getServices().widgetCenter.resetSettings(section);
      set({
        config: cloneWidgetCenterConfig(record.config),
        updatedAt: record.updatedAt,
        alwaysOnTopSupported: record.alwaysOnTopSupported,
        startWithWindowsSupported: record.startWithWindowsSupported,
        clickThroughSupported: record.clickThroughSupported,
        saving: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reset Widget Center settings.';
      set({ saving: false, error: message });
    }
  },

  addWidget: async (id) => {
    const current = get().config;
    if (current.activeWidgets.some((w) => w.id === id)) {
      const next = cloneWidgetCenterConfig(current);
      const target = next.activeWidgets.find((w) => w.id === id);
      if (target) target.visible = true;
      await get().persistConfig(next);
      return;
    }
    const item = getWidgetCatalogItem(id);
    const next = cloneWidgetCenterConfig(current);
    next.activeWidgets.unshift({
      id,
      visible: true,
      size: current.appearance.widgetSize,
      x: item.defaultX,
      y: item.defaultY,
      customStyle: null,
    });
    await get().persistConfig(next);
  },

  removeWidget: async (id) => {
    const next = cloneWidgetCenterConfig(get().config);
    next.activeWidgets = next.activeWidgets.filter((w) => w.id !== id);
    if (get().configureWidgetId === id) {
      set({ configureWidgetId: null });
    }
    await get().persistConfig(next);
  },

  toggleWidgetVisible: async (id, visible) => {
    const next = cloneWidgetCenterConfig(get().config);
    const target = next.activeWidgets.find((w) => w.id === id);
    if (!target) return;
    target.visible = visible ?? !target.visible;
    await get().persistConfig(next);
  },

  setAllWidgetsVisible: async (visible) => {
    const next = cloneWidgetCenterConfig(get().config);
    for (const widget of next.activeWidgets) {
      widget.visible = visible;
    }
    await get().persistConfig(next);
  },

  moveWidgetOrder: async (id, direction) => {
    const next = cloneWidgetCenterConfig(get().config);
    const idx = next.activeWidgets.findIndex((w) => w.id === id);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= next.activeWidgets.length) return;
    const [item] = next.activeWidgets.splice(idx, 1);
    next.activeWidgets.splice(targetIdx, 0, item);
    await get().persistConfig(next);
  },

  bringWidgetToFront: async (id) => {
    const next = cloneWidgetCenterConfig(get().config);
    const idx = next.activeWidgets.findIndex((w) => w.id === id);
    if (idx <= 0) return;
    const [item] = next.activeWidgets.splice(idx, 1);
    next.activeWidgets.unshift(item);
    await get().persistConfig(next);
  },

  updateWidgetPosition: async (id, x, y, options) => {
    const current = get().config;
    const shouldSnap = options?.snap ?? current.behavior.snapToEdges;
    const snapped = snapWidgetCoords(x, y, shouldSnap);
    const next = cloneWidgetCenterConfig(current);
    const target = next.activeWidgets.find((w) => w.id === id);
    if (!target) return;
    target.x = snapped.x;
    target.y = snapped.y;
    if (options?.persist === false) {
      set({ config: next });
      return;
    }
    await get().persistConfig(next);
  },

  updateWidgetConfig: async (id, patch) => {
    const next = cloneWidgetCenterConfig(get().config);
    const target = next.activeWidgets.find((w) => w.id === id);
    if (!target) return;
    if (patch.size !== undefined) target.size = patch.size;
    if (patch.visible !== undefined) target.visible = patch.visible;
    if (patch.customStyle !== undefined) {
      target.customStyle = patch.customStyle ? { ...patch.customStyle } : null;
    }
    await get().persistConfig(next);
  },

  resetWidgetStyle: async (id) => {
    const next = cloneWidgetCenterConfig(get().config);
    const target = next.activeWidgets.find((w) => w.id === id);
    if (!target) return;
    target.customStyle = null;
    await get().persistConfig(next);
  },

  updateAppearance: async (patch) => {
    const next = cloneWidgetCenterConfig(get().config);
    Object.assign(next.appearance, patch);
    await get().persistConfig(next);
  },

  updateBehavior: async (patch) => {
    const next = cloneWidgetCenterConfig(get().config);
    Object.assign(next.behavior, patch);
    await get().persistConfig(next);
  },

  toggleShowWidgets: async () => {
    const current = get().config.behavior.showWidgets;
    await get().updateBehavior({ showWidgets: !current });
  },

  restoreDefaultPositions: async () => {
    await get().resetSection('positions');
  },

  applyLayout: async (layoutId) => {
    const current = get().config;
    const layout = current.layouts.find((l) => l.id === layoutId);
    if (!layout) return;
    const next = cloneWidgetCenterConfig(current);
    const existingById = new Map(current.activeWidgets.map((w) => [w.id, w]));
    next.activeLayoutId = layout.id;
    next.activeWidgets = layout.slots.map((slot) => {
      const existing = existingById.get(slot.id);
      const keepPos = current.behavior.rememberPositions && existing;
      return {
        id: slot.id,
        visible: slot.visible,
        size: keepPos ? existing.size : slot.size,
        x: keepPos ? existing.x : slot.x,
        y: keepPos ? existing.y : slot.y,
        customStyle: existing?.customStyle ? { ...existing.customStyle } : null,
      };
    });
    await get().persistConfig(next);
  },

  saveCurrentLayout: async () => {
    const next = cloneWidgetCenterConfig(get().config);
    const idx = next.layouts.findIndex((l) => l.id === next.activeLayoutId);
    if (idx < 0) return;
    const slots = next.activeWidgets.map((w) => ({
      id: w.id,
      visible: w.visible,
      size: w.size,
      x: w.x,
      y: w.y,
    }));
    if (next.layouts[idx].builtIn) {
      // Built-in profiles stay immutable; saving clones into a new custom profile.
      await get().saveLayoutAsNew(`${next.layouts[idx].name} Custom`);
      return;
    }
    next.layouts[idx] = { ...next.layouts[idx], slots };
    await get().persistConfig(next);
  },

  saveLayoutAsNew: async (name) => {
    const trimmed = name.trim().slice(0, WIDGET_CENTER_LIMITS.maxLayoutNameLength);
    if (!trimmed) return null;
    const current = get().config;
    if (current.layouts.length >= WIDGET_CENTER_LIMITS.maxLayouts) {
      set({ error: `Maximum of ${WIDGET_CENTER_LIMITS.maxLayouts} layout profiles reached.` });
      return null;
    }
    const id = createLayoutSlug(
      trimmed,
      current.layouts.map((l) => l.id),
    );
    const created: WidgetLayoutProfile = {
      id,
      name: trimmed,
      builtIn: false,
      slots: current.activeWidgets.map((w) => ({
        id: w.id,
        visible: w.visible,
        size: w.size,
        x: w.x,
        y: w.y,
      })),
    };
    const next = cloneWidgetCenterConfig(current);
    next.layouts.push(created);
    next.activeLayoutId = id;
    await get().persistConfig(next);
    return created;
  },

  renameLayout: async (layoutId, name) => {
    const trimmed = name.trim().slice(0, WIDGET_CENTER_LIMITS.maxLayoutNameLength);
    if (!trimmed) return false;
    const next = cloneWidgetCenterConfig(get().config);
    const target = next.layouts.find((l) => l.id === layoutId);
    if (!target || target.builtIn) return false;
    target.name = trimmed;
    await get().persistConfig(next);
    return true;
  },

  duplicateLayout: async (layoutId) => {
    const current = get().config;
    const source = current.layouts.find((l) => l.id === layoutId);
    if (!source) return null;
    if (current.layouts.length >= WIDGET_CENTER_LIMITS.maxLayouts) {
      set({ error: `Maximum of ${WIDGET_CENTER_LIMITS.maxLayouts} layout profiles reached.` });
      return null;
    }
    const copyName = `${source.name} Copy`.slice(0, WIDGET_CENTER_LIMITS.maxLayoutNameLength);
    const id = createLayoutSlug(
      copyName,
      current.layouts.map((l) => l.id),
    );
    const created: WidgetLayoutProfile = {
      id,
      name: copyName,
      builtIn: false,
      slots: source.slots.map((slot) => ({ ...slot })),
    };
    const next = cloneWidgetCenterConfig(current);
    next.layouts.push(created);
    await get().persistConfig(next);
    return created;
  },

  deleteLayout: async (layoutId) => {
    const current = get().config;
    const target = current.layouts.find((l) => l.id === layoutId);
    if (!target || target.builtIn) return false;
    const next = cloneWidgetCenterConfig(current);
    next.layouts = next.layouts.filter((l) => l.id !== layoutId);
    if (next.activeLayoutId === layoutId) {
      next.activeLayoutId = next.layouts[0]?.id ?? 'productivity-workspace';
    }
    await get().persistConfig(next);
    return true;
  },

  clearError: () => set({ error: null }),

  resetStore: () =>
    set({
      config: createDefaultWidgetCenterConfig(),
      updatedAt: '',
      alwaysOnTopSupported: false,
      startWithWindowsSupported: false,
      clickThroughSupported: false,
      activeSubTab: 'library',
      arrangeOverlayOpen: false,
      configureWidgetId: null,
      initialized: false,
      loading: false,
      saving: false,
      error: null,
    }),
}));
