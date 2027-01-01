import type {
  AppearanceSettings,
  CustomThemeRecord,
  SaveCustomThemeInput,
  UpdateAppearanceSettingsInput,
} from '../types/theme.ts';
import { mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export interface ThemeClient {
  getAppearanceSettings(): Promise<AppearanceSettings>;
  updateAppearanceSettings(input: UpdateAppearanceSettingsInput): Promise<AppearanceSettings>;
  listCustomThemes(): Promise<CustomThemeRecord[]>;
  saveCustomTheme(input: SaveCustomThemeInput): Promise<CustomThemeRecord>;
  deleteCustomTheme(id: string): Promise<boolean>;
}

async function call<T>(
  invoker: IpcInvoker,
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function createThemeClient(invoker: IpcInvoker): ThemeClient {
  return {
    getAppearanceSettings: () => call<AppearanceSettings>(invoker, 'get_appearance_settings'),
    updateAppearanceSettings: (input) =>
      call<AppearanceSettings>(invoker, 'update_appearance_settings', { input }),
    listCustomThemes: () => call<CustomThemeRecord[]>(invoker, 'list_custom_themes'),
    saveCustomTheme: (input) => call<CustomThemeRecord>(invoker, 'save_custom_theme', { input }),
    deleteCustomTheme: (id) => call<boolean>(invoker, 'delete_custom_theme', { id }),
  };
}
