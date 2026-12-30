import type {
  EnqueueTrackInput,
  EntityId,
  NavigationHistoryEntry,
  PlaybackCoordinatorSnapshot,
  PlaybackHistoryEntry,
  PlaybackTransitionResult,
  QueueItem,
  QueueLane,
  QueueSessionSnapshot,
  RecentlyPlayedEntry,
  RepeatMode,
  SelectTrackInput,
  SetSourceVolumeInput,
  SourceSwitchResult,
  TrackPlayStatistics,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export const PLAYBACK_STATE_EVENT = 'orbit://playback-state';

export interface PlaybackClient {
  getQueue(sourceId?: EntityId): Promise<QueueSessionSnapshot>;
  enqueueRegular(input: EnqueueTrackInput): Promise<QueueItem>;
  enqueuePriority(input: EnqueueTrackInput): Promise<QueueItem>;
  removeQueueItem(queueItemId: EntityId, sourceId?: EntityId): Promise<QueueSessionSnapshot>;
  reorderQueue(
    lane: QueueLane,
    orderedItemIds: readonly EntityId[],
    sourceId?: EntityId,
  ): Promise<QueueSessionSnapshot>;
  moveQueueItem(
    queueItemId: EntityId,
    targetLane: QueueLane,
    targetIndex: number,
    sourceId?: EntityId,
  ): Promise<QueueSessionSnapshot>;
  clearQueue(lane?: QueueLane, sourceId?: EntityId): Promise<QueueSessionSnapshot>;
  setShuffle(enabled: boolean, sourceId?: EntityId): Promise<QueueSessionSnapshot>;
  setRepeat(repeatMode: RepeatMode, sourceId?: EntityId): Promise<QueueSessionSnapshot>;
  getNavigationHistory(sourceId?: EntityId): Promise<NavigationHistoryEntry[]>;
  getPlaybackHistory(sourceId?: EntityId, limit?: number): Promise<PlaybackHistoryEntry[]>;
  getRecentlyPlayed(sourceId?: EntityId, limit?: number): Promise<RecentlyPlayedEntry[]>;
  getTrackStats(trackId: EntityId): Promise<TrackPlayStatistics>;
  restoreSession(sourceId?: EntityId): Promise<PlaybackCoordinatorSnapshot>;
  next(sourceId?: EntityId): Promise<PlaybackTransitionResult>;
  previous(currentPositionMs: number, sourceId?: EntityId): Promise<PlaybackTransitionResult>;
  getState(sourceId?: EntityId): Promise<PlaybackCoordinatorSnapshot>;
  selectTrack(input: SelectTrackInput): Promise<PlaybackTransitionResult>;
  play(sourceId?: EntityId): Promise<PlaybackCoordinatorSnapshot>;
  pause(sourceId?: EntityId): Promise<PlaybackCoordinatorSnapshot>;
  stop(sourceId?: EntityId): Promise<PlaybackCoordinatorSnapshot>;
  seek(positionMs: number, sourceId?: EntityId): Promise<PlaybackCoordinatorSnapshot>;
  switchSource(sourceId: EntityId): Promise<SourceSwitchResult>;
  setSourceVolume(input: SetSourceVolumeInput): Promise<[number, boolean]>;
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

export function createPlaybackClient(
  invoker: IpcInvoker = createTauriInvoker(),
): PlaybackClient {
  return {
    getQueue: (sourceId?: EntityId) =>
      call<QueueSessionSnapshot>(invoker, 'playback_get_queue', { sourceId: sourceId ?? null }),
    enqueueRegular: (input: EnqueueTrackInput) =>
      call<QueueItem>(invoker, 'playback_enqueue_regular', { input }),
    enqueuePriority: (input: EnqueueTrackInput) =>
      call<QueueItem>(invoker, 'playback_enqueue_priority', { input }),
    removeQueueItem: (queueItemId: EntityId, sourceId?: EntityId) =>
      call<QueueSessionSnapshot>(invoker, 'playback_remove_queue_item', {
        sourceId: sourceId ?? null,
        queueItemId,
      }),
    reorderQueue: (lane: QueueLane, orderedItemIds: readonly EntityId[], sourceId?: EntityId) =>
      call<QueueSessionSnapshot>(invoker, 'playback_reorder_queue', {
        sourceId: sourceId ?? null,
        lane,
        orderedItemIds: [...orderedItemIds],
      }),
    moveQueueItem: (
      queueItemId: EntityId,
      targetLane: QueueLane,
      targetIndex: number,
      sourceId?: EntityId,
    ) =>
      call<QueueSessionSnapshot>(invoker, 'playback_move_queue_item', {
        sourceId: sourceId ?? null,
        queueItemId,
        targetLane,
        targetIndex: Math.max(0, Math.floor(targetIndex)),
      }),
    clearQueue: (lane?: QueueLane, sourceId?: EntityId) =>
      call<QueueSessionSnapshot>(invoker, 'playback_clear_queue', {
        sourceId: sourceId ?? null,
        lane: lane ?? null,
      }),
    setShuffle: (enabled: boolean, sourceId?: EntityId) =>
      call<QueueSessionSnapshot>(invoker, 'playback_set_shuffle', {
        sourceId: sourceId ?? null,
        enabled,
      }),
    setRepeat: (repeatMode: RepeatMode, sourceId?: EntityId) =>
      call<QueueSessionSnapshot>(invoker, 'playback_set_repeat', {
        sourceId: sourceId ?? null,
        repeatMode,
      }),
    getNavigationHistory: (sourceId?: EntityId) =>
      call<NavigationHistoryEntry[]>(invoker, 'playback_get_navigation_history', {
        sourceId: sourceId ?? null,
      }),
    getPlaybackHistory: (sourceId?: EntityId, limit?: number) =>
      call<PlaybackHistoryEntry[]>(invoker, 'playback_get_history', {
        sourceId: sourceId ?? null,
        limit: limit ?? null,
      }),
    getRecentlyPlayed: (sourceId?: EntityId, limit?: number) =>
      call<RecentlyPlayedEntry[]>(invoker, 'playback_get_recently_played', {
        sourceId: sourceId ?? null,
        limit: limit ?? null,
      }),
    getTrackStats: (trackId: EntityId) =>
      call<TrackPlayStatistics>(invoker, 'playback_get_track_stats', { trackId }),
    restoreSession: (sourceId?: EntityId) =>
      call<PlaybackCoordinatorSnapshot>(invoker, 'playback_restore_session', {
        sourceId: sourceId ?? null,
      }),
    next: (sourceId?: EntityId) =>
      call<PlaybackTransitionResult>(invoker, 'playback_next', { sourceId: sourceId ?? null }),
    previous: (currentPositionMs: number, sourceId?: EntityId) =>
      call<PlaybackTransitionResult>(invoker, 'playback_previous', {
        sourceId: sourceId ?? null,
        currentPositionMs,
      }),
    getState: (sourceId?: EntityId) =>
      call<PlaybackCoordinatorSnapshot>(invoker, 'playback_get_state', {
        sourceId: sourceId ?? null,
      }),
    selectTrack: (input: SelectTrackInput) =>
      call<PlaybackTransitionResult>(invoker, 'playback_select_track', { input }),
    play: (sourceId?: EntityId) =>
      call<PlaybackCoordinatorSnapshot>(invoker, 'playback_play', {
        sourceId: sourceId ?? null,
      }),
    pause: (sourceId?: EntityId) =>
      call<PlaybackCoordinatorSnapshot>(invoker, 'playback_pause', {
        sourceId: sourceId ?? null,
      }),
    stop: (sourceId?: EntityId) =>
      call<PlaybackCoordinatorSnapshot>(invoker, 'playback_stop', {
        sourceId: sourceId ?? null,
      }),
    seek: (positionMs: number, sourceId?: EntityId) =>
      call<PlaybackCoordinatorSnapshot>(invoker, 'playback_seek', {
        sourceId: sourceId ?? null,
        positionMs,
      }),
    switchSource: (sourceId: EntityId) =>
      call<SourceSwitchResult>(invoker, 'playback_switch_source', { sourceId }),
    setSourceVolume: (input: SetSourceVolumeInput) =>
      call<[number, boolean]>(invoker, 'playback_set_source_volume', { input }),
  };
}
