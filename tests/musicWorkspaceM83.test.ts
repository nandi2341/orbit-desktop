import { beforeEach, describe, expect, it } from 'vitest';
import { moveItem, MUSIC_SUB_NAV_ITEMS, pluralize } from '../src/features/music/index.ts';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useMusicLibraryStore, usePlaybackStore } from '../src/stores/index.ts';

describe('M.8.3 Albums, Artists, Playlists & Queue helpers and store flows', () => {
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
      albumsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      artistsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      playlists: [],
      activePlaylist: null,
      error: null,
    });
  });

  it('provides pure reorder and pluralization helpers and marks M.8.3 nav active', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);

    expect(pluralize(1, 'track')).toBe('track');
    expect(pluralize(0, 'track')).toBe('tracks');
    expect(pluralize(2, 'album')).toBe('albums');

    const byKey = new Map(MUSIC_SUB_NAV_ITEMS.map((i) => [i.key, i]));
    expect(byKey.get('albums')?.availableInM82).toBe(true);
    expect(byKey.get('artists')?.availableInM82).toBe(true);
    expect(byKey.get('playlists')?.availableInM82).toBe(true);
    expect(byKey.get('queue')?.availableInM82).toBe(true);
    expect(byKey.get('sources')?.availableInM82).toBe(false);
  });

  it('browses albums and artists and loads associated tracks', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    await registry.music.createTrack({
      title: 'Dawn',
      artistName: 'Nova',
      albumTitle: 'Horizon',
      durationMs: 180_000,
    });
    await registry.music.createTrack({
      title: 'Dusk',
      artistName: 'Nova',
      albumTitle: 'Horizon',
      durationMs: 190_000,
    });

    await useMusicLibraryStore.getState().hydrate();
    const album = useMusicLibraryStore.getState().albumsPage.items[0];
    const artist = useMusicLibraryStore.getState().artistsPage.items[0];
    expect(album.title).toBe('Horizon');
    expect(artist.name).toBe('Nova');

    const albumTracks = await registry.music.listTracks({ albumId: album.id });
    expect(albumTracks.items).toHaveLength(2);
    const artistAlbums = await registry.music.listAlbums({ artistId: artist.id });
    expect(artistAlbums.items).toHaveLength(1);
  });

  it('supports playlist create, rename, duplicate entries, reorder, unavailable preservation, and delete', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const t1 = await registry.music.createTrack({
      title: 'First',
      artistName: 'A',
      fileStatus: 'ready',
    });
    const t2 = await registry.music.createTrack({
      title: 'Missing Song',
      artistName: 'B',
      fileStatus: 'missing',
    });

    const pl = await useMusicLibraryStore.getState().createPlaylist('Roadtrip', 'Test');
    expect(pl).not.toBeNull();
    await useMusicLibraryStore.getState().addPlaylistEntry(pl!.id, t1.id);
    await useMusicLibraryStore.getState().addPlaylistEntry(pl!.id, t2.id);
    await useMusicLibraryStore.getState().addPlaylistEntry(pl!.id, t1.id); // duplicate allowed
    await useMusicLibraryStore.getState().openPlaylist(pl!.id);

    const entries = useMusicLibraryStore.getState().activePlaylist!.entries;
    expect(entries).toHaveLength(3);
    expect(entries[1].availability).toBe('missing');

    // Reorder entries
    const swapped = moveItem(entries, 1, -1).map((e) => e.id);
    await useMusicLibraryStore.getState().reorderPlaylistEntries(pl!.id, swapped);
    expect(useMusicLibraryStore.getState().activePlaylist!.entries[0].id).toBe(entries[1].id);

    // Rename
    await useMusicLibraryStore.getState().renamePlaylist(pl!.id, 'Late Night');
    expect(useMusicLibraryStore.getState().activePlaylist!.name).toBe('Late Night');

    // Delete playlist preserves library tracks!
    await useMusicLibraryStore.getState().deletePlaylist(pl!.id);
    expect(useMusicLibraryStore.getState().activePlaylist).toBeNull();
    const tracksAfter = await registry.music.listTracks();
    expect(tracksAfter.items).toHaveLength(2);
  });

  it('keeps Priority Queue FIFO separate from Regular Queue and supports reorder/remove/clear', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const t1 = await registry.music.createTrack({ title: 'P1', artistName: 'A' });
    const t2 = await registry.music.createTrack({ title: 'P2', artistName: 'A' });
    const r1 = await registry.music.createTrack({ title: 'R1', artistName: 'B' });
    const r2 = await registry.music.createTrack({ title: 'R2', artistName: 'B' });

    await usePlaybackStore.getState().hydrate();
    await usePlaybackStore.getState().enqueuePriority(t1.id);
    await usePlaybackStore.getState().enqueuePriority(t2.id);
    await usePlaybackStore.getState().enqueueRegular(r1.id);
    await usePlaybackStore.getState().enqueueRegular(r2.id);

    const q = usePlaybackStore.getState().queue!;
    expect(q.priorityItems.map((i) => i.snapshotTitle)).toEqual(['P1', 'P2']);
    expect(q.regularItems.map((i) => i.snapshotTitle)).toEqual(['R1', 'R2']);

    // Reorder Regular Queue without touching Priority Queue
    const reorderedRegular = moveItem(q.regularItems, 1, -1).map((i) => i.id);
    await usePlaybackStore.getState().reorderQueue('regular', reorderedRegular);
    expect(
      usePlaybackStore.getState().queue!.regularItems.map((i) => i.snapshotTitle),
    ).toEqual(['R2', 'R1']);
    expect(
      usePlaybackStore.getState().queue!.priorityItems.map((i) => i.snapshotTitle),
    ).toEqual(['P1', 'P2']);

    // Remove one item & clear lane
    await usePlaybackStore.getState().removeQueueItem(q.priorityItems[0].id);
    expect(usePlaybackStore.getState().queue!.priorityItems).toHaveLength(1);
    await usePlaybackStore.getState().clearQueue('regular');
    expect(usePlaybackStore.getState().queue!.regularItems).toHaveLength(0);
    expect(usePlaybackStore.getState().queue!.priorityItems).toHaveLength(1);
  });
});
