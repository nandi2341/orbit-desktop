import { useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import { Card } from '../../../components/ui/index.ts';
import { useTasksStore } from '../../../stores/tasksStore.ts';
import { computeTaskSummary } from '../../tasks/tasksHelpers.ts';
import { clampPercent, DASHBOARD_PREVIEW_SUMMARY } from '../dashboardPreviewData.ts';

interface SummaryMeterProps {
  label: string;
  valueLabel: string;
  percent: number;
  fillClassName: string;
}

function SummaryMeter({ label, valueLabel, percent, fillClassName }: SummaryMeterProps) {
  const safePercent = clampPercent(percent);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate text-text-secondary">{label}</span>
        <span className="shrink-0 font-semibold text-text-primary tabular-nums">{valueLabel}</span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-elevated"
        role="progressbar"
        aria-label={label}
        aria-valuenow={safePercent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-pill ${fillClassName}`}
          style={{ width: `${safePercent}%` }}
        />
      </div>
    </div>
  );
}

export function ProductivitySummaryBar() {
  const summary = DASHBOARD_PREVIEW_SUMMARY;
  const tasks = useTasksStore((state) => state.tasks);
  const taskSummary = useMemo(() => computeTaskSummary(tasks), [tasks]);

  return (
    <Card
      variant="default"
      padding="sm"
      className="flex flex-col gap-3 md:flex-row md:items-center md:gap-6"
    >
      <div className="flex shrink-0 items-center gap-2">
        <TrendingUp size={16} strokeWidth={1.9} className="shrink-0 text-accent" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-text-primary whitespace-nowrap">
          Productivity Summary
        </h3>
      </div>

      <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-5">
        <SummaryMeter
          label="Tasks completed"
          valueLabel={`${taskSummary.todayCompleted}/${taskSummary.todayTotal}`}
          percent={taskSummary.completionPercent}
          fillClassName="bg-accent"
        />
        <SummaryMeter
          label="Focus time"
          valueLabel={summary.focusTimeLabel}
          percent={summary.focusProgressPercent}
          fillClassName="bg-accent-secondary"
        />
        <SummaryMeter
          label="Habits"
          valueLabel={`${summary.habitsCompleted}/${summary.habitsTotal}`}
          percent={summary.habitsPercent}
          fillClassName="bg-ready"
        />
      </div>
    </Card>
  );
}
