import type { EntityId } from './common.ts';
import type {
  MusicArtworkMimeType,
  MusicFileStatus,
  MusicFormatStatus,
  MusicTrackDetail,
  MusicTrackMetadataField,
} from './music.ts';

export type MetadataEditMode = 'database_only' | 'embedded_and_database';

export interface ExtractedTrackMetadata {
  trackId: EntityId | null;
  title: string | null;
  artistName: string | null;
  albumTitle: string | null;
  albumArtist: string | null;
  genre: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  comment: string | null;
  durationMs: number | null;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  formatContainer: string | null;
  codec: string | null;
  hasEmbeddedArtwork: boolean;
  formatStatus: MusicFormatStatus;
  fileStatus: MusicFileStatus;
  unavailableFields: string[];
  extractionError: string | null;
}

export interface TrackMetadataPatch {
  title?: string;
  artistName?: string | null;
  albumTitle?: string | null;
  albumArtist?: string | null;
  genre?: string | null;
  trackNumber?: number | null;
  discNumber?: number | null;
  year?: number | null;
  comment?: string | null;
}

export interface UpdateTrackMetadataInput {
  trackId: EntityId;
  mode: MetadataEditMode;
  patch: TrackMetadataPatch;
}

export interface TrackMetadataView {
  track: MusicTrackDetail;
  metadataFields: MusicTrackMetadataField[];
  unsyncedFields: string[];
  extracted: ExtractedTrackMetadata | null;
}

export interface TrackMetadataEditResult {
  track: MusicTrackDetail;
  modeApplied: MetadataEditMode;
  embeddedWritten: boolean;
  unsyncedFields: string[];
  updatedFields: string[];
  warning: string | null;
}

export type ArtworkOrigin = 'track' | 'album' | 'source' | 'placeholder';

export interface ResolvedArtwork {
  trackId: EntityId;
  origin: ArtworkOrigin;
  cacheKey: string | null;
  protocolUrl: string | null;
  mimeType: MusicArtworkMimeType | null;
  byteSize: number | null;
  widthPx: number | null;
  heightPx: number | null;
  isPlaceholder: boolean;
}

export interface ArtworkCacheStats {
  entryCount: number;
  totalBytes: number;
  maxBytes: number;
  maxConcurrentJobs: number;
  activeJobs: number;
  missingFileCount: number;
}

export interface ArtworkClearResult {
  removedEntries: number;
  removedFiles: number;
  freedBytes: number;
}

export interface BackfillArtworkSummary {
  checkedCount: number;
  extractedCount: number;
  backfilledAlbumCount: number;
  skippedCount: number;
  failedCount: number;
}

export interface ArtistArtworkUpdateResult {
  artistId: EntityId;
  cacheKey: string | null;
  protocolUrl: string | null;
  artworkSource: 'manual' | 'online' | 'auto' | null;
  artworkAttribution: string | null;
  artworkSourceUrl: string | null;
}

export interface PlaylistArtworkUpdateResult {
  playlistId: EntityId;
  cacheKey: string | null;
  protocolUrl: string | null;
}

export interface ArtistArtworkSearchResult {
  title: string;
  previewUrl: string;
  downloadUrl: string;
  sourceName: string;
  sourceUrl: string | null;
  attribution: string | null;
  license: string | null;
  widthPx: number | null;
  heightPx: number | null;
}
