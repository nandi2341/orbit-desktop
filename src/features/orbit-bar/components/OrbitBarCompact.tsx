import { forwardRef, useMemo } from 'react';
import {
  Activity,
  Bell,
  Calendar,
  CheckSquare,
  ChevronDown,
  Clock,
  Loader2,
  Music,
  Timer,
} from 'lucide-react';
import { OrbitLogoMark } from '../../../components/ui/OrbitLogoMark.tsx';
import { useCalendarStore } from '../../../stores/calendarStore.ts';
import { useNotificationsStore } from '../../../stores/notificationsStore.ts';
import { useOrbitBarStore } from '../../../stores/orbitBarStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useSystemStore } from '../../../stores/systemStore.ts';
import { useTasksStore } from '../../../stores/tasksStore.ts';
import { useThemeStore } from '../../../stores/themeStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type { FocusTimerState } from '../../../types/index.ts';
import type { OrbitBarConfig } from '../../../types/orbitBar.ts';
import { cn } from '../../../utils/cn.ts';
import { formatClockSeconds, getFocusStatusMeta } from '../../focus/focusHelpers.ts';
import { computeTaskSummary } from '../../tasks/tasksHelpers.ts';
import {
  buildOrbitBarSurfaceStyle,
  getOrbitBarCompactHeightClass,
  resolveCompactModules,
} from '../orbitBarConfig.ts';
import { formatOrbitBarTime } from '../orbitBarHelpers.ts';

export interface OrbitBarCompactProps {
  expanded: boolean;
  focusTimerState: FocusTimerState;
  focusRemainingSecs: number;
  onToggle: () => void;
  panelId?: string;
  className?: string;
  configOverride?: OrbitBarConfig;
  overrideThemeTokens?: Record<string, string>;
}

/**
 * Compact Orbit Bar pill consuming applied `useOrbitBarStore` settings (or `configOverride`
 * for Live Preview). Enforces max 2 priority items beside logo (1 in compact visual mode),
 * Music auto-replacement over an idle Focus timer, and zero `backdrop-filter: blur()`.
 */
export const OrbitBarCompact = forwardRef<HTMLButtonElement, OrbitBarCompactProps>(
  function OrbitBarCompact(
    {
      expanded,
      focusTimerState,
      focusRemainingSecs,
      onToggle,
      panelId,
      className,
      configOverride,
      overrideThemeTokens,
    },
    ref,
  ) {
    const storeConfig = useOrbitBarStore((s) => s.config);
    const appReduceTransparency = useThemeStore((s) => s.reduceTransparency);
    const config = configOverride ?? storeConfig;

    const statusMeta = getFocusStatusMeta(focusTimerState);
    const statusLabel = statusMeta.label;
    const durationLabel = formatClockSeconds(focusRemainingSecs);
    // Narrow selectors omit `positionMs` so 4 Hz audio ticks never re-render the pill.
    const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
    const audioState = usePlaybackStore((s) => s.audio.state);
    const loadingYouTubeVideoId = useYouTubeStore((s) => s.loadingTrackVideoId);
    const systemCpuPercent = useSystemStore((s) => s.snapshot?.cpu.usagePercent ?? null);
    const systemDataSource = useSystemStore((s) => s.dataSource);
    const isPlaying = audioState === 'playing';
    const isStreamLoading = audioState === 'loading' || loadingYouTubeVideoId !== null;
    const deviceDisconnected = usePlaybackStore((s) => s.audio.deviceDisconnected);

    const tasks = useTasksStore((s) => s.tasks);
    const events = useCalendarStore((s) => s.events);
    const unreadCount = useNotificationsStore((s) => s.unreadCount);
    const taskSummary = useMemo(() => computeTaskSummary(tasks), [tasks]);

    const nextEvent = useMemo(() => {
      const nowMs = Date.now();
      return (
        events
          .filter((evt) => new Date(evt.endAt).getTime() >= nowMs)
          .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())[0] ??
        null
      );
    }, [events]);

    const surfaceStyle = useMemo(
      () =>
        buildOrbitBarSurfaceStyle(config, {
          appReduceTransparency,
          overrideThemeTokens,
          isExpanded: false,
        }),
      [config, appReduceTransparency, overrideThemeTokens],
    );

    const resolution = useMemo(
      () =>
        resolveCompactModules(config, {
          focusTimerState,
          isMusicActive: isPlaying || isStreamLoading,
          hasTrack: Boolean(currentTitle) || isStreamLoading,
          hasUnreadNotifications: unreadCount > 0,
        }),
      [config, focusTimerState, isPlaying, isStreamLoading, currentTitle, unreadCount],
    );

    const shouldAnimate =
      !config.behavior.pauseAllAnimations &&
      !config.behavior.reducedMotion &&
      !(config.behavior.pauseAnimationsWhenIdle && !isPlaying && !isStreamLoading);

    const currentTimeLabel = formatOrbitBarTime(new Date());

    return (
      <button
        ref={ref}
        type="button"
        data-orbit-bar-trigger="true"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-haspopup="dialog"
        aria-controls={panelId}
        title="Toggle Orbit Bar (Ctrl+K)"
        style={surfaceStyle}
        className={cn(
          'inline-flex shrink-0 items-center text-xs transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
          getOrbitBarCompactHeightClass(config.appearance.barSize),
          expanded
            ? 'border-accent-border text-text-primary'
            : 'border-border-strong text-text-primary hover:bg-surface-hover',
          className,
        )}
      >
        {resolution.showLogo ? (
          <OrbitLogoMark size={18} className="shrink-0 text-text-primary" />
        ) : null}

        {resolution.items.map((item, idx) => {
          const isCompactItem = item.mode === 'compact';
          const showDivider = resolution.showLogo || idx > 0;

          if (item.id === 'focus') {
            return (
              <span key="focus" className="flex shrink-0 items-center gap-2">
                {showDivider ? (
                  <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />
                ) : null}
                {config.integration.focusSessionStatus && !isCompactItem ? (
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-pill',
                        statusMeta.dotClass,
                      )}
                    />
                    <span
                      className={cn(
                        'font-semibold whitespace-nowrap',
                        focusTimerState === 'paused' ? 'text-warning' : 'text-text-primary',
                      )}
                    >
                      {statusLabel}
                    </span>
                  </span>
                ) : null}
                {config.integration.focusRemainingTime ? (
                  <span className="flex items-center gap-1.5 tabular-nums">
                    <Timer
                      size={13}
                      strokeWidth={1.85}
                      className="shrink-0 text-text-muted"
                      aria-hidden="true"
                    />
                    <span
                      className={cn(
                        'font-semibold whitespace-nowrap',
                        focusTimerState === 'paused'
                          ? 'text-warning'
                          : 'text-accent-secondary',
                      )}
                    >
                      {durationLabel}
                    </span>
                  </span>
                ) : null}
              </span>
            );
          }

          if (item.id === 'music') {
            return (
              <span
                key="music"
                className="flex shrink-0 items-center gap-2"
                aria-label={
                  isStreamLoading
                    ? 'Music: loading stream'
                    : `Music: ${currentTitle ?? 'Idle'} (${deviceDisconnected ? 'device disconnected' : isPlaying ? 'playing' : 'paused'})`
                }
              >
                {showDivider ? (
                  <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />
                ) : null}
                <span className="inline-flex max-w-[140px] items-center gap-1.5">
                  {isStreamLoading ? (
                    <Loader2
                      size={13}
                      strokeWidth={2}
                      className={cn(
                        'shrink-0 text-accent',
                        shouldAnimate && 'animate-spin',
                      )}
                      aria-hidden="true"
                    />
                  ) : (
                    <Music
                      size={13}
                      strokeWidth={1.85}
                      className={cn(
                        'shrink-0',
                        deviceDisconnected
                          ? 'text-warning'
                          : isPlaying
                            ? 'text-accent'
                            : 'text-text-muted',
                      )}
                      aria-hidden="true"
                    />
                  )}
                  {config.integration.musicCurrentTrack && !isCompactItem ? (
                    <span className="truncate font-medium text-text-secondary">
                      {isStreamLoading ? 'Loading…' : currentTitle}
                    </span>
                  ) : null}
                </span>
              </span>
            );
          }

          if (item.id === 'datetime') {
            return (
              <span key="datetime" className="flex shrink-0 items-center gap-1.5 tabular-nums">
                {showDivider ? (
                  <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />
                ) : null}
                <Clock size={13} strokeWidth={1.85} className="shrink-0 text-text-muted" aria-hidden="true" />
                <span className="font-semibold text-text-primary">{currentTimeLabel}</span>
              </span>
            );
          }

          if (item.id === 'tasks') {
            return (
              <span key="tasks" className="flex shrink-0 items-center gap-1.5 tabular-nums">
                {showDivider ? (
                  <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />
                ) : null}
                <CheckSquare size={13} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="font-medium text-text-secondary">
                  {taskSummary.todayCompleted}/{taskSummary.todayTotal}
                </span>
              </span>
            );
          }

          if (item.id === 'calendar') {
            return (
              <span key="calendar" className="flex max-w-[140px] shrink-0 items-center gap-1.5">
                {showDivider ? (
                  <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />
                ) : null}
                <Calendar size={13} strokeWidth={1.85} className="shrink-0 text-accent-secondary" aria-hidden="true" />
                <span className="truncate font-medium text-text-secondary">
                  {nextEvent
                    ? isCompactItem
                      ? formatOrbitBarTime(new Date(nextEvent.startAt))
                      : nextEvent.title
                    : 'No events'}
                </span>
              </span>
            );
          }

          if (item.id === 'notifications') {
            return (
              <span key="notifications" className="flex shrink-0 items-center gap-1.5">
                {showDivider ? (
                  <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />
                ) : null}
                <Bell size={13} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
                {!isCompactItem ? (
                  <span className="text-text-secondary tabular-nums">{unreadCount}</span>
                ) : null}
              </span>
            );
          }

          return (
            <span key="system" className="flex shrink-0 items-center gap-1.5 tabular-nums">
              {showDivider ? (
                <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />
              ) : null}
              <Activity size={13} strokeWidth={1.85} className="shrink-0 text-ready" aria-hidden="true" />
              {!isCompactItem ? (
                <span className="text-text-secondary">
                  {systemCpuPercent !== null
                    ? `${Math.round(systemCpuPercent)}%${systemDataSource === 'sample' ? ' Sample' : ''}`
                    : systemDataSource === 'sample'
                      ? 'Sample'
                      : 'Live'}
                </span>
              ) : null}
            </span>
          );
        })}

        <ChevronDown
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          className={cn(
            'shrink-0 text-text-secondary transition-transform duration-[var(--duration-fast)]',
            expanded && 'rotate-180',
          )}
        />
      </button>
    );
  },
);
