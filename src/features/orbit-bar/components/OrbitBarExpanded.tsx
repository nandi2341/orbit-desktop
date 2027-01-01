import { useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bell,
  Calendar,
  Check,
  CheckSquare,
  ChevronUp,
  Eye,
  EyeOff,
  FileText,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  Monitor,
  Music,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Button, OrbitLogoMark } from '../../../components/ui/index.ts';
import { isSqlitePersistence } from '../../../services/registry.ts';
import { useCalendarStore } from '../../../stores/calendarStore.ts';
import { useNotesStore } from '../../../stores/notesStore.ts';
import { useNotificationsStore } from '../../../stores/notificationsStore.ts';
import { useOrbitBarStore } from '../../../stores/orbitBarStore.ts';
import { useVolumeSlider } from '../../../hooks/useVolumeSlider.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useSystemStore } from '../../../stores/systemStore.ts';
import { useTasksStore } from '../../../stores/tasksStore.ts';
import { useThemeStore } from '../../../stores/themeStore.ts';
import { useWidgetCenterStore } from '../../../stores/widgetCenterStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type { OrbitRouteId } from '../../../types/app.ts';
import type { OrbitBarConfig } from '../../../types/orbitBar.ts';
import { isYouTubeTrackId, type FocusTimerState, type TaskPriority } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatClockSeconds, getFocusStatusMeta } from '../../focus/focusHelpers.ts';
import { formatPlaybackStateLabel, MusicArtwork } from '../../music/index.ts';
import { computeTaskSummary } from '../../tasks/tasksHelpers.ts';
import {
  buildOrbitBarSurfaceStyle,
  getModuleEntry,
  isModuleAllowedByIntegration,
} from '../orbitBarConfig.ts';
import {
  clampVolumePercent,
  formatOrbitBarDate,
  formatOrbitBarTime,
  ORBIT_BAR_FOCUS_PRESETS,
  type OrbitBarFocusPreset,
} from '../orbitBarHelpers.ts';

export interface OrbitBarExpandedProps {
  panelId?: string;
  now: Date;
  focusPreset: OrbitBarFocusPreset;
  focusIsCustom?: boolean;
  focusTimerState: FocusTimerState;
  focusRemainingSecs: number;
  onSelectPreset: (preset: OrbitBarFocusPreset) => void;
  onToggleFocus: () => void;
  onResetFocus: () => void;
  onNavigate: (route: OrbitRouteId) => void;
  onCollapse: () => void;
  className?: string;
  configOverride?: OrbitBarConfig;
  overrideThemeTokens?: Record<string, string>;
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

type QuickCaptureMode = null | 'note' | 'task';

interface CaptureFeedback {
  kind: 'note' | 'task';
  message: string;
  route: OrbitRouteId;
}

const PRIORITY_CHOICES: readonly { value: TaskPriority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Med' },
  { value: 'high', label: 'High' },
];

function buildTodayDefaultDueIso(referenceDate: Date): string {
  const date = new Date(referenceDate);
  date.setHours(17, 0, 0, 0);
  return date.toISOString();
}

/**
 * Expanded Orbit Bar panel aligned with `design/reference/02-orbit-bar/orbit-bar-expanded.jpg`.
 * Task completion meter and quick-capture actions connect directly to `useTasksStore`
 * and `useNotesStore`. Music controls connect directly to shared `usePlaybackStore`
 * (no `positionMs` subscription so high-frequency ticks never re-render the panel).
 * Focus timer connects directly to the shared global `useFocusStore`.
 */
export function OrbitBarExpanded({
  panelId,
  now,
  focusPreset,
  focusIsCustom = false,
  focusTimerState,
  focusRemainingSecs,
  onSelectPreset,
  onToggleFocus,
  onResetFocus,
  onNavigate,
  onCollapse,
  className,
  configOverride,
  overrideThemeTokens,
}: OrbitBarExpandedProps) {
  const storeConfig = useOrbitBarStore((state) => state.config);
  const appReduceTransparency = useThemeStore((state) => state.reduceTransparency);
  const showWidgets = useWidgetCenterStore((state) => state.config.behavior.showWidgets);
  const toggleShowWidgets = useWidgetCenterStore((state) => state.toggleShowWidgets);
  const setWidgetSubTab = useWidgetCenterStore((state) => state.setActiveSubTab);
  const openArrangeOverlay = useWidgetCenterStore((state) => state.openArrangeOverlay);
  const config = configOverride ?? storeConfig;
  const tasks = useTasksStore((state) => state.tasks);
  const events = useCalendarStore((state) => state.events);
  const unreadCount = useNotificationsStore((state) => state.unreadCount);
  const createTask = useTasksStore((state) => state.createTask);
  const createNote = useNotesStore((state) => state.createNote);
  const setLibraryView = useNotesStore((state) => state.setLibraryView);

  // Shared live playback state (omits `positionMs` to avoid 4 Hz re-renders).
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const currentArtist = usePlaybackStore((s) => s.queue?.currentSnapshotArtist ?? '');
  const queueCount = usePlaybackStore(
    (s) => (s.queue?.priorityItems.length ?? 0) + (s.queue?.regularItems.length ?? 0),
  );
  const audioState = usePlaybackStore((s) => s.audio.state);
  const deviceDisconnected = usePlaybackStore((s) => s.audio.deviceDisconnected);
  const playbackError = usePlaybackStore((s) => s.error);
  const artwork = usePlaybackStore((s) => s.currentTrackArtwork);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const previous = usePlaybackStore((s) => s.previous);
  const next = usePlaybackStore((s) => s.next);
  const toggleMute = usePlaybackStore((s) => s.toggleMute);
  const clearPlaybackError = usePlaybackStore((s) => s.clearError);
  const volumeSlider = useVolumeSlider();
  const audioMuted = volumeSlider.muted;

  const [captureMode, setCaptureMode] = useState<QuickCaptureMode>(null);
  const [captureTitle, setCaptureTitle] = useState('');
  const [capturePriority, setCapturePriority] = useState<TaskPriority>('medium');
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<CaptureFeedback | null>(null);

  const taskSummary = useMemo(() => computeTaskSummary(tasks), [tasks]);
  const nextEvent = useMemo(() => {
    const nowMs = now.getTime();
    return (
      events
        .filter((evt) => new Date(evt.endAt).getTime() >= nowMs)
        .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())[0] ??
      null
    );
  }, [events, now]);
  const surfaceStyle = useMemo(
    () =>
      buildOrbitBarSurfaceStyle(config, {
        appReduceTransparency,
        overrideThemeTokens,
        isExpanded: true,
      }),
    [config, appReduceTransparency, overrideThemeTokens],
  );
  const showLogo = getModuleEntry(config, 'logo').enabled;
  const showDateTime = getModuleEntry(config, 'datetime').enabled;
  const showTasks =
    getModuleEntry(config, 'tasks').enabled &&
    isModuleAllowedByIntegration(config, 'tasks', 'expanded');
  const showFocusCard =
    getModuleEntry(config, 'focus').enabled &&
    isModuleAllowedByIntegration(config, 'focus', 'expanded');
  const showMusicCard =
    getModuleEntry(config, 'music').enabled &&
    isModuleAllowedByIntegration(config, 'music', 'expanded');
  const showCalendarStrip =
    getModuleEntry(config, 'calendar').enabled && config.integration.calendarNextEvent;
  const showNotificationsStrip =
    getModuleEntry(config, 'notifications').enabled &&
    isModuleAllowedByIntegration(config, 'notifications', 'expanded', unreadCount > 0);
  const showSystemStrip = getModuleEntry(config, 'system').enabled;
  const showWidgetsFooter =
    config.integration.widgetsManageActive ||
    config.integration.widgetsShowHideAll ||
    config.integration.widgetsArrangeDesktop;
  const compactVisual = config.behavior.compactVisualMode;
  const shouldAnimate =
    !config.behavior.pauseAllAnimations && !config.behavior.reducedMotion;
  const timeLabel = formatOrbitBarTime(now);
  const dateLabel = formatOrbitBarDate(now);
  const focusStatusMeta = getFocusStatusMeta(focusTimerState);
  const durationLabel = formatClockSeconds(focusRemainingSecs);
  const loadingYouTubeVideoId = useYouTubeStore((s) => s.loadingTrackVideoId);
  const systemSnapshot = useSystemStore((s) => s.snapshot);
  const systemDataSource = useSystemStore((s) => s.dataSource);
  const currentIsYouTube = isYouTubeTrackId(currentTrackId);
  const isStreamLoading = audioState === 'loading' || loadingYouTubeVideoId !== null;
  const hasTrack = Boolean(currentTrackId || currentTitle);
  const isPlaying = audioState === 'playing';
  const playbackStatusLabel = isStreamLoading
    ? 'Loading stream'
    : formatPlaybackStateLabel(audioState, deviceDisconnected);
  const effectiveVolume = volumeSlider.displayPercent;
  const tasksPercent = taskSummary.completionPercent;

  function openCapture(mode: 'note' | 'task') {
    setCaptureMode((prev) => (prev === mode ? null : mode));
    setCaptureTitle('');
    setCaptureError(null);
    setFeedback(null);
  }

  function closeCapture() {
    setCaptureMode(null);
    setCaptureTitle('');
    setCaptureError(null);
  }

  async function handleCaptureSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = captureTitle.trim();
    if (!trimmed) {
      setCaptureError(captureMode === 'note' ? 'Enter a note title.' : 'Enter a task title.');
      return;
    }

    setCaptureError(null);
    if (captureMode === 'note') {
      const created = await createNote({ title: trimmed });
      if (created) {
        setLibraryView('all');
        setFeedback({ kind: 'note', message: `Saved note "${created.title}"`, route: 'notes' });
        closeCapture();
      } else {
        setCaptureError('Could not create note.');
      }
      return;
    }

    if (captureMode === 'task') {
      const created = await createTask({
        title: trimmed,
        priority: capturePriority,
        status: 'todo',
        dueAt: buildTodayDefaultDueIso(now),
      });
      if (created) {
        setFeedback({
          kind: 'task',
          message: `Added "${created.title}" to Today`,
          route: 'tasks',
        });
        closeCapture();
      } else {
        setCaptureError('Could not add task.');
      }
    }
  }

  return (
    <section
      id={panelId}
      role="dialog"
      aria-label="Orbit Bar expanded panel"
      style={surfaceStyle}
      className={cn(
        'flex w-full max-w-[468px] flex-col gap-3 border-border-strong p-4 text-text-primary',
        className,
      )}
    >
      {/* Header: ORBIT mark, clock/date, tasks preview meter, collapse button */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {showLogo ? (
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-accent-secondary-border bg-accent-secondary-soft text-text-primary">
              <OrbitLogoMark size={22} />
            </span>
          ) : null}
          {showDateTime ? (
            <div className="min-w-0 leading-tight">
              <div className="text-lg font-bold tracking-[-0.02em] text-text-primary tabular-nums">
                {timeLabel}
              </div>
              <div className="truncate text-[11px] text-text-muted">{dateLabel}</div>
            </div>
          ) : null}
        </div>

        {showTasks ? (
          config.integration.tasksOpenFromSummary ? (
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="hidden min-w-0 flex-1 flex-col gap-1 rounded-md px-2 py-1 text-left transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring sm:flex"
              title="Open Tasks workspace"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-text-secondary">Tasks done today</span>
                <span className="shrink-0 font-semibold text-accent tabular-nums">
                  {taskSummary.todayCompleted} / {taskSummary.todayTotal}
                </span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-elevated"
                role="progressbar"
                aria-label="Tasks done today"
                aria-valuenow={tasksPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-pill bg-accent" style={{ width: `${tasksPercent}%` }} />
              </div>
            </button>
          ) : (
            <div className="hidden min-w-0 flex-1 flex-col gap-1 px-2 sm:flex">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-text-secondary">Tasks done today</span>
                <span className="shrink-0 font-semibold text-accent tabular-nums">
                  {taskSummary.todayCompleted} / {taskSummary.todayTotal}
                </span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-elevated"
                role="progressbar"
                aria-label="Tasks done today"
                aria-valuenow={tasksPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-pill bg-accent" style={{ width: `${tasksPercent}%` }} />
              </div>
            </div>
          )
        ) : null}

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
      {showFocusCard || showMusicCard ? (
        <div
          className={cn(
            'grid grid-cols-1 gap-3',
            showFocusCard && showMusicCard && !compactVisual && 'sm:grid-cols-2',
          )}
        >
          {/* Focus timer card synchronized with global focusStore */}
          {showFocusCard ? (
            <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-border-subtle bg-bg/60 p-3">
              <div className="flex items-center justify-between gap-2">
                {config.integration.focusQuickAccess ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('focus')}
                    className="flex min-w-0 items-center gap-1.5 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    title="Open Focus workspace"
                  >
                    <Timer
                      size={14}
                      strokeWidth={1.85}
                      className={cn(
                        'shrink-0',
                        focusTimerState === 'paused' ? 'text-warning' : 'text-accent-secondary',
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-semibold text-text-primary">Focus</span>
                  </button>
                ) : (
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Timer
                      size={14}
                      strokeWidth={1.85}
                      className={cn(
                        'shrink-0',
                        focusTimerState === 'paused' ? 'text-warning' : 'text-accent-secondary',
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-semibold text-text-primary">Focus</span>
                  </span>
                )}
                {config.integration.focusSessionStatus ? (
                  <span className="flex shrink-0 items-center gap-1 text-[11px] text-text-muted">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 rounded-pill',
                        focusStatusMeta.dotClass,
                      )}
                    />
                    <span className={focusTimerState === 'paused' ? 'text-warning' : undefined}>
                      {focusStatusMeta.label}
                    </span>
                  </span>
                ) : null}
              </div>

              {config.integration.focusRemainingTime ? (
                <div
                  className={cn(
                    'py-0.5 text-center text-[32px] leading-none font-bold tracking-[-0.03em] tabular-nums',
                    focusTimerState === 'paused' ? 'text-warning' : 'text-text-primary',
                  )}
                >
                  {durationLabel}
                </div>
              ) : null}

              {!compactVisual ? (
                <div
                  role="group"
                  aria-label="Focus preset duration"
                  className="grid grid-cols-3 gap-1 rounded-md border border-border-subtle bg-surface p-0.5"
                >
                  {ORBIT_BAR_FOCUS_PRESETS.map((preset) => {
                    const isSelected = !focusIsCustom && preset === focusPreset;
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
              ) : null}

              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onToggleFocus}
                  aria-pressed={focusTimerState === 'running'}
                  className="h-8 flex-1"
                >
                  {focusTimerState === 'running' ? (
                    <>
                      <Pause size={13} strokeWidth={2.2} aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : focusTimerState === 'paused' ? (
                    <>
                      <Play size={13} strokeWidth={2.2} aria-hidden="true" />
                      <span>Resume</span>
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
                  onClick={onResetFocus}
                  aria-label="Reset focus timer"
                  title="Reset focus timer"
                  className="h-8 w-8"
                >
                  <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}

          {/* Music card connected to shared playback store */}
          {showMusicCard ? (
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
                {config.integration.musicPlaybackState ? (
                  <span
                    className={cn(
                      'shrink-0 truncate text-[11px]',
                      deviceDisconnected ? 'text-warning' : 'text-text-muted',
                    )}
                  >
                    {playbackStatusLabel}
                  </span>
                ) : null}
              </div>

              {playbackError ? (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-1.5 rounded-sm border border-danger-border bg-danger-soft px-2 py-1 text-[10px] text-danger"
                >
                  <span className="flex min-w-0 items-center gap-1 truncate">
                    <AlertCircle size={11} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                    <span className="truncate">{playbackError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={clearPlaybackError}
                    aria-label="Dismiss playback error"
                    className="shrink-0 rounded-sm p-0.5 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <X size={10} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              {config.integration.musicCurrentTrack ? (
                <div className="flex items-center gap-2.5">
                  <MusicArtwork
                    src={artwork?.isPlaceholder ? null : artwork?.protocolUrl}
                    alt={currentTitle ? `${currentTitle} artwork` : ''}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-text-primary">
                      {currentTitle ?? (isStreamLoading ? 'Loading track...' : 'No track selected')}
                    </div>
                    <div className="truncate text-[11px] text-text-secondary">
                      {hasTrack
                        ? `${currentArtist || 'Unknown artist'}${currentIsYouTube ? ' · YouTube Music' : ''}`
                        : isStreamLoading
                          ? 'Resolving audio stream...'
                          : 'Open Music to pick a track'}
                    </div>
                  </div>
                </div>
              ) : null}

              {config.integration.musicQuickControls ? (
                <>
                  <div className="flex items-center justify-center gap-3 py-0.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      disabled={!hasTrack}
                      onClick={() => {
                        void previous();
                      }}
                      aria-label="Previous track"
                      className="h-7 w-7"
                    >
                      <SkipBack size={15} strokeWidth={1.9} aria-hidden="true" />
                    </Button>

                    <Button
                      variant="primary"
                      size="md"
                      iconOnly
                      disabled={!hasTrack || isStreamLoading}
                      onClick={() => {
                        void togglePlayPause();
                      }}
                      aria-pressed={isPlaying}
                      aria-label={isStreamLoading ? 'Loading stream' : isPlaying ? 'Pause playback' : 'Play playback'}
                      className="h-9 w-9 rounded-pill"
                    >
                      {isStreamLoading ? (
                        <Loader2
                          size={16}
                          strokeWidth={2.2}
                          className={cn(shouldAnimate && 'animate-spin')}
                          aria-hidden="true"
                        />
                      ) : isPlaying ? (
                        <Pause size={16} strokeWidth={2.2} aria-hidden="true" />
                      ) : (
                        <Play size={16} strokeWidth={2.2} className="translate-x-[1px]" aria-hidden="true" />
                      )}
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      disabled={!hasTrack && queueCount === 0}
                      onClick={() => {
                        void next();
                      }}
                      aria-label="Next track"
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
                      onClick={() => {
                        void toggleMute();
                      }}
                      aria-pressed={audioMuted}
                      aria-label={audioMuted ? 'Unmute volume' : 'Mute volume'}
                      className="h-6 w-6 shrink-0"
                    >
                      {audioMuted || effectiveVolume === 0 ? (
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
                      onPointerDown={volumeSlider.handlePointerDown}
                      onChange={(event) => {
                        volumeSlider.handleChange(clampVolumePercent(Number(event.target.value)));
                      }}
                      onPointerUp={volumeSlider.handlePointerUp}
                      onPointerCancel={volumeSlider.handlePointerCancel}
                      onKeyUp={volumeSlider.handleKeyUp}
                      onBlur={volumeSlider.handleBlur}
                      aria-label="Playback volume"
                      style={{
                        background: `linear-gradient(to right, var(--color-accent-secondary) ${effectiveVolume}%, var(--color-surface-elevated) ${effectiveVolume}%)`,
                      }}
                      className={cn(
                        'orbit-volume-slider orbit-volume-slider-secondary h-1.5 w-full min-w-0 cursor-pointer rounded-pill',
                        volumeSlider.isDragging && 'transition-none',
                      )}
                    />

                    <span className="w-8 shrink-0 text-right text-[11px] font-medium text-text-secondary tabular-nums">
                      {effectiveVolume}%
                    </span>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Optional Calendar, Notifications & System Status strips */}
      {showCalendarStrip || showNotificationsStrip || showSystemStrip ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-bg/60 px-3 py-2 text-[11px] text-text-secondary">
          {showCalendarStrip ? (
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-sm hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              <Calendar size={12} strokeWidth={1.85} className="shrink-0 text-accent-secondary" aria-hidden="true" />
              <span className="truncate">
                {nextEvent
                  ? `${nextEvent.title} · ${formatOrbitBarTime(new Date(nextEvent.startAt))}`
                  : 'No upcoming events'}
              </span>
            </button>
          ) : null}
          {showNotificationsStrip ? (
            <span className="inline-flex items-center gap-1.5">
              <Bell size={12} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="tabular-nums">
                {unreadCount > 0
                  ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}`
                  : 'No unread alerts'}
              </span>
            </span>
          ) : null}
          {showSystemStrip ? (
            <button
              type="button"
              onClick={() => onNavigate('system')}
              className="inline-flex items-center gap-1.5 rounded-sm hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              <Activity size={12} strokeWidth={1.85} className="shrink-0 text-ready" aria-hidden="true" />
              <span className="tabular-nums">
                {systemSnapshot
                  ? `CPU ${Math.round(systemSnapshot.cpu.usagePercent)}% · RAM ${Math.round(systemSnapshot.memory.usagePercent)}%${systemDataSource === 'sample' ? ' (Sample)' : ''}`
                  : systemDataSource === 'sample'
                    ? 'System status (Sample)'
                    : 'System status (Live)'}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Lightweight inline quick capture */}
      {captureMode ? (
        <form
          onSubmit={handleCaptureSubmit}
          aria-label={captureMode === 'note' ? 'Quick create note' : 'Quick add task'}
          className="flex flex-col gap-2 rounded-lg border border-accent-border bg-bg/70 p-2.5"
        >
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={captureTitle}
              onChange={(event) => {
                setCaptureTitle(event.target.value);
                if (captureError) setCaptureError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  event.nativeEvent.stopPropagation();
                  closeCapture();
                }
              }}
              placeholder={
                captureMode === 'note' ? 'Note title…' : 'Task title (due today)…'
              }
              aria-label={captureMode === 'note' ? 'Quick note title' : 'Quick task title'}
              autoFocus
              className="h-8 min-w-0 flex-1 rounded-sm border border-border-subtle bg-surface px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <Button type="submit" variant="primary" size="sm" className="h-8 px-2.5">
              Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              iconOnly
              onClick={closeCapture}
              aria-label="Cancel quick capture"
              className="h-8 w-8"
            >
              <X size={13} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>

          {captureMode === 'task' ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-text-muted">Priority:</span>
              {PRIORITY_CHOICES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCapturePriority(opt.value)}
                  aria-pressed={capturePriority === opt.value}
                  className={cn(
                    'rounded-sm border px-2 py-0.5 text-[11px] font-medium transition-colors',
                    capturePriority === opt.value
                      ? 'border-accent-border bg-accent-soft text-accent'
                      : 'border-border-subtle bg-surface text-text-secondary hover:text-text-primary',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}

          {captureError ? (
            <p role="alert" className="m-0 text-[11px] text-danger">
              {captureError}
            </p>
          ) : null}
        </form>
      ) : feedback ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-md border border-ready-border bg-ready-soft px-2.5 py-1.5 text-[11px] text-ready"
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <Check size={12} strokeWidth={2.4} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{feedback.message}</span>
          </span>
          <button
            type="button"
            onClick={() => onNavigate(feedback.route)}
            className="inline-flex shrink-0 items-center gap-1 font-semibold underline-offset-2 hover:underline"
          >
            <span>Open</span>
            <ArrowRight size={11} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Quick actions footer */}
      <div className="grid grid-cols-2 gap-1 border-t border-border-subtle pt-2.5 sm:grid-cols-4">
        {QUICK_ACTIONS.filter(
          (action) =>
            action.id !== 'calendar' || config.integration.calendarShortcutAccess,
        ).map((action) => {
          const ActionIcon = action.icon;
          const isCaptureAction = action.id === 'note' || action.id === 'task';
          const isActive =
            (action.id === 'note' && captureMode === 'note') ||
            (action.id === 'task' && captureMode === 'task');
          return (
            <button
              key={action.id}
              type="button"
              aria-pressed={isCaptureAction ? isActive : undefined}
              onClick={() => {
                if (action.id === 'note') {
                  openCapture('note');
                } else if (action.id === 'task') {
                  openCapture('task');
                } else {
                  onNavigate(action.route);
                }
              }}
              className={cn(
                'flex flex-col items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                isActive
                  ? 'border-accent-border bg-accent-soft text-text-primary'
                  : 'border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <ActionIcon size={15} strokeWidth={1.8} aria-hidden="true" />
              <span className="truncate">{action.label}</span>
            </button>
          );
        })}
      </div>

      {showWidgetsFooter ? (
        <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2 text-[11px]">
          {config.integration.widgetsManageActive ? (
            <button
              type="button"
              onClick={() => {
                setWidgetSubTab('library');
                onNavigate('widgets');
              }}
              className="inline-flex items-center gap-1.5 rounded-sm font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              <LayoutGrid size={13} strokeWidth={1.85} aria-hidden="true" />
              <span>Manage Widgets</span>
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-1 text-text-muted">
            {config.integration.widgetsShowHideAll ? (
              <button
                type="button"
                aria-pressed={showWidgets}
                onClick={() => {
                  void toggleShowWidgets();
                }}
                aria-label={showWidgets ? 'Hide all widgets' : 'Show all widgets'}
                title={showWidgets ? 'Hide all widgets' : 'Show all widgets'}
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded-sm hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring',
                  !showWidgets && 'text-warning',
                )}
              >
                {showWidgets ? (
                  <Eye size={13} strokeWidth={1.85} aria-hidden="true" />
                ) : (
                  <EyeOff size={13} strokeWidth={1.85} aria-hidden="true" />
                )}
              </button>
            ) : null}
            {config.integration.widgetsManageActive ? (
              <button
                type="button"
                onClick={() => {
                  setWidgetSubTab('active');
                  onNavigate('widgets');
                }}
                aria-label="Manage active widgets stack"
                title="Active Widgets"
                className="inline-flex h-6 w-6 items-center justify-center rounded-sm hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
              >
                <Layers size={13} strokeWidth={1.85} aria-hidden="true" />
              </button>
            ) : null}
            {config.integration.widgetsArrangeDesktop ? (
              <button
                type="button"
                onClick={() => {
                  onCollapse();
                  openArrangeOverlay();
                }}
                aria-label="Arrange desktop widgets"
                title="Arrange widgets"
                className="inline-flex h-6 w-6 items-center justify-center rounded-sm hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
              >
                <Monitor size={13} strokeWidth={1.85} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2 text-[10px] text-text-muted">
        <span>
          {isSqlitePersistence() ? 'Local SQLite' : 'In-memory preview'} · Live Focus &amp; Music sync
        </span>
        <span className="hidden sm:inline">Ctrl+K / Esc</span>
      </div>
    </section>
  );
}
