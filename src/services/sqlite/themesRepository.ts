import type { ThemeDefinition } from '../../types/index.ts';
import type { ThemesRepository } from '../repositories.ts';
import { mapIpcError, type IpcInvoker } from './ipc.ts';

async function call<T>(invoker: IpcInvoker, command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function createSqliteThemesRepository(invoker: IpcInvoker): ThemesRepository {
  return {
    list: () => call<ThemeDefinition[]>(invoker, 'themes_list'),
    getById: (id: string) => call<ThemeDefinition | null>(invoker, 'themes_get', { id }),
    save: (theme: ThemeDefinition) => call<ThemeDefinition>(invoker, 'themes_save', { theme }),
    delete: (id: string) => call<void>(invoker, 'themes_delete', { id }),
  };
}
