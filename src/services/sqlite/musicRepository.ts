import type {
  AddMusicPlaylistEntryInput,
  CreateMusicPlaylistInput,
  CreateMusicTrackInput,
  EntityId,
  MusicAlbumSummary,
  MusicArtistSummary,
  MusicArtworkCacheEntry,
  MusicBrowseQuery,
  MusicFolder,
  MusicPage,
  MusicPlaylistDetail,
  MusicPlaylistEntry,
  MusicPlaylistSummary,
  MusicSearchResults,
  MusicSettings,
  MusicSourceRecord,
  MusicTrack,
  MusicTrackDetail,
  MusicTrackFilter,
  MusicViewPreference,
  RegisterMusicFolderInput,
  RemoveMusicFolderSummary,
  UpdateMusicFolderInput,
  UpdateMusicPlaylistInput,
  UpdateMusicSettingsInput,
  UpdateMusicSourcePreferenceInput,
  UpdateMusicTrackInput,
  UpsertMusicArtworkCacheInput,
  UpsertMusicViewPreferenceInput,
} from '../../types/index.ts';
import type { MusicRepository } from '../repositories.ts';
import { mapIpcError, type IpcInvoker } from './ipc.ts';

async function call<T>(
  invoker: IpcInvoker,
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function createSqliteMusicRepository(invoker: IpcInvoker): MusicRepository {
  return {
    listSources: () => call<MusicSourceRecord[]>(invoker, 'music_sources_list'),
    updateSourcePreference: (sourceId: EntityId, input: UpdateMusicSourcePreferenceInput) =>
      call<MusicSourceRecord>(invoker, 'music_source_update_preference', { sourceId, input }),

    getSettings: () => call<MusicSettings>(invoker, 'music_settings_get'),
    updateSettings: (input: UpdateMusicSettingsInput) =>
      call<MusicSettings>(invoker, 'music_settings_update', { input }),

    listViewPreferences: () =>
      call<MusicViewPreference[]>(invoker, 'music_view_preferences_list'),
    upsertViewPreference: (input: UpsertMusicViewPreferenceInput) =>
      call<MusicViewPreference>(invoker, 'music_view_preference_upsert', { input }),

    listFolders: () => call<MusicFolder[]>(invoker, 'music_folders_list'),
    registerFolder: (input: RegisterMusicFolderInput) =>
      call<MusicFolder>(invoker, 'music_folder_register', { input }),
    updateFolder: (id: EntityId, input: UpdateMusicFolderInput) =>
      call<MusicFolder>(invoker, 'music_folder_update', { id, input }),
    removeFolder: (id: EntityId) =>
      call<RemoveMusicFolderSummary>(invoker, 'music_folder_remove', { id }),

    listArtists: (query?: MusicBrowseQuery) =>
      call<MusicPage<MusicArtistSummary>>(invoker, 'music_artists_list', { query: query ?? null }),
    listAlbums: (query?: MusicBrowseQuery) =>
      call<MusicPage<MusicAlbumSummary>>(invoker, 'music_albums_list', { query: query ?? null }),

    listTracks: (filter?: MusicTrackFilter) =>
      call<MusicPage<MusicTrack>>(invoker, 'music_tracks_list', { filter: filter ?? null }),
    getTrackById: (id: EntityId) =>
      call<MusicTrackDetail | null>(invoker, 'music_track_get', { id }),
    createTrack: (input: CreateMusicTrackInput) =>
      call<MusicTrackDetail>(invoker, 'music_track_create', { input }),
    updateTrack: (id: EntityId, input: UpdateMusicTrackInput) =>
      call<MusicTrackDetail>(invoker, 'music_track_update', { id, input }),
    deleteTrack: (id: EntityId) => call<void>(invoker, 'music_track_delete', { id }),
    setTrackFavorite: (trackId: EntityId, favorite: boolean) =>
      call<boolean>(invoker, 'music_track_set_favorite', { trackId, favorite }),

    search: (query: string, limitPerGroup?: number) =>
      call<MusicSearchResults>(invoker, 'music_search', {
        query,
        limitPerGroup: limitPerGroup ?? null,
      }),

    listPlaylists: () => call<MusicPlaylistSummary[]>(invoker, 'music_playlists_list'),
    getPlaylistById: (id: EntityId) =>
      call<MusicPlaylistDetail | null>(invoker, 'music_playlist_get', { id }),
    createPlaylist: (input: CreateMusicPlaylistInput) =>
      call<MusicPlaylistSummary>(invoker, 'music_playlist_create', { input }),
    updatePlaylist: (id: EntityId, input: UpdateMusicPlaylistInput) =>
      call<MusicPlaylistSummary>(invoker, 'music_playlist_update', { id, input }),
    deletePlaylist: (id: EntityId) => call<void>(invoker, 'music_playlist_delete', { id }),
    addPlaylistEntry: (input: AddMusicPlaylistEntryInput) =>
      call<MusicPlaylistEntry>(invoker, 'music_playlist_add_entry', { input }),
    removePlaylistEntry: (playlistId: EntityId, entryId: EntityId) =>
      call<void>(invoker, 'music_playlist_remove_entry', { playlistId, entryId }),
    reorderPlaylistEntries: (playlistId: EntityId, orderedEntryIds: readonly EntityId[]) =>
      call<MusicPlaylistDetail>(invoker, 'music_playlist_reorder_entries', {
        playlistId,
        orderedEntryIds: [...orderedEntryIds],
      }),

    getArtworkCacheEntry: (cacheKey: string) =>
      call<MusicArtworkCacheEntry | null>(invoker, 'music_artwork_cache_get', { cacheKey }),
    upsertArtworkCacheEntry: (input: UpsertMusicArtworkCacheInput) =>
      call<MusicArtworkCacheEntry>(invoker, 'music_artwork_cache_upsert', { input }),
    touchArtworkCacheEntry: (cacheKey: string) =>
      call<void>(invoker, 'music_artwork_cache_touch', { cacheKey }),
  };
}
