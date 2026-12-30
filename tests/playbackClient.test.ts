import { describe, expect, it, vi } from 'vitest';
import { createPlaybackClient, type IpcInvoker } from '../src/services/index.ts';

describe('M.4 playback queue, history, and statistics IPC client', () => {
  it('dispatches exact typed Tauri IPC commands and parameters', async () => {
    const invoker = vi.fn<IpcInvoker>().mockResolvedValue({});
    const client = createPlaybackClient(invoker as unknown as IpcInvoker);

    await client.getQueue('local');
    expect(invoker).toHaveBeenCalledWith('playback_get_queue', { sourceId: 'local' });

    await client.enqueuePriority({ trackId: 'mtrk-1' });
    expect(invoker).toHaveBeenCalledWith('playback_enqueue_priority', {
      input: { trackId: 'mtrk-1' },
    });

    await client.enqueueRegular({ trackId: 'mtrk-2', sourceId: 'local' });
    expect(invoker).toHaveBeenCalledWith('playback_enqueue_regular', {
      input: { trackId: 'mtrk-2', sourceId: 'local' },
    });

    await client.reorderQueue('regular', ['mqi-2', 'mqi-1'], 'local');
    expect(invoker).toHaveBeenCalledWith('playback_reorder_queue', {
      sourceId: 'local',
      lane: 'regular',
      orderedItemIds: ['mqi-2', 'mqi-1'],
    });

    await client.setShuffle(true, 'local');
    expect(invoker).toHaveBeenCalledWith('playback_set_shuffle', {
      sourceId: 'local',
      enabled: true,
    });

    await client.setRepeat('one', 'local');
    expect(invoker).toHaveBeenCalledWith('playback_set_repeat', {
      sourceId: 'local',
      repeatMode: 'one',
    });

    await client.previous(3000, 'local');
    expect(invoker).toHaveBeenCalledWith('playback_previous', {
      sourceId: 'local',
      currentPositionMs: 3000,
    });

    await client.restoreSession();
    expect(invoker).toHaveBeenCalledWith('playback_restore_session', { sourceId: null });

    await client.getTrackStats('mtrk-1');
    expect(invoker).toHaveBeenCalledWith('playback_get_track_stats', { trackId: 'mtrk-1' });
  });
});
