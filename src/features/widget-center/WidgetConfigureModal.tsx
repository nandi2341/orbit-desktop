import { useEffect, useRef } from 'react';
import { RotateCcw, Trash2, X } from 'lucide-react';
import { Button } from '../../components/ui/index.ts';
import { useWidgetCenterStore } from '../../stores/widgetCenterStore.ts';
import type {
  WidgetId,
  WidgetSize,
  WidgetStyleOverride,
  WidgetVisualStyle,
} from '../../types/widgetCenter.ts';
import { cn } from '../../utils/cn.ts';
import { OrbitBarSlider } from '../settings/orbit-bar/OrbitBarControls.tsx';
import {
  buildWidgetCardBackdropStyle,
  buildWidgetSurfaceStyle,
  createEmptyStyleOverride,
  getWidgetCatalogItem,
  WIDGET_ACCENT_SWATCHES,
  WIDGET_SIZE_OPTIONS,
  WIDGET_TINT_SWATCHES,
  WIDGET_VISUAL_STYLE_OPTIONS,
} from './widgetCenterConfig.ts';
import { getWidgetIcon, getWidgetToneTextClass } from './WidgetIcons.tsx';
import { WidgetRenderer } from './WidgetRenderer.tsx';
import { WidgetToggleRow } from './WidgetToggleRow.tsx';

export interface WidgetConfigureModalProps {
  widgetId: WidgetId | null;
  onClose: () => void;
}

export function WidgetConfigureModal({ widgetId, onClose }: WidgetConfigureModalProps) {
  const config = useWidgetCenterStore((s) => s.config);
  const updateWidgetConfig = useWidgetCenterStore((s) => s.updateWidgetConfig);
  const resetWidgetStyle = useWidgetCenterStore((s) => s.resetWidgetStyle);
  const removeWidget = useWidgetCenterStore((s) => s.removeWidget);
  const triggerRef = useRef<Element | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!widgetId) return;
    triggerRef.current = document.activeElement;
    closeBtnRef.current?.focus();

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
      if (triggerRef.current instanceof HTMLElement) {
        triggerRef.current.focus();
      }
    };
  }, [widgetId, onClose]);

  if (!widgetId) return null;
  const placement = config.activeWidgets.find((w) => w.id === widgetId);
  if (!placement) return null;

  const meta = getWidgetCatalogItem(widgetId);
  const Icon = getWidgetIcon(widgetId);
  const hasCustomStyle = placement.customStyle !== null;
  const override = placement.customStyle ?? createEmptyStyleOverride();

  function patchStyle(patch: Partial<WidgetStyleOverride>) {
    const next: WidgetStyleOverride = {
      ...(placement?.customStyle ?? createEmptyStyleOverride()),
      ...patch,
    };
    void updateWidgetConfig(widgetId!, { customStyle: next });
  }

  return (
    <div
      role="presentation"
      onClick={onClose}
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/85 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="widget-configure-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-[540px] flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-[var(--shadow-elevated)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <Icon
              size={18}
              strokeWidth={1.9}
              className={cn('shrink-0', getWidgetToneTextClass(meta.toneToken))}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h3
                id="widget-configure-title"
                className="truncate text-base font-semibold text-text-primary"
              >
                Configure {meta.title}
              </h3>
              <p className="truncate text-xs text-text-muted">{meta.description}</p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close configure dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-subtle text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
          {/* Live preview */}
          <div
            style={buildWidgetCardBackdropStyle(meta)}
            className="flex items-center justify-center rounded-lg border border-border-subtle p-5"
          >
            <div
              style={buildWidgetSurfaceStyle(config.appearance, {
                customStyle: placement.customStyle,
                behavior: config.behavior,
              })}
              className="w-full max-w-[272px] p-3.5"
            >
              <WidgetRenderer
                widgetId={widgetId}
                behavior={config.behavior}
                interactive={false}
              />
            </div>
          </div>

          {/* Size & visibility */}
          <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-bg/50 p-4">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-text-primary">Widget size</span>
              <div role="group" aria-label="Widget size" className="grid grid-cols-3 gap-1.5">
                {WIDGET_SIZE_OPTIONS.map((opt) => {
                  const active = placement.size === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        void updateWidgetConfig(widgetId, { size: opt.value as WidgetSize })
                      }
                      className={cn(
                        'rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                        active
                          ? 'border-accent-border bg-accent-soft text-text-primary'
                          : 'border-border-subtle bg-surface text-text-secondary hover:text-text-primary',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-border-subtle pt-3">
              <WidgetToggleRow
                id={`widget-config-visible-${widgetId}`}
                label="Visible on desktop"
                description="Show or hide this widget without removing it from your active stack."
                checked={placement.visible}
                onChange={(visible) => void updateWidgetConfig(widgetId, { visible })}
              />
            </div>
          </div>

          {/* Custom style override */}
          <div className="flex flex-col gap-4 rounded-lg border border-border-subtle bg-bg/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-text-primary">Custom style override</h4>
                <p className="text-xs text-text-muted">
                  {hasCustomStyle
                    ? 'This widget uses custom appearance values.'
                    : 'Following global Appearance settings.'}
                </p>
              </div>
              {hasCustomStyle ? (
                <button
                  type="button"
                  onClick={() => void resetWidgetStyle(widgetId)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-accent hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                >
                  <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
                  <span>Reset to global</span>
                </button>
              ) : null}
            </div>

            <div role="group" aria-label="Override visual style" className="grid grid-cols-3 gap-1.5">
              {WIDGET_VISUAL_STYLE_OPTIONS.map((opt) => {
                const effective = override.visualStyle ?? config.appearance.visualStyle;
                const active = effective === opt.value && override.visualStyle !== null;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patchStyle({ visualStyle: opt.value as WidgetVisualStyle })}
                    className={cn(
                      'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                      active
                        ? 'border-accent-border bg-accent-soft text-text-primary'
                        : 'border-border-subtle bg-surface text-text-secondary hover:text-text-primary',
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <OrbitBarSlider
                id={`widget-override-opacity-${widgetId}`}
                label="Opacity"
                value={override.opacity ?? config.appearance.opacity}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => patchStyle({ opacity: v })}
              />
              <OrbitBarSlider
                id={`widget-override-glass-${widgetId}`}
                label="Glass transparency"
                value={override.glassTransparency ?? config.appearance.glassTransparency}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => patchStyle({ glassTransparency: v })}
              />
              <OrbitBarSlider
                id={`widget-override-radius-${widgetId}`}
                label="Border radius"
                value={override.borderRadius ?? config.appearance.borderRadius}
                min={0}
                max={32}
                unit="px"
                onChange={(v) => patchStyle({ borderRadius: v })}
              />
              <OrbitBarSlider
                id={`widget-override-shadow-${widgetId}`}
                label="Shadow intensity"
                value={override.shadowIntensity ?? config.appearance.shadowIntensity}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => patchStyle({ shadowIntensity: v })}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-border-subtle pt-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-text-secondary">Accent color</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {WIDGET_ACCENT_SWATCHES.map((swatch) => {
                    const selected = override.accentColor === swatch.value;
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        aria-label={`Accent ${swatch.label}`}
                        aria-pressed={selected}
                        title={swatch.label}
                        onClick={() => patchStyle({ accentColor: swatch.value })}
                        style={swatch.value ? { backgroundColor: swatch.value } : undefined}
                        className={cn(
                          'h-6 w-6 rounded-sm border transition-transform focus-visible:outline-2 focus-visible:outline-focus-ring',
                          swatch.value === null && 'bg-accent',
                          selected ? 'border-text-primary scale-105' : 'border-border-strong',
                        )}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-text-secondary">Background tint</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {WIDGET_TINT_SWATCHES.map((swatch) => {
                    const selected = override.backgroundTint === swatch.value;
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        aria-label={`Tint ${swatch.label}`}
                        aria-pressed={selected}
                        title={swatch.label}
                        onClick={() => patchStyle({ backgroundTint: swatch.value })}
                        style={swatch.value ? { backgroundColor: swatch.value } : undefined}
                        className={cn(
                          'h-6 w-6 rounded-sm border transition-transform focus-visible:outline-2 focus-visible:outline-focus-ring',
                          swatch.value === null && 'bg-surface',
                          selected ? 'border-text-primary scale-105' : 'border-border-strong',
                        )}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle px-5 py-3.5">
          <button
            type="button"
            onClick={() => void removeWidget(widgetId)}
            className="inline-flex items-center gap-1.5 rounded-md border border-danger-border bg-danger-soft px-3 py-1.5 text-xs font-medium text-danger hover:opacity-90 focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>Remove from stack</span>
          </button>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
