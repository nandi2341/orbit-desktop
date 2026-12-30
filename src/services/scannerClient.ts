import type {
  AvailabilityRefreshSummary,
  DuplicateGroup,
  DuplicateMatchKind,
  EntityId,
  FileAvailabilityInfo,
  ScanJobSnapshot,
  ScanMode,
  WatcherStatus,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export const SCAN_PROGRESS_EVENT = 'orbit://scan-progress';

export interface ScannerClient {
  scanFolder(folderId: EntityId, mode?: ScanMode): Promise<ScanJobSnapshot>;
  scanAllFolders(mode?: ScanMode): Promise<ScanJobSnapshot>;
  cancelJob(jobId: EntityId): Promise<boolean>;
  getJob(jobId: EntityId): Promise<ScanJobSnapshot | null>;
  listJobs(limit?: number): Promise<ScanJobSnapshot[]>;
  detectDuplicates(): Promise<DuplicateGroup[]>;
  listDuplicateGroups(matchKind?: DuplicateMatchKind): Promise<DuplicateGroup[]>;
  listFileAvailability(folderId?: EntityId): Promise<FileAvailabilityInfo[]>;
  refreshAvailability(): Promise<AvailabilityRefreshSummary>;
  setWatcherEnabled(enabled: boolean): Promise<WatcherStatus>;
  getWatcherStatus(): Promise<WatcherStatus>;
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

export function createScannerClient(
  invoker: IpcInvoker = createTauriInvoker(),
): ScannerClient {
  return {
    scanFolder: (folderId: EntityId, mode: ScanMode = 'incremental') =>
      call<ScanJobSnapshot>(invoker, 'scanner_scan_folder', { folderId, mode }),
    scanAllFolders: (mode: ScanMode = 'incremental') =>
      call<ScanJobSnapshot>(invoker, 'scanner_scan_all_folders', { mode }),
    cancelJob: (jobId: EntityId) =>
      call<boolean>(invoker, 'scanner_cancel_job', { jobId }),
    getJob: (jobId: EntityId) =>
      call<ScanJobSnapshot | null>(invoker, 'scanner_get_job', { jobId }),
    listJobs: (limit?: number) =>
      call<ScanJobSnapshot[]>(invoker, 'scanner_list_jobs', { limit: limit ?? null }),
    detectDuplicates: () => call<DuplicateGroup[]>(invoker, 'scanner_detect_duplicates'),
    listDuplicateGroups: (matchKind?: DuplicateMatchKind) =>
      call<DuplicateGroup[]>(invoker, 'scanner_list_duplicate_groups', {
        matchKind: matchKind ?? null,
      }),
    listFileAvailability: (folderId?: EntityId) =>
      call<FileAvailabilityInfo[]>(invoker, 'scanner_list_file_availability', {
        folderId: folderId ?? null,
      }),
    refreshAvailability: () =>
      call<AvailabilityRefreshSummary>(invoker, 'scanner_refresh_availability'),
    setWatcherEnabled: (enabled: boolean) =>
      call<WatcherStatus>(invoker, 'scanner_set_watcher_enabled', { enabled }),
    getWatcherStatus: () => call<WatcherStatus>(invoker, 'scanner_get_watcher_status'),
  };
}
