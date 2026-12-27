import { useMemo } from 'react';
import { Calendar, CheckCircle2, CheckSquare, Timer } from 'lucide-react';
import { Card } from '../../../components/ui/index.ts';
import { useCalendarStore } from '../../../stores/calendarStore.ts';
import { useTasksStore } from '../../../stores/tasksStore.ts';
import { computeDashboardUpcomingSummary } from '../../calendar/calendarHelpers.ts';
import { computeTaskSummary } from '../../tasks/tasksHelpers.ts';
import {
  clampPercent,
  DASHBOARD_PREVIEW_SUMMARY,
  formatTwoDigitCount,
} from '../dashboardPreviewData.ts';

interface ProgressRingProps {
  percent: number;
  strokeVar: string;
  label: string;
  size?: number;
}

function ProgressRing({ percent, strokeVar, label, size = 48 }: ProgressRingProps) {
  const safePercent = clampPercent(percent);
  const strokeWidth = 4.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - safePercent / 100);

  return (
    <div className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        role="img"
        aria-label={label}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-border-subtle)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeVar}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span
        className="absolute text-[10px] font-semibold tabular-nums"
        style={{ color: strokeVar }}
      >
        {safePercent}%
      </span>
    </div>
  );
}

function FocusSparkline({ values }: { values: readonly number[] }) {
  const width = 68;
  const height = 40;
  const padX = 3;
  const padY = 5;
  const maxVal = Math.max(...values, 1);
  const stepX = values.length > 1 ? (width - padX * 2) / (values.length - 1) : 0;

  const points = values.map((val, idx) => {
    const x = padX + idx * stepX;
    const y = height - padY - (val / maxVal) * (height - padY * 2);
    return { x, y };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${(points[points.length - 1]?.x ?? width).toFixed(1)} ${height} L ${padX} ${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="orbit-focus-sparkline" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-accent-secondary)" stopOpacity="0.32" />
          <stop offset="100%" stopColor="var(--color-accent-secondary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill="url(#orbit-focus-sparkline)" />
      <path
        d={linePath}
        fill="none"
        stroke="var(--color-accent-secondary)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UpcomingBars({ values }: { values: readonly number[] }) {
  return (
    <div className="flex h-10 shrink-0 items-end gap-1" aria-hidden="true">
      {values.map((value, index) => (
        <span
          key={index}
          className="w-1.5 rounded-pill"
          style={{
            height: `${Math.max(20, clampPercent(value))}%`,
            backgroundImage:
              'linear-gradient(180deg, var(--color-status-warning) 0%, var(--color-status-warning-soft) 100%)',
          }}
        />
      ))}
    </div>
  );
}

export function StatSummaryCards() {
  const summary = DASHBOARD_PREVIEW_SUMMARY;
  const tasks = useTasksStore((state) => state.tasks);
  const events = useCalendarStore((state) => state.events);
  const taskSummary = useMemo(() => computeTaskSummary(tasks), [tasks]);
  const upcomingSummary = useMemo(
    () => computeDashboardUpcomingSummary(events, tasks),
    [events, tasks],
  );

  return (
    <section
      aria-label="Daily summary metrics"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
    >
      <Card variant="default" padding="sm" className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
            <CheckSquare size={13} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate">Tasks Today</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-[24px] leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums">
              {formatTwoDigitCount(taskSummary.todayRemaining)}
            </span>
            <span className="truncate text-[11px] text-text-secondary">remaining</span>
          </div>
          <span className="truncate text-[11px] text-text-muted">
            {formatTwoDigitCount(taskSummary.todayCompleted)} completed
            {taskSummary.overdueCount > 0 ? ` · ${taskSummary.overdueCount} overdue` : ''}
          </span>
        </div>
        <ProgressRing
          percent={taskSummary.completionPercent}
          strokeVar="var(--color-accent)"
          label={`Tasks completed: ${taskSummary.completionPercent}%`}
        />
      </Card>

      <Card variant="default" padding="sm" className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
            <Timer size={13} strokeWidth={1.85} className="shrink-0 text-accent-secondary" aria-hidden="true" />
            <span className="truncate">Focus Time</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-[22px] leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums whitespace-nowrap">
              {summary.focusTimeLabel}
            </span>
          </div>
          <span className="truncate text-[11px] text-text-muted">Total today</span>
        </div>
        <FocusSparkline values={summary.focusTrend} />
      </Card>

      <Card variant="default" padding="sm" className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
            <CheckCircle2 size={13} strokeWidth={1.85} className="shrink-0 text-ready" aria-hidden="true" />
            <span className="truncate">Habits</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-[24px] leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums">
              {summary.habitsCompleted}
            </span>
            <span className="text-xs font-medium text-text-muted tabular-nums">
              / {summary.habitsTotal}
            </span>
          </div>
          <span className="truncate text-[11px] text-text-muted">Completed today</span>
        </div>
        <ProgressRing
          percent={summary.habitsPercent}
          strokeVar="var(--color-status-ready)"
          label={`Habits completed: ${summary.habitsPercent}%`}
        />
      </Card>

      <Card variant="default" padding="sm" className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
            <Calendar size={13} strokeWidth={1.85} className="shrink-0 text-warning" aria-hidden="true" />
            <span className="truncate">Upcoming Events</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-[24px] leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums">
              {formatTwoDigitCount(upcomingSummary.totalUpcomingCount)}
            </span>
            <span className="truncate text-[11px] text-text-secondary">scheduled</span>
          </div>
          <span className="truncate text-[11px] text-text-muted">
            Next: {upcomingSummary.nextTimeLabel}
          </span>
        </div>
        <UpcomingBars values={upcomingSummary.dailyBars} />
      </Card>
    </section>
  );
}
