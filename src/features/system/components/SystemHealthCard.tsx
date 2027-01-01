import {
  Clock,
  Cpu,
  HardDrive,
  HeartPulse,
  MemoryStick,
  Monitor,
  RefreshCw,
} from 'lucide-react';
import type { HealthStatus, SystemSnapshot } from '../../../types/system.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatLastUpdated,
  formatUptime,
  getHealthBadgeMeta,
  SYSTEM_METRIC_META,
} from '../systemHelpers.ts';

export interface SystemHealthCardProps {
  snapshot: SystemSnapshot;
  lastUpdatedAt: string | null;
}

interface HealthRowDef {
  id: string;
  label: string;
  icon: typeof Cpu;
  iconClass: string;
  status: HealthStatus | null;
}

export function SystemHealthCard({ snapshot, lastUpdatedAt }: SystemHealthCardProps) {
  const rows: HealthRowDef[] = [
    {
      id: 'cpu',
      label: 'CPU utilization',
      icon: Cpu,
      iconClass: SYSTEM_METRIC_META.cpu.textClass,
      status: snapshot.health.cpu,
    },
    {
      id: 'memory',
      label: 'Memory pressure',
      icon: MemoryStick,
      iconClass: SYSTEM_METRIC_META.memory.textClass,
      status: snapshot.health.memory,
    },
    {
      id: 'gpu',
      label: 'GPU utilization',
      icon: Monitor,
      iconClass: SYSTEM_METRIC_META.gpu.textClass,
      status: snapshot.health.gpu,
    },
    {
      id: 'storage',
      label: 'Storage capacity',
      icon: HardDrive,
      iconClass: SYSTEM_METRIC_META.disk.textClass,
      status: snapshot.health.storage,
    },
  ];

  return (
    <section
      aria-label="System Health"
      className="flex min-w-0 flex-col rounded-xl border border-border-subtle bg-surface p-5 shadow-card"
    >
      <div className="mb-3 flex items-center gap-2">
        <HeartPulse size={16} strokeWidth={1.9} className="text-ready" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-text-primary">System Health</h3>
      </div>

      <div className="flex flex-1 flex-col divide-y divide-border-subtle">
        {rows.map((row) => {
          const Icon = row.icon;
          const badge = getHealthBadgeMeta(row.status);
          return (
            <div
              key={row.id}
              className="flex items-center justify-between gap-3 py-3 text-xs"
            >
              <span className="flex min-w-0 items-center gap-2.5 text-text-secondary">
                <Icon
                  size={15}
                  strokeWidth={1.85}
                  className={cn('shrink-0', row.iconClass)}
                  aria-hidden="true"
                />
                <span className="truncate">{row.label}</span>
              </span>
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-pill border px-2.5 py-0.5 text-[11px] font-medium',
                  badge.toneClass,
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn('h-1.5 w-1.5 rounded-pill', badge.dotClass)}
                />
                <span>{badge.label}</span>
              </span>
            </div>
          );
        })}

        <div className="flex items-center justify-between gap-3 py-3 text-xs">
          <span className="flex min-w-0 items-center gap-2.5 text-text-secondary">
            <Clock
              size={15}
              strokeWidth={1.85}
              className="shrink-0 text-text-muted"
              aria-hidden="true"
            />
            <span className="truncate">System uptime</span>
          </span>
          <span className="shrink-0 font-semibold text-text-primary tabular-nums">
            {formatUptime(snapshot.uptimeSecs)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 pt-3 text-xs">
          <span className="flex min-w-0 items-center gap-2.5 text-text-secondary">
            <RefreshCw
              size={14}
              strokeWidth={1.85}
              className="shrink-0 text-text-muted"
              aria-hidden="true"
            />
            <span className="truncate">Last updated</span>
          </span>
          <span className="shrink-0 font-semibold text-text-primary tabular-nums">
            {formatLastUpdated(lastUpdatedAt ?? snapshot.sampledAt)}
          </span>
        </div>
      </div>
    </section>
  );
}
