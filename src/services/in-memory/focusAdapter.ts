import {
  DEFAULT_FOCUS_DAILY_GOAL_MINUTES,
  MAX_FOCUS_DAILY_GOAL_MINUTES,
  MIN_FOCUS_DAILY_GOAL_MINUTES,
  type FocusDailyBucket,
  type FocusSessionPage,
  type FocusSessionRecord,
  type FocusStats,
  type RecordFocusSessionInput,
} from '../../types/index.ts';
import { validationError } from '../errors.ts';
import type { FocusClient } from '../focusClient.ts';
import { getLocalTzOffsetMinutes } from '../listeningStatsClient.ts';
import { createSequentialIdGenerator, defaultClock, type Clock, type IdGenerator } from './helpers.ts';

export interface InMemoryFocusAdapterOptions {
  now?: Clock;
  idGenerator?: IdGenerator;
  initialSessions?: readonly FocusSessionRecord[];
  initialDailyGoalMinutes?: number;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MS_PER_DAY = 86_400_000;

function toLocalDayKey(epochMs: number, tzOffsetMinutes: number): string {
  const shifted = new Date(epochMs + tzOffsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toLocalWeekdayLabel(epochMs: number, tzOffsetMinutes: number): string {
  const shifted = new Date(epochMs + tzOffsetMinutes * 60_000);
  return WEEKDAY_LABELS[shifted.getUTCDay()] ?? 'Day';
}

export function createInMemoryFocusClient(
  options: InMemoryFocusAdapterOptions = {},
): FocusClient {
  const now = options.now ?? defaultClock;
  const nextId = options.idGenerator ?? createSequentialIdGenerator();
  const sessions: FocusSessionRecord[] = options.initialSessions
    ? options.initialSessions.map((s) => ({ ...s }))
    : [];
  let dailyGoalMinutes = options.initialDailyGoalMinutes ?? DEFAULT_FOCUS_DAILY_GOAL_MINUTES;

  return {
    async recordSession(input: RecordFocusSessionInput): Promise<FocusSessionRecord> {
      const title = input.title.trim();
      if (!title) {
        throw validationError('FocusSession', 'title', 'Focus session title must not be empty.');
      }
      if (input.plannedDurationSecs <= 0) {
        throw validationError(
          'FocusSession',
          'plannedDurationSecs',
          'Planned duration must be positive.',
        );
      }
      if (input.elapsedSecs < 0) {
        throw validationError(
          'FocusSession',
          'elapsedSecs',
          'Elapsed duration must not be negative.',
        );
      }
      const record: FocusSessionRecord = {
        id: nextId('focus'),
        title,
        plannedDurationSecs: Math.round(input.plannedDurationSecs),
        elapsedSecs: Math.round(input.elapsedSecs),
        status: input.status,
        linkedTaskId: input.linkedTaskId?.trim() || null,
        linkedTaskTitle: null,
        startedAt: input.startedAt,
        endedAt: input.endedAt,
      };
      sessions.push(record);
      return { ...record };
    },

    async listSessions(limit = 50, offset = 0): Promise<FocusSessionPage> {
      const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
      const safeOffset = Math.max(0, Math.floor(offset));
      const sorted = [...sessions].sort((a, b) => {
        if (b.endedAt !== a.endedAt) return b.endedAt.localeCompare(a.endedAt);
        return b.id.localeCompare(a.id);
      });
      return {
        items: sorted.slice(safeOffset, safeOffset + safeLimit).map((s) => ({ ...s })),
        total: sorted.length,
        limit: safeLimit,
        offset: safeOffset,
      };
    },

    async deleteSession(id: string): Promise<boolean> {
      const idx = sessions.findIndex((s) => s.id === id);
      if (idx === -1) return false;
      sessions.splice(idx, 1);
      return true;
    },

    async getStats(tzOffsetMinutes?: number): Promise<FocusStats> {
      const tz = tzOffsetMinutes ?? getLocalTzOffsetMinutes();
      const nowMs = Date.parse(now());
      const todayKey = toLocalDayKey(nowMs, tz);

      const dayKeys: { key: string; label: string; isToday: boolean }[] = [];
      for (let daysAgo = 6; daysAgo >= 0; daysAgo -= 1) {
        const dayMs = nowMs - daysAgo * MS_PER_DAY;
        const key = toLocalDayKey(dayMs, tz);
        dayKeys.push({
          key,
          label: toLocalWeekdayLabel(dayMs, tz),
          isToday: key === todayKey,
        });
      }
      const weekKeySet = new Set(dayKeys.map((d) => d.key));
      const prevWeekKeySet = new Set<string>();
      for (let daysAgo = 13; daysAgo >= 7; daysAgo -= 1) {
        prevWeekKeySet.add(toLocalDayKey(nowMs - daysAgo * MS_PER_DAY, tz));
      }

      const dayAgg = new Map<string, { totalSecs: number; sessionCount: number }>();
      let todayTotalSecs = 0;
      let todayCompletedSessions = 0;
      let weekTotalSecs = 0;
      let previousWeekTotalSecs = 0;

      for (const session of sessions) {
        if (session.status !== 'completed') continue;
        const endedMs = Date.parse(session.endedAt);
        if (!Number.isFinite(endedMs)) continue;
        const key = toLocalDayKey(endedMs, tz);
        if (weekKeySet.has(key)) {
          weekTotalSecs += session.elapsedSecs;
          const bucket = dayAgg.get(key) ?? { totalSecs: 0, sessionCount: 0 };
          bucket.totalSecs += session.elapsedSecs;
          bucket.sessionCount += 1;
          dayAgg.set(key, bucket);
          if (key === todayKey) {
            todayTotalSecs += session.elapsedSecs;
            todayCompletedSessions += 1;
          }
        } else if (prevWeekKeySet.has(key)) {
          previousWeekTotalSecs += session.elapsedSecs;
        }
      }

      const dailyBuckets: FocusDailyBucket[] = dayKeys.map((d) => {
        const bucket = dayAgg.get(d.key);
        return {
          dateKey: d.key,
          dayLabel: d.label,
          totalSecs: bucket?.totalSecs ?? 0,
          sessionCount: bucket?.sessionCount ?? 0,
          isToday: d.isToday,
        };
      });

      const weekDeltaPercent =
        previousWeekTotalSecs > 0
          ? Math.round(((weekTotalSecs - previousWeekTotalSecs) / previousWeekTotalSecs) * 100)
          : null;

      return {
        todayTotalSecs,
        todayCompletedSessions,
        dailyGoalMinutes,
        weekTotalSecs,
        previousWeekTotalSecs,
        weekDeltaPercent,
        dailyBuckets,
      };
    },

    async getDailyGoal(): Promise<number> {
      return dailyGoalMinutes;
    },

    async setDailyGoal(minutes: number): Promise<number> {
      const rounded = Math.round(minutes);
      if (
        !Number.isFinite(rounded) ||
        rounded < MIN_FOCUS_DAILY_GOAL_MINUTES ||
        rounded > MAX_FOCUS_DAILY_GOAL_MINUTES
      ) {
        throw validationError(
          'FocusGoal',
          'dailyGoalMinutes',
          `Daily focus goal must be between ${MIN_FOCUS_DAILY_GOAL_MINUTES} and ${MAX_FOCUS_DAILY_GOAL_MINUTES} minutes.`,
        );
      }
      dailyGoalMinutes = rounded;
      return dailyGoalMinutes;
    },
  };
}
