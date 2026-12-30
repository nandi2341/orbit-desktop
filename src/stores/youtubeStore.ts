import { create } from 'zustand';
import { getServices } from '../services/index.ts';
import {
  YOUTUBE_MUSIC_SOURCE_ID,
  type QueueLane,
  type RecentYouTubeAlbumSummary,
  type RecentYouTubeArtistSummary,
  type StreamCacheStats,
  type YouTubeAlbumDetail,
  type YouTubeArtistDetail,
  type YouTubeTrackMetadata,
  type YtdlpStatus,
} from '../types/index.ts';
import { useMusicLibraryStore } from './musicLibraryStore.ts';
import { usePlaybackStore } from './playbackStore.ts';

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '').trim();
    if (msg) return msg;
  }
  return fallback;
}

export interface YouTubeBrowseTarget {
  kind: 'album' | 'artist';
  browseId: string;
}

export interface YouTubeStoreState {
  ytdlpStatus: YtdlpStatus | null;
  checkingStatus: boolean;
  savingCustomPath: boolean;
  cacheStats: StreamCacheStats | null;
  clearingCache: boolean;
  searchQuery: string;
  searchResults: YouTubeTrackMetadata[];
  searching: boolean;
  searchError: string | null;
  loadingTrackVideoId: string | null;
  actionError: string | null;

  browseTarget: YouTubeBrowseTarget | null;
  browseHistory: YouTubeBrowseTarget[];
  albumDetail: YouTubeAlbumDetail | null;
  artistDetail: YouTubeArtistDetail | null;
  browseLoading: boolean;
  browseError: string | null;
  requestedSearchDraft: { query: string; nonce: number } | null;

  recentAlbums: RecentYouTubeAlbumSummary[];
  recentArtists: RecentYouTubeArtistSummary[];
  recentAlbumsLoading: boolean;
  recentArtistsLoading: boolean;
  recentError: string | null;

  refreshStatus: () => Promise<YtdlpStatus | null>;
  saveCustomPath: (path: string | null) => Promise<YtdlpStatus | null>;
  refreshCacheStats: () => Promise<StreamCacheStats | null>;
  clearCache: () => Promise<StreamCacheStats | null>;
  loadRecentAlbums: () => Promise<void>;
  loadRecentArtists: () => Promise<void>;
  searchSongs: (query: string, limit?: number) => Promise<void>;
  cancelSearch: () => void;
  clearSearch: () => void;
  requestYouTubeSearch: (query: string) => void;
  openAlbum: (browseId: string) => Promise<void>;
  openArtist: (browseId: string) => Promise<void>;
  goBackBrowse: () => void;
  closeBrowse: () => void;
  playTrack: (track: YouTubeTrackMetadata) => Promise<boolean>;
  enqueueTrack: (track: YouTubeTrackMetadata, lane: QueueLane) => Promise<boolean>;
  addToPlaylist: (playlistId: string, track: YouTubeTrackMetadata) => Promise<boolean>;
  clearActionError: () => void;
}

let searchSeq = 0;
let browseSeq = 0;

export const useYouTubeStore = create<YouTubeStoreState>((set, get) => ({
  ytdlpStatus: null,
  checkingStatus: false,
  savingCustomPath: false,
  cacheStats: null,
  clearingCache: false,
  searchQuery: '',
  searchResults: [],
  searching: false,
  searchError: null,
  loadingTrackVideoId: null,
  actionError: null,

  browseTarget: null,
  browseHistory: [],
  albumDetail: null,
  artistDetail: null,
  browseLoading: false,
  browseError: null,
  requestedSearchDraft: null,

  recentAlbums: [],
  recentArtists: [],
  recentAlbumsLoading: false,
  recentArtistsLoading: false,
  recentError: null,

  refreshStatus: async () => {
    set({ checkingStatus: true });
    try {
      const status = await getServices().youtube.getYtdlpStatus();
      set({ ytdlpStatus: status, checkingStatus: false });
      return status;
    } catch (err) {
      set({
        checkingStatus: false,
        actionError: errorMessage(err, 'Could not check yt-dlp availability.'),
      });
      return null;
    }
  },

  saveCustomPath: async (path) => {
    set({ savingCustomPath: true, actionError: null });
    try {
      const status = await getServices().youtube.setYtdlpCustomPath(path);
      set({ ytdlpStatus: status, savingCustomPath: false });
      return status;
    } catch (err) {
      set({
        savingCustomPath: false,
        actionError: errorMessage(err, 'Could not save custom yt-dlp path.'),
      });
      return null;
    }
  },

  refreshCacheStats: async () => {
    try {
      const stats = await getServices().youtube.getCacheStats();
      set({ cacheStats: stats });
      return stats;
    } catch {
      return null;
    }
  },

  clearCache: async () => {
    set({ clearingCache: true, actionError: null });
    try {
      const stats = await getServices().youtube.clearCache();
      set({ cacheStats: stats, clearingCache: false });
      return stats;
    } catch (err) {
      set({
        clearingCache: false,
        actionError: errorMessage(err, 'Could not clear stream cache.'),
      });
      return null;
    }
  },

  loadRecentAlbums: async () => {
    set({ recentAlbumsLoading: true, recentError: null });
    try {
      const items = await getServices().youtube.listRecentAlbums(20);
      set({ recentAlbums: items.slice(0, 20), recentAlbumsLoading: false });
    } catch (err) {
      set({
        recentAlbumsLoading: false,
        recentError: errorMessage(err, 'Could not load recent YouTube Music albums.'),
      });
    }
  },

  loadRecentArtists: async () => {
    set({ recentArtistsLoading: true, recentError: null });
    try {
      const items = await getServices().youtube.listRecentArtists(20);
      set({ recentArtists: items.slice(0, 20), recentArtistsLoading: false });
    } catch (err) {
      set({
        recentArtistsLoading: false,
        recentError: errorMessage(err, 'Could not load recent YouTube Music artists.'),
      });
    }
  },

  searchSongs: async (query, limit = 20) => {
    const trimmed = query.trim();
    const reqId = ++searchSeq;
    if (!trimmed) {
      void getServices().youtube.cancelSearch().catch(() => {});
      set({
        searchQuery: '',
        searchResults: [],
        searching: false,
        searchError: null,
      });
      return;
    }
    set({
      searchQuery: trimmed,
      searching: true,
      searchError: null,
    });
    try {
      const results = await getServices().youtube.searchSongs(trimmed, limit);
      if (reqId !== searchSeq) return;
      set({
        searchResults: results,
        searching: false,
        searchError: null,
      });
    } catch (err) {
      if (reqId !== searchSeq) return;
      const msg = errorMessage(err, 'Could not search YouTube Music.');
      // Silently ignore intentional cancellation notices from rapid typing.
      if (msg.includes('[CANCELLED]') || msg.toLowerCase().includes('cancelled')) {
        set({ searching: false });
        return;
      }
      set({
        searching: false,
        searchResults: [],
        searchError: msg,
      });
    }
  },

  cancelSearch: () => {
    searchSeq += 1;
    void getServices().youtube.cancelSearch().catch(() => {});
    set({ searching: false });
  },

  clearSearch: () => {
    searchSeq += 1;
    void getServices().youtube.cancelSearch().catch(() => {});
    set({
      searchQuery: '',
      searchResults: [],
      searching: false,
      searchError: null,
    });
  },

  requestYouTubeSearch: (query) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    set({
      browseTarget: null,
      browseError: null,
      requestedSearchDraft: { query: trimmed, nonce: Date.now() },
    });
  },

  openAlbum: async (browseId) => {
    const reqId = ++browseSeq;
    const prev = get().browseTarget;
    const nextTarget: YouTubeBrowseTarget = { kind: 'album', browseId };
    set((s) => ({
      browseTarget: nextTarget,
      browseHistory: prev ? [...s.browseHistory.slice(-10), prev] : s.browseHistory,
      albumDetail: s.albumDetail?.browseId === browseId ? s.albumDetail : null,
      browseLoading: true,
      browseError: null,
    }));
    try {
      const detail = await getServices().youtube.getAlbumDetail(browseId);
      if (reqId !== browseSeq) return;
      set({ albumDetail: detail, browseLoading: false, browseError: null });
    } catch (err) {
      if (reqId !== browseSeq) return;
      set({
        browseLoading: false,
        browseError: errorMessage(err, 'Could not load YouTube Music album details.'),
      });
    }
  },

  openArtist: async (browseId) => {
    const reqId = ++browseSeq;
    const prev = get().browseTarget;
    const nextTarget: YouTubeBrowseTarget = { kind: 'artist', browseId };
    set((s) => ({
      browseTarget: nextTarget,
      browseHistory: prev ? [...s.browseHistory.slice(-10), prev] : s.browseHistory,
      artistDetail: s.artistDetail?.browseId === browseId ? s.artistDetail : null,
      browseLoading: true,
      browseError: null,
    }));
    try {
      const detail = await getServices().youtube.getArtistDetail(browseId);
      if (reqId !== browseSeq) return;
      set({ artistDetail: detail, browseLoading: false, browseError: null });
    } catch (err) {
      if (reqId !== browseSeq) return;
      set({
        browseLoading: false,
        browseError: errorMessage(err, 'Could not load YouTube Music artist details.'),
      });
    }
  },

  goBackBrowse: () => {
    const history = get().browseHistory;
    if (history.length === 0) {
      get().closeBrowse();
      return;
    }
    const prev = history[history.length - 1];
    set({ browseHistory: history.slice(0, -1), browseTarget: null });
    if (prev.kind === 'album') {
      void get().openAlbum(prev.browseId);
    } else {
      void get().openArtist(prev.browseId);
    }
  },

  closeBrowse: () => {
    browseSeq += 1;
    set({
      browseTarget: null,
      browseHistory: [],
      browseLoading: false,
      browseError: null,
    });
  },

  playTrack: async (track) => {
    set({ loadingTrackVideoId: track.videoId, actionError: null });
    usePlaybackStore.setState({ error: null });
    try {
      const result = await getServices().youtube.playTrack({
        track,
        sourceId: YOUTUBE_MUSIC_SOURCE_ID,
        startPlaying: true,
      });
      const pb = usePlaybackStore.getState();
      pb.applyPlaybackSnapshot({
        queue: result.queue,
        audio: result.audio ?? pb.audio,
        playbackInstanceId: result.queue.currentTrackId ? `pbi_${result.queue.currentTrackId}` : null,
        accumulatedPlayMs: 0,
        playCountedForInstance: false,
        restoredPaused: false,
      });
      set({ loadingTrackVideoId: null });
      void get().refreshCacheStats();
      return true;
    } catch (err) {
      const msg = errorMessage(err, 'Could not start YouTube Music playback.');
      set({ loadingTrackVideoId: null, actionError: msg });
      usePlaybackStore.setState({ error: msg });
      return false;
    }
  },

  enqueueTrack: async (track, lane) => {
    set({ actionError: null });
    try {
      const sid = usePlaybackStore.getState().activeSourceId;
      await getServices().youtube.enqueueTrack({
        track,
        sourceId: sid,
        lane,
      });
      const updatedQueue = await getServices().playback.getQueue(sid);
      usePlaybackStore.setState({
        queue: updatedQueue,
        notification:
          lane === 'priority'
            ? `Added "${track.title}" to Play Next.`
            : `Added "${track.title}" to Queue.`,
      });
      return true;
    } catch (err) {
      const msg = errorMessage(err, 'Could not add YouTube Music track to queue.');
      set({ actionError: msg });
      usePlaybackStore.setState({ error: msg });
      return false;
    }
  },

  addToPlaylist: async (playlistId, track) => {
    set({ actionError: null });
    try {
      await getServices().youtube.addToPlaylist({
        playlistId,
        track,
      });
      await useMusicLibraryStore.getState().loadPlaylists();
      return true;
    } catch (err) {
      const msg = errorMessage(err, 'Could not add YouTube Music track to playlist.');
      set({ actionError: msg });
      return false;
    }
  },

  clearActionError: () => set({ actionError: null }),
}));
