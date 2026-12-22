import type {
  AppSettings,
  CalendarEvent,
  CalendarEventFilter,
  CreateCalendarEventInput,
  CreateNoteInput,
  CreateTaskInput,
  EntityId,
  Note,
  NoteFilter,
  Task,
  TaskFilter,
  ThemeDefinition,
  UpdateAppSettingsInput,
  UpdateCalendarEventInput,
  UpdateNoteInput,
  UpdateTaskInput,
} from '../types/index.ts';

/**
 * Storage-agnostic repository contracts.
 * Phases 2–4 consume these interfaces via in-memory adapters; Phase 5 swaps in
 * typed Tauri IPC + Rust/SQLite adapters without modifying feature components.
 */

export interface NotesRepository {
  list(filter?: NoteFilter): Promise<Note[]>;
  getById(id: EntityId): Promise<Note | null>;
  create(input: CreateNoteInput): Promise<Note>;
  update(id: EntityId, input: UpdateNoteInput): Promise<Note>;
  delete(id: EntityId): Promise<void>;
}

export interface TasksRepository {
  list(filter?: TaskFilter): Promise<Task[]>;
  getById(id: EntityId): Promise<Task | null>;
  create(input: CreateTaskInput): Promise<Task>;
  update(id: EntityId, input: UpdateTaskInput): Promise<Task>;
  delete(id: EntityId): Promise<void>;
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
