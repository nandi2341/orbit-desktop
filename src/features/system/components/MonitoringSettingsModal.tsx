import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type {
  RefreshIntervalMs,
  SampleProfile,
  SystemDataSource,
} from '../../../types/system.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatLastUpdated,
  REFRESH_INTERVAL_OPTIONS,
  SAMPLE_PROFILE_OPTIONS,
} from '../systemHelpers.ts';

export interface MonitoringSettingsModalProps {
  open: boolean;
  autoRefresh: boolean;
  refreshIntervalMs: RefreshIntervalMs;
  dataSource: SystemDataSource;
  sampleProfile: SampleProfile;
  lastUpdatedAt: string | null;
  onClose: () => void;
  onChangeAutoRefresh: (enabled: boolean) => void;
  onChangeRefreshInterval: (intervalMs: RefreshIntervalMs) => void;
  onChangeDataSource: (source: SystemDataSource) => void;
  onChangeSampleProfile: (profile: SampleProfile) => void;
}

/**
 * Monitoring settings modal aligned with `design/reference/10-system-workspace/monitoring-setting.jpg`.
 * Uses a solid translucent scrim (zero `backdrop-filter: blur()`) with Escape dismissal and focus restore.
 */
export function MonitoringSettingsModal({
  open,
  autoRefresh,
  refreshIntervalMs,
  dataSource,
  sampleProfile,
  lastUpdatedAt,
  onClose,
  onChangeAutoRefresh,
  onChangeRefreshInterval,
  onChangeDataSource,
  onChangeSampleProfile,
}: MonitoringSettingsModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/80 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="monitoring-settings-title"
        className="flex w-full max-w-[440px] flex-col gap-4 rounded-xl border border-border-strong bg-surface p-6 shadow-elevated"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="monitoring-settings-title"
              className="text-base font-semibold text-text-primary"
            >
              Monitoring settings
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              {dataSource === 'sample'
                ? 'Sample mode simulates system readings locally. ORBIT does not read device sensors while sample data is active.'
                : 'Live mode reads CPU, memory, storage, and running applications from your Windows device via Rust sysinfo.'}
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close monitoring settings"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        {/* Settings rows */}
        <div className="flex flex-col divide-y divide-border-subtle">
          {/* Automatic refresh */}
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-text-primary">Automatic refresh</div>
              <div className="text-[11px] text-text-muted">
                Update readings at a fixed interval while this view is open.
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={autoRefresh}
              aria-label="Automatic refresh"
              onClick={() => onChangeAutoRefresh(!autoRefresh)}
              className={cn(
                'relative inline-flex h-6 w-11 shrink-0 items-center rounded-pill border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                autoRefresh
                  ? 'border-accent-border bg-accent'
                  : 'border-border-strong bg-bg',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'inline-block h-4 w-4 rounded-pill bg-text-primary transition-transform duration-150',
                  autoRefresh ? 'translate-x-5.5 bg-text-on-accent' : 'translate-x-1',
                )}
              />
            </button>
          </div>

          {/* Refresh interval */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <span className="text-xs font-semibold text-text-primary">Refresh interval</span>
            <div
              role="group"
              aria-label="Refresh interval"
              className="inline-flex items-center rounded-md border border-border-subtle bg-bg p-0.5"
            >
              {REFRESH_INTERVAL_OPTIONS.map((opt) => {
                const active = refreshIntervalMs === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeRefreshInterval(opt.value)}
                    className={cn(
                      'rounded-sm px-2.5 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                      active
                        ? 'bg-accent-soft text-accent'
                        : 'text-text-muted hover:text-text-primary',
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Data source */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <span className="text-xs font-semibold text-text-primary">Data source</span>
            <div
              role="group"
              aria-label="Monitoring data source"
              className="inline-flex items-center rounded-md border border-border-subtle bg-bg p-0.5"
            >
              <button
                type="button"
                aria-pressed={dataSource === 'live'}
                onClick={() => onChangeDataSource('live')}
                className={cn(
                  'rounded-sm px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  dataSource === 'live'
                    ? 'bg-accent-soft text-accent'
                    : 'text-text-muted hover:text-text-primary',
                )}
              >
                Live data
              </button>
              <button
                type="button"
                aria-pressed={dataSource === 'sample'}
                onClick={() => onChangeDataSource('sample')}
                className={cn(
                  'rounded-sm px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  dataSource === 'sample'
                    ? 'bg-accent-soft text-accent'
                    : 'text-text-muted hover:text-text-primary',
                )}
              >
                Sample data
              </button>
            </div>
          </div>

          {/* Sample data profile */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <label
              htmlFor="monitoring-sample-profile"
              className="text-xs font-semibold text-text-primary"
            >
              Sample data
            </label>
            <select
              id="monitoring-sample-profile"
              value={sampleProfile}
              onChange={(event) =>
                onChangeSampleProfile(event.target.value as SampleProfile)
              }
              disabled={dataSource !== 'sample'}
              className="h-9 min-w-[152px] rounded-md border border-border-subtle bg-bg px-3 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring disabled:opacity-50"
            >
              {SAMPLE_PROFILE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-4">
          <span className="text-[11px] text-text-muted tabular-nums">
            Last updated {formatLastUpdated(lastUpdatedAt)}
          </span>
          <Button type="button" variant="primary" size="sm" onClick={onClose} className="px-5">
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
