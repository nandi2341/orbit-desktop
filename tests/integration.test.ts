import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCombinedScheduleForDay,
  CALENDAR_PREVIEW_SEED,
  computeDashboardUpcomingSummary,
  deriveCalendarTaskDeadlines,
} from '../src/features/calendar/index.ts';
import { NOTES_PREVIEW_SEED } from '../src/features/notes/notesPreviewData.ts';
import { computeTaskSummary, filterAndSortTasks } from '../src/features/tasks/tasksHelpers.ts';
import { TASKS_PREVIEW_SEED } from '../src/features/tasks/tasksPreviewData.ts';
import {
  createInMemoryServiceRegistry,
  getServices,
  projectTaskDeadlines,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useAppStore } from '../src/stores/appStore.ts';
import { useCalendarStore } from '../src/stores/calendarStore.ts';
import { useNotesStore } from '../src/stores/notesStore.ts';
import { useTasksStore } from '../src/stores/tasksStore.ts';

function resetAllStores() {
  resetServices();
  useAppStore.setState({
    activeRoute: 'dashboard',
    sidebarCollapsed: false,
    orbitBarExpanded: false,
  });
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

describe('Phase 3.3 cross-module Notes & Tasks integration', () => {
  afterEach(() => {
    resetAllStores();
  });

  it('prevents double-seeding when Dashboard and Orbit Bar call load() concurrently', async () => {
    setServices(createInMemoryServiceRegistry());
    const fixedNow = new Date(2026, 11, 27, 13, 0, 0, 0).getTime();

    await Promise.all([
      useTasksStore.getState().load(TASKS_PREVIEW_SEED, fixedNow),
      useTasksStore.getState().load(TASKS_PREVIEW_SEED, fixedNow),
      useNotesStore.getState().load(NOTES_PREVIEW_SEED, fixedNow),
      useNotesStore.getState().load(NOTES_PREVIEW_SEED, fixedNow),
    ]);

    expect(useTasksStore.getState().tasks).toHaveLength(9);
    expect(useTasksStore.getState().projects).toHaveLength(4);
    expect(useNotesStore.getState().notes).toHaveLength(9);
    expect(useNotesStore.getState().folders).toHaveLength(4);
    expect(useNotesStore.getState().tags).toHaveLength(4);
  });

  it('keeps Dashboard summary, Today list, Tasks store, and deadline projection strictly synchronized', async () => {
    setServices(createInMemoryServiceRegistry());
    const fixedNow = new Date(2026, 11, 27, 13, 0, 0, 0).getTime();
    await useTasksStore.getState().load(TASKS_PREVIEW_SEED, fixedNow);

    // Baseline check (matches seed: 6 today, 2 done, 4 remaining, 33%)
    let summary = computeTaskSummary(useTasksStore.getState().tasks, fixedNow);
    expect(summary.todayTotal).toBe(6);
    expect(summary.todayCompleted).toBe(2);
    expect(summary.todayRemaining).toBe(4);
    expect(summary.completionPercent).toBe(33);

    // Orbit Bar quick-add task due today
    const added = await useTasksStore.getState().createTask({
      title: 'Quick captured task',
      priority: 'high',
      status: 'todo',
      dueAt: new Date(2026, 11, 27, 17, 0, 0, 0).toISOString(),
    });
    expect(added).not.toBeNull();

    summary = computeTaskSummary(useTasksStore.getState().tasks, fixedNow);
    expect(summary.todayTotal).toBe(7);
    expect(summary.todayRemaining).toBe(5);
    expect(summary.completionPercent).toBe(29);

    // Toggle completion from Dashboard Today's Tasks
    await useTasksStore.getState().toggleTaskCompletion(added!.id);
    summary = computeTaskSummary(useTasksStore.getState().tasks, fixedNow);
    expect(summary.todayCompleted).toBe(3);
    expect(summary.todayRemaining).toBe(4);
    expect(summary.completionPercent).toBe(43);

    // Reschedule due date to tomorrow -> drops out of Today count cleanly
    await useTasksStore.getState().updateTask(added!.id, {
      dueAt: new Date(2026, 11, 28, 12, 0, 0, 0).toISOString(),
      status: 'todo',
    });
    summary = computeTaskSummary(useTasksStore.getState().tasks, fixedNow);
    expect(summary.todayTotal).toBe(6);
    expect(summary.todayCompleted).toBe(2);

    const todayList = filterAndSortTasks(useTasksStore.getState().tasks, {
      activeTab: 'today',
      selectedProjectId: null,
      filterPriority: 'all',
      filterStatus: 'all',
      searchQuery: '',
      sortBy: 'manual',
      projects: useTasksStore.getState().projects,
      nowMs: fixedNow,
    });
    expect(todayList.some((t) => t.id === added!.id)).toBe(false);

    // Delete removes from Tasks AND deadline projection; CalendarRepository stays untouched
    await useTasksStore.getState().deleteTask(added!.id);
    const deadlines = projectTaskDeadlines(useTasksStore.getState().tasks);
    expect(deadlines.some((d) => d.taskId === added!.id)).toBe(false);
    expect(await getServices().calendar.list()).toHaveLength(0);
  });

  it('propagates Orbit Bar quick-capture notes to Quick Notes selector and Notes workspace', async () => {
    setServices(createInMemoryServiceRegistry());
    const fixedNow = new Date(2026, 11, 27, 13, 0, 0, 0).getTime();
    await useNotesStore.getState().load(NOTES_PREVIEW_SEED, fixedNow);

    const captured = await useNotesStore.getState().createNote({
      title: 'Captured from Orbit Bar',
    });
    expect(captured).not.toBeNull();
    expect(useNotesStore.getState().selectedNoteId).toBe(captured!.id);
    expect(useNotesStore.getState().lastCreatedNoteId).toBe(captured!.id);

    // Mirrors QuickNotesPanel active sorting (pinned first, newest updatedAt)
    const activeNotes = useNotesStore
      .getState()
      .notes.filter((n) => n.trashedAt === null && !n.archived)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });
    expect(activeNotes.slice(0, 2).some((n) => n.id === captured!.id)).toBe(true);

    // Moving note to Trash immediately removes it from Dashboard Quick Notes
    await useNotesStore.getState().moveToTrash(captured!.id);
    const afterTrash = useNotesStore
      .getState()
      .notes.filter((n) => n.trashedAt === null && !n.archived);
    expect(afterTrash.some((n) => n.id === captured!.id)).toBe(false);

    // Verify navigate resets Orbit Bar expanded state cleanly
    useAppStore.getState().setOrbitBarExpanded(true);
    useAppStore.getState().navigate('notes');
    expect(useAppStore.getState().activeRoute).toBe('notes');
    expect(useAppStore.getState().orbitBarExpanded).toBe(false);
  });

  it('reflects Dashboard note editing immediately inside shared Notes repository', async () => {
    setServices(createInMemoryServiceRegistry());
    const fixedNow = new Date(2026, 11, 27, 13, 0, 0, 0).getTime();
    await useNotesStore.getState().load(NOTES_PREVIEW_SEED, fixedNow);

    const created = await useNotesStore.getState().createNote({
      title: 'Quick Draft',
      content: 'Initial line',
    });
    expect(created).not.toBeNull();

    await useNotesStore.getState().updateNote(created!.id, {
      title: 'Updated Draft',
      content: 'Synced across workspaces',
    });

    const fromRepo = await getServices().notes.getById(created!.id);
    expect(fromRepo?.title).toBe('Updated Draft');
    expect(fromRepo?.content).toBe('Synced across workspaces');
  });

  it('prevents double-seeding Calendar and propagates task/event mutations across Calendar and Dashboard', async () => {
    setServices(createInMemoryServiceRegistry());
    const fixedNow = new Date(2026, 11, 27, 8, 0, 0, 0).getTime();

    await Promise.all([
      useCalendarStore.getState().load(CALENDAR_PREVIEW_SEED, fixedNow),
      useCalendarStore.getState().load(CALENDAR_PREVIEW_SEED, fixedNow),
      useTasksStore.getState().load(TASKS_PREVIEW_SEED, fixedNow),
    ]);

    expect(useCalendarStore.getState().events).toHaveLength(CALENDAR_PREVIEW_SEED.events.length);

    // 1) Create a task due today -> reflected in Calendar deadlines & Dashboard Upcoming Events
    const newTask = await useTasksStore.getState().createTask({
      title: 'Prepare Phase 4 Demo',
      priority: 'high',
      dueAt: new Date(2026, 11, 27, 17, 15, 0, 0).toISOString(),
    });
    expect(newTask).not.toBeNull();

    let deadlines = deriveCalendarTaskDeadlines(
      useTasksStore.getState().tasks,
      useTasksStore.getState().projects,
      { nowMs: fixedNow },
    );
    expect(deadlines.some((d) => d.taskId === newTask!.id && d.dateKey === '2026-12-27')).toBe(true);

    // Calendar repository still holds zero task records
    expect(await getServices().calendar.list()).toHaveLength(CALENDAR_PREVIEW_SEED.events.length);

    // 2) Edit & complete task -> reflected in Calendar deadline projection & dropped from active Dashboard count
    const beforeComplete = computeDashboardUpcomingSummary(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      fixedNow,
      6,
    );
    await useTasksStore.getState().updateTask(newTask!.id, {
      title: 'Prepare Phase 4 Demo (Final)',
      status: 'done',
    });
    deadlines = deriveCalendarTaskDeadlines(
      useTasksStore.getState().tasks,
      useTasksStore.getState().projects,
      { nowMs: fixedNow },
    );
    const updatedProjection = deadlines.find((d) => d.taskId === newTask!.id);
    expect(updatedProjection?.title).toBe('Prepare Phase 4 Demo (Final)');
    expect(updatedProjection?.status).toBe('done');

    const afterComplete = computeDashboardUpcomingSummary(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      fixedNow,
      6,
    );
    expect(afterComplete.taskDeadlineCount).toBe(beforeComplete.taskDeadlineCount - 1);

    // 3) Reschedule task -> moves to Dec 28 in Calendar and Dashboard
    await useTasksStore.getState().updateTask(newTask!.id, {
      status: 'todo',
      dueAt: new Date(2026, 11, 28, 12, 0, 0, 0).toISOString(),
    });
    const dec27 = buildCombinedScheduleForDay(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      '2026-12-27',
      fixedNow,
    );
    const dec28 = buildCombinedScheduleForDay(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      '2026-12-28',
      fixedNow,
    );
    expect(dec27.some((i) => i.kind === 'task_deadline' && i.taskId === newTask!.id)).toBe(false);
    expect(dec28.some((i) => i.kind === 'task_deadline' && i.taskId === newTask!.id)).toBe(true);

    // 4) Create & delete a Calendar event -> updates Dashboard combined schedule immediately without touching Tasks
    const createdEvent = await useCalendarStore.getState().createEvent({
      title: 'Evening Checkpoint',
      startAt: new Date(2026, 11, 27, 19, 0, 0, 0).toISOString(),
      endAt: new Date(2026, 11, 27, 20, 0, 0, 0).toISOString(),
      category: 'project',
    });
    expect(createdEvent).not.toBeNull();
    const afterAddEvent = buildCombinedScheduleForDay(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      '2026-12-27',
      fixedNow,
    );
    expect(afterAddEvent.some((i) => i.kind === 'event' && i.eventId === createdEvent!.id)).toBe(true);

    await useCalendarStore.getState().deleteEvent(createdEvent!.id);
    const afterDelEvent = buildCombinedScheduleForDay(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      '2026-12-27',
      fixedNow,
    );
    expect(afterDelEvent.some((i) => i.kind === 'event' && i.eventId === createdEvent!.id)).toBe(false);

    // 5) Delete task -> removes deadline projection everywhere
    await useTasksStore.getState().deleteTask(newTask!.id);
    const dec28AfterDelete = buildCombinedScheduleForDay(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      '2026-12-28',
      fixedNow,
    );
    expect(dec28AfterDelete.some((i) => i.kind === 'task_deadline' && i.taskId === newTask!.id)).toBe(false);
  });
});
