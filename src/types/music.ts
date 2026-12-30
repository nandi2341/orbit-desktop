import type { EntityId, EntityTimestamps, IsoTimestamp } from './common.ts';

export type MusicSourceType = 'local' | 'youtube_music' | 'spotify' | 'windows_media';

export type MusicSourceStatus =
  | 'ready'
  | 'connected'
  | 'disconnected'
  | 'unavailable'
  | 'error';

export type MusicEcoMode = 'auto' | 'manual_on' | 'manual_off';

export type MusicLayoutMode = 'list' | 'grid';

export type MusicFolderAvailability = 'ready' | 'unavailable' | 'missing';

export type MusicAlbumGroupingSource = 'metadata' | 'folder';

export type MusicFormatStatus = 'supported' | 'unsupported';

export type MusicFileStatus =
  | 'ready'
  | 'scanning'
  | 'unsupported'
  | 'missing'
  | 'unavailable'
  | 'corrupted';

export type MusicMetadataSource = 'embedded' | 'manual' | 'external';

export type MusicPlaylistEntryAvailability = 'ready' | 'unavailable' | 'missing';

export type MusicViewKey =
  | 'home'
  | 'library'
  | 'albums'
  | 'artists'
  | 'playlists'
  | 'queue'
  | 'lyrics'
  | 'sources';

export type MusicSortDirection = 'asc' | 'desc';

export type MusicTrackSortBy =
  | 'title'
  | 'artist'
  | 'album'
  | 'duration'
  | 'year'
  | 'created_at';

export type MusicArtworkSourceKind = 'track' | 'album' | 'source' | 'playlist';

export type MusicArtworkMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface MusicSourceRecord extends EntityTimestamps {
  id: EntityId;
  sourceType: MusicSourceType;
  displayName: string;
  enabled: boolean;
  status: MusicSourceStatus;
  lastError: string | null;
  volume: number;
  muted: boolean;
}

export interface UpdateMusicSourcePreferenceInput {
  volume?: number;
  muted?: boolean;
}

export interface MusicSettings {
  activeSourceId: EntityId;
  ecoMode: MusicEcoMode;
  crossfadeEnabled: boolean;
  crossfadeDurationMs: number;
  watcherEnabled: boolean;
  windowsMediaEnabled: boolean;
  outputDeviceId: string | null;
  libraryViewMode: MusicLayoutMode;
  updatedAt: IsoTimestamp;
}

export interface UpdateMusicSettingsInput {
  activeSourceId?: EntityId;
  ecoMode?: MusicEcoMode;
  crossfadeEnabled?: boolean;
  crossfadeDurationMs?: number;
  watcherEnabled?: boolean;
  windowsMediaEnabled?: boolean;
  outputDeviceId?: string | null;
  libraryViewMode?: MusicLayoutMode;
}

export interface MusicViewPreference {
  viewKey: MusicViewKey;
  sortBy: string;
  sortDir: MusicSortDirection;
  layoutMode: MusicLayoutMode;
  updatedAt: IsoTimestamp;
}

export interface UpsertMusicViewPreferenceInput {
  viewKey: MusicViewKey;
  sortBy: string;
  sortDir: MusicSortDirection;
  layoutMode: MusicLayoutMode;
}

export interface MusicFolder extends EntityTimestamps {
  id: EntityId;
  path: string;
  label: string;
  enabled: boolean;
  availability: MusicFolderAvailability;
  lastScannedAt: IsoTimestamp | null;
  trackCount: number;
}

export interface RegisterMusicFolderInput {
  path: string;
  label?: string;
  enabled?: boolean;
}

export interface UpdateMusicFolderInput {
  label?: string;
  enabled?: boolean;
  availability?: MusicFolderAvailability;
  lastScannedAt?: IsoTimestamp | null;
}

export interface RemoveMusicFolderSummary {
  removedFolderId: EntityId;
  affectedTrackCount: number;
  updatedPlaylistEntryCount: number;
}

export interface MusicArtistSummary extends EntityTimestamps {
  id: EntityId;
  name: string;
  artworkCacheKey: string | null;
  artworkSource?: 'manual' | 'online' | 'auto' | null;
  artworkAttribution?: string | null;
  artworkSourceUrl?: string | null;
  trackCount: number;
  albumCount: number;
}

export interface MusicAlbumSummary extends EntityTimestamps {
  id: EntityId;
  title: string;
  artistId: EntityId | null;
  albumArtist: string | null;
  year: number | null;
  groupingSource: MusicAlbumGroupingSource;
  artworkCacheKey: string | null;
  trackCount: number;
}

export interface MusicBrowseQuery {
  search?: string;
  artistId?: EntityId;
  limit?: number;
  offset?: number;
}

export interface MusicTrackMetadataField {
  trackId: EntityId;
  fieldName: string;
  source: MusicMetadataSource;
  valueText: string | null;
  synced: boolean;
  updatedAt: IsoTimestamp;
}

export interface MusicMetadataFieldInput {
  fieldName: string;
  source: MusicMetadataSource;
  valueText: string | null;
  synced?: boolean;
}

export interface MusicFileAsset extends EntityTimestamps {
  id: EntityId;
  trackId: EntityId;
  folderId: EntityId | null;
  filePath: string;
  fileSizeBytes: number;
  modifiedAtMs: number | null;
  contentHashSha256: string | null;
  formatContainer: string | null;
  codec: string | null;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  isPrimary: boolean;
  status: MusicFileStatus;
  lastVerifiedAt: IsoTimestamp | null;
}

export interface CreateMusicFileAssetInput {
  folderId?: EntityId;
  filePath: string;
  fileSizeBytes?: number;
  modifiedAtMs?: number;
  contentHashSha256?: string;
  formatContainer?: string;
  codec?: string;
  bitrateKbps?: number;
  sampleRateHz?: number;
  channels?: number;
  isPrimary?: boolean;
  status?: MusicFileStatus;
}

export interface MusicTrack extends EntityTimestamps {
  id: EntityId;
  sourceId: EntityId;
  folderId: EntityId | null;
  title: string;
  artistId: EntityId | null;
  artistName: string;
  albumId: EntityId | null;
  albumTitle: string;
  albumArtist: string | null;
  genre: string | null;
  trackNumber: number | null;
  discNumber: number | null;
  year: number | null;
  durationMs: number | null;
  formatContainer: string | null;
  codec: string | null;
  formatStatus: MusicFormatStatus;
  fileStatus: MusicFileStatus;
  inLibrary: boolean;
  isFavorite: boolean;
  artworkCacheKey: string | null;
  lastError: string | null;
}

export interface MusicTrackDetail extends MusicTrack {
  assets: MusicFileAsset[];
  metadataFields: MusicTrackMetadataField[];
}

export interface CreateMusicTrackInput {
  sourceId?: EntityId;
  folderId?: EntityId;
  title: string;
  artistName?: string;
  albumTitle?: string;
  albumArtist?: string;
  albumGroupingSource?: MusicAlbumGroupingSource;
  albumFolderKey?: string;
  genre?: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  durationMs?: number;
  formatContainer?: string;
  codec?: string;
  formatStatus?: MusicFormatStatus;
  fileStatus?: MusicFileStatus;
  inLibrary?: boolean;
  artworkCacheKey?: string;
  lastError?: string;
  primaryAsset?: CreateMusicFileAssetInput;
  metadataFields?: MusicMetadataFieldInput[];
}

export interface UpdateMusicTrackInput {
  title?: string;
  artistName?: string;
  albumTitle?: string;
  albumArtist?: string | null;
  genre?: string | null;
  trackNumber?: number | null;
  discNumber?: number | null;
  year?: number | null;
  durationMs?: number | null;
  formatContainer?: string | null;
  codec?: string | null;
  formatStatus?: MusicFormatStatus;
  fileStatus?: MusicFileStatus;
  inLibrary?: boolean;
  artworkCacheKey?: string | null;
  lastError?: string | null;
  metadataFields?: MusicMetadataFieldInput[];
}

export interface MusicTrackFilter {
  sourceId?: EntityId;
  folderId?: EntityId | null;
  artistId?: EntityId;
  albumId?: EntityId;
  favorite?: boolean;
  inLibrary?: boolean;
  fileStatus?: MusicFileStatus;
  formatStatus?: MusicFormatStatus;
  sortBy?: MusicTrackSortBy;
  sortDir?: MusicSortDirection;
  limit?: number;
  offset?: number;
}

export interface MusicPage<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface MusicPlaylistSummary extends EntityTimestamps {
  id: EntityId;
  name: string;
  description: string;
  customArtworkCacheKey: string | null;
  entryCount: number;
}

export interface MusicPlaylistEntry {
  id: EntityId;
  playlistId: EntityId;
  trackId: EntityId | null;
  position: number;
  snapshotTitle: string;
  snapshotArtist: string;
  snapshotDurationMs: number | null;
  availability: MusicPlaylistEntryAvailability;
  addedAt: IsoTimestamp;
}

export interface MusicPlaylistDetail extends MusicPlaylistSummary {
  entries: MusicPlaylistEntry[];
}

export interface CreateMusicPlaylistInput {
  name: string;
  description?: string;
  customArtworkCacheKey?: string;
}

export interface UpdateMusicPlaylistInput {
  name?: string;
  description?: string;
  customArtworkCacheKey?: string | null;
}

export interface AddMusicPlaylistEntryInput {
  playlistId: EntityId;
  trackId: EntityId;
}

export interface MusicArtworkCacheEntry {
  cacheKey: string;
  relativePath: string;
  mimeType: MusicArtworkMimeType;
  byteSize: number;
  widthPx: number | null;
  heightPx: number | null;
  sourceKind: MusicArtworkSourceKind;
  lastAccessedAt: IsoTimestamp;
  createdAt: IsoTimestamp;
}

export interface UpsertMusicArtworkCacheInput {
  cacheKey: string;
  relativePath: string;
  mimeType: MusicArtworkMimeType;
  byteSize: number;
  widthPx?: number;
  heightPx?: number;
  sourceKind: MusicArtworkSourceKind;
}

export interface MusicSearchResults {
  query: string;
  usedFts: boolean;
  tracks: MusicTrack[];
  albums: MusicAlbumSummary[];
  artists: MusicArtistSummary[];
  playlists: MusicPlaylistSummary[];
}
