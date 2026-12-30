import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCombinedScheduleForDay,
  buildMondayMonthGrid,
  buildMondayWeekDays,
  CALENDAR_PREVIEW_SEED,
  computeDashboardUpcomingSummary,
  deriveCalendarTaskDeadlines,
  eventOccursOnDateKey,
  filterCalendarEvents,
  validateCalendarEventDraft,
} from '../src/features/calendar/index.ts';
import { runCalendarEventSave } from '../src/features/calendar/calendarHelpers.ts';
import { TASKS_PREVIEW_SEED } from '../src/features/tasks/tasksPreviewData.ts';
import {
  createInMemoryServiceRegistry,
  getServices,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useCalendarStore } from '../src/stores/calendarStore.ts';
import { useTasksStore } from '../src/stores/tasksStore.ts';

function resetCalendarAndTasks() {
  resetServices();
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
}

describe('Phase 4 Calendar helpers and store', () => {
  afterEach(() => {
    resetCalendarAndTasks();
  });

  it('builds a Monday-first month grid matching December 2026 (35 cells) and 6-row months (42 cells)', () => {
    const dec2026 = buildMondayMonthGrid(2026, 11);
    expect(dec2026).toHaveLength(35);
    expect(dec2026[0]?.key).toBe('2026-11-30'); // Monday
    expect(dec2026[34]?.key).toBe('2027-01-03'); // Sunday
    expect(dec2026.filter((c) => c.inCurrentMonth)).toHaveLength(31);

    // August 2026 starts on Saturday -> 5 leading + 31 = 36 > 35 -> 42 cells
    const aug2026 = buildMondayMonthGrid(2026, 7);
    expect(aug2026).toHaveLength(42);
    expect(aug2026[0]?.key).toBe('2026-07-27');
  });

  it('builds Monday–Sunday week strip around any anchor date', () => {
    const week = buildMondayWeekDays('2026-12-27'); // Sunday
    expect(week).toHaveLength(7);
    expect(week[0]?.key).toBe('2026-12-21'); // Monday
    expect(week[6]?.key).toBe('2026-12-27'); // Sunday
  });

  it('validates event drafts including required title, date/time range, and recurrence interval', () => {
    const valid = validateCalendarEventDraft({
      title: 'Design Sync',
      startDate: '2026-12-27',
      startTime: '10:00',
      endDate: '2026-12-27',
      endTime: '11:30',
      allDay: false,
      recurrenceFrequency: 'weekly',
      recurrenceInterval: '1',
    });
    expect(valid.valid).toBe(true);
    expect(valid.startAt).not.toBeNull();
    expect(valid.endAt).not.toBeNull();

    const invalid = validateCalendarEventDraft({
      title: '   ',
      startDate: '2026-12-27',
      startTime: '14:00',
      endDate: '2026-12-27',
      endTime: '13:00',
      allDay: false,
      recurrenceFrequency: 'daily',
      recurrenceInterval: '0',
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.fieldErrors.title).toBeTruthy();
    expect(invalid.fieldErrors.endDate).toBeTruthy();
    expect(invalid.fieldErrors.recurrenceInterval).toBeTruthy();

    const allDayValid = validateCalendarEventDraft({
      title: 'Conference',
      startDate: '2026-12-28',
      startTime: '',
      endDate: '2026-12-29',
      endTime: '',
      allDay: true,
      recurrenceFrequency: 'none',
      recurrenceInterval: '1',
    });
    expect(allDayValid.valid).toBe(true);
  });

  it('supports Calendar event CRUD, category/label updates, validation, and deletion', async () => {
    setServices(createInMemoryServiceRegistry());
    const store = useCalendarStore.getState();

    const created = await store.createEvent({
      title: 'Sprint Review',
      startAt: new Date(2026, 11, 27, 10, 0, 0, 0).toISOString(),
      endAt: new Date(2026, 11, 27, 11, 0, 0, 0).toISOString(),
      category: 'meeting',
      location: 'Room A',
      label: 'ORBIT',
      recurrence: { frequency: 'weekly', interval: 1, until: null, count: null },
    });
    expect(created).not.toBeNull();
    expect(created?.category).toBe('meeting');
    expect(created?.label).toBe('ORBIT');

    // Reject invalid range cleanly and expose error message
    const failed = await useCalendarStore.getState().createEvent({
      title: 'Broken Event',
      startAt: new Date(2026, 11, 27, 15, 0, 0, 0).toISOString(),
      endAt: new Date(2026, 11, 27, 14, 0, 0, 0).toISOString(),
    });
    expect(failed).toBeNull();
    expect(useCalendarStore.getState().error).toBeTruthy();

    // Update event
    const updated = await useCalendarStore.getState().updateEvent(created!.id, {
      title: 'Sprint Review (Updated)',
      category: 'project',
      label: 'Core',
    });
    expect(updated?.title).toBe('Sprint Review (Updated)');
    expect(updated?.category).toBe('project');
    expect(updated?.label).toBe('Core');
    expect(useCalendarStore.getState().error).toBeNull();

    // Filter by category and search
    const onlyProject = filterCalendarEvents(useCalendarStore.getState().events, {
      selectedCategory: 'project',
      searchQuery: 'core',
    });
    expect(onlyProject.map((e) => e.id)).toEqual([created!.id]);

    // Delete event
    const deleted = await useCalendarStore.getState().deleteEvent(created!.id);
    expect(deleted).toBe(true);
    expect(useCalendarStore.getState().events).toHaveLength(0);
    expect(await getServices().calendar.list()).toHaveLength(0);
  });

  it('handles multi-day event overlap and view period stepping accurately', () => {
    const multiDay = {
      id: 'ev-1',
      title: 'Hackathon',
      description: '',
      startAt: new Date(2026, 11, 26, 9, 0, 0, 0).toISOString(),
      endAt: new Date(2026, 11, 28, 17, 0, 0, 0).toISOString(),
      allDay: false,
      location: null,
      label: 'ORBIT',
      category: 'project' as const,
      recurrence: null,
      createdAt: new Date(2026, 11, 20).toISOString(),
      updatedAt: new Date(2026, 11, 20).toISOString(),
    };
    expect(eventOccursOnDateKey(multiDay, '2026-12-25')).toBe(false);
    expect(eventOccursOnDateKey(multiDay, '2026-12-26')).toBe(true);
    expect(eventOccursOnDateKey(multiDay, '2026-12-27')).toBe(true);
    expect(eventOccursOnDateKey(multiDay, '2026-12-28')).toBe(true);
    expect(eventOccursOnDateKey(multiDay, '2026-12-29')).toBe(false);

    useCalendarStore.setState({ viewMode: 'month', cursorDateKey: '2026-12-27' });
    useCalendarStore.getState().stepPeriod(1);
    expect(useCalendarStore.getState().cursorDateKey).toBe('2027-01-01');

    useCalendarStore.getState().setViewMode('week');
    useCalendarStore.getState().stepPeriod(1);
    expect(useCalendarStore.getState().cursorDateKey).toBe('2027-01-08');

    useCalendarStore.getState().setViewMode('day');
    useCalendarStore.getState().stepPeriod(-1);
    expect(useCalendarStore.getState().cursorDateKey).toBe('2027-01-07');
    expect(useCalendarStore.getState().selectedDateKey).toBe('2027-01-07');

    const fixedNow = new Date(2026, 11, 27, 9, 0, 0, 0).getTime();
    useCalendarStore.getState().goToToday(fixedNow);
    expect(useCalendarStore.getState().selectedDateKey).toBe('2026-12-27');
    expect(useCalendarStore.getState().cursorDateKey).toBe('2026-12-27');
  });

  it('derives read-only Task deadlines and combined Dashboard schedule without duplicating tasks', async () => {
    setServices(createInMemoryServiceRegistry());
    const fixedNow = new Date(2026, 11, 27, 8, 30, 0, 0).getTime();

    await Promise.all([
      useCalendarStore.getState().load(CALENDAR_PREVIEW_SEED, fixedNow),
      useTasksStore.getState().load(TASKS_PREVIEW_SEED, fixedNow),
    ]);

    // Seed counts mirror calendar_1.jpg & calendar_2.jpg (3 events + 6 tasks today)
    const todayDeadlines = deriveCalendarTaskDeadlines(
      useTasksStore.getState().tasks,
      useTasksStore.getState().projects,
      { showCompleted: true, nowMs: fixedNow },
    ).filter((d) => d.dateKey === '2026-12-27');
    expect(todayDeadlines).toHaveLength(6);

    const activeOnly = deriveCalendarTaskDeadlines(
      useTasksStore.getState().tasks,
      useTasksStore.getState().projects,
      { showCompleted: false, nowMs: fixedNow },
    ).filter((d) => d.dateKey === '2026-12-27');
    expect(activeOnly).toHaveLength(4);

    // Combined day schedule merges and sorts chronologically while preserving origin kind
    const combined = buildCombinedScheduleForDay(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      '2026-12-27',
      fixedNow,
    );
    expect(combined).toHaveLength(9);
    expect(combined.filter((i) => i.kind === 'event')).toHaveLength(3);
    expect(combined.filter((i) => i.kind === 'task_deadline')).toHaveLength(6);
    for (let i = 1; i < combined.length; i += 1) {
      expect(combined[i].timestampMs).toBeGreaterThanOrEqual(combined[i - 1].timestampMs);
    }

    // Calendar repository must contain ONLY CalendarEvent records (17 seeded, zero tasks)
    expect(await getServices().calendar.list()).toHaveLength(CALENDAR_PREVIEW_SEED.events.length);

    // Dashboard summary reflects both Calendar events and incomplete Task deadlines
    const summary = computeDashboardUpcomingSummary(
      useCalendarStore.getState().events,
      useTasksStore.getState().tasks,
      fixedNow,
      6,
    );
    expect(summary.totalUpcomingCount).toBe(summary.eventCount + summary.taskDeadlineCount);
    expect(summary.dailyBars).toHaveLength(6);
    expect(summary.nextTimeLabel).toBe('09:30');
  });

  it('closes CalendarEventModal only when save succeeds and preserves error message on failure (FE-C3)', async () => {
    setServices(createInMemoryServiceRegistry());

    const successOutcome = await runCalendarEventSave(
      async () =>
        Boolean(
          await useCalendarStore.getState().createEvent({
            title: 'Valid Event',
            startAt: new Date(2026, 11, 27, 9, 0, 0, 0).toISOString(),
            endAt: new Date(2026, 11, 27, 10, 0, 0, 0).toISOString(),
          }),
        ),
      () => useCalendarStore.getState().error,
    );
    expect(successOutcome).toEqual({ shouldClose: true, errorMessage: null });

    const failureOutcome = await runCalendarEventSave(
      async () =>
        Boolean(
          await useCalendarStore.getState().createEvent({
            title: 'Invalid Range Event',
            startAt: new Date(2026, 11, 27, 15, 0, 0, 0).toISOString(),
            endAt: new Date(2026, 11, 27, 14, 0, 0, 0).toISOString(),
          }),
        ),
      () => useCalendarStore.getState().error,
    );
    expect(failureOutcome.shouldClose).toBe(false);
    expect(failureOutcome.errorMessage).toBe(useCalendarStore.getState().error);
    expect(failureOutcome.errorMessage).toBeTruthy();

    const thrownOutcome = await runCalendarEventSave(async () => {
      throw new Error('Storage temporarily locked.');
    });
    expect(thrownOutcome).toEqual({
      shouldClose: false,
      errorMessage: 'Storage temporarily locked.',
    });
  });
});
