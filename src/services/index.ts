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
  NotesRepository,
  SettingsRepository,
  TasksRepository,
  ThemesRepository,
} from './repositories.ts';

export {
  createDefaultAppSettings,
  createInMemoryCalendarRepository,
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
