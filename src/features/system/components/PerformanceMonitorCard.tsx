import { useId, useMemo } from 'react';
import { Activity } from 'lucide-react';
import type {
  MetricSample,
  SystemMetricKey,
  SystemRangeKey,
} from '../../../types/system.ts';
import { cn } from '../../../utils/cn.ts';
import {
  computeMetricSummary,
  filterHistoryByRange,
  formatPercent,
  getRangeMeta,
  SYSTEM_METRIC_META,
  SYSTEM_RANGE_OPTIONS,
} from '../systemHelpers.ts';

const METRIC_ORDER: readonly SystemMetricKey[] = ['cpu', 'memory', 'gpu', 'disk'];
const Y_TICKS = [100, 75, 50, 25, 0] as const;

export interface PerformanceMonitorCardProps {
  history: readonly MetricSample[];
  selectedMetric: SystemMetricKey;
  selectedRange: SystemRangeKey;
  onSelectMetric: (metric: SystemMetricKey) => void;
  onSelectRange: (range: SystemRangeKey) => void;
  gpuAvailable: boolean;
  heightClass?: string;
}

export function PerformanceMonitorCard({
  history,
  selectedMetric,
  selectedRange,
  onSelectMetric,
  onSelectRange,
  gpuAvailable,
  heightClass = 'h-56',
}: PerformanceMonitorCardProps) {
  const gradId = useId().replace(/:/g, '');
  const meta = SYSTEM_METRIC_META[selectedMetric];
  const rangeMeta = getRangeMeta(selectedRange);

  const summary = useMemo(
    () => computeMetricSummary(history, selectedMetric, selectedRange),
    [history, selectedMetric, selectedRange],
  );

  const chartData = useMemo(() => {
    const windowed = filterHistoryByRange(history, selectedRange);
    const refEnd =
      windowed.length > 0 ? windowed[windowed.length - 1].timestampMs : Date.now();
    const startMs = refEnd - rangeMeta.durationMs;

    const points: { x: number; y: number; value: number }[] = [];
    for (const sample of windowed) {
      const value = sample[selectedMetric];
      if (value === null || !Number.isFinite(value)) continue;
      const clamped = Math.max(0, Math.min(100, value));
      const xRatio = (sample.timestampMs - startMs) / Math.max(1, rangeMeta.durationMs);
      const x = Math.max(0, Math.min(100, xRatio * 100));
      const y = 100 - clamped;
      points.push({ x, y, value: clamped });
    }
    return points;
  }, [history, selectedMetric, selectedRange, rangeMeta.durationMs]);

  const svgWidth = 640;
  const svgHeight = 200;
  const padTop = 8;
  const padBottom = 8;
  const plotHeight = svgHeight - padTop - padBottom;

  const { linePath, areaPath, lastPoint } = useMemo(() => {
    if (chartData.length === 0) {
      return { linePath: '', areaPath: '', lastPoint: null };
    }
    const scaled = chartData.map((pt) => ({
      x: (pt.x / 100) * svgWidth,
      y: padTop + (pt.y / 100) * plotHeight,
    }));
    const single = scaled.length === 1;
    const pts = single
      ? [{ x: 0, y: scaled[0].y }, { x: svgWidth, y: scaled[0].y }]
      : scaled;
    const path = `M ${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')}`;
    const firstX = pts[0].x.toFixed(1);
    const endX = pts[pts.length - 1].x.toFixed(1);
    const bottomY = (padTop + plotHeight).toFixed(1);
    return {
      linePath: path,
      areaPath: `${path} L ${endX},${bottomY} L ${firstX},${bottomY} Z`,
      lastPoint: pts[pts.length - 1],
    };
  }, [chartData, plotHeight]);

  const showGpuUnavailable = selectedMetric === 'gpu' && !gpuAvailable && chartData.length === 0;

  return (
    <section
      aria-label="Performance Monitor"
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5 shadow-card"
    >
      {/* Header + time range selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Activity size={16} strokeWidth={1.9} className={meta.textClass} aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">Performance Monitor</h3>
        </div>

        <div
          role="group"
          aria-label="Time range"
          className="inline-flex items-center rounded-md border border-border-subtle bg-bg p-0.5"
        >
          {SYSTEM_RANGE_OPTIONS.map((opt) => {
            const active = selectedRange === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectRange(opt.id)}
                className={cn(
                  'rounded-sm px-2.5 py-1 text-xs font-medium tabular-nums transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  active
                    ? 'bg-surface-elevated text-text-primary'
                    : 'text-text-muted hover:text-text-primary',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Series switcher pills */}
      <div role="group" aria-label="Performance metric" className="flex flex-wrap items-center gap-2">
        {METRIC_ORDER.map((metric) => {
          const itemMeta = SYSTEM_METRIC_META[metric];
          const active = selectedMetric === metric;
          return (
            <button
              key={metric}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectMetric(metric)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                active
                  ? 'border-border-strong bg-surface-elevated text-text-primary'
                  : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <span
                aria-hidden="true"
                className={cn('h-2 w-2 rounded-pill', itemMeta.dotClass)}
              />
              <span>{itemMeta.label}</span>
            </button>
          );
        })}
      </div>

      {/* Chart area */}
      <div className="flex gap-3">
        <div
          aria-hidden="true"
          className={cn(
            'flex shrink-0 flex-col justify-between py-1 text-right text-[11px] text-text-muted tabular-nums',
            heightClass,
          )}
        >
          {Y_TICKS.map((tick) => (
            <span key={tick}>{tick}%</span>
          ))}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className={cn('relative w-full', heightClass)}>
            {showGpuUnavailable ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-border-subtle bg-bg/50 px-4 text-center text-xs text-text-muted">
                GPU utilization telemetry is unavailable from the current driver or runtime.
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                preserveAspectRatio="none"
                className="h-full w-full overflow-visible"
                role="img"
                aria-label={`${meta.label} utilization over ${rangeMeta.caption}`}
              >
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={meta.strokeVar} stopOpacity="0.28" />
                    <stop offset="100%" stopColor={meta.strokeVar} stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {Y_TICKS.map((tick) => {
                  const y = padTop + ((100 - tick) / 100) * plotHeight;
                  return (
                    <line
                      key={tick}
                      x1="0"
                      y1={y}
                      x2={svgWidth}
                      y2={y}
                      stroke="var(--color-border-subtle)"
                      strokeDasharray={tick === 0 ? undefined : '4 4'}
                      strokeWidth="1"
                    />
                  );
                })}

                {areaPath ? <path d={areaPath} fill={`url(#${gradId})`} /> : null}
                {linePath ? (
                  <path
                    d={linePath}
                    fill="none"
                    stroke={meta.strokeVar}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}
                {lastPoint ? (
                  <circle
                    cx={lastPoint.x}
                    cy={lastPoint.y}
                    r="4"
                    fill={meta.strokeVar}
                    stroke="var(--color-surface)"
                    strokeWidth="2"
                  />
                ) : null}
              </svg>
            )}
          </div>

          <div
            aria-hidden="true"
            className="flex items-center justify-between text-[11px] text-text-muted tabular-nums"
          >
            {rangeMeta.ticks.map((tick) => (
              <span key={tick}>{tick}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Summary footer */}
      <div className="grid grid-cols-3 divide-x divide-border-subtle border-t border-border-subtle pt-3.5 text-center">
        <div className="flex flex-col gap-0.5 px-2">
          <span className="text-[11px] text-text-muted">Current</span>
          <span className={cn('text-lg font-bold tabular-nums', meta.textClass)}>
            {formatPercent(summary.current)}
          </span>
        </div>
        <div className="flex flex-col gap-0.5 px-2">
          <span className="text-[11px] text-text-muted">Average</span>
          <span className="text-lg font-bold text-text-primary tabular-nums">
            {formatPercent(summary.average)}
          </span>
        </div>
        <div className="flex flex-col gap-0.5 px-2">
          <span className="text-[11px] text-text-muted">Peak</span>
          <span className="text-lg font-bold text-text-primary tabular-nums">
            {formatPercent(summary.peak)}
          </span>
        </div>
      </div>
    </section>
  );
}
