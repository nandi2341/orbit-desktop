export type ListeningStatsRange = 'week' | 'month' | 'all_time';

export type ListeningStatsSourceFilter = 'all' | 'local' | 'youtube_music';

export interface ListeningStatsQuery {
  range: ListeningStatsRange;
  sourceFilter: ListeningStatsSourceFilter;
  /** Standard UTC-offset minutes (positive east of UTC, e.g. +420 for UTC+7). */
  tzOffsetMinutes?: number;
}

export interface ListeningStatsTopTrack {
  trackId: string | null;
  sourceId: string;
  title: string;
  artist: string;
  artworkCacheKey: string | null;
  plays: number;
  listenedMs: number;
}

export interface ListeningStatsSummary {
  range: ListeningStatsRange;
  sourceFilter: ListeningStatsSourceFilter;
  totalPlays: number;
  totalListenedMs: number;
  previousPeriodListenedMs: number | null;
  exploredTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  topTrack: ListeningStatsTopTrack | null;
  currentStreakDays: number;
  longestStreakDays: number;
}

export interface ListeningStatsSessions {
  totalSessions: number;
  avgSessionMs: number;
  longestSessionMs: number;
}

export interface ListeningHeatmapCell {
  /** 0 = Mon .. 6 = Sun */
  day: number;
  /** 0 = 00-04 Night .. 5 = 20-24 Late */
  slot: number;
  listenedMs: number;
  plays: number;
}

export interface TopSongEntry {
  trackId: string | null;
  sourceId: string;
  title: string;
  artist: string;
  album: string;
  artworkCacheKey: string | null;
  plays: number;
  listenedMs: number;
}

export interface TopArtistEntry {
  artist: string;
  artworkCacheKey: string | null;
  plays: number;
  listenedMs: number;
  trackCount: number;
}

export interface TopAlbumEntry {
  album: string;
  artist: string;
  artworkCacheKey: string | null;
  plays: number;
  listenedMs: number;
}

export interface TopGenreEntry {
  genre: string;
  plays: number;
  listenedMs: number;
}

export interface ListeningStatsReport {
  summary: ListeningStatsSummary;
  sessions: ListeningStatsSessions;
  /** 7 rows (Mon..Sun) x 6 columns (00-04..20-24) */
  heatmap: ListeningHeatmapCell[][];
  topSongs: TopSongEntry[];
  topArtists: TopArtistEntry[];
  topAlbums: TopAlbumEntry[];
  topGenres: TopGenreEntry[];
}
