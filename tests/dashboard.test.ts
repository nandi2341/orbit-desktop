import { describe, expect, it } from 'vitest';
import {
  clampPercent,
  DASHBOARD_PREVIEW_EVENTS,
  DASHBOARD_PREVIEW_NOTES,
  DASHBOARD_PREVIEW_SUMMARY,
  DASHBOARD_PREVIEW_TASKS,
  DASHBOARD_PREVIEW_WEEK,
  formatDashboardDate,
  formatTwoDigitCount,
  getGreetingForHour,
} from '../src/features/dashboard/dashboardPreviewData.ts';

describe('dashboard preview helpers and data invariants', () => {
  it('returns appropriate greeting based on hour of day', () => {
    expect(getGreetingForHour(8)).toBe('Good morning.');
    expect(getGreetingForHour(13)).toBe('Good afternoon.');
    expect(getGreetingForHour(20)).toBe('Good evening.');
    expect(getGreetingForHour(2)).toBe('Good evening.');
  });

  it('formats dashboard date in readable long English format', () => {
    const sample = new Date(2026, 11, 22);
    expect(formatDashboardDate(sample)).toBe('Tuesday, December 22, 2026');
  });

  it('pads single-digit counts cleanly and guards negative/decimal input', () => {
    expect(formatTwoDigitCount(4)).toBe('04');
    expect(formatTwoDigitCount(12)).toBe('12');
    expect(formatTwoDigitCount(0)).toBe('00');
    expect(formatTwoDigitCount(-3)).toBe('00');
    expect(formatTwoDigitCount(7.9)).toBe('07');
  });

  it('clamps percentages between 0 and 100', () => {
    expect(clampPercent(-15)).toBe(0);
    expect(clampPercent(33)).toBe(33);
    expect(clampPercent(145)).toBe(100);
    expect(clampPercent(Number.NaN)).toBe(0);
  });

  it('maintains unique preview item keys and consistent summary values', () => {
    expect(new Set(DASHBOARD_PREVIEW_TASKS.map((t) => t.id)).size).toBe(
      DASHBOARD_PREVIEW_TASKS.length,
    );
    expect(new Set(DASHBOARD_PREVIEW_WEEK.map((d) => d.key)).size).toBe(7);
    expect(DASHBOARD_PREVIEW_WEEK.filter((d) => d.isDefaultSelected)).toHaveLength(1);
    expect(new Set(DASHBOARD_PREVIEW_EVENTS.map((e) => e.id)).size).toBe(
      DASHBOARD_PREVIEW_EVENTS.length,
    );
    expect(new Set(DASHBOARD_PREVIEW_NOTES.map((n) => n.id)).size).toBe(
      DASHBOARD_PREVIEW_NOTES.length,
    );
    expect(
      DASHBOARD_PREVIEW_SUMMARY.tasksRemaining + DASHBOARD_PREVIEW_SUMMARY.tasksCompleted,
    ).toBe(DASHBOARD_PREVIEW_SUMMARY.tasksTotal);
  });
});
