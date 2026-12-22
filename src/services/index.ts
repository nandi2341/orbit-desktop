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
  getServices,
  resetServices,
  setServices,
  type InMemoryServiceRegistryOptions,
  type ServiceRegistry,
} from './registry.ts';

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
