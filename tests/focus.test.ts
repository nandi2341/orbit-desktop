import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeBarAxisMaxHours,
  computeGoalProgressPercent,
  FocusView,
  formatClockSeconds,
  formatDeltaBadge,
  formatDurationSummary,
} from '../src/features/focus/index.ts';
import { OrbitBarCompact } from '../src/features/orbit-bar/components/OrbitBarCompact.tsx';
import { OrbitBarExpanded } from '../src/features/orbit-bar/components/OrbitBarExpanded.tsx';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/registry.ts';
import { stopFocusTimerTicker, useFocusStore } from '../src/stores/focusStore.ts';
import { useTasksStore } from '../src/stores/tasksStore.ts';
import { DEFAULT_FOCUS_SESSION_TITLE } from '../src/types/index.ts';

function resetFocusStore() {
  stopFocusTimerTicker();
  useFocusStore.setState({
    timerState: 'ready',
    presetMinutes: 25,
    isCustomDuration: false,
    plannedDurationSecs: 1500,
    remainingSecs: 1500,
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
    dailyGoalMinutes: 240,
  });
}

describe('Focus helpers', () => {
  it('formats countdown clock and duration summaries cleanly', () => {
    expect(formatClockSeconds(1500)).toBe('25:00');
    expect(formatClockSeconds(3600)).toBe('60:00');
    expect(formatClockSeconds(1484)).toBe('24:44');
    expect(formatClockSeconds(5)).toBe('00:05');
    expect(formatDurationSummary(9300)).toBe('2h 35m');
    expect(formatDurationSummary(14400)).toBe('4h');
    expect(formatDurationSummary(2700)).toBe('45m');
    expect(formatDurationSummary(0)).toBe('0m');
  });

  it('computes goal percent, bar axis max, and delta badge honestly', () => {
    expect(computeGoalProgressPercent(9300, 240)).toBe(65);
    expect(computeGoalProgressPercent(20000, 240)).toBe(100);
    expect(formatDeltaBadge(0, 0, null)).toBeNull();
    expect(formatDeltaBadge(3600, 0, null)).toEqual({ label: 'New', tone: 'ready' });
    expect(formatDeltaBadge(9000, 6000, 50)).toEqual({ label: '+50%', tone: 'ready' });
    expect(formatDeltaBadge(3000, 6000, -50)).toEqual({ label: '-50%', tone: 'warning' });
    expect(
      computeBarAxisMaxHours([
        { dateKey: '2027-01-01', dayLabel: 'Fri', totalSecs: 5 * 3600, sessionCount: 2, isToday: true },
      ]),
    ).toBe(6);
  });
});

describe('useFocusStore timer transitions and persistence', () => {
  const fixedNowIso = '2027-01-01T07:00:00.000Z';

  beforeEach(() => {
    setServices(createInMemoryServiceRegistry({ now: () => fixedNowIso }));
    resetFocusStore();
  });

  afterEach(() => {
    stopFocusTimerTicker();
    resetServices();
  });

  it('transitions ready -> running -> paused -> resume -> reset cleanly with timestamp accuracy', () => {
    const t0 = Date.parse(fixedNowIso);
    const store = useFocusStore.getState();

    expect(store.timerState).toBe('ready');
    expect(store.remainingSecs).toBe(1500);

    // Start
    useFocusStore.getState().start(t0);
    expect(useFocusStore.getState().timerState).toBe('running');

    // Simulate 16 seconds passing even under WebView throttling
    useFocusStore.getState().tick(t0 + 16_000);
    expect(useFocusStore.getState().remainingSecs).toBe(1484);
    expect(useFocusStore.getState().elapsedSecs).toBe(16);

    // Pause after 20 seconds total
    useFocusStore.getState().pause(t0 + 20_000);
    expect(useFocusStore.getState().timerState).toBe('paused');
    expect(useFocusStore.getState().remainingSecs).toBe(1480);
    expect(useFocusStore.getState().elapsedSecs).toBe(20);
    expect(useFocusStore.getState().targetEndAtMs).toBeNull();

    // Time passing while paused must not reduce remainingSecs
    useFocusStore.getState().tick(t0 + 60_000);
    expect(useFocusStore.getState().remainingSecs).toBe(1480);

    // Resume at t0 + 60s -> ticks 10s later -> 1470s remaining
    useFocusStore.getState().resume(t0 + 60_000);
    expect(useFocusStore.getState().timerState).toBe('running');
    useFocusStore.getState().tick(t0 + 70_000);
    expect(useFocusStore.getState().remainingSecs).toBe(1470);
    expect(useFocusStore.getState().elapsedSecs).toBe(30);

    // Reset
    useFocusStore.getState().reset();
    expect(useFocusStore.getState().timerState).toBe('ready');
    expect(useFocusStore.getState().remainingSecs).toBe(1500);
    expect(useFocusStore.getState().elapsedSecs).toBe(0);
  });

  it('auto-records completed session and updates stats when timer reaches 00:00', async () => {
    const t0 = Date.parse(fixedNowIso);
    useFocusStore.getState().setSessionTitle('Architecture review');
    useFocusStore.getState().setCustomDuration(10);
    expect(useFocusStore.getState().plannedDurationSecs).toBe(600);
    expect(useFocusStore.getState().isCustomDuration).toBe(true);

    // Reject out-of-range custom durations
    expect(useFocusStore.getState().setCustomDuration(2)).toBe(false);
    expect(useFocusStore.getState().setCustomDuration(240)).toBe(false);
    useFocusStore.getState().clearError();

    useFocusStore.getState().start(t0);
    useFocusStore.getState().tick(t0 + 600_000);

    expect(useFocusStore.getState().timerState).toBe('completed');
    expect(useFocusStore.getState().remainingSecs).toBe(0);
    expect(useFocusStore.getState().elapsedSecs).toBe(600);

    // Allow async persistCompletedSession + loadOverview to settle.
    await new Promise((resolve) => setTimeout(resolve, 20));

    const after = useFocusStore.getState();
    expect(after.lastCompletedMessage).toContain('Architecture review');
    expect(after.recentSessions).toHaveLength(1);
    expect(after.recentSessions[0]?.title).toBe('Architecture review');
    expect(after.recentSessions[0]?.status).toBe('completed');
    expect(after.stats?.todayCompletedSessions).toBe(1);
    expect(after.stats?.todayTotalSecs).toBe(600);
  });
});

describe('OrbitBar live focus sync rendering', () => {
  beforeEach(() => {
    setServices(createInMemoryServiceRegistry());
    resetFocusStore();
  });

  afterEach(() => {
    stopFocusTimerTicker();
    resetServices();
  });

  it('reflects Ready, Focusing, and Paused countdown state in OrbitBarCompact and OrbitBarExpanded', () => {
    const compactReady = renderToStaticMarkup(
      createElement(OrbitBarCompact, {
        expanded: false,
        focusTimerState: 'ready',
        focusRemainingSecs: 1500,
        onToggle: () => {},
      }),
    );
    expect(compactReady).toContain('Ready');
    expect(compactReady).toContain('25:00');

    const compactPaused = renderToStaticMarkup(
      createElement(OrbitBarCompact, {
        expanded: false,
        focusTimerState: 'paused',
        focusRemainingSecs: 1484,
        onToggle: () => {},
      }),
    );
    expect(compactPaused).toContain('Paused');
    expect(compactPaused).toContain('24:44');

    const expandedRunning = renderToStaticMarkup(
      createElement(OrbitBarExpanded, {
        now: new Date(2027, 0, 1, 14, 30),
        focusPreset: 25,
        focusTimerState: 'running',
        focusRemainingSecs: 1400,
        onSelectPreset: () => {},
        onToggleFocus: () => {},
        onResetFocus: () => {},
        onNavigate: () => {},
        onCollapse: () => {},
      }),
    );
    expect(expandedRunning).toContain('Focusing');
    expect(expandedRunning).toContain('23:20');
    expect(expandedRunning).toContain('Pause');
    expect(expandedRunning).not.toContain('Focus is UI preview');

    const expandedPaused = renderToStaticMarkup(
      createElement(OrbitBarExpanded, {
        now: new Date(2027, 0, 1, 14, 30),
        focusPreset: 25,
        focusTimerState: 'paused',
        focusRemainingSecs: 1484,
        onSelectPreset: () => {},
        onToggleFocus: () => {},
        onResetFocus: () => {},
        onNavigate: () => {},
        onCollapse: () => {},
      }),
    );
    expect(expandedPaused).toContain('Paused');
    expect(expandedPaused).toContain('Resume');
  });
});

describe('FocusView UI rendering', () => {
  beforeEach(() => {
    setServices(createInMemoryServiceRegistry());
    resetFocusStore();
    useTasksStore.setState({
      tasks: [
        {
          id: 'task-active-1',
          title: 'Finish Focus UI',
          description: '',
          status: 'todo',
          priority: 'high',
          projectId: null,
          dueAt: null,
          completedAt: null,
          subtasks: [],
          sortOrder: 0,
          createdAt: '2027-01-01T00:00:00Z',
          updatedAt: '2027-01-01T00:00:00Z',
        },
        {
          id: 'task-done-1',
          title: 'Completed task hidden',
          description: '',
          status: 'done',
          priority: 'low',
          projectId: null,
          dueAt: null,
          completedAt: '2027-01-01T01:00:00Z',
          subtasks: [],
          sortOrder: 1,
          createdAt: '2027-01-01T00:00:00Z',
          updatedAt: '2027-01-01T01:00:00Z',
        },
      ],
      initialized: true,
    });
  });

  afterEach(() => {
    stopFocusTimerTicker();
    resetServices();
  });

  it('renders presets, paused ring readout, active Linked task options, Focus Music empty state, and stats cards', () => {
    useFocusStore.setState({
      timerState: 'paused',
      remainingSecs: 1484,
      elapsedSecs: 16,
      stats: {
        todayTotalSecs: 9300,
        todayCompletedSessions: 4,
        dailyGoalMinutes: 240,
        weekTotalSecs: 63000,
        previousWeekTotalSecs: 53000,
        weekDeltaPercent: 19,
        dailyBuckets: [
          { dateKey: '2026-12-26', dayLabel: 'Sat', totalSecs: 7200, sessionCount: 2, isToday: false },
          { dateKey: '2026-12-27', dayLabel: 'Sun', totalSecs: 10800, sessionCount: 3, isToday: false },
          { dateKey: '2026-12-28', dayLabel: 'Mon', totalSecs: 5400, sessionCount: 2, isToday: false },
          { dateKey: '2026-12-29', dayLabel: 'Tue', totalSecs: 9000, sessionCount: 3, isToday: false },
          { dateKey: '2026-12-30', dayLabel: 'Wed', totalSecs: 6300, sessionCount: 2, isToday: false },
          { dateKey: '2026-12-31', dayLabel: 'Thu', totalSecs: 15000, sessionCount: 5, isToday: false },
          { dateKey: '2027-01-01', dayLabel: 'Fri', totalSecs: 9300, sessionCount: 4, isToday: true },
        ],
      },
      recentSessions: [
        {
          id: 'focus-1',
          title: 'Design review',
          plannedDurationSecs: 2700,
          elapsedSecs: 2700,
          status: 'completed',
          linkedTaskId: 'task-active-1',
          linkedTaskTitle: 'Finish Focus UI',
          startedAt: '2027-01-01T06:45:00Z',
          endedAt: '2027-01-01T07:30:00Z',
        },
      ],
    });

    const syncSpy = vi
      .spyOn(React, 'useSyncExternalStore')
      .mockImplementation((_sub, getSnapshot) => getSnapshot());
    let html = '';
    try {
      html = renderToStaticMarkup(createElement(FocusView));
    } finally {
      syncSpy.mockRestore();
    }

    expect(html).toContain('25 min');
    expect(html).toContain('45 min');
    expect(html).toContain('60 min');
    expect(html).toContain('Custom');
    expect(html).toContain('Paused');
    expect(html).toContain('24:44');
    expect(html).toContain('00:16 elapsed');
    expect(html).toContain('Resume');
    expect(html).toContain('Reset');
    expect(html).toContain('Finish Focus UI');
    expect(html).not.toContain('Completed task hidden');
    expect(html).toContain('Focus Music');
    expect(html).toContain('Open Music');
    expect(html).toContain('2h 35m');
    expect(html).toContain('/ 4h goal');
    expect(html).toContain('4 sessions completed');
    expect(html).toContain('Weekly activity');
    expect(html).toContain('+19% vs last week');
    expect(html).toContain('Recent sessions');
    expect(html).toContain('View history');
    expect(html).toContain('Design review');
  });
});
