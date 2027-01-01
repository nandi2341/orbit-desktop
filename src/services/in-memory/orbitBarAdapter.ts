import {
  cloneOrbitBarConfig,
  createDefaultOrbitBarConfig,
  normalizeHexInput,
  ORBIT_BAR_LIMITS,
  ORBIT_BAR_MODULE_IDS,
} from '../../features/orbit-bar/orbitBarConfig.ts';
import type { OrbitBarConfig, OrbitBarSettingsRecord } from '../../types/orbitBar.ts';
import { validationError } from '../errors.ts';
import type { OrbitBarClient } from '../orbitBarClient.ts';
import { defaultClock, type InMemoryAdapterOptions } from './helpers.ts';

const ENTITY = 'OrbitBarSettings';

function validateConfig(raw: OrbitBarConfig): OrbitBarConfig {
  const next = cloneOrbitBarConfig(raw);
  if (!next.appearance.themeOverride.trim()) {
    throw validationError(ENTITY, 'appearance.themeOverride', 'Theme override cannot be empty.');
  }
  if (next.appearance.accentColor !== null) {
    const normalized = normalizeHexInput(next.appearance.accentColor);
    if (!normalized) {
      throw validationError(
        ENTITY,
        'appearance.accentColor',
        'Accent color must be a valid hex value.',
      );
    }
    next.appearance.accentColor = normalized;
  }
  if (next.appearance.backgroundTint !== null) {
    const normalized = normalizeHexInput(next.appearance.backgroundTint);
    if (!normalized) {
      throw validationError(
        ENTITY,
        'appearance.backgroundTint',
        'Background tint must be a valid hex value.',
      );
    }
    next.appearance.backgroundTint = normalized;
  }

  if (
    next.appearance.transparency < ORBIT_BAR_LIMITS.transparency.min ||
    next.appearance.transparency > ORBIT_BAR_LIMITS.transparency.max
  ) {
    throw validationError(
      ENTITY,
      'appearance.transparency',
      'Transparency must be between 0 and 100.',
    );
  }
  if (
    next.appearance.glassIntensity < ORBIT_BAR_LIMITS.glassIntensity.min ||
    next.appearance.glassIntensity > ORBIT_BAR_LIMITS.glassIntensity.max
  ) {
    throw validationError(
      ENTITY,
      'appearance.glassIntensity',
      'Glass intensity must be between 0 and 100.',
    );
  }
  if (
    next.appearance.blurIntensity < ORBIT_BAR_LIMITS.blurIntensity.min ||
    next.appearance.blurIntensity > ORBIT_BAR_LIMITS.blurIntensity.max
  ) {
    throw validationError(
      ENTITY,
      'appearance.blurIntensity',
      'Blur intensity must be between 0 and 40.',
    );
  }
  if (
    next.appearance.borderRadius < ORBIT_BAR_LIMITS.borderRadius.min ||
    next.appearance.borderRadius > ORBIT_BAR_LIMITS.borderRadius.max
  ) {
    throw validationError(
      ENTITY,
      'appearance.borderRadius',
      'Border radius must be between 0 and 40.',
    );
  }
  if (
    next.appearance.shadowIntensity < ORBIT_BAR_LIMITS.shadowIntensity.min ||
    next.appearance.shadowIntensity > ORBIT_BAR_LIMITS.shadowIntensity.max
  ) {
    throw validationError(
      ENTITY,
      'appearance.shadowIntensity',
      'Shadow intensity must be between 0 and 100.',
    );
  }
  if (
    next.position.horizontalOffset < ORBIT_BAR_LIMITS.horizontalOffset.min ||
    next.position.horizontalOffset > ORBIT_BAR_LIMITS.horizontalOffset.max
  ) {
    throw validationError(
      ENTITY,
      'position.horizontalOffset',
      'Horizontal offset must be between -400 and 400.',
    );
  }
  if (
    next.position.verticalOffset < ORBIT_BAR_LIMITS.verticalOffset.min ||
    next.position.verticalOffset > ORBIT_BAR_LIMITS.verticalOffset.max
  ) {
    throw validationError(
      ENTITY,
      'position.verticalOffset',
      'Vertical offset must be between 0 and 200.',
    );
  }

  const seen = new Set<string>();
  for (const entry of next.modules) {
    if (seen.has(entry.id)) {
      throw validationError(ENTITY, 'modules', 'Duplicate module entry.');
    }
    seen.add(entry.id);
  }
  if (next.modules.length !== ORBIT_BAR_MODULE_IDS.length) {
    throw validationError(ENTITY, 'modules', 'All 8 modules must be present.');
  }

  return next;
}

export interface InMemoryOrbitBarAdapterOptions extends InMemoryAdapterOptions {
  initialConfig?: OrbitBarConfig;
  alwaysOnTopSupported?: boolean;
}

export function createInMemoryOrbitBarClient(
  options: InMemoryOrbitBarAdapterOptions = {},
): OrbitBarClient {
  const now = options.now ?? defaultClock;
  const alwaysOnTopSupported = options.alwaysOnTopSupported ?? false;
  let storedConfig = cloneOrbitBarConfig(options.initialConfig ?? createDefaultOrbitBarConfig());
  let updatedAt = '';

  function snapshot(): OrbitBarSettingsRecord {
    return {
      config: cloneOrbitBarConfig(storedConfig),
      updatedAt,
      alwaysOnTopSupported,
    };
  }

  return {
    async getSettings(): Promise<OrbitBarSettingsRecord> {
      return snapshot();
    },

    async updateSettings(config: OrbitBarConfig): Promise<OrbitBarSettingsRecord> {
      storedConfig = validateConfig(config);
      updatedAt = now();
      return snapshot();
    },

    async resetSettings(): Promise<OrbitBarSettingsRecord> {
      storedConfig = createDefaultOrbitBarConfig();
      updatedAt = now();
      return snapshot();
    },
  };
}
