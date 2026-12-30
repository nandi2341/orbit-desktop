import type {
  ArtworkCacheStats,
  ArtworkClearResult,
  EntityId,
  ResolvedArtwork,
  TrackMetadataEditResult,
  TrackMetadataView,
  UpdateTrackMetadataInput,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export const ARTWORK_PROTOCOL_SCHEME = 'orbit-artwork';
export const ARTWORK_CACHE_MAX_BYTES = 250 * 1024 * 1024;

export interface MediaClient {
  getTrackMetadata(trackId: EntityId): Promise<TrackMetadataView>;
  extractTrackMetadata(trackId: EntityId, persistRefresh?: boolean): Promise<TrackMetadataView>;
  updateTrackMetadata(input: UpdateTrackMetadataInput): Promise<TrackMetadataEditResult>;
  resolveTrackArtwork(trackId: EntityId): Promise<ResolvedArtwork>;
  refreshTrackArtwork(trackId: EntityId): Promise<ResolvedArtwork>;
  getArtworkCacheStats(): Promise<ArtworkCacheStats>;
  clearArtworkCache(): Promise<ArtworkClearResult>;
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

export function createMediaClient(
  invoker: IpcInvoker = createTauriInvoker(),
): MediaClient {
  return {
    getTrackMetadata: (trackId: EntityId) =>
      call<TrackMetadataView>(invoker, 'media_get_track_metadata', { trackId }),
    extractTrackMetadata: (trackId: EntityId, persistRefresh = false) =>
      call<TrackMetadataView>(invoker, 'media_extract_track_metadata', {
        trackId,
        persistRefresh,
      }),
    updateTrackMetadata: (input: UpdateTrackMetadataInput) =>
      call<TrackMetadataEditResult>(invoker, 'media_update_track_metadata', { input }),
    resolveTrackArtwork: (trackId: EntityId) =>
      call<ResolvedArtwork>(invoker, 'media_resolve_track_artwork', { trackId }),
    refreshTrackArtwork: (trackId: EntityId) =>
      call<ResolvedArtwork>(invoker, 'media_refresh_track_artwork', { trackId }),
    getArtworkCacheStats: () =>
      call<ArtworkCacheStats>(invoker, 'media_get_artwork_cache_stats'),
    clearArtworkCache: () =>
      call<ArtworkClearResult>(invoker, 'media_clear_artwork_cache'),
  };
}
