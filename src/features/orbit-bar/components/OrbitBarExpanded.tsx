import {
  Calendar,
  CheckSquare,
  ChevronUp,
  FileText,
  LayoutDashboard,
  Music,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type { OrbitRouteId } from '../../../types/app.ts';
import { cn } from '../../../utils/cn.ts';
import {
  DASHBOARD_PREVIEW_SUMMARY,
  DASHBOARD_PREVIEW_TRACK,
} from '../../dashboard/dashboardPreviewData.ts';
import {
  clampVolumePercent,
  formatOrbitBarDate,
  formatOrbitBarTime,
  formatPresetDuration,
  ORBIT_BAR_FOCUS_PRESETS,
  type OrbitBarFocusPreset,
} from '../orbitBarHelpers.ts';

export interface OrbitBarExpandedProps {
  panelId?: string;
  now: Date;
  focusPreset: OrbitBarFocusPreset;
  focusPreviewRunning: boolean;
  musicPreviewPlaying: boolean;
  volumePercent: number;
  muted: boolean;
  onSelectPreset: (preset: OrbitBarFocusPreset) => void;
  onToggleFocusPreview: () => void;
  onResetFocusPreview: () => void;
  onToggleMusicPreview: () => void;
  onChangeVolume: (volume: number) => void;
  onToggleMute: () => void;
  onNavigate: (route: OrbitRouteId) => void;
  onCollapse: () => void;
  className?: string;
}

interface QuickActionDef {
  id: string;
  label: string;
  route: OrbitRouteId;
  icon: typeof FileText;
}

const QUICK_ACTIONS: readonly QuickActionDef[] = [
  { id: 'note', label: 'Create note', route: 'notes', icon: FileText },
  { id: 'task', label: 'Add task', route: 'tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', route: 'calendar', icon: Calendar },
  { id: 'dashboard', label: 'Dashboard', route: 'dashboard', icon: LayoutDashboard },
];

/**
 * Expanded Orbit Bar panel aligned with `design/reference/02-orbit-bar/orbit-bar-expanded.jpg`.
 * Focus timer, music transport, and task progress are explicitly labeled UI preview states
 * with zero background timers, audio engines, or persistence.
 */
export function OrbitBarExpanded({
  panelId,
  now,
  focusPreset,
  focusPreviewRunning,
  musicPreviewPlaying,
  volumePercent,
  muted,
  onSelectPreset,
  onToggleFocusPreview,
  onResetFocusPreview,
  onToggleMusicPreview,
  onChangeVolume,
  onToggleMute,
  onNavigate,
  onCollapse,
  className,
}: OrbitBarExpandedProps) {
  const timeLabel = formatOrbitBarTime(now);
  const dateLabel = formatOrbitBarDate(now);
  const durationLabel = formatPresetDuration(focusPreset);
  const effectiveVolume = muted ? 0 : clampVolumePercent(volumePercent);
  const summary = DASHBOARD_PREVIEW_SUMMARY;
  const tasksPercent = summary.tasksTotal > 0
    ? Math.round((summary.tasksCompleted / summary.tasksTotal) * 100)
    : 0;

  return (
    <section
      id={panelId}
      role="dialog"
      aria-label="Orbit Bar expanded panel"
      className={cn(
        'flex w-full max-w-[440px] flex-col gap-3 rounded-xl border border-border-strong bg-surface p-4 text-text-primary shadow-elevated',
        className,
      )}
    >
      {/* Header: ORBIT mark, clock/date, tasks preview meter, collapse button */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-accent-secondary-border bg-accent-secondary-soft text-accent-secondary">
            <Orbit size={18} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <div className="min-w-0 leading-tight">
            <div className="text-lg font-bold tracking-[-0.02em] text-text-primary tabular-nums">
              {timeLabel}
            </div>
            <div className="truncate text-[11px] text-text-muted">{dateLabel}</div>
          </div>
        </div>

        <div className="hidden min-w-0 flex-1 flex-col gap-1 px-2 sm:flex">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-text-secondary">Tasks done today</span>
            <span className="shrink-0 font-semibold text-accent tabular-nums">
              {summary.tasksCompleted} / {summary.tasksTotal}
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-elevated"
            role="progressbar"
            aria-label="Tasks done today (preview)"
            aria-valuenow={tasksPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full rounded-pill bg-accent" style={{ width: `${tasksPercent}%` }} />
          </div>
        </div>

        <Button
          variant="secondary"
          size="sm"
          iconOnly
          onClick={onCollapse}
          aria-label="Collapse Orbit Bar"
          title="Collapse Orbit Bar (Esc)"
          className="h-7 w-7 rounded-pill"
        >
          <ChevronUp size={15} strokeWidth={2} aria-hidden="true" />
        </Button>
      </div>

      {/* Middle 2-column panels: Focus & Music */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Focus preview card */}
        <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-border-subtle bg-bg/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onNavigate('focus')}
              className="flex min-w-0 items-center gap-1.5 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              title="Open Focus workspace"
            >
              <Timer
                size={14}
                strokeWidth={1.85}
                className="shrink-0 text-accent-secondary"
                aria-hidden="true"
              />
              <span className="truncate text-xs font-semibold text-text-primary">Focus</span>
            </button>
            <span className="flex shrink-0 items-center gap-1 text-[11px] text-text-muted">
              <span
                aria-hidden="true"
                className={cn(
                  'h-1.5 w-1.5 rounded-pill',
                  focusPreviewRunning ? 'bg-ready' : 'bg-text-muted',
                )}
              />
              <span>{focusPreviewRunning ? 'Preview' : 'Ready'}</span>
            </span>
          </div>

          <div className="py-0.5 text-center text-[32px] leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums">
            {durationLabel}
          </div>

          <div
            role="group"
            aria-label="Focus preset duration"
            className="grid grid-cols-3 gap-1 rounded-md border border-border-subtle bg-surface p-0.5"
          >
            {ORBIT_BAR_FOCUS_PRESETS.map((preset) => {
              const isSelected = preset === focusPreset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onSelectPreset(preset)}
                  aria-pressed={isSelected}
                  className={cn(
                    'rounded-sm py-1 text-[11px] font-medium tabular-nums transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                    isSelected
                      ? 'bg-surface-elevated text-accent-secondary'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {preset}m
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={onToggleFocusPreview}
              aria-pressed={focusPreviewRunning}
              className="h-8 flex-1"
            >
              {focusPreviewRunning ? (
                <>
                  <Pause size={13} strokeWidth={2.2} aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play size={13} strokeWidth={2.2} aria-hidden="true" />
                  <span>Start</span>
                </>
              )}
            </Button>

            <Button
              variant="secondary"
              size="sm"
              iconOnly
              onClick={onResetFocusPreview}
              aria-label="Reset focus preview"
              title="Reset focus preview"
              className="h-8 w-8"
            >
              <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
        </div>

        {/* Music preview card */}
        <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-border-subtle bg-bg/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onNavigate('music')}
              className="flex min-w-0 items-center gap-1.5 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              title="Open Music workspace"
            >
              <Music
                size={14}
                strokeWidth={1.85}
                className="shrink-0 text-accent"
                aria-hidden="true"
              />
              <span className="truncate text-xs font-semibold text-text-primary">Music</span>
            </button>
            <span className="shrink-0 text-[11px] text-text-muted">
              {musicPreviewPlaying ? 'Preview' : 'Paused'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-accent-secondary-border text-text-on-accent"
              style={{
                backgroundImage:
                  'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-secondary) 55%, var(--color-surface-elevated) 100%)',
              }}
            >
              <Music size={16} strokeWidth={2} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-text-primary">
                {DASHBOARD_PREVIEW_TRACK.title}
              </div>
              <div className="truncate text-[11px] text-text-secondary">
                {DASHBOARD_PREVIEW_TRACK.artist}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 py-0.5">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              disabled
              aria-label="Previous track (placeholder)"
              title="Playback controls — placeholder (Phase 6)"
              className="h-7 w-7"
            >
              <SkipBack size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>

            <Button
              variant="primary"
              size="md"
              iconOnly
              onClick={onToggleMusicPreview}
              aria-pressed={musicPreviewPlaying}
              aria-label={musicPreviewPlaying ? 'Pause music preview' : 'Play music preview'}
              title="Toggle play state — UI preview only"
              className="h-9 w-9 rounded-pill"
            >
              {musicPreviewPlaying ? (
                <Pause size={16} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Play size={16} strokeWidth={2.2} className="translate-x-[1px]" aria-hidden="true" />
              )}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              disabled
              aria-label="Next track (placeholder)"
              title="Playback controls — placeholder (Phase 6)"
              className="h-7 w-7"
            >
              <SkipForward size={15} strokeWidth={1.9} aria-hidden="true" />
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={onToggleMute}
              aria-pressed={muted}
              aria-label={muted ? 'Unmute preview volume' : 'Mute preview volume'}
              className="h-6 w-6 shrink-0"
            >
              {muted || effectiveVolume === 0 ? (
                <VolumeX size={13} strokeWidth={1.85} aria-hidden="true" />
              ) : (
                <Volume2 size={13} strokeWidth={1.85} aria-hidden="true" />
              )}
            </Button>

            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={effectiveVolume}
              onChange={(event) => onChangeVolume(Number(event.target.value))}
              aria-label="Preview volume"
              className="h-1.5 w-full min-w-0 cursor-pointer rounded-pill bg-surface-elevated accent-[var(--color-accent-secondary)]"
            />

            <span className="w-8 shrink-0 text-right text-[11px] font-medium text-text-secondary tabular-nums">
              {effectiveVolume}%
            </span>
          </div>
        </div>
      </div>

      {/* Quick actions footer */}
      <div className="grid grid-cols-2 gap-1 border-t border-border-subtle pt-2.5 sm:grid-cols-4">
        {QUICK_ACTIONS.map((action) => {
          const ActionIcon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => onNavigate(action.route)}
              className="flex flex-col items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <ActionIcon size={15} strokeWidth={1.8} aria-hidden="true" />
              <span className="truncate">{action.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 text-[10px] text-text-muted">
        <span>Preview UI · No live timer, audio, or persistence</span>
        <span className="hidden sm:inline">Ctrl+K / Esc</span>
      </div>
    </section>
  );
}
