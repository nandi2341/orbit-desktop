import {
  cloneDesktopCustomizationSettings,
  createDefaultCursorConfig,
  createDefaultDesktopCustomizationSettings,
  createDefaultGeneralPreferencesConfig,
  createDefaultNotificationsPreferencesConfig,
  createDefaultSingularityConfig,
  DESKTOP_CUSTOMIZATION_LIMITS,
  normalizeCustomizationHex,
  type DesktopCustomizationResetSection,
  type DesktopCustomizationSettings,
  type DesktopCustomizationSettingsRecord,
} from '../../types/desktopCustomization.ts';
import type { DesktopCustomizationClient } from '../desktopCustomizationClient.ts';
import { validationError } from '../errors.ts';
import { defaultClock, type InMemoryAdapterOptions } from './helpers.ts';

const ENTITY = 'DesktopCustomizationSettings';

function assertPercent(field: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw validationError(ENTITY, field, 'Percentage must be between 0 and 100.');
  }
}

function validateSettings(
  raw: DesktopCustomizationSettings,
): DesktopCustomizationSettings {
  const next = cloneDesktopCustomizationSettings(raw);

  // Cursor
  if (
    next.cursor.size < DESKTOP_CUSTOMIZATION_LIMITS.cursorSize.min ||
    next.cursor.size > DESKTOP_CUSTOMIZATION_LIMITS.cursorSize.max
  ) {
    throw validationError(
      ENTITY,
      'cursor.size',
      'Cursor size must be between 16 and 48 px.',
    );
  }
  const normalizedHex = normalizeCustomizationHex(next.cursor.accentColor);
  if (!normalizedHex) {
    throw validationError(
      ENTITY,
      'cursor.accentColor',
      'Color must be a valid hex value (#RGB or #RRGGBB).',
    );
  }
  next.cursor.accentColor = normalizedHex;
  assertPercent('cursor.transparency', next.cursor.transparency);
  assertPercent('cursor.glowIntensity', next.cursor.glowIntensity);
  assertPercent('cursor.animationIntensity', next.cursor.animationIntensity);

  // Singularity
  if (
    next.singularity.size < DESKTOP_CUSTOMIZATION_LIMITS.singularitySize.min ||
    next.singularity.size > DESKTOP_CUSTOMIZATION_LIMITS.singularitySize.max
  ) {
    throw validationError(
      ENTITY,
      'singularity.size',
      'Singularity size must be between 80 and 280 px.',
    );
  }
  if (
    !Number.isInteger(next.singularity.desktopPosition) ||
    next.singularity.desktopPosition < 0 ||
    next.singularity.desktopPosition > 8
  ) {
    throw validationError(
      ENTITY,
      'singularity.desktopPosition',
      'Desktop position must be a grid index between 0 and 8.',
    );
  }
  assertPercent(
    'singularity.accretionDiskIntensity',
    next.singularity.accretionDiskIntensity,
  );
  assertPercent('singularity.animationSpeed', next.singularity.animationSpeed);
  assertPercent('singularity.glowIntensity', next.singularity.glowIntensity);
  assertPercent('singularity.visualEffects', next.singularity.visualEffects);
  assertPercent('singularity.transparency', next.singularity.transparency);

  // General
  const displayName = next.general.displayName.trim();
  if (!displayName || displayName.length > DESKTOP_CUSTOMIZATION_LIMITS.maxDisplayNameChars) {
    throw validationError(
      ENTITY,
      'general.displayName',
      'Display name must be between 1 and 64 characters.',
    );
  }
  next.general.displayName = displayName;

  const workspaceLabel = next.general.workspaceLabel.trim();
  if (
    !workspaceLabel ||
    workspaceLabel.length > DESKTOP_CUSTOMIZATION_LIMITS.maxDisplayNameChars
  ) {
    throw validationError(
      ENTITY,
      'general.workspaceLabel',
      'Workspace label must be between 1 and 64 characters.',
    );
  }
  next.general.workspaceLabel = workspaceLabel;

  return next;
}

export interface InMemoryDesktopCustomizationAdapterOptions
  extends InMemoryAdapterOptions {
  initialSettings?: DesktopCustomizationSettings;
  alwaysOnTopSupported?: boolean;
}

export function createInMemoryDesktopCustomizationClient(
  options: InMemoryDesktopCustomizationAdapterOptions = {},
): DesktopCustomizationClient {
  const now = options.now ?? defaultClock;
  const alwaysOnTopSupported = options.alwaysOnTopSupported ?? false;
  let stored = cloneDesktopCustomizationSettings(
    options.initialSettings ?? createDefaultDesktopCustomizationSettings(),
  );
  let updatedAt = '';

  function snapshot(): DesktopCustomizationSettingsRecord {
    return {
      ...cloneDesktopCustomizationSettings(stored),
      updatedAt,
      alwaysOnTopSupported,
    };
  }

  return {
    async getSettings() {
      return snapshot();
    },

    async updateSettings(settings) {
      stored = validateSettings(settings);
      updatedAt = now();
      return snapshot();
    },

    async resetSettings(section: DesktopCustomizationResetSection) {
      if (section === 'cursor') {
        stored.cursor = createDefaultCursorConfig();
      } else if (section === 'singularity') {
        stored.singularity = createDefaultSingularityConfig();
      } else if (section === 'general') {
        stored.general = createDefaultGeneralPreferencesConfig();
      } else if (section === 'notifications') {
        stored.notifications = createDefaultNotificationsPreferencesConfig();
      } else {
        stored = createDefaultDesktopCustomizationSettings();
      }
      updatedAt = now();
      return snapshot();
    },
  };
}
