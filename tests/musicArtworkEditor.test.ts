import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useMusicLibraryStore } from '../src/stores/index.ts';

describe('Artist Artwork Editor & artwork recovery flows', () => {
  beforeEach(() => {
    resetServices();
    useMusicLibraryStore.setState({
      initialized: false,
      activeSubView: 'artists',
      settings: null,
      viewPreferences: {},
      folders: [],
      tracksPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      albumsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      artistsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      playlists: [],
      activePlaylist: null,
      artworkByTrackId: {},
      artworkOrder: [],
      error: null,
    });
  });

  it('sets manual local artwork, imports online artwork with attribution, and resets without touching track or album art', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const track = await registry.music.createTrack({
      title: 'Langit Jingga Pukul Lima',
      artistName: 'Alkateri',
      albumTitle: 'Berputar di Pukul Lima',
    });
    const trackArtKey = `art_${'1'.repeat(64)}`;
    await registry.music.updateTrack(track.id, { artworkCacheKey: trackArtKey });

    await useMusicLibraryStore.getState().hydrate();
    const artist = useMusicLibraryStore.getState().artistsPage.items[0]!;
    const manualKey = `art_${'2'.repeat(64)}`;

    vi.spyOn(registry.media, 'setArtistArtworkBase64').mockResolvedValueOnce({
      artistId: artist.id,
      cacheKey: manualKey,
      protocolUrl: `http://orbit-artwork.localhost/${manualKey}`,
      artworkSource: 'manual',
      artworkAttribution: null,
      artworkSourceUrl: null,
    });

    const manualRes = await useMusicLibraryStore
      .getState()
      .setArtistArtworkBase64(artist.id, 'AAAA');
    expect(manualRes?.artworkSource).toBe('manual');
    expect(useMusicLibraryStore.getState().artistsPage.items[0]?.artworkCacheKey).toBe(manualKey);
    expect(useMusicLibraryStore.getState().artistsPage.items[0]?.artworkSource).toBe('manual');
    expect(useMusicLibraryStore.getState().tracksPage.items[0]?.artworkCacheKey).toBe(trackArtKey);

    const onlineKey = `art_${'3'.repeat(64)}`;
    vi.spyOn(registry.media, 'importArtistArtworkUrl').mockResolvedValueOnce({
      artistId: artist.id,
      cacheKey: onlineKey,
      protocolUrl: `http://orbit-artwork.localhost/${onlineKey}`,
      artworkSource: 'online',
      artworkAttribution: 'Wikimedia Commons · Author · CC BY-SA 4.0',
      artworkSourceUrl: 'https://commons.wikimedia.org/wiki/File:Alkateri.jpg',
    });

    const onlineRes = await useMusicLibraryStore.getState().importArtistArtworkUrl({
      artistId: artist.id,
      imageUrl: 'https://upload.wikimedia.org/alkateri.jpg',
      attribution: 'Wikimedia Commons · Author · CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Alkateri.jpg',
    });
    expect(onlineRes?.artworkSource).toBe('online');
    expect(useMusicLibraryStore.getState().artistsPage.items[0]?.artworkAttribution).toContain(
      'CC BY-SA 4.0',
    );

    const cleared = await useMusicLibraryStore.getState().clearArtistArtwork(artist.id);
    expect(cleared?.cacheKey).toBeNull();
    expect(useMusicLibraryStore.getState().artistsPage.items[0]?.artworkCacheKey).toBeNull();
    expect(useMusicLibraryStore.getState().artistsPage.items[0]?.artworkSource).toBeNull();
    expect(useMusicLibraryStore.getState().tracksPage.items[0]?.artworkCacheKey).toBe(trackArtKey);
  });

  it('recovers missing artwork via backfillMissingArtwork and refreshes tracks, albums, and artists', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    await registry.music.createTrack({
      title: 'Langit',
      artistName: 'Alkateri',
      albumTitle: 'Berputar di Pukul Lima',
    });
    await useMusicLibraryStore.getState().hydrate();

    const backfillSpy = vi.spyOn(registry.media, 'backfillMissingArtwork').mockResolvedValueOnce({
      checkedCount: 2,
      extractedCount: 2,
      backfilledAlbumCount: 1,
      skippedCount: 0,
      failedCount: 0,
    });
    const albumsSpy = vi.spyOn(registry.music, 'listAlbums');
    const artistsSpy = vi.spyOn(registry.music, 'listArtists');

    const summary = await useMusicLibraryStore.getState().backfillMissingArtwork();
    expect(backfillSpy).toHaveBeenCalledTimes(1);
    expect(summary?.extractedCount).toBe(2);
    expect(summary?.backfilledAlbumCount).toBe(1);
    expect(albumsSpy).toHaveBeenCalledTimes(1);
    expect(artistsSpy).toHaveBeenCalledTimes(1);
  });
});
