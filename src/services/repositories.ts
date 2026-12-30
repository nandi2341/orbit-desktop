import type {
  AddMusicPlaylistEntryInput,
  AppSettings,
  CalendarEvent,
  CalendarEventFilter,
  CreateCalendarEventInput,
  CreateMusicPlaylistInput,
  CreateMusicTrackInput,
  CreateNoteFolderInput,
  CreateNoteInput,
  CreateNoteTagInput,
  CreateTaskInput,
  CreateTaskProjectInput,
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
  Note,
  NoteFilter,
  NoteFolder,
  NoteTag,
  RegisterMusicFolderInput,
  RemoveMusicFolderSummary,
  Task,
  TaskFilter,
  TaskProject,
  ThemeDefinition,
  UpdateAppSettingsInput,
  UpdateCalendarEventInput,
  UpdateMusicFolderInput,
  UpdateMusicPlaylistInput,
  UpdateMusicSettingsInput,
  UpdateMusicSourcePreferenceInput,
  UpdateMusicTrackInput,
  UpdateNoteInput,
  UpdateTaskInput,
  UpsertMusicArtworkCacheInput,
  UpsertMusicViewPreferenceInput,
} from '../types/index.ts';

/**
 * Storage-agnostic repository contracts.
 * Browser preview and tests consume these interfaces via in-memory adapters; desktop
 * runtime uses typed Tauri IPC + Rust/SQLite adapters without modifying feature components.
 */

export interface NotesRepository {
  list(filter?: NoteFilter): Promise<Note[]>;
  getById(id: EntityId): Promise<Note | null>;
  create(input: CreateNoteInput): Promise<Note>;
  update(id: EntityId, input: UpdateNoteInput): Promise<Note>;
  delete(id: EntityId): Promise<void>;
  listFolders(): Promise<NoteFolder[]>;
  createFolder(input: CreateNoteFolderInput): Promise<NoteFolder>;
  listTags(): Promise<NoteTag[]>;
  createTag(input: CreateNoteTagInput): Promise<NoteTag>;
}

export interface TasksRepository {
  list(filter?: TaskFilter): Promise<Task[]>;
  getById(id: EntityId): Promise<Task | null>;
  create(input: CreateTaskInput): Promise<Task>;
  update(id: EntityId, input: UpdateTaskInput): Promise<Task>;
  delete(id: EntityId): Promise<void>;
  listProjects(): Promise<TaskProject[]>;
  createProject(input: CreateTaskProjectInput): Promise<TaskProject>;
  addSubtask(taskId: EntityId, title: string, completed?: boolean): Promise<Task>;
  toggleSubtask(taskId: EntityId, subtaskId: EntityId): Promise<Task>;
  deleteSubtask(taskId: EntityId, subtaskId: EntityId): Promise<Task>;
  reorder(orderedIds: readonly EntityId[]): Promise<Task[]>;
}

export interface CalendarRepository {
  list(filter?: CalendarEventFilter): Promise<CalendarEvent[]>;
  getById(id: EntityId): Promise<CalendarEvent | null>;
  create(input: CreateCalendarEventInput): Promise<CalendarEvent>;
  update(id: EntityId, input: UpdateCalendarEventInput): Promise<CalendarEvent>;
  delete(id: EntityId): Promise<void>;
}

export interface SettingsRepository {
  get(): Promise<AppSettings>;
  update(input: UpdateAppSettingsInput): Promise<AppSettings>;
}

export interface ThemesRepository {
  list(): Promise<ThemeDefinition[]>;
  getById(id: string): Promise<ThemeDefinition | null>;
  save(theme: ThemeDefinition): Promise<ThemeDefinition>;
  delete(id: string): Promise<void>;
}

export interface MusicRepository {
  listSources(): Promise<MusicSourceRecord[]>;
  updateSourcePreference(
    sourceId: EntityId,
    input: UpdateMusicSourcePreferenceInput,
  ): Promise<MusicSourceRecord>;
  getSettings(): Promise<MusicSettings>;
  updateSettings(input: UpdateMusicSettingsInput): Promise<MusicSettings>;
  listViewPreferences(): Promise<MusicViewPreference[]>;
  upsertViewPreference(input: UpsertMusicViewPreferenceInput): Promise<MusicViewPreference>;
  listFolders(): Promise<MusicFolder[]>;
  registerFolder(input: RegisterMusicFolderInput): Promise<MusicFolder>;
  updateFolder(id: EntityId, input: UpdateMusicFolderInput): Promise<MusicFolder>;
  removeFolder(id: EntityId): Promise<RemoveMusicFolderSummary>;
  listArtists(query?: MusicBrowseQuery): Promise<MusicPage<MusicArtistSummary>>;
  listAlbums(query?: MusicBrowseQuery): Promise<MusicPage<MusicAlbumSummary>>;
  listTracks(filter?: MusicTrackFilter): Promise<MusicPage<MusicTrack>>;
  getTrackById(id: EntityId): Promise<MusicTrackDetail | null>;
  createTrack(input: CreateMusicTrackInput): Promise<MusicTrackDetail>;
  updateTrack(id: EntityId, input: UpdateMusicTrackInput): Promise<MusicTrackDetail>;
  deleteTrack(id: EntityId): Promise<void>;
  setTrackFavorite(trackId: EntityId, favorite: boolean): Promise<boolean>;
  search(query: string, limitPerGroup?: number): Promise<MusicSearchResults>;
  listPlaylists(): Promise<MusicPlaylistSummary[]>;
  getPlaylistById(id: EntityId): Promise<MusicPlaylistDetail | null>;
  createPlaylist(input: CreateMusicPlaylistInput): Promise<MusicPlaylistSummary>;
  updatePlaylist(id: EntityId, input: UpdateMusicPlaylistInput): Promise<MusicPlaylistSummary>;
  deletePlaylist(id: EntityId): Promise<void>;
  addPlaylistEntry(input: AddMusicPlaylistEntryInput): Promise<MusicPlaylistEntry>;
  removePlaylistEntry(playlistId: EntityId, entryId: EntityId): Promise<void>;
  reorderPlaylistEntries(
    playlistId: EntityId,
    orderedEntryIds: readonly EntityId[],
  ): Promise<MusicPlaylistDetail>;
  getArtworkCacheEntry(cacheKey: string): Promise<MusicArtworkCacheEntry | null>;
  upsertArtworkCacheEntry(input: UpsertMusicArtworkCacheInput): Promise<MusicArtworkCacheEntry>;
  touchArtworkCacheEntry(cacheKey: string): Promise<void>;
}
