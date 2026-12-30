import { createSqliteCalendarRepository } from './calendarRepository.ts';
import {
  createDatabaseClient,
  createTauriInvoker,
  isTauriRuntime,
  mapIpcError,
  type BackupSummary,
  type DatabaseClient,
  type DatabaseHealth,
  type IpcInvoker,
} from './ipc.ts';
import { createSqliteMusicRepository } from './musicRepository.ts';
import { createSqliteNotesRepository } from './notesRepository.ts';
import { createSqliteSettingsRepository } from './settingsRepository.ts';
import { createSqliteTasksRepository } from './tasksRepository.ts';
import { createSqliteThemesRepository } from './themesRepository.ts';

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
};
