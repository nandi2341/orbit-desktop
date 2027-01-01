import { useId } from 'react';
import { ArrowUpRight, Cpu, HardDrive, MemoryStick, Monitor } from 'lucide-react';
import type { MetricSample, SystemMetricKey, SystemSnapshot } from '../../../types/system.ts';
import { cn } from '../../../utils/cn.ts';
import { formatGb, formatPercent, SYSTEM_METRIC_META } from '../systemHelpers.ts';

interface SparklineProps {
  values: readonly number[];
  strokeVar: string;
  label: string;
}

function MiniSparkline({ values, strokeVar, label }: SparklineProps) {
  const gradId = useId().replace(/:/g, '');
  const width = 96;
  const height = 34;

  if (values.length < 2) {
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-9 w-24 shrink-0"
        aria-label={label}
        role="img"
      >
        <line
          x1="0"
          y1={height - 4}
          x2={width}
          y2={height - 4}
          stroke={strokeVar}
          strokeOpacity="0.35"
          strokeWidth="1.5"
          strokeDasharray="3 3"
        />
      </svg>
    );
  }

  const pts = values.slice(-24);
  const stepX = width / Math.max(1, pts.length - 1);
  const coords = pts.map((v, i) => {
    const clamped = Math.max(0, Math.min(100, v));
    const x = i * stepX;
    const y = height - 3 - (clamped / 100) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-9 w-24 shrink-0 overflow-visible"
      aria-label={label}
      role="img"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeVar} stopOpacity="0.32" />
          <stop offset="100%" stopColor={strokeVar} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeVar}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface SystemKpiCardsProps {
  snapshot: SystemSnapshot;
  history: readonly MetricSample[];
  onInspectMetric: (metric: SystemMetricKey) => void;
  onOpenStorage: () => void;
}

interface KpiCardDef {
  key: SystemMetricKey;
  title: string;
  icon: typeof Cpu;
  percent: number | null;
  primaryLine: string;
  secondaryLine: string;
  values: number[];
  actionLabel: string;
  onAction: () => void;
}

export function SystemKpiCards({
  snapshot,
  history,
  onInspectMetric,
  onOpenStorage,
}: SystemKpiCardsProps) {
  const cpuValues = history.map((s) => s.cpu);
  const memValues = history.map((s) => s.memory);
  const gpuValues = history
    .map((s) => s.gpu)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const diskValues = history.map((s) => s.disk);

  const primaryVol = snapshot.storage.volumes[0] ?? null;
  const cpuFreqText =
    snapshot.cpu.frequencyGhz !== null
      ? `${snapshot.cpu.frequencyGhz.toFixed(2)} GHz`
      : 'Clock N/A';
  const cpuCoresText =
    snapshot.cpu.cores !== null
      ? `${snapshot.cpu.cores} cores / ${snapshot.cpu.threads} threads`
      : `${snapshot.cpu.threads} threads`;

  const gpuPrimary = snapshot.gpu.model ?? 'Graphics unavailable';
  const gpuSecondary = snapshot.gpu.available
    ? snapshot.gpu.dedicatedBytes && snapshot.gpu.sharedBytes
      ? `${formatGb(snapshot.gpu.dedicatedBytes)} dedicated · ${formatGb(snapshot.gpu.sharedBytes)} shared`
      : snapshot.gpu.dedicatedBytes
        ? `${formatGb(snapshot.gpu.dedicatedBytes)} dedicated memory`
        : 'Live telemetry limited on this driver'
    : 'No GPU telemetry sensor reported';

  const storagePrimary = primaryVol
    ? `${formatGb(primaryVol.usedBytes)} of ${formatGb(primaryVol.totalBytes)} used`
    : `${formatGb(snapshot.storage.usedBytes)} of ${formatGb(snapshot.storage.totalBytes)} used`;
  const storageSecondary = primaryVol
    ? `${primaryVol.name} · ${formatGb(primaryVol.availableBytes)} free`
    : `${formatGb(snapshot.storage.availableBytes)} free`;

  const cards: KpiCardDef[] = [
    {
      key: 'cpu',
      title: 'CPU',
      icon: Cpu,
      percent: snapshot.cpu.usagePercent,
      primaryLine: snapshot.cpu.model,
      secondaryLine: `${cpuFreqText} · ${cpuCoresText}`,
      values: cpuValues,
      actionLabel: 'Inspect CPU performance',
      onAction: () => onInspectMetric('cpu'),
    },
    {
      key: 'memory',
      title: 'Memory',
      icon: MemoryStick,
      percent: snapshot.memory.usagePercent,
      primaryLine: `${formatGb(snapshot.memory.usedBytes)} of ${formatGb(snapshot.memory.totalBytes)} used`,
      secondaryLine: `${formatGb(snapshot.memory.availableBytes)} available`,
      values: memValues,
      actionLabel: 'Inspect memory performance',
      onAction: () => onInspectMetric('memory'),
    },
    {
      key: 'gpu',
      title: 'GPU',
      icon: Monitor,
      percent: snapshot.gpu.available ? snapshot.gpu.usagePercent : null,
      primaryLine: gpuPrimary,
      secondaryLine: gpuSecondary,
      values: gpuValues,
      actionLabel: 'Inspect GPU performance',
      onAction: () => onInspectMetric('gpu'),
    },
    {
      key: 'disk',
      title: 'Storage',
      icon: HardDrive,
      percent: primaryVol ? primaryVol.usagePercent : snapshot.storage.usagePercent,
      primaryLine: storagePrimary,
      secondaryLine: storageSecondary,
      values: diskValues,
      actionLabel: 'Open storage overview',
      onAction: onOpenStorage,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => {
        const meta = SYSTEM_METRIC_META[card.key];
        const Icon = card.icon;
        const barWidth = card.percent !== null ? Math.max(0, Math.min(100, card.percent)) : 0;

        return (
          <div
            key={card.key}
            className="flex min-w-0 flex-col gap-3 rounded-xl border border-border-subtle bg-surface p-4 shadow-card"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={cn(
                    'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border',
                    meta.softBgClass,
                    meta.borderClass,
                    meta.textClass,
                  )}
                >
                  <Icon size={16} strokeWidth={1.85} aria-hidden="true" />
                </span>
                <span className="truncate text-sm font-semibold text-text-primary">
                  {card.title}
                </span>
              </div>

              <button
                type="button"
                onClick={card.onAction}
                aria-label={card.actionLabel}
                title={card.actionLabel}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
              >
                <ArrowUpRight size={15} strokeWidth={1.85} aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-end justify-between gap-3">
              <div className="text-[30px] leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums">
                {formatPercent(card.percent)}
              </div>
              <MiniSparkline
                values={card.values}
                strokeVar={meta.strokeVar}
                label={`${card.title} usage trend`}
              />
            </div>

            <div
              className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-elevated"
              role="progressbar"
              aria-label={`${card.title} utilization`}
              aria-valuenow={card.percent !== null ? Math.round(card.percent) : undefined}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={cn('h-full rounded-pill transition-[width] duration-200', meta.barClass)}
                style={{ width: `${barWidth}%` }}
              />
            </div>

            <div className="flex min-w-0 flex-col gap-0.5 text-xs">
              <span className="truncate font-medium text-text-primary">{card.primaryLine}</span>
              <span className="truncate text-[11px] text-text-muted">{card.secondaryLine}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
