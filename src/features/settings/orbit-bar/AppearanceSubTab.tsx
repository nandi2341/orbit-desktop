import {
  ArrowUpRight,
  Layers,
  Monitor,
  Palette,
  PanelTop,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import {
  normalizeHexInput,
  ORBIT_BAR_ACCENT_SWATCHES,
  ORBIT_BAR_DEFAULT_ACCENT_PICKER_HEX,
  ORBIT_BAR_DEFAULT_TINT_PICKER_HEX,
  ORBIT_BAR_LIMITS,
} from '../../orbit-bar/orbitBarConfig.ts';
import { THEME_PRESETS } from '../../theme-studio/themePresets.ts';
import { ThemeToggleSwitch } from '../../theme-studio/components/ThemeToggleSwitch.tsx';
import type { CustomThemeRecord } from '../../../types/theme.ts';
import type { OrbitBarAppearanceConfig, OrbitBarSize } from '../../../types/orbitBar.ts';
import { cn } from '../../../utils/cn.ts';
import {
  OrbitBarCardHeader,
  OrbitBarSelect,
  OrbitBarSlider,
} from './OrbitBarControls.tsx';

export interface AppearanceSubTabProps {
  appearance: OrbitBarAppearanceConfig;
  customThemes: readonly CustomThemeRecord[];
  onChange: (patch: Partial<OrbitBarAppearanceConfig>) => void;
  onOpenThemeStudio: () => void;
}

const SIZE_OPTIONS: readonly {
  id: OrbitBarSize;
  label: string;
  pillWidth: string;
}[] = [
  { id: 'compact', label: 'Compact', pillWidth: 'w-7' },
  { id: 'default', label: 'Default', pillWidth: 'w-11' },
  { id: 'expanded', label: 'Expanded', pillWidth: 'w-14' },
  { id: 'custom', label: 'Custom', pillWidth: '' },
];

export function AppearanceSubTab({
  appearance,
  customThemes,
  onChange,
  onOpenThemeStudio,
}: AppearanceSubTabProps) {
  const themeOptions = [
    { value: 'follow-app', label: 'Follow app' },
    ...THEME_PRESETS.map((preset) => ({ value: preset.id, label: preset.name })),
    ...customThemes.map((custom) => ({ value: custom.id, label: custom.name })),
  ];

  const activeAccent = appearance.accentColor
    ? normalizeHexInput(appearance.accentColor)
    : null;
  const activeTint = appearance.backgroundTint
    ? normalizeHexInput(appearance.backgroundTint)
    : null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Bar size */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<PanelTop size={16} strokeWidth={1.85} />}
          title="Bar size"
        />

        <div
          role="radiogroup"
          aria-label="Bar size"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          {SIZE_OPTIONS.map((opt) => {
            const isSelected = appearance.barSize === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => onChange({ barSize: opt.id })}
                className={cn(
                  'flex flex-col items-center justify-center gap-2 rounded-lg border px-2 py-3 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                  isSelected
                    ? 'border-accent bg-accent-soft text-text-primary'
                    : 'border-border-subtle bg-bg text-text-secondary hover:border-border-strong hover:text-text-primary',
                )}
              >
                {opt.id === 'custom' ? (
                  <SlidersHorizontal
                    size={16}
                    strokeWidth={1.85}
                    className={isSelected ? 'text-accent' : 'text-text-muted'}
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex h-4 items-center justify-center gap-1 rounded-pill border px-1.5',
                      opt.pillWidth,
                      isSelected
                        ? 'border-accent-border bg-surface-elevated'
                        : 'border-border-strong bg-surface',
                    )}
                  >
                    <span className="h-1 w-1 rounded-pill bg-current opacity-80" />
                    <span className="h-1 w-1 rounded-pill bg-current opacity-60" />
                    <span className="h-1 w-1 rounded-pill bg-current opacity-40" />
                  </span>
                )}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Theme & accent */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Palette size={16} strokeWidth={1.85} />}
          title="Theme & accent"
          action={
            <button
              type="button"
              onClick={onOpenThemeStudio}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <span>Theme Studio</span>
              <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          }
        />

        <div className="flex flex-col gap-4">
          <OrbitBarSelect
            id="orbit-bar-theme-select"
            label="Theme"
            value={appearance.themeOverride}
            options={themeOptions}
            leadingIcon={<Monitor size={13} strokeWidth={1.85} />}
            onChange={(value) => onChange({ themeOverride: value })}
          />

          <div className="border-t border-border-subtle pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-medium text-text-primary">Accent color</span>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={activeAccent === null}
                  onClick={() => onChange({ accentColor: null })}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-pill border px-2.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    activeAccent === null
                      ? 'border-accent bg-accent-soft text-text-primary'
                      : 'border-border-subtle bg-bg text-text-secondary hover:border-border-strong hover:text-text-primary',
                  )}
                >
                  <span className="h-2.5 w-2.5 rounded-pill bg-accent" aria-hidden="true" />
                  <span>Theme</span>
                </button>

                {ORBIT_BAR_ACCENT_SWATCHES.map((swatch) => {
                  const isSelected = activeAccent === swatch.hex.toUpperCase();
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      aria-label={`Accent ${swatch.label}`}
                      aria-pressed={isSelected}
                      title={swatch.label}
                      onClick={() => onChange({ accentColor: swatch.hex })}
                      className={cn(
                        'h-6 w-6 rounded-pill border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                        isSelected ? 'border-text-primary' : 'border-transparent',
                      )}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}

                <label
                  className="relative inline-flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-pill border border-accent-border bg-bg text-text-primary transition-colors hover:bg-surface-hover focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus-ring"
                  title="Pick custom accent color"
                >
                  <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
                  <input
                    type="color"
                    value={activeAccent ?? ORBIT_BAR_DEFAULT_ACCENT_PICKER_HEX}
                    onChange={(event) => onChange({ accentColor: event.target.value.toUpperCase() })}
                    aria-label="Custom Orbit Bar accent color"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Glass appearance (translucent matte surfaces without backdrop-filter: blur) */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Layers size={16} strokeWidth={1.85} />}
          title="Glass appearance"
        />

        <div className="flex flex-col gap-4">
          <OrbitBarSlider
            id="orbit-bar-transparency"
            label="Transparency"
            value={appearance.transparency}
            min={ORBIT_BAR_LIMITS.transparency.min}
            max={ORBIT_BAR_LIMITS.transparency.max}
            unit="%"
            onChange={(transparency) => onChange({ transparency })}
          />
          <OrbitBarSlider
            id="orbit-bar-glass-intensity"
            label="Glass intensity"
            value={appearance.glassIntensity}
            min={ORBIT_BAR_LIMITS.glassIntensity.min}
            max={ORBIT_BAR_LIMITS.glassIntensity.max}
            unit="%"
            onChange={(glassIntensity) => onChange({ glassIntensity })}
          />
          <OrbitBarSlider
            id="orbit-bar-blur-intensity"
            label="Blur intensity"
            value={appearance.blurIntensity}
            min={ORBIT_BAR_LIMITS.blurIntensity.min}
            max={ORBIT_BAR_LIMITS.blurIntensity.max}
            unit="px"
            onChange={(blurIntensity) => onChange({ blurIntensity })}
          />
          <OrbitBarSlider
            id="orbit-bar-border-radius"
            label="Border radius"
            value={appearance.borderRadius}
            min={ORBIT_BAR_LIMITS.borderRadius.min}
            max={ORBIT_BAR_LIMITS.borderRadius.max}
            unit="px"
            onChange={(borderRadius) => onChange({ borderRadius })}
          />
          <OrbitBarSlider
            id="orbit-bar-shadow-intensity"
            label="Shadow intensity"
            value={appearance.shadowIntensity}
            min={ORBIT_BAR_LIMITS.shadowIntensity.min}
            max={ORBIT_BAR_LIMITS.shadowIntensity.max}
            unit="%"
            onChange={(shadowIntensity) => onChange({ shadowIntensity })}
          />

          <p className="text-[11px] leading-relaxed text-text-muted">
            Surface softness uses translucent matte layering and shadow depth without CSS blur for smooth WebView2 performance.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
            <span className="text-sm font-medium text-text-primary">Background tint</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={activeTint === null}
                onClick={() => onChange({ backgroundTint: null })}
                className={cn(
                  'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                  activeTint === null
                    ? 'border-accent bg-accent-soft text-text-primary'
                    : 'border-border-subtle bg-bg text-text-muted hover:text-text-primary',
                )}
              >
                Theme
              </button>
              <label
                className="relative inline-flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-pill border border-accent-border bg-bg text-text-primary transition-colors hover:bg-surface-hover focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus-ring"
                title={activeTint ? `Tint: ${activeTint}` : 'Pick custom background tint'}
              >
                {activeTint ? (
                  <span
                    className="h-4 w-4 rounded-pill border border-border-strong"
                    style={{ backgroundColor: activeTint }}
                    aria-hidden="true"
                  />
                ) : (
                  <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
                )}
                <input
                  type="color"
                  value={activeTint ?? ORBIT_BAR_DEFAULT_TINT_PICKER_HEX}
                  onChange={(event) => onChange({ backgroundTint: event.target.value.toUpperCase() })}
                  aria-label="Custom background tint color"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
            </div>
          </div>

          <div className="border-t border-border-subtle pt-4">
            <ThemeToggleSwitch
              id="orbit-bar-show-border"
              label="Show border"
              checked={appearance.showBorder}
              onChange={(showBorder) => onChange({ showBorder })}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
