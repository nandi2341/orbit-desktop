import { create } from 'zustand';
import { getServices, isRepositoryError } from '../services/index.ts';
import { usePlaybackStore } from './playbackStore.ts';
import type {
  ArtistArtworkSearchResult,
  ArtistArtworkUpdateResult,
  ArtworkCacheStats,
  BackfillArtworkSummary,
  DuplicateGroup,
  DuplicateMatchKind,
  EntityId,
  MusicAlbumSummary,
  MusicArtistSummary,
  MusicFolder,
  MusicPage,
  MusicPlaylistDetail,
  MusicPlaylistSummary,
  MusicSearchResults,
  MusicSettings,
  MusicTrack,
  MusicTrackFilter,
  MusicViewKey,
  MusicViewPreference,
  PlaylistArtworkUpdateResult,
  ResolvedArtwork,
  ScanJobSnapshot,
  ScanMode,
  TrackMetadataEditResult,
  TrackMetadataView,
  UpdateTrackMetadataInput,
  UpsertMusicViewPreferenceInput,
  WatcherStatus,
} from '../types/index.ts';

export const DEFAULT_LIBRARY_PAGE_SIZE = 50;
export const MAX_ARTWORK_CACHE_ENTRIES = 128;
const SUB_SIDEBAR_STORAGE_KEY = 'orbit.music.subSidebarCollapsed';

function readSubSidebarCollapsed(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(SUB_SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSubSidebarCollapsed(collapsed: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SUB_SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
}

function emptyPage<T>(limit = DEFAULT_LIBRARY_PAGE_SIZE): MusicPage<T> {
  return { items: [], total: 0, limit, offset: 0, hasMore: false };
}

function errorMessage(err: unknown, fallback: string): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

/**
 * Inserts/promotes an artwork entry into a bounded Map-backed LRU object (max 128 entries)
 * to keep frontend memory strictly bounded on 8 GB RAM hardware.
 */
function putBoundedArtwork(
  current: Record<EntityId, ResolvedArtwork>,
  order: readonly EntityId[],
  trackId: EntityId,
  artwork: ResolvedArtwork,
): { artworkByTrackId: Record<EntityId, ResolvedArtwork>; artworkOrder: EntityId[] } {
  const nextOrder = order.filter((id) => id !== trackId);
  nextOrder.push(trackId);
  const nextMap: Record<EntityId, ResolvedArtwork> = { ...current, [trackId]: artwork };

  while (nextOrder.length > MAX_ARTWORK_CACHE_ENTRIES) {
    const evicted = nextOrder.shift();
    if (evicted !== undefined) {
      delete nextMap[evicted];
    }
  }
  return { artworkByTrackId: nextMap, artworkOrder: nextOrder };
}

let tracksSeq = 0;
let albumsSeq = 0;
let artistsSeq = 0;
let searchSeq = 0;
let lastCompletedScanJobId: string | null = null;
const inflightArtwork = new Map<EntityId, Promise<ResolvedArtwork | null>>();
const failedArtworkIds = new Set<EntityId>();

export interface MusicLibraryLoadingFlags {
  hydrating: boolean;
  tracks: boolean;
  albums: boolean;
  artists: boolean;
  playlists: boolean;
  search: boolean;
  metadata: boolean;
  scan: boolean;
}

export interface MusicLibraryState {
  initialized: boolean;
  activeSubView: MusicViewKey;
  subSidebarCollapsed: boolean;
  listeningStatsOpen: boolean;
  searchOpen: boolean;
  pendingAlbumId: EntityId | null;
  pendingArtistId: EntityId | null;
  settings: MusicSettings | null;
  viewPreferences: Partial<Record<MusicViewKey, MusicViewPreference>>;
  folders: MusicFolder[];
  tracksPage: MusicPage<MusicTrack>;
  tracksFilter: MusicTrackFilter;
  albumsPage: MusicPage<MusicAlbumSummary>;
  artistsPage: MusicPage<MusicArtistSummary>;
  playlists: MusicPlaylistSummary[];
  activePlaylist: MusicPlaylistDetail | null;
  searchQuery: string;
  searchResults: MusicSearchResults | null;
  activeScanJob: ScanJobSnapshot | null;
  scanJobs: ScanJobSnapshot[];
  watcherStatus: WatcherStatus | null;
  duplicateGroups: DuplicateGroup[];
  artworkCacheStats: ArtworkCacheStats | null;
  artworkByTrackId: Record<EntityId, ResolvedArtwork>;
  artworkOrder: EntityId[];
  loading: MusicLibraryLoadingFlags;
  error: string | null;

  hydrate: () => Promise<void>;
  setSubView: (view: MusicViewKey) => void;
  setListeningStatsOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  openAlbumById: (albumId: EntityId) => void;
  openArtistById: (artistId: EntityId) => void;
  clearPendingDetail: () => void;
  toggleSubSidebar: () => void;
  setSubSidebarCollapsed: (collapsed: boolean) => void;
  upsertViewPreference: (input: UpsertMusicViewPreferenceInput) => Promise<void>;

  loadTracksPage: (reset?: boolean) => Promise<void>;
  setTracksFilter: (patch: Partial<MusicTrackFilter>) => Promise<void>;
  loadAlbumsPage: (reset?: boolean, search?: string) => Promise<void>;
  loadArtistsPage: (reset?: boolean, search?: string) => Promise<void>;
  search: (query: string) => Promise<void>;
  toggleFavorite: (trackId: EntityId) => Promise<boolean | null>;

  registerFolder: (path: string, label?: string) => Promise<MusicFolder | null>;
  removeFolder: (id: EntityId) => Promise<number | null>;
  scanFolder: (folderId: EntityId, mode?: ScanMode) => Promise<ScanJobSnapshot | null>;
  scanAllFolders: (mode?: ScanMode) => Promise<ScanJobSnapshot | null>;
  cancelScan: (jobId: EntityId) => Promise<boolean>;
  applyScanProgress: (job: ScanJobSnapshot) => void;
  setWatcherEnabled: (enabled: boolean) => Promise<void>;
  detectDuplicates: () => Promise<void>;
  loadDuplicateGroups: (matchKind?: DuplicateMatchKind) => Promise<void>;
  refreshAvailability: () => Promise<void>;

  loadPlaylists: () => Promise<void>;
  openPlaylist: (id: EntityId) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<MusicPlaylistSummary | null>;
  renamePlaylist: (id: EntityId, name: string) => Promise<void>;
  deletePlaylist: (id: EntityId) => Promise<void>;
  addPlaylistEntry: (playlistId: EntityId, trackId: EntityId) => Promise<void>;
  removePlaylistEntry: (playlistId: EntityId, entryId: EntityId) => Promise<void>;
  reorderPlaylistEntries: (playlistId: EntityId, orderedEntryIds: readonly EntityId[]) => Promise<void>;

  getTrackMetadata: (trackId: EntityId) => Promise<TrackMetadataView | null>;
  updateTrackMetadata: (input: UpdateTrackMetadataInput) => Promise<TrackMetadataEditResult | null>;
  resolveTrackArtwork: (trackId: EntityId) => Promise<ResolvedArtwork | null>;
  refreshTrackArtwork: (trackId: EntityId) => Promise<ResolvedArtwork | null>;
  refreshArtworkCacheStats: () => Promise<void>;
  clearArtworkCache: () => Promise<void>;
  backfillMissingArtwork: () => Promise<BackfillArtworkSummary | null>;
  setArtistArtworkBase64: (
    artistId: EntityId,
    imageBase64: string,
  ) => Promise<ArtistArtworkUpdateResult | null>;
  searchArtistArtwork: (query: string) => Promise<ArtistArtworkSearchResult[]>;
  fetchArtistArtworkPreview: (imageUrl: string) => Promise<string | null>;
  importArtistArtworkUrl: (input: {
    artistId: EntityId;
    imageUrl: string;
    attribution?: string | null;
    sourceUrl?: string | null;
  }) => Promise<ArtistArtworkUpdateResult | null>;
  clearArtistArtwork: (artistId: EntityId) => Promise<ArtistArtworkUpdateResult | null>;
  setPlaylistArtworkBase64: (
    playlistId: EntityId,
    imageBase64: string,
  ) => Promise<PlaylistArtworkUpdateResult | null>;
  clearPlaylistArtwork: (playlistId: EntityId) => Promise<PlaylistArtworkUpdateResult | null>;

  clearError: () => void;
}

export const useMusicLibraryStore = create<MusicLibraryState>((set, get) => ({
  initialized: false,
  activeSubView: 'home',
  subSidebarCollapsed: readSubSidebarCollapsed(),
  listeningStatsOpen: false,
  searchOpen: false,
  pendingAlbumId: null,
  pendingArtistId: null,
  settings: null,
  viewPreferences: {},
  folders: [],
  tracksPage: emptyPage<MusicTrack>(),
  tracksFilter: { limit: DEFAULT_LIBRARY_PAGE_SIZE, offset: 0, inLibrary: true },
  albumsPage: emptyPage<MusicAlbumSummary>(),
  artistsPage: emptyPage<MusicArtistSummary>(),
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
  loading: {
    hydrating: false,
    tracks: false,
    albums: false,
    artists: false,
    playlists: false,
    search: false,
    metadata: false,
    scan: false,
  },
  error: null,

  hydrate: async () => {
    set((s) => ({ loading: { ...s.loading, hydrating: true }, error: null }));
    try {
      const { music, scanner, media } = getServices();
      const [settings, viewPrefs, folders, playlists, watcherStatus, scanJobs, cacheStats] =
        await Promise.all([
          music.getSettings(),
          music.listViewPreferences(),
          music.listFolders(),
          music.listPlaylists(),
          scanner.getWatcherStatus(),
          scanner.listJobs(10),
          media.getArtworkCacheStats(),
        ]);

      const viewMap: Partial<Record<MusicViewKey, MusicViewPreference>> = {};
      for (const vp of viewPrefs) viewMap[vp.viewKey] = vp;

      const active =
        scanJobs.find((j) => j.status === 'running' || j.status === 'queued') ?? null;

      set((s) => ({
        initialized: true,
        settings,
        viewPreferences: viewMap,
        folders,
        playlists,
        watcherStatus,
        scanJobs,
        activeScanJob: active,
        artworkCacheStats: cacheStats,
        loading: { ...s.loading, hydrating: false },
      }));

      await Promise.all([
        get().loadTracksPage(true),
        get().loadAlbumsPage(true),
        get().loadArtistsPage(true),
      ]);
    } catch (err) {
      set((s) => ({
        loading: { ...s.loading, hydrating: false },
        error: errorMessage(err, 'Failed to load music library.'),
      }));
    }
  },

  setSubView: (view) => set({ activeSubView: view }),
  setListeningStatsOpen: (open) => set({ listeningStatsOpen: open }),
  setSearchOpen: (open) => set({ searchOpen: open }),
  openAlbumById: (albumId) =>
    set({
      activeSubView: 'albums',
      listeningStatsOpen: false,
      searchOpen: false,
      pendingAlbumId: albumId,
      pendingArtistId: null,
    }),
  openArtistById: (artistId) =>
    set({
      activeSubView: 'artists',
      listeningStatsOpen: false,
      searchOpen: false,
      pendingArtistId: artistId,
      pendingAlbumId: null,
    }),
  clearPendingDetail: () => set({ pendingAlbumId: null, pendingArtistId: null }),
  toggleSubSidebar: () => {
    const next = !get().subSidebarCollapsed;
    writeSubSidebarCollapsed(next);
    set({ subSidebarCollapsed: next });
  },
  setSubSidebarCollapsed: (collapsed) => {
    writeSubSidebarCollapsed(collapsed);
    set({ subSidebarCollapsed: collapsed });
  },

  upsertViewPreference: async (input) => {
    try {
      const saved = await getServices().music.upsertViewPreference(input);
      set((s) => ({
        viewPreferences: { ...s.viewPreferences, [saved.viewKey]: saved },
      }));
    } catch (err) {
      set({ error: errorMessage(err, 'Could not save view preference.') });
    }
  },

  loadTracksPage: async (reset = false) => {
    const reqId = ++tracksSeq;
    const prev = get().tracksPage;
    const filter = get().tracksFilter;
    const limit = filter.limit ?? DEFAULT_LIBRARY_PAGE_SIZE;
    const offset = reset ? 0 : prev.offset + prev.items.length;

    set((s) => ({ loading: { ...s.loading, tracks: true }, error: null }));
    try {
      const page = await getServices().music.listTracks({ ...filter, limit, offset });
      if (reqId !== tracksSeq) return;
      set((s) => ({
        tracksPage: reset
          ? page
          : {
              ...page,
              items: [...s.tracksPage.items, ...page.items],
              offset: 0,
            },
        loading: { ...s.loading, tracks: false },
      }));
    } catch (err) {
      if (reqId !== tracksSeq) return;
      set((s) => ({
        loading: { ...s.loading, tracks: false },
        error: errorMessage(err, 'Could not load tracks.'),
      }));
    }
  },

  setTracksFilter: async (patch) => {
    set((s) => ({
      tracksFilter: { ...s.tracksFilter, ...patch, offset: 0 },
    }));
    await get().loadTracksPage(true);
  },

  loadAlbumsPage: async (reset = false, search) => {
    const reqId = ++albumsSeq;
    const prev = get().albumsPage;
    const limit = DEFAULT_LIBRARY_PAGE_SIZE;
    const offset = reset ? 0 : prev.items.length;

    set((s) => ({ loading: { ...s.loading, albums: true } }));
    try {
      const page = await getServices().music.listAlbums({ search, limit, offset });
      if (reqId !== albumsSeq) return;
      set((s) => ({
        albumsPage: reset
          ? page
          : { ...page, items: [...s.albumsPage.items, ...page.items], offset: 0 },
        loading: { ...s.loading, albums: false },
      }));
    } catch (err) {
      if (reqId !== albumsSeq) return;
      set((s) => ({
        loading: { ...s.loading, albums: false },
        error: errorMessage(err, 'Could not load albums.'),
      }));
    }
  },

  loadArtistsPage: async (reset = false, search) => {
    const reqId = ++artistsSeq;
    const prev = get().artistsPage;
    const limit = DEFAULT_LIBRARY_PAGE_SIZE;
    const offset = reset ? 0 : prev.items.length;

    set((s) => ({ loading: { ...s.loading, artists: true } }));
    try {
      const page = await getServices().music.listArtists({ search, limit, offset });
      if (reqId !== artistsSeq) return;
      set((s) => ({
        artistsPage: reset
          ? page
          : { ...page, items: [...s.artistsPage.items, ...page.items], offset: 0 },
        loading: { ...s.loading, artists: false },
      }));
    } catch (err) {
      if (reqId !== artistsSeq) return;
      set((s) => ({
        loading: { ...s.loading, artists: false },
        error: errorMessage(err, 'Could not load artists.'),
      }));
    }
  },

  search: async (query) => {
    const reqId = ++searchSeq;
    set({ searchQuery: query });
    const trimmed = query.trim();
    if (!trimmed) {
      set((s) => ({ searchResults: null, loading: { ...s.loading, search: false } }));
      return;
    }

    set((s) => ({ loading: { ...s.loading, search: true }, error: null }));
    try {
      const results = await getServices().music.search(trimmed, 20);
      if (reqId !== searchSeq) return;
      set((s) => ({ searchResults: results, loading: { ...s.loading, search: false } }));
    } catch (err) {
      if (reqId !== searchSeq) return;
      set((s) => ({
        loading: { ...s.loading, search: false },
        error: errorMessage(err, 'Music search failed.'),
      }));
    }
  },

  toggleFavorite: async (trackId) => {
    const existing = get().tracksPage.items.find((t) => t.id === trackId);
    try {
      let currentFav: boolean;
      if (existing) {
        currentFav = existing.isFavorite;
      } else {
        const fetched = await getServices().music.getTrackById(trackId);
        if (!fetched) {
          return null;
        }
        currentFav = fetched.isFavorite;
      }
      const nextFav = !currentFav;
      const saved = await getServices().music.setTrackFavorite(trackId, nextFav);
      set((s) => ({
        tracksPage: {
          ...s.tracksPage,
          items: s.tracksPage.items.map((t) =>
            t.id === trackId ? { ...t, isFavorite: saved } : t,
          ),
        },
      }));
      return saved;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not update favorite status.') });
      return null;
    }
  },

  registerFolder: async (path, label) => {
    set({ error: null });
    try {
      const folder = await getServices().music.registerFolder({ path, label, enabled: true });
      const folders = await getServices().music.listFolders();
      set({ folders });
      return folder;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not register music folder.') });
      return null;
    }
  },

  removeFolder: async (id) => {
    set({ error: null });
    try {
      const summary = await getServices().music.removeFolder(id);
      const folders = await getServices().music.listFolders();
      set({ folders });
      await get().loadTracksPage(true);
      return summary.affectedTrackCount;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not remove music folder.') });
      return null;
    }
  },

  scanFolder: async (folderId, mode = 'incremental') => {
    set((s) => ({ loading: { ...s.loading, scan: true }, error: null }));
    try {
      const job = await getServices().scanner.scanFolder(folderId, mode);
      get().applyScanProgress(job);
      return job;
    } catch (err) {
      set((s) => ({
        loading: { ...s.loading, scan: false },
        error: errorMessage(err, 'Could not start folder scan.'),
      }));
      return null;
    }
  },

  scanAllFolders: async (mode = 'incremental') => {
    set((s) => ({ loading: { ...s.loading, scan: true }, error: null }));
    try {
      const job = await getServices().scanner.scanAllFolders(mode);
      get().applyScanProgress(job);
      return job;
    } catch (err) {
      set((s) => ({
        loading: { ...s.loading, scan: false },
        error: errorMessage(err, 'Could not start library scan.'),
      }));
      return null;
    }
  },

  cancelScan: async (jobId) => {
    try {
      return await getServices().scanner.cancelJob(jobId);
    } catch (err) {
      set({ error: errorMessage(err, 'Could not cancel scan job.') });
      return false;
    }
  },

  applyScanProgress: (job) => {
    const isTerminal =
      job.status === 'completed' ||
      job.status === 'cancelled' ||
      job.status === 'failed' ||
      job.status === 'interrupted';

    set((s) => {
      const others = s.scanJobs.filter((j) => j.id !== job.id);
      return {
        activeScanJob: isTerminal ? null : job,
        scanJobs: [job, ...others].slice(0, 20),
        loading: { ...s.loading, scan: !isTerminal },
      };
    });

    if (job.status === 'completed' && lastCompletedScanJobId !== job.id) {
      lastCompletedScanJobId = job.id;
      failedArtworkIds.clear();
      void getServices()
        .music.listFolders()
        .then((folders) => set({ folders }))
        .catch((err) => {
          console.warn('[orbit-music] failed refreshing folders after scan:', errorMessage(err, 'unknown error'));
        });
      void get().loadTracksPage(true);
      void get().loadAlbumsPage(true);
      void get().loadArtistsPage(true);
    }
  },

  setWatcherEnabled: async (enabled) => {
    set({ error: null });
    try {
      const watcherStatus = await getServices().scanner.setWatcherEnabled(enabled);
      set({ watcherStatus });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not update filesystem watcher.') });
    }
  },

  detectDuplicates: async () => {
    set({ error: null });
    try {
      const duplicateGroups = await getServices().scanner.detectDuplicates();
      set({ duplicateGroups });
    } catch (err) {
      set({ error: errorMessage(err, 'Duplicate detection failed.') });
    }
  },

  loadDuplicateGroups: async (matchKind) => {
    try {
      const duplicateGroups = await getServices().scanner.listDuplicateGroups(matchKind);
      set({ duplicateGroups });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not load duplicate groups.') });
    }
  },

  refreshAvailability: async () => {
    set({ error: null });
    try {
      await getServices().scanner.refreshAvailability();
      const folders = await getServices().music.listFolders();
      set({ folders });
      await get().loadTracksPage(true);
    } catch (err) {
      set({ error: errorMessage(err, 'Could not refresh file availability.') });
    }
  },

  loadPlaylists: async () => {
    set((s) => ({ loading: { ...s.loading, playlists: true } }));
    try {
      const playlists = await getServices().music.listPlaylists();
      set((s) => ({ playlists, loading: { ...s.loading, playlists: false } }));
    } catch (err) {
      set((s) => ({
        loading: { ...s.loading, playlists: false },
        error: errorMessage(err, 'Could not load playlists.'),
      }));
    }
  },

  openPlaylist: async (id) => {
    set((s) => ({ loading: { ...s.loading, playlists: true }, error: null }));
    try {
      const detail = await getServices().music.getPlaylistById(id);
      set((s) => ({ activePlaylist: detail, loading: { ...s.loading, playlists: false } }));
    } catch (err) {
      set((s) => ({
        loading: { ...s.loading, playlists: false },
        error: errorMessage(err, 'Could not open playlist.'),
      }));
    }
  },

  createPlaylist: async (name, description) => {
    set({ error: null });
    try {
      const created = await getServices().music.createPlaylist({ name, description });
      await get().loadPlaylists();
      return created;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not create playlist.') });
      return null;
    }
  },

  renamePlaylist: async (id, name) => {
    set({ error: null });
    try {
      await getServices().music.updatePlaylist(id, { name });
      await get().loadPlaylists();
      if (get().activePlaylist?.id === id) {
        await get().openPlaylist(id);
      }
    } catch (err) {
      set({ error: errorMessage(err, 'Could not rename playlist.') });
    }
  },

  deletePlaylist: async (id) => {
    set({ error: null });
    try {
      await getServices().music.deletePlaylist(id);
      if (get().activePlaylist?.id === id) {
        set({ activePlaylist: null });
      }
      await get().loadPlaylists();
    } catch (err) {
      set({ error: errorMessage(err, 'Could not delete playlist.') });
    }
  },

  addPlaylistEntry: async (playlistId, trackId) => {
    set({ error: null });
    try {
      await getServices().music.addPlaylistEntry({ playlistId, trackId });
      await get().loadPlaylists();
      if (get().activePlaylist?.id === playlistId) {
        await get().openPlaylist(playlistId);
      }
    } catch (err) {
      set({ error: errorMessage(err, 'Could not add track to playlist.') });
    }
  },

  removePlaylistEntry: async (playlistId, entryId) => {
    set({ error: null });
    try {
      await getServices().music.removePlaylistEntry(playlistId, entryId);
      await get().loadPlaylists();
      if (get().activePlaylist?.id === playlistId) {
        await get().openPlaylist(playlistId);
      }
    } catch (err) {
      set({ error: errorMessage(err, 'Could not remove playlist entry.') });
    }
  },

  reorderPlaylistEntries: async (playlistId, orderedEntryIds) => {
    const previous = get().activePlaylist;
    if (previous && previous.id === playlistId) {
      const byId = new Map(previous.entries.map((e) => [e.id, e]));
      const nextEntries = orderedEntryIds
        .map((id, idx) => {
          const entry = byId.get(id);
          return entry ? { ...entry, position: idx } : null;
        })
        .filter((e): e is NonNullable<typeof e> => e !== null);
      if (nextEntries.length === previous.entries.length) {
        set({ activePlaylist: { ...previous, entries: nextEntries }, error: null });
      } else {
        set({ error: null });
      }
    } else {
      set({ error: null });
    }
    try {
      const updated = await getServices().music.reorderPlaylistEntries(playlistId, orderedEntryIds);
      set({ activePlaylist: updated });
    } catch (err) {
      if (previous && previous.id === playlistId) {
        set({ activePlaylist: previous, error: errorMessage(err, 'Could not reorder playlist.') });
      } else {
        set({ error: errorMessage(err, 'Could not reorder playlist.') });
      }
    }
  },

  getTrackMetadata: async (trackId) => {
    set((s) => ({ loading: { ...s.loading, metadata: true }, error: null }));
    try {
      const view = await getServices().media.getTrackMetadata(trackId);
      set((s) => ({ loading: { ...s.loading, metadata: false } }));
      return view;
    } catch (err) {
      set((s) => ({
        loading: { ...s.loading, metadata: false },
        error: errorMessage(err, 'Could not load track metadata.'),
      }));
      return null;
    }
  },

  updateTrackMetadata: async (input) => {
    set((s) => ({ loading: { ...s.loading, metadata: true }, error: null }));
    try {
      const res = await getServices().media.updateTrackMetadata(input);
      set((s) => ({
        tracksPage: {
          ...s.tracksPage,
          items: s.tracksPage.items.map((t) =>
            t.id === res.track.id
              ? {
                  ...t,
                  title: res.track.title,
                  artistId: res.track.artistId,
                  artistName: res.track.artistName,
                  albumId: res.track.albumId,
                  albumTitle: res.track.albumTitle,
                  genre: res.track.genre,
                  trackNumber: res.track.trackNumber,
                  discNumber: res.track.discNumber,
                  year: res.track.year,
                  artworkCacheKey: res.track.artworkCacheKey,
                }
              : t,
          ),
        },
        loading: { ...s.loading, metadata: false },
      }));
      await Promise.all([get().loadAlbumsPage(true), get().loadArtistsPage(true)]);
      return res;
    } catch (err) {
      set((s) => ({
        loading: { ...s.loading, metadata: false },
        error: errorMessage(err, 'Could not update track metadata.'),
      }));
      return null;
    }
  },

  resolveTrackArtwork: async (trackId) => {
    const cached = get().artworkByTrackId[trackId];
    if (cached) {
      // Promote MRU order cleanly.
      set((s) => putBoundedArtwork(s.artworkByTrackId, s.artworkOrder, trackId, cached));
      return cached;
    }
    if (failedArtworkIds.has(trackId)) {
      return null;
    }
    const existingInflight = inflightArtwork.get(trackId);
    if (existingInflight) {
      return existingInflight;
    }
    const promise = getServices()
      .media.resolveTrackArtwork(trackId)
      .then((resolved) => {
        failedArtworkIds.delete(trackId);
        set((s) => putBoundedArtwork(s.artworkByTrackId, s.artworkOrder, trackId, resolved));
        return resolved;
      })
      .catch((err) => {
        failedArtworkIds.add(trackId);
        console.warn(
          '[orbit-music] artwork resolution failed:',
          errorMessage(err, 'unknown error'),
        );
        return null;
      })
      .finally(() => {
        inflightArtwork.delete(trackId);
      });
    inflightArtwork.set(trackId, promise);
    return promise;
  },

  refreshTrackArtwork: async (trackId) => {
    failedArtworkIds.delete(trackId);
    try {
      const resolved = await getServices().media.refreshTrackArtwork(trackId);
      set((s) => ({
        ...putBoundedArtwork(s.artworkByTrackId, s.artworkOrder, trackId, resolved),
        tracksPage: {
          ...s.tracksPage,
          items: s.tracksPage.items.map((t) =>
            t.id === trackId ? { ...t, artworkCacheKey: resolved.cacheKey } : t,
          ),
        },
      }));
      if (usePlaybackStore.getState().queue?.currentTrackId === trackId) {
        void usePlaybackStore.getState().refreshCurrentArtwork(trackId);
      }
      void get().loadAlbumsPage(true);
      await get().refreshArtworkCacheStats();
      return resolved;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not refresh artwork.') });
      return null;
    }
  },

  refreshArtworkCacheStats: async () => {
    try {
      const artworkCacheStats = await getServices().media.getArtworkCacheStats();
      set({ artworkCacheStats });
    } catch {
      // Non-fatal stats refresh.
    }
  },

  clearArtworkCache: async () => {
    set({ error: null });
    try {
      await getServices().media.clearArtworkCache();
      failedArtworkIds.clear();
      inflightArtwork.clear();
      set((s) => ({
        artworkByTrackId: {},
        artworkOrder: [],
        tracksPage: {
          ...s.tracksPage,
          items: s.tracksPage.items.map((t) => ({ ...t, artworkCacheKey: null })),
        },
        artistsPage: {
          ...s.artistsPage,
          items: s.artistsPage.items.map((a) => ({
            ...a,
            artworkCacheKey: null,
            artworkSource: null,
            artworkAttribution: null,
            artworkSourceUrl: null,
          })),
        },
      }));
      void get().loadAlbumsPage(true);
      const activeId = usePlaybackStore.getState().queue?.currentTrackId ?? null;
      if (activeId) {
        void usePlaybackStore.getState().refreshCurrentArtwork(activeId);
      }
      await get().refreshArtworkCacheStats();
    } catch (err) {
      set({ error: errorMessage(err, 'Could not clear artwork cache.') });
    }
  },

  backfillMissingArtwork: async () => {
    set({ error: null });
    try {
      const summary = await getServices().media.backfillMissingArtwork();
      failedArtworkIds.clear();
      set({ artworkByTrackId: {}, artworkOrder: [] });
      await Promise.all([
        get().loadTracksPage(true),
        get().loadAlbumsPage(true),
        get().loadArtistsPage(true),
        get().refreshArtworkCacheStats(),
      ]);
      const activeId = usePlaybackStore.getState().queue?.currentTrackId ?? null;
      if (activeId) {
        void usePlaybackStore.getState().refreshCurrentArtwork(activeId);
      }
      return summary;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not recover missing artwork.') });
      return null;
    }
  },

  setArtistArtworkBase64: async (artistId, imageBase64) => {
    set({ error: null });
    try {
      const res = await getServices().media.setArtistArtworkBase64(artistId, imageBase64);
      set((s) => ({
        artistsPage: {
          ...s.artistsPage,
          items: s.artistsPage.items.map((a) =>
            a.id === artistId
              ? {
                  ...a,
                  artworkCacheKey: res.cacheKey,
                  artworkSource: res.artworkSource,
                  artworkAttribution: res.artworkAttribution,
                  artworkSourceUrl: res.artworkSourceUrl,
                }
              : a,
          ),
        },
      }));
      await get().refreshArtworkCacheStats();
      return res;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not save artist artwork.') });
      return null;
    }
  },

  searchArtistArtwork: async (query) => {
    set({ error: null });
    try {
      return await getServices().media.searchArtistArtwork(query);
    } catch (err) {
      set({ error: errorMessage(err, 'Could not search online for artist artwork.') });
      return [];
    }
  },

  fetchArtistArtworkPreview: async (imageUrl) => {
    try {
      return await getServices().media.fetchArtistArtworkPreview(imageUrl);
    } catch (err) {
      console.warn(
        '[orbit-music] artist artwork preview failed:',
        errorMessage(err, 'unknown error'),
      );
      return null;
    }
  },

  importArtistArtworkUrl: async (input) => {
    set({ error: null });
    try {
      const res = await getServices().media.importArtistArtworkUrl(input);
      set((s) => ({
        artistsPage: {
          ...s.artistsPage,
          items: s.artistsPage.items.map((a) =>
            a.id === input.artistId
              ? {
                  ...a,
                  artworkCacheKey: res.cacheKey,
                  artworkSource: res.artworkSource,
                  artworkAttribution: res.artworkAttribution,
                  artworkSourceUrl: res.artworkSourceUrl,
                }
              : a,
          ),
        },
      }));
      await get().refreshArtworkCacheStats();
      return res;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not import artist artwork from URL.') });
      return null;
    }
  },

  clearArtistArtwork: async (artistId) => {
    set({ error: null });
    try {
      const res = await getServices().media.clearArtistArtwork(artistId);
      set((s) => ({
        artistsPage: {
          ...s.artistsPage,
          items: s.artistsPage.items.map((a) =>
            a.id === artistId
              ? {
                  ...a,
                  artworkCacheKey: null,
                  artworkSource: null,
                  artworkAttribution: null,
                  artworkSourceUrl: null,
                }
              : a,
          ),
        },
      }));
      return res;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not reset artist artwork.') });
      return null;
    }
  },

  setPlaylistArtworkBase64: async (playlistId, imageBase64) => {
    set({ error: null });
    try {
      const res = await getServices().media.setPlaylistArtworkBase64(playlistId, imageBase64);
      set((s) => ({
        playlists: s.playlists.map((p) =>
          p.id === playlistId ? { ...p, customArtworkCacheKey: res.cacheKey } : p,
        ),
        activePlaylist:
          s.activePlaylist && s.activePlaylist.id === playlistId
            ? { ...s.activePlaylist, customArtworkCacheKey: res.cacheKey }
            : s.activePlaylist,
      }));
      return res;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not save playlist artwork.') });
      return null;
    }
  },

  clearPlaylistArtwork: async (playlistId) => {
    set({ error: null });
    try {
      const res = await getServices().media.clearPlaylistArtwork(playlistId);
      set((s) => ({
        playlists: s.playlists.map((p) =>
          p.id === playlistId ? { ...p, customArtworkCacheKey: null } : p,
        ),
        activePlaylist:
          s.activePlaylist && s.activePlaylist.id === playlistId
            ? { ...s.activePlaylist, customArtworkCacheKey: null }
            : s.activePlaylist,
      }));
      return res;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not remove playlist artwork.') });
      return null;
    }
  },

  clearError: () => set({ error: null }),
}));
