import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useWidgetCenterStore } from '../../stores/widgetCenterStore.ts';
import { cn } from '../../utils/cn.ts';
import {
  buildWidgetCardBackdropStyle,
  getWidgetCatalogItem,
} from './widgetCenterConfig.ts';
import { WidgetRenderer } from './WidgetRenderer.tsx';

export function ActiveWidgetsSubTab() {
  const config = useWidgetCenterStore((s) => s.config);
  const moveWidgetOrder = useWidgetCenterStore((s) => s.moveWidgetOrder);
  const toggleWidgetVisible = useWidgetCenterStore((s) => s.toggleWidgetVisible);
  const setAllWidgetsVisible = useWidgetCenterStore((s) => s.setAllWidgetsVisible);
  const removeWidget = useWidgetCenterStore((s) => s.removeWidget);
  const openConfigureModal = useWidgetCenterStore((s) => s.openConfigureModal);
  const setActiveSubTab = useWidgetCenterStore((s) => s.setActiveSubTab);

  const hasAnyVisible = config.activeWidgets.some((w) => w.visible);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-text-secondary">
          Manage visibility and stacking order. The first widget sits on top.
        </p>

        {config.activeWidgets.length > 0 ? (
          <button
            type="button"
            onClick={() => void setAllWidgetsVisible(!hasAnyVisible)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            {hasAnyVisible ? (
              <>
                <EyeOff size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Hide all</span>
              </>
            ) : (
              <>
                <Eye size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Show all</span>
              </>
            )}
          </button>
        ) : null}
      </div>

      {config.activeWidgets.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border-subtle bg-surface px-6 py-12 text-center">
          <p className="text-sm font-medium text-text-primary">No active widgets</p>
          <p className="text-xs text-text-muted">
            Add widgets from the Widget Library to manage visibility and stacking order.
          </p>
          <button
            type="button"
            onClick={() => setActiveSubTab('library')}
            className="mt-2 rounded-md border border-accent-border bg-accent-soft px-3 py-1.5 text-xs font-medium text-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            Browse Widget Library
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {config.activeWidgets.map((placement, index) => {
            const meta = getWidgetCatalogItem(placement.id);
            const isFirst = index === 0;
            const isLast = index === config.activeWidgets.length - 1;
            return (
              <div
                key={placement.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border-subtle bg-surface px-4 py-3 transition-colors hover:border-border-strong"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      disabled={isFirst}
                      aria-label={`Move ${meta.title} up`}
                      onClick={() => void moveWidgetOrder(placement.id, 'up')}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border-subtle bg-bg text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-focus-ring"
                    >
                      <ArrowUp size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isLast}
                      aria-label={`Move ${meta.title} down`}
                      onClick={() => void moveWidgetOrder(placement.id, 'down')}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border-subtle bg-bg text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-focus-ring"
                    >
                      <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>

                  <div
                    style={buildWidgetCardBackdropStyle(meta)}
                    className="flex h-14 w-24 shrink-0 items-center justify-center rounded-lg border border-border-subtle p-1.5"
                  >
                    <WidgetRenderer
                      widgetId={placement.id}
                      behavior={config.behavior}
                      compact
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-text-primary">
                        {meta.title}
                      </span>
                      {placement.customStyle ? (
                        <span className="rounded-sm border border-border bg-bg px-1.5 py-0.5 text-[10px] font-medium text-text-muted">
                          Custom style
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                      {placement.visible ? (
                        <>
                          <span aria-hidden="true" className="h-2 w-2 rounded-pill bg-ready" />
                          <span className="font-medium text-ready">Active</span>
                        </>
                      ) : (
                        <>
                          <EyeOff size={12} strokeWidth={2} className="text-text-muted" aria-hidden="true" />
                          <span className="font-medium text-text-muted">Hidden</span>
                        </>
                      )}
                      <span className="text-text-muted">
                        · Layer {index + 1} · <span className="capitalize">{placement.size}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={placement.visible}
                    aria-label={`Toggle ${meta.title} visibility`}
                    onClick={() => void toggleWidgetVisible(placement.id)}
                    className={cn(
                      'relative inline-flex h-5 w-9 shrink-0 items-center rounded-pill border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      placement.visible
                        ? 'border-accent bg-accent'
                        : 'border-border-strong bg-surface-elevated',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-block h-3.5 w-3.5 rounded-pill transition-transform',
                        placement.visible
                          ? 'translate-x-[18px] bg-text-on-accent'
                          : 'translate-x-[2px] bg-text-primary',
                      )}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => openConfigureModal(placement.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-elevated px-3 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <SlidersHorizontal size={12} strokeWidth={2} aria-hidden="true" />
                    <span>Configure</span>
                  </button>

                  <button
                    type="button"
                    aria-label={`Remove ${meta.title}`}
                    title={`Remove ${meta.title}`}
                    onClick={() => void removeWidget(placement.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle text-text-muted hover:border-danger-border hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
