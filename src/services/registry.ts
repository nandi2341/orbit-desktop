import type { ThemeDefinition } from '../types/index.ts';
import {
  createInMemoryCalendarRepository,
  createInMemoryNotesRepository,
  createInMemorySettingsRepository,
  createInMemoryTasksRepository,
  createInMemoryThemesRepository,
  type InMemoryAdapterOptions,
} from './in-memory/index.ts';
import type {
  CalendarRepository,
  NotesRepository,
  SettingsRepository,
  TasksRepository,
  ThemesRepository,
} from './repositories.ts';

/**
 * Dependency-injection contract for ORBIT repositories.
 * Feature modules and stores depend on this interface instead of concrete
 * storage adapters so Phase 5 can swap in Tauri IPC + SQLite cleanly.
 */
export interface ServiceRegistry {
  readonly notes: NotesRepository;
  readonly tasks: TasksRepository;
  readonly calendar: CalendarRepository;
  readonly settings: SettingsRepository;
  readonly themes: ThemesRepository;
}

export interface InMemoryServiceRegistryOptions extends InMemoryAdapterOptions {
  initialThemes?: readonly ThemeDefinition[];
}

export function createInMemoryServiceRegistry(
  options: InMemoryServiceRegistryOptions = {},
): ServiceRegistry {
  const { initialThemes, ...adapterOptions } = options;
  return {
    notes: createInMemoryNotesRepository(adapterOptions),
    tasks: createInMemoryTasksRepository(adapterOptions),
    calendar: createInMemoryCalendarRepository(adapterOptions),
    settings: createInMemorySettingsRepository(adapterOptions),
    themes: createInMemoryThemesRepository(initialThemes),
  };
}

let activeRegistry: ServiceRegistry | null = null;

/**
 * Returns the active ServiceRegistry, lazily initializing an empty in-memory
 * registry for Phases 1–4. Phase 5 calls `setServices(...)` at startup to bind
 * the Rust/SQLite IPC adapter.
 */
export function getServices(): ServiceRegistry {
  if (activeRegistry === null) {
    activeRegistry = createInMemoryServiceRegistry();
  }
  return activeRegistry;
}

export function setServices(registry: ServiceRegistry): void {
  activeRegistry = registry;
}

export function resetServices(): void {
  activeRegistry = null;
}
