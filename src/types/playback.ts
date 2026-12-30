import type { AudioEngineSnapshot } from './audio.ts';
import type { EntityId, IsoTimestamp } from './common.ts';

export type QueueLane = 'priority' | 'regular';

export type RepeatMode = 'off' | 'one' | 'all';

export type PlaybackItemAvailability =
  | 'ready'
  | 'unavailable'
  | 'missing'
  | 'unsupported'
  | 'corrupted';

export type PlaybackEndedReason = 'natural' | 'skipped' | 'stopped' | 'switched' | 'error';

export interface QueueItem {
  id: EntityId;
  sourceId: EntityId;
  lane: QueueLane;
  trackId: EntityId | null;
  originalPosition: number;
  shufflePosition: number | null;
  cycleGeneration: number;
  playedInCycle: boolean;
  snapshotTitle: string;
  snapshotArtist: string;
  snapshotDurationMs: number | null;
  filePathSnapshot: string | null;
  availability: PlaybackItemAvailability;
  addedAt: IsoTimestamp;
}

export interface QueueSessionSnapshot {
  sourceId: EntityId;
  currentQueueItemId: EntityId | null;
  currentTrackId: EntityId | null;
  currentSnapshotTitle: string | null;
  currentSnapshotArtist: string;
  currentSnapshotDurationMs: number | null;
  positionMs: number;
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
  cycleGeneration: number;
  historyPointerId: EntityId | null;
  priorityItems: QueueItem[];
  regularItems: QueueItem[];
  updatedAt: IsoTimestamp;
}

export interface EnqueueTrackInput {
  sourceId?: EntityId;
  trackId: EntityId;
}

export interface NavigationHistoryEntry {
  id: EntityId;
  sourceId: EntityId;
  seq: number;
  trackId: EntityId | null;
  queueItemId: EntityId | null;
  snapshotTitle: string;
  snapshotArtist: string;
  snapshotDurationMs: number | null;
  filePathSnapshot: string | null;
  availability: PlaybackItemAvailability;
  recordedAt: IsoTimestamp;
}

export interface PlaybackHistoryEntry {
  id: EntityId;
  sourceId: EntityId;
  playbackInstanceId: string;
  trackId: EntityId | null;
  snapshotTitle: string;
  snapshotArtist: string;
  snapshotDurationMs: number | null;
  startedAt: IsoTimestamp;
  playedMs: number;
  countedPlay: boolean;
  endedReason: PlaybackEndedReason | null;
}

export interface RecentlyPlayedEntry {
  sourceId: EntityId;
  trackId: EntityId;
  snapshotTitle: string;
  snapshotArtist: string;
  snapshotDurationMs: number | null;
  lastPlayedAt: IsoTimestamp;
  seq: number;
}

export interface TrackPlayStatistics {
  trackId: EntityId;
  playCount: number;
  totalPlayedMs: number;
  lastCountedAt: IsoTimestamp | null;
  updatedAt: IsoTimestamp;
}

export interface PlaybackTransitionResult {
  action: string;
  queue: QueueSessionSnapshot;
  audio: AudioEngineSnapshot | null;
  skippedUnavailableCount: number;
  notification: string | null;
}

export interface PlaybackCoordinatorSnapshot {
  queue: QueueSessionSnapshot;
  audio: AudioEngineSnapshot;
  playbackInstanceId: string | null;
  accumulatedPlayMs: number;
  playCountedForInstance: boolean;
  restoredPaused: boolean;
}

export interface SelectTrackInput {
  sourceId?: EntityId;
  trackId: EntityId;
  queueItemId?: EntityId | null;
  filePath?: string | null;
  startPlaying?: boolean;
}

export interface SetSourceVolumeInput {
  sourceId: EntityId;
  volume: number;
  muted?: boolean;
}

export interface SourceSwitchResult {
  previousSourceId: EntityId;
  activeSourceId: EntityId;
  pausedPrevious: boolean;
  volume: number;
  muted: boolean;
  snapshot: PlaybackCoordinatorSnapshot;
}
