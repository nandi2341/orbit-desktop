import { useMemo, useState } from 'react';
import {
  Accessibility,
  Check,
  ChevronDown,
  Contrast,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  MousePointer2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import {
  CURSOR_ACCENT_SWATCHES,
  CURSOR_PACKS,
  CURSOR_STATES,
  DESKTOP_CUSTOMIZATION_LIMITS,
  getCursorPackMeta,
  getCursorStateMeta,
  type CursorConfig,
  type CursorPackMeta,
  type CursorPreviewBg,
  type CursorStateId,
} from '../../types/desktopCustomization.ts';
import { cn } from '../../utils/cn.ts';
import { OrbitBarCardHeader, OrbitBarSlider } from '../settings/orbit-bar/OrbitBarControls.tsx';
import { ThemeToggleSwitch } from '../theme-studio/components/ThemeToggleSwitch.tsx';
import { buildCursorSvg, encodeSvgDataUri, generateCursorAsset } from './cursorEngine.ts';

function getPreviewBackdropStyle(
  bg: CursorPreviewBg,
  pack: CursorPackMeta,
): React.CSSProperties {
  if (bg === 'light') {
    return {
      background: 'var(--color-text-primary)',
      color: 'var(--color-bg)',
    };
  }
  if (bg === 'contrast') {
    return {
      background: `linear-gradient(135deg, ${pack.backdropStartHex} 50%, var(--color-text-primary) 50%)`,
    };
  }
  return {
    background: `radial-gradient(circle at 50% 42%, ${pack.backdropEndHex} 0%, ${pack.backdropStartHex} 68%)`,
  };
}

function PackMiniPreview({ pack, accentColor }: { pack: CursorPackMeta; accentColor: string }) {
  const miniConfig: CursorConfig = {
    pack: pack.id,
    previewState: 'default',
    previewBackground: 'dark',
    previewZoomed: false,
    size: 48,
    accentColor: pack.defaultAccent || accentColor,
    transparency: 12,
    glowIntensity: 55,
    animationIntensity: 40,
    reduceMotion: true,
    reduceTransparency: false,
    highVisibility: false,
  };
  const dataUri = encodeSvgDataUri(buildCursorSvg(miniConfig, 'default'));

  return (
    <div
      className="relative flex h-20 w-full items-center justify-center overflow-hidden rounded-lg"
      style={{
        background: `radial-gradient(circle at 50% 45%, ${pack.backdropEndHex} 0%, ${pack.backdropStartHex} 100%)`,
      }}
    >
      <img
        src={dataUri}
        alt=""
        width={48}
        height={48}
        className="h-12 w-12 select-none"
        draggable={false}
      />
    </div>
  );
}

function StateMiniPreview({ config, stateId }: { config: CursorConfig; stateId: CursorStateId }) {
  const previewConfig: CursorConfig = {
    ...config,
    size: 32,
  };
  const dataUri = encodeSvgDataUri(buildCursorSvg(previewConfig, stateId));
  return (
    <img
      src={dataUri}
      alt=""
      width={28}
      height={28}
      className="h-7 w-7 select-none"
      draggable={false}
    />
  );
}

export function CursorStudioSubTab() {
  const appliedCursor = useDesktopCustomizationStore((s) => s.cursor);
  const draft = useDesktopCustomizationStore((s) => s.draftCursor);
  const saving = useDesktopCustomizationStore((s) => s.saving);
  const updateDraftCursor = useDesktopCustomizationStore((s) => s.updateDraftCursor);
  const selectDraftCursorPack = useDesktopCustomizationStore((s) => s.selectDraftCursorPack);
  const restoreDefaultCursor = useDesktopCustomizationStore((s) => s.restoreDefaultCursor);

  const [testActive, setTestActive] = useState(false);

  const packMeta = getCursorPackMeta(draft.pack);
  const stateMeta = getCursorStateMeta(draft.previewState);
  const isAppliedPack = appliedCursor.pack === draft.pack;

  const previewAsset = useMemo(
    () => generateCursorAsset(draft, draft.previewState),
    [draft],
  );
  const displayPx = draft.previewZoomed ? Math.min(168, draft.size * 3.8) : Math.min(128, draft.size * 2.8);

  const isCustomAccent = !CURSOR_ACCENT_SWATCHES.some(
    (s) => s.hex.toUpperCase() === draft.accentColor.toUpperCase(),
  );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
      {/* Left column */}
      <div className="flex min-w-0 flex-col gap-4">
        {/* Live Preview Card */}
        <section
          aria-label="Cursor live preview"
          className="relative flex min-h-[268px] flex-col justify-between overflow-hidden rounded-xl border border-border-subtle p-4"
          style={{
            ...getPreviewBackdropStyle(draft.previewBackground, packMeta),
            cursor: testActive ? previewAsset.cssValue : undefined,
          }}
        >
          {/* Decorative orbital arcs matching reference cosmic backdrop */}
          {draft.previewBackground === 'dark' ? (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
              viewBox="0 0 600 268"
              preserveAspectRatio="xMidYMid slice"
            >
              <ellipse
                cx="300"
                cy="148"
                rx="220"
                ry="88"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
              <ellipse
                cx="300"
                cy="148"
                rx="290"
                ry="124"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.8"
                opacity="0.6"
              />
            </svg>
          ) : null}

          {/* Top overlay bar */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-pill border border-border bg-bg/85 px-2.5 py-1 text-[11px] font-medium text-text-primary">
              <span className="h-1.5 w-1.5 rounded-pill bg-ready" aria-hidden="true" />
              Live preview
            </span>

            <div className="flex items-center gap-1.5">
              <div
                role="group"
                aria-label="Preview background"
                className="inline-flex items-center gap-0.5 rounded-md border border-border bg-bg/85 p-0.5"
              >
                {(
                  [
                    { id: 'dark', label: 'Dark preview background', icon: Moon },
                    { id: 'light', label: 'Light preview background', icon: Sun },
                    { id: 'contrast', label: 'High contrast split background', icon: Contrast },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = draft.previewBackground === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.label}
                      aria-pressed={active}
                      onClick={() => updateDraftCursor({ previewBackground: item.id })}
                      className={cn(
                        'inline-flex h-7 w-7 items-center justify-center rounded-sm transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-focus-ring',
                        active
                          ? 'bg-surface-elevated text-text-primary'
                          : 'text-text-muted hover:text-text-primary',
                      )}
                    >
                      <Icon size={13} strokeWidth={1.85} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label={draft.previewZoomed ? 'Reset preview zoom' : 'Enlarge cursor preview'}
                aria-pressed={draft.previewZoomed}
                onClick={() => updateDraftCursor({ previewZoomed: !draft.previewZoomed })}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-bg/85 text-text-secondary transition-colors duration-[var(--duration-fast)] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
              >
                {draft.previewZoomed ? (
                  <Minimize2 size={14} strokeWidth={1.85} aria-hidden="true" />
                ) : (
                  <Maximize2 size={14} strokeWidth={1.85} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Center cursor artwork */}
          <div className="relative z-10 flex flex-1 items-center justify-center py-6">
            <img
              src={previewAsset.dataUri}
              alt={`${packMeta.label} ${stateMeta.previewLabel} preview`}
              width={Math.round(displayPx)}
              height={Math.round(displayPx)}
              style={{
                width: `${Math.round(displayPx)}px`,
                height: `${Math.round(displayPx)}px`,
              }}
              className="select-none transition-[width,height] duration-[var(--duration-base)]"
              draggable={false}
            />
          </div>

          {/* Bottom overlay bar */}
          <div className="relative z-10 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1 rounded-lg bg-bg/80 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-text-primary">
                  {packMeta.label}
                </span>
                {isAppliedPack ? (
                  <span className="rounded-pill border border-accent-border bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent">
                    Active
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5 text-xs text-text-secondary">
                <div className="relative inline-flex items-center">
                  <select
                    aria-label="Preview cursor state"
                    value={draft.previewState}
                    onChange={(event) =>
                      updateDraftCursor({
                        previewState: event.target.value as CursorStateId,
                      })
                    }
                    className="appearance-none bg-transparent pr-4 text-xs font-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    {CURSOR_STATES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.previewLabel}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={12}
                    strokeWidth={2}
                    aria-hidden="true"
                    className="pointer-events-none absolute right-0 text-text-muted"
                  />
                </div>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{draft.size} px</span>
              </div>
            </div>

            <button
              type="button"
              aria-pressed={testActive}
              onClick={() => setTestActive((prev) => !prev)}
              className={cn(
                'inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-focus-ring',
                testActive
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-border bg-bg/85 text-text-primary hover:border-border-strong',
              )}
            >
              <MousePointer2 size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>{testActive ? 'Testing cursor' : 'Test cursor'}</span>
            </button>
          </div>
        </section>

        {/* Cursor packs */}
        <section className="rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<Layers size={15} strokeWidth={1.85} />}
            title="Cursor packs"
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {CURSOR_PACKS.map((pack) => {
              const selected = draft.pack === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectDraftCursorPack(pack.id)}
                  className={cn(
                    'relative flex flex-col gap-2.5 rounded-xl border p-2 text-center transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    selected
                      ? 'border-accent bg-accent-soft/40'
                      : 'border-border-subtle bg-bg/50 hover:border-border-strong',
                  )}
                >
                  <div className="relative w-full">
                    <PackMiniPreview pack={pack} accentColor={draft.accentColor} />
                    {selected ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-pill bg-accent text-accent-contrast"
                      >
                        <Check size={12} strokeWidth={2.6} />
                      </span>
                    ) : null}
                  </div>
                  <span
                    className={cn(
                      'pb-0.5 text-xs font-medium',
                      selected ? 'text-text-primary' : 'text-text-secondary',
                    )}
                  >
                    {pack.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Cursor states (2x5 grid) */}
        <section className="rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<MousePointer2 size={15} strokeWidth={1.85} />}
            title="Cursor states"
          />
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {CURSOR_STATES.map((st) => {
              const selected = draft.previewState === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => updateDraftCursor({ previewState: st.id })}
                  className={cn(
                    'flex flex-col items-center justify-center gap-2 rounded-lg border px-2 py-3 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    selected
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-border-subtle bg-bg/50 text-text-secondary hover:border-border-strong hover:text-text-primary',
                  )}
                >
                  <StateMiniPreview config={draft} stateId={st.id} />
                  <span className="truncate">{st.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Right column */}
      <div className="flex min-w-0 flex-col gap-4">
        {/* Customize cursor */}
        <section className="flex flex-col gap-5 rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<SlidersHorizontal size={15} strokeWidth={1.85} />}
            title="Customize cursor"
          />

          <OrbitBarSlider
            id="cursor-size-slider"
            label="Cursor size"
            value={draft.size}
            min={DESKTOP_CUSTOMIZATION_LIMITS.cursorSize.min}
            max={DESKTOP_CUSTOMIZATION_LIMITS.cursorSize.max}
            unit=" px"
            onChange={(value) => updateDraftCursor({ size: value })}
          />

          {/* Accent color swatches + custom picker */}
          <div className="flex flex-col gap-2.5">
            <span className="text-sm font-medium text-text-primary">Accent color</span>
            <div className="flex flex-wrap items-center gap-2">
              {CURSOR_ACCENT_SWATCHES.map((swatch) => {
                const selected =
                  draft.accentColor.toUpperCase() === swatch.hex.toUpperCase();
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={`Accent color ${swatch.label}`}
                    aria-pressed={selected}
                    onClick={() => updateDraftCursor({ accentColor: swatch.hex })}
                    style={{ backgroundColor: swatch.hex }}
                    className={cn(
                      'inline-flex h-7 w-7 items-center justify-center rounded-pill border-2 transition-transform duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      selected
                        ? 'scale-105 border-text-primary'
                        : 'border-transparent hover:scale-105',
                    )}
                  >
                    {selected ? (
                      <Check
                        size={13}
                        strokeWidth={2.8}
                        className="text-bg"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}

              <label
                htmlFor="cursor-accent-custom-input"
                title="Custom accent color"
                className={cn(
                  'relative inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-pill border transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus-ring',
                  isCustomAccent
                    ? 'border-text-primary'
                    : 'border-border-strong bg-bg text-text-secondary hover:text-text-primary',
                )}
                style={
                  isCustomAccent
                    ? { backgroundColor: draft.accentColor }
                    : undefined
                }
              >
                <input
                  id="cursor-accent-custom-input"
                  type="color"
                  aria-label="Pick custom cursor accent color"
                  value={draft.accentColor}
                  onChange={(event) =>
                    updateDraftCursor({
                      accentColor: event.target.value.toUpperCase(),
                    })
                  }
                  className="sr-only"
                />
                <Plus
                  size={13}
                  strokeWidth={2.4}
                  className={isCustomAccent ? 'text-bg' : 'text-text-secondary'}
                  aria-hidden="true"
                />
              </label>
            </div>
          </div>

          <OrbitBarSlider
            id="cursor-transparency-slider"
            label="Transparency"
            value={draft.transparency}
            min={0}
            max={100}
            unit="%"
            onChange={(value) => updateDraftCursor({ transparency: value })}
          />

          <OrbitBarSlider
            id="cursor-glow-slider"
            label="Glow intensity"
            value={draft.glowIntensity}
            min={0}
            max={100}
            unit="%"
            onChange={(value) => updateDraftCursor({ glowIntensity: value })}
          />

          <OrbitBarSlider
            id="cursor-animation-slider"
            label="Animation intensity"
            value={draft.animationIntensity}
            min={0}
            max={100}
            unit="%"
            onChange={(value) => updateDraftCursor({ animationIntensity: value })}
          />
        </section>

        {/* Accessibility */}
        <section className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<Accessibility size={15} strokeWidth={1.85} />}
            title="Accessibility"
          />

          <div className="flex flex-col gap-4">
            <ThemeToggleSwitch
              id="cursor-reduce-motion"
              checked={draft.reduceMotion}
              onChange={(checked) => updateDraftCursor({ reduceMotion: checked })}
              label="Reduce motion"
            />
            <ThemeToggleSwitch
              id="cursor-reduce-transparency"
              checked={draft.reduceTransparency}
              onChange={(checked) =>
                updateDraftCursor({ reduceTransparency: checked })
              }
              label="Reduce transparency"
            />
            <ThemeToggleSwitch
              id="cursor-high-visibility"
              checked={draft.highVisibility}
              onChange={(checked) =>
                updateDraftCursor({ highVisibility: checked })
              }
              label="High visibility"
              description="Use a solid, outlined pointer."
            />
          </div>

          <div className="border-t border-border-subtle pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                void restoreDefaultCursor();
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-transparent py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-50"
            >
              <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Restore default cursor</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
