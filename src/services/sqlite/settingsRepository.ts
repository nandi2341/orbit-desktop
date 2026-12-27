import type { AppSettings, UpdateAppSettingsInput } from '../../types/index.ts';
import type { SettingsRepository } from '../repositories.ts';
import { mapIpcError, type IpcInvoker } from './ipc.ts';

async function call<T>(invoker: IpcInvoker, command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function createSqliteSettingsRepository(invoker: IpcInvoker): SettingsRepository {
  return {
    get: () => call<AppSettings>(invoker, 'settings_get'),
    update: (input: UpdateAppSettingsInput) =>
      call<AppSettings>(invoker, 'settings_update', { input }),
  };
}
