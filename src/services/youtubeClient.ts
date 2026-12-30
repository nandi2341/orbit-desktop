import type {
  ExternalTrackRecord,
  MusicPlaylistEntry,
  PlaybackTransitionResult,
  QueueItem,
  RecentYouTubeAlbumSummary,
  RecentYouTubeArtistSummary,
  StreamCacheStats,
  UpsertYouTubeTrackInput,
  YouTubeAddToPlaylistInput,
  YouTubeAlbumDetail,
  YouTubeArtistDetail,
  YouTubeEnqueueInput,
  YouTubePlayInput,
  YouTubeTrackBrowseIds,
  YouTubeTrackMetadata,
  YtdlpStatus,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

/**
 * Typed Tauri IPC client wrapping all 12 Phase 1 YouTube Music backend commands.
 */
export interface YouTubeClient {
  getYtdlpStatus(): Promise<YtdlpStatus>;
  setYtdlpCustomPath(path: string | null): Promise<YtdlpStatus>;
  searchSongs(query: string, limit?: number): Promise<YouTubeTrackMetadata[]>;
  cancelSearch(): Promise<boolean>;
  getCacheStats(): Promise<StreamCacheStats>;
  clearCache(): Promise<StreamCacheStats>;
  upsertTrack(input: UpsertYouTubeTrackInput): Promise<ExternalTrackRecord>;
  ensureArtwork(trackId: string): Promise<string | null>;
  getAlbumDetail(browseId: string): Promise<YouTubeAlbumDetail>;
  getArtistDetail(browseId: string): Promise<YouTubeArtistDetail>;
  getTrackBrowseIds(videoId: string): Promise<YouTubeTrackBrowseIds | null>;
  resolveTrackBrowseIds(
    videoId: string,
    title: string,
    artist: string,
  ): Promise<YouTubeTrackBrowseIds | null>;
  listRecentAlbums(limit?: number): Promise<RecentYouTubeAlbumSummary[]>;
  listRecentArtists(limit?: number): Promise<RecentYouTubeArtistSummary[]>;
  listSavedTracks(limit?: number, offset?: number): Promise<ExternalTrackRecord[]>;
  getExternalTrack(trackId: string): Promise<ExternalTrackRecord | null>;
  playTrack(input: YouTubePlayInput): Promise<PlaybackTransitionResult>;
  enqueueTrack(input: YouTubeEnqueueInput): Promise<QueueItem>;
  addToPlaylist(input: YouTubeAddToPlaylistInput): Promise<MusicPlaylistEntry>;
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

export function createYouTubeClient(invoker: IpcInvoker = createTauriInvoker()): YouTubeClient {
  return {
    getYtdlpStatus: () => call<YtdlpStatus>(invoker, 'youtube_get_ytdlp_status'),
    setYtdlpCustomPath: (path: string | null) =>
      call<YtdlpStatus>(invoker, 'youtube_set_ytdlp_custom_path', { path }),
    searchSongs: (query: string, limit = 20) =>
      call<YouTubeTrackMetadata[]>(invoker, 'youtube_search_songs', { query, limit }),
    cancelSearch: () => call<boolean>(invoker, 'youtube_cancel_search'),
    getCacheStats: () => call<StreamCacheStats>(invoker, 'youtube_get_cache_stats'),
    clearCache: () => call<StreamCacheStats>(invoker, 'youtube_clear_cache'),
    upsertTrack: (input: UpsertYouTubeTrackInput) =>
      call<ExternalTrackRecord>(invoker, 'youtube_upsert_track', { input }),
    ensureArtwork: (trackId: string) =>
      call<string | null>(invoker, 'youtube_ensure_artwork', { trackId }),
    getAlbumDetail: (browseId: string) =>
      call<YouTubeAlbumDetail>(invoker, 'youtube_get_album_detail', { browseId }),
    getArtistDetail: (browseId: string) =>
      call<YouTubeArtistDetail>(invoker, 'youtube_get_artist_detail', { browseId }),
    getTrackBrowseIds: (videoId: string) =>
      call<YouTubeTrackBrowseIds | null>(invoker, 'youtube_get_track_browse_ids', { videoId }),
    resolveTrackBrowseIds: (videoId: string, title: string, artist: string) =>
      call<YouTubeTrackBrowseIds | null>(invoker, 'youtube_resolve_track_browse_ids', {
        videoId,
        title,
        artist,
      }),
    listRecentAlbums: (limit = 20) =>
      call<RecentYouTubeAlbumSummary[]>(invoker, 'youtube_list_recent_albums', { limit }),
    listRecentArtists: (limit = 20) =>
      call<RecentYouTubeArtistSummary[]>(invoker, 'youtube_list_recent_artists', { limit }),
    listSavedTracks: (limit = 50, offset = 0) =>
      call<ExternalTrackRecord[]>(invoker, 'youtube_list_saved_tracks', { limit, offset }),
    getExternalTrack: (trackId: string) =>
      call<ExternalTrackRecord | null>(invoker, 'youtube_get_external_track', { trackId }),
    playTrack: (input: YouTubePlayInput) =>
      call<PlaybackTransitionResult>(invoker, 'youtube_play_track', { input }),
    enqueueTrack: (input: YouTubeEnqueueInput) =>
      call<QueueItem>(invoker, 'youtube_enqueue_track', { input }),
    addToPlaylist: (input: YouTubeAddToPlaylistInput) =>
      call<MusicPlaylistEntry>(invoker, 'youtube_add_to_playlist', { input }),
  };
}
