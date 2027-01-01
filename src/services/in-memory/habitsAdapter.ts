import type {
  CreateHabitInput,
  HabitRecord,
  HabitsOverview,
  HabitWeekDayProgress,
  HabitWeekDayStatus,
  HabitWithStatus,
  ToggleHabitLogResult,
  UpdateHabitInput,
} from '../../types/index.ts';
import { notFoundError, validationError } from '../errors.ts';
import type { HabitsClient } from '../habitsClient.ts';
import { createSequentialIdGenerator, defaultClock, type Clock, type IdGenerator } from './helpers.ts';

export interface InMemoryHabitsAdapterOptions {
  now?: Clock;
  idGenerator?: IdGenerator;
  initialHabits?: readonly HabitRecord[];
  initialLogs?: ReadonlyArray<{ habitId: string; logDate: string }>;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

function parseDateKey(raw: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) {
    throw validationError('Habit', 'date', 'Date must use YYYY-MM-DD format.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw validationError('Habit', 'date', 'Invalid calendar date.');
  }
  return date;
}

function formatDateKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isoWeekday(date: Date): number {
  const jsDay = date.getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

function addDays(date: Date, delta: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + delta);
  return next;
}

function normalizeScheduleDays(days: readonly number[]): number[] {
  const unique = Array.from(new Set(days)).filter(
    (d) => Number.isInteger(d) && d >= 1 && d <= 7,
  );
  unique.sort((a, b) => a - b);
  if (unique.length === 0) {
    throw validationError('Habit', 'scheduleDays', 'Select at least one day of the week.');
  }
  return unique;
}

function computeStreak(
  scheduleDays: readonly number[],
  completedSet: ReadonlySet<string>,
  today: Date,
): number {
  const scheduleSet = new Set(scheduleDays);
  if (scheduleSet.size === 0) return 0;

  let streak = 0;
  for (let daysAgo = 0; daysAgo <= 3660; daysAgo += 1) {
    const day = addDays(today, -daysAgo);
    if (!scheduleSet.has(isoWeekday(day))) continue;
    const key = formatDateKey(day);
    if (completedSet.has(key)) {
      streak += 1;
    } else if (daysAgo === 0) {
      continue;
    } else {
      break;
    }
  }
  return streak;
}

export function createInMemoryHabitsClient(
  options: InMemoryHabitsAdapterOptions = {},
): HabitsClient {
  const now = options.now ?? defaultClock;
  const nextId = options.idGenerator ?? createSequentialIdGenerator();
  const habits: HabitRecord[] = options.initialHabits
    ? options.initialHabits.map((h) => ({ ...h, scheduleDays: [...h.scheduleDays] }))
    : [];
  const logsByHabit = new Map<string, Set<string>>();

  if (options.initialLogs) {
    for (const log of options.initialLogs) {
      const set = logsByHabit.get(log.habitId) ?? new Set<string>();
      set.add(log.logDate);
      logsByHabit.set(log.habitId, set);
    }
  }

  return {
    async getOverview(todayDate: string): Promise<HabitsOverview> {
      const today = parseDateKey(todayDate);
      const todayKey = formatDateKey(today);
      const todayWeekday = isoWeekday(today);
      const monday = addDays(today, -(todayWeekday - 1));
      const weekDates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));

      const sorted = [...habits].sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
        return a.id.localeCompare(b.id);
      });

      let todayTotal = 0;
      let todayCompleted = 0;
      const dayScheduled = [0, 0, 0, 0, 0, 0, 0];
      const dayCompleted = [0, 0, 0, 0, 0, 0, 0];

      const items: HabitWithStatus[] = sorted.map((habit) => {
        const logSet = logsByHabit.get(habit.id) ?? new Set<string>();
        const isScheduledToday = habit.scheduleDays.includes(todayWeekday);
        const completedToday = logSet.has(todayKey);
        const currentStreak = computeStreak(habit.scheduleDays, logSet, today);

        if (isScheduledToday) {
          todayTotal += 1;
          if (completedToday) todayCompleted += 1;
        }

        const weekDays: HabitWeekDayStatus[] = weekDates.map((date, idx) => {
          const wd = isoWeekday(date);
          const dateKey = formatDateKey(date);
          const scheduled = habit.scheduleDays.includes(wd);
          const completed = logSet.has(dateKey);
          if (scheduled) {
            dayScheduled[idx] += 1;
            if (completed) dayCompleted[idx] += 1;
          }
          return {
            date: dateKey,
            weekday: wd,
            label: WEEKDAY_LABELS[idx] ?? 'Day',
            scheduled,
            completed,
            isToday: dateKey === todayKey,
            isFuture: date.getTime() > today.getTime(),
          };
        });

        return {
          habit: { ...habit, scheduleDays: [...habit.scheduleDays] },
          isScheduledToday,
          completedToday,
          currentStreak,
          weekDays,
        };
      });

      const todayRemaining = Math.max(0, todayTotal - todayCompleted);
      const todayPercent = todayTotal > 0 ? Math.round((todayCompleted / todayTotal) * 100) : 0;

      let weekScheduledElapsed = 0;
      let weekCompletedElapsed = 0;
      const summaryWeekDays: HabitWeekDayProgress[] = weekDates.map((date, idx) => {
        const wd = isoWeekday(date);
        const dateKey = formatDateKey(date);
        const isFuture = date.getTime() > today.getTime();
        const scheduledCount = dayScheduled[idx] ?? 0;
        const completedCount = dayCompleted[idx] ?? 0;
        if (!isFuture) {
          weekScheduledElapsed += scheduledCount;
          weekCompletedElapsed += completedCount;
        }
        return {
          date: dateKey,
          weekday: wd,
          label: WEEKDAY_LABELS[idx] ?? 'Day',
          scheduledCount,
          completedCount,
          percent:
            !isFuture && scheduledCount > 0
              ? Math.round((completedCount / scheduledCount) * 100)
              : 0,
          isToday: dateKey === todayKey,
          isFuture,
        };
      });

      const weekPercent =
        weekScheduledElapsed > 0
          ? Math.round((weekCompletedElapsed / weekScheduledElapsed) * 100)
          : 0;

      return {
        habits: items,
        summary: {
          todayDate: todayKey,
          todayTotal,
          todayCompleted,
          todayRemaining,
          todayPercent,
          weekPercent,
          weekDays: summaryWeekDays,
        },
      };
    },

    async createHabit(input: CreateHabitInput): Promise<HabitRecord> {
      const name = input.name.trim();
      if (!name) {
        throw validationError('Habit', 'name', 'Habit name must not be empty.');
      }
      const scheduleDays = normalizeScheduleDays(input.scheduleDays);
      const timestamp = now();
      const maxOrder = habits.reduce((acc, h) => Math.max(acc, h.sortOrder), -1);
      const record: HabitRecord = {
        id: nextId('habit'),
        name,
        description: (input.description ?? '').trim(),
        icon: input.icon.trim() || 'book-open',
        colorToken: input.colorToken,
        scheduleDays,
        sortOrder: maxOrder + 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      habits.push(record);
      return { ...record, scheduleDays: [...record.scheduleDays] };
    },

    async updateHabit(id: string, input: UpdateHabitInput): Promise<HabitRecord> {
      const idx = habits.findIndex((h) => h.id === id);
      if (idx === -1) {
        throw notFoundError('Habit', 'Habit not found.');
      }
      const existing = habits[idx]!;
      const name = input.name !== undefined ? input.name.trim() : existing.name;
      if (!name) {
        throw validationError('Habit', 'name', 'Habit name must not be empty.');
      }
      const scheduleDays =
        input.scheduleDays !== undefined
          ? normalizeScheduleDays(input.scheduleDays)
          : existing.scheduleDays;
      const updated: HabitRecord = {
        ...existing,
        name,
        description:
          input.description !== undefined ? input.description.trim() : existing.description,
        icon: input.icon !== undefined ? input.icon.trim() || existing.icon : existing.icon,
        colorToken: input.colorToken ?? existing.colorToken,
        scheduleDays,
        sortOrder: input.sortOrder ?? existing.sortOrder,
        updatedAt: now(),
      };
      habits[idx] = updated;
      return { ...updated, scheduleDays: [...updated.scheduleDays] };
    },

    async deleteHabit(id: string): Promise<boolean> {
      const idx = habits.findIndex((h) => h.id === id);
      if (idx === -1) return false;
      habits.splice(idx, 1);
      logsByHabit.delete(id);
      return true;
    },

    async toggleLog(habitId: string, logDate: string): Promise<ToggleHabitLogResult> {
      parseDateKey(logDate);
      if (!habits.some((h) => h.id === habitId)) {
        throw notFoundError('Habit', 'Habit not found.');
      }
      const set = logsByHabit.get(habitId) ?? new Set<string>();
      let completed: boolean;
      if (set.has(logDate)) {
        set.delete(logDate);
        completed = false;
      } else {
        set.add(logDate);
        completed = true;
      }
      logsByHabit.set(habitId, set);
      return { habitId, logDate, completed };
    },
  };
}
