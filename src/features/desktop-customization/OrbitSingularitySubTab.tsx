import { useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Focus,
  Layers,
  Leaf,
  Monitor,
  MousePointerClick,
  Music,
  Pause,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import {
  DESKTOP_CUSTOMIZATION_LIMITS,
  getSingularityActivityMeta,
  getSingularityPresetMeta,
  SINGULARITY_ACTIVITY_STATES,
  SINGULARITY_POSITION_LABELS,
  SINGULARITY_PRESETS,
  type SingularityActivityState,
  type SingularityPresetMeta,
} from '../../types/desktopCustomization.ts';
import { cn } from '../../utils/cn.ts';
import { OrbitBarCardHeader, OrbitBarSlider } from '../settings/orbit-bar/OrbitBarControls.tsx';
import { ThemeToggleSwitch } from '../theme-studio/components/ThemeToggleSwitch.tsx';
import { SingularityCanvas } from './SingularityCanvas.tsx';

function getActivityIcon(id: SingularityActivityState) {
  switch (id) {
    case 'idle':
      return Clock;
    case 'focus-active':
      return Focus;
    case 'music-playing':
      return Music;
    case 'task-completed':
      return CheckCircle2;
    case 'notification-available':
      return Bell;
  }
}

function PresetThumbnail({ preset }: { preset: SingularityPresetMeta }) {
  return (
    <div
      className="relative flex h-20 w-full items-center justify-center overflow-hidden rounded-lg"
      style={{
        background: `radial-gradient(circle at 50% 50%, ${preset.palette.diskOuterHex}33 0%, ${preset.palette.coreHex} 78%)`,
      }}
    >
      <svg
        width="64"
        height="56"
        viewBox="0 0 64 56"
        aria-hidden="true"
        className="select-none"
      >
        <ellipse
          cx="32"
          cy="28"
          rx="25"
          ry="7"
          transform="rotate(-18 32 28)"
          fill="none"
          stroke={preset.palette.diskOuterHex}
          strokeWidth="4.5"
          opacity="0.5"
        />
        <ellipse
          cx="32"
          cy="28"
          rx="20"
          ry="5"
          transform="rotate(-18 32 28)"
          fill="none"
          stroke={preset.palette.diskInnerHex}
          strokeWidth="2.5"
          opacity="0.85"
        />
        <circle
          cx="32"
          cy="28"
          r="9"
          fill={preset.palette.coreHex}
          stroke={preset.palette.ringHex}
          strokeWidth="1.5"
        />
      </svg>
    </div>
  );
}

function getDesktopPreviewCoords(gridIndex: number): React.CSSProperties {
  const safe = Math.max(0, Math.min(8, Math.round(gridIndex)));
  const row = Math.floor(safe / 3);
  const col = safe % 3;
  const x = col === 0 ? '20%' : col === 1 ? '50%' : '80%';
  const y = row === 0 ? '26%' : row === 1 ? '50%' : '74%';
  return {
    left: x,
    top: y,
    transform: 'translate(-50%, -50%)',
  };
}

export function OrbitSingularitySubTab() {
  const draft = useDesktopCustomizationStore((s) => s.draftSingularity);
  const alwaysOnTopSupported = useDesktopCustomizationStore(
    (s) => s.alwaysOnTopSupported,
  );
  const updateDraftSingularity = useDesktopCustomizationStore(
    (s) => s.updateDraftSingularity,
  );
  const selectDraftSingularityPreset = useDesktopCustomizationStore(
    (s) => s.selectDraftSingularityPreset,
  );

  const [previewMode, setPreviewMode] = useState<'studio' | 'desktop'>('studio');
  const [previewPaused, setPreviewPaused] = useState(false);
  const [previewHidden, setPreviewHidden] = useState(false);

  const presetMeta = getSingularityPresetMeta(draft.preset);
  const activityMeta = getSingularityActivityMeta(draft.previewActivityState);
  const canvasPx = previewMode === 'desktop' ? 112 : Math.max(120, Math.min(220, draft.size));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
      {/* Left column */}
      <div className="flex min-w-0 flex-col gap-4">
        {/* Live Preview */}
        <section
          aria-label="ORBIT Singularity live preview"
          className="relative flex min-h-[292px] flex-col justify-between overflow-hidden rounded-xl border border-border-subtle bg-bg p-4"
        >
          {/* Top overlay bar */}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-pill border border-border bg-surface/90 px-2.5 py-1 text-[11px] font-medium text-text-primary">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-pill',
                  previewPaused || draft.pauseAnimation ? 'bg-warning' : 'bg-ready',
                )}
                aria-hidden="true"
              />
              Live preview
            </span>

            <div
              role="group"
              aria-label="Preview view mode"
              className="inline-flex items-center gap-0.5 rounded-md border border-border bg-surface/90 p-0.5"
            >
              {(['studio', 'desktop'] as const).map((mode) => {
                const active = previewMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPreviewMode(mode)}
                    className={cn(
                      'rounded-sm px-2.5 py-1 text-[11px] font-medium capitalize transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-focus-ring',
                      active
                        ? 'bg-surface-elevated text-text-primary'
                        : 'text-text-muted hover:text-text-primary',
                    )}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Center canvas area */}
          <div className="relative z-10 flex min-h-[200px] flex-1 items-center justify-center py-2">
            {previewHidden ? (
              <div className="flex flex-col items-center gap-2 text-center text-xs text-text-muted">
                <EyeOff size={20} strokeWidth={1.75} aria-hidden="true" />
                <span>Preview hidden. Click the eye icon to show Singularity again.</span>
              </div>
            ) : previewMode === 'desktop' ? (
              <div className="relative h-[196px] w-full max-w-[440px] overflow-hidden rounded-lg border border-border bg-surface/60">
                <div className="absolute top-2.5 left-1/2 h-3.5 w-24 -translate-x-1/2 rounded-pill border border-border-subtle bg-bg" />
                <div className="absolute top-4 left-3 h-10 w-10 rounded-md border border-border-subtle bg-bg/50" />
                <div className="absolute top-16 left-3 h-10 w-10 rounded-md border border-border-subtle bg-bg/50" />
                <div
                  className="absolute transition-[left,top] duration-[var(--duration-base)]"
                  style={getDesktopPreviewCoords(draft.desktopPosition)}
                >
                  <SingularityCanvas
                    config={draft}
                    activityState={draft.previewActivityState}
                    width={canvasPx}
                    height={canvasPx}
                    paused={previewPaused}
                    interactive={draft.enableInteraction}
                  />
                </div>
              </div>
            ) : (
              <SingularityCanvas
                config={draft}
                activityState={draft.previewActivityState}
                width={canvasPx}
                height={canvasPx}
                paused={previewPaused}
                interactive={draft.enableInteraction}
              />
            )}
          </div>

          {/* Bottom overlay bar */}
          <div className="relative z-10 flex flex-wrap items-end justify-between gap-2">
            <div className="flex flex-col gap-0.5 rounded-lg bg-surface/85 px-3 py-1.5">
              <span className="text-sm font-semibold text-text-primary">
                {draft.preset === 'custom' ? 'Custom Singularity' : presetMeta.fullTitle}
              </span>
              <span className="text-xs text-text-secondary tabular-nums">
                {activityMeta.label} · {draft.size} px
                {draft.ecoMode ? ' · Eco' : ''}
                {previewPaused || draft.pauseAnimation ? ' · Paused' : ''}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={previewPaused ? 'Resume preview animation' : 'Pause preview animation'}
                aria-pressed={previewPaused}
                onClick={() => setPreviewPaused((prev) => !prev)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface/90 text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
              >
                {previewPaused ? (
                  <Play size={14} strokeWidth={1.9} aria-hidden="true" />
                ) : (
                  <Pause size={14} strokeWidth={1.9} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                aria-label={previewHidden ? 'Show preview' : 'Hide preview'}
                aria-pressed={previewHidden}
                onClick={() => setPreviewHidden((prev) => !prev)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface/90 text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
              >
                {previewHidden ? (
                  <Eye size={14} strokeWidth={1.9} aria-hidden="true" />
                ) : (
                  <EyeOff size={14} strokeWidth={1.9} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Appearance presets */}
        <section className="rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<Layers size={15} strokeWidth={1.85} />}
            title="Appearance presets"
          />
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {SINGULARITY_PRESETS.map((preset) => {
              const selected = draft.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectDraftSingularityPreset(preset.id)}
                  className={cn(
                    'relative flex flex-col gap-2 rounded-xl border p-2 text-center transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    selected
                      ? 'border-accent bg-accent-soft/40'
                      : 'border-border-subtle bg-bg/50 hover:border-border-strong',
                  )}
                >
                  <div className="relative w-full">
                    <PresetThumbnail preset={preset} />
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
                      'pb-0.5 text-[11px] font-medium leading-tight',
                      selected ? 'text-text-primary' : 'text-text-secondary',
                    )}
                  >
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* ORBIT activity */}
        <section className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<Activity size={15} strokeWidth={1.85} />}
            title="ORBIT activity"
          />

          <ThemeToggleSwitch
            id="singularity-activity-awareness"
            checked={draft.activityAwareness}
            onChange={(checked) =>
              updateDraftSingularity({ activityAwareness: checked })
            }
            label="Activity awareness"
            description="Preview subtle color changes for ORBIT events."
          />

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {SINGULARITY_ACTIVITY_STATES.map((st) => {
              const Icon = getActivityIcon(st.id);
              const selected = draft.previewActivityState === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    updateDraftSingularity({ previewActivityState: st.id })
                  }
                  className={cn(
                    'flex flex-col items-center justify-center gap-2 rounded-lg border px-2 py-3 text-center text-[11px] font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    selected
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-border-subtle bg-bg/50 text-text-secondary hover:border-border-strong hover:text-text-primary',
                  )}
                >
                  <Icon
                    size={16}
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <span className="leading-tight">{st.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Desktop behavior */}
        <section className="rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<Monitor size={15} strokeWidth={1.85} />}
            title="Desktop behavior"
          />

          <div className="divide-y divide-border-subtle">
            {/* 3x3 Desktop position grid */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-medium text-text-primary">
                  Desktop position
                </span>
                <span className="text-xs text-text-muted">
                  Choose a starting point or drag in Desktop view.
                </span>
              </div>

              <div
                role="group"
                aria-label="Desktop position grid"
                className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-bg p-1.5"
              >
                {Array.from({ length: 9 }, (_, idx) => {
                  const selected = draft.desktopPosition === idx;
                  const label = SINGULARITY_POSITION_LABELS[idx] ?? `Position ${idx}`;
                  return (
                    <button
                      key={idx}
                      type="button"
                      aria-label={label}
                      aria-pressed={selected}
                      title={label}
                      onClick={() => updateDraftSingularity({ desktopPosition: idx })}
                      className={cn(
                        'inline-flex h-6 w-6 items-center justify-center rounded-sm transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-focus-ring',
                        selected
                          ? 'bg-accent-soft text-accent'
                          : 'text-text-muted hover:bg-surface-hover hover:text-text-secondary',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'rounded-pill',
                          selected ? 'h-2 w-2 bg-accent' : 'h-1.5 w-1.5 bg-text-muted',
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="py-4">
              <ThemeToggleSwitch
                id="singularity-drag-to-move"
                checked={draft.dragToMove}
                onChange={(checked) => updateDraftSingularity({ dragToMove: checked })}
                label="Drag to move"
                description="Allow repositioning directly inside the workspace."
              />
            </div>

            <div className="py-4">
              <ThemeToggleSwitch
                id="singularity-always-on-top"
                checked={draft.alwaysOnTop}
                onChange={(checked) =>
                  updateDraftSingularity({ alwaysOnTop: checked })
                }
                label="Always on top"
                description={
                  alwaysOnTopSupported
                    ? 'Keep Singularity in front of open windows.'
                    : 'Preference saved. Single-window mode keeps the companion inside ORBIT.'
                }
              />
            </div>

            <div className="pt-4">
              <ThemeToggleSwitch
                id="singularity-show-companion"
                checked={draft.showCompanion}
                onChange={(checked) =>
                  updateDraftSingularity({ showCompanion: checked })
                }
                label="Show companion"
                description="Hide it without losing your settings."
              />
            </div>
          </div>
        </section>
      </div>

      {/* Right column */}
      <div className="flex min-w-0 flex-col gap-4">
        {/* Appearance sliders */}
        <section className="flex flex-col gap-5 rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<SlidersHorizontal size={15} strokeWidth={1.85} />}
            title="Appearance"
          />

          <OrbitBarSlider
            id="singularity-size-slider"
            label="Size"
            value={draft.size}
            min={DESKTOP_CUSTOMIZATION_LIMITS.singularitySize.min}
            max={DESKTOP_CUSTOMIZATION_LIMITS.singularitySize.max}
            unit=" px"
            onChange={(value) => updateDraftSingularity({ size: value })}
          />
          <OrbitBarSlider
            id="singularity-disk-slider"
            label="Accretion disk intensity"
            value={draft.accretionDiskIntensity}
            min={0}
            max={100}
            unit="%"
            onChange={(value) =>
              updateDraftSingularity({ accretionDiskIntensity: value })
            }
          />
          <OrbitBarSlider
            id="singularity-speed-slider"
            label="Animation speed"
            value={draft.animationSpeed}
            min={0}
            max={100}
            unit="%"
            onChange={(value) => updateDraftSingularity({ animationSpeed: value })}
          />
          <OrbitBarSlider
            id="singularity-glow-slider"
            label="Glow intensity"
            value={draft.glowIntensity}
            min={0}
            max={100}
            unit="%"
            onChange={(value) => updateDraftSingularity({ glowIntensity: value })}
          />
          <OrbitBarSlider
            id="singularity-effects-slider"
            label="Visual effects"
            value={draft.visualEffects}
            min={0}
            max={100}
            unit="%"
            onChange={(value) => updateDraftSingularity({ visualEffects: value })}
          />
          <OrbitBarSlider
            id="singularity-transparency-slider"
            label="Transparency"
            value={draft.transparency}
            min={0}
            max={100}
            unit="%"
            onChange={(value) => updateDraftSingularity({ transparency: value })}
          />
        </section>

        {/* Interaction */}
        <section className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<MousePointerClick size={15} strokeWidth={1.85} />}
            title="Interaction"
          />

          <div className="flex flex-col gap-4">
            <ThemeToggleSwitch
              id="singularity-enable-interaction"
              checked={draft.enableInteraction}
              onChange={(checked) =>
                updateDraftSingularity({ enableInteraction: checked })
              }
              label="Enable interaction"
              description="Turn off for a passive companion."
            />
            <ThemeToggleSwitch
              id="singularity-cursor-proximity"
              checked={draft.cursorProximity}
              disabled={!draft.enableInteraction}
              onChange={(checked) =>
                updateDraftSingularity({ cursorProximity: checked })
              }
              label="Cursor proximity"
              description="Brighten as the pointer approaches."
            />
            <ThemeToggleSwitch
              id="singularity-click-response"
              checked={draft.clickResponse}
              disabled={!draft.enableInteraction}
              onChange={(checked) =>
                updateDraftSingularity({ clickResponse: checked })
              }
              label="Click response"
              description="Send a soft ripple through the disk."
            />
          </div>
        </section>

        {/* Performance preferences */}
        <section className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<Leaf size={15} strokeWidth={1.85} />}
            title="Performance preferences"
          />

          <div className="flex flex-col gap-4">
            <ThemeToggleSwitch
              id="singularity-eco-mode"
              checked={draft.ecoMode}
              onChange={(checked) => updateDraftSingularity({ ecoMode: checked })}
              label="Eco mode"
              description="Use fewer particles, simpler lighting, and slower updates."
            />
            <ThemeToggleSwitch
              id="singularity-pause-animation"
              checked={draft.pauseAnimation}
              onChange={(checked) =>
                updateDraftSingularity({ pauseAnimation: checked })
              }
              label="Pause animation"
              description="Keep the disk and particles still."
            />
          </div>
        </section>
      </div>
    </div>
  );
}
