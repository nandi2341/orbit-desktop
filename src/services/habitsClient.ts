import type {
  CreateHabitInput,
  HabitRecord,
  HabitsOverview,
  ToggleHabitLogResult,
  UpdateHabitInput,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export interface HabitsClient {
  getOverview(todayDate: string): Promise<HabitsOverview>;
  createHabit(input: CreateHabitInput): Promise<HabitRecord>;
  updateHabit(id: string, input: UpdateHabitInput): Promise<HabitRecord>;
  deleteHabit(id: string): Promise<boolean>;
  toggleLog(habitId: string, logDate: string): Promise<ToggleHabitLogResult>;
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

export function createHabitsClient(
  invoker: IpcInvoker = createTauriInvoker(),
): HabitsClient {
  return {
    getOverview: (todayDate) =>
      call<HabitsOverview>(invoker, 'get_habits_overview', { todayDate }),
    createHabit: (input) =>
      call<HabitRecord>(invoker, 'create_habit', { input }),
    updateHabit: (id, input) =>
      call<HabitRecord>(invoker, 'update_habit', { id, input }),
    deleteHabit: (id) =>
      call<boolean>(invoker, 'delete_habit', { id }),
    toggleLog: (habitId, logDate) =>
      call<ToggleHabitLogResult>(invoker, 'toggle_habit_log', { habitId, logDate }),
  };
}
