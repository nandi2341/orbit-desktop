import { create } from 'zustand';
import { getServices, isRepositoryError } from '../services/index.ts';
import {
  DEFAULT_FOCUS_DAILY_GOAL_MINUTES,
  DEFAULT_FOCUS_PRESET_MINUTES,
  DEFAULT_FOCUS_SESSION_TITLE,
  MAX_CUSTOM_FOCUS_MINUTES,
  MAX_FOCUS_DAILY_GOAL_MINUTES,
  MIN_CUSTOM_FOCUS_MINUTES,
  MIN_FOCUS_DAILY_GOAL_MINUTES,
  type FocusPresetMinutes,
  type FocusSessionPage,
  type FocusSessionRecord,
  type FocusStats,
  type FocusTimerState,
} from '../types/index.ts';

const RECENT_SESSIONS_LIMIT = 5;
const TICK_INTERVAL_MS = 250;

let activeTickerId: ReturnType<typeof setInterval> | null = null;

function stopTicker(): void {
  if (activeTickerId !== null) {
    clearInterval(activeTickerId);
    activeTickerId = null;
  }
}

function startTicker(onTick: () => void): void {
  stopTicker();
  if (typeof globalThis.setInterval === 'function') {
    activeTickerId = globalThis.setInterval(onTick, TICK_INTERVAL_MS);
  }
}

function formatError(err: unknown, fallback: string): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

export interface FocusStoreState {
  timerState: FocusTimerState;
  presetMinutes: FocusPresetMinutes;
  isCustomDuration: boolean;
  plannedDurationSecs: number;
  remainingSecs: number;
  elapsedSecs: number;
  sessionTitle: string;
  linkedTaskId: string | null;
  sessionStartedAtIso: string | null;
  targetEndAtMs: number | null;
  lastCompletedMessage: string | null;
  lastError: string | null;

  stats: FocusStats | null;
  recentSessions: FocusSessionRecord[];
  recentTotal: number;
  statsLoading: boolean;
  statsError: string | null;

  historyPage: FocusSessionPage | null;
  historyLoading: boolean;
  historyError: string | null;
  dailyGoalMinutes: number;

  selectPreset: (minutes: FocusPresetMinutes) => void;
  setCustomDuration: (minutes: number) => boolean;
  setSessionTitle: (title: string) => void;
  setLinkedTaskId: (taskId: string | null) => void;
  start: (nowMs?: number) => void;
  pause: (nowMs?: number) => void;
  resume: (nowMs?: number) => void;
  reset: () => void;
  tick: (nowMs?: number) => void;
  dismissCompletionNotice: () => void;
  clearError: () => void;

  loadOverview: () => Promise<void>;
  loadHistory: (limit?: number, offset?: number) => Promise<void>;
  deleteSession: (id: string) => Promise<boolean>;
  updateDailyGoal: (minutes: number) => Promise<boolean>;
}

const DEFAULT_DURATION_SECS = DEFAULT_FOCUS_PRESET_MINUTES * 60;

export const useFocusStore = create<FocusStoreState>((set, get) => {
  async function persistCompletedSession(params: {
    title: string;
    plannedDurationSecs: number;
    linkedTaskId: string | null;
    startedAtIso: string;
    endedAtIso: string;
  }) {
    const safeTitle = params.title.trim() || DEFAULT_FOCUS_SESSION_TITLE;
    try {
      await getServices().focus.recordSession({
        title: safeTitle,
        plannedDurationSecs: params.plannedDurationSecs,
        elapsedSecs: params.plannedDurationSecs,
        status: 'completed',
        linkedTaskId: params.linkedTaskId,
        startedAt: params.startedAtIso,
        endedAt: params.endedAtIso,
      });
      set({
        lastCompletedMessage: `Completed "${safeTitle}" (${Math.round(params.plannedDurationSecs / 60)} min). Saved to history.`,
        lastError: null,
      });
      await get().loadOverview();
    } catch (err) {
      set({
        lastError: formatError(err, 'Session finished, but could not save to local storage.'),
      });
    }
  }

  return {
    timerState: 'ready',
    presetMinutes: DEFAULT_FOCUS_PRESET_MINUTES,
    isCustomDuration: false,
    plannedDurationSecs: DEFAULT_DURATION_SECS,
    remainingSecs: DEFAULT_DURATION_SECS,
    elapsedSecs: 0,
    sessionTitle: DEFAULT_FOCUS_SESSION_TITLE,
    linkedTaskId: null,
    sessionStartedAtIso: null,
    targetEndAtMs: null,
    lastCompletedMessage: null,
    lastError: null,

    stats: null,
    recentSessions: [],
    recentTotal: 0,
    statsLoading: false,
    statsError: null,

    historyPage: null,
    historyLoading: false,
    historyError: null,
    dailyGoalMinutes: DEFAULT_FOCUS_DAILY_GOAL_MINUTES,

    selectPreset(minutes) {
      stopTicker();
      const durationSecs = minutes * 60;
      set({
        timerState: 'ready',
        presetMinutes: minutes,
        isCustomDuration: false,
        plannedDurationSecs: durationSecs,
        remainingSecs: durationSecs,
        elapsedSecs: 0,
        sessionStartedAtIso: null,
        targetEndAtMs: null,
        lastCompletedMessage: null,
        lastError: null,
      });
    },

    setCustomDuration(minutes) {
      const rounded = Math.round(minutes);
      if (
        !Number.isFinite(rounded) ||
        rounded < MIN_CUSTOM_FOCUS_MINUTES ||
        rounded > MAX_CUSTOM_FOCUS_MINUTES
      ) {
        set({
          lastError: `Custom duration must be between ${MIN_CUSTOM_FOCUS_MINUTES} and ${MAX_CUSTOM_FOCUS_MINUTES} minutes.`,
        });
        return false;
      }
      stopTicker();
      const durationSecs = rounded * 60;
      set({
        timerState: 'ready',
        isCustomDuration: true,
        plannedDurationSecs: durationSecs,
        remainingSecs: durationSecs,
        elapsedSecs: 0,
        sessionStartedAtIso: null,
        targetEndAtMs: null,
        lastCompletedMessage: null,
        lastError: null,
      });
      return true;
    },

    setSessionTitle(title) {
      set({ sessionTitle: title });
    },

    setLinkedTaskId(taskId) {
      const normalized = taskId && taskId.trim().length > 0 ? taskId.trim() : null;
      set({ linkedTaskId: normalized });
    },

    start(nowMs = Date.now()) {
      const state = get();
      if (state.timerState === 'running') return;
      if (state.timerState === 'paused') {
        state.resume(nowMs);
        return;
      }
      const plannedSecs = state.plannedDurationSecs;
      const startedAtIso = new Date(nowMs).toISOString();
      const targetEndAtMs = nowMs + plannedSecs * 1000;

      set({
        timerState: 'running',
        remainingSecs: plannedSecs,
        elapsedSecs: 0,
        sessionStartedAtIso: startedAtIso,
        targetEndAtMs,
        lastCompletedMessage: null,
        lastError: null,
      });

      startTicker(() => {
        get().tick();
      });
    },

    pause(nowMs = Date.now()) {
      const state = get();
      if (state.timerState !== 'running' || state.targetEndAtMs === null) return;
      stopTicker();

      const remainingMs = Math.max(0, state.targetEndAtMs - nowMs);
      const nextRemainingSecs = Math.min(
        state.plannedDurationSecs,
        Math.max(0, Math.ceil(remainingMs / 1000)),
      );
      const nextElapsedSecs = Math.max(0, state.plannedDurationSecs - nextRemainingSecs);

      set({
        timerState: 'paused',
        remainingSecs: nextRemainingSecs,
        elapsedSecs: nextElapsedSecs,
        targetEndAtMs: null,
      });
    },

    resume(nowMs = Date.now()) {
      const state = get();
      if (state.timerState !== 'paused') return;
      const targetEndAtMs = nowMs + state.remainingSecs * 1000;
      set({
        timerState: 'running',
        targetEndAtMs,
        lastError: null,
      });
      startTicker(() => {
        get().tick();
      });
    },

    reset() {
      stopTicker();
      const { plannedDurationSecs } = get();
      set({
        timerState: 'ready',
        remainingSecs: plannedDurationSecs,
        elapsedSecs: 0,
        sessionStartedAtIso: null,
        targetEndAtMs: null,
        lastCompletedMessage: null,
        lastError: null,
      });
    },

    tick(nowMs = Date.now()) {
      const state = get();
      if (state.timerState !== 'running' || state.targetEndAtMs === null) return;

      const remainingMs = Math.max(0, state.targetEndAtMs - nowMs);
      if (remainingMs <= 0) {
        stopTicker();
        const endedAtIso = new Date(nowMs).toISOString();
        const startedAtIso =
          state.sessionStartedAtIso ??
          new Date(nowMs - state.plannedDurationSecs * 1000).toISOString();
        const completedTitle = state.sessionTitle;
        const completedPlanned = state.plannedDurationSecs;
        const completedTaskId = state.linkedTaskId;

        set({
          timerState: 'completed',
          remainingSecs: 0,
          elapsedSecs: completedPlanned,
          targetEndAtMs: null,
        });

        void persistCompletedSession({
          title: completedTitle,
          plannedDurationSecs: completedPlanned,
          linkedTaskId: completedTaskId,
          startedAtIso,
          endedAtIso,
        });
        return;
      }

      const nextRemainingSecs = Math.min(
        state.plannedDurationSecs,
        Math.ceil(remainingMs / 1000),
      );
      if (nextRemainingSecs !== state.remainingSecs) {
        set({
          remainingSecs: nextRemainingSecs,
          elapsedSecs: Math.max(0, state.plannedDurationSecs - nextRemainingSecs),
        });
      }
    },

    dismissCompletionNotice() {
      set({ lastCompletedMessage: null });
    },

    clearError() {
      set({ lastError: null, statsError: null, historyError: null });
    },

    async loadOverview() {
      set({ statsLoading: true, statsError: null });
      try {
        const focus = getServices().focus;
        const [stats, recent] = await Promise.all([
          focus.getStats(),
          focus.listSessions(RECENT_SESSIONS_LIMIT, 0),
        ]);
        set({
          stats,
          dailyGoalMinutes: stats.dailyGoalMinutes,
          recentSessions: recent.items,
          recentTotal: recent.total,
          statsLoading: false,
        });
      } catch (err) {
        set({
          statsLoading: false,
          statsError: formatError(err, 'Could not load focus statistics.'),
        });
      }
    },

    async loadHistory(limit = 30, offset = 0) {
      set({ historyLoading: true, historyError: null });
      try {
        const page = await getServices().focus.listSessions(limit, offset);
        set((prev) => {
          if (offset > 0 && prev.historyPage) {
            return {
              historyPage: {
                ...page,
                items: [...prev.historyPage.items, ...page.items],
              },
              historyLoading: false,
            };
          }
          return {
            historyPage: page,
            historyLoading: false,
          };
        });
      } catch (err) {
        set({
          historyLoading: false,
          historyError: formatError(err, 'Could not load focus session history.'),
        });
      }
    },

    async deleteSession(id) {
      try {
        const deleted = await getServices().focus.deleteSession(id);
        if (!deleted) return false;
        set((prev) => {
          if (!prev.historyPage) return prev;
          const nextItems = prev.historyPage.items.filter((item) => item.id !== id);
          return {
            historyPage: {
              ...prev.historyPage,
              items: nextItems,
              total: Math.max(0, prev.historyPage.total - 1),
            },
          };
        });
        await get().loadOverview();
        return true;
      } catch (err) {
        set({
          historyError: formatError(err, 'Could not delete focus session.'),
        });
        return false;
      }
    },

    async updateDailyGoal(minutes) {
      const rounded = Math.round(minutes);
      if (
        !Number.isFinite(rounded) ||
        rounded < MIN_FOCUS_DAILY_GOAL_MINUTES ||
        rounded > MAX_FOCUS_DAILY_GOAL_MINUTES
      ) {
        set({
          statsError: `Daily focus goal must be between ${MIN_FOCUS_DAILY_GOAL_MINUTES} and ${MAX_FOCUS_DAILY_GOAL_MINUTES} minutes.`,
        });
        return false;
      }
      try {
        const saved = await getServices().focus.setDailyGoal(rounded);
        set((prev) => ({
          dailyGoalMinutes: saved,
          stats: prev.stats ? { ...prev.stats, dailyGoalMinutes: saved } : prev.stats,
          statsError: null,
        }));
        return true;
      } catch (err) {
        set({
          statsError: formatError(err, 'Could not save daily focus goal.'),
        });
        return false;
      }
    },
  };
});

/** Stops the global interval; used primarily by automated tests on teardown. */
export function stopFocusTimerTicker(): void {
  stopTicker();
}
