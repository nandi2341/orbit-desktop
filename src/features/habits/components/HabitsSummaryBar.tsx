import { CheckCircle2, Clock } from 'lucide-react';
import { Card } from '../../../components/ui/index.ts';
import type { HabitsSummary } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';

const RING_SIZE = 58;
const RING_STROKE = 4.5;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface HabitsSummaryBarProps {
  summary: HabitsSummary;
}

export function HabitsSummaryBar({ summary }: HabitsSummaryBarProps) {
  const pct = Math.max(0, Math.min(100, summary.todayPercent));
  const dashOffset = RING_CIRCUMFERENCE * (1 - pct / 100);

  return (
    <Card
      variant="default"
      padding="md"
      className="grid grid-cols-1 items-center gap-4 md:grid-cols-12"
    >
      {/* Today ring + fraction */}
      <div className="flex min-w-0 items-center gap-3.5 md:col-span-4 md:border-r md:border-border-subtle md:pr-4">
        <div
          className="relative flex shrink-0 items-center justify-center"
          style={{ width: RING_SIZE, height: RING_SIZE }}
        >
          <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            role="img"
            aria-label={`Today habits progress: ${pct} percent`}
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
              stroke="var(--color-status-ready)"
              strokeWidth={RING_STROKE}
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
            />
          </svg>
          <span className="pointer-events-none absolute text-xs font-bold text-text-primary tabular-nums">
            {pct}%
          </span>
        </div>

        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-text-primary">
            Today&apos;s habits
          </div>
          <div className="truncate text-xs text-text-secondary tabular-nums">
            {summary.todayCompleted} of {summary.todayTotal} completed
          </div>
        </div>
      </div>

      {/* Completed & Remaining */}
      <div className="flex items-center gap-6 md:col-span-4 md:justify-around md:border-r md:border-border-subtle md:px-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5">
            <CheckCircle2
              size={16}
              strokeWidth={1.9}
              className="shrink-0 text-ready"
              aria-hidden="true"
            />
            <span className="text-xl leading-none font-bold text-text-primary tabular-nums">
              {summary.todayCompleted}
            </span>
          </div>
          <span className="text-xs text-text-muted">Completed</span>
        </div>

        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5">
            <Clock
              size={16}
              strokeWidth={1.9}
              className="shrink-0 text-accent-secondary"
              aria-hidden="true"
            />
            <span className="text-xl leading-none font-bold text-text-primary tabular-nums">
              {summary.todayRemaining}
            </span>
          </div>
          <span className="text-xs text-text-muted">Remaining</span>
        </div>
      </div>

      {/* This week 7 horizontal segments */}
      <div className="flex min-w-0 flex-col gap-2 md:col-span-4 md:pl-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-text-primary">This week</span>
          <span className="font-semibold text-accent tabular-nums">
            {summary.weekPercent}%
          </span>
        </div>

        <div
          className="grid grid-cols-7 gap-1.5"
          role="list"
          aria-label="Weekly habit completion by day"
        >
          {summary.weekDays.map((day) => {
            const fillPct = day.isFuture ? 0 : Math.max(0, Math.min(100, day.percent));
            const titleText = day.isFuture
              ? `${day.label}: upcoming`
              : `${day.label}: ${day.completedCount}/${day.scheduledCount} completed (${day.percent}%)`;

            return (
              <div
                key={day.date}
                role="listitem"
                title={titleText}
                className="flex min-w-0 flex-col items-center gap-1.5"
              >
                <div className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-elevated">
                  {fillPct > 0 ? (
                    <div
                      className={cn(
                        'h-full rounded-pill transition-[width] duration-[var(--duration-base)]',
                        day.isToday ? 'bg-accent-secondary' : 'bg-accent',
                      )}
                      style={{ width: `${fillPct}%` }}
                    />
                  ) : null}
                </div>
                <span
                  className={cn(
                    'text-[10px]',
                    day.isToday ? 'font-semibold text-text-primary' : 'text-text-muted',
                  )}
                >
                  {day.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
