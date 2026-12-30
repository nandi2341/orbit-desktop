import { describe, expect, it, vi } from 'vitest';
import {
  createPlaybackClient,
  PLAYBACK_STATE_EVENT,
  type IpcInvoker,
} from '../src/services/index.ts';

describe('M.4/M.7 playback queue, history, statistics, and runtime IPC client', () => {
  it('dispatches exact typed Tauri IPC commands and parameters', async () => {
    const invoker = vi.fn<IpcInvoker>().mockResolvedValue({});
    const client = createPlaybackClient(invoker as unknown as IpcInvoker);

    expect(PLAYBACK_STATE_EVENT).toBe('orbit://playback-state');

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

    await client.moveQueueItem('mqi-2', 'priority', 0, 'local');
    expect(invoker).toHaveBeenCalledWith('playback_move_queue_item', {
      sourceId: 'local',
      queueItemId: 'mqi-2',
      targetLane: 'priority',
      targetIndex: 0,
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

    await client.getState('local');
    expect(invoker).toHaveBeenCalledWith('playback_get_state', { sourceId: 'local' });

    await client.selectTrack({
      sourceId: 'local',
      trackId: 'mtrk-1',
      filePath: 'C:\\Music\\a.flac',
      startPlaying: true,
    });
    expect(invoker).toHaveBeenCalledWith('playback_select_track', {
      input: {
        sourceId: 'local',
        trackId: 'mtrk-1',
        filePath: 'C:\\Music\\a.flac',
        startPlaying: true,
      },
    });

    await client.play('local');
    expect(invoker).toHaveBeenCalledWith('playback_play', { sourceId: 'local' });

    await client.pause('local');
    expect(invoker).toHaveBeenCalledWith('playback_pause', { sourceId: 'local' });

    await client.stop('local');
    expect(invoker).toHaveBeenCalledWith('playback_stop', { sourceId: 'local' });

    await client.seek(12_500, 'local');
    expect(invoker).toHaveBeenCalledWith('playback_seek', {
      sourceId: 'local',
      positionMs: 12_500,
    });

    await client.switchSource('spotify');
    expect(invoker).toHaveBeenCalledWith('playback_switch_source', { sourceId: 'spotify' });

    await client.setSourceVolume({ sourceId: 'spotify', volume: 35, muted: false });
    expect(invoker).toHaveBeenCalledWith('playback_set_source_volume', {
      input: { sourceId: 'spotify', volume: 35, muted: false },
    });
  });
});
