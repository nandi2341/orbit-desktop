import type {
  FocusSessionPage,
  FocusSessionRecord,
  FocusStats,
  RecordFocusSessionInput,
} from '../types/index.ts';
import { getLocalTzOffsetMinutes } from './listeningStatsClient.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export interface FocusClient {
  recordSession(input: RecordFocusSessionInput): Promise<FocusSessionRecord>;
  listSessions(limit?: number, offset?: number): Promise<FocusSessionPage>;
  deleteSession(id: string): Promise<boolean>;
  getStats(tzOffsetMinutes?: number): Promise<FocusStats>;
  getDailyGoal(): Promise<number>;
  setDailyGoal(minutes: number): Promise<number>;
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

export function createFocusClient(
  invoker: IpcInvoker = createTauriInvoker(),
): FocusClient {
  return {
    recordSession: (input) =>
      call<FocusSessionRecord>(invoker, 'record_focus_session', { input }),
    listSessions: (limit = 50, offset = 0) =>
      call<FocusSessionPage>(invoker, 'list_focus_sessions', { limit, offset }),
    deleteSession: (id) =>
      call<boolean>(invoker, 'delete_focus_session', { id }),
    getStats: (tzOffsetMinutes) =>
      call<FocusStats>(invoker, 'get_focus_stats', {
        tzOffsetMinutes: tzOffsetMinutes ?? getLocalTzOffsetMinutes(),
      }),
    getDailyGoal: () =>
      call<number>(invoker, 'get_focus_daily_goal'),
    setDailyGoal: (minutes) =>
      call<number>(invoker, 'set_focus_daily_goal', { minutes }),
  };
}
