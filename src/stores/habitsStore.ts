import { create } from 'zustand';
import { getServices, isRepositoryError } from '../services/index.ts';
import type {
  CreateHabitInput,
  HabitsFilterTab,
  HabitsOverview,
  UpdateHabitInput,
} from '../types/index.ts';

function getLocalTodayDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatError(err: unknown, fallback: string): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

function recomputeOverviewOptimistic(
  overview: HabitsOverview,
  habitId: string,
  logDate: string,
): HabitsOverview {
  const nextHabits = overview.habits.map((item) => {
    if (item.habit.id !== habitId) return item;
    let toggledToCompleted = false;
    const nextWeekDays = item.weekDays.map((wd) => {
      if (wd.date !== logDate) return wd;
      toggledToCompleted = !wd.completed;
      return { ...wd, completed: toggledToCompleted };
    });
    const isTodayLog = logDate === overview.summary.todayDate;
    const completedToday = isTodayLog ? toggledToCompleted : item.completedToday;
    const streakDelta = toggledToCompleted ? 1 : -1;
    const currentStreak = Math.max(
      0,
      isTodayLog ? item.currentStreak + streakDelta : item.currentStreak,
    );
    return {
      ...item,
      completedToday,
      currentStreak,
      weekDays: nextWeekDays,
    };
  });

  let todayTotal = 0;
  let todayCompleted = 0;
  const dayScheduled = [0, 0, 0, 0, 0, 0, 0];
  const dayCompleted = [0, 0, 0, 0, 0, 0, 0];

  for (const item of nextHabits) {
    if (item.isScheduledToday) {
      todayTotal += 1;
      if (item.completedToday) todayCompleted += 1;
    }
    item.weekDays.forEach((wd, idx) => {
      if (wd.scheduled) {
        dayScheduled[idx] += 1;
        if (wd.completed) dayCompleted[idx] += 1;
      }
    });
  }

  let weekScheduledElapsed = 0;
  let weekCompletedElapsed = 0;
  const nextSummaryWeekDays = overview.summary.weekDays.map((wd, idx) => {
    const scheduledCount = dayScheduled[idx] ?? 0;
    const completedCount = dayCompleted[idx] ?? 0;
    if (!wd.isFuture) {
      weekScheduledElapsed += scheduledCount;
      weekCompletedElapsed += completedCount;
    }
    return {
      ...wd,
      scheduledCount,
      completedCount,
      percent:
        !wd.isFuture && scheduledCount > 0
          ? Math.round((completedCount / scheduledCount) * 100)
          : 0,
    };
  });

  return {
    habits: nextHabits,
    summary: {
      ...overview.summary,
      todayTotal,
      todayCompleted,
      todayRemaining: Math.max(0, todayTotal - todayCompleted),
      todayPercent: todayTotal > 0 ? Math.round((todayCompleted / todayTotal) * 100) : 0,
      weekPercent:
        weekScheduledElapsed > 0
          ? Math.round((weekCompletedElapsed / weekScheduledElapsed) * 100)
          : 0,
      weekDays: nextSummaryWeekDays,
    },
  };
}

export interface HabitsStoreState {
  overview: HabitsOverview | null;
  activeTab: HabitsFilterTab;
  loading: boolean;
  error: string | null;
  todayDate: string;

  setActiveTab: (tab: HabitsFilterTab) => void;
  clearError: () => void;
  loadOverview: (todayDate?: string) => Promise<void>;
  createHabit: (input: CreateHabitInput) => Promise<boolean>;
  updateHabit: (id: string, input: UpdateHabitInput) => Promise<boolean>;
  deleteHabit: (id: string) => Promise<boolean>;
  toggleHabitLog: (habitId: string, logDate: string) => Promise<boolean>;
}

export const useHabitsStore = create<HabitsStoreState>((set, get) => ({
  overview: null,
  activeTab: 'today',
  loading: false,
  error: null,
  todayDate: getLocalTodayDateKey(),

  setActiveTab(tab) {
    set({ activeTab: tab });
  },

  clearError() {
    set({ error: null });
  },

  async loadOverview(todayDate) {
    const targetDate = todayDate ?? getLocalTodayDateKey();
    set({ loading: true, error: null, todayDate: targetDate });
    try {
      const overview = await getServices().habits.getOverview(targetDate);
      set({ overview, loading: false, todayDate: overview.summary.todayDate });
    } catch (err) {
      set({
        loading: false,
        error: formatError(err, 'Could not load habits overview.'),
      });
    }
  },

  async createHabit(input) {
    set({ error: null });
    try {
      await getServices().habits.createHabit(input);
      await get().loadOverview(get().todayDate);
      return true;
    } catch (err) {
      set({ error: formatError(err, 'Could not create habit.') });
      return false;
    }
  },

  async updateHabit(id, input) {
    set({ error: null });
    try {
      await getServices().habits.updateHabit(id, input);
      await get().loadOverview(get().todayDate);
      return true;
    } catch (err) {
      set({ error: formatError(err, 'Could not update habit.') });
      return false;
    }
  },

  async deleteHabit(id) {
    set({ error: null });
    try {
      const deleted = await getServices().habits.deleteHabit(id);
      if (deleted) {
        await get().loadOverview(get().todayDate);
      }
      return deleted;
    } catch (err) {
      set({ error: formatError(err, 'Could not delete habit.') });
      return false;
    }
  },

  async toggleHabitLog(habitId, logDate) {
    const previous = get().overview;
    if (previous) {
      set({
        overview: recomputeOverviewOptimistic(previous, habitId, logDate),
        error: null,
      });
    }

    try {
      await getServices().habits.toggleLog(habitId, logDate);
      const refreshed = await getServices().habits.getOverview(get().todayDate);
      set({ overview: refreshed, error: null });
      return true;
    } catch (err) {
      set({
        overview: previous,
        error: formatError(err, 'Could not update habit progress.'),
      });
      return false;
    }
  },
}));
