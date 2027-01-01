import { ChevronRight, HardDrive } from 'lucide-react';
import type { StorageSnapshot } from '../../../types/system.ts';
import { formatGb, formatPercent } from '../systemHelpers.ts';

export interface StorageTabProps {
  storage: StorageSnapshot;
}

export function StorageTab({ storage }: StorageTabProps) {
  const volumes = storage.volumes;
  const volumeLabel = volumes.length === 1 ? '1 volume' : `${volumes.length} volumes`;

  return (
    <section
      aria-label="Storage Overview"
      className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5 shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HardDrive size={16} strokeWidth={1.9} className="text-ready" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">Storage Overview</h3>
        </div>
        <span className="text-xs text-text-muted">{volumeLabel}</span>
      </div>

      {volumes.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border-subtle bg-bg/50 px-6 py-10 text-center">
          <p className="text-sm font-medium text-text-primary">No storage volumes detected.</p>
          <p className="mt-1 text-xs text-text-muted">
            Click Refresh in the toolbar to re-query mounted drives.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {volumes.map((vol) => {
            const barWidth = Math.max(0, Math.min(100, vol.usagePercent));
            return (
              <div
                key={`${vol.mountPoint}-${vol.name}`}
                className="flex items-center gap-4 rounded-lg border border-border-subtle bg-surface-elevated/45 p-4"
              >
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ready-border bg-ready-soft text-ready">
                  <HardDrive size={18} strokeWidth={1.85} aria-hidden="true" />
                </span>

                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-sm font-semibold text-text-primary">
                      {vol.name}
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-text-primary tabular-nums">
                      {formatPercent(vol.usagePercent)} used
                    </span>
                  </div>

                  <div
                    className="h-2 w-full overflow-hidden rounded-pill bg-bg"
                    role="progressbar"
                    aria-label={`${vol.name} storage usage`}
                    aria-valuenow={Math.round(barWidth)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-pill bg-ready transition-[width] duration-200"
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                    <span className="tabular-nums">
                      {formatGb(vol.usedBytes)} of {formatGb(vol.totalBytes)} used ·{' '}
                      {formatGb(vol.availableBytes)} available
                    </span>
                    <span>{vol.diskKind}</span>
                  </div>
                </div>

                <ChevronRight
                  size={16}
                  strokeWidth={1.8}
                  className="hidden shrink-0 text-text-muted sm:block"
                  aria-hidden="true"
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
