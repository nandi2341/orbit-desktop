import type {
  AppSettings,
  CalendarEvent,
  CalendarEventFilter,
  CreateCalendarEventInput,
  CreateNoteFolderInput,
  CreateNoteInput,
  CreateNoteTagInput,
  CreateTaskInput,
  CreateTaskProjectInput,
  EntityId,
  Note,
  NoteFilter,
  NoteFolder,
  NoteTag,
  Task,
  TaskFilter,
  TaskProject,
  ThemeDefinition,
  UpdateAppSettingsInput,
  UpdateCalendarEventInput,
  UpdateNoteInput,
  UpdateTaskInput,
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
