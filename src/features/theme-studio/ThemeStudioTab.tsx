import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  FolderHeart,
  Layers,
  Monitor,
  Moon,
  Pipette,
  Plus,
  RotateCcw,
  Save,
  Sun,
} from 'lucide-react';
import { Button } from '../../components/ui/index.ts';
import {
  getDisplayThemeName,
  resolveEffectiveMode,
  resolvePresetForSelection,
  useThemeStore,
} from '../../stores/themeStore.ts';
import type { AppearanceThemeMode, ThemeTokenOverrides } from '../../types/theme.ts';
import { cn } from '../../utils/cn.ts';
import { AccessibilityAccordion } from './components/AccessibilityAccordion.tsx';
import { AdvancedColorsAccordion } from './components/AdvancedColorsAccordion.tsx';
import { MyThemesModal } from './components/MyThemesModal.tsx';
import { PresetThumbnail } from './components/PresetThumbnail.tsx';
import { SaveCustomThemeModal } from './components/SaveCustomThemeModal.tsx';
import { ThemeLivePreview } from './components/ThemeLivePreview.tsx';
import { evaluateThemeContrast, normalizeHex } from './contrast.ts';
import {
  CURATED_ACCENT_SWATCHES,
  resolveThemeTokens,
  THEME_PRESETS,
} from './themePresets.ts';

const MODE_OPTIONS: readonly {
  id: AppearanceThemeMode;
  label: string;
  icon: typeof Moon;
}[] = [
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'system', label: 'System', icon: Monitor },
];

/**
 * Phase 9 Theme Studio tab matching `theme-studio.jpg` and `advanced-theme-stuido.jpg`.
 */
export function ThemeStudioTab() {
  const customThemes = useThemeStore((s) => s.customThemes);
  const mountainBackdrop = useThemeStore((s) => s.mountainBackdrop);
  const reduceTransparency = useThemeStore((s) => s.reduceTransparency);
  const reduceMotion = useThemeStore((s) => s.reduceMotion);

  const draftThemeMode = useThemeStore((s) => s.draftThemeMode);
  const draftActiveThemeId = useThemeStore((s) => s.draftActiveThemeId);
  const draftAccentColorOverride = useThemeStore((s) => s.draftAccentColorOverride);
  const draftTokenOverrides = useThemeStore((s) => s.draftTokenOverrides);
  const isDirty = useThemeStore((s) => s.isDirty);
  const saving = useThemeStore((s) => s.saving);
  const error = useThemeStore((s) => s.error);

  const setDraftThemeMode = useThemeStore((s) => s.setDraftThemeMode);
  const selectDraftPreset = useThemeStore((s) => s.selectDraftPreset);
  const selectDraftCustomTheme = useThemeStore((s) => s.selectDraftCustomTheme);
  const setDraftAccentColor = useThemeStore((s) => s.setDraftAccentColor);
  const setDraftTokenOverride = useThemeStore((s) => s.setDraftTokenOverride);
  const resetDraftTokenOverride = useThemeStore((s) => s.resetDraftTokenOverride);
  const restoreDraftDefaultColors = useThemeStore((s) => s.restoreDraftDefaultColors);
  const resetDraft = useThemeStore((s) => s.resetDraft);
  const applyDraft = useThemeStore((s) => s.applyDraft);
  const setReduceTransparency = useThemeStore((s) => s.setReduceTransparency);
  const setReduceMotion = useThemeStore((s) => s.setReduceMotion);
  const saveCustomTheme = useThemeStore((s) => s.saveCustomTheme);
  const deleteCustomTheme = useThemeStore((s) => s.deleteCustomTheme);
  const clearError = useThemeStore((s) => s.clearError);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [accessibilityOpen, setAccessibilityOpen] = useState(false);
  const [myThemesOpen, setMyThemesOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [justApplied, setJustApplied] = useState(false);

  const draftPreset = useMemo(
    () => resolvePresetForSelection(draftThemeMode, draftActiveThemeId, customThemes),
    [draftThemeMode, draftActiveThemeId, customThemes],
  );
  const effectiveDraftMode = useMemo(
    () => resolveEffectiveMode(draftThemeMode, draftActiveThemeId, customThemes),
    [draftThemeMode, draftActiveThemeId, customThemes],
  );
  const activeCustomTheme = useMemo(
    () => customThemes.find((t) => t.id === draftActiveThemeId) ?? null,
    [customThemes, draftActiveThemeId],
  );

  const mergedDraftOverrides: ThemeTokenOverrides = useMemo(
    () =>
      activeCustomTheme
        ? { ...activeCustomTheme.tokenOverrides, ...draftTokenOverrides }
        : draftTokenOverrides,
    [activeCustomTheme, draftTokenOverrides],
  );

  const effectiveAccentOverride =
    draftAccentColorOverride ?? activeCustomTheme?.accentColor ?? null;

  const resolvedDraftTokens = useMemo(
    () =>
      resolveThemeTokens(
        { ...draftPreset, baseMode: effectiveDraftMode },
        effectiveAccentOverride,
        mergedDraftOverrides,
        { reduceTransparency },
      ),
    [draftPreset, effectiveDraftMode, effectiveAccentOverride, mergedDraftOverrides, reduceTransparency],
  );

  const contrastSummary = useMemo(
    () => evaluateThemeContrast(resolvedDraftTokens),
    [resolvedDraftTokens],
  );

  const draftThemeName = getDisplayThemeName(draftActiveThemeId, customThemes);
  const currentAccentHex = normalizeHex(resolvedDraftTokens['--color-accent']) ?? '#91B6FF';
  const hasAnyOverride =
    draftAccentColorOverride !== null || Object.keys(draftTokenOverrides).length > 0;

  async function handleApply() {
    try {
      await applyDraft();
      setJustApplied(true);
      window.setTimeout(() => setJustApplied(false), 1800);
    } catch {
      // Error surfaced via store banner.
    }
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-5 pb-4">
      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle size={15} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{error}</span>
          </span>
          <button
            type="button"
            onClick={clearError}
            className="shrink-0 text-xs font-medium underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Main 2-column Studio layout */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,430px)]">
        {/* Left column: Mode, Presets, Accent, Advanced */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Theme Mode */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-5 py-4">
            <div className="flex items-center gap-2.5">
              <Sun size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-text-primary">Theme mode</h3>
            </div>

            <div
              role="radiogroup"
              aria-label="Theme mode"
              className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg p-1"
            >
              {MODE_OPTIONS.map((option) => {
                const Icon = option.icon;
                const isActive = draftThemeMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    onClick={() => setDraftThemeMode(option.id)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isActive
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <Icon size={13} strokeWidth={1.85} aria-hidden="true" />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Theme Presets 3x2 */}
          <section className="rounded-xl border border-border-subtle bg-surface px-5 py-4">
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Layers size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-text-primary">Theme presets</h3>
              </div>

              <button
                type="button"
                onClick={() => setMyThemesOpen(true)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-accent transition-colors duration-[var(--duration-fast)] hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <FolderHeart size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>
                  My themes{customThemes.length > 0 ? ` (${customThemes.length})` : ''}
                </span>
                <ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
              {THEME_PRESETS.map((preset) => {
                const isSelected = draftActiveThemeId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectDraftPreset(preset.id)}
                    className={cn(
                      'group relative flex flex-col overflow-hidden rounded-lg border text-left transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isSelected
                        ? 'border-accent bg-surface-elevated'
                        : 'border-border-subtle bg-bg hover:border-border-strong',
                    )}
                  >
                    <div className="relative h-[86px] w-full overflow-hidden">
                      <PresetThumbnail preset={preset} className="h-full w-full" />
                      {isSelected ? (
                        <span
                          className="absolute top-2 right-2 inline-flex h-5 w-5 items-center justify-center rounded-pill bg-accent text-text-on-accent"
                          aria-hidden="true"
                        >
                          <Check size={12} strokeWidth={2.75} />
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="truncate text-xs font-semibold text-text-primary">
                        {preset.name}
                      </span>
                      <span className="flex shrink-0 items-center -space-x-0.5" aria-hidden="true">
                        {preset.previewDots.map((dotHex, i) => (
                          <span
                            key={`${preset.id}-dot-${i}`}
                            className="h-2.5 w-2.5 rounded-pill border border-bg"
                            style={{ backgroundColor: dotHex }}
                          />
                        ))}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Accent Color */}
          <section className="rounded-xl border border-border-subtle bg-surface px-5 py-4">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Pipette size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-text-primary">Accent color</h3>
              </div>

              <span className="inline-flex items-center gap-2 rounded-md border border-border bg-bg px-2.5 py-1 font-mono text-xs text-text-primary">
                <span
                  className="h-3.5 w-3.5 rounded-[3px] border border-border-strong"
                  style={{ backgroundColor: currentAccentHex }}
                  aria-hidden="true"
                />
                <span>{currentAccentHex}</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {CURATED_ACCENT_SWATCHES.map((swatch) => {
                const isSelected = currentAccentHex === normalizeHex(swatch.hex);
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={`Accent color ${swatch.label} (${swatch.hex})`}
                    aria-pressed={isSelected}
                    title={swatch.label}
                    onClick={() => setDraftAccentColor(swatch.hex)}
                    className={cn(
                      'inline-flex h-9 w-9 items-center justify-center rounded-pill border-2 transition-transform duration-[var(--duration-fast)] hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isSelected ? 'border-text-primary' : 'border-transparent',
                    )}
                    style={{ backgroundColor: swatch.hex }}
                  >
                    {isSelected ? (
                      <Check
                        size={15}
                        strokeWidth={2.75}
                        style={{ color: resolvedDraftTokens['--color-text-on-accent'] }}
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}

              <span className="mx-1 h-6 w-px bg-border-subtle" aria-hidden="true" />

              <label
                className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-pill border border-border-strong bg-bg text-text-primary transition-colors duration-[var(--duration-fast)] hover:border-accent-border hover:bg-surface-hover focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus-ring"
                title="Pick custom accent color"
              >
                <Plus size={16} strokeWidth={2} aria-hidden="true" />
                <input
                  type="color"
                  value={currentAccentHex}
                  onChange={(e) => setDraftAccentColor(e.target.value.toUpperCase())}
                  aria-label="Custom accent color picker"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
            </div>
          </section>

          {/* Advanced Colors Accordion */}
          <AdvancedColorsAccordion
            open={advancedOpen}
            onToggle={() => setAdvancedOpen((prev) => !prev)}
            resolvedTokens={resolvedDraftTokens}
            overrides={draftTokenOverrides}
            hasAnyOverride={hasAnyOverride}
            onChangeToken={setDraftTokenOverride}
            onResetToken={resetDraftTokenOverride}
            onRestoreDefaults={restoreDraftDefaultColors}
          />
        </div>

        {/* Right sticky column: Live preview + Accessibility */}
        <div className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-4">
          <ThemeLivePreview
            themeName={draftThemeName}
            isDirty={isDirty}
            preset={draftPreset}
            resolvedTokens={resolvedDraftTokens}
            mountainBackdrop={mountainBackdrop}
          />

          <AccessibilityAccordion
            open={accessibilityOpen}
            onToggle={() => setAccessibilityOpen((prev) => !prev)}
            contrast={contrastSummary}
            reduceTransparency={reduceTransparency}
            reduceMotion={reduceMotion}
            onToggleReduceTransparency={(enabled) => {
              void setReduceTransparency(enabled);
            }}
            onToggleReduceMotion={(enabled) => {
              void setReduceMotion(enabled);
            }}
          />
        </div>
      </div>

      {/* Footer Action Bar */}
      <footer className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-4 py-3 shadow-[var(--shadow-card)]">
        <button
          type="button"
          onClick={resetDraft}
          disabled={!isDirty || saving}
          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-40"
        >
          <RotateCcw size={14} strokeWidth={1.85} aria-hidden="true" />
          <span>Reset</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setSaveModalOpen(true)}
            disabled={saving}
            className="h-9 px-3.5"
          >
            <Save size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>Save as...</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void handleApply()}
            disabled={saving || (!isDirty && !justApplied)}
            className="h-9 px-4"
          >
            <Check size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>{saving ? 'Applying...' : justApplied ? 'Applied' : 'Apply theme'}</span>
          </Button>
        </div>
      </footer>

      <SaveCustomThemeModal
        open={saveModalOpen}
        defaultName={activeCustomTheme ? `${activeCustomTheme.name} Copy` : `${draftPreset.name} Custom`}
        saving={saving}
        onClose={() => setSaveModalOpen(false)}
        onSave={async (name) => {
          await saveCustomTheme(name);
        }}
      />

      <MyThemesModal
        open={myThemesOpen}
        themes={customThemes}
        activeDraftId={draftActiveThemeId}
        onClose={() => setMyThemesOpen(false)}
        onSelect={selectDraftCustomTheme}
        onDelete={deleteCustomTheme}
      />
    </div>
  );
}
