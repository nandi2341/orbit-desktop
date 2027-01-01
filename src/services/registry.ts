import type { ThemeDefinition } from '../types/index.ts';
import { createAudioEngineClient, type AudioEngineClient } from './audioClient.ts';
import { createLyricsClient, type LyricsClient } from './lyricsClient.ts';
import {
  createDesktopCustomizationClient,
  type DesktopCustomizationClient,
} from './desktopCustomizationClient.ts';
import { createFocusClient, type FocusClient } from './focusClient.ts';
import { createHabitsClient, type HabitsClient } from './habitsClient.ts';
import {
  createInMemoryAudioClient,
  createInMemoryCalendarRepository,
  createInMemoryDesktopCustomizationClient,
  createInMemoryFocusClient,
  createInMemoryHabitsClient,
  createInMemoryListeningStatsClient,
  createInMemoryLyricsClient,
  createInMemoryMediaClient,
  createInMemoryMusicRepository,
  createInMemoryNotesRepository,
  createInMemoryOrbitBarClient,
  createInMemoryPlaybackClient,
  createInMemoryScannerClient,
  createInMemorySettingsRepository,
  createInMemorySystemClient,
  createInMemoryTasksRepository,
  createInMemoryThemeClient,
  createInMemoryThemesRepository,
  createInMemoryWidgetCenterClient,
  type InMemoryAdapterOptions,
} from './in-memory/index.ts';
import {
  createListeningStatsClient,
  type ListeningStatsClient,
} from './listeningStatsClient.ts';
import { createMediaClient, type MediaClient } from './mediaClient.ts';
import { createYouTubeClient, type YouTubeClient } from './youtubeClient.ts';
import { createInMemoryYouTubeClient } from './in-memory/youtubeAdapter.ts';
import {
  createInMemoryMusicEventBus,
  createTauriMusicEventBus,
  type MusicEventBus,
} from './musicEvents.ts';
import { createPlaybackClient, type PlaybackClient } from './playbackClient.ts';
import type {
  CalendarRepository,
  MusicRepository,
  NotesRepository,
  SettingsRepository,
  TasksRepository,
  ThemesRepository,
} from './repositories.ts';
import { createScannerClient, type ScannerClient } from './scannerClient.ts';
import { createOrbitBarClient, type OrbitBarClient } from './orbitBarClient.ts';
import { createSystemClient, type SystemClient } from './systemClient.ts';
import { createThemeClient, type ThemeClient } from './themeClient.ts';
import { createWidgetCenterClient, type WidgetCenterClient } from './widgetCenterClient.ts';
import {
  createDatabaseClient,
  createSqliteCalendarRepository,
  createSqliteMusicRepository,
  createSqliteNotesRepository,
  createSqliteSettingsRepository,
  createSqliteTasksRepository,
  createSqliteThemesRepository,
  createTauriInvoker,
  isTauriRuntime,
  type DatabaseClient,
  type IpcInvoker,
} from './sqlite/index.ts';

export type PersistenceMode = 'memory' | 'sqlite';

/**
 * Dependency-injection contract for ORBIT repositories.
 * Feature modules and stores depend on this interface instead of concrete
 * storage adapters so desktop SQLite IPC and in-memory test adapters are swappable.
 */
export interface ServiceRegistry {
  readonly persistenceMode?: PersistenceMode;
  readonly notes: NotesRepository;
  readonly tasks: TasksRepository;
  readonly calendar: CalendarRepository;
  readonly music: MusicRepository;
  readonly playback: PlaybackClient;
  readonly audio: AudioEngineClient;
  readonly scanner: ScannerClient;
  readonly media: MediaClient;
  readonly lyrics: LyricsClient;
  readonly youtube: YouTubeClient;
  readonly listeningStats: ListeningStatsClient;
  readonly focus: FocusClient;
  readonly habits: HabitsClient;
  readonly musicEvents: MusicEventBus;
  readonly settings: SettingsRepository;
  readonly themes: ThemesRepository;
  readonly themeClient: ThemeClient;
  readonly orbitBar: OrbitBarClient;
  readonly desktopCustomization: DesktopCustomizationClient;
  readonly system: SystemClient;
  readonly widgetCenter: WidgetCenterClient;
  readonly database?: DatabaseClient;
}

export interface InMemoryServiceRegistryOptions extends InMemoryAdapterOptions {
  initialThemes?: readonly ThemeDefinition[];
}

export function createInMemoryServiceRegistry(
  options: InMemoryServiceRegistryOptions = {},
): ServiceRegistry {
  const { initialThemes, ...adapterOptions } = options;
  const music = createInMemoryMusicRepository(adapterOptions);
  const musicEvents = createInMemoryMusicEventBus();
  const audio = createInMemoryAudioClient(musicEvents);
  const playback = createInMemoryPlaybackClient(music, audio, musicEvents, adapterOptions.now);
  const scanner = createInMemoryScannerClient(music, musicEvents, adapterOptions.now);
  const media = createInMemoryMediaClient(music);
  const lyrics = createInMemoryLyricsClient(adapterOptions.now);
  const youtube = createInMemoryYouTubeClient({ clock: adapterOptions.now });
  const listeningStats = createInMemoryListeningStatsClient({ now: adapterOptions.now });
  const focus = createInMemoryFocusClient({ now: adapterOptions.now });
  const habits = createInMemoryHabitsClient({ now: adapterOptions.now });
  return {
    persistenceMode: 'memory',
    notes: createInMemoryNotesRepository(adapterOptions),
    tasks: createInMemoryTasksRepository(adapterOptions),
    calendar: createInMemoryCalendarRepository(adapterOptions),
    music,
    playback,
    audio,
    scanner,
    media,
    lyrics,
    youtube,
    listeningStats,
    focus,
    habits,
    musicEvents,
    settings: createInMemorySettingsRepository(adapterOptions),
    themes: createInMemoryThemesRepository(initialThemes),
    themeClient: createInMemoryThemeClient({ now: adapterOptions.now }),
    orbitBar: createInMemoryOrbitBarClient({ now: adapterOptions.now }),
    desktopCustomization: createInMemoryDesktopCustomizationClient({
      now: adapterOptions.now,
    }),
    system: createInMemorySystemClient({ now: adapterOptions.now }),
    widgetCenter: createInMemoryWidgetCenterClient({ now: adapterOptions.now }),
  };
}

export function createSqliteServiceRegistry(
  invoker: IpcInvoker = createTauriInvoker(),
): ServiceRegistry {
  return {
    persistenceMode: 'sqlite',
    notes: createSqliteNotesRepository(invoker),
    tasks: createSqliteTasksRepository(invoker),
    calendar: createSqliteCalendarRepository(invoker),
    music: createSqliteMusicRepository(invoker),
    playback: createPlaybackClient(invoker),
    audio: createAudioEngineClient(invoker),
    scanner: createScannerClient(invoker),
    media: createMediaClient(invoker),
    lyrics: createLyricsClient(invoker),
    youtube: createYouTubeClient(invoker),
    listeningStats: createListeningStatsClient(invoker),
    focus: createFocusClient(invoker),
    habits: createHabitsClient(invoker),
    musicEvents: createTauriMusicEventBus(),
    settings: createSqliteSettingsRepository(invoker),
    themes: createSqliteThemesRepository(invoker),
    themeClient: createThemeClient(invoker),
    orbitBar: createOrbitBarClient(invoker),
    desktopCustomization: createDesktopCustomizationClient(invoker),
    system: createSystemClient(invoker),
    widgetCenter: createWidgetCenterClient(invoker),
    database: createDatabaseClient(invoker),
  };
}

let activeRegistry: ServiceRegistry | null = null;

/**
 * Returns the active ServiceRegistry.
 * - Inside Tauri desktop runtime, callers should invoke `initializeDesktopServices()`
 *   at startup (and this getter also safeguards against accidentally registering
 *   in-memory preview repositories on desktop).
 * - Outside Tauri (browser preview / Vitest unit tests), lazily creates an empty
 *   in-memory registry.
 */
export function getServices(): ServiceRegistry {
  if (activeRegistry === null) {
    activeRegistry = isTauriRuntime()
      ? createSqliteServiceRegistry()
      : createInMemoryServiceRegistry();
  }
  return activeRegistry;
}

/**
 * Binds the desktop SQLite IPC registry when running inside Tauri.
 * Never falls back to in-memory preview repositories on desktop.
 */
export function initializeDesktopServices(): PersistenceMode {
  if (isTauriRuntime()) {
    activeRegistry = createSqliteServiceRegistry();
    return 'sqlite';
  }
  if (activeRegistry === null) {
    activeRegistry = createInMemoryServiceRegistry();
  }
  return activeRegistry.persistenceMode ?? 'memory';
}

export function isSqlitePersistence(): boolean {
  return getServices().persistenceMode === 'sqlite';
}

export function setServices(registry: ServiceRegistry): void {
  activeRegistry = registry;
}

export function resetServices(): void {
  activeRegistry = null;
}
