import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addRecentSearch,
  clearRecentSearches,
  deriveGenreMatches,
  deriveYouTubeBrowseMatches,
  MAX_RECENT_SEARCHES,
  MusicSubNav,
  PersistentPlayerBar,
  readRecentSearches,
  removeRecentSearch,
  TrackRow,
  UnifiedSearchResults,
  type SearchStorageLike,
  type UnifiedSearchCategory,
  type UnifiedSearchFilter,
} from '../src/features/music/index.ts';
import { toggleMusicOverlayView } from '../src/hooks/usePlaybackShortcuts.ts';
import {
  createInMemoryServiceRegistry,
  createInMemoryYouTubeClient,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import {
  useAppStore,
  useMusicLibraryStore,
  usePlaybackStore,
  useYouTubeStore,
} from '../src/stores/index.ts';
import type {
  MusicSearchResults,
  MusicTrack,
  YouTubeTrackMetadata,
} from '../src/types/index.ts';

function makeLocalTrack(overrides: Partial<MusicTrack> = {}): MusicTrack {
  return {
    id: 'mtrk-local-1',
    sourceId: 'local',
    folderId: 'mfld-1',
    title: 'Starlight',
    artistId: 'mart-1',
    artistName: 'Muse',
    albumId: 'malb-1',
    albumTitle: 'Black Holes',
    albumArtist: 'Muse',
    genre: 'Rock',
    trackNumber: 2,
    discNumber: 1,
    year: 2006,
    durationMs: 240_000,
    formatContainer: 'flac',
    codec: 'flac',
    formatStatus: 'supported',
    fileStatus: 'ready',
    inLibrary: true,
    isFavorite: false,
    artworkCacheKey: null,
    lastError: null,
    createdAt: '2026-12-30T00:00:00Z',
    updatedAt: '2026-12-30T00:00:00Z',
    ...overrides,
  };
}

const SAMPLE_LOCAL_RESULTS: MusicSearchResults = {
  query: 'star',
  usedFts: true,
  tracks: [makeLocalTrack()],
  albums: [],
  artists: [],
  playlists: [],
};

const SAMPLE_YT_RESULTS: YouTubeTrackMetadata[] = [
  {
    videoId: 'ytvid000001',
    title: 'Starboy',
    artist: 'The Weeknd',
    album: 'Starboy Album',
    durationMs: 230_000,
    thumbnailUrl: 'https://yt3.googleusercontent.com/starboy=w120-h120',
    albumBrowseId: 'MPREb_starboy01',
    artistBrowseId: 'UC_weeknd00001',
  },
  {
    videoId: 'ytvid000002',
    title: 'Starlight Live',
    artist: 'The Weeknd',
    album: 'Starboy Album',
    durationMs: 215_000,
    thumbnailUrl: 'https://yt3.googleusercontent.com/starlight=w120-h120',
    albumBrowseId: 'MPREb_starboy01',
    artistBrowseId: 'UC_weeknd00001',
  },
];

function renderPanel(
  overrides: Partial<Parameters<typeof UnifiedSearchResults>[0]> = {},
): string {
  return renderToStaticMarkup(
    createElement(UnifiedSearchResults, {
      query: 'star',
      filter: 'all' as UnifiedSearchFilter,
      category: 'all' as UnifiedSearchCategory,
      onFilterChange: () => {},
      onCategoryChange: () => {},
      onClose: () => {},
      localResults: SAMPLE_LOCAL_RESULTS,
      localSearching: false,
      ytResults: SAMPLE_YT_RESULTS,
      ytSearching: false,
      ytError: null,
      ytStatus: {
        available: true,
        source: 'path',
        version: '2026.12.12',
        customPath: null,
        errorCode: null,
        errorMessage: null,
      },
      loadingVideoId: null,
      currentTrackId: 'mtrk-local-1',
      currentTitle: 'Starlight',
      currentArtist: 'Muse',
      isAudioPlaying: true,
      onPlayLocalTrack: () => {},
      onOpenLocalAlbum: () => {},
      onOpenLocalArtist: () => {},
      onOpenPlaylists: () => {},
      onPlayYouTubeTrack: () => {},
      onOpenYouTubeAlbum: () => {},
      onOpenYouTubeArtist: () => {},
      onRetryYouTube: () => {},
      ...overrides,
    }),
  );
}

describe('Unified Search results rendering', () => {
  it('renders Local Library strictly above YouTube Music in All mode with counts and no Playing text', () => {
    const html = renderPanel();
    const localIdx = html.indexOf('data-search-section="local"');
    const ytIdx = html.indexOf('data-search-section="youtube_music"');

    expect(localIdx).toBeGreaterThan(-1);
    expect(ytIdx).toBeGreaterThan(localIdx);
    expect(html).toContain('Starlight');
    expect(html).toContain('Starboy');
    expect(html).toContain('>All<');
    expect(html).toContain('>3<');
    expect(html).toContain('>Local<');
    expect(html).toContain('>1<');
    expect(html).toContain('>YouTube Music<');
    expect(html).toContain('>2<');
    expect(html).toContain('aria-current="true"');
    expect(html).not.toMatch(/\bNow Playing\b/i);
    expect(html).not.toMatch(/>\s*Playing\s*</i);
  });

  it('derives deduplicated Albums and Artists from YouTube results with verified browseIds', () => {
    const derived = deriveYouTubeBrowseMatches(SAMPLE_YT_RESULTS);
    expect(derived.albums).toHaveLength(1);
    expect(derived.albums[0].key).toBe('MPREb_starboy01');
    expect(derived.artists).toHaveLength(1);
    expect(derived.artists[0].key).toBe('UC_weeknd00001');

    const html = renderPanel({ filter: 'youtube_music' });
    expect(html).toContain('Starboy Album');
    expect(html).toContain('The Weeknd');
    expect(html).not.toContain('data-search-section="local"');
  });

  it('collapses Local section into a calm single row when local has no hits and YouTube is present', () => {
    const html = renderPanel({
      localResults: {
        query: 'starboy',
        usedFts: true,
        tracks: [],
        albums: [],
        artists: [],
        playlists: [],
      },
    });
    expect(html).toContain('No matches in local library');
    expect(html).toContain('Starboy');
  });

  it('filters sections cleanly for Local and YouTube Music pills', () => {
    const localOnly = renderPanel({ filter: 'local' });
    expect(localOnly).toContain('data-search-section="local"');
    expect(localOnly).not.toContain('data-search-section="youtube_music"');
    expect(localOnly).toContain('Starlight');
    expect(localOnly).not.toContain('Starboy');

    const ytOnly = renderPanel({ filter: 'youtube_music' });
    expect(ytOnly).not.toContain('data-search-section="local"');
    expect(ytOnly).toContain('data-search-section="youtube_music"');
    expect(ytOnly).toContain('Starboy');
  });

  it('isolates YouTube errors with a Retry button while preserving Local Library results', () => {
    const html = renderPanel({
      ytResults: [],
      ytError: 'Network unreachable.',
    });
    expect(html).toContain('Starlight');
    expect(html).toContain('Network unreachable.');
    expect(html).toContain('Retry');
  });

  it('keeps TrackRow active state accessible without Playing text', () => {
    const html = renderToStaticMarkup(
      createElement(TrackRow, {
        track: makeLocalTrack(),
        artwork: null,
        isCurrent: true,
        isPlaying: true,
        onPlay: () => {},
        onPlayNext: () => {},
        onAddToQueue: () => {},
        onToggleFavorite: () => {},
      }),
    );
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('Pause Starlight');
    expect(html).not.toMatch(/\bNow Playing\b/i);
    expect(html).not.toMatch(/>\s*Playing\s*</i);
  });
});

describe('Unified Search race guards, error isolation, and canonical sourceId', () => {
  beforeEach(() => {
    resetServices();
    useMusicLibraryStore.setState({ searchQuery: '', searchResults: null });
    useYouTubeStore.setState({
      searchQuery: '',
      searchResults: [],
      searching: false,
      searchError: null,
    });
  });

  it('ignores stale out-of-order responses for both Local and YouTube Music searches', async () => {
    let resolveLocalFirst!: (v: MusicSearchResults) => void;
    let resolveLocalSecond!: (v: MusicSearchResults) => void;
    let resolveYtFirst!: (v: YouTubeTrackMetadata[]) => void;
    let resolveYtSecond!: (v: YouTubeTrackMetadata[]) => void;

    const base = createInMemoryServiceRegistry();
    const localSearch = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<MusicSearchResults>((r) => { resolveLocalFirst = r; }),
      )
      .mockImplementationOnce(
        () => new Promise<MusicSearchResults>((r) => { resolveLocalSecond = r; }),
      );
    const ytSearch = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<YouTubeTrackMetadata[]>((r) => { resolveYtFirst = r; }),
      )
      .mockImplementationOnce(
        () => new Promise<YouTubeTrackMetadata[]>((r) => { resolveYtSecond = r; }),
      );

    setServices({
      ...base,
      music: { ...base.music, search: localSearch },
      youtube: { ...createInMemoryYouTubeClient(), searchSongs: ytSearch },
    });

    const pLocal1 = useMusicLibraryStore.getState().search('old');
    const pLocal2 = useMusicLibraryStore.getState().search('new');
    resolveLocalSecond({
      query: 'new',
      usedFts: true,
      tracks: [makeLocalTrack({ title: 'Newest Local' })],
      albums: [],
      artists: [],
      playlists: [],
    });
    await pLocal2;
    resolveLocalFirst({
      query: 'old',
      usedFts: true,
      tracks: [makeLocalTrack({ title: 'Stale Local' })],
      albums: [],
      artists: [],
      playlists: [],
    });
    await pLocal1;

    expect(useMusicLibraryStore.getState().searchResults?.tracks[0]?.title).toBe('Newest Local');

    const pYt1 = useYouTubeStore.getState().searchSongs('old');
    const pYt2 = useYouTubeStore.getState().searchSongs('new');
    resolveYtSecond([{ ...SAMPLE_YT_RESULTS[0], title: 'Newest YT' }]);
    await pYt2;
    resolveYtFirst([{ ...SAMPLE_YT_RESULTS[0], title: 'Stale YT' }]);
    await pYt1;

    expect(useYouTubeStore.getState().searchResults[0]?.title).toBe('Newest YT');
  });

  it('keeps Local search results intact when YouTube search fails', async () => {
    const base = createInMemoryServiceRegistry();
    setServices({
      ...base,
      music: {
        ...base.music,
        search: vi.fn().mockResolvedValue(SAMPLE_LOCAL_RESULTS),
      },
      youtube: {
        ...createInMemoryYouTubeClient(),
        searchSongs: vi.fn().mockRejectedValue(new Error('Offline mode')),
      },
    });

    await Promise.all([
      useMusicLibraryStore.getState().search('star'),
      useYouTubeStore.getState().searchSongs('star'),
    ]);

    expect(useMusicLibraryStore.getState().searchResults?.tracks).toHaveLength(1);
    expect(useYouTubeStore.getState().searchError).toBe('Offline mode');
  });

  it('passes canonical sourceId when selecting a local track after a YouTube session', async () => {
    const base = createInMemoryServiceRegistry();
    const localTrack = await base.music.createTrack({
      sourceId: 'local',
      title: 'Starlight',
      artistName: 'Muse',
      albumTitle: 'Black Holes',
      fileStatus: 'ready',
      inLibrary: true,
      primaryAsset: {
        filePath: 'C:/Music/starlight.flac',
        formatContainer: 'flac',
        codec: 'flac',
        isPrimary: true,
        status: 'ready',
      },
    });
    const selectSpy = vi.fn(base.playback.selectTrack);
    setServices({
      ...base,
      playback: { ...base.playback, selectTrack: selectSpy },
      youtube: createInMemoryYouTubeClient({ initialCatalog: SAMPLE_YT_RESULTS }),
    });

    await useYouTubeStore.getState().playTrack(SAMPLE_YT_RESULTS[0]);
    expect(usePlaybackStore.getState().activeSourceId).toBe('youtube_music');

    await usePlaybackStore
      .getState()
      .selectTrack(localTrack.id, { startPlaying: true, sourceId: 'local' });

    expect(selectSpy).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: 'local', trackId: localTrack.id, startPlaying: true }),
    );
    expect(usePlaybackStore.getState().activeSourceId).toBe('local');
  });
});

describe('Category filter chips and RECENT SEARCHES', () => {
  function createMockStorage(): SearchStorageLike {
    const data = new Map<string, string>();
    return {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => {
        data.set(k, v);
      },
      removeItem: (k) => {
        data.delete(k);
      },
    };
  }

  it('renders all 6 category chips and filters Songs, Albums, Artists, Genres, and Playlists', () => {
    const fullResults: MusicSearchResults = {
      query: 'rock',
      usedFts: true,
      tracks: [makeLocalTrack({ id: 't1', title: 'Rock Song', genre: 'Alt Rock' })],
      albums: [
        {
          id: 'alb1',
          title: 'Rock Album',
          artistId: 'art1',
          albumArtist: 'Muse',
          year: 2006,
          groupingSource: 'metadata',
          trackCount: 1,
          artworkCacheKey: null,
          createdAt: '2026-12-30T00:00:00Z',
          updatedAt: '2026-12-30T00:00:00Z',
        },
      ],
      artists: [
        {
          id: 'art1',
          name: 'Rock Artist',
          albumCount: 1,
          trackCount: 1,
          artworkCacheKey: null,
          artworkSource: null,
          artworkAttribution: null,
          artworkSourceUrl: null,
          createdAt: '2026-12-30T00:00:00Z',
          updatedAt: '2026-12-30T00:00:00Z',
        },
      ],
      playlists: [
        {
          id: 'pl1',
          name: 'Rock Mix',
          description: '',
          entryCount: 3,
          customArtworkCacheKey: null,
          createdAt: '2026-12-30T00:00:00Z',
          updatedAt: '2026-12-30T00:00:00Z',
        },
      ],
    };

    const allHtml = renderPanel({ query: 'rock', localResults: fullResults });
    for (const label of ['All', 'Songs', 'Albums', 'Artists', 'Genres', 'Playlists']) {
      expect(allHtml).toContain(`>${label}<`);
    }

    const songsHtml = renderPanel({ query: 'rock', category: 'songs', localResults: fullResults });
    expect(songsHtml).toContain('Rock Song');
    expect(songsHtml).not.toContain('Rock Album');
    expect(songsHtml).not.toContain('Rock Mix');

    const albumsHtml = renderPanel({ query: 'rock', category: 'albums', localResults: fullResults });
    expect(albumsHtml).toContain('Rock Album');
    expect(albumsHtml).not.toContain('Rock Song');

    const artistsHtml = renderPanel({
      query: 'rock',
      category: 'artists',
      localResults: fullResults,
    });
    expect(artistsHtml).toContain('Rock Artist');
    expect(artistsHtml).not.toContain('Rock Song');

    const genres = deriveGenreMatches('rock', fullResults, fullResults.tracks);
    expect(genres).toHaveLength(1);
    expect(genres[0].name).toBe('Alt Rock');

    const genresYtOnly = renderPanel({
      query: 'rock',
      filter: 'youtube_music',
      category: 'genres',
      localResults: fullResults,
    });
    expect(genresYtOnly).toContain('Local Library only');

    const playlistsHtml = renderPanel({
      query: 'rock',
      category: 'playlists',
      localResults: fullResults,
    });
    expect(playlistsHtml).toContain('Rock Mix');
    expect(playlistsHtml).not.toContain('Rock Song');
  });

  it('persists max 8 deduplicated recent searches and supports remove/clear', () => {
    const storage = createMockStorage();
    let list: string[] = [];
    for (let i = 1; i <= 10; i++) {
      list = addRecentSearch(`query-${i}`, list, storage);
    }
    expect(list).toHaveLength(MAX_RECENT_SEARCHES);
    expect(list[0]).toBe('query-10');
    expect(readRecentSearches(storage)).toEqual(list);

    // Dedupes case-insensitively and promotes to top.
    list = addRecentSearch('QUERY-5', list, storage);
    expect(list[0]).toBe('QUERY-5');
    expect(list).toHaveLength(MAX_RECENT_SEARCHES);

    list = removeRecentSearch('query-5', list, storage);
    expect(list.some((x) => x.toLowerCase() === 'query-5')).toBe(false);

    const emptyHtml = renderPanel({ query: '', recentSearches: list });
    expect(emptyHtml).toContain('RECENT SEARCHES');
    expect(emptyHtml).toContain('Clear all');
    expect(emptyHtml).toContain('query-10');

    list = clearRecentSearches(storage);
    expect(list).toEqual([]);
    expect(readRecentSearches(storage)).toEqual([]);
  });
});

describe('PersistentPlayerBar status cleanup, volume drag, and overlay active sync', () => {
  beforeEach(() => {
    resetServices();
    setServices({
      ...createInMemoryServiceRegistry(),
      youtube: createInMemoryYouTubeClient({ initialCatalog: SAMPLE_YT_RESULTS }),
    });
    useAppStore.setState({ activeRoute: 'music', returnRoute: null });
    useMusicLibraryStore.setState({
      activeSubView: 'lyrics',
      listeningStatsOpen: false,
      searchOpen: false,
    });
    useYouTubeStore.setState({ browseTarget: null, loadingTrackVideoId: null });
  });

  it('does not render Paused, Playing, Stopped, or dangling dot beside artist and YT Music badge', () => {
    usePlaybackStore.setState({
      activeSourceId: 'youtube_music',
      queue: {
        sourceId: 'youtube_music',
        currentQueueItemId: null,
        currentTrackId: 'yttrk-1',
        currentSnapshotTitle: 'Starboy',
        currentSnapshotArtist: 'The Weeknd',
        currentSnapshotDurationMs: 230_000,
        positionMs: 0,
        shuffleEnabled: false,
        repeatMode: 'off',
        cycleGeneration: 0,
        historyPointerId: null,
        priorityItems: [],
        regularItems: [],
        updatedAt: '2026-12-30T00:00:00Z',
      },
      audio: {
        ...usePlaybackStore.getState().audio,
        state: 'paused',
        volume: 0.5,
        muted: false,
      },
    });

    const syncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_sub, getSnapshot) => getSnapshot());
    let html = '';
    try {
      html = renderToStaticMarkup(createElement(PersistentPlayerBar));
    } finally {
      syncSpy.mockRestore();
    }
    expect(html).toContain('The Weeknd');
    expect(html).toContain('YT Music');
    expect(html).not.toContain('· Paused');
    expect(html).not.toContain('· Playing');
    expect(html).not.toContain('· Stopped');
    expect(html).not.toMatch(/>\s*Paused\s*</);
    expect(html).not.toMatch(/>\s*Playing\s*</);
  });

  it('updates volume live without writing SQLite during drag, ignores backend echo, and persists once on commit', async () => {
    const base = createInMemoryServiceRegistry();
    const audioSetSpy = vi.fn(base.audio.setVolume);
    const dbSetSpy = vi.fn(base.playback.setSourceVolume);
    setServices({
      ...base,
      audio: { ...base.audio, setVolume: audioSetSpy },
      playback: { ...base.playback, setSourceVolume: dbSetSpy },
    });

    usePlaybackStore.setState({
      activeSourceId: 'youtube_music',
      sources: [
        {
          id: 'youtube_music',
          sourceType: 'youtube_music',
          displayName: 'YouTube Music',
          enabled: true,
          status: 'ready',
          volume: 50,
          muted: false,
          lastError: null,
          createdAt: '2026-12-30T00:00:00Z',
          updatedAt: '2026-12-30T00:00:00Z',
        },
      ],
      audio: {
        ...usePlaybackStore.getState().audio,
        volume: 0.5,
        muted: false,
      },
    });

    usePlaybackStore.getState().setVolumeDragging(true);
    usePlaybackStore.getState().setVolumeLive(78);

    expect(Math.round(usePlaybackStore.getState().audio.volume * 100)).toBe(78);
    expect(dbSetSpy).not.toHaveBeenCalled();

    // Backend echo arriving mid-drag must not pull the slider back.
    usePlaybackStore.getState().applyAudioSnapshot({
      ...usePlaybackStore.getState().audio,
      volume: 0.5,
      muted: false,
    });
    expect(Math.round(usePlaybackStore.getState().audio.volume * 100)).toBe(78);

    // Committing persists exactly once and clears dragging flag.
    await usePlaybackStore.getState().commitVolume(78);
    expect(usePlaybackStore.getState().isDraggingVolume).toBe(false);
    expect(dbSetSpy).toHaveBeenCalledTimes(1);
    expect(dbSetSpy).toHaveBeenCalledWith({
      sourceId: 'youtube_music',
      volume: 78,
      muted: false,
    });
    expect(audioSetSpy).toHaveBeenCalled();
  });

  it('clears active highlight on Lyrics/Queue buttons and MusicSubNav when any overlay is open and opens target in one click', () => {
    const activeNav = renderToStaticMarkup(
      createElement(MusicSubNav, {
        activeSubView: 'lyrics',
        activeSourceLabel: 'Local Library',
        queueCount: 2,
        hasActiveOverlay: false,
        onSelect: () => {},
      }),
    );
    expect(activeNav).toContain('aria-current="page"');

    const overlayNav = renderToStaticMarkup(
      createElement(MusicSubNav, {
        activeSubView: 'lyrics',
        activeSourceLabel: 'Local Library',
        queueCount: 2,
        hasActiveOverlay: true,
        onSelect: () => {},
      }),
    );
    expect(overlayNav).not.toContain('aria-current="page"');

    const renderBar = () => {
      const syncSpy = vi
        .spyOn(React, 'useSyncExternalStore')
        .mockImplementation((_sub, getSnapshot) => getSnapshot());
      try {
        return renderToStaticMarkup(createElement(PersistentPlayerBar));
      } finally {
        syncSpy.mockRestore();
      }
    };

    // No overlay open -> Lyrics button IS active.
    useMusicLibraryStore.setState({
      activeSubView: 'lyrics',
      listeningStatsOpen: false,
      searchOpen: false,
    });
    const barActiveLyrics = renderBar();
    expect(barActiveLyrics).toContain('aria-label="Close lyrics and go back" aria-pressed="true"');

    // Open listening stats overlay while underlying subView is `lyrics` -> BOTH buttons inactive.
    useMusicLibraryStore.setState({ listeningStatsOpen: true, searchOpen: false });
    const barWithStats = renderBar();
    expect(barWithStats).toContain('aria-label="Open lyrics and editor" aria-pressed="false"');
    expect(barWithStats).toContain('aria-label="Open queue" aria-pressed="false"');

    // Clicking Lyrics closes listeningStats overlay and shows Lyrics directly (not toggle-off).
    toggleMusicOverlayView('lyrics');
    expect(useMusicLibraryStore.getState().listeningStatsOpen).toBe(false);
    expect(useMusicLibraryStore.getState().activeSubView).toBe('lyrics');

    // Open Search overlay while on `queue` -> Queue button inactive; clicking Queue closes Search and keeps Queue.
    useMusicLibraryStore.setState({ activeSubView: 'queue', searchOpen: true });
    const barWithSearch = renderBar();
    expect(barWithSearch).toContain('aria-label="Open queue" aria-pressed="false"');

    toggleMusicOverlayView('queue');
    expect(useMusicLibraryStore.getState().searchOpen).toBe(false);
    expect(useMusicLibraryStore.getState().activeSubView).toBe('queue');
  });
});
