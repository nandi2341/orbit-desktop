import { useMemo, useState } from 'react';
import {
  ChevronDown,
  EyeOff,
  Info,
  LayoutGrid,
  List,
  Plus,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useThemeStore } from '../../stores/themeStore.ts';
import { useWidgetCenterStore } from '../../stores/widgetCenterStore.ts';
import type {
  WidgetLibraryFilter,
  WidgetLibraryViewMode,
  WidgetPresenceStatus,
} from '../../types/widgetCenter.ts';
import { cn } from '../../utils/cn.ts';
import {
  buildWidgetCardBackdropStyle,
  buildWidgetSurfaceStyle,
  getWidgetPresenceStatus,
  WIDGET_CATALOG,
} from './widgetCenterConfig.ts';
import { getWidgetIcon, getWidgetToneTextClass } from './WidgetIcons.tsx';
import { WidgetRenderer } from './WidgetRenderer.tsx';

const FILTER_OPTIONS: readonly { value: WidgetLibraryFilter; label: string }[] = [
  { value: 'all', label: 'All widgets' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'hidden', label: 'Hidden' },
];

function StatusBadge({ status }: { status: WidgetPresenceStatus }) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ready">
        <span aria-hidden="true" className="h-2 w-2 rounded-pill bg-ready" />
        <span>Active</span>
      </span>
    );
  }
  if (status === 'hidden') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
        <EyeOff size={12} strokeWidth={2} aria-hidden="true" />
        <span>Hidden</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
      <span aria-hidden="true" className="h-2 w-2 rounded-pill bg-text-muted" />
      <span>Inactive</span>
    </span>
  );
}

export function WidgetLibrarySubTab() {
  const config = useWidgetCenterStore((s) => s.config);
  const addWidget = useWidgetCenterStore((s) => s.addWidget);
  const openConfigureModal = useWidgetCenterStore((s) => s.openConfigureModal);
  const appReduceTransparency = useThemeStore((s) => s.reduceTransparency);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<WidgetLibraryFilter>('all');
  const [viewMode, setViewMode] = useState<WidgetLibraryViewMode>('grid');

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return WIDGET_CATALOG.map((item) => ({
      item,
      status: getWidgetPresenceStatus(config, item.id),
      placement: config.activeWidgets.find((w) => w.id === item.id) ?? null,
    })).filter(({ item, status }) => {
      if (filter !== 'all' && status !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [config, query, filter]);

  return (
    <div className="flex flex-col gap-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <div className="relative flex min-w-[200px] max-w-[300px] flex-1 items-center">
            <Search
              size={14}
              strokeWidth={1.9}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 text-text-muted"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search widgets..."
              aria-label="Search widgets"
              className="h-9 w-full rounded-md border border-border bg-surface pl-9 pr-3 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-focus-ring"
            />
          </div>

          <div className="relative inline-flex items-center">
            <select
              aria-label="Filter widgets by status"
              value={filter}
              onChange={(e) => setFilter(e.target.value as WidgetLibraryFilter)}
              className="h-9 min-w-[132px] appearance-none rounded-md border border-border bg-surface pl-3 pr-8 text-xs font-medium text-text-primary hover:border-border-strong focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              {FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown
              size={14}
              strokeWidth={2}
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 text-text-muted"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-1.5 text-xs text-text-muted sm:inline-flex">
            <Info size={13} strokeWidth={1.85} aria-hidden="true" />
            <span>Live store previews</span>
          </span>

          <div
            role="group"
            aria-label="Library view mode"
            className="inline-flex items-center rounded-md border border-border bg-surface p-0.5"
          >
            <button
              type="button"
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              className={cn(
                'inline-flex h-7 w-7 items-center justify-center rounded-sm transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                viewMode === 'grid'
                  ? 'bg-surface-elevated text-text-primary'
                  : 'text-text-muted hover:text-text-primary',
              )}
            >
              <LayoutGrid size={14} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={cn(
                'inline-flex h-7 w-7 items-center justify-center rounded-sm transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                viewMode === 'list'
                  ? 'bg-surface-elevated text-text-primary'
                  : 'text-text-muted hover:text-text-primary',
              )}
            >
              <List size={14} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty state */}
      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border-subtle bg-surface px-6 py-12 text-center">
          <p className="text-sm font-medium text-text-primary">No widgets match your filter</p>
          <p className="text-xs text-text-muted">
            Try clearing your search query or switching back to All widgets.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setFilter('all');
            }}
            className="mt-2 rounded-md border border-border bg-bg px-3 py-1.5 text-xs font-medium text-accent hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            Clear filters
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map(({ item, status, placement }) => {
            const Icon = getWidgetIcon(item.id);
            const isAdded = placement !== null;
            return (
              <article
                key={item.id}
                className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface transition-colors hover:border-border-strong"
              >
                <div
                  style={buildWidgetCardBackdropStyle(item)}
                  className="flex min-h-[146px] items-center justify-center border-b border-border-subtle p-4"
                >
                  <div
                    style={buildWidgetSurfaceStyle(config.appearance, {
                      customStyle: placement?.customStyle,
                      behavior: config.behavior,
                      appReduceTransparency,
                    })}
                    className="w-full max-w-[236px] p-3"
                  >
                    <WidgetRenderer
                      widgetId={item.id}
                      behavior={config.behavior}
                      interactive={false}
                    />
                  </div>
                </div>

                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <Icon
                        size={15}
                        strokeWidth={1.9}
                        className={cn('shrink-0', getWidgetToneTextClass(item.toneToken))}
                        aria-hidden="true"
                      />
                      <h4 className="truncate text-sm font-semibold text-text-primary">
                        {item.title}
                      </h4>
                    </div>
                    <p className="text-xs leading-relaxed text-text-secondary">
                      {item.description}
                    </p>
                  </div>

                  <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                    <StatusBadge status={status} />
                    {isAdded ? (
                      <button
                        type="button"
                        onClick={() => openConfigureModal(item.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-elevated px-3 text-xs font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                      >
                        <SlidersHorizontal size={12} strokeWidth={2} aria-hidden="true" />
                        <span>Configure</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void addWidget(item.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-accent-border bg-accent-soft px-3 text-xs font-medium text-accent transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-focus-ring"
                      >
                        <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                        <span>Add widget</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {items.map(({ item, status, placement }) => {
            const Icon = getWidgetIcon(item.id);
            const isAdded = placement !== null;
            return (
              <article
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border-subtle bg-surface px-4 py-3 transition-colors hover:border-border-strong"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <div
                    style={buildWidgetCardBackdropStyle(item)}
                    className="hidden h-12 w-20 shrink-0 items-center justify-center rounded-lg border border-border-subtle p-1.5 sm:flex"
                  >
                    <WidgetRenderer
                      widgetId={item.id}
                      behavior={config.behavior}
                      compact
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Icon
                        size={14}
                        strokeWidth={1.9}
                        className={cn('shrink-0', getWidgetToneTextClass(item.toneToken))}
                        aria-hidden="true"
                      />
                      <h4 className="truncate text-sm font-semibold text-text-primary">
                        {item.title}
                      </h4>
                    </div>
                    <p className="truncate text-xs text-text-secondary">{item.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <StatusBadge status={status} />
                  {isAdded ? (
                    <button
                      type="button"
                      onClick={() => openConfigureModal(item.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-elevated px-3 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                    >
                      <SlidersHorizontal size={12} strokeWidth={2} aria-hidden="true" />
                      <span>Configure</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void addWidget(item.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-accent-border bg-accent-soft px-3 text-xs font-medium text-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-focus-ring"
                    >
                      <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                      <span>Add widget</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
