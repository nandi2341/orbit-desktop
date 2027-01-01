import type { EntityId, IsoTimestamp } from './common.ts';
import type { FocusSessionStatus } from './planning.ts';

export const FOCUS_PRESET_MINUTES = [25, 45, 60] as const;
export type FocusPresetMinutes = (typeof FOCUS_PRESET_MINUTES)[number];

export const DEFAULT_FOCUS_PRESET_MINUTES: FocusPresetMinutes = 25;
export const MIN_CUSTOM_FOCUS_MINUTES = 5;
export const MAX_CUSTOM_FOCUS_MINUTES = 180;
export const DEFAULT_FOCUS_SESSION_TITLE = 'Deep work';

export const DEFAULT_FOCUS_DAILY_GOAL_MINUTES = 240;
export const MIN_FOCUS_DAILY_GOAL_MINUTES = 15;
export const MAX_FOCUS_DAILY_GOAL_MINUTES = 720;

export type FocusTimerState = 'ready' | 'running' | 'paused' | 'completed';

export interface FocusSessionRecord {
  id: EntityId;
  title: string;
  plannedDurationSecs: number;
  elapsedSecs: number;
  status: FocusSessionStatus;
  linkedTaskId: EntityId | null;
  linkedTaskTitle: string | null;
  startedAt: IsoTimestamp;
  endedAt: IsoTimestamp;
}

export interface RecordFocusSessionInput {
  title: string;
  plannedDurationSecs: number;
  elapsedSecs: number;
  status: FocusSessionStatus;
  linkedTaskId: EntityId | null;
  startedAt: IsoTimestamp;
  endedAt: IsoTimestamp;
}

export interface FocusSessionPage {
  items: FocusSessionRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface FocusDailyBucket {
  dateKey: string;
  dayLabel: string;
  totalSecs: number;
  sessionCount: number;
  isToday: boolean;
}

export interface FocusStats {
  todayTotalSecs: number;
  todayCompletedSessions: number;
  dailyGoalMinutes: number;
  weekTotalSecs: number;
  previousWeekTotalSecs: number;
  weekDeltaPercent: number | null;
  dailyBuckets: FocusDailyBucket[];
}
