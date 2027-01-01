import type { EntityId, EntityTimestamps } from './common.ts';

export const HABIT_COLOR_TOKENS = [
  'blue',
  'purple',
  'green',
  'amber',
  'rose',
  'cyan',
] as const;

export type HabitColorToken = (typeof HABIT_COLOR_TOKENS)[number];

export const HABIT_ICON_KEYS = [
  'book-open',
  'graduation-cap',
  'file-text',
  'monitor',
  'palette',
  'dumbbell',
  'droplets',
  'sparkles',
] as const;

export type HabitIconKey = (typeof HABIT_ICON_KEYS)[number];

export const ALL_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export type HabitsFilterTab = 'today' | 'remaining' | 'completed' | 'all';

export interface HabitRecord extends EntityTimestamps {
  id: EntityId;
  name: string;
  description: string;
  icon: HabitIconKey | string;
  colorToken: HabitColorToken;
  /** ISO weekday numbers: 1 = Mon .. 7 = Sun */
  scheduleDays: number[];
  sortOrder: number;
}

export interface CreateHabitInput {
  name: string;
  description?: string;
  icon: string;
  colorToken: HabitColorToken;
  scheduleDays: number[];
}

export interface UpdateHabitInput {
  name?: string;
  description?: string;
  icon?: string;
  colorToken?: HabitColorToken;
  scheduleDays?: number[];
  sortOrder?: number;
}

export interface HabitWeekDayStatus {
  date: string;
  weekday: number;
  label: string;
  scheduled: boolean;
  completed: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export interface HabitWithStatus {
  habit: HabitRecord;
  isScheduledToday: boolean;
  completedToday: boolean;
  currentStreak: number;
  weekDays: HabitWeekDayStatus[];
}

export interface HabitWeekDayProgress {
  date: string;
  weekday: number;
  label: string;
  scheduledCount: number;
  completedCount: number;
  percent: number;
  isToday: boolean;
  isFuture: boolean;
}

export interface HabitsSummary {
  todayDate: string;
  todayTotal: number;
  todayCompleted: number;
  todayRemaining: number;
  todayPercent: number;
  weekPercent: number;
  weekDays: HabitWeekDayProgress[];
}

export interface HabitsOverview {
  habits: HabitWithStatus[];
  summary: HabitsSummary;
}

export interface ToggleHabitLogResult {
  habitId: EntityId;
  logDate: string;
  completed: boolean;
}
