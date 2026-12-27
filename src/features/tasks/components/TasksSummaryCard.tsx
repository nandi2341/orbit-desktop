import { AlertTriangle, CheckCircle2, Clock, ListTodo, Plus } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type { TaskSummaryStats } from '../tasksHelpers.ts';

interface TasksSummaryCardProps {
  summary: TaskSummaryStats;
  onAddTask: () => void;
}

const RING_SIZE = 54;
const RING_STROKE = 4.5;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function TasksSummaryCard({ summary, onAddTask }: TasksSummaryCardProps) {
  const clampedPercent = Math.max(0, Math.min(100, summary.completionPercent));
  const dashOffset = RING_CIRCUMFERENCE - (clampedPercent / 100) * RING_CIRCUMFERENCE;

  return (
    <section
      aria-label="Today's task summary"
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border-subtle bg-surface px-5 py-3.5 shadow-card"
    >
      {/* Left progress ring + heading */}
      <div className="flex min-w-[200px] items-center gap-3.5">
        <div
          className="relative inline-flex shrink-0 items-center justify-center"
          style={{ width: RING_SIZE, height: RING_SIZE }}
          role="img"
          aria-label={`${clampedPercent}% of today's tasks completed`}
        >
          <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            className="-rotate-90"
            aria-hidden="true"
          >
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke="var(--color-surface-elevated)"
              strokeWidth={RING_STROKE}
            />
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              className="transition-[stroke-dashoffset] duration-[var(--duration-base)] ease-[var(--ease-standard)]"
            />
          </svg>
          <span className="absolute text-[12px] font-semibold text-text-primary tabular-nums">
            {clampedPercent}%
          </span>
        </div>

        <div className="min-w-0">
          <h3 className="text-[15px] leading-tight font-semibold text-text-primary">
            Today&apos;s Tasks
          </h3>
          <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
            {summary.todayCompleted} of {summary.todayTotal} completed
          </p>
        </div>
      </div>

      {/* KPI columns */}
      <div className="grid flex-1 grid-cols-2 items-center gap-y-3 sm:flex sm:flex-wrap sm:justify-center sm:gap-0">
        <SummaryStat
          icon={<ListTodo size={15} strokeWidth={1.85} className="text-accent" aria-hidden="true" />}
          value={summary.todayTotal}
          label="Total tasks"
        />
        <SummaryStat
          icon={
            <Clock size={15} strokeWidth={1.85} className="text-accent-secondary" aria-hidden="true" />
          }
          value={summary.todayRemaining}
          label="Remaining"
          withDivider
        />
        <SummaryStat
          icon={<CheckCircle2 size={15} strokeWidth={1.85} className="text-ready" aria-hidden="true" />}
          value={summary.todayCompleted}
          label="Completed"
          withDivider
        />
        <SummaryStat
          icon={<AlertTriangle size={15} strokeWidth={1.85} className="text-danger" aria-hidden="true" />}
          value={summary.overdueCount}
          label="Overdue"
          withDivider
        />
      </div>

      {/* Primary Add Task CTA */}
      <Button
        variant="primary"
        size="md"
        onClick={onAddTask}
        className="h-9 shrink-0 px-4 text-[13px] font-semibold"
      >
        <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
        <span>Add task</span>
      </Button>
    </section>
  );
}

interface SummaryStatProps {
  icon: React.ReactNode;
  value: number;
  label: string;
  withDivider?: boolean;
}

function SummaryStat({ icon, value, label, withDivider }: SummaryStatProps) {
  return (
    <div
      className={
        withDivider
          ? 'flex min-w-[96px] flex-col gap-0.5 px-4 sm:border-l sm:border-border-subtle lg:px-6'
          : 'flex min-w-[96px] flex-col gap-0.5 px-4 lg:px-6'
      }
    >
      <div className="flex items-center gap-1.5">
        {icon}
        <span className="text-[17px] leading-none font-bold text-text-primary tabular-nums">
          {value}
        </span>
      </div>
      <span className="text-[11px] text-text-muted">{label}</span>
    </div>
  );
}
