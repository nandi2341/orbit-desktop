import { describe, expect, it, vi } from 'vitest';
import {
  createScannerClient,
  SCAN_PROGRESS_EVENT,
  type IpcInvoker,
} from '../src/services/index.ts';

describe('scannerClient typed IPC wrapper', () => {
  it('uses the expected event name and command payloads', async () => {
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const mockInvoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      return null;
    });
    const client = createScannerClient(mockInvoke as unknown as IpcInvoker);

    expect(SCAN_PROGRESS_EVENT).toBe('orbit://scan-progress');

    await client.scanFolder('fld_1', 'initial');
    await client.scanAllFolders();
    await client.cancelJob('mscan_1');
    await client.getJob('mscan_1');
    await client.listJobs(15);
    await client.detectDuplicates();
    await client.listDuplicateGroups('exact_bytes');
    await client.listFileAvailability('fld_1');
    await client.refreshAvailability();
    await client.setWatcherEnabled(false);
    await client.getWatcherStatus();

    expect(calls).toEqual([
      { cmd: 'scanner_scan_folder', args: { folderId: 'fld_1', mode: 'initial' } },
      { cmd: 'scanner_scan_all_folders', args: { mode: 'incremental' } },
      { cmd: 'scanner_cancel_job', args: { jobId: 'mscan_1' } },
      { cmd: 'scanner_get_job', args: { jobId: 'mscan_1' } },
      { cmd: 'scanner_list_jobs', args: { limit: 15 } },
      { cmd: 'scanner_detect_duplicates', args: undefined },
      { cmd: 'scanner_list_duplicate_groups', args: { matchKind: 'exact_bytes' } },
      { cmd: 'scanner_list_file_availability', args: { folderId: 'fld_1' } },
      { cmd: 'scanner_refresh_availability', args: undefined },
      { cmd: 'scanner_set_watcher_enabled', args: { enabled: false } },
      { cmd: 'scanner_get_watcher_status', args: undefined },
    ]);
  });

  it('maps structured backend errors into RepositoryError', async () => {
    const mockInvoke = vi.fn(async () => {
      throw { code: 'CONFLICT', message: 'A scan is already running for this folder.' };
    });
    const client = createScannerClient(mockInvoke as unknown as IpcInvoker);

    await expect(client.scanFolder('fld_1')).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A scan is already running for this folder.',
    });
  });
});
