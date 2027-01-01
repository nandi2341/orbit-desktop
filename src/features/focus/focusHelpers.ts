import type { FocusDailyBucket, FocusTimerState } from '../../types/index.ts';

export function formatClockSeconds(totalSecs: number): string {
  const safe = Math.max(0, Math.floor(totalSecs));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationSummary(totalSecs: number): string {
  const safeMinutes = Math.max(0, Math.round(totalSecs / 60));
  const hours = Math.floor(safeMinutes / 60);
  const minutes = safeMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatGoalLabel(goalMinutes: number): string {
  const safe = Math.max(0, Math.round(goalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatSessionTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);
}

export function formatSessionDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);
}

export interface FocusStatusMeta {
  label: string;
  dotClass: string;
  textClass: string;
}

export function getFocusStatusMeta(timerState: FocusTimerState): FocusStatusMeta {
  switch (timerState) {
    case 'running':
      return {
        label: 'Focusing',
        dotClass: 'bg-accent',
        textClass: 'text-text-primary',
      };
    case 'paused':
      return {
        label: 'Paused',
        dotClass: 'bg-warning',
        textClass: 'text-warning',
      };
    case 'completed':
      return {
        label: 'Completed',
        dotClass: 'bg-ready',
        textClass: 'text-ready',
      };
    case 'ready':
    default:
      return {
        label: 'Ready',
        dotClass: 'bg-ready',
        textClass: 'text-text-primary',
      };
  }
}

export function computeGoalProgressPercent(todayTotalSecs: number, dailyGoalMinutes: number): number {
  const goalSecs = Math.max(1, dailyGoalMinutes * 60);
  return Math.max(0, Math.min(100, Math.round((todayTotalSecs / goalSecs) * 100)));
}

export function computeBarAxisMaxHours(buckets: readonly FocusDailyBucket[]): number {
  const maxSecs = buckets.reduce((acc, item) => Math.max(acc, item.totalSecs), 0);
  const maxHours = maxSecs / 3600;
  if (maxHours <= 4) return 4;
  if (maxHours <= 6) return 6;
  return Math.ceil(maxHours / 2) * 2;
}

export interface DeltaBadgeMeta {
  label: string;
  tone: 'ready' | 'warning' | 'neutral';
}

export function formatDeltaBadge(
  weekTotalSecs: number,
  previousWeekTotalSecs: number,
  weekDeltaPercent: number | null,
): DeltaBadgeMeta | null {
  if (previousWeekTotalSecs === 0) {
    if (weekTotalSecs > 0) {
      return { label: 'New', tone: 'ready' };
    }
    return null;
  }
  if (weekDeltaPercent === null) return null;
  if (weekDeltaPercent > 0) {
    return { label: `+${weekDeltaPercent}%`, tone: 'ready' };
  }
  if (weekDeltaPercent < 0) {
    return { label: `${weekDeltaPercent}%`, tone: 'warning' };
  }
  return { label: '0%', tone: 'neutral' };
}
