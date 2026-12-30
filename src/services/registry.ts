import type { ThemeDefinition } from '../types/index.ts';
import {
  createInMemoryCalendarRepository,
  createInMemoryMusicRepository,
  createInMemoryNotesRepository,
  createInMemorySettingsRepository,
  createInMemoryTasksRepository,
  createInMemoryThemesRepository,
  type InMemoryAdapterOptions,
} from './in-memory/index.ts';
import type {
  CalendarRepository,
  MusicRepository,
  NotesRepository,
  SettingsRepository,
  TasksRepository,
  ThemesRepository,
} from './repositories.ts';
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
  readonly settings: SettingsRepository;
  readonly themes: ThemesRepository;
  readonly database?: DatabaseClient;
}

export interface InMemoryServiceRegistryOptions extends InMemoryAdapterOptions {
  initialThemes?: readonly ThemeDefinition[];
}

export function createInMemoryServiceRegistry(
  options: InMemoryServiceRegistryOptions = {},
): ServiceRegistry {
  const { initialThemes, ...adapterOptions } = options;
  return {
    persistenceMode: 'memory',
    notes: createInMemoryNotesRepository(adapterOptions),
    tasks: createInMemoryTasksRepository(adapterOptions),
    calendar: createInMemoryCalendarRepository(adapterOptions),
    music: createInMemoryMusicRepository(adapterOptions),
    settings: createInMemorySettingsRepository(adapterOptions),
    themes: createInMemoryThemesRepository(initialThemes),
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
    settings: createSqliteSettingsRepository(invoker),
    themes: createSqliteThemesRepository(invoker),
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
