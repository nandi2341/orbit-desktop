import type { EntityId, EntityTimestamps } from './common.ts';
import type { QueueLane } from './playback.ts';

export const YOUTUBE_MUSIC_SOURCE_ID = 'youtube_music';
/** Matches Rust `validation::new_id("yttrk")` which formats `yttrk-<uuid>`. */
export const YOUTUBE_TRACK_ID_PREFIX = 'yttrk-';

export function isYouTubeTrackId(trackId: string | null | undefined): boolean {
  return Boolean(trackId && trackId.startsWith(YOUTUBE_TRACK_ID_PREFIX));
}

export interface YouTubeTrackMetadata {
  videoId: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  thumbnailUrl: string | null;
  albumBrowseId?: string | null;
  artistBrowseId?: string | null;
}

export interface YouTubeTrackBrowseIds {
  videoId: string;
  albumBrowseId: string | null;
  artistBrowseId: string | null;
}

export interface YouTubeAlbumDetail {
  browseId: string;
  title: string;
  artist: string;
  artistBrowseId: string | null;
  year: string | null;
  thumbnailUrl: string | null;
  tracks: YouTubeTrackMetadata[];
}

export interface YouTubeArtistReleaseSummary {
  browseId: string;
  title: string;
  subtitle: string | null;
  thumbnailUrl: string | null;
}

export interface YouTubeArtistDetail {
  browseId: string;
  name: string;
  thumbnailUrl: string | null;
  topSongs: YouTubeTrackMetadata[];
  albums: YouTubeArtistReleaseSummary[];
  singles: YouTubeArtistReleaseSummary[];
}

export interface RecentYouTubeAlbumSummary {
  key: string;
  title: string;
  artist: string;
  browseId: string | null;
  artistBrowseId: string | null;
  artworkCacheKey: string | null;
  thumbnailUrl: string | null;
  trackCount: number;
  lastPlayedAt: string;
}

export interface RecentYouTubeArtistSummary {
  key: string;
  name: string;
  browseId: string | null;
  artworkCacheKey: string | null;
  thumbnailUrl: string | null;
  trackCount: number;
  lastPlayedAt: string;
}

export interface UpsertYouTubeTrackInput {
  videoId: string;
  title: string;
  artist: string;
  album?: string | null;
  durationMs?: number | null;
  thumbnailUrl?: string | null;
}

export interface ExternalTrackRecord extends EntityTimestamps {
  trackId: EntityId;
  provider: string;
  videoId: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number | null;
  thumbnailUrl: string | null;
  artworkCacheKey: string | null;
}

export interface YtdlpStatus {
  available: boolean;
  source: 'custom' | 'path' | null;
  version: string | null;
  customPath: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface StreamCacheStats {
  entryCount: number;
  totalBytes: number;
  maxBytes: number;
}

export interface YouTubePlayInput {
  track: UpsertYouTubeTrackInput;
  sourceId?: EntityId;
  startPlaying?: boolean;
}

export interface YouTubeEnqueueInput {
  track: UpsertYouTubeTrackInput;
  sourceId?: EntityId;
  lane?: QueueLane;
}

export interface YouTubeAddToPlaylistInput {
  playlistId: EntityId;
  track: UpsertYouTubeTrackInput;
}
