import { useId, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  History,
  Settings2,
  Target,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useFocusStore } from '../../../stores/focusStore.ts';
import {
  MAX_FOCUS_DAILY_GOAL_MINUTES,
  MIN_FOCUS_DAILY_GOAL_MINUTES,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  computeBarAxisMaxHours,
  computeGoalProgressPercent,
  formatDeltaBadge,
  formatDurationSummary,
  formatGoalLabel,
  formatSessionTime,
} from '../focusHelpers.ts';

export interface FocusStatsPanelProps {
  onOpenHistory: () => void;
}

export function FocusStatsPanel({ onOpenHistory }: FocusStatsPanelProps) {
  const stats = useFocusStore((s) => s.stats);
  const recentSessions = useFocusStore((s) => s.recentSessions);
  const statsLoading = useFocusStore((s) => s.statsLoading);
  const statsError = useFocusStore((s) => s.statsError);
  const dailyGoalMinutes = useFocusStore((s) => s.dailyGoalMinutes);
  const loadOverview = useFocusStore((s) => s.loadOverview);
  const updateDailyGoal = useFocusStore((s) => s.updateDailyGoal);

  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(() => String(dailyGoalMinutes));
  const goalInputId = useId();

  const todayTotalSecs = stats?.todayTotalSecs ?? 0;
  const todayCompletedSessions = stats?.todayCompletedSessions ?? 0;
  const effectiveGoalMinutes = stats?.dailyGoalMinutes ?? dailyGoalMinutes;
  const goalPercent = computeGoalProgressPercent(todayTotalSecs, effectiveGoalMinutes);

  const weekTotalSecs = stats?.weekTotalSecs ?? 0;
  const previousWeekTotalSecs = stats?.previousWeekTotalSecs ?? 0;
  const buckets = stats?.dailyBuckets ?? [];
  const axisMaxHours = computeBarAxisMaxHours(buckets);
  const axisMidHours = Math.round((axisMaxHours / 2) * 10) / 10;
  const deltaBadge = formatDeltaBadge(
    weekTotalSecs,
    previousWeekTotalSecs,
    stats?.weekDeltaPercent ?? null,
  );

  async function handleSaveGoal(event: FormEvent) {
    event.preventDefault();
    const ok = await updateDailyGoal(Number(goalDraft));
    if (ok) {
      setEditingGoal(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {statsError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{statsError}</span>
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              void loadOverview();
            }}
            className="h-7 shrink-0 px-2.5 text-xs"
          >
            Retry
          </Button>
        </div>
      ) : null}

      {/* Card 1: Today's progress */}
      <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Target size={15} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
            <h3 className="truncate text-sm font-semibold text-text-primary">
              Today&apos;s progress
            </h3>
          </div>
          <span className="shrink-0 text-xs font-semibold text-accent tabular-nums">
            {goalPercent}%
          </span>
        </div>

        <div className="flex items-baseline gap-1.5">
          <span className="text-[28px] leading-none font-bold tracking-[-0.02em] text-text-primary tabular-nums">
            {formatDurationSummary(todayTotalSecs)}
          </span>
          <span className="text-xs text-text-secondary tabular-nums">
            / {formatGoalLabel(effectiveGoalMinutes)} goal
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Today focus goal progress"
          aria-valuenow={goalPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full overflow-hidden rounded-pill bg-surface-elevated"
        >
          <div
            className="h-full rounded-pill transition-[width] duration-[var(--duration-base)]"
            style={{
              width: `${goalPercent}%`,
              background:
                'linear-gradient(to right, var(--color-accent), var(--color-accent-secondary))',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-1.5 text-text-secondary">
            <CheckCircle2
              size={14}
              strokeWidth={1.85}
              className="shrink-0 text-ready"
              aria-hidden="true"
            />
            <span className="tabular-nums">
              {todayCompletedSessions}{' '}
              {todayCompletedSessions === 1 ? 'session' : 'sessions'} completed
            </span>
          </span>

          <button
            type="button"
            onClick={() => {
              setGoalDraft(String(effectiveGoalMinutes));
              setEditingGoal((prev) => !prev);
            }}
            aria-expanded={editingGoal}
            className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <Settings2 size={12} strokeWidth={1.85} aria-hidden="true" />
            <span>Edit goal</span>
          </button>
        </div>

        {editingGoal ? (
          <form
            onSubmit={handleSaveGoal}
            className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2.5"
          >
            <label
              htmlFor={goalInputId}
              className="text-[11px] font-medium text-text-secondary"
            >
              Daily goal (min)
            </label>
            <input
              id={goalInputId}
              type="number"
              min={MIN_FOCUS_DAILY_GOAL_MINUTES}
              max={MAX_FOCUS_DAILY_GOAL_MINUTES}
              step={15}
              value={goalDraft}
              onChange={(event) => setGoalDraft(event.target.value)}
              className="h-8 w-20 rounded-sm border border-border bg-bg/70 px-2 text-xs text-text-primary tabular-nums focus-visible:outline-2 focus-visible:outline-focus-ring"
            />
            <Button type="submit" variant="primary" size="sm" className="h-8">
              Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => setEditingGoal(false)}
            >
              Cancel
            </Button>
          </form>
        ) : null}
      </Card>

      {/* Card 2: Weekly activity */}
      <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <BarChart3
              size={15}
              strokeWidth={1.85}
              className="shrink-0 text-accent-secondary"
              aria-hidden="true"
            />
            <h3 className="truncate text-sm font-semibold text-text-primary">
              Weekly activity
            </h3>
          </div>
          <span className="shrink-0 text-[11px] text-text-muted">Last 7 days</span>
        </div>

        <div className="flex flex-wrap items-baseline gap-2.5">
          <span className="text-[22px] leading-none font-bold tracking-[-0.02em] text-text-primary tabular-nums">
            {formatDurationSummary(weekTotalSecs)}
          </span>
          {deltaBadge ? (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-pill border px-2 py-0.5 text-[11px] font-medium tabular-nums',
                deltaBadge.tone === 'ready'
                  ? 'border-ready-border bg-ready-soft text-ready'
                  : deltaBadge.tone === 'warning'
                    ? 'border-warning-border bg-warning-soft text-warning'
                    : 'border-border-subtle bg-surface-elevated text-text-secondary',
              )}
            >
              {deltaBadge.tone === 'warning' ? (
                <TrendingDown size={11} strokeWidth={2} aria-hidden="true" />
              ) : (
                <TrendingUp size={11} strokeWidth={2} aria-hidden="true" />
              )}
              <span>{deltaBadge.label} vs last week</span>
            </span>
          ) : (
            <span className="text-[11px] text-text-muted">No prior week data</span>
          )}
        </div>

        {/* 7-day bar chart */}
        <div className="mt-1 flex gap-2.5">
          <div
            aria-hidden="true"
            className="flex h-32 shrink-0 flex-col justify-between pb-5 text-right text-[10px] text-text-muted tabular-nums"
          >
            <span>{axisMaxHours}h</span>
            <span>{axisMidHours}h</span>
            <span>0h</span>
          </div>

          <div
            className="grid h-32 flex-1 grid-cols-7 items-end gap-2 border-b border-border-subtle pb-5"
            role="list"
            aria-label="Daily focus duration over the last 7 days"
          >
            {(buckets.length === 7
              ? buckets
              : Array.from({ length: 7 }, (_, i) => ({
                  dateKey: `empty-${i}`,
                  dayLabel: '',
                  totalSecs: 0,
                  sessionCount: 0,
                  isToday: i === 6,
                }))
            ).map((bucket) => {
              const heightPct =
                axisMaxHours > 0
                  ? Math.min(100, (bucket.totalSecs / (axisMaxHours * 3600)) * 100)
                  : 0;
              const visibleHeight = bucket.totalSecs > 0 ? Math.max(8, heightPct) : 0;
              const tooltip = `${bucket.dayLabel || 'Day'}: ${formatDurationSummary(bucket.totalSecs)} (${bucket.sessionCount} ${bucket.sessionCount === 1 ? 'session' : 'sessions'})`;

              return (
                <div
                  key={bucket.dateKey}
                  role="listitem"
                  title={tooltip}
                  aria-label={tooltip}
                  className="relative flex h-full flex-col items-center justify-end"
                >
                  <div className="flex h-full w-full items-end justify-center">
                    <div
                      className="w-full max-w-[26px] rounded-t-sm transition-[height] duration-[var(--duration-base)]"
                      style={{
                        height: `${visibleHeight}%`,
                        background: bucket.isToday
                          ? 'linear-gradient(to top, var(--color-accent), var(--color-status-info))'
                          : 'linear-gradient(to top, var(--color-accent), var(--color-accent-secondary))',
                      }}
                    />
                  </div>
                  <span
                    className={cn(
                      'absolute -bottom-5 text-[11px]',
                      bucket.isToday
                        ? 'font-semibold text-text-primary'
                        : 'text-text-muted',
                    )}
                  >
                    {bucket.dayLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {/* Card 3: Recent sessions */}
      <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <History
              size={15}
              strokeWidth={1.85}
              className="shrink-0 text-text-secondary"
              aria-hidden="true"
            />
            <h3 className="truncate text-sm font-semibold text-text-primary">
              Recent sessions
            </h3>
          </div>

          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium text-accent hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <span>View history</span>
            <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        {statsLoading && recentSessions.length === 0 ? (
          <p className="py-4 text-center text-xs text-text-muted">
            Loading recent sessions...
          </p>
        ) : recentSessions.length === 0 ? (
          <div className="rounded-md border border-border-subtle bg-bg/40 px-3 py-4 text-center">
            <p className="text-xs font-medium text-text-secondary">
              No focus sessions yet.
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Complete a timer session to see your history and trends here.
            </p>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-border-subtle p-0">
            {recentSessions.map((session) => {
              const isCompleted = session.status === 'completed';
              return (
                <li
                  key={session.id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-xs font-semibold text-text-primary">
                      {session.title}
                    </span>
                    <span className="truncate text-[11px] text-text-muted">
                      {formatSessionTime(session.endedAt)}
                      {session.linkedTaskTitle ? ` / ${session.linkedTaskTitle}` : ''}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs font-medium text-text-secondary tabular-nums">
                      {Math.max(1, Math.round(session.elapsedSecs / 60))} min
                    </span>
                    {isCompleted ? (
                      <CheckCircle2
                        size={15}
                        strokeWidth={1.9}
                        className="text-ready"
                        aria-label="Completed"
                      />
                    ) : (
                      <XCircle
                        size={15}
                        strokeWidth={1.9}
                        className="text-text-muted"
                        aria-label="Cancelled"
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
