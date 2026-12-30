import { beforeEach, describe, expect, it } from 'vitest';
import { toggleMusicOverlayView } from '../src/hooks/usePlaybackShortcuts.ts';
import {
  createInMemoryServiceRegistry,
  createInMemoryYouTubeClient,
  createYouTubeClient,
  resetServices,
  setServices,
  type IpcInvoker,
} from '../src/services/index.ts';
import {
  navigateToTrackAlbumById,
  navigateToTrackArtistById,
  navigateToYouTubeTrackAlbum,
  navigateToYouTubeTrackArtist,
} from '../src/features/music/navigationHelpers.ts';
import {
  selectBestAutoLyricsCandidate,
  useAppStore,
  useLyricsStore,
  useMusicLibraryStore,
  usePlaybackStore,
  useYouTubeStore,
} from '../src/stores/index.ts';
import {
  isYouTubeTrackId,
  type ProviderLyricsCandidate,
  type YouTubeTrackMetadata,
} from '../src/types/index.ts';

const SAMPLE_TRACK: YouTubeTrackMetadata = {
  videoId: 'lYBUbBu4W08',
  title: 'Never Gonna Give You Up',
  artist: 'Rick Astley',
  album: 'Whenever You Need Somebody',
  durationMs: 214_000,
  thumbnailUrl: 'https://yt3.googleusercontent.com/cover=w120-h120',
};

describe('YouTube Music IPC client', () => {
  it('invokes all 12 typed backend commands with expected names and payloads', async () => {
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const invoker: IpcInvoker = async <T,>(cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      return {} as T;
    };

    const client = createYouTubeClient(invoker);
    await client.getYtdlpStatus();
    await client.setYtdlpCustomPath('C:\\tools\\yt-dlp.exe');
    await client.searchSongs('lofi', 10);
    await client.cancelSearch();
    await client.getCacheStats();
    await client.clearCache();
    await client.upsertTrack(SAMPLE_TRACK);
    await client.getTrackBrowseIds('lYBUbBu4W08');
    await client.resolveTrackBrowseIds('lYBUbBu4W08', 'Never Gonna Give You Up', 'Rick Astley');
    await client.listRecentAlbums(20);
    await client.listRecentArtists(20);
    await client.listSavedTracks(25, 0);
    await client.getExternalTrack('yttrk_1');
    await client.playTrack({ track: SAMPLE_TRACK, startPlaying: true });
    await client.enqueueTrack({ track: SAMPLE_TRACK, lane: 'priority' });
    await client.addToPlaylist({ playlistId: 'pl_1', track: SAMPLE_TRACK });

    expect(calls.map((c) => c.cmd)).toEqual([
      'youtube_get_ytdlp_status',
      'youtube_set_ytdlp_custom_path',
      'youtube_search_songs',
      'youtube_cancel_search',
      'youtube_get_cache_stats',
      'youtube_clear_cache',
      'youtube_upsert_track',
      'youtube_get_track_browse_ids',
      'youtube_resolve_track_browse_ids',
      'youtube_list_recent_albums',
      'youtube_list_recent_artists',
      'youtube_list_saved_tracks',
      'youtube_get_external_track',
      'youtube_play_track',
      'youtube_enqueue_track',
      'youtube_add_to_playlist',
    ]);
    expect(calls[2].args).toEqual({ query: 'lofi', limit: 10 });
  });
});

describe('In-memory YouTube adapter and validation', () => {
  it('validates videoId and rejects forbidden stream URLs or cache paths', async () => {
    const adapter = createInMemoryYouTubeClient({ initialCatalog: [SAMPLE_TRACK] });

    await expect(
      adapter.upsertTrack({ ...SAMPLE_TRACK, videoId: 'bad' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      adapter.upsertTrack({
        ...SAMPLE_TRACK,
        thumbnailUrl: 'https://rr1---sn-a.googlevideo.com/videoplayback?itag=251',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      adapter.upsertTrack({
        ...SAMPLE_TRACK,
        thumbnailUrl: 'https://example.com/stream_cache/track.webm',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('upserts idempotently, searches catalog, reports custom path, and clears cache', async () => {
    const adapter = createInMemoryYouTubeClient({
      initialCatalog: [SAMPLE_TRACK],
      ytdlpAvailable: false,
    });

    const missing = await adapter.getYtdlpStatus();
    expect(missing.available).toBe(false);
    expect(missing.errorCode).toBe('YTDLP_NOT_FOUND');

    const custom = await adapter.setYtdlpCustomPath('C:\\bin\\yt-dlp.exe');
    expect(custom.available).toBe(true);
    expect(custom.source).toBe('custom');

    const found = await adapter.searchSongs('never gonna');
    expect(found).toHaveLength(1);
    expect(found[0].videoId).toBe(SAMPLE_TRACK.videoId);

    const a = await adapter.upsertTrack(SAMPLE_TRACK);
    const b = await adapter.upsertTrack(SAMPLE_TRACK);
    expect(a.trackId).toBe(b.trackId);
    expect(isYouTubeTrackId(a.trackId)).toBe(true);

    await adapter.playTrack({ track: SAMPLE_TRACK });
    expect((await adapter.getCacheStats()).entryCount).toBe(1);
    expect((await adapter.clearCache()).entryCount).toBe(0);
  });
});

describe('YouTube store, Lyrics guidance, and Playback artwork integration', () => {
  beforeEach(() => {
    resetServices();
    const base = createInMemoryServiceRegistry();
    setServices({
      ...base,
      youtube: createInMemoryYouTubeClient({ initialCatalog: [SAMPLE_TRACK] }),
    });
    useYouTubeStore.setState({
      ytdlpStatus: null,
      cacheStats: null,
      searchQuery: '',
      searchResults: [],
      searching: false,
      searchError: null,
      loadingTrackVideoId: null,
      actionError: null,
    });
    usePlaybackStore.setState({ currentTrackArtwork: null });
  });

  it('searches, plays, resolves thumbnail artwork, and avoids local lyrics error', async () => {
    await useYouTubeStore.getState().searchSongs('rick');
    expect(useYouTubeStore.getState().searchResults).toHaveLength(1);

    const ok = await useYouTubeStore.getState().playTrack(SAMPLE_TRACK);
    expect(ok).toBe(true);

    const activeTrackId = usePlaybackStore.getState().queue?.currentTrackId;
    expect(activeTrackId).toBeTruthy();
    expect(isYouTubeTrackId(activeTrackId)).toBe(true);

    await usePlaybackStore.getState().refreshCurrentArtwork(activeTrackId!);
    expect(usePlaybackStore.getState().currentTrackArtwork?.protocolUrl).toBe(
      SAMPLE_TRACK.thumbnailUrl,
    );

    await useLyricsStore.getState().loadForTrack(activeTrackId!, { refreshLocal: true });
    expect(useLyricsStore.getState().localResolution?.statusDetail).toContain('LRCLIB');
    expect(useLyricsStore.getState().localResolution?.statusDetail).not.toContain(
      'No local audio file',
    );
  });
});

describe('Auto-fetch lyrics candidate selection', () => {
  const makeCandidate = (
    overrides: Partial<ProviderLyricsCandidate>,
  ): ProviderLyricsCandidate => ({
    providerId: 'lrclib',
    providerName: 'LRCLIB',
    providerTrackRef: 'ref-1',
    sourceUrl: null,
    attribution: null,
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    album: null,
    durationMs: 214_000,
    status: 'available',
    syncKind: 'plain',
    rawFormat: null,
    rawText: 'Some lyrics',
    parsed: null,
    language: 'en',
    instrumentalEvidence: null,
    matchConfidence: 'strong',
    matchScore: 90,
    warnings: [],
    ...overrides,
  });

  it('prefers synced lyrics within 5s duration tolerance over plain lyrics', () => {
    const plain = makeCandidate({ providerTrackRef: 'plain', syncKind: 'plain', matchScore: 99 });
    const syncedFar = makeCandidate({
      providerTrackRef: 'synced-far',
      syncKind: 'line_synced',
      durationMs: 230_000,
    });
    const syncedClose = makeCandidate({
      providerTrackRef: 'synced-close',
      syncKind: 'line_synced',
      durationMs: 216_500,
      matchScore: 80,
    });
    const winner = selectBestAutoLyricsCandidate([plain, syncedFar, syncedClose], 214_000);
    expect(winner?.providerTrackRef).toBe('synced-close');
  });

  it('falls back to highest-scoring plain lyrics when no synced candidate exists', () => {
    const p1 = makeCandidate({ providerTrackRef: 'p1', syncKind: 'plain', matchScore: 70 });
    const p2 = makeCandidate({ providerTrackRef: 'p2', syncKind: 'plain', matchScore: 95 });
    expect(selectBestAutoLyricsCandidate([p1, p2], 214_000)?.providerTrackRef).toBe('p2');
  });
});

describe('Album and Artist navigation helpers (local & YouTube Music)', () => {
  const WITH_BROWSE: YouTubeTrackMetadata = {
    ...SAMPLE_TRACK,
    albumBrowseId: 'MPREb_dcYZhAh5urI',
    artistBrowseId: 'UCwZEU0wAwIyZb4x5G_KJp2w',
  };

  beforeEach(() => {
    resetServices();
    const base = createInMemoryServiceRegistry();
    setServices({
      ...base,
      youtube: createInMemoryYouTubeClient({ initialCatalog: [WITH_BROWSE] }),
    });
    useYouTubeStore.setState({
      browseTarget: null,
      browseHistory: [],
      albumDetail: null,
      artistDetail: null,
      requestedSearchDraft: null,
    });
    useMusicLibraryStore.setState({
      pendingAlbumId: null,
      pendingArtistId: null,
    });
    useAppStore.setState({ activeRoute: 'dashboard' });
  });

  it('recognizes canonical Rust yttrk- prefix and rejects underscore variant', () => {
    expect(isYouTubeTrackId('yttrk-12345678-aaaa-bbbb-cccc-1234567890ab')).toBe(true);
    expect(isYouTubeTrackId('yttrk_legacy')).toBe(false);
  });

  it('navigates directly to YouTube Album/Artist detail when browseIds exist', async () => {
    const albRes = await navigateToYouTubeTrackAlbum(WITH_BROWSE);
    expect(albRes).toBe('detail');
    expect(useAppStore.getState().activeRoute).toBe('music');
    expect(useYouTubeStore.getState().browseTarget).toEqual({
      kind: 'album',
      browseId: 'MPREb_dcYZhAh5urI',
    });

    const artRes = await navigateToYouTubeTrackArtist(WITH_BROWSE);
    expect(artRes).toBe('detail');
    expect(useYouTubeStore.getState().browseTarget).toEqual({
      kind: 'artist',
      browseId: 'UCwZEU0wAwIyZb4x5G_KJp2w',
    });
  });

  it('resolves browseIds for saved yttrk- tracks and falls back to search when missing', async () => {
    const saved = await createInMemoryYouTubeClient({ initialCatalog: [WITH_BROWSE] }).upsertTrack(
      WITH_BROWSE,
    );
    const base = createInMemoryServiceRegistry();
    const ytWithSaved = createInMemoryYouTubeClient({ initialCatalog: [WITH_BROWSE] });
    const realSaved = await ytWithSaved.upsertTrack(WITH_BROWSE);
    setServices({ ...base, youtube: ytWithSaved });
    expect(saved.trackId.startsWith('yttrk-')).toBe(true);

    const res = await navigateToTrackAlbumById(realSaved.trackId, {
      title: realSaved.title,
      artist: realSaved.artist,
    });
    expect(res).toBe('detail');
    expect(useYouTubeStore.getState().browseTarget?.browseId).toBe('MPREb_dcYZhAh5urI');

    // Without browseIds in catalog, falls back cleanly to YouTube Music search tab.
    const emptyYt = createInMemoryYouTubeClient({ initialCatalog: [] });
    const fallbackSaved = await emptyYt.upsertTrack({
      ...SAMPLE_TRACK,
      videoId: 'zzzzzzzzzzz',
      album: 'Fallback Album Name',
    });
    setServices({ ...base, youtube: emptyYt });
    const fbAlb = await navigateToTrackAlbumById(fallbackSaved.trackId);
    expect(fbAlb).toBe('search');
    expect(useYouTubeStore.getState().requestedSearchDraft?.query).toBe('Fallback Album Name');

    const fbArt = await navigateToTrackArtistById(fallbackSaved.trackId);
    expect(fbArt).toBe('search');
    expect(useYouTubeStore.getState().requestedSearchDraft?.query).toBe('Rick Astley');
  });

  it('navigates local tracks to local Album/Artist detail views', async () => {
    const albRes = await navigateToTrackAlbumById('mtrk-local-1', { albumId: 'malb-1' });
    expect(albRes).toBe('detail');
    expect(useAppStore.getState().activeRoute).toBe('music');
    expect(useMusicLibraryStore.getState().pendingAlbumId).toBe('malb-1');

    const artRes = await navigateToTrackArtistById('mtrk-local-1', { artistId: 'mart-1' });
    expect(artRes).toBe('detail');
    expect(useMusicLibraryStore.getState().pendingArtistId).toBe('mart-1');
  });

  it('caps recent YouTube Albums/Artists at 20, deduplicates, skips missing albums, and isolates local library', async () => {
    const manyTracks: YouTubeTrackMetadata[] = Array.from({ length: 24 }, (_, idx) => {
      const suffix = String(idx).padStart(2, '0');
      return {
        videoId: `vid000000${suffix}`,
        title: `Song ${suffix}`,
        artist: idx === 23 ? 'Artist 00' : `Artist ${suffix}`,
        album: idx === 22 ? null : `Album ${suffix}`,
        durationMs: 180_000,
        thumbnailUrl: 'https://yt3.googleusercontent.com/cover=w544-h544',
        albumBrowseId: idx === 22 ? null : `MPREb_alb_${suffix}`,
        artistBrowseId: idx === 23 ? 'UC_artist_00' : `UC_artist_${suffix}`,
      };
    });

    const base = createInMemoryServiceRegistry();
    const yt = createInMemoryYouTubeClient({ initialCatalog: manyTracks });
    for (const track of manyTracks) {
      await yt.playTrack({ track, startPlaying: true });
    }
    setServices({ ...base, youtube: yt });

    const albums = await yt.listRecentAlbums(50);
    expect(albums.length).toBe(20);
    expect(albums.every((a) => a.title !== '' && a.title.toLowerCase() !== 'unknown album')).toBe(
      true,
    );

    const artists = await yt.listRecentArtists(50);
    expect(artists.length).toBe(20);
    const dedupArtist = artists.find((a) => a.browseId === 'UC_artist_00');
    expect(dedupArtist?.trackCount).toBe(2);

    // Local Your Library remains completely empty/isolated.
    const localTracks = await base.music.listTracks();
    expect(localTracks.total).toBe(0);
  });

  it('clears YouTube browse overlay when toggling Lyrics or Queue and preserves toggle-back', () => {
    useAppStore.setState({ activeRoute: 'music', returnRoute: null });
    useMusicLibraryStore.setState({ activeSubView: 'albums' });
    useYouTubeStore.setState({
      browseTarget: { kind: 'album', browseId: 'MPREb_dcYZhAh5urI' },
    });

    toggleMusicOverlayView('lyrics');
    expect(useYouTubeStore.getState().browseTarget).toBeNull();
    expect(useMusicLibraryStore.getState().activeSubView).toBe('lyrics');
    expect(useAppStore.getState().returnRoute).toEqual({
      route: 'music',
      musicSubView: 'albums',
    });

    // Switching straight to Queue while another YouTube overlay pops up still clears overlay.
    useYouTubeStore.setState({
      browseTarget: { kind: 'artist', browseId: 'UCwZEU0wAwIyZb4x5G_KJp2w' },
    });
    toggleMusicOverlayView('queue');
    expect(useYouTubeStore.getState().browseTarget).toBeNull();
    expect(useMusicLibraryStore.getState().activeSubView).toBe('queue');

    // Toggle Queue off -> returns cleanly to original view (`albums`).
    toggleMusicOverlayView('queue');
    expect(useMusicLibraryStore.getState().activeSubView).toBe('albums');
    expect(useAppStore.getState().returnRoute).toBeNull();
  });
});
