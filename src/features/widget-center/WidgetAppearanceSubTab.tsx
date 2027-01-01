import { useMemo, useState } from 'react';
import { ArrowUpRight, Eye, Palette, RotateCcw } from 'lucide-react';
import {
  getDisplayThemeName,
  useThemeStore,
} from '../../stores/themeStore.ts';
import { useWidgetCenterStore } from '../../stores/widgetCenterStore.ts';
import type {
  WidgetId,
  WidgetSize,
  WidgetVisualStyle,
} from '../../types/widgetCenter.ts';
import { cn } from '../../utils/cn.ts';
import { THEME_PRESETS } from '../theme-studio/themePresets.ts';
import {
  OrbitBarCardHeader,
  OrbitBarSelect,
  OrbitBarSlider,
} from '../settings/orbit-bar/OrbitBarControls.tsx';
import {
  buildWidgetCardBackdropStyle,
  buildWidgetSurfaceStyle,
  getWidgetCatalogItem,
  WIDGET_ACCENT_SWATCHES,
  WIDGET_CATALOG,
  WIDGET_SIZE_OPTIONS,
  WIDGET_TINT_SWATCHES,
  WIDGET_VISUAL_STYLE_OPTIONS,
} from './widgetCenterConfig.ts';
import { WidgetRenderer } from './WidgetRenderer.tsx';

export interface WidgetAppearanceSubTabProps {
  onOpenThemeStudio?: () => void;
}

const SAMPLE_OPTIONS = WIDGET_CATALOG.map((w) => ({
  value: w.id,
  label: w.title,
}));

const THEME_SWATCH_VARS = [
  { id: 'bg', label: 'Background', cssVar: 'var(--color-bg)' },
  { id: 'surface', label: 'Surface', cssVar: 'var(--color-surface)' },
  { id: 'accent', label: 'Primary accent', cssVar: 'var(--color-accent)' },
  { id: 'secondary', label: 'Secondary accent', cssVar: 'var(--color-accent-secondary)' },
  { id: 'text', label: 'Primary text', cssVar: 'var(--color-text-primary)' },
] as const;

export function WidgetAppearanceSubTab({
  onOpenThemeStudio,
}: WidgetAppearanceSubTabProps) {
  const config = useWidgetCenterStore((s) => s.config);
  const updateAppearance = useWidgetCenterStore((s) => s.updateAppearance);
  const resetSection = useWidgetCenterStore((s) => s.resetSection);

  const activeThemeId = useThemeStore((s) => s.activeThemeId);
  const customThemes = useThemeStore((s) => s.customThemes);
  const appReduceTransparency = useThemeStore((s) => s.reduceTransparency);

  const [sampleWidgetId, setSampleWidgetId] = useState<WidgetId>('clock-date');
  const sampleMeta = getWidgetCatalogItem(sampleWidgetId);
  const activeThemeName = getDisplayThemeName(activeThemeId, customThemes);

  const appearanceOptions = useMemo(() => {
    const base = [{ value: 'theme-studio', label: 'Theme Studio' }];
    for (const preset of THEME_PRESETS) {
      base.push({ value: preset.id, label: preset.name });
    }
    return base;
  }, []);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,1fr)]">
      {/* Left column: Global appearance */}
      <section className="flex flex-col gap-5 rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Palette size={16} strokeWidth={1.9} />}
          title="Global appearance"
          action={
            <button
              type="button"
              onClick={() => void resetSection('appearance')}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
              <span>Reset</span>
            </button>
          }
        />

        <p className="-mt-3 text-xs text-text-muted">
          Changes apply immediately, except to widgets with custom styles.
        </p>

        {/* Dropdown rows */}
        <div className="flex flex-col divide-y divide-border-subtle border-y border-border-subtle">
          <div className="py-3">
            <OrbitBarSelect
              id="widget-appearance-source"
              label="Appearance"
              value={config.appearance.appearanceSource}
              options={appearanceOptions}
              onChange={(appearanceSource) => void updateAppearance({ appearanceSource })}
            />
          </div>
          <div className="py-3">
            <OrbitBarSelect
              id="widget-visual-style"
              label="Visual style"
              value={config.appearance.visualStyle}
              options={WIDGET_VISUAL_STYLE_OPTIONS}
              onChange={(visualStyle) =>
                void updateAppearance({ visualStyle: visualStyle as WidgetVisualStyle })
              }
            />
          </div>
          <div className="py-3">
            <OrbitBarSelect
              id="widget-default-size"
              label="Widget size"
              value={config.appearance.widgetSize}
              options={WIDGET_SIZE_OPTIONS}
              onChange={(widgetSize) =>
                void updateAppearance({ widgetSize: widgetSize as WidgetSize })
              }
            />
          </div>
        </div>

        {/* 5 Sliders in 2-column grid */}
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          <OrbitBarSlider
            id="widget-global-opacity"
            label="Opacity"
            value={config.appearance.opacity}
            min={0}
            max={100}
            unit="%"
            onChange={(opacity) => void updateAppearance({ opacity })}
          />
          <OrbitBarSlider
            id="widget-global-glass"
            label="Glass transparency"
            value={config.appearance.glassTransparency}
            min={0}
            max={100}
            unit="%"
            onChange={(glassTransparency) => void updateAppearance({ glassTransparency })}
          />
          <OrbitBarSlider
            id="widget-global-bg-intensity"
            label="Background intensity"
            value={config.appearance.backgroundIntensity}
            min={0}
            max={100}
            unit="%"
            onChange={(backgroundIntensity) => void updateAppearance({ backgroundIntensity })}
          />
          <OrbitBarSlider
            id="widget-global-radius"
            label="Border radius"
            value={config.appearance.borderRadius}
            min={0}
            max={32}
            unit="px"
            onChange={(borderRadius) => void updateAppearance({ borderRadius })}
          />
          <OrbitBarSlider
            id="widget-global-shadow"
            label="Shadow intensity"
            value={config.appearance.shadowIntensity}
            min={0}
            max={100}
            unit="%"
            onChange={(shadowIntensity) => void updateAppearance({ shadowIntensity })}
          />
        </div>

        <p className="text-[11px] text-text-muted">
          Glass style uses a lightweight translucent matte surface without backdrop blur to preserve smooth performance on integrated graphics.
        </p>

        {/* Color swatches */}
        <div className="flex flex-col gap-3 border-t border-border-subtle pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium text-text-primary">Accent color</span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-text-muted">
                {config.appearance.accentColor ?? 'Default'}
              </span>
              <div role="group" aria-label="Accent color swatches" className="flex items-center gap-1.5">
                {WIDGET_ACCENT_SWATCHES.map((swatch) => {
                  const selected = config.appearance.accentColor === swatch.value;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      aria-label={`Accent ${swatch.label}`}
                      aria-pressed={selected}
                      title={swatch.label}
                      onClick={() => void updateAppearance({ accentColor: swatch.value })}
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
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium text-text-primary">Background tint</span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-text-muted">
                {config.appearance.backgroundTint ?? 'Default'}
              </span>
              <div role="group" aria-label="Background tint swatches" className="flex items-center gap-1.5">
                {WIDGET_TINT_SWATCHES.map((swatch) => {
                  const selected = config.appearance.backgroundTint === swatch.value;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      aria-label={`Background tint ${swatch.label}`}
                      aria-pressed={selected}
                      title={swatch.label}
                      onClick={() => void updateAppearance({ backgroundTint: swatch.value })}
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
      </section>

      {/* Right column: Sample preview + active theme */}
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye size={15} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-text-primary">Sample preview</h3>
            </div>
            <OrbitBarSelect
              id="widget-sample-select"
              label="Sample widget"
              compact
              value={sampleWidgetId}
              options={SAMPLE_OPTIONS}
              onChange={(id) => setSampleWidgetId(id as WidgetId)}
            />
          </div>

          <div
            style={buildWidgetCardBackdropStyle(sampleMeta)}
            className="flex min-h-[176px] items-center justify-center rounded-lg border border-border-subtle p-5"
          >
            <div
              style={buildWidgetSurfaceStyle(config.appearance, {
                behavior: config.behavior,
                appReduceTransparency,
              })}
              className="w-full max-w-[260px] p-3.5"
            >
              <WidgetRenderer
                widgetId={sampleWidgetId}
                behavior={config.behavior}
                interactive
                livePolling
              />
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-surface p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette size={15} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-text-primary">{activeThemeName}</h3>
            </div>
            {onOpenThemeStudio ? (
              <button
                type="button"
                onClick={onOpenThemeStudio}
                className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring"
              >
                <span>Theme Studio</span>
                <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-5 gap-2">
            {THEME_SWATCH_VARS.map((swatch) => (
              <div
                key={swatch.id}
                title={swatch.label}
                aria-label={swatch.label}
                style={{ backgroundColor: swatch.cssVar }}
                className="h-8 rounded-md border border-border-strong"
              />
            ))}
          </div>

          <p className="text-xs leading-relaxed text-text-muted">
            Widgets follow your applied theme unless you choose a different appearance.
          </p>
        </section>
      </div>
    </div>
  );
}
