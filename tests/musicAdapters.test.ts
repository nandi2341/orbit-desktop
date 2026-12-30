import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createInMemoryServiceRegistry,
  createSqliteServiceRegistry,
  RepositoryError,
  resetServices,
  type IpcInvoker,
} from '../src/services/index.ts';

describe('M.2 Music repository adapters and IPC contracts', () => {
  afterEach(() => {
    resetServices();
  });

  it('supports sources, settings, folders, tracks, playlists, and safe search in-memory', async () => {
    const services = createInMemoryServiceRegistry();
    const music = services.music;

    const sources = await music.listSources();
    expect(sources.map((s) => s.id)).toEqual(['local', 'spotify', 'windows_media']);

    const updatedLocal = await music.updateSourcePreference('local', { volume: 65, muted: false });
    expect(updatedLocal.volume).toBe(65);
    const spotify = (await music.listSources()).find((s) => s.id === 'spotify')!;
    expect(spotify.volume).toBe(100); // source isolation

    const settings = await music.getSettings();
    expect(settings.ecoMode).toBe('auto');
    expect(settings.libraryViewMode).toBe('list');

    const folder = await music.registerFolder({ path: 'C:\\Music\\Test' });
    await expect(music.registerFolder({ path: 'c:/music/test/' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const t1 = await music.createTrack({
      folderId: folder.id,
      title: 'A Moment Apart',
      artistName: 'ODESZA',
      albumTitle: 'A Moment Apart',
      codec: 'alac',
      formatStatus: 'supported',
      fileStatus: 'ready',
      durationMs: 234_000,
    });
    const t2 = await music.createTrack({
      folderId: folder.id,
      title: 'Legacy WMA',
      artistName: 'Archive',
      codec: 'wmav2',
      formatStatus: 'unsupported',
      fileStatus: 'unsupported',
    });

    await music.setTrackFavorite(t1.id, true);
    const page = await music.listTracks({ limit: 1, offset: 0 });
    expect(page.total).toBe(2);
    expect(page.hasMore).toBe(true);
    expect(page.items[0]?.title).toBe('A Moment Apart'); // default Title A–Z
    expect(page.items[0]?.isFavorite).toBe(true);

    const search = await music.search('ODESZA');
    expect(search.tracks).toHaveLength(1);
    expect(search.albums).toHaveLength(1);
    expect(search.artists).toHaveLength(1);

    const pl = await music.createPlaylist({ name: 'Study' });
    const e1 = await music.addPlaylistEntry({ playlistId: pl.id, trackId: t1.id });
    const e2 = await music.addPlaylistEntry({ playlistId: pl.id, trackId: t1.id });
    expect(e1.id).not.toBe(e2.id); // duplicate entries allowed

    const removed = await music.removeFolder(folder.id);
    expect(removed.affectedTrackCount).toBe(2);
    expect(removed.updatedPlaylistEntryCount).toBe(2);

    const plDetail = await music.getPlaylistById(pl.id);
    expect(plDetail?.entries[0]?.availability).toBe('unavailable');

    await music.deleteTrack(t2.id);
    await music.deleteTrack(t1.id);
    const afterDel = await music.getPlaylistById(pl.id);
    expect(afterDel?.entries[0]?.availability).toBe('missing');
    expect(afterDel?.entries[0]?.trackId).toBeNull();
  });

  it('rejects invalid artwork cache paths and maps new ErrorCodes cleanly', async () => {
    const services = createInMemoryServiceRegistry();
    await expect(
      services.music.upsertArtworkCacheEntry({
        cacheKey: 'k1',
        relativePath: '../escape.png',
        mimeType: 'image/png',
        byteSize: 100,
        sourceKind: 'track',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const invoker = vi.fn<IpcInvoker>().mockRejectedValueOnce({
      code: 'UNSUPPORTED_FORMAT',
      message: 'WMA is not supported.',
    });
    const sqlite = createSqliteServiceRegistry(invoker as unknown as IpcInvoker);
    await expect(sqlite.music.getTrackById('mtrk-1')).rejects.toThrow(RepositoryError);
    invoker.mockRejectedValueOnce({
      code: 'FILE_UNAVAILABLE',
      message: 'Track file is missing.',
    });
    await expect(sqlite.music.getTrackById('mtrk-2')).rejects.toMatchObject({
      code: 'FILE_UNAVAILABLE',
    });
  });

  it('dispatches exact typed Tauri IPC command names and payloads', async () => {
    const invoker = vi.fn<IpcInvoker>().mockResolvedValue({
      items: [],
      total: 0,
      limit: 50,
      offset: 0,
      hasMore: false,
    });
    const sqlite = createSqliteServiceRegistry(invoker as unknown as IpcInvoker);

    await sqlite.music.listTracks({ sortBy: 'title', sortDir: 'asc', limit: 25, offset: 0 });
    expect(invoker).toHaveBeenCalledWith('music_tracks_list', {
      filter: { sortBy: 'title', sortDir: 'asc', limit: 25, offset: 0 },
    });

    invoker.mockResolvedValueOnce({ query: 'abc', usedFts: true, tracks: [], albums: [], artists: [], playlists: [] });
    await sqlite.music.search('abc', 10);
    expect(invoker).toHaveBeenCalledWith('music_search', { query: 'abc', limitPerGroup: 10 });
  });
});
