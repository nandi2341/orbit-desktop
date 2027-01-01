import {
  cloneWidgetCenterConfig,
  createDefaultWidgetAppearance,
  createDefaultWidgetCenterConfig,
  getWidgetCatalogItem,
  isValidWidgetId,
  normalizeWidgetHex,
  WIDGET_CENTER_LIMITS,
} from '../../features/widget-center/widgetCenterConfig.ts';
import type {
  WidgetCenterConfig,
  WidgetCenterResetSection,
  WidgetCenterSettingsRecord,
  WidgetStyleOverride,
} from '../../types/widgetCenter.ts';
import { validationError } from '../errors.ts';
import type { WidgetCenterClient } from '../widgetCenterClient.ts';
import { defaultClock, type InMemoryAdapterOptions } from './helpers.ts';

const ENTITY = 'WidgetCenterSettings';

function assertPercent(field: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw validationError(ENTITY, field, 'Value must be between 0 and 100.');
  }
}

function assertRadius(field: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > WIDGET_CENTER_LIMITS.borderRadius.max) {
    throw validationError(ENTITY, field, 'Border radius must be between 0 and 32 px.');
  }
}

function assertCoord(field: string, value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw validationError(ENTITY, field, 'Widget coordinate must be between 0 and 100.');
  }
  return Math.round(value * 10) / 10;
}

function normalizeOptionalHex(field: string, raw: string | null): string | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = normalizeWidgetHex(trimmed);
  if (!normalized) {
    throw validationError(ENTITY, field, 'Color must be a valid hex value (#RGB or #RRGGBB).');
  }
  return normalized;
}

function validateStyleOverride(
  prefix: string,
  style: WidgetStyleOverride,
): WidgetStyleOverride {
  if (style.opacity !== null) assertPercent(`${prefix}.opacity`, style.opacity);
  if (style.glassTransparency !== null) {
    assertPercent(`${prefix}.glassTransparency`, style.glassTransparency);
  }
  if (style.backgroundIntensity !== null) {
    assertPercent(`${prefix}.backgroundIntensity`, style.backgroundIntensity);
  }
  if (style.borderRadius !== null) assertRadius(`${prefix}.borderRadius`, style.borderRadius);
  if (style.shadowIntensity !== null) {
    assertPercent(`${prefix}.shadowIntensity`, style.shadowIntensity);
  }
  return {
    ...style,
    accentColor: normalizeOptionalHex(`${prefix}.accentColor`, style.accentColor),
    backgroundTint: normalizeOptionalHex(`${prefix}.backgroundTint`, style.backgroundTint),
  };
}

function validateConfig(raw: WidgetCenterConfig): WidgetCenterConfig {
  const next = cloneWidgetCenterConfig(raw);
  if (!next.appearance.appearanceSource.trim()) {
    throw validationError(ENTITY, 'appearance.appearanceSource', 'Appearance source is required.');
  }
  assertPercent('appearance.opacity', next.appearance.opacity);
  assertPercent('appearance.glassTransparency', next.appearance.glassTransparency);
  assertPercent('appearance.backgroundIntensity', next.appearance.backgroundIntensity);
  assertRadius('appearance.borderRadius', next.appearance.borderRadius);
  assertPercent('appearance.shadowIntensity', next.appearance.shadowIntensity);
  next.appearance.accentColor = normalizeOptionalHex(
    'appearance.accentColor',
    next.appearance.accentColor,
  );
  next.appearance.backgroundTint = normalizeOptionalHex(
    'appearance.backgroundTint',
    next.appearance.backgroundTint,
  );

  const seenActive = new Set<string>();
  next.activeWidgets = next.activeWidgets.map((widget, idx) => {
    if (!isValidWidgetId(widget.id)) {
      throw validationError(ENTITY, `activeWidgets[${idx}].id`, 'Unknown widget ID.');
    }
    if (seenActive.has(widget.id)) {
      throw validationError(ENTITY, 'activeWidgets', 'Duplicate widget ID in active stack.');
    }
    seenActive.add(widget.id);
    return {
      ...widget,
      x: assertCoord(`activeWidgets[${idx}].x`, widget.x),
      y: assertCoord(`activeWidgets[${idx}].y`, widget.y),
      customStyle: widget.customStyle
        ? validateStyleOverride(`activeWidgets[${idx}].customStyle`, widget.customStyle)
        : null,
    };
  });

  if (next.layouts.length > WIDGET_CENTER_LIMITS.maxLayouts) {
    throw validationError(ENTITY, 'layouts', 'Maximum of 24 layout profiles is allowed.');
  }
  const seenLayouts = new Set<string>();
  next.layouts = next.layouts.map((layout, idx) => {
    const id = layout.id.trim();
    const name = layout.name.trim();
    if (!id) {
      throw validationError(ENTITY, `layouts[${idx}].id`, 'Layout ID cannot be empty.');
    }
    if (!name || name.length > WIDGET_CENTER_LIMITS.maxLayoutNameLength) {
      throw validationError(
        ENTITY,
        `layouts[${idx}].name`,
        `Layout name must be 1 to ${WIDGET_CENTER_LIMITS.maxLayoutNameLength} characters.`,
      );
    }
    if (seenLayouts.has(id)) {
      throw validationError(ENTITY, 'layouts', 'Duplicate layout profile ID.');
    }
    seenLayouts.add(id);
    const seenSlots = new Set<string>();
    const slots = layout.slots.map((slot, sIdx) => {
      if (!isValidWidgetId(slot.id)) {
        throw validationError(ENTITY, `layouts[${idx}].slots[${sIdx}].id`, 'Unknown widget ID.');
      }
      if (seenSlots.has(slot.id)) {
        throw validationError(ENTITY, `layouts[${idx}].slots`, 'Duplicate widget ID in layout.');
      }
      seenSlots.add(slot.id);
      return {
        ...slot,
        x: assertCoord(`layouts[${idx}].slots[${sIdx}].x`, slot.x),
        y: assertCoord(`layouts[${idx}].slots[${sIdx}].y`, slot.y),
      };
    });
    return { ...layout, id, name, slots };
  });

  if (!seenLayouts.has(next.activeLayoutId) && next.layouts[0]) {
    next.activeLayoutId = next.layouts[0].id;
  }

  return next;
}

export interface InMemoryWidgetCenterAdapterOptions extends InMemoryAdapterOptions {
  initialConfig?: WidgetCenterConfig;
}

export function createInMemoryWidgetCenterClient(
  options: InMemoryWidgetCenterAdapterOptions = {},
): WidgetCenterClient {
  const now = options.now ?? defaultClock;
  let stored = cloneWidgetCenterConfig(
    options.initialConfig ?? createDefaultWidgetCenterConfig(),
  );
  let updatedAt = '';

  function snapshot(): WidgetCenterSettingsRecord {
    return {
      config: cloneWidgetCenterConfig(stored),
      updatedAt,
      alwaysOnTopSupported: false,
      startWithWindowsSupported: false,
      clickThroughSupported: false,
    };
  }

  return {
    async getSettings(): Promise<WidgetCenterSettingsRecord> {
      return snapshot();
    },

    async updateSettings(config: WidgetCenterConfig): Promise<WidgetCenterSettingsRecord> {
      stored = validateConfig(config);
      updatedAt = now();
      return snapshot();
    },

    async resetSettings(
      section: WidgetCenterResetSection,
    ): Promise<WidgetCenterSettingsRecord> {
      const next = cloneWidgetCenterConfig(stored);
      if (section === 'appearance') {
        next.appearance = createDefaultWidgetAppearance();
        next.activeWidgets = next.activeWidgets.map((w) => ({ ...w, customStyle: null }));
      } else if (section === 'positions') {
        next.activeWidgets = next.activeWidgets.map((w) => {
          const item = getWidgetCatalogItem(w.id);
          return { ...w, x: item.defaultX, y: item.defaultY, size: 'medium' };
        });
      } else {
        stored = createDefaultWidgetCenterConfig();
        updatedAt = now();
        return snapshot();
      }
      stored = validateConfig(next);
      updatedAt = now();
      return snapshot();
    },
  };
}
