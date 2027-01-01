export {
  createInMemoryMusicEventBus,
  createTauriMusicEventBus,
  type InMemoryMusicEventBus,
  type MusicEventBus,
  type MusicUnsubscribe,
} from './musicEvents.ts';

export { createThemeClient, type ThemeClient } from './themeClient.ts';
export { createWidgetCenterClient, type WidgetCenterClient } from './widgetCenterClient.ts';
export {
  createInMemoryWidgetCenterClient,
  type InMemoryWidgetCenterAdapterOptions,
} from './in-memory/widgetCenterAdapter.ts';
export {
  createDefaultAppearanceSettings,
  createInMemoryThemeClient,
  type InMemoryThemeAdapterOptions,
} from './in-memory/themeAdapter.ts';
export { createFocusClient, type FocusClient } from './focusClient.ts';
export {
  createInMemoryFocusClient,
  type InMemoryFocusAdapterOptions,
} from './in-memory/focusAdapter.ts';
export { createHabitsClient, type HabitsClient } from './habitsClient.ts';
export {
  createInMemoryHabitsClient,
  type InMemoryHabitsAdapterOptions,
} from './in-memory/habitsAdapter.ts';
export { createLyricsClient, type LyricsClient } from './lyricsClient.ts';
export {
  createListeningStatsClient,
  getLocalTzOffsetMinutes,
  resolveListeningStatsQuery,
  type ListeningStatsClient,
} from './listeningStatsClient.ts';
export {
  createInMemoryListeningStatsClient,
  type InMemoryListeningEvent,
  type InMemoryListeningStatsOptions,
} from './in-memory/listeningStatsAdapter.ts';
export { createYouTubeClient, type YouTubeClient } from './youtubeClient.ts';
export {
  createInMemoryYouTubeClient,
  type InMemoryYouTubeAdapterOptions,
} from './in-memory/youtubeAdapter.ts';

export {
  ARTWORK_CACHE_MAX_BYTES,
  ARTWORK_PROTOCOL_SCHEME,
  buildArtworkProtocolUrl,
  createMediaClient,
  isWindowsPlatform,
  type MediaClient,
} from './mediaClient.ts';

export {
  createScannerClient,
  SCAN_PROGRESS_EVENT,
  type ScannerClient,
} from './scannerClient.ts';

export {
  createPlaybackClient,
  PLAYBACK_STATE_EVENT,
  type PlaybackClient,
} from './playbackClient.ts';

export {
  AUDIO_STATE_EVENT,
  createAudioEngineClient,
  type AudioEngineClient,
} from './audioClient.ts';

export {
  conflictError,
  isRepositoryError,
  notFoundError,
  RepositoryError,
  validationError,
  type RepositoryErrorCode,
  type RepositoryErrorOptions,
} from './errors.ts';

export { projectTaskDeadlines } from './projections.ts';

export {
  createInMemoryServiceRegistry,
  createSqliteServiceRegistry,
  getServices,
  initializeDesktopServices,
  isSqlitePersistence,
  resetServices,
  setServices,
  type InMemoryServiceRegistryOptions,
  type PersistenceMode,
  type ServiceRegistry,
} from './registry.ts';

export {
  createDatabaseClient,
  createSqliteCalendarRepository,
  createSqliteMusicRepository,
  createSqliteNotesRepository,
  createSqliteSettingsRepository,
  createSqliteTasksRepository,
  createSqliteThemesRepository,
  createTauriInvoker,
  isTauriRuntime,
  mapIpcError,
  type BackupSummary,
  type DatabaseClient,
  type DatabaseHealth,
  type IpcInvoker,
} from './sqlite/index.ts';

export type {
  CalendarRepository,
  MusicRepository,
  NotesRepository,
  SettingsRepository,
  TasksRepository,
  ThemesRepository,
} from './repositories.ts';

export {
  createDefaultAppSettings,
  createInMemoryCalendarRepository,
  createInMemoryMusicRepository,
  createInMemoryNotesRepository,
  createInMemorySettingsRepository,
  createInMemoryTasksRepository,
  createInMemoryThemesRepository,
  createSequentialIdGenerator,
  defaultClock,
  type Clock,
  type IdGenerator,
  type InMemoryAdapterOptions,
} from './in-memory/index.ts';
