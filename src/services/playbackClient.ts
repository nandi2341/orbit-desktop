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
  TrackPlayStatistics,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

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
  };
}
