import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  filterHabitsByTab,
  formatScheduleLabel,
  formatStreakLabel,
  HabitsView,
} from '../src/features/habits/index.ts';
import { HabitFormModal } from '../src/features/habits/components/HabitFormModal.tsx';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/registry.ts';
import { useHabitsStore } from '../src/stores/habitsStore.ts';
import type { HabitRecord } from '../src/types/index.ts';

const SAMPLE_TODAY = '2027-01-01'; // Friday

function makeHabit(overrides: Partial<HabitRecord> & { id: string; name: string }): HabitRecord {
  return {
    description: '',
    icon: 'book-open',
    colorToken: 'blue',
    scheduleDays: [1, 2, 3, 4, 5, 6, 7],
    sortOrder: 0,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

describe('Habits helpers', () => {
  it('formats schedule and streak labels cleanly', () => {
    expect(formatScheduleLabel([1, 2, 3, 4, 5, 6, 7])).toBe('Every day');
    expect(formatScheduleLabel([1, 2, 3, 4, 5])).toBe('Weekdays');
    expect(formatScheduleLabel([6, 7])).toBe('Weekends');
    expect(formatScheduleLabel([5, 1, 3])).toBe('Mon, Wed, Fri');
    expect(formatStreakLabel(0)).toBe('0 days');
    expect(formatStreakLabel(1)).toBe('1 day');
    expect(formatStreakLabel(9)).toBe('9 days');
  });
});

describe('useHabitsStore CRUD and optimistic toggle', () => {
  beforeEach(() => {
    setServices(createInMemoryServiceRegistry({ now: () => '2027-01-01T07:00:00.000Z' }));
    useHabitsStore.setState({
      overview: null,
      activeTab: 'today',
      loading: false,
      error: null,
      todayDate: SAMPLE_TODAY,
    });
  });

  afterEach(() => {
    resetServices();
  });

  it('creates, updates, toggles logs with live summary updates, and deletes habits', async () => {
    await useHabitsStore.getState().loadOverview(SAMPLE_TODAY);
    expect(useHabitsStore.getState().overview?.habits).toHaveLength(0);

    const created = await useHabitsStore.getState().createHabit({
      name: 'Read',
      description: 'Read for 20 minutes',
      icon: 'book-open',
      colorToken: 'blue',
      scheduleDays: [1, 2, 3, 4, 5, 6, 7],
    });
    expect(created).toBe(true);

    await useHabitsStore.getState().createHabit({
      name: 'Organize workspace',
      description: 'Clear the desk',
      icon: 'monitor',
      colorToken: 'amber',
      scheduleDays: [1, 3, 5],
    });

    const initial = useHabitsStore.getState().overview!;
    expect(initial.habits).toHaveLength(2);
    expect(initial.summary.todayTotal).toBe(2);
    expect(initial.summary.todayCompleted).toBe(0);
    expect(initial.summary.todayPercent).toBe(0);

    // Toggle first habit Done
    const readId = initial.habits[0]!.habit.id;
    await useHabitsStore.getState().toggleHabitLog(readId, SAMPLE_TODAY);
    const afterDone = useHabitsStore.getState().overview!;
    expect(afterDone.summary.todayCompleted).toBe(1);
    expect(afterDone.summary.todayRemaining).toBe(1);
    expect(afterDone.summary.todayPercent).toBe(50);
    expect(afterDone.habits[0]?.completedToday).toBe(true);
    expect(afterDone.habits[0]?.currentStreak).toBe(1);

    // Toggle back to incomplete
    await useHabitsStore.getState().toggleHabitLog(readId, SAMPLE_TODAY);
    expect(useHabitsStore.getState().overview?.summary.todayCompleted).toBe(0);

    // Edit habit
    const updated = await useHabitsStore.getState().updateHabit(readId, {
      name: 'Read books',
      colorToken: 'green',
    });
    expect(updated).toBe(true);
    expect(useHabitsStore.getState().overview?.habits[0]?.habit.name).toBe('Read books');

    // Delete habit
    const deleted = await useHabitsStore.getState().deleteHabit(readId);
    expect(deleted).toBe(true);
    expect(useHabitsStore.getState().overview?.habits).toHaveLength(1);
  });
});

describe('HabitsView and HabitFormModal rendering', () => {
  beforeEach(() => {
    setServices(createInMemoryServiceRegistry({ now: () => '2027-01-01T07:00:00.000Z' }));
  });

  afterEach(() => {
    resetServices();
  });

  it('renders summary bar, filter tabs, habit cards, and dashed quick-add card', async () => {
    const overview = await createInMemoryServiceRegistry({
      now: () => '2027-01-01T07:00:00.000Z',
    }).habits.getOverview(SAMPLE_TODAY);

    const readHabit = makeHabit({
      id: 'habit-1',
      name: 'Read',
      description: 'Read for 20 minutes',
      icon: 'book-open',
      colorToken: 'blue',
      scheduleDays: [1, 2, 3, 4, 5, 6, 7],
    });
    const mwfHabit = makeHabit({
      id: 'habit-2',
      name: 'Organize workspace',
      description: 'Clear the desk and inbox',
      icon: 'monitor',
      colorToken: 'amber',
      scheduleDays: [1, 3, 5],
    });
    const weekendHabit = makeHabit({
      id: 'habit-3',
      name: 'Long hike',
      description: 'Outdoor trail',
      icon: 'dumbbell',
      colorToken: 'green',
      scheduleDays: [6, 7],
    });

    const items = [
      {
        habit: readHabit,
        isScheduledToday: true,
        completedToday: true,
        currentStreak: 9,
        weekDays: overview.summary.weekDays.map((d) => ({
          date: d.date,
          weekday: d.weekday,
          label: d.label,
          scheduled: true,
          completed: !d.isFuture,
          isToday: d.isToday,
          isFuture: d.isFuture,
        })),
      },
      {
        habit: mwfHabit,
        isScheduledToday: true,
        completedToday: false,
        currentStreak: 3,
        weekDays: overview.summary.weekDays.map((d) => ({
          date: d.date,
          weekday: d.weekday,
          label: d.label,
          scheduled: [1, 3, 5].includes(d.weekday),
          completed: [1, 3].includes(d.weekday),
          isToday: d.isToday,
          isFuture: d.isFuture,
        })),
      },
      {
        habit: weekendHabit,
        isScheduledToday: false,
        completedToday: false,
        currentStreak: 0,
        weekDays: overview.summary.weekDays.map((d) => ({
          date: d.date,
          weekday: d.weekday,
          label: d.label,
          scheduled: [6, 7].includes(d.weekday),
          completed: false,
          isToday: d.isToday,
          isFuture: d.isFuture,
        })),
      },
    ];

    expect(filterHabitsByTab(items, 'today')).toHaveLength(2);
    expect(filterHabitsByTab(items, 'remaining')).toHaveLength(1);
    expect(filterHabitsByTab(items, 'completed')).toHaveLength(1);
    expect(filterHabitsByTab(items, 'all')).toHaveLength(3);

    useHabitsStore.setState({
      activeTab: 'today',
      todayDate: SAMPLE_TODAY,
      loading: false,
      error: null,
      overview: {
        habits: items,
        summary: {
          todayDate: SAMPLE_TODAY,
          todayTotal: 2,
          todayCompleted: 1,
          todayRemaining: 1,
          todayPercent: 50,
          weekPercent: 88,
          weekDays: overview.summary.weekDays,
        },
      },
    });

    const syncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_sub, getSnapshot) => getSnapshot());
    let html = '';
    try {
      html = renderToStaticMarkup(createElement(HabitsView));
    } finally {
      syncSpy.mockRestore();
    }

    expect(html).toContain('Track your daily routines.');
    expect(html).toContain('50%');
    expect(html).toContain('1 of 2 completed');
    expect(html).toContain('This week');
    expect(html).toContain('88%');
    expect(html).toContain('Today');
    expect(html).toContain('Remaining');
    expect(html).toContain('Completed');
    expect(html).toContain('All habits');
    expect(html).toContain('Read');
    expect(html).toContain('Done');
    expect(html).toContain('9 days');
    expect(html).toContain('Organize workspace');
    expect(html).toContain('Complete');
    expect(html).toContain('Mon, Wed, Fri');
    expect(html).toContain('3 days');
    expect(html).not.toContain('Long hike');
    expect(html).toContain('Add a habit');
  });

  it('renders HabitFormModal in create and edit modes', () => {
    const createHtml = renderToStaticMarkup(
      createElement(HabitFormModal, {
        open: true,
        editingHabit: null,
        onClose: () => {},
        onCreate: async () => true,
        onUpdate: async () => true,
        onDelete: async () => true,
      }),
    );
    expect(createHtml).toContain('Add habit');
    expect(createHtml).toContain('Create habit');
    expect(createHtml).toContain('Every day');
    expect(createHtml).not.toContain('Delete');

    const editHtml = renderToStaticMarkup(
      createElement(HabitFormModal, {
        open: true,
        editingHabit: makeHabit({ id: 'habit-1', name: 'Read' }),
        onClose: () => {},
        onCreate: async () => true,
        onUpdate: async () => true,
        onDelete: async () => true,
      }),
    );
    expect(editHtml).toContain('Edit habit');
    expect(editHtml).toContain('Save changes');
    expect(editHtml).toContain('Delete');
  });
});
