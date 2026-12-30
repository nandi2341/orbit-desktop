import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildArtworkProtocolUrl,
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
  type InMemoryMusicEventBus,
} from '../src/services/index.ts';
import {
  MAX_ARTWORK_CACHE_ENTRIES,
  useMusicLibraryStore,
  usePlaybackStore,
} from '../src/stores/index.ts';

function resetStores() {
  usePlaybackStore.setState({
    initialized: false,
    loading: false,
    error: null,
    notification: null,
    activeSourceId: 'local',
    sources: [],
    queue: null,
    playbackInstanceId: null,
    accumulatedPlayMs: 0,
    playCountedForInstance: false,
    restoredPaused: false,
    navigationHistory: [],
    playbackHistory: [],
    recentlyPlayed: [],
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
    tracksFilter: { limit: 50, offset: 0, inLibrary: true },
    albumsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
    artistsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
    playlists: [],
    activePlaylist: null,
    searchQuery: '',
    searchResults: null,
    activeScanJob: null,
    scanJobs: [],
    watcherStatus: null,
    duplicateGroups: [],
    artworkCacheStats: null,
    artworkByTrackId: {},
    artworkOrder: [],
    error: null,
  });
}

describe('M.8.1 ServiceRegistry, Event Bus & Zustand Stores', () => {
  beforeEach(() => {
    resetServices();
    resetStores();
  });

  it('wires typed Music runtime clients and cleans up event bus listeners', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    expect(registry.playback).toBeDefined();
    expect(registry.audio).toBeDefined();
    expect(registry.scanner).toBeDefined();
    expect(registry.media).toBeDefined();
    expect(registry.musicEvents).toBeDefined();

    const bus = registry.musicEvents as InMemoryMusicEventBus;
    const unsub1 = await bus.onPlaybackState((snap) =>
      usePlaybackStore.getState().applyPlaybackSnapshot(snap),
    );
    const unsub2 = await bus.onAudioState((snap) =>
      usePlaybackStore.getState().applyAudioSnapshot(snap),
    );
    const unsub3 = await bus.onScanProgress((snap) =>
      useMusicLibraryStore.getState().applyScanProgress(snap),
    );

    expect(bus.listenerCount()).toEqual({ playback: 1, audio: 1, scan: 1 });

    bus.emitScanProgress({
      id: 'mscan_evt_1',
      folderId: null,
      scanMode: 'incremental',
      status: 'running',
      discoveredCount: 5,
      indexedCount: 3,
      skippedCount: 1,
      failedCount: 0,
      currentPath: 'C:\\Music\\a.flac',
      errors: [],
      startedAt: '2026-12-30T00:00:00.000Z',
      finishedAt: null,
      updatedAt: '2026-12-30T00:00:01.000Z',
    });
    expect(useMusicLibraryStore.getState().activeScanJob?.id).toBe('mscan_evt_1');

    bus.emitAudioState({
      state: 'paused',
      track: null,
      positionMs: 4200,
      durationMs: 120000,
      volume: 0.8,
      muted: false,
      activeDevice: null,
      selectedDeviceId: null,
      deviceDisconnected: true,
      underrunCount: 0,
      retryCount: 0,
      lastError: {
        code: 'AUDIO_DEVICE_ERROR',
        message: 'Output device unplugged.',
      },
    });
    expect(usePlaybackStore.getState().audio.deviceDisconnected).toBe(true);
    expect(usePlaybackStore.getState().notification).toContain('unplugged');

    unsub1();
    unsub2();
    unsub3();
    expect(bus.listenerCount()).toEqual({ playback: 0, audio: 0, scan: 0 });
  });

  it('supports playback lifecycle, queue operations, source switching, and independent volumes', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const t1 = await registry.music.createTrack({
      title: 'Track One',
      artistName: 'Artist A',
      albumTitle: 'Album A',
      durationMs: 180_000,
      primaryAsset: { filePath: 'C:\\Music\\one.flac', isPrimary: true },
    });
    const t2 = await registry.music.createTrack({
      title: 'Track Two',
      artistName: 'Artist B',
      albumTitle: 'Album B',
      durationMs: 200_000,
      primaryAsset: { filePath: 'C:\\Music\\two.flac', isPrimary: true },
    });

    await usePlaybackStore.getState().hydrate();
    expect(usePlaybackStore.getState().initialized).toBe(true);

    // Optional filePath omitted -> resolved from track primary asset
    await usePlaybackStore.getState().selectTrack(t1.id, { startPlaying: true });
    expect(usePlaybackStore.getState().audio.state).toBe('playing');
    expect(usePlaybackStore.getState().queue?.currentTrackId).toBe(t1.id);

    await usePlaybackStore.getState().enqueuePriority(t2.id);
    expect(usePlaybackStore.getState().queue?.priorityItems).toHaveLength(1);

    await usePlaybackStore.getState().setShuffle(true);
    await usePlaybackStore.getState().setRepeat('all');
    expect(usePlaybackStore.getState().queue?.shuffleEnabled).toBe(true);
    expect(usePlaybackStore.getState().queue?.repeatMode).toBe('all');

    // Independent source volumes
    await usePlaybackStore.getState().setSourceVolume('local', 80, false);
    await usePlaybackStore.getState().setSourceVolume('spotify', 25, true);
    expect(usePlaybackStore.getState().audio.volume).toBeCloseTo(0.8);
    expect(usePlaybackStore.getState().audio.muted).toBe(false);

    // Switching source pauses local and never autoplays target
    await usePlaybackStore.getState().switchSource('spotify');
    expect(usePlaybackStore.getState().activeSourceId).toBe('spotify');
    expect(usePlaybackStore.getState().audio.state).toBe('paused');
    expect(usePlaybackStore.getState().restoredPaused).toBe(true);
  });

  it('paginates library tracks, enforces 128-entry artwork LRU bound, and preserves Track -> Album priority', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    // Seed 60 tracks to test pagination (default page size = 50)
    for (let i = 1; i <= 60; i++) {
      await registry.music.createTrack({
        title: `Track ${String(i).padStart(2, '0')}`,
        artistName: 'Batch Artist',
        albumTitle: 'Batch Album',
        durationMs: 120_000,
      });
    }

    await useMusicLibraryStore.getState().hydrate();
    expect(useMusicLibraryStore.getState().tracksPage.items).toHaveLength(50);
    expect(useMusicLibraryStore.getState().tracksPage.hasMore).toBe(true);

    await useMusicLibraryStore.getState().loadTracksPage(false);
    expect(useMusicLibraryStore.getState().tracksPage.items).toHaveLength(60);
    expect(useMusicLibraryStore.getState().tracksPage.hasMore).toBe(false);

    // Verify Track artwork beats Album artwork (Decision 1B)
    const trackWithArt = useMusicLibraryStore.getState().tracksPage.items[0];
    const artKey = `art_${'a'.repeat(64)}`;
    await registry.music.upsertArtworkCacheEntry({
      cacheKey: artKey,
      relativePath: `aa/${artKey}.jpg`,
      mimeType: 'image/jpeg',
      byteSize: 1024,
      widthPx: 300,
      heightPx: 300,
      sourceKind: 'track',
    });
    await registry.music.updateTrack(trackWithArt.id, { artworkCacheKey: artKey });

    const resolved = await useMusicLibraryStore.getState().resolveTrackArtwork(trackWithArt.id);
    expect(resolved?.origin).toBe('track');
    expect(resolved?.protocolUrl).toBe(buildArtworkProtocolUrl(artKey));

    // Verify artwork LRU cache is strictly bounded at 128 entries
    const extraTrackIds: string[] = [];
    for (let i = 0; i < MAX_ARTWORK_CACHE_ENTRIES + 10; i++) {
      const created = await registry.music.createTrack({
        title: `Art ${i}`,
        artistName: 'Art',
        albumTitle: 'Art',
      });
      extraTrackIds.push(created.id);
      await useMusicLibraryStore.getState().resolveTrackArtwork(created.id);
    }
    const state = useMusicLibraryStore.getState();
    expect(state.artworkOrder.length).toBe(MAX_ARTWORK_CACHE_ENTRIES);
    expect(Object.keys(state.artworkByTrackId).length).toBe(MAX_ARTWORK_CACHE_ENTRIES);
    expect(state.artworkByTrackId[extraTrackIds[0]]).toBeUndefined();
    expect(state.artworkByTrackId[extraTrackIds[extraTrackIds.length - 1]]).toBeDefined();
  });

  it('prevents stale search responses from overwriting newer queries', async () => {
    const registry = createInMemoryServiceRegistry();
    let resolveFirst!: (val: Awaited<ReturnType<typeof registry.music.search>>) => void;
    let callCount = 0;

    const origSearch = registry.music.search.bind(registry.music);
    registry.music.search = async (query, limit) => {
      callCount++;
      if (callCount === 1) {
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      }
      return origSearch(query, limit);
    };
    setServices(registry);

    await registry.music.createTrack({ title: 'Newest Hit', artistName: 'Nova' });

    const p1 = useMusicLibraryStore.getState().search('Old');
    const p2 = useMusicLibraryStore.getState().search('Newest');
    await p2;

    resolveFirst({
      query: 'Old',
      usedFts: false,
      tracks: [],
      albums: [],
      artists: [],
      playlists: [],
    });
    await p1;

    expect(useMusicLibraryStore.getState().searchQuery).toBe('Newest');
    expect(useMusicLibraryStore.getState().searchResults?.query).toBe('Newest');
    expect(useMusicLibraryStore.getState().searchResults?.tracks).toHaveLength(1);
  });

  it('handles folder registration, scan progress, removal, playlists, and DB-only metadata editing', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const folder = await useMusicLibraryStore.getState().registerFolder('C:\\Music\\Lib', 'Main');
    expect(folder).not.toBeNull();

    const job = await useMusicLibraryStore.getState().scanFolder(folder!.id, 'initial');
    expect(job?.status).toBe('completed');
    expect(useMusicLibraryStore.getState().activeScanJob).toBeNull();

    const track = await registry.music.createTrack({
      title: 'Original',
      artistName: 'Composer',
      albumTitle: 'Suite',
    });
    await useMusicLibraryStore.getState().loadTracksPage(true);

    const editRes = await useMusicLibraryStore.getState().updateTrackMetadata({
      trackId: track.id,
      mode: 'database_only',
      patch: { title: 'Edited DB Only' },
    });
    expect(editRes?.modeApplied).toBe('database_only');
    expect(editRes?.unsyncedFields).toContain('title');
    expect(useMusicLibraryStore.getState().tracksPage.items[0].title).toBe('Edited DB Only');

    const playlist = await useMusicLibraryStore.getState().createPlaylist('Favorites Mix');
    await useMusicLibraryStore.getState().addPlaylistEntry(playlist!.id, track.id);
    await useMusicLibraryStore.getState().openPlaylist(playlist!.id);
    expect(useMusicLibraryStore.getState().activePlaylist?.entries).toHaveLength(1);
  });
});
