import { useMemo, useState } from 'react';
import {
  AppWindow,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Search,
} from 'lucide-react';
import type {
  AppSortKey,
  RunningApplication,
  SortDirection,
} from '../../../types/system.ts';
import { cn } from '../../../utils/cn.ts';
import {
  filterAndSortApplications,
  formatMb,
  formatPercentPrecise,
} from '../systemHelpers.ts';

export interface ApplicationsTabProps {
  applications: readonly RunningApplication[];
  loading: boolean;
}

interface SortColumn {
  key: AppSortKey;
  label: string;
  align?: 'left' | 'right';
}

const SORT_COLUMNS: readonly SortColumn[] = [
  { key: 'appName', label: 'Application' },
  { key: 'processName', label: 'Process name' },
  { key: 'cpuPercent', label: 'CPU' },
  { key: 'memoryBytes', label: 'Memory' },
  { key: 'status', label: 'Status' },
];

const MAX_MEMORY_BAR_BYTES = 2 * 1024 * 1024 * 1024;

export function ApplicationsTab({ applications, loading }: ApplicationsTabProps) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<AppSortKey>('cpuPercent');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const rows = useMemo(
    () => filterAndSortApplications(applications, query, sortKey, sortDirection),
    [applications, query, sortKey, sortDirection],
  );

  function handleSort(nextKey: AppSortKey) {
    if (sortKey === nextKey) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(nextKey);
    setSortDirection(nextKey === 'cpuPercent' || nextKey === 'memoryBytes' ? 'desc' : 'asc');
  }

  return (
    <section
      aria-label="Running Applications"
      className="overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-2">
          <AppWindow size={16} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">Running Applications</h3>
        </div>

        <label className="relative flex w-full max-w-[260px] items-center">
          <Search
            size={14}
            strokeWidth={1.85}
            className="pointer-events-none absolute left-3 text-text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search apps or processes"
            aria-label="Search apps or processes"
            className="h-9 w-full rounded-lg border border-border-subtle bg-bg pl-9 pr-3 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
          />
        </label>
      </div>

      <div className="overflow-x-auto border-t border-border-subtle">
        <table className="w-full min-w-[640px] border-collapse text-left text-xs">
          <thead>
            <tr className="bg-bg/55 text-text-muted">
              {SORT_COLUMNS.map((col) => {
                const isActive = sortKey === col.key;
                const ariaSort = isActive
                  ? sortDirection === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none';
                const SortIcon = isActive
                  ? sortDirection === 'asc'
                    ? ArrowUp
                    : ArrowDown
                  : ArrowUpDown;
                return (
                  <th key={col.key} scope="col" aria-sort={ariaSort} className="px-5 py-3 font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-sm transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                        isActive ? 'text-accent font-semibold' : 'text-text-secondary',
                      )}
                    >
                      <span>{col.label}</span>
                      <SortIcon size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </th>
                );
              })}
              <th scope="col" className="w-10 px-3 py-3" aria-label="Details" />
            </tr>
          </thead>

          <tbody className="divide-y divide-border-subtle">
            {loading && applications.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center text-text-muted">
                  Loading running applications...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center">
                  <p className="text-sm font-medium text-text-primary">
                    {query.trim()
                      ? `No processes match "${query.trim()}".`
                      : 'No running applications reported.'}
                  </p>
                  <p className="mt-1 text-xs text-text-muted">
                    {query.trim()
                      ? 'Clear the search box to view all active processes.'
                      : 'Try refreshing or switching to Sample data.'}
                  </p>
                </td>
              </tr>
            ) : (
              rows.map((app) => {
                const isRunning = app.status === 'Running';
                const cpuWidth = Math.max(0, Math.min(100, app.cpuPercent * 4));
                const memWidth = Math.max(
                  2,
                  Math.min(100, (app.memoryBytes / MAX_MEMORY_BAR_BYTES) * 100),
                );
                return (
                  <tr
                    key={`${app.processName}-${app.appName}`}
                    className="transition-colors hover:bg-surface-hover/70"
                  >
                    <td className="px-5 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-accent-border bg-accent-soft text-[11px] font-bold text-accent uppercase"
                        >
                          {app.appName.slice(0, 1)}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-text-primary">
                            {app.appName}
                          </div>
                          {app.processCount > 1 ? (
                            <div className="text-[10px] text-text-muted tabular-nums">
                              {app.processCount} processes
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-3 text-text-muted">{app.processName}</td>

                    <td className="px-5 py-3">
                      <div className="flex w-20 flex-col gap-1">
                        <span className="font-semibold text-text-primary tabular-nums">
                          {formatPercentPrecise(app.cpuPercent)}
                        </span>
                        <span className="h-1 w-full overflow-hidden rounded-pill bg-bg">
                          <span
                            className="block h-full rounded-pill bg-accent"
                            style={{ width: `${cpuWidth}%` }}
                          />
                        </span>
                      </div>
                    </td>

                    <td className="px-5 py-3">
                      <div className="flex w-24 flex-col gap-1">
                        <span className="font-semibold text-text-primary tabular-nums">
                          {formatMb(app.memoryBytes)}
                        </span>
                        <span className="h-1 w-full overflow-hidden rounded-pill bg-bg">
                          <span
                            className="block h-full rounded-pill bg-accent-secondary"
                            style={{ width: `${memWidth}%` }}
                          />
                        </span>
                      </div>
                    </td>

                    <td className="px-5 py-3">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-0.5 text-[11px] font-medium',
                          isRunning
                            ? 'border-ready-border bg-ready-soft text-ready'
                            : 'border-border-subtle bg-surface-elevated text-text-muted',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'h-1.5 w-1.5 rounded-pill',
                            isRunning ? 'bg-ready' : 'bg-text-muted',
                          )}
                        />
                        <span>{app.status}</span>
                      </span>
                    </td>

                    <td className="px-3 py-3 text-right text-text-muted">
                      <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
