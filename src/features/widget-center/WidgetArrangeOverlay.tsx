import { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  GripHorizontal,
  Lock,
  Magnet,
  RotateCcw,
  Save,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useThemeStore } from '../../stores/themeStore.ts';
import { useWidgetCenterStore } from '../../stores/widgetCenterStore.ts';
import type { WidgetId } from '../../types/widgetCenter.ts';
import { cn } from '../../utils/cn.ts';
import {
  buildWidgetSurfaceStyle,
  getWidgetCatalogItem,
  getWidgetWidthPx,
} from './widgetCenterConfig.ts';
import { WidgetConfigureModal } from './WidgetConfigureModal.tsx';
import { getWidgetIcon, getWidgetToneTextClass } from './WidgetIcons.tsx';
import { WidgetRenderer } from './WidgetRenderer.tsx';

interface DragSession {
  widgetId: WidgetId;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  canvasWidth: number;
  canvasHeight: number;
  lastX: number;
  lastY: number;
}

export function WidgetArrangeOverlay() {
  const open = useWidgetCenterStore((s) => s.arrangeOverlayOpen);
  const closeOverlay = useWidgetCenterStore((s) => s.closeArrangeOverlay);
  const config = useWidgetCenterStore((s) => s.config);
  const updateWidgetPosition = useWidgetCenterStore((s) => s.updateWidgetPosition);
  const bringWidgetToFront = useWidgetCenterStore((s) => s.bringWidgetToFront);
  const toggleWidgetVisible = useWidgetCenterStore((s) => s.toggleWidgetVisible);
  const toggleShowWidgets = useWidgetCenterStore((s) => s.toggleShowWidgets);
  const restoreDefaultPositions = useWidgetCenterStore((s) => s.restoreDefaultPositions);
  const saveCurrentLayout = useWidgetCenterStore((s) => s.saveCurrentLayout);
  const configureWidgetId = useWidgetCenterStore((s) => s.configureWidgetId);
  const openConfigureModal = useWidgetCenterStore((s) => s.openConfigureModal);
  const closeConfigureModal = useWidgetCenterStore((s) => s.closeConfigureModal);
  const appReduceTransparency = useThemeStore((s) => s.reduceTransparency);

  const canvasRef = useRef<HTMLDivElement>(null);
  const doneBtnRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<Element | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const [draggingId, setDraggingId] = useState<WidgetId | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    triggerRef.current = document.activeElement;
    doneBtnRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (useWidgetCenterStore.getState().configureWidgetId !== null) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeOverlay();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (triggerRef.current instanceof HTMLElement) {
        triggerRef.current.focus();
      }
    };
  }, [open, closeOverlay]);

  useEffect(() => {
    if (!saveNotice) return;
    const id = window.setTimeout(() => setSaveNotice(null), 2200);
    return () => window.clearTimeout(id);
  }, [saveNotice]);

  if (!open) return null;

  const { behavior, activeWidgets } = config;
  // Index 0 sits on top; render reverse order so zIndex increases toward index 0.
  const visibleOrdered = [...activeWidgets]
    .map((placement, index) => ({ placement, zOrder: activeWidgets.length - index }))
    .filter(({ placement }) => placement.visible)
    .reverse();

  function handlePointerDown(
    event: React.PointerEvent<HTMLDivElement>,
    widgetId: WidgetId,
    x: number,
    y: number,
  ) {
    if (behavior.lockPosition) return;
    if ((event.target as HTMLElement).closest('button')) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    void bringWidgetToFront(widgetId);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      widgetId,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: x,
      originY: y,
      canvasWidth: rect.width,
      canvasHeight: rect.height,
      lastX: x,
      lastY: y,
    };
    setDraggingId(widgetId);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const dxPct = ((event.clientX - session.startClientX) / session.canvasWidth) * 100;
    const dyPct = ((event.clientY - session.startClientY) / session.canvasHeight) * 100;
    const nextX = session.originX + dxPct;
    const nextY = session.originY + dyPct;
    session.lastX = nextX;
    session.lastY = nextY;
    void updateWidgetPosition(session.widgetId, nextX, nextY, {
      persist: false,
      snap: behavior.snapToEdges,
    });
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDraggingId(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    void updateWidgetPosition(session.widgetId, session.lastX, session.lastY, {
      persist: true,
      snap: behavior.snapToEdges,
    });
  }

  async function handleSaveLayout() {
    await saveCurrentLayout();
    setSaveNotice('Layout saved');
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Arrange desktop widgets"
      className="fixed inset-0 z-[var(--z-modal)] flex flex-col bg-bg/95 text-text-primary"
    >
      {/* Top toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-surface px-5 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div>
            <h2 className="text-sm font-semibold text-text-primary">Desktop Preview &amp; Arrange</h2>
            <p className="text-[11px] text-text-muted">
              {behavior.lockPosition
                ? 'Positions are locked. Unlock in Behavior to drag widgets.'
                : 'Drag widgets to arrange positions. Click any widget to bring it to the front.'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 text-[11px]">
            {behavior.lockPosition ? (
              <span className="inline-flex items-center gap-1 rounded-sm border border-warning-border bg-warning-soft px-2 py-0.5 text-warning">
                <Lock size={11} strokeWidth={2} aria-hidden="true" />
                Locked
              </span>
            ) : null}
            {behavior.snapToEdges ? (
              <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-bg px-2 py-0.5 text-text-secondary">
                <Magnet size={11} strokeWidth={2} aria-hidden="true" />
                Snap on
              </span>
            ) : null}
            {saveNotice ? (
              <span role="status" className="rounded-sm border border-ready-border bg-ready-soft px-2 py-0.5 text-ready">
                {saveNotice}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void toggleShowWidgets()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-bg px-2.5 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            {behavior.showWidgets ? (
              <>
                <Eye size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Shown</span>
              </>
            ) : (
              <>
                <EyeOff size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Hidden</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void restoreDefaultPositions()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-bg px-2.5 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>Restore defaults</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveLayout()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-elevated px-3 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <Save size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>Save layout</span>
          </button>

          <button
            ref={doneBtnRef}
            type="button"
            onClick={closeOverlay}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3.5 text-xs font-semibold text-text-on-accent transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <X size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>Done</span>
          </button>
        </div>
      </header>

      {/* Interactive canvas */}
      <div
        ref={canvasRef}
        className="relative flex-1 overflow-hidden bg-gradient-to-br from-bg via-surface/35 to-bg"
      >
        {!behavior.showWidgets ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <EyeOff size={22} strokeWidth={1.8} className="text-text-muted" aria-hidden="true" />
            <p className="text-sm font-medium text-text-primary">All widgets are currently hidden</p>
            <p className="text-xs text-text-muted">
              Toggle Show widgets above to preview and arrange your desktop stack.
            </p>
          </div>
        ) : visibleOrdered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-sm font-medium text-text-primary">No visible widgets</p>
            <p className="text-xs text-text-muted">
              Add or enable widgets in Widget Library or Active Widgets.
            </p>
          </div>
        ) : (
          visibleOrdered.map(({ placement, zOrder }) => {
            const meta = getWidgetCatalogItem(placement.id);
            const Icon = getWidgetIcon(placement.id);
            const isDragging = draggingId === placement.id;
            const widthPx = getWidgetWidthPx(placement.size);

            return (
              <div
                key={placement.id}
                role="group"
                aria-label={`${meta.title} widget`}
                onPointerDown={(e) =>
                  handlePointerDown(e, placement.id, placement.x, placement.y)
                }
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{
                  ...buildWidgetSurfaceStyle(config.appearance, {
                    customStyle: placement.customStyle,
                    behavior,
                    appReduceTransparency,
                  }),
                  left: `${placement.x}%`,
                  top: `${placement.y}%`,
                  width: `min(${widthPx}px, calc(100% - 16px))`,
                  zIndex: isDragging ? 99 : zOrder,
                  touchAction: 'none',
                }}
                className={cn(
                  'absolute select-none overflow-hidden transition-shadow',
                  behavior.lockPosition ? 'cursor-default' : isDragging ? 'cursor-grabbing' : 'cursor-grab',
                )}
              >
                <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-1.5">
                  <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-text-secondary">
                    <GripHorizontal size={12} strokeWidth={2} className="shrink-0 text-text-muted" aria-hidden="true" />
                    <Icon
                      size={12}
                      strokeWidth={1.9}
                      className={cn('shrink-0', getWidgetToneTextClass(meta.toneToken))}
                      aria-hidden="true"
                    />
                    <span className="truncate text-text-primary">{meta.title}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Configure ${meta.title}`}
                      onClick={() => openConfigureModal(placement.id)}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                    >
                      <SlidersHorizontal size={11} strokeWidth={2} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Hide ${meta.title}`}
                      onClick={() => void toggleWidgetVisible(placement.id, false)}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                    >
                      <EyeOff size={11} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="p-3">
                  <WidgetRenderer
                    widgetId={placement.id}
                    behavior={behavior}
                    interactive
                    livePolling
                  />
                </div>
              </div>
            );
          })
        )}
      </div>

      <WidgetConfigureModal
        widgetId={configureWidgetId}
        onClose={closeConfigureModal}
      />
    </div>
  );
}
