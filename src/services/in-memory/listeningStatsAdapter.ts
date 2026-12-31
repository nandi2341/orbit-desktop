import type {
  ListeningHeatmapCell,
  ListeningStatsRange,
  ListeningStatsReport,
  ListeningStatsSourceFilter,
  ListeningStatsSummary,
  TopAlbumEntry,
  TopArtistEntry,
  TopGenreEntry,
  TopSongEntry,
} from '../../types/index.ts';
import {
  getLocalTzOffsetMinutes,
  type ListeningStatsClient,
} from '../listeningStatsClient.ts';

const DAY_MS = 86_400_000;
const SESSION_GAP_MS = 1_800_000;

export interface InMemoryListeningEvent {
  trackId: string | null;
  sourceId: string;
  title: string;
  artist: string;
  album: string;
  genre?: string | null;
  artworkCacheKey?: string | null;
  startedAt: number;
  endedAt: number;
  listenedMs: number;
  completed: boolean;
}

export interface InMemoryListeningStatsOptions {
  events?: readonly InMemoryListeningEvent[];
  now?: () => string;
}

function localDayStartMs(epochMs: number, offsetMinutes: number): number {
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  const utcDay = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  );
  return utcDay - offsetMinutes * 60_000;
}

function localDayKey(epochMs: number, offsetMinutes: number): string {
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function localDayAndSlot(epochMs: number, offsetMinutes: number): { day: number; slot: number } {
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  // getUTCDay(): 0=Sun..6=Sat -> convert to 0=Mon..6=Sun
  const day = (shifted.getUTCDay() + 6) % 7;
  const slot = Math.floor(shifted.getUTCHours() / 4);
  return { day, slot };
}

function emptyHeatmap(): ListeningHeatmapCell[][] {
  return Array.from({ length: 7 }, (_, day) =>
    Array.from({ length: 6 }, (__, slot) => ({
      day,
      slot,
      listenedMs: 0,
      plays: 0,
    })),
  );
}

function computeStreaks(
  events: readonly InMemoryListeningEvent[],
  nowMs: number,
  offsetMinutes: number,
): { currentStreakDays: number; longestStreakDays: number } {
  if (events.length === 0) return { currentStreakDays: 0, longestStreakDays: 0 };
  const daySet = new Set<string>();
  const dayStarts = new Map<string, number>();
  for (const ev of events) {
    const key = localDayKey(ev.startedAt, offsetMinutes);
    daySet.add(key);
    dayStarts.set(key, localDayStartMs(ev.startedAt, offsetMinutes));
  }

  const sortedStarts = Array.from(dayStarts.values()).sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let prev: number | null = null;
  for (const start of sortedStarts) {
    if (prev !== null && Math.round((start - prev) / DAY_MS) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prev = start;
  }

  const todayStart = localDayStartMs(nowMs, offsetMinutes);
  const yesterdayStart = todayStart - DAY_MS;
  let cursor: number | null = daySet.has(localDayKey(todayStart, offsetMinutes))
    ? todayStart
    : daySet.has(localDayKey(yesterdayStart, offsetMinutes))
      ? yesterdayStart
      : null;

  let current = 0;
  while (cursor !== null && daySet.has(localDayKey(cursor, offsetMinutes))) {
    current += 1;
    cursor -= DAY_MS;
  }

  return { currentStreakDays: current, longestStreakDays: longest };
}

function computeSessions(events: readonly InMemoryListeningEvent[]) {
  if (events.length === 0) {
    return { totalSessions: 0, avgSessionMs: 0, longestSessionMs: 0 };
  }
  const sorted = [...events].sort((a, b) => a.startedAt - b.startedAt || a.endedAt - b.endedAt);
  let totalSessions = 1;
  let curEnd = sorted[0].endedAt;
  let curListened = sorted[0].listenedMs;
  let totalSessionMs = 0;
  let longestSessionMs = 0;

  for (let i = 1; i < sorted.length; i += 1) {
    const ev = sorted[i];
    if (ev.startedAt - curEnd <= SESSION_GAP_MS) {
      curEnd = Math.max(curEnd, ev.endedAt);
      curListened += ev.listenedMs;
    } else {
      totalSessionMs += curListened;
      longestSessionMs = Math.max(longestSessionMs, curListened);
      totalSessions += 1;
      curEnd = ev.endedAt;
      curListened = ev.listenedMs;
    }
  }
  totalSessionMs += curListened;
  longestSessionMs = Math.max(longestSessionMs, curListened);

  return {
    totalSessions,
    avgSessionMs: Math.floor(totalSessionMs / totalSessions),
    longestSessionMs,
  };
}

function matchSource(ev: InMemoryListeningEvent, sourceFilter: ListeningStatsSourceFilter): boolean {
  if (sourceFilter === 'all') return true;
  return ev.sourceId === sourceFilter;
}

/**
 * Deterministic in-memory ListeningStatsClient mirroring the Rust SQLite v9 aggregator
 * for Vitest and browser preview. Defaults to an empty event log (no fake metrics).
 */
export function createInMemoryListeningStatsClient(
  options: InMemoryListeningStatsOptions = {},
): ListeningStatsClient {
  const events: InMemoryListeningEvent[] = options.events ? [...options.events] : [];
  const nowEpochMs = () => {
    if (options.now) {
      const parsed = Date.parse(options.now());
      if (Number.isFinite(parsed)) return parsed;
    }
    return Date.now();
  };

  function buildReport(
    range: ListeningStatsRange,
    sourceFilter: ListeningStatsSourceFilter,
    tzOffsetMinutes?: number,
  ): ListeningStatsReport {
    const offset = Math.max(-840, Math.min(840, tzOffsetMinutes ?? getLocalTzOffsetMinutes()));
    const nowMs = nowEpochMs();
    const todayStart = localDayStartMs(nowMs, offset);

    const sourceEvents = events.filter((ev) => matchSource(ev, sourceFilter));
    let curStart: number | null = null;
    let prevBounds: [number, number] | null = null;

    if (range === 'week') {
      curStart = todayStart - 6 * DAY_MS;
      prevBounds = [todayStart - 13 * DAY_MS, curStart];
    } else if (range === 'month') {
      curStart = todayStart - 29 * DAY_MS;
      prevBounds = [todayStart - 59 * DAY_MS, curStart];
    }

    const periodEvents =
      range === 'all_time'
        ? sourceEvents
        : sourceEvents.filter((ev) => ev.startedAt >= curStart! && ev.startedAt <= nowMs);

    const previousPeriodListenedMs = prevBounds
      ? sourceEvents
          .filter((ev) => ev.startedAt >= prevBounds[0] && ev.startedAt < prevBounds[1])
          .reduce((acc, ev) => acc + ev.listenedMs, 0)
      : null;

    const streaks = computeStreaks(sourceEvents, nowMs, offset);
    const sessions = computeSessions(periodEvents);
    const heatmap = emptyHeatmap();

    const songMap = new Map<string, TopSongEntry>();
    const artistMap = new Map<
      string,
      { entry: TopArtistEntry; tracks: Set<string>; topMs: number }
    >();
    const albumMap = new Map<string, TopAlbumEntry>();
    const genreMap = new Map<string, TopGenreEntry>();

    let totalPlays = 0;
    let totalListenedMs = 0;

    for (const ev of periodEvents) {
      const playInc = ev.completed ? 1 : 0;
      totalPlays += playInc;
      totalListenedMs += ev.listenedMs;

      const { day, slot } = localDayAndSlot(ev.startedAt, offset);
      heatmap[day][slot].listenedMs += ev.listenedMs;
      heatmap[day][slot].plays += playInc;

      const trackKey =
        ev.trackId ??
        `deleted:${ev.sourceId}:${ev.title.trim().toLowerCase()}:${ev.artist.trim().toLowerCase()}`;
      const existingSong = songMap.get(trackKey);
      if (existingSong) {
        existingSong.plays += playInc;
        existingSong.listenedMs += ev.listenedMs;
        if (!existingSong.artworkCacheKey && ev.artworkCacheKey) {
          existingSong.artworkCacheKey = ev.artworkCacheKey;
        }
      } else {
        songMap.set(trackKey, {
          trackId: ev.trackId,
          sourceId: ev.sourceId,
          title: ev.title.trim(),
          artist: ev.artist.trim(),
          album: ev.album.trim(),
          artworkCacheKey: ev.artworkCacheKey ?? null,
          plays: playInc,
          listenedMs: ev.listenedMs,
        });
      }

      const artistTrimmed = ev.artist.trim();
      if (artistTrimmed.length > 0) {
        const artistKey = artistTrimmed.toLowerCase();
        const existingArtist = artistMap.get(artistKey);
        if (existingArtist) {
          existingArtist.entry.plays += playInc;
          existingArtist.entry.listenedMs += ev.listenedMs;
          existingArtist.tracks.add(trackKey);
          existingArtist.entry.trackCount = existingArtist.tracks.size;
          if (ev.listenedMs > existingArtist.topMs) {
            existingArtist.topMs = ev.listenedMs;
            existingArtist.entry.artist = artistTrimmed;
          }
          if (!existingArtist.entry.artworkCacheKey && ev.artworkCacheKey) {
            existingArtist.entry.artworkCacheKey = ev.artworkCacheKey;
          }
        } else {
          artistMap.set(artistKey, {
            entry: {
              artist: artistTrimmed,
              artworkCacheKey: ev.artworkCacheKey ?? null,
              plays: playInc,
              listenedMs: ev.listenedMs,
              trackCount: 1,
            },
            tracks: new Set([trackKey]),
            topMs: ev.listenedMs,
          });
        }
      }

      const albumTrimmed = ev.album.trim();
      if (albumTrimmed.length > 0) {
        const albumKey = albumTrimmed.toLowerCase();
        const existingAlbum = albumMap.get(albumKey);
        if (existingAlbum) {
          existingAlbum.plays += playInc;
          existingAlbum.listenedMs += ev.listenedMs;
          if (!existingAlbum.artworkCacheKey && ev.artworkCacheKey) {
            existingAlbum.artworkCacheKey = ev.artworkCacheKey;
          }
        } else {
          albumMap.set(albumKey, {
            album: albumTrimmed,
            artist: artistTrimmed,
            artworkCacheKey: ev.artworkCacheKey ?? null,
            plays: playInc,
            listenedMs: ev.listenedMs,
          });
        }
      }

      const genreTrimmed = ev.genre?.trim() ?? '';
      if (genreTrimmed.length > 0) {
        const genreKey = genreTrimmed.toLowerCase();
        const existingGenre = genreMap.get(genreKey);
        if (existingGenre) {
          existingGenre.plays += playInc;
          existingGenre.listenedMs += ev.listenedMs;
        } else {
          genreMap.set(genreKey, {
            genre: genreTrimmed,
            plays: playInc,
            listenedMs: ev.listenedMs,
          });
        }
      }
    }

    const sortRank = <T extends { plays: number; listenedMs: number }>(
      a: T,
      b: T,
      labelA: string,
      labelB: string,
    ) =>
      b.plays - a.plays ||
      b.listenedMs - a.listenedMs ||
      labelA.toLowerCase().localeCompare(labelB.toLowerCase());

    const topSongs = Array.from(songMap.values())
      .sort((a, b) => sortRank(a, b, a.title, b.title))
      .slice(0, 10);
    const topArtists = Array.from(artistMap.values())
      .map((v) => v.entry)
      .sort((a, b) => sortRank(a, b, a.artist, b.artist))
      .slice(0, 10);
    const topAlbums = Array.from(albumMap.values())
      .sort((a, b) => sortRank(a, b, a.album, b.album))
      .slice(0, 10);
    const topGenres = Array.from(genreMap.values())
      .sort((a, b) => sortRank(a, b, a.genre, b.genre))
      .slice(0, 8);

    const topSong = topSongs[0] ?? null;
    const summary: ListeningStatsSummary = {
      range,
      sourceFilter,
      totalPlays,
      totalListenedMs,
      previousPeriodListenedMs,
      exploredTracks: songMap.size,
      uniqueArtists: artistMap.size,
      uniqueAlbums: albumMap.size,
      topTrack: topSong
        ? {
            trackId: topSong.trackId,
            sourceId: topSong.sourceId,
            title: topSong.title,
            artist: topSong.artist,
            artworkCacheKey: topSong.artworkCacheKey,
            plays: topSong.plays,
            listenedMs: topSong.listenedMs,
          }
        : null,
      currentStreakDays: streaks.currentStreakDays,
      longestStreakDays: streaks.longestStreakDays,
    };

    return {
      summary,
      sessions,
      heatmap,
      topSongs,
      topArtists,
      topAlbums,
      topGenres,
    };
  }

  return {
    getSummary: async (range, sourceFilter, tzOffsetMinutes) =>
      buildReport(range, sourceFilter, tzOffsetMinutes).summary,
    getStats: async (range, sourceFilter, tzOffsetMinutes) =>
      buildReport(range, sourceFilter, tzOffsetMinutes),
  };
}
