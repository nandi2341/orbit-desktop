import type {
  DesktopCustomizationResetSection,
  DesktopCustomizationSettings,
  DesktopCustomizationSettingsRecord,
} from '../types/desktopCustomization.ts';
import { mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export interface DesktopCustomizationClient {
  getSettings(): Promise<DesktopCustomizationSettingsRecord>;
  updateSettings(
    settings: DesktopCustomizationSettings,
  ): Promise<DesktopCustomizationSettingsRecord>;
  resetSettings(
    section: DesktopCustomizationResetSection,
  ): Promise<DesktopCustomizationSettingsRecord>;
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

export function createDesktopCustomizationClient(
  invoker: IpcInvoker,
): DesktopCustomizationClient {
  return {
    getSettings: () =>
      call<DesktopCustomizationSettingsRecord>(
        invoker,
        'get_desktop_customization_settings',
      ),
    updateSettings: (settings) =>
      call<DesktopCustomizationSettingsRecord>(
        invoker,
        'update_desktop_customization_settings',
        { settings },
      ),
    resetSettings: (section) =>
      call<DesktopCustomizationSettingsRecord>(
        invoker,
        'reset_desktop_customization_settings',
        { section },
      ),
  };
}
