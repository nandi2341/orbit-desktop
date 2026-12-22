import type { AppSettings, ThemeMode, UpdateAppSettingsInput } from '../../types/index.ts';
import { validationError } from '../errors.ts';
import type { SettingsRepository } from '../repositories.ts';
import {
  cloneValue,
  defaultClock,
  requireNonEmptyString,
  type InMemoryAdapterOptions,
} from './helpers.ts';

const ENTITY = 'AppSettings';
const VALID_MODES = new Set<ThemeMode>(['dark', 'light']);

export function createDefaultAppSettings(updatedAt: string): AppSettings {
  return {
    themeMode: 'dark',
    activeThemeId: 'orbit-dark',
    sidebarCollapsed: false,
    reducedMotionOverride: null,
    updatedAt,
  };
}

export function createInMemorySettingsRepository(
  options: Pick<InMemoryAdapterOptions, 'now'> = {},
): SettingsRepository {
  const now = options.now ?? defaultClock;
  let current: AppSettings = createDefaultAppSettings(now());

  return {
    async get(): Promise<AppSettings> {
      return cloneValue(current);
    },

    async update(input: UpdateAppSettingsInput): Promise<AppSettings> {
      if (input.themeMode !== undefined && !VALID_MODES.has(input.themeMode)) {
        throw validationError(ENTITY, 'themeMode', `Invalid theme mode "${String(input.themeMode)}".`);
      }

      const activeThemeId =
        input.activeThemeId !== undefined
          ? requireNonEmptyString(ENTITY, 'activeThemeId', input.activeThemeId)
          : current.activeThemeId;

      current = {
        themeMode: input.themeMode ?? current.themeMode,
        activeThemeId,
        sidebarCollapsed: input.sidebarCollapsed ?? current.sidebarCollapsed,
        reducedMotionOverride:
          input.reducedMotionOverride !== undefined
            ? input.reducedMotionOverride
            : current.reducedMotionOverride,
        updatedAt: now(),
      };

      return cloneValue(current);
    },
  };
}
