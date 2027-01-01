import type {
  AppearanceSettings,
  AppearanceThemeMode,
  CustomThemeRecord,
  SaveCustomThemeInput,
  ThemeMode,
  UpdateAppearanceSettingsInput,
} from '../../types/theme.ts';
import { validationError } from '../errors.ts';
import type { ThemeClient } from '../themeClient.ts';
import {
  cloneValue,
  createSequentialIdGenerator,
  defaultClock,
  requireNonEmptyString,
  type InMemoryAdapterOptions,
} from './helpers.ts';

const APPEARANCE_ENTITY = 'AppearanceSettings';
const CUSTOM_THEME_ENTITY = 'CustomTheme';
const VALID_APPEARANCE_MODES = new Set<AppearanceThemeMode>(['dark', 'light', 'system']);
const VALID_BASE_MODES = new Set<ThemeMode>(['dark', 'light']);

function isValidHex(raw: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw.trim());
}

function normalizeHex(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return trimmed.toUpperCase();
}

export function createDefaultAppearanceSettings(updatedAt: string): AppearanceSettings {
  return {
    themeMode: 'dark',
    activeThemeId: 'orbit-dark',
    accentColorOverride: null,
    tokenOverrides: {},
    mountainBackdrop: true,
    reduceTransparency: false,
    reduceMotion: false,
    updatedAt,
  };
}

export interface InMemoryThemeAdapterOptions extends InMemoryAdapterOptions {
  initialSettings?: Partial<AppearanceSettings>;
  initialCustomThemes?: readonly CustomThemeRecord[];
}

export function createInMemoryThemeClient(
  options: InMemoryThemeAdapterOptions = {},
): ThemeClient {
  const now = options.now ?? defaultClock;
  const generateId = options.generateId ?? createSequentialIdGenerator();
  let settings: AppearanceSettings = {
    ...createDefaultAppearanceSettings(now()),
    ...cloneValue(options.initialSettings ?? {}),
  };
  const customThemes = new Map<string, CustomThemeRecord>();
  for (const record of options.initialCustomThemes ?? []) {
    customThemes.set(record.id, cloneValue(record));
  }

  return {
    async getAppearanceSettings(): Promise<AppearanceSettings> {
      return cloneValue(settings);
    },

    async updateAppearanceSettings(
      input: UpdateAppearanceSettingsInput,
    ): Promise<AppearanceSettings> {
      if (input.themeMode !== undefined && !VALID_APPEARANCE_MODES.has(input.themeMode)) {
        throw validationError(APPEARANCE_ENTITY, 'themeMode', 'Invalid theme mode.');
      }
      const activeThemeId =
        input.activeThemeId !== undefined
          ? requireNonEmptyString(APPEARANCE_ENTITY, 'activeThemeId', input.activeThemeId)
          : settings.activeThemeId;

      let accentColorOverride = settings.accentColorOverride;
      if (input.accentColorOverride !== undefined) {
        if (input.accentColorOverride === null) {
          accentColorOverride = null;
        } else if (!isValidHex(input.accentColorOverride)) {
          throw validationError(
            APPEARANCE_ENTITY,
            'accentColorOverride',
            'Accent color must be a valid hex value.',
          );
        } else {
          accentColorOverride = normalizeHex(input.accentColorOverride);
        }
      }

      settings = {
        themeMode: input.themeMode ?? settings.themeMode,
        activeThemeId,
        accentColorOverride,
        tokenOverrides:
          input.tokenOverrides !== undefined
            ? cloneValue(input.tokenOverrides)
            : settings.tokenOverrides,
        mountainBackdrop: input.mountainBackdrop ?? settings.mountainBackdrop,
        reduceTransparency: input.reduceTransparency ?? settings.reduceTransparency,
        reduceMotion: input.reduceMotion ?? settings.reduceMotion,
        updatedAt: now(),
      };
      return cloneValue(settings);
    },

    async listCustomThemes(): Promise<CustomThemeRecord[]> {
      return Array.from(customThemes.values())
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name))
        .map(cloneValue);
    },

    async saveCustomTheme(input: SaveCustomThemeInput): Promise<CustomThemeRecord> {
      const name = requireNonEmptyString(CUSTOM_THEME_ENTITY, 'name', input.name);
      const basePresetId = requireNonEmptyString(
        CUSTOM_THEME_ENTITY,
        'basePresetId',
        input.basePresetId,
      );
      if (!VALID_BASE_MODES.has(input.baseMode)) {
        throw validationError(CUSTOM_THEME_ENTITY, 'baseMode', 'Invalid base theme mode.');
      }
      if (!isValidHex(input.accentColor)) {
        throw validationError(
          CUSTOM_THEME_ENTITY,
          'accentColor',
          'Accent color must be a valid hex value.',
        );
      }
      const id =
        input.id && input.id.trim().length > 0 ? input.id.trim() : generateId('custom-theme');
      const existing = customThemes.get(id);
      const timestamp = now();
      const record: CustomThemeRecord = {
        id,
        name,
        baseMode: input.baseMode,
        basePresetId,
        accentColor: normalizeHex(input.accentColor),
        tokenOverrides: cloneValue(input.tokenOverrides),
        createdAt: existing?.createdAt ?? timestamp,
        updatedAt: timestamp,
      };
      customThemes.set(id, record);
      return cloneValue(record);
    },

    async deleteCustomTheme(id: string): Promise<boolean> {
      return customThemes.delete(id.trim());
    },
  };
}
