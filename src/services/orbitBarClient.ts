import type { OrbitBarConfig, OrbitBarSettingsRecord } from '../types/orbitBar.ts';
import { mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export interface OrbitBarClient {
  getSettings(): Promise<OrbitBarSettingsRecord>;
  updateSettings(config: OrbitBarConfig): Promise<OrbitBarSettingsRecord>;
  resetSettings(): Promise<OrbitBarSettingsRecord>;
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

export function createOrbitBarClient(invoker: IpcInvoker): OrbitBarClient {
  return {
    getSettings: () => call<OrbitBarSettingsRecord>(invoker, 'get_orbit_bar_settings'),
    updateSettings: (config) =>
      call<OrbitBarSettingsRecord>(invoker, 'update_orbit_bar_settings', { config }),
    resetSettings: () => call<OrbitBarSettingsRecord>(invoker, 'reset_orbit_bar_settings'),
  };
}
