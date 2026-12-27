import type {
  CalendarEvent,
  CalendarEventFilter,
  CreateCalendarEventInput,
  EntityId,
  UpdateCalendarEventInput,
} from '../../types/index.ts';
import type { CalendarRepository } from '../repositories.ts';
import { mapIpcError, type IpcInvoker } from './ipc.ts';

async function call<T>(invoker: IpcInvoker, command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function createSqliteCalendarRepository(invoker: IpcInvoker): CalendarRepository {
  return {
    list: (filter?: CalendarEventFilter) =>
      call<CalendarEvent[]>(invoker, 'calendar_list', { filter: filter ?? null }),

    getById: (id: EntityId) =>
      call<CalendarEvent | null>(invoker, 'calendar_get', { id }),

    create: (input: CreateCalendarEventInput) =>
      call<CalendarEvent>(invoker, 'calendar_create', { input }),

    update: (id: EntityId, input: UpdateCalendarEventInput) =>
      call<CalendarEvent>(invoker, 'calendar_update', { id, input }),

    delete: (id: EntityId) =>
      call<void>(invoker, 'calendar_delete', { id }),
  };
}
