import type {
  AddMusicPlaylistEntryInput,
  CreateMusicPlaylistInput,
  CreateMusicTrackInput,
  EntityId,
  MusicAlbumSummary,
  MusicArtistSummary,
  MusicArtworkCacheEntry,
  MusicBrowseQuery,
  MusicFileAsset,
  MusicFolder,
  MusicPage,
  MusicPlaylistEntry,
  MusicPlaylistSummary,
  MusicSearchResults,
  MusicSettings,
  MusicSourceRecord,
  MusicTrack,
  MusicTrackDetail,
  MusicTrackFilter,
  MusicTrackMetadataField,
  MusicViewKey,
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
import { conflictError, notFoundError, validationError } from '../errors.ts';
import type { MusicRepository } from '../repositories.ts';
import {
  cloneValue,
  createSequentialIdGenerator,
  defaultClock,
  requireNonEmptyString,
  type InMemoryAdapterOptions,
} from './helpers.ts';

function normalizePathKey(raw: string): string {
  return raw.trim().replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();
}

function clampPagination(limit?: number, offset?: number): [number, number] {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit ?? 50)));
  const safeOffset = Math.max(0, Math.floor(offset ?? 0));
  return [safeLimit, safeOffset];
}

export function createInMemoryMusicRepository(
  options: InMemoryAdapterOptions = {},
): MusicRepository {
  const now = options.now ?? defaultClock;
  const generateId = options.generateId ?? createSequentialIdGenerator();
  const initialTs = now();

  const sources = new Map<EntityId, MusicSourceRecord>([
    [
      'local',
      {
        id: 'local',
        sourceType: 'local',
        displayName: 'ORBIT Local Audio Library',
        enabled: true,
        status: 'ready',
        lastError: null,
        volume: 100,
        muted: false,
        createdAt: initialTs,
        updatedAt: initialTs,
      },
    ],
    [
      'spotify',
      {
        id: 'spotify',
        sourceType: 'spotify',
        displayName: 'Spotify',
        enabled: false,
        status: 'disconnected',
        lastError: null,
        volume: 100,
        muted: false,
        createdAt: initialTs,
        updatedAt: initialTs,
      },
    ],
    [
      'windows_media',
      {
        id: 'windows_media',
        sourceType: 'windows_media',
        displayName: 'Windows Media Session',
        enabled: false,
        status: 'unavailable',
        lastError: null,
        volume: 100,
        muted: false,
        createdAt: initialTs,
        updatedAt: initialTs,
      },
    ],
  ]);

  let settings: MusicSettings = {
    activeSourceId: 'local',
    ecoMode: 'auto',
    crossfadeEnabled: false,
    crossfadeDurationMs: 0,
    watcherEnabled: true,
    windowsMediaEnabled: false,
    outputDeviceId: null,
    libraryViewMode: 'list',
    updatedAt: initialTs,
  };

  const viewPrefs = new Map<MusicViewKey, MusicViewPreference>([
    ['home', { viewKey: 'home', sortBy: 'recent', sortDir: 'desc', layoutMode: 'grid', updatedAt: initialTs }],
    ['library', { viewKey: 'library', sortBy: 'title', sortDir: 'asc', layoutMode: 'list', updatedAt: initialTs }],
    ['albums', { viewKey: 'albums', sortBy: 'title', sortDir: 'asc', layoutMode: 'grid', updatedAt: initialTs }],
    ['artists', { viewKey: 'artists', sortBy: 'name', sortDir: 'asc', layoutMode: 'grid', updatedAt: initialTs }],
    ['playlists', { viewKey: 'playlists', sortBy: 'name', sortDir: 'asc', layoutMode: 'grid', updatedAt: initialTs }],
    ['queue', { viewKey: 'queue', sortBy: 'position', sortDir: 'asc', layoutMode: 'list', updatedAt: initialTs }],
    ['sources', { viewKey: 'sources', sortBy: 'name', sortDir: 'asc', layoutMode: 'list', updatedAt: initialTs }],
  ]);

  const folders = new Map<EntityId, MusicFolder>();
  const artists = new Map<EntityId, { id: EntityId; name: string; norm: string; artworkCacheKey: string | null; createdAt: string; updatedAt: string }>();
  const albums = new Map<EntityId, { id: EntityId; title: string; norm: string; artistId: EntityId | null; albumArtist: string | null; year: number | null; groupingSource: 'metadata' | 'folder'; folderKey: string | null; artworkCacheKey: string | null; createdAt: string; updatedAt: string }>();
  const tracks = new Map<EntityId, MusicTrack>();
  const assets = new Map<EntityId, MusicFileAsset[]>();
  const metadataFields = new Map<EntityId, MusicTrackMetadataField[]>();
  const favorites = new Set<EntityId>();
  const playlists = new Map<EntityId, MusicPlaylistSummary>();
  const playlistEntries = new Map<EntityId, MusicPlaylistEntry[]>();
  const artworkCache = new Map<string, MusicArtworkCacheEntry>();

  function resolveArtist(name: string, ts: string): EntityId | null {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const norm = trimmed.toLowerCase();
    for (const a of artists.values()) {
      if (a.norm === norm) return a.id;
    }
    const id = generateId('mart');
    artists.set(id, { id, name: trimmed, norm, artworkCacheKey: null, createdAt: ts, updatedAt: ts });
    return id;
  }

  function resolveAlbum(
    title: string,
    artistId: EntityId | null,
    albumArtist: string | null,
    year: number | null,
    groupingSource: 'metadata' | 'folder',
    folderKey: string | null,
    ts: string,
  ): EntityId | null {
    const trimmed = title.trim();
    if (!trimmed) return null;
    const norm = trimmed.toLowerCase();
    const aaNorm = (albumArtist ?? '').toLowerCase();
    for (const al of albums.values()) {
      if (groupingSource === 'folder' && folderKey) {
        if (al.norm === norm && al.folderKey === folderKey) return al.id;
      } else if (al.norm === norm && (al.albumArtist ?? '').toLowerCase() === aaNorm) {
        return al.id;
      }
    }
    const id = generateId('malb');
    albums.set(id, {
      id,
      title: trimmed,
      norm,
      artistId,
      albumArtist,
      year,
      groupingSource,
      folderKey,
      artworkCacheKey: null,
      createdAt: ts,
      updatedAt: ts,
    });
    return id;
  }

  function buildTrack(id: EntityId): MusicTrack | null {
    const t = tracks.get(id);
    if (!t) return null;
    return cloneValue({ ...t, isFavorite: favorites.has(id) });
  }

  function buildTrackDetail(id: EntityId): MusicTrackDetail | null {
    const track = buildTrack(id);
    if (!track) return null;
    return {
      ...track,
      assets: cloneValue(assets.get(id) ?? []),
      metadataFields: cloneValue(metadataFields.get(id) ?? []),
    };
  }

  function paginate<T>(items: T[], limit?: number, offset?: number): MusicPage<T> {
    const [safeLimit, safeOffset] = clampPagination(limit, offset);
    const sliced = items.slice(safeOffset, safeOffset + safeLimit);
    return {
      items: sliced,
      total: items.length,
      limit: safeLimit,
      offset: safeOffset,
      hasMore: safeOffset + sliced.length < items.length,
    };
  }

  function buildArtistSummary(id: EntityId): MusicArtistSummary {
    const a = artists.get(id)!;
    const trackCount = Array.from(tracks.values()).filter((t) => t.artistId === id && t.inLibrary).length;
    const albumCount = Array.from(albums.values()).filter((al) => al.artistId === id).length;
    return {
      id: a.id,
      name: a.name,
      artworkCacheKey: a.artworkCacheKey,
      trackCount,
      albumCount,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    };
  }

  function buildAlbumSummary(id: EntityId): MusicAlbumSummary {
    const al = albums.get(id)!;
    const trackCount = Array.from(tracks.values()).filter((t) => t.albumId === id && t.inLibrary).length;
    return {
      id: al.id,
      title: al.title,
      artistId: al.artistId,
      albumArtist: al.albumArtist,
      year: al.year,
      groupingSource: al.groupingSource,
      artworkCacheKey: al.artworkCacheKey,
      trackCount,
      createdAt: al.createdAt,
      updatedAt: al.updatedAt,
    };
  }

  return {
    async listSources() {
      return cloneValue(Array.from(sources.values()));
    },

    async updateSourcePreference(sourceId: EntityId, input: UpdateMusicSourcePreferenceInput) {
      const existing = sources.get(sourceId);
      if (!existing) throw notFoundError('MusicSource', sourceId);
      const volume = input.volume ?? existing.volume;
      if (volume < 0 || volume > 100) {
        throw validationError('MusicSource', 'volume', 'Source volume must be between 0 and 100.');
      }
      const updated: MusicSourceRecord = {
        ...existing,
        volume,
        muted: input.muted ?? existing.muted,
        updatedAt: now(),
      };
      sources.set(sourceId, updated);
      return cloneValue(updated);
    },

    async getSettings() {
      return cloneValue(settings);
    },

    async updateSettings(input: UpdateMusicSettingsInput) {
      if (input.activeSourceId && !sources.has(input.activeSourceId)) {
        throw notFoundError('MusicSource', input.activeSourceId);
      }
      const crossfadeMs = input.crossfadeDurationMs ?? settings.crossfadeDurationMs;
      if (crossfadeMs < 0 || crossfadeMs > 12_000) {
        throw validationError(
          'MusicSettings',
          'crossfadeDurationMs',
          'Crossfade duration must be between 0 and 12000 ms.',
        );
      }
      settings = {
        ...settings,
        activeSourceId: input.activeSourceId ?? settings.activeSourceId,
        ecoMode: input.ecoMode ?? settings.ecoMode,
        crossfadeEnabled: input.crossfadeEnabled ?? settings.crossfadeEnabled,
        crossfadeDurationMs: crossfadeMs,
        watcherEnabled: input.watcherEnabled ?? settings.watcherEnabled,
        windowsMediaEnabled: input.windowsMediaEnabled ?? settings.windowsMediaEnabled,
        outputDeviceId:
          input.outputDeviceId === undefined ? settings.outputDeviceId : input.outputDeviceId,
        libraryViewMode: input.libraryViewMode ?? settings.libraryViewMode,
        updatedAt: now(),
      };
      return cloneValue(settings);
    },

    async listViewPreferences() {
      return cloneValue(
        Array.from(viewPrefs.values()).sort((a, b) => a.viewKey.localeCompare(b.viewKey)),
      );
    },

    async upsertViewPreference(input: UpsertMusicViewPreferenceInput) {
      const sortBy = requireNonEmptyString('MusicViewPreference', 'sortBy', input.sortBy);
      const entry: MusicViewPreference = {
        viewKey: input.viewKey,
        sortBy,
        sortDir: input.sortDir,
        layoutMode: input.layoutMode,
        updatedAt: now(),
      };
      viewPrefs.set(input.viewKey, entry);
      return cloneValue(entry);
    },

    async listFolders() {
      return Array.from(folders.values())
        .map((f) => ({
          ...cloneValue(f),
          trackCount: Array.from(tracks.values()).filter((t) => t.folderId === f.id && t.inLibrary)
            .length,
        }))
        .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
    },

    async registerFolder(input: RegisterMusicFolderInput) {
      const path = requireNonEmptyString('MusicFolder', 'path', input.path);
      const key = normalizePathKey(path);
      for (const f of folders.values()) {
        if (normalizePathKey(f.path) === key) {
          throw conflictError('MusicFolder', 'This folder is already registered in the Music Library.');
        }
      }
      const fallbackLabel = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
      const label = input.label?.trim() || fallbackLabel;
      const id = generateId('mfld');
      const ts = now();
      const folder: MusicFolder = {
        id,
        path: path.replace(/[\\/]+$/, '') || path,
        label,
        enabled: input.enabled ?? true,
        availability: 'ready',
        lastScannedAt: null,
        trackCount: 0,
        createdAt: ts,
        updatedAt: ts,
      };
      folders.set(id, folder);
      return cloneValue(folder);
    },

    async updateFolder(id: EntityId, input: UpdateMusicFolderInput) {
      const existing = folders.get(id);
      if (!existing) throw notFoundError('MusicFolder', id);
      const updated: MusicFolder = {
        ...existing,
        label: input.label !== undefined ? requireNonEmptyString('MusicFolder', 'label', input.label) : existing.label,
        enabled: input.enabled ?? existing.enabled,
        availability: input.availability ?? existing.availability,
        lastScannedAt: input.lastScannedAt === undefined ? existing.lastScannedAt : input.lastScannedAt,
        updatedAt: now(),
      };
      folders.set(id, updated);
      return {
        ...cloneValue(updated),
        trackCount: Array.from(tracks.values()).filter((t) => t.folderId === id && t.inLibrary).length,
      };
    },

    async removeFolder(id: EntityId): Promise<RemoveMusicFolderSummary> {
      if (!folders.has(id)) throw notFoundError('MusicFolder', id);
      const ts = now();
      const affectedIds = new Set<EntityId>();
      for (const t of tracks.values()) {
        if (t.folderId === id) {
          affectedIds.add(t.id);
          tracks.set(t.id, {
            ...t,
            folderId: null,
            inLibrary: false,
            fileStatus: 'unavailable',
            updatedAt: ts,
          });
        }
      }
      for (const list of assets.values()) {
        for (const a of list) {
          if (a.folderId === id) {
            a.folderId = null;
            a.status = 'unavailable';
            a.updatedAt = ts;
          }
        }
      }
      let updatedPlaylistEntryCount = 0;
      for (const list of playlistEntries.values()) {
        for (const entry of list) {
          if (entry.trackId && affectedIds.has(entry.trackId)) {
            entry.availability = 'unavailable';
            updatedPlaylistEntryCount += 1;
          }
        }
      }
      folders.delete(id);
      return {
        removedFolderId: id,
        affectedTrackCount: affectedIds.size,
        updatedPlaylistEntryCount,
      };
    },

    async listArtists(query?: MusicBrowseQuery) {
      const needle = query?.search?.trim().toLowerCase();
      const list = Array.from(artists.values())
        .filter((a) => !needle || a.name.toLowerCase().includes(needle))
        .sort((a, b) => a.norm.localeCompare(b.norm))
        .map((a) => buildArtistSummary(a.id));
      return paginate(list, query?.limit, query?.offset);
    },

    async listAlbums(query?: MusicBrowseQuery) {
      const needle = query?.search?.trim().toLowerCase();
      const list = Array.from(albums.values())
        .filter((al) => (!query?.artistId || al.artistId === query.artistId))
        .filter(
          (al) =>
            !needle ||
            al.title.toLowerCase().includes(needle) ||
            (al.albumArtist ?? '').toLowerCase().includes(needle),
        )
        .sort((a, b) => a.norm.localeCompare(b.norm))
        .map((al) => buildAlbumSummary(al.id));
      return paginate(list, query?.limit, query?.offset);
    },

    async listTracks(filter?: MusicTrackFilter) {
      const f = filter ?? {};
      const dir = f.sortDir === 'desc' ? -1 : 1;
      const sortBy = f.sortBy ?? 'title';
      const list = Array.from(tracks.keys())
        .map((id) => buildTrack(id)!)
        .filter((t) => (!f.sourceId || t.sourceId === f.sourceId))
        .filter((t) => (f.folderId === undefined ? true : f.folderId === null ? t.folderId === null : t.folderId === f.folderId))
        .filter((t) => (!f.artistId || t.artistId === f.artistId))
        .filter((t) => (!f.albumId || t.albumId === f.albumId))
        .filter((t) => (f.favorite === undefined ? true : t.isFavorite === f.favorite))
        .filter((t) => (f.inLibrary === undefined ? true : t.inLibrary === f.inLibrary))
        .filter((t) => (!f.fileStatus || t.fileStatus === f.fileStatus))
        .filter((t) => (!f.formatStatus || t.formatStatus === f.formatStatus))
        .sort((a, b) => {
          switch (sortBy) {
            case 'artist':
              return dir * a.artistName.localeCompare(b.artistName) || a.title.localeCompare(b.title);
            case 'album':
              return dir * a.albumTitle.localeCompare(b.albumTitle) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0);
            case 'duration':
              return dir * ((a.durationMs ?? 0) - (b.durationMs ?? 0));
            case 'year':
              return dir * ((a.year ?? 0) - (b.year ?? 0));
            case 'created_at':
              return dir * a.createdAt.localeCompare(b.createdAt);
            case 'title':
            default:
              return dir * a.title.localeCompare(b.title);
          }
        });
      return paginate(list, f.limit, f.offset);
    },

    async getTrackById(id: EntityId) {
      return buildTrackDetail(id);
    },

    async createTrack(input: CreateMusicTrackInput) {
      const sourceId = input.sourceId ?? 'local';
      if (!sources.has(sourceId)) throw notFoundError('MusicSource', sourceId);
      if (input.folderId && !folders.has(input.folderId)) throw notFoundError('MusicFolder', input.folderId);
      const title = requireNonEmptyString('MusicTrack', 'title', input.title);
      const artistName = (input.artistName ?? '').trim();
      const albumTitle = (input.albumTitle ?? '').trim();
      const albumArtist = input.albumArtist?.trim() || null;
      const ts = now();
      const id = generateId('mtrk');
      const artistId = resolveArtist(artistName, ts);
      const albumId = resolveAlbum(
        albumTitle,
        artistId,
        albumArtist ?? (artistName || null),
        input.year ?? null,
        input.albumGroupingSource ?? 'metadata',
        input.albumFolderKey ?? null,
        ts,
      );
      const track: MusicTrack = {
        id,
        sourceId,
        folderId: input.folderId ?? null,
        title,
        artistId,
        artistName,
        albumId,
        albumTitle,
        albumArtist,
        genre: input.genre?.trim() || null,
        trackNumber: input.trackNumber ?? null,
        discNumber: input.discNumber ?? null,
        year: input.year ?? null,
        durationMs: input.durationMs ?? null,
        formatContainer: input.formatContainer ?? null,
        codec: input.codec ?? null,
        formatStatus: input.formatStatus ?? 'supported',
        fileStatus: input.fileStatus ?? 'ready',
        inLibrary: input.inLibrary ?? true,
        isFavorite: false,
        artworkCacheKey: input.artworkCacheKey ?? null,
        lastError: input.lastError ?? null,
        createdAt: ts,
        updatedAt: ts,
      };
      tracks.set(id, track);
      if (input.primaryAsset) {
        const asset: MusicFileAsset = {
          id: generateId('mast'),
          trackId: id,
          folderId: input.primaryAsset.folderId ?? null,
          filePath: requireNonEmptyString('MusicFileAsset', 'filePath', input.primaryAsset.filePath),
          fileSizeBytes: input.primaryAsset.fileSizeBytes ?? 0,
          modifiedAtMs: input.primaryAsset.modifiedAtMs ?? null,
          contentHashSha256: input.primaryAsset.contentHashSha256 ?? null,
          formatContainer: input.primaryAsset.formatContainer ?? null,
          codec: input.primaryAsset.codec ?? null,
          bitrateKbps: input.primaryAsset.bitrateKbps ?? null,
          sampleRateHz: input.primaryAsset.sampleRateHz ?? null,
          channels: input.primaryAsset.channels ?? null,
          isPrimary: input.primaryAsset.isPrimary ?? true,
          status: input.primaryAsset.status ?? 'ready',
          lastVerifiedAt: null,
          createdAt: ts,
          updatedAt: ts,
        };
        assets.set(id, [asset]);
      }
      if (input.metadataFields?.length) {
        metadataFields.set(
          id,
          input.metadataFields.map((f) => ({
            trackId: id,
            fieldName: requireNonEmptyString('MusicTrackMetadataField', 'fieldName', f.fieldName),
            source: f.source,
            valueText: f.valueText,
            synced: f.synced ?? true,
            updatedAt: ts,
          })),
        );
      }
      return buildTrackDetail(id)!;
    },

    async updateTrack(id: EntityId, input: UpdateMusicTrackInput) {
      const existing = tracks.get(id);
      if (!existing) throw notFoundError('MusicTrack', id);
      const ts = now();
      const artistName = input.artistName !== undefined ? input.artistName.trim() : existing.artistName;
      const albumTitle = input.albumTitle !== undefined ? input.albumTitle.trim() : existing.albumTitle;
      const albumArtist =
        input.albumArtist === undefined ? existing.albumArtist : input.albumArtist?.trim() || null;
      const artistId = resolveArtist(artistName, ts);
      const albumId = resolveAlbum(
        albumTitle,
        artistId,
        albumArtist ?? (artistName || null),
        input.year === undefined ? existing.year : input.year,
        'metadata',
        null,
        ts,
      );
      tracks.set(id, {
        ...existing,
        title: input.title !== undefined ? requireNonEmptyString('MusicTrack', 'title', input.title) : existing.title,
        artistId,
        artistName,
        albumId,
        albumTitle,
        albumArtist,
        genre: input.genre === undefined ? existing.genre : input.genre,
        trackNumber: input.trackNumber === undefined ? existing.trackNumber : input.trackNumber,
        discNumber: input.discNumber === undefined ? existing.discNumber : input.discNumber,
        year: input.year === undefined ? existing.year : input.year,
        durationMs: input.durationMs === undefined ? existing.durationMs : input.durationMs,
        formatContainer: input.formatContainer === undefined ? existing.formatContainer : input.formatContainer,
        codec: input.codec === undefined ? existing.codec : input.codec,
        formatStatus: input.formatStatus ?? existing.formatStatus,
        fileStatus: input.fileStatus ?? existing.fileStatus,
        inLibrary: input.inLibrary ?? existing.inLibrary,
        artworkCacheKey: input.artworkCacheKey === undefined ? existing.artworkCacheKey : input.artworkCacheKey,
        lastError: input.lastError === undefined ? existing.lastError : input.lastError,
        updatedAt: ts,
      });
      if (input.metadataFields?.length) {
        const current = new Map((metadataFields.get(id) ?? []).map((f) => [f.fieldName, f]));
        for (const f of input.metadataFields) {
          current.set(f.fieldName, {
            trackId: id,
            fieldName: f.fieldName,
            source: f.source,
            valueText: f.valueText,
            synced: f.synced ?? true,
            updatedAt: ts,
          });
        }
        metadataFields.set(id, Array.from(current.values()));
      }
      return buildTrackDetail(id)!;
    },

    async deleteTrack(id: EntityId) {
      if (!tracks.has(id)) throw notFoundError('MusicTrack', id);
      for (const list of playlistEntries.values()) {
        for (const entry of list) {
          if (entry.trackId === id) {
            entry.trackId = null;
            entry.availability = 'missing';
          }
        }
      }
      tracks.delete(id);
      assets.delete(id);
      metadataFields.delete(id);
      favorites.delete(id);
    },

    async setTrackFavorite(trackId: EntityId, favorite: boolean) {
      if (!tracks.has(trackId)) throw notFoundError('MusicTrack', trackId);
      if (favorite) favorites.add(trackId);
      else favorites.delete(trackId);
      return favorite;
    },

    async search(query: string, limitPerGroup?: number): Promise<MusicSearchResults> {
      const trimmed = query.trim();
      const limit = Math.max(1, Math.min(50, Math.floor(limitPerGroup ?? 20)));
      if (!trimmed) {
        return { query: '', usedFts: false, tracks: [], albums: [], artists: [], playlists: [] };
      }
      const needle = trimmed.toLowerCase();
      const matchedTracks = Array.from(tracks.keys())
        .map((id) => buildTrack(id)!)
        .filter(
          (t) =>
            t.inLibrary &&
            (t.title.toLowerCase().includes(needle) ||
              t.artistName.toLowerCase().includes(needle) ||
              t.albumTitle.toLowerCase().includes(needle) ||
              (t.genre ?? '').toLowerCase().includes(needle)),
        )
        .sort((a, b) => {
          const aExact = a.title.toLowerCase() === needle ? 0 : 1;
          const bExact = b.title.toLowerCase() === needle ? 0 : 1;
          return aExact - bExact || a.title.localeCompare(b.title);
        })
        .slice(0, limit);
      const matchedAlbums = (await this.listAlbums({ search: trimmed, limit, offset: 0 })).items;
      const matchedArtists = (await this.listArtists({ search: trimmed, limit, offset: 0 })).items;
      const matchedPlaylists = Array.from(playlists.values())
        .filter(
          (p) =>
            p.name.toLowerCase().includes(needle) ||
            p.description.toLowerCase().includes(needle),
        )
        .slice(0, limit)
        .map((p) => ({ ...cloneValue(p), entryCount: (playlistEntries.get(p.id) ?? []).length }));
      return {
        query: trimmed,
        usedFts: false,
        tracks: matchedTracks,
        albums: matchedAlbums,
        artists: matchedArtists,
        playlists: matchedPlaylists,
      };
    },

    async listPlaylists() {
      return Array.from(playlists.values())
        .map((p) => ({ ...cloneValue(p), entryCount: (playlistEntries.get(p.id) ?? []).length }))
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    },

    async getPlaylistById(id: EntityId) {
      const p = playlists.get(id);
      if (!p) return null;
      const entries = [...(playlistEntries.get(id) ?? [])].sort((a, b) => a.position - b.position);
      return {
        ...cloneValue(p),
        entryCount: entries.length,
        entries: cloneValue(entries),
      };
    },

    async createPlaylist(input: CreateMusicPlaylistInput) {
      const name = requireNonEmptyString('MusicPlaylist', 'name', input.name);
      const id = generateId('mpl');
      const ts = now();
      const summary: MusicPlaylistSummary = {
        id,
        name,
        description: input.description ?? '',
        customArtworkCacheKey: input.customArtworkCacheKey ?? null,
        entryCount: 0,
        createdAt: ts,
        updatedAt: ts,
      };
      playlists.set(id, summary);
      playlistEntries.set(id, []);
      return cloneValue(summary);
    },

    async updatePlaylist(id: EntityId, input: UpdateMusicPlaylistInput) {
      const existing = playlists.get(id);
      if (!existing) throw notFoundError('MusicPlaylist', id);
      const updated: MusicPlaylistSummary = {
        ...existing,
        name: input.name !== undefined ? requireNonEmptyString('MusicPlaylist', 'name', input.name) : existing.name,
        description: input.description ?? existing.description,
        customArtworkCacheKey:
          input.customArtworkCacheKey === undefined
            ? existing.customArtworkCacheKey
            : input.customArtworkCacheKey,
        entryCount: (playlistEntries.get(id) ?? []).length,
        updatedAt: now(),
      };
      playlists.set(id, updated);
      return cloneValue(updated);
    },

    async deletePlaylist(id: EntityId) {
      if (!playlists.has(id)) throw notFoundError('MusicPlaylist', id);
      playlists.delete(id);
      playlistEntries.delete(id);
    },

    async addPlaylistEntry(input: AddMusicPlaylistEntryInput) {
      const p = playlists.get(input.playlistId);
      if (!p) throw notFoundError('MusicPlaylist', input.playlistId);
      const track = tracks.get(input.trackId);
      if (!track) throw notFoundError('MusicTrack', input.trackId);
      const list = playlistEntries.get(input.playlistId) ?? [];
      const nextPos = list.reduce((max, e) => Math.max(max, e.position + 1), 0);
      const entry: MusicPlaylistEntry = {
        id: generateId('mple'),
        playlistId: input.playlistId,
        trackId: track.id,
        position: nextPos,
        snapshotTitle: track.title,
        snapshotArtist: track.artistName,
        snapshotDurationMs: track.durationMs,
        availability: !track.inLibrary ? 'unavailable' : track.fileStatus === 'missing' ? 'missing' : 'ready',
        addedAt: now(),
      };
      list.push(entry);
      playlistEntries.set(input.playlistId, list);
      p.updatedAt = entry.addedAt;
      return cloneValue(entry);
    },

    async removePlaylistEntry(playlistId: EntityId, entryId: EntityId) {
      const list = playlistEntries.get(playlistId);
      if (!list) throw notFoundError('MusicPlaylistEntry', entryId);
      const idx = list.findIndex((e) => e.id === entryId);
      if (idx === -1) throw notFoundError('MusicPlaylistEntry', entryId);
      list.splice(idx, 1);
      const p = playlists.get(playlistId);
      if (p) p.updatedAt = now();
    },

    async reorderPlaylistEntries(playlistId: EntityId, orderedEntryIds: readonly EntityId[]) {
      const p = playlists.get(playlistId);
      if (!p) throw notFoundError('MusicPlaylist', playlistId);
      const list = playlistEntries.get(playlistId) ?? [];
      const byId = new Map(list.map((e) => [e.id, e]));
      const seen = new Set<EntityId>();
      for (const id of orderedEntryIds) {
        if (!byId.has(id)) throw notFoundError('MusicPlaylistEntry', id);
        if (seen.has(id)) {
          throw validationError('MusicPlaylistEntry', 'orderedEntryIds', 'Duplicate entry IDs are not allowed when reordering.');
        }
        seen.add(id);
      }
      orderedEntryIds.forEach((id, idx) => {
        byId.get(id)!.position = idx;
      });
      p.updatedAt = now();
      return (await this.getPlaylistById(playlistId))!;
    },

    async getArtworkCacheEntry(cacheKey: string) {
      const entry = artworkCache.get(cacheKey);
      return entry ? cloneValue(entry) : null;
    },

    async upsertArtworkCacheEntry(input: UpsertMusicArtworkCacheInput) {
      const cacheKey = requireNonEmptyString('MusicArtworkCache', 'cacheKey', input.cacheKey);
      const relativePath = requireNonEmptyString('MusicArtworkCache', 'relativePath', input.relativePath);
      if (relativePath.startsWith('/') || relativePath.includes(':') || relativePath.includes('..')) {
        throw validationError('MusicArtworkCache', 'relativePath', 'Artwork relativePath must stay inside the artwork cache directory.');
      }
      if (input.byteSize < 0) {
        throw validationError('MusicArtworkCache', 'byteSize', 'Artwork byteSize must be non-negative.');
      }
      const existing = artworkCache.get(cacheKey);
      const ts = now();
      const entry: MusicArtworkCacheEntry = {
        cacheKey,
        relativePath: relativePath.replace(/\\/g, '/'),
        mimeType: input.mimeType,
        byteSize: input.byteSize,
        widthPx: input.widthPx ?? null,
        heightPx: input.heightPx ?? null,
        sourceKind: input.sourceKind,
        lastAccessedAt: ts,
        createdAt: existing?.createdAt ?? ts,
      };
      artworkCache.set(cacheKey, entry);
      return cloneValue(entry);
    },

    async touchArtworkCacheEntry(cacheKey: string) {
      const entry = artworkCache.get(cacheKey);
      if (!entry) throw notFoundError('MusicArtworkCache', cacheKey);
      entry.lastAccessedAt = now();
    },
  };
}
