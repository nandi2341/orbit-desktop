import type { EntityId, IsoTimestamp } from './common.ts';
import type { MusicFileStatus, MusicFormatStatus } from './music.ts';

export type ScanMode = 'initial' | 'incremental' | 'full';

export type ScanJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'cancelled'
  | 'failed'
  | 'interrupted';

export interface ScanErrorEntry {
  path: string | null;
  code: string;
  message: string;
}

export interface ScanJobSnapshot {
  id: EntityId;
  folderId: EntityId | null;
  scanMode: ScanMode;
  status: ScanJobStatus;
  discoveredCount: number;
  indexedCount: number;
  skippedCount: number;
  failedCount: number;
  currentPath: string | null;
  errors: ScanErrorEntry[];
  startedAt: IsoTimestamp;
  finishedAt: IsoTimestamp | null;
  updatedAt: IsoTimestamp;
}

export type DuplicateMatchKind = 'exact_bytes' | 'metadata_candidate';

export interface DuplicateGroupAsset {
  assetId: EntityId;
  trackId: EntityId;
  filePath: string;
  fileSizeBytes: number;
  status: MusicFileStatus;
  isPrimary: boolean;
  title: string;
  artistName: string;
}

export interface DuplicateGroup {
  id: EntityId;
  matchKind: DuplicateMatchKind;
  groupKey: string;
  primaryAssetId: EntityId | null;
  assets: DuplicateGroupAsset[];
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface FileAvailabilityInfo {
  assetId: EntityId;
  trackId: EntityId;
  folderId: EntityId | null;
  filePath: string;
  status: MusicFileStatus;
  formatStatus: MusicFormatStatus;
  lastVerifiedAt: IsoTimestamp | null;
}

export interface AvailabilityRefreshSummary {
  checkedCount: number;
  readyCount: number;
  recoveredCount: number;
  missingCount: number;
  unavailableCount: number;
}

export interface WatcherStatus {
  enabled: boolean;
  running: boolean;
  watchedFolders: number;
  lastError: string | null;
}
