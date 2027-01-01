import type {
  HardwareInfo,
  RunningApplication,
  SystemSnapshot,
} from '../types/system.ts';
import { mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export interface SystemClient {
  getSnapshot(): Promise<SystemSnapshot>;
  getHardwareInfo(): Promise<HardwareInfo>;
  listRunningApplications(): Promise<RunningApplication[]>;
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

export function createSystemClient(invoker: IpcInvoker): SystemClient {
  return {
    getSnapshot: () => call<SystemSnapshot>(invoker, 'get_system_snapshot'),
    getHardwareInfo: () => call<HardwareInfo>(invoker, 'get_hardware_info'),
    listRunningApplications: () =>
      call<RunningApplication[]>(invoker, 'list_running_applications'),
  };
}
