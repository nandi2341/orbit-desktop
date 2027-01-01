import type {
  WidgetCenterConfig,
  WidgetCenterResetSection,
  WidgetCenterSettingsRecord,
} from '../types/widgetCenter.ts';
import { mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export interface WidgetCenterClient {
  getSettings(): Promise<WidgetCenterSettingsRecord>;
  updateSettings(config: WidgetCenterConfig): Promise<WidgetCenterSettingsRecord>;
  resetSettings(section: WidgetCenterResetSection): Promise<WidgetCenterSettingsRecord>;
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

export function createWidgetCenterClient(invoker: IpcInvoker): WidgetCenterClient {
  return {
    getSettings: () => call<WidgetCenterSettingsRecord>(invoker, 'get_widget_center_settings'),
    updateSettings: (config) =>
      call<WidgetCenterSettingsRecord>(invoker, 'update_widget_center_settings', { config }),
    resetSettings: (section) =>
      call<WidgetCenterSettingsRecord>(invoker, 'reset_widget_center_settings', { section }),
  };
}
