import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildArtworkUrl } from '../src/features/music/index.ts';
import {
  buildArtworkProtocolUrl,
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useMusicLibraryStore, usePlaybackStore } from '../src/stores/index.ts';
import type {
  MusicAlbumSummary,
  MusicPage,
  ResolvedArtwork,
  ScanJobSnapshot,
} from '../src/types/index.ts';

describe('M.8.6 Music Workspace bugfix regressions', () => {
  beforeEach(() => {
    resetServices();
    usePlaybackStore.setState({
      initialized: false,
      loading: false,
      error: null,
      notification: null,
      activeSourceId: 'local',
      sources: [],
      queue: null,
      currentTrackArtwork: null,
      devices: [],
    });
    useMusicLibraryStore.setState({
      initialized: false,
      activeSubView: 'home',
      settings: null,
      viewPreferences: {},
      folders: [],
      tracksPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      albumsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      artistsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      playlists: [],
      activePlaylist: null,
      activeScanJob: null,
      scanJobs: [],
      artworkByTrackId: {},
      artworkOrder: [],
      error: null,
    });
  });

  it('builds Windows WebView2 and non-Windows artwork custom-protocol URLs consistently', () => {
    const key = `art_${'f'.repeat(64)}`;
    expect(buildArtworkProtocolUrl(key, true)).toBe(`http://orbit-artwork.localhost/${key}`);
    expect(buildArtworkUrl(key, true)).toBe(`http://orbit-artwork.localhost/${key}`);
    expect(buildArtworkProtocolUrl(key, false)).toBe(`orbit-artwork://localhost/${key}`);
    expect(buildArtworkUrl(key, false)).toBe(`orbit-artwork://localhost/${key}`);
  });

  it('refreshes folders, tracks, albums, and artists when a scan completes and ignores duplicate completed events', async () => {
    const registry = createInMemoryServiceRegistry();
    const listAlbumsSpy = vi.spyOn(registry.music, 'listAlbums');
    const listArtistsSpy = vi.spyOn(registry.music, 'listArtists');
    const listTracksSpy = vi.spyOn(registry.music, 'listTracks');
    const listFoldersSpy = vi.spyOn(registry.music, 'listFolders');
    setServices(registry);

    await registry.music.createTrack({
      title: 'Langit Jingga Pukul Lima',
      artistName: 'Alkateri',
      albumTitle: 'Berputar di Pukul Lima',
      year: 2026,
      genre: 'Pop',
      trackNumber: 2,
      discNumber: 1,
    });

    const completedJob: ScanJobSnapshot = {
      id: 'mscan_m86_unique_1',
      folderId: null,
      scanMode: 'full',
      status: 'completed',
      discoveredCount: 1,
      indexedCount: 1,
      skippedCount: 0,
      failedCount: 0,
      currentPath: null,
      errors: [],
      startedAt: '2026-12-30T04:00:00.000Z',
      finishedAt: '2026-12-30T04:00:01.000Z',
      updatedAt: '2026-12-30T04:00:01.000Z',
    };

    useMusicLibraryStore.getState().applyScanProgress(completedJob);
    await new Promise((r) => setTimeout(r, 20));

    expect(listFoldersSpy).toHaveBeenCalledTimes(1);
    expect(listTracksSpy).toHaveBeenCalledTimes(1);
    expect(listAlbumsSpy).toHaveBeenCalledTimes(1);
    expect(listArtistsSpy).toHaveBeenCalledTimes(1);

    expect(useMusicLibraryStore.getState().tracksPage.total).toBe(1);
    expect(useMusicLibraryStore.getState().albumsPage.total).toBe(1);
    expect(useMusicLibraryStore.getState().albumsPage.items[0]?.title).toBe(
      'Berputar di Pukul Lima',
    );
    expect(useMusicLibraryStore.getState().artistsPage.total).toBe(1);
    expect(useMusicLibraryStore.getState().artistsPage.items[0]?.name).toBe('Alkateri');

    // Duplicate terminal event for the exact same job ID must not re-fetch redundantly.
    useMusicLibraryStore.getState().applyScanProgress(completedJob);
    await new Promise((r) => setTimeout(r, 20));
    expect(listAlbumsSpy).toHaveBeenCalledTimes(1);
    expect(listArtistsSpy).toHaveBeenCalledTimes(1);
  });

  it('refreshes albums, artists, and track relation IDs after metadata edits', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const track = await registry.music.createTrack({
      title: 'Langit',
      artistName: 'Old Artist',
      albumTitle: 'Old Album',
    });

    await useMusicLibraryStore.getState().hydrate();
    expect(useMusicLibraryStore.getState().albumsPage.items[0]?.title).toBe('Old Album');
    expect(useMusicLibraryStore.getState().artistsPage.items[0]?.name).toBe('Old Artist');

    const res = await useMusicLibraryStore.getState().updateTrackMetadata({
      trackId: track.id,
      mode: 'database_only',
      patch: {
        artistName: 'Alkateri',
        albumTitle: 'Berputar di Pukul Lima',
      },
    });
    expect(res).not.toBeNull();

    const updatedItem = useMusicLibraryStore
      .getState()
      .tracksPage.items.find((t) => t.id === track.id);
    expect(updatedItem?.artistName).toBe('Alkateri');
    expect(updatedItem?.albumTitle).toBe('Berputar di Pukul Lima');
    expect(updatedItem?.artistId).toBe(res?.track.artistId);
    expect(updatedItem?.albumId).toBe(res?.track.albumId);

    const albumTitles = useMusicLibraryStore.getState().albumsPage.items.map((a) => a.title);
    const artistNames = useMusicLibraryStore.getState().artistsPage.items.map((a) => a.name);
    expect(albumTitles).toContain('Berputar di Pukul Lima');
    expect(artistNames).toContain('Alkateri');
  });

  it('prevents stale loadAlbumsPage responses from overwriting newer selections', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    let resolveFirst!: (val: MusicPage<MusicAlbumSummary>) => void;
    let resolveSecond!: (val: MusicPage<MusicAlbumSummary>) => void;
    let call = 0;

    vi.spyOn(registry.music, 'listAlbums').mockImplementation(() => {
      call += 1;
      if (call === 1) {
        return new Promise((r) => {
          resolveFirst = r;
        });
      }
      return new Promise((r) => {
        resolveSecond = r;
      });
    });

    const p1 = useMusicLibraryStore.getState().loadAlbumsPage(true, 'old');
    const p2 = useMusicLibraryStore.getState().loadAlbumsPage(true, 'new');

    resolveSecond({
      items: [
        {
          id: 'malb_new',
          title: 'New Album',
          artistId: null,
          albumArtist: null,
          year: 2026,
          groupingSource: 'metadata',
          artworkCacheKey: null,
          trackCount: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      total: 1,
      limit: 50,
      offset: 0,
      hasMore: false,
    });
    await p2;

    resolveFirst({
      items: [
        {
          id: 'malb_old',
          title: 'Stale Album',
          artistId: null,
          albumArtist: null,
          year: 2020,
          groupingSource: 'metadata',
          artworkCacheKey: null,
          trackCount: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      total: 1,
      limit: 50,
      offset: 0,
      hasMore: false,
    });
    await p1;

    expect(useMusicLibraryStore.getState().albumsPage.items[0]?.title).toBe('New Album');
  });

  it('deduplicates concurrent artwork requests, prevents endless retries on failure, and syncs active playback on refresh', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const track = await registry.music.createTrack({
      title: 'Cover Track',
      artistName: 'Alkateri',
      albumTitle: 'Berputar di Pukul Lima',
    });
    await usePlaybackStore.getState().hydrate();
    await useMusicLibraryStore.getState().hydrate();
    await usePlaybackStore.getState().selectTrack(track.id, { startPlaying: false });

    // 1. Deduplicate concurrent in-flight resolution requests
    let resolveArt!: (val: ResolvedArtwork) => void;
    const artKey = `art_${'b'.repeat(64)}`;
    const resolveSpy = vi.spyOn(registry.media, 'resolveTrackArtwork').mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveArt = r;
        }),
    );

    const r1 = useMusicLibraryStore.getState().resolveTrackArtwork(track.id);
    const r2 = useMusicLibraryStore.getState().resolveTrackArtwork(track.id);
    expect(resolveSpy).toHaveBeenCalledTimes(1);

    resolveArt({
      trackId: track.id,
      origin: 'track',
      cacheKey: artKey,
      protocolUrl: buildArtworkProtocolUrl(artKey),
      mimeType: 'image/jpeg',
      byteSize: 2048,
      widthPx: 300,
      heightPx: 300,
      isPlaceholder: false,
    });
    const [res1, res2] = await Promise.all([r1, r2]);
    expect(res1?.cacheKey).toBe(artKey);
    expect(res2?.cacheKey).toBe(artKey);

    // 2. Refresh updates tracksPage artworkCacheKey and refreshes active playback artwork
    const refreshArtSpy = vi.spyOn(registry.media, 'refreshTrackArtwork').mockResolvedValueOnce({
      trackId: track.id,
      origin: 'track',
      cacheKey: artKey,
      protocolUrl: buildArtworkProtocolUrl(artKey),
      mimeType: 'image/jpeg',
      byteSize: 2048,
      widthPx: 300,
      heightPx: 300,
      isPlaceholder: false,
    });
    const playbackResolveSpy = vi
      .spyOn(registry.media, 'resolveTrackArtwork')
      .mockResolvedValue({
        trackId: track.id,
        origin: 'track',
        cacheKey: artKey,
        protocolUrl: buildArtworkProtocolUrl(artKey),
        mimeType: 'image/jpeg',
        byteSize: 2048,
        widthPx: 300,
        heightPx: 300,
        isPlaceholder: false,
      });

    await useMusicLibraryStore.getState().refreshTrackArtwork(track.id);
    await new Promise((r) => setTimeout(r, 15));
    expect(refreshArtSpy).toHaveBeenCalledTimes(1);
    expect(useMusicLibraryStore.getState().tracksPage.items[0]?.artworkCacheKey).toBe(artKey);
    expect(playbackResolveSpy).toHaveBeenCalledWith(track.id);

    // 3. Failure does not cause infinite retries on repeated resolveTrackArtwork calls
    const failingTrack = await registry.music.createTrack({
      title: 'Broken Art',
      artistName: 'Test',
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failSpy = vi
      .spyOn(registry.media, 'resolveTrackArtwork')
      .mockClear()
      .mockRejectedValue(new Error('IPC error'));

    const firstTry = await useMusicLibraryStore.getState().resolveTrackArtwork(failingTrack.id);
    const secondTry = await useMusicLibraryStore.getState().resolveTrackArtwork(failingTrack.id);
    expect(firstTry).toBeNull();
    expect(secondTry).toBeNull();
    expect(failSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
