import { Music, Pause, Play, SkipForward, Timer, X } from 'lucide-react';
import { useAppStore } from '../../stores/appStore.ts';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import { useFocusStore } from '../../stores/focusStore.ts';
import { usePlaybackStore } from '../../stores/playbackStore.ts';
import { formatClockSeconds } from '../focus/focusHelpers.ts';

/**
 * Compact persistent mini-widgets controlled by Settings > General toggles:
 * `Focus widget` ("Keep the timer visible across pages.") and
 * `Music widget` ("Keep playback controls visible across pages.").
 */
export function GlobalMiniWidgets() {
  const activeRoute = useAppStore((s) => s.activeRoute);
  const navigate = useAppStore((s) => s.navigate);
  const focusWidget = useDesktopCustomizationStore((s) => s.general.focusWidget);
  const musicWidget = useDesktopCustomizationStore((s) => s.general.musicWidget);
  const updateGeneral = useDesktopCustomizationStore((s) => s.updateGeneral);

  const timerState = useFocusStore((s) => s.timerState);
  const remainingSecs = useFocusStore((s) => s.remainingSecs);
  const startFocus = useFocusStore((s) => s.start);
  const pauseFocus = useFocusStore((s) => s.pause);
  const resumeFocus = useFocusStore((s) => s.resume);

  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const audioState = usePlaybackStore((s) => s.audio.state);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const next = usePlaybackStore((s) => s.next);

  const showFocus = focusWidget && activeRoute !== 'focus';
  const showMusic = musicWidget && activeRoute !== 'music';

  if (!showFocus && !showMusic) return null;

  function handleFocusToggle() {
    if (timerState === 'running') pauseFocus();
    else if (timerState === 'paused') resumeFocus();
    else startFocus();
  }

  return (
    <div
      aria-label="Pinned workspace widgets"
      className="fixed right-5 bottom-12 z-[var(--z-overlay)] flex flex-col items-end gap-2"
    >
      {showFocus ? (
        <div
          data-testid="global-focus-widget"
          className="flex items-center gap-2.5 rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs text-text-primary shadow-sm"
        >
          <button
            type="button"
            onClick={() => navigate('focus')}
            className="inline-flex items-center gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-focus-ring"
            title="Open Focus workspace"
          >
            <Timer size={14} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
            <span className="font-semibold tabular-nums">
              {formatClockSeconds(remainingSecs)}
            </span>
          </button>

          <button
            type="button"
            aria-label={timerState === 'running' ? 'Pause focus timer' : 'Start focus timer'}
            onClick={handleFocusToggle}
            className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border bg-bg text-text-primary hover:border-border-strong focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            {timerState === 'running' ? (
              <Pause size={12} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <Play size={12} strokeWidth={2.2} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            aria-label="Hide Focus widget"
            onClick={() => {
              void updateGeneral({ focusWidget: false });
            }}
            className="inline-flex h-5 w-5 items-center justify-center rounded-sm text-text-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <X size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {showMusic ? (
        <div
          data-testid="global-music-widget"
          className="flex max-w-[260px] items-center gap-2 rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs text-text-primary shadow-sm"
        >
          <button
            type="button"
            onClick={() => navigate('music')}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-focus-ring"
            title="Open Music workspace"
          >
            <Music size={14} strokeWidth={1.9} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate font-medium">
              {currentTitle ?? 'No track selected'}
            </span>
          </button>

          <button
            type="button"
            disabled={!currentTitle}
            aria-label={audioState === 'playing' ? 'Pause music' : 'Play music'}
            onClick={() => {
              void togglePlayPause();
            }}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-border bg-bg text-text-primary hover:border-border-strong focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-45"
          >
            {audioState === 'playing' ? (
              <Pause size={12} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <Play size={12} strokeWidth={2.2} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            disabled={!currentTitle}
            aria-label="Next track"
            onClick={() => {
              void next();
            }}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-border bg-bg text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-45"
          >
            <SkipForward size={12} strokeWidth={2} aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label="Hide Music widget"
            onClick={() => {
              void updateGeneral({ musicWidget: false });
            }}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-text-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <X size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
