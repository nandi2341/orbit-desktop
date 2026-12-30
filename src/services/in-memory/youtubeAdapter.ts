import {
  YOUTUBE_MUSIC_SOURCE_ID,
  YOUTUBE_TRACK_ID_PREFIX,
  type ExternalTrackRecord,
  type MusicPlaylistEntry,
  type PlaybackTransitionResult,
  type QueueItem,
  type RecentYouTubeAlbumSummary,
  type RecentYouTubeArtistSummary,
  type StreamCacheStats,
  type UpsertYouTubeTrackInput,
  type YouTubeAddToPlaylistInput,
  type YouTubeAlbumDetail,
  type YouTubeArtistDetail,
  type YouTubeEnqueueInput,
  type YouTubePlayInput,
  type YouTubeTrackBrowseIds,
  type YouTubeTrackMetadata,
  type YtdlpStatus,
} from '../../types/index.ts';
import { validationError } from '../errors.ts';
import type { YouTubeClient } from '../youtubeClient.ts';
import { defaultClock, type Clock } from './helpers.ts';

const DEFAULT_MAX_STREAM_CACHE_BYTES = 150 * 1024 * 1024;

export interface InMemoryYouTubeAdapterOptions {
  clock?: Clock;
  initialCatalog?: readonly YouTubeTrackMetadata[];
  ytdlpAvailable?: boolean;
}

/**
 * Deterministic in-memory YouTubeClient adapter for Vitest and browser preview.
 * Mirrors backend validation (11-char videoId, no googlevideo URL persistence,
 * idempotent upsert by videoId) without network calls.
 */
export function createInMemoryYouTubeClient(
  options: InMemoryYouTubeAdapterOptions = {},
): YouTubeClient {
  const clock = options.clock ?? defaultClock;
  const catalog = options.initialCatalog ? [...options.initialCatalog] : [];
  const byVideoId = new Map<string, ExternalTrackRecord>();
  const byTrackId = new Map<string, ExternalTrackRecord>();
  const playedTrackIds = new Set<string>();
  const playedOrder: string[] = [];
  let customPath: string | null = null;
  let seq = 1;
  let cacheEntries = 0;
  let cacheBytes = 0;
  const ytdlpAvailable = options.ytdlpAvailable ?? true;

  const buildStatus = (): YtdlpStatus => {
    if (customPath) {
      return {
        available: true,
        source: 'custom',
        version: 'preview-mock',
        customPath,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (ytdlpAvailable) {
      return {
        available: true,
        source: 'path',
        version: 'preview-mock',
        customPath: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    return {
      available: false,
      source: null,
      version: null,
      customPath: null,
      errorCode: 'YTDLP_NOT_FOUND',
      errorMessage: 'yt-dlp executable was not found in PATH.',
    };
  };

  const upsert = (input: UpsertYouTubeTrackInput): ExternalTrackRecord => {
    const videoId = input.videoId.trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      throw validationError(
        'YouTubeExternalTrack',
        'videoId',
        'YouTube video ID must be exactly 11 URL-safe characters.',
      );
    }
    const thumb = input.thumbnailUrl?.trim() || null;
    if (thumb) {
      const lower = thumb.toLowerCase();
      if (!lower.startsWith('https://') || lower.includes('googlevideo.com') || lower.includes('stream_cache')) {
        throw validationError(
          'YouTubeExternalTrack',
          'thumbnailUrl',
          'Stream URLs and temporary cache paths must never be persisted.',
        );
      }
    }
    const now = clock();
    const existing = byVideoId.get(videoId);
    if (existing) {
      const updated: ExternalTrackRecord = {
        ...existing,
        title: input.title.trim() || existing.title,
        artist: input.artist.trim() || existing.artist,
        album: input.album?.trim() ?? existing.album,
        durationMs: input.durationMs ?? existing.durationMs,
        thumbnailUrl: thumb ?? existing.thumbnailUrl,
        updatedAt: now,
      };
      byVideoId.set(videoId, updated);
      byTrackId.set(updated.trackId, updated);
      return structuredClone(updated);
    }
    const trackId = `${YOUTUBE_TRACK_ID_PREFIX}${seq++}`;
    const record: ExternalTrackRecord = {
      trackId,
      provider: YOUTUBE_MUSIC_SOURCE_ID,
      videoId,
      title: input.title.trim() || 'Untitled',
      artist: input.artist.trim() || 'Unknown Artist',
      album: input.album?.trim() ?? '',
      durationMs: input.durationMs ?? null,
      thumbnailUrl: thumb,
      artworkCacheKey: null,
      createdAt: now,
      updatedAt: now,
    };
    byVideoId.set(videoId, record);
    byTrackId.set(trackId, record);
    return structuredClone(record);
  };

  return {
    getYtdlpStatus: async () => buildStatus(),
    setYtdlpCustomPath: async (path: string | null) => {
      customPath = path?.trim() ? path.trim() : null;
      return buildStatus();
    },
    searchSongs: async (query: string, limit = 20) => {
      const trimmed = query.trim().toLowerCase();
      if (!trimmed) return [];
      return catalog
        .filter(
          (item) =>
            item.title.toLowerCase().includes(trimmed) ||
            item.artist.toLowerCase().includes(trimmed) ||
            (item.album ?? '').toLowerCase().includes(trimmed),
        )
        .slice(0, Math.max(1, Math.min(limit, 50)))
        .map((item) => structuredClone(item));
    },
    cancelSearch: async () => true,
    getCacheStats: async (): Promise<StreamCacheStats> => ({
      entryCount: cacheEntries,
      totalBytes: cacheBytes,
      maxBytes: DEFAULT_MAX_STREAM_CACHE_BYTES,
    }),
    clearCache: async (): Promise<StreamCacheStats> => {
      cacheEntries = 0;
      cacheBytes = 0;
      return {
        entryCount: 0,
        totalBytes: 0,
        maxBytes: DEFAULT_MAX_STREAM_CACHE_BYTES,
      };
    },
    upsertTrack: async (input) => upsert(input),
    ensureArtwork: async () => null,
    getAlbumDetail: async (browseId: string): Promise<YouTubeAlbumDetail> => ({
      browseId,
      title: catalog[0]?.album ?? 'Album',
      artist: catalog[0]?.artist ?? 'Unknown Artist',
      artistBrowseId: catalog[0]?.artistBrowseId ?? null,
      year: null,
      thumbnailUrl: catalog[0]?.thumbnailUrl ?? null,
      tracks: catalog.map((item) => structuredClone(item)),
    }),
    getArtistDetail: async (browseId: string): Promise<YouTubeArtistDetail> => ({
      browseId,
      name: catalog[0]?.artist ?? 'Unknown Artist',
      thumbnailUrl: catalog[0]?.thumbnailUrl ?? null,
      topSongs: catalog.map((item) => structuredClone(item)),
      albums: [],
      singles: [],
    }),
    getTrackBrowseIds: async (videoId: string): Promise<YouTubeTrackBrowseIds | null> => {
      const match = catalog.find((c) => c.videoId === videoId);
      if (!match) return null;
      return {
        videoId,
        albumBrowseId: match.albumBrowseId ?? null,
        artistBrowseId: match.artistBrowseId ?? null,
      };
    },
    resolveTrackBrowseIds: async (
      videoId: string,
      title: string,
      artist: string,
    ): Promise<YouTubeTrackBrowseIds | null> => {
      const match =
        catalog.find((c) => c.videoId === videoId) ??
        catalog.find(
          (c) =>
            c.title.toLowerCase() === title.trim().toLowerCase() &&
            c.artist.toLowerCase().includes(artist.trim().toLowerCase()),
        );
      if (!match) return null;
      return {
        videoId,
        albumBrowseId: match.albumBrowseId ?? null,
        artistBrowseId: match.artistBrowseId ?? null,
      };
    },
    listRecentAlbums: async (limit = 20): Promise<RecentYouTubeAlbumSummary[]> => {
      const cap = Math.max(1, Math.min(limit, 20));
      const map = new Map<string, RecentYouTubeAlbumSummary>();
      const order: string[] = [];
      for (const tid of playedOrder) {
        const rec = byTrackId.get(tid);
        if (!rec) continue;
        const albumTitle = rec.album.trim();
        if (!albumTitle || albumTitle.toLowerCase() === 'unknown album') continue;
        const meta = catalog.find((c) => c.videoId === rec.videoId);
        const bid = meta?.albumBrowseId ?? null;
        const abid = meta?.artistBrowseId ?? null;
        const key = bid ?? `${albumTitle.toLowerCase()}::${rec.artist.trim().toLowerCase()}`;
        const existing = map.get(key);
        if (existing) {
          existing.trackCount += 1;
        } else if (order.length < cap) {
          order.push(key);
          map.set(key, {
            key,
            title: albumTitle,
            artist: rec.artist,
            browseId: bid,
            artistBrowseId: abid,
            artworkCacheKey: rec.artworkCacheKey,
            thumbnailUrl: rec.thumbnailUrl,
            trackCount: 1,
            lastPlayedAt: rec.updatedAt,
          });
        }
      }
      return order.map((k) => structuredClone(map.get(k)!));
    },
    listRecentArtists: async (limit = 20): Promise<RecentYouTubeArtistSummary[]> => {
      const cap = Math.max(1, Math.min(limit, 20));
      const map = new Map<string, RecentYouTubeArtistSummary>();
      const order: string[] = [];
      for (const tid of playedOrder) {
        const rec = byTrackId.get(tid);
        if (!rec) continue;
        const artistName = rec.artist.trim();
        if (!artistName) continue;
        const meta = catalog.find((c) => c.videoId === rec.videoId);
        const bid = meta?.artistBrowseId ?? null;
        const key = bid ?? artistName.toLowerCase();
        const existing = map.get(key);
        if (existing) {
          existing.trackCount += 1;
        } else if (order.length < cap) {
          order.push(key);
          map.set(key, {
            key,
            name: artistName,
            browseId: bid,
            artworkCacheKey: rec.artworkCacheKey,
            thumbnailUrl: rec.thumbnailUrl,
            trackCount: 1,
            lastPlayedAt: rec.updatedAt,
          });
        }
      }
      return order.map((k) => structuredClone(map.get(k)!));
    },
    listSavedTracks: async (limit = 50, offset = 0) =>
      Array.from(byTrackId.values())
        .slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, limit))
        .map((r) => structuredClone(r)),
    getExternalTrack: async (trackId) => {
      const found = byTrackId.get(trackId);
      return found ? structuredClone(found) : null;
    },
    playTrack: async (input: YouTubePlayInput): Promise<PlaybackTransitionResult> => {
      const ext = upsert(input.track);
      if (input.startPlaying !== false) {
        playedTrackIds.add(ext.trackId);
        const existingIdx = playedOrder.indexOf(ext.trackId);
        if (existingIdx >= 0) playedOrder.splice(existingIdx, 1);
        playedOrder.unshift(ext.trackId);
      }
      const sourceId = input.sourceId ?? YOUTUBE_MUSIC_SOURCE_ID;
      const now = clock();
      if (cacheEntries === 0) {
        cacheEntries = 1;
        cacheBytes = 3_445_462;
      }
      return {
        action: 'direct_select',
        queue: {
          sourceId,
          currentQueueItemId: null,
          currentTrackId: ext.trackId,
          currentSnapshotTitle: ext.title,
          currentSnapshotArtist: ext.artist,
          currentSnapshotDurationMs: ext.durationMs,
          positionMs: 0,
          shuffleEnabled: false,
          repeatMode: 'off',
          cycleGeneration: 0,
          historyPointerId: null,
          priorityItems: [],
          regularItems: [],
          updatedAt: now,
        },
        audio: {
          state: input.startPlaying === false ? 'paused' : 'playing',
          track: {
            filePath: `preview://${ext.videoId}.webm`,
            format: 'opus',
            container: 'webm',
            sampleRateHz: 48_000,
            channels: 2,
            durationMs: ext.durationMs,
          },
          positionMs: 0,
          durationMs: ext.durationMs,
          volume: 0.5,
          muted: false,
          activeDevice: null,
          selectedDeviceId: null,
          deviceDisconnected: false,
          underrunCount: 0,
          retryCount: 0,
          lastError: null,
        },
        skippedUnavailableCount: 0,
        notification: null,
      };
    },
    enqueueTrack: async (input: YouTubeEnqueueInput): Promise<QueueItem> => {
      const ext = upsert(input.track);
      return {
        id: `mqi_yt_${seq++}`,
        sourceId: input.sourceId ?? YOUTUBE_MUSIC_SOURCE_ID,
        lane: input.lane ?? 'regular',
        trackId: ext.trackId,
        originalPosition: 0,
        shufflePosition: null,
        cycleGeneration: 0,
        playedInCycle: false,
        snapshotTitle: ext.title,
        snapshotArtist: ext.artist,
        snapshotDurationMs: ext.durationMs,
        filePathSnapshot: null,
        availability: 'ready',
        addedAt: clock(),
      };
    },
    addToPlaylist: async (input: YouTubeAddToPlaylistInput): Promise<MusicPlaylistEntry> => {
      const ext = upsert(input.track);
      return {
        id: `mple_yt_${seq++}`,
        playlistId: input.playlistId,
        trackId: ext.trackId,
        position: 0,
        snapshotTitle: ext.title,
        snapshotArtist: ext.artist,
        snapshotDurationMs: ext.durationMs,
        availability: 'ready',
        addedAt: clock(),
      };
    },
  };
}
