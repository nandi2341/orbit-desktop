import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CALENDAR_PREVIEW_SEED,
  deriveCalendarTaskDeadlines,
} from '../src/features/calendar/index.ts';
import { NOTES_PREVIEW_SEED } from '../src/features/notes/notesPreviewData.ts';
import { computeTaskSummary } from '../src/features/tasks/tasksHelpers.ts';
import { TASKS_PREVIEW_SEED } from '../src/features/tasks/tasksPreviewData.ts';
import {
  createSqliteServiceRegistry,
  getServices,
  initializeDesktopServices,
  isRepositoryError,
  isSqlitePersistence,
  mapIpcError,
  resetServices,
  setServices,
  type IpcInvoker,
} from '../src/services/index.ts';
import { useCalendarStore } from '../src/stores/calendarStore.ts';
import { useNotesStore } from '../src/stores/notesStore.ts';
import { useTasksStore } from '../src/stores/tasksStore.ts';
import type {
  AppSettings,
  CalendarEvent,
  Note,
  NoteFolder,
  NoteTag,
  Task,
  TaskProject,
  ThemeDefinition,
} from '../src/types/index.ts';

function resetStores() {
  resetServices();
  useNotesStore.setState({
    notes: [],
    folders: [],
    tags: [],
    selectedNoteId: null,
    libraryView: 'all',
    selectedFolderId: null,
    selectedTagId: null,
    searchQuery: '',
    sortBy: 'updated',
    pinnedOnly: false,
    loading: false,
    initialized: false,
    saveStatus: 'idle',
    error: null,
    lastCreatedNoteId: null,
  });
  useTasksStore.setState({
    tasks: [],
    projects: [],
    activeTab: 'today',
    viewMode: 'list',
    selectedProjectId: null,
    filterPriority: 'all',
    filterStatus: 'all',
    searchQuery: '',
    sortBy: 'manual',
    loading: false,
    initialized: false,
    error: null,
  });
  useCalendarStore.setState({
    events: [],
    viewMode: 'month',
    selectedDateKey: '2026-12-27',
    cursorDateKey: '2026-12-27',
    selectedCategory: 'all',
    showTaskDeadlines: true,
    showCompletedTasks: true,
    searchQuery: '',
    loading: false,
    initialized: false,
    error: null,
  });
}

describe('Phase 5 SQLite IPC adapters and persistence integration', () => {
  afterEach(() => {
    resetStores();
    vi.unstubAllGlobals();
  });

  it('maps structured Rust AppError payloads cleanly and sanitizes unexpected errors', () => {
    const mapped = mapIpcError({
      code: 'VALIDATION_ERROR',
      message: 'Task title must not be empty.',
      entity: 'Task',
      field: 'title',
    });
    expect(isRepositoryError(mapped)).toBe(true);
    expect(mapped.code).toBe('VALIDATION_ERROR');
    expect(mapped.entity).toBe('Task');
    expect(mapped.field).toBe('title');

    const parsedJson = mapIpcError(
      JSON.stringify({ code: 'CONFLICT', message: 'Folder already exists.', entity: 'NoteFolder' }),
    );
    expect(parsedJson.code).toBe('CONFLICT');

    // Unexpected raw error string must NOT leak internal SQL or filesystem paths.
    const sanitized = mapIpcError('SQLITE_ERROR at C:\\Users\\secret\\orbit.db: SELECT * FROM notes');
    expect(sanitized.code).toBe('STORAGE_ERROR');
    expect(sanitized.message).not.toContain('orbit.db');
    expect(sanitized.message).not.toContain('SELECT');
  });

  it('registers SQLite service registry unconditionally when running inside Tauri runtime', () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    const mode = initializeDesktopServices();
    expect(mode).toBe('sqlite');
    expect(isSqlitePersistence()).toBe(true);
    expect(getServices().persistenceMode).toBe('sqlite');
    expect(getServices().database).toBeDefined();
  });

  it('routes every Notes, Tasks, Calendar, Settings, and Themes call to typed IPC commands', async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
    const sampleNote: Note = {
      id: 'note-1',
      title: 'SQLite Note',
      content: '# Persisted',
      folderId: null,
      tagIds: [],
      pinned: true,
      favorite: false,
      archived: false,
      trashedAt: null,
      createdAt: '2026-12-27T10:00:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    const sampleFolder: NoteFolder = {
      id: 'folder-1',
      name: 'Work',
      parentId: null,
      sortOrder: 0,
      color: 'accent',
      createdAt: '2026-12-27T10:00:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    const sampleTag: NoteTag = { id: 'tag-1', name: 'Specs', color: 'secondary' };
    const sampleProject: TaskProject = {
      id: 'project-1',
      name: 'ORBIT',
      sortOrder: 0,
      color: 'accent',
      createdAt: '2026-12-27T10:00:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    const sampleTask: Task = {
      id: 'task-1',
      title: 'Wire SQLite',
      description: '',
      status: 'todo',
      priority: 'high',
      projectId: 'project-1',
      dueAt: '2026-12-28T10:00:00.000Z',
      completedAt: null,
      subtasks: [],
      sortOrder: 0,
      createdAt: '2026-12-27T10:00:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    const sampleEvent: CalendarEvent = {
      id: 'event-1',
      title: 'Review',
      description: '',
      startAt: '2026-12-27T13:00:00.000Z',
      endAt: '2026-12-27T14:00:00.000Z',
      allDay: false,
      location: 'Room A',
      label: 'ORBIT',
      category: 'meeting',
      recurrence: null,
      createdAt: '2026-12-27T10:00:00.000Z',
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    const sampleSettings: AppSettings = {
      themeMode: 'dark',
      activeThemeId: 'orbit-dark',
      sidebarCollapsed: false,
      reducedMotionOverride: null,
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    const sampleTheme: ThemeDefinition = {
      id: 'orbit-dark',
      name: 'ORBIT Dark',
      mode: 'dark',
      builtIn: true,
      tokens: {},
    };

    const invoker: IpcInvoker = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
      calls.push({ command, args });
      switch (command) {
        case 'notes_list':
          return [sampleNote] as T;
        case 'notes_get':
        case 'notes_create':
        case 'notes_update':
          return sampleNote as T;
        case 'notes_list_folders':
          return [sampleFolder] as T;
        case 'notes_create_folder':
          return sampleFolder as T;
        case 'notes_list_tags':
          return [sampleTag] as T;
        case 'notes_create_tag':
          return sampleTag as T;
        case 'tasks_list':
        case 'tasks_reorder':
          return [sampleTask] as T;
        case 'tasks_get':
        case 'tasks_create':
        case 'tasks_update':
        case 'tasks_add_subtask':
        case 'tasks_toggle_subtask':
        case 'tasks_delete_subtask':
          return sampleTask as T;
        case 'tasks_list_projects':
          return [sampleProject] as T;
        case 'tasks_create_project':
          return sampleProject as T;
        case 'calendar_list':
          return [sampleEvent] as T;
        case 'calendar_get':
        case 'calendar_create':
        case 'calendar_update':
          return sampleEvent as T;
        case 'settings_get':
        case 'settings_update':
          return sampleSettings as T;
        case 'themes_list':
          return [sampleTheme] as T;
        case 'themes_get':
        case 'themes_save':
          return sampleTheme as T;
        case 'get_database_health':
          return {
            ready: true,
            schemaVersion: 1,
            journalMode: 'wal',
            errorCode: null,
            message: null,
          } as T;
        case 'create_database_backup':
          return {
            createdAt: '2026-12-27T10:00:00.000Z',
            schemaVersion: 1,
            sizeBytes: 4096,
          } as T;
        default:
          return undefined as T;
      }
    };

    const registry = createSqliteServiceRegistry(invoker);
    expect(registry.persistenceMode).toBe('sqlite');

    await registry.notes.list({ search: 'orbit' });
    await registry.notes.create({ title: 'New' });
    await registry.notes.update('note-1', { folderId: null });
    await registry.notes.delete('note-1');
    await registry.notes.listFolders();
    await registry.notes.createFolder({ name: 'Work' });
    await registry.notes.listTags();
    await registry.notes.createTag({ name: 'Specs' });

    await registry.tasks.list({ status: 'todo' });
    await registry.tasks.create({ title: 'Wire SQLite' });
    await registry.tasks.update('task-1', { dueAt: null });
    await registry.tasks.addSubtask('task-1', 'Sub', false);
    await registry.tasks.toggleSubtask('task-1', 'sub-1');
    await registry.tasks.deleteSubtask('task-1', 'sub-1');
    await registry.tasks.reorder(['task-1']);
    await registry.tasks.delete('task-1');

    await registry.calendar.list({ from: '2026-12-27T00:00:00.000Z' });
    await registry.calendar.create({
      title: 'Review',
      startAt: '2026-12-27T13:00:00.000Z',
      endAt: '2026-12-27T14:00:00.000Z',
    });
    await registry.calendar.update('event-1', { recurrence: null });
    await registry.calendar.delete('event-1');

    await registry.settings.get();
    await registry.settings.update({ themeMode: 'light' });
    await registry.themes.list();
    await registry.themes.getById('orbit-dark');
    await registry.themes.save(sampleTheme);
    await registry.themes.delete('custom-1');

    const health = await registry.database!.getHealth();
    expect(health.ready).toBe(true);
    expect(health.journalMode).toBe('wal');
    const backup = await registry.database!.createBackup();
    expect(backup.schemaVersion).toBe(1);

    // Ensure no generic SQL command is ever invoked.
    expect(calls.some((c) => /sql|exec|query|raw/i.test(c.command))).toBe(false);
    // Ensure explicit null patch is preserved for Rust double-option decoding.
    const noteUpdateCall = calls.find((c) => c.command === 'notes_update');
    expect((noteUpdateCall?.args?.input as Record<string, unknown>).folderId).toBeNull();
  });

  it('never inserts preview seed data into an empty SQLite database on store load', async () => {
    const writeCommands: string[] = [];
    const invoker: IpcInvoker = async <T>(command: string): Promise<T> => {
      if (command.includes('create') || command.includes('update') || command.includes('delete')) {
        writeCommands.push(command);
      }
      return [] as T;
    };

    setServices(createSqliteServiceRegistry(invoker));
    const nowMs = new Date(2026, 11, 27, 12, 0, 0, 0).getTime();

    await Promise.all([
      useNotesStore.getState().load(NOTES_PREVIEW_SEED, nowMs),
      useTasksStore.getState().load(TASKS_PREVIEW_SEED, nowMs),
      useCalendarStore.getState().load(CALENDAR_PREVIEW_SEED, nowMs),
    ]);

    expect(writeCommands).toEqual([]);
    expect(useNotesStore.getState().notes).toEqual([]);
    expect(useTasksStore.getState().tasks).toEqual([]);
    expect(useCalendarStore.getState().events).toEqual([]);
    expect(useNotesStore.getState().initialized).toBe(true);
    expect(useTasksStore.getState().initialized).toBe(true);
    expect(useCalendarStore.getState().initialized).toBe(true);
  });

  it('surfaces SQLite errors cleanly in stores and prevents stale refresh overwrites', async () => {
    const resolvers: Array<() => void> = [];
    let callCount = 0;

    const invoker: IpcInvoker = async <T>(command: string): Promise<T> => {
      if (command === 'notes_list') {
        callCount += 1;
        const current = callCount;
        await new Promise<void>((resolve) => {
          resolvers.push(resolve);
        });
        return [
          {
            id: `note-${current}`,
            title: current === 1 ? 'Stale Snapshot' : 'Fresh Snapshot',
            content: '',
            folderId: null,
            tagIds: [],
            pinned: false,
            favorite: false,
            archived: false,
            trashedAt: null,
            createdAt: '2026-12-27T10:00:00.000Z',
            updatedAt: '2026-12-27T10:00:00.000Z',
          } satisfies Note,
        ] as T;
      }
      if (command === 'tasks_create') {
        throw { code: 'STORAGE_ERROR', message: 'Local database is temporarily busy.' };
      }
      return [] as T;
    };

    setServices(createSqliteServiceRegistry(invoker));

    // Overlapping refreshes: resolve the newer call first, then the stale first call.
    const first = useNotesStore.getState().refresh();
    const second = useNotesStore.getState().refresh();
    resolvers[1]();
    await second;
    resolvers[0]();
    await first;

    expect(useNotesStore.getState().notes[0]?.title).toBe('Fresh Snapshot');

    const createdTask = await useTasksStore.getState().createTask({ title: 'Fail cleanly' });
    expect(createdTask).toBeNull();
    expect(useTasksStore.getState().error).toBe('Local database is temporarily busy.');
  });

  it('preserves cross-module Task, Calendar, and Dashboard consistency on SQLite adapter', async () => {
    const tasksDb: Task[] = [];
    const eventsDb: CalendarEvent[] = [];

    const invoker: IpcInvoker = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
      switch (command) {
        case 'tasks_list':
          return [...tasksDb] as T;
        case 'tasks_list_projects':
          return [] as T;
        case 'tasks_create': {
          const input = args!.input as { title: string; dueAt?: string | null };
          const task: Task = {
            id: `task-${tasksDb.length + 1}`,
            title: input.title,
            description: '',
            status: 'todo',
            priority: 'high',
            projectId: null,
            dueAt: input.dueAt ?? null,
            completedAt: null,
            subtasks: [],
            sortOrder: tasksDb.length,
            createdAt: '2026-12-27T09:00:00.000Z',
            updatedAt: '2026-12-27T09:00:00.000Z',
          };
          tasksDb.push(task);
          return task as T;
        }
        case 'calendar_list':
          return [...eventsDb] as T;
        default:
          return [] as T;
      }
    };

    setServices(createSqliteServiceRegistry(invoker));
    const nowMs = new Date(2026, 11, 27, 9, 0, 0, 0).getTime();
    await useTasksStore.getState().load(TASKS_PREVIEW_SEED, nowMs);
    await useCalendarStore.getState().load(CALENDAR_PREVIEW_SEED, nowMs);

    const created = await useTasksStore.getState().createTask({
      title: 'SQLite Deadline',
      dueAt: new Date(2026, 11, 27, 17, 0, 0, 0).toISOString(),
    });
    expect(created).not.toBeNull();

    const summary = computeTaskSummary(useTasksStore.getState().tasks, nowMs);
    expect(summary.todayTotal).toBe(1);
    expect(summary.todayRemaining).toBe(1);

    const deadlines = deriveCalendarTaskDeadlines(
      useTasksStore.getState().tasks,
      useTasksStore.getState().projects,
      { nowMs },
    );
    expect(deadlines).toHaveLength(1);
    expect(deadlines[0].title).toBe('SQLite Deadline');
    // Calendar events table remains completely empty (no duplicated task record).
    expect(eventsDb).toHaveLength(0);
  });
});
