import { forwardRef } from 'react';
import { ChevronDown, Loader2, Music, Timer } from 'lucide-react';
import { OrbitLogoMark } from '../../../components/ui/OrbitLogoMark.tsx';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type { FocusTimerState } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatClockSeconds, getFocusStatusMeta } from '../../focus/focusHelpers.ts';

export interface OrbitBarCompactProps {
  expanded: boolean;
  focusTimerState: FocusTimerState;
  focusRemainingSecs: number;
  onToggle: () => void;
  panelId?: string;
  className?: string;
}

/**
 * Compact Orbit Bar pill aligned with `design/reference/02-orbit-bar/orbit-bar-compact.jpg`.
 * Displays ORBIT brand mark, live focus status, remaining countdown, and expand chevron.
 */
export const OrbitBarCompact = forwardRef<HTMLButtonElement, OrbitBarCompactProps>(
  function OrbitBarCompact(
    { expanded, focusTimerState, focusRemainingSecs, onToggle, panelId, className },
    ref,
  ) {
    const statusMeta = getFocusStatusMeta(focusTimerState);
    const statusLabel = statusMeta.label;
    const durationLabel = formatClockSeconds(focusRemainingSecs);
    // Narrow selectors omit `positionMs` so 4 Hz audio ticks never re-render the pill.
    const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
    const audioState = usePlaybackStore((s) => s.audio.state);
    const loadingYouTubeVideoId = useYouTubeStore((s) => s.loadingTrackVideoId);
    const isPlaying = audioState === 'playing';
    const isStreamLoading = audioState === 'loading' || loadingYouTubeVideoId !== null;
    const deviceDisconnected = usePlaybackStore((s) => s.audio.deviceDisconnected);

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
        className={cn(
          'inline-flex h-9 shrink-0 items-center gap-2.5 rounded-pill border px-3.5 text-xs shadow-card transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
          expanded
            ? 'border-accent-border bg-surface-elevated text-text-primary'
            : 'border-border-strong bg-surface text-text-primary hover:bg-surface-hover',
          className,
        )}
      >
        <OrbitLogoMark size={18} className="text-text-primary" />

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

        <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />

        <span className="flex items-center gap-1.5 tabular-nums">
          <Timer size={13} strokeWidth={1.85} className="shrink-0 text-text-muted" aria-hidden="true" />
          <span
            className={cn(
              'font-semibold whitespace-nowrap',
              focusTimerState === 'paused' ? 'text-warning' : 'text-accent-secondary',
            )}
          >
            {durationLabel}
          </span>
        </span>

        {currentTitle || isStreamLoading ? (
          <>
            <span aria-hidden="true" className="hidden h-3.5 w-px shrink-0 bg-border-subtle sm:inline-block" />
            <span
              className="hidden max-w-[140px] items-center gap-1.5 sm:inline-flex"
              aria-label={
                isStreamLoading
                  ? 'Music: loading stream'
                  : `Music: ${currentTitle} (${deviceDisconnected ? 'device disconnected' : isPlaying ? 'playing' : 'paused'})`
              }
            >
              {isStreamLoading ? (
                <Loader2
                  size={13}
                  strokeWidth={2}
                  className="shrink-0 animate-spin text-accent"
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
              <span className="truncate font-medium text-text-secondary">
                {isStreamLoading ? 'Loading…' : currentTitle}
              </span>
            </span>
          </>
        ) : null}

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
