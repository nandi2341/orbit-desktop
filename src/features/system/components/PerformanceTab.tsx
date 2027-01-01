import { useMemo } from 'react';
import { LineChart } from 'lucide-react';
import type {
  MetricSample,
  SystemMetricKey,
  SystemRangeKey,
} from '../../../types/system.ts';
import { cn } from '../../../utils/cn.ts';
import {
  computeMetricSummary,
  formatPercent,
  getRangeMeta,
  SYSTEM_METRIC_META,
} from '../systemHelpers.ts';
import { PerformanceMonitorCard } from './PerformanceMonitorCard.tsx';

const METRIC_ROWS: readonly SystemMetricKey[] = ['cpu', 'memory', 'gpu', 'disk'];

export interface PerformanceTabProps {
  history: readonly MetricSample[];
  selectedMetric: SystemMetricKey;
  selectedRange: SystemRangeKey;
  gpuAvailable: boolean;
  onSelectMetric: (metric: SystemMetricKey) => void;
  onSelectRange: (range: SystemRangeKey) => void;
}

export function PerformanceTab({
  history,
  selectedMetric,
  selectedRange,
  gpuAvailable,
  onSelectMetric,
  onSelectRange,
}: PerformanceTabProps) {
  const rangeMeta = getRangeMeta(selectedRange);

  const comparisons = useMemo(
    () =>
      METRIC_ROWS.map((metric) => ({
        metric,
        meta: SYSTEM_METRIC_META[metric],
        summary: computeMetricSummary(history, metric, selectedRange),
      })),
    [history, selectedRange],
  );

  return (
    <div className="flex flex-col gap-4">
      <PerformanceMonitorCard
        history={history}
        selectedMetric={selectedMetric}
        selectedRange={selectedRange}
        onSelectMetric={onSelectMetric}
        onSelectRange={onSelectRange}
        gpuAvailable={gpuAvailable}
        heightClass="h-64"
      />

      <section
        aria-label="Resource comparison"
        className="overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <div className="flex items-center gap-2">
            <LineChart size={16} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-text-primary">Resource comparison</h3>
          </div>
          <span className="text-xs text-text-muted">{rangeMeta.caption}</span>
        </div>

        <div className="overflow-x-auto border-t border-border-subtle">
          <table className="w-full min-w-[480px] border-collapse text-left text-xs">
            <thead>
              <tr className="bg-bg/50 text-text-muted">
                <th className="px-5 py-3 font-medium">Utilization</th>
                <th className="px-5 py-3 font-medium">Current</th>
                <th className="px-5 py-3 font-medium">Average</th>
                <th className="px-5 py-3 font-medium">Peak</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {comparisons.map(({ metric, meta, summary }) => {
                const isSelected = metric === selectedMetric;
                return (
                  <tr
                    key={metric}
                    className={cn(
                      'transition-colors hover:bg-surface-hover',
                      isSelected && 'bg-surface-active/60',
                    )}
                  >
                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => onSelectMetric(metric)}
                        aria-pressed={isSelected}
                        className={cn(
                          'inline-flex items-center gap-2 rounded-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                          isSelected ? meta.textClass : 'text-text-primary',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn('h-2 w-2 rounded-pill', meta.dotClass)}
                        />
                        <span>{meta.label}</span>
                      </button>
                    </td>
                    <td className="px-5 py-3.5 font-medium text-text-secondary tabular-nums">
                      {formatPercent(summary.current)}
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-text-primary tabular-nums">
                      {formatPercent(summary.average)}
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-text-primary tabular-nums">
                      {formatPercent(summary.peak)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
