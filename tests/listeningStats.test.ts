import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildShareFilename,
  formatDeltaPercent,
  formatListenedMinutes,
  formatListenedShort,
  formatSessionDuration,
  getHeatmapIntensity,
  getInitials,
  MusicHomeView,
  MusicListeningStatsView,
} from '../src/features/music/index.ts';
import {
  createInMemoryListeningStatsClient,
  createInMemoryServiceRegistry,
  createListeningStatsClient,
  getLocalTzOffsetMinutes,
  resetServices,
  setServices,
  type InMemoryListeningEvent,
  type IpcInvoker,
} from '../src/services/index.ts';
import type { ListeningStatsReport } from '../src/types/index.ts';

function utcMs(iso: string): number {
  return Date.parse(iso);
}

describe('Listening Stats IPC client & timezone offset', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetServices();
  });

  it('always passes -new Date().getTimezoneOffset() (positive east of UTC)', () => {
    const fakeDate = { getTimezoneOffset: () => -420 } as Date;
    expect(getLocalTzOffsetMinutes(fakeDate)).toBe(420);

    const utcDate = { getTimezoneOffset: () => 0 } as Date;
    expect(Object.is(getLocalTzOffsetMinutes(utcDate), 0)).toBe(true);

    const nyDate = { getTimezoneOffset: () => 300 } as Date;
    expect(getLocalTzOffsetMinutes(nyDate)).toBe(-300);
  });

  it('invokes typed Tauri commands with expected names and inverted JS tzOffsetMinutes', async () => {
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-420);
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const invoker: IpcInvoker = async <T,>(cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      return {} as T;
    };

    const client = createListeningStatsClient(invoker);
    await client.getSummary('week', 'all');
    await client.getStats('month', 'youtube_music');
    await client.getStats('all_time', 'local', 540);

    expect(calls).toEqual([
      {
        cmd: 'music_get_listening_stats_summary',
        args: { range: 'week', sourceFilter: 'all', tzOffsetMinutes: 420 },
      },
      {
        cmd: 'music_get_listening_stats',
        args: { range: 'month', sourceFilter: 'youtube_music', tzOffsetMinutes: 420 },
      },
      {
        cmd: 'music_get_listening_stats',
        args: { range: 'all_time', sourceFilter: 'local', tzOffsetMinutes: 540 },
      },
    ]);
  });

  it('is registered on both in-memory and default ServiceRegistry', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);
    const summary = await registry.listeningStats.getSummary('week', 'all');
    expect(summary.totalPlays).toBe(0);
    expect(summary.totalListenedMs).toBe(0);
    expect(summary.topTrack).toBeNull();
  });
});

describe('In-memory ListeningStatsClient aggregation', () => {
  const nowIso = '2026-12-20T15:00:00.000Z'; // 2026-12-20 22:00 WIB (Sun, slot 5 Late)
  const tzWib = 420;

  const sampleEvents: InMemoryListeningEvent[] = [
    // Previous week (Thu Dec 10 10:00 WIB)
    {
      trackId: 'trk-1',
      sourceId: 'local',
      title: 'Hati-Hati di Jalan',
      artist: 'Tulus',
      album: 'Manusia',
      genre: 'Pop',
      startedAt: utcMs('2026-12-10T03:00:00.000Z'),
      endedAt: utcMs('2026-12-10T03:01:00.000Z'),
      listenedMs: 60_000,
      completed: true,
    },
    // Fri Dec 18 01:00 WIB (= Thu Dec 17 18:00 UTC) -> day 4 (Fri), slot 0 (Night)
    {
      trackId: 'trk-1',
      sourceId: 'local',
      title: 'Hati-Hati di Jalan',
      artist: 'Tulus',
      album: 'Manusia',
      genre: 'Pop',
      startedAt: utcMs('2026-12-17T18:00:00.000Z'),
      endedAt: utcMs('2026-12-17T18:02:00.000Z'),
      listenedMs: 120_000,
      completed: true,
    },
    // Sat Dec 19 14:00 WIB -> Session A (two plays 15 min apart)
    {
      trackId: 'trk-1',
      sourceId: 'local',
      title: 'Hati-Hati di Jalan',
      artist: 'Tulus',
      album: 'Manusia',
      genre: 'Pop',
      startedAt: utcMs('2026-12-19T07:00:00.000Z'),
      endedAt: utcMs('2026-12-19T07:01:00.000Z'),
      listenedMs: 60_000,
      completed: true,
    },
    {
      trackId: 'yt-1',
      sourceId: 'youtube_music',
      title: 'Interaksi',
      artist: ' tulus ',
      album: 'Manusia',
      genre: null,
      startedAt: utcMs('2026-12-19T07:16:00.000Z'),
      endedAt: utcMs('2026-12-19T07:17:30.000Z'),
      listenedMs: 90_000,
      completed: true,
    },
    // Sun Dec 20 20:30 WIB -> Session B (incomplete 20s)
    {
      trackId: 'trk-2',
      sourceId: 'local',
      title: 'Empty Meta',
      artist: 'Nadin Amizah',
      album: '',
      genre: null,
      startedAt: utcMs('2026-12-20T13:30:00.000Z'),
      endedAt: utcMs('2026-12-20T13:30:20.000Z'),
      listenedMs: 20_000,
      completed: false,
    },
  ];

  it('computes filters, streaks, sessions, 7x6 heatmap, and cross-source artist dedup', async () => {
    const client = createInMemoryListeningStatsClient({
      events: sampleEvents,
      now: () => nowIso,
    });

    const weekAll = await client.getStats('week', 'all', tzWib);
    expect(weekAll.summary.totalPlays).toBe(3);
    expect(weekAll.summary.totalListenedMs).toBe(290_000);
    expect(weekAll.summary.previousPeriodListenedMs).toBe(60_000);
    expect(weekAll.summary.exploredTracks).toBe(3);
    expect(weekAll.summary.uniqueArtists).toBe(2);
    expect(weekAll.summary.uniqueAlbums).toBe(1);
    expect(weekAll.summary.currentStreakDays).toBe(3);
    expect(weekAll.summary.longestStreakDays).toBe(3);
    expect(weekAll.sessions.totalSessions).toBe(3);
    expect(weekAll.sessions.longestSessionMs).toBe(150_000);
    expect(weekAll.heatmap[4][0].listenedMs).toBe(120_000);
    expect(weekAll.heatmap[5][3].listenedMs).toBe(150_000);
    expect(weekAll.topArtists[0].artist).toBe('Tulus');
    expect(weekAll.topArtists[0].plays).toBe(3);
    expect(weekAll.topArtists[0].listenedMs).toBe(270_000);
    expect(weekAll.topAlbums).toHaveLength(1);
    expect(weekAll.topGenres).toHaveLength(1);

    const ytOnly = await client.getSummary('week', 'youtube_music', tzWib);
    expect(ytOnly.totalPlays).toBe(1);
    expect(ytOnly.totalListenedMs).toBe(90_000);

    const allTime = await client.getSummary('all_time', 'all', tzWib);
    expect(allTime.previousPeriodListenedMs).toBeNull();
    expect(allTime.totalPlays).toBe(4);
  });
});

describe('Listening Stats formatting helpers', () => {
  it('formats durations, deltas, heatmap levels, initials, and share filenames', () => {
    expect(formatListenedShort(0)).toBe('0m');
    expect(formatListenedShort(30_000)).toBe('<1m');
    expect(formatListenedShort(12 * 60_000)).toBe('12m');
    expect(formatListenedShort(120 * 60_000)).toBe('2h');
    expect(formatListenedShort(135 * 60_000)).toBe('2h 15m');

    expect(formatListenedMinutes(90_000)).toBe('2 min');
    expect(formatSessionDuration(45_000)).toBe('45s');
    expect(formatSessionDuration(180_000)).toBe('3m');

    expect(formatDeltaPercent(100, null)).toBeNull();
    expect(formatDeltaPercent(120, 100)).toEqual({
      percent: 20,
      label: '+20% vs previous period',
      direction: 'up',
    });
    expect(formatDeltaPercent(50, 100)).toEqual({
      percent: -50,
      label: '-50% vs previous period',
      direction: 'down',
    });
    expect(formatDeltaPercent(100, 100)?.direction).toBe('flat');
    expect(formatDeltaPercent(50_000, 0)?.label).toBe('New activity vs previous period');

    expect(getHeatmapIntensity(0, 100)).toBe(0);
    expect(getHeatmapIntensity(20, 100)).toBe(1);
    expect(getHeatmapIntensity(50, 100)).toBe(2);
    expect(getHeatmapIntensity(75, 100)).toBe(3);
    expect(getHeatmapIntensity(100, 100)).toBe(4);

    expect(getInitials('Tulus')).toBe('TU');
    expect(getInitials('Nadin Amizah')).toBe('NA');
    expect(buildShareFilename('all_time', 'youtube_music')).toBe(
      'orbit-listening-stats-all-time-youtube-music.png',
    );
  });
});

describe('Listening Stats view rendering & empty/all-time guards', () => {
  const baseHeatmap = Array.from({ length: 7 }, (_, day) =>
    Array.from({ length: 6 }, (__, slot) => ({ day, slot, listenedMs: 0, plays: 0 })),
  );

  it('renders the compact Listening stats card inside MusicHomeView', () => {
    const html = renderToStaticMarkup(
      createElement(MusicHomeView, { onOpenListeningStats: () => {} }),
    );
    expect(html).toContain('Listening stats');
    expect(html).toContain('Plays');
    expect(html).toContain('Listened');
    expect(html).toContain('Explored');
    expect(html).toContain('Top track');
    expect(html).not.toContain('—');
  });

  it('renders empty state cleanly when there is no listening history', () => {
    const emptyReport: ListeningStatsReport = {
      summary: {
        range: 'week',
        sourceFilter: 'all',
        totalPlays: 0,
        totalListenedMs: 0,
        previousPeriodListenedMs: 0,
        exploredTracks: 0,
        uniqueArtists: 0,
        uniqueAlbums: 0,
        topTrack: null,
        currentStreakDays: 0,
        longestStreakDays: 0,
      },
      sessions: { totalSessions: 0, avgSessionMs: 0, longestSessionMs: 0 },
      heatmap: baseHeatmap,
      topSongs: [],
      topArtists: [],
      topAlbums: [],
      topGenres: [],
    };
    const html = renderToStaticMarkup(
      createElement(MusicListeningStatsView, {
        onBack: () => {},
        initialReport: emptyReport,
      }),
    );
    expect(html).toContain('No listening history for week');
    expect(html).toContain('Week');
    expect(html).toContain('Month');
    expect(html).toContain('All time');
    expect(html).toContain('YouTube Music');
    expect(html).toContain('disabled=""'); // Share button disabled when empty
    expect(html).not.toContain('Top albums');
    expect(html).not.toContain('Top genres');
  });

  it('renders populated stats, hides empty albums/genres, and hides delta on all_time', () => {
    const populated: ListeningStatsReport = {
      summary: {
        range: 'all_time',
        sourceFilter: 'all',
        totalPlays: 12,
        totalListenedMs: 75 * 60_000,
        previousPeriodListenedMs: null,
        exploredTracks: 6,
        uniqueArtists: 3,
        uniqueAlbums: 0,
        topTrack: {
          trackId: 'trk-1',
          sourceId: 'local',
          title: 'Hati-Hati di Jalan',
          artist: 'Tulus',
          artworkCacheKey: null,
          plays: 5,
          listenedMs: 25 * 60_000,
        },
        currentStreakDays: 4,
        longestStreakDays: 7,
      },
      sessions: {
        totalSessions: 5,
        avgSessionMs: 15 * 60_000,
        longestSessionMs: 32 * 60_000,
      },
      heatmap: baseHeatmap,
      topSongs: [
        {
          trackId: 'trk-1',
          sourceId: 'local',
          title: 'Hati-Hati di Jalan',
          artist: 'Tulus',
          album: '',
          artworkCacheKey: null,
          plays: 5,
          listenedMs: 25 * 60_000,
        },
      ],
      topArtists: [
        {
          artist: 'Tulus',
          artworkCacheKey: null,
          plays: 5,
          listenedMs: 25 * 60_000,
          trackCount: 2,
        },
      ],
      topAlbums: [],
      topGenres: [],
    };
    const html = renderToStaticMarkup(
      createElement(MusicListeningStatsView, {
        onBack: () => {},
        initialReport: populated,
      }),
    );
    expect(html).toContain('1h 15m');
    expect(html).toContain('75 min');
    expect(html).toContain('Hati-Hati di Jalan');
    expect(html).toContain('When you listen');
    expect(html).toContain('Sessions');
    expect(html).toContain('Streak');
    expect(html).not.toContain('vs previous period');
    expect(html).not.toContain('Top albums');
    expect(html).not.toContain('Top genres');
    expect(html).not.toContain('—');
  });
});
