import type {
  ArtistArtworkSearchResult,
  ArtistArtworkUpdateResult,
  ArtworkCacheStats,
  ArtworkClearResult,
  BackfillArtworkSummary,
  EntityId,
  PlaylistArtworkUpdateResult,
  ResolvedArtwork,
  TrackMetadataEditResult,
  TrackMetadataView,
  UpdateTrackMetadataInput,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export const ARTWORK_PROTOCOL_SCHEME = 'orbit-artwork';
export const ARTWORK_CACHE_MAX_BYTES = 250 * 1024 * 1024;

export function isWindowsPlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /win/i.test(platform);
}

/**
 * Builds the platform-appropriate custom-protocol URL matching Rust's
 * `build_protocol_url`. Tauri 2 on Windows (WebView2) and Android uses
 * `http://<scheme>.localhost/<key>`, while macOS/Linux use `<scheme>://localhost/<key>`.
 */
export function buildArtworkProtocolUrl(cacheKey: string, isWindows = isWindowsPlatform()): string {
  return isWindows
    ? `http://${ARTWORK_PROTOCOL_SCHEME}.localhost/${cacheKey}`
    : `${ARTWORK_PROTOCOL_SCHEME}://localhost/${cacheKey}`;
}

export interface MediaClient {
  getTrackMetadata(trackId: EntityId): Promise<TrackMetadataView>;
  extractTrackMetadata(trackId: EntityId, persistRefresh?: boolean): Promise<TrackMetadataView>;
  updateTrackMetadata(input: UpdateTrackMetadataInput): Promise<TrackMetadataEditResult>;
  resolveTrackArtwork(trackId: EntityId): Promise<ResolvedArtwork>;
  refreshTrackArtwork(trackId: EntityId): Promise<ResolvedArtwork>;
  getArtworkCacheStats(): Promise<ArtworkCacheStats>;
  clearArtworkCache(): Promise<ArtworkClearResult>;
  backfillMissingArtwork(): Promise<BackfillArtworkSummary>;
  setArtistArtworkBase64(
    artistId: EntityId,
    imageBase64: string,
  ): Promise<ArtistArtworkUpdateResult>;
  searchArtistArtwork(query: string): Promise<ArtistArtworkSearchResult[]>;
  fetchArtistArtworkPreview(imageUrl: string): Promise<string>;
  importArtistArtworkUrl(input: {
    artistId: EntityId;
    imageUrl: string;
    attribution?: string | null;
    sourceUrl?: string | null;
  }): Promise<ArtistArtworkUpdateResult>;
  clearArtistArtwork(artistId: EntityId): Promise<ArtistArtworkUpdateResult>;
  setPlaylistArtworkBase64(
    playlistId: EntityId,
    imageBase64: string,
  ): Promise<PlaylistArtworkUpdateResult>;
  clearPlaylistArtwork(playlistId: EntityId): Promise<PlaylistArtworkUpdateResult>;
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
    backfillMissingArtwork: () =>
      call<BackfillArtworkSummary>(invoker, 'media_backfill_missing_artwork'),
    setArtistArtworkBase64: (artistId: EntityId, imageBase64: string) =>
      call<ArtistArtworkUpdateResult>(invoker, 'media_set_artist_artwork_base64', {
        artistId,
        imageBase64,
      }),
    searchArtistArtwork: (query: string) =>
      call<ArtistArtworkSearchResult[]>(invoker, 'media_search_artist_artwork', { query }),
    fetchArtistArtworkPreview: (imageUrl: string) =>
      call<string>(invoker, 'media_fetch_artist_artwork_preview', { imageUrl }),
    importArtistArtworkUrl: (input) =>
      call<ArtistArtworkUpdateResult>(invoker, 'media_import_artist_artwork_url', {
        artistId: input.artistId,
        imageUrl: input.imageUrl,
        attribution: input.attribution ?? null,
        sourceUrl: input.sourceUrl ?? null,
      }),
    clearArtistArtwork: (artistId: EntityId) =>
      call<ArtistArtworkUpdateResult>(invoker, 'media_clear_artist_artwork', { artistId }),
    setPlaylistArtworkBase64: (playlistId: EntityId, imageBase64: string) =>
      call<PlaylistArtworkUpdateResult>(invoker, 'media_set_playlist_artwork_base64', {
        playlistId,
        imageBase64,
      }),
    clearPlaylistArtwork: (playlistId: EntityId) =>
      call<PlaylistArtworkUpdateResult>(invoker, 'media_clear_playlist_artwork', { playlistId }),
  };
}
