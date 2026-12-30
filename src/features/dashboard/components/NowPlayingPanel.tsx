import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Heart,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { Badge, Button, Card } from '../../../components/ui/index.ts';
import { getServices } from '../../../services/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { cn } from '../../../utils/cn.ts';
import {
  clampSeekMs,
  formatDurationMs,
  formatPlaybackStateLabel,
  MUSIC_FILE_STATUS_META,
  MusicArtwork,
  nextRepeatMode,
  repeatLabel,
} from '../../music/index.ts';

/**
 * Isolated seek/progress bar subscribing strictly to position and duration so
 * 4 Hz audio-state ticks never re-render NowPlayingPanel or DashboardView.
 */
function DashboardProgressBar({ disabled }: { disabled: boolean }) {
  const positionMs = usePlaybackStore((s) => s.audio.positionMs);
  const durationMs = usePlaybackStore(
    (s) => s.audio.durationMs ?? s.queue?.currentSnapshotDurationMs ?? null,
  );
  const seek = usePlaybackStore((s) => s.seek);

  const maxMs = durationMs && durationMs > 0 ? durationMs : 0;
  const currentMs = clampSeekMs(positionMs, maxMs > 0 ? maxMs : null);

  return (
    <div className="flex flex-col gap-1">
      <input
        type="range"
        min={0}
        max={maxMs > 0 ? maxMs : 1}
        step={500}
        value={maxMs > 0 ? currentMs : 0}
        disabled={disabled || maxMs <= 0}
        onChange={(e) => {
          void seek(Number(e.target.value));
        }}
        aria-label="Track playback position"
        className="h-1.5 w-full min-w-0 cursor-pointer rounded-pill bg-surface-elevated accent-[var(--color-accent-secondary)] disabled:cursor-not-allowed disabled:opacity-50"
      />
      <div className="flex items-center justify-between text-[10px] text-text-muted tabular-nums">
        <span>{formatDurationMs(maxMs > 0 ? currentMs : null)}</span>
        <span>{formatDurationMs(maxMs > 0 ? maxMs : null)}</span>
      </div>
    </div>
  );
}

/**
 * Dashboard Now Playing panel wired directly to shared `usePlaybackStore` and
 * `useMusicLibraryStore` state. Preserves Dashboard layout while replacing
 * Phase 2 preview music state with live playback controls and honest states.
 */
export function NowPlayingPanel() {
  const navigate = useAppStore((state) => state.navigate);

  const initialized = usePlaybackStore((s) => s.initialized);
  const loading = usePlaybackStore((s) => s.loading);
  const error = usePlaybackStore((s) => s.error);
  const notification = usePlaybackStore((s) => s.notification);
  const activeSourceId = usePlaybackStore((s) => s.activeSourceId);
  const sources = usePlaybackStore((s) => s.sources);
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const currentArtist = usePlaybackStore((s) => s.queue?.currentSnapshotArtist ?? '');
  const shuffleEnabled = usePlaybackStore((s) => s.queue?.shuffleEnabled ?? false);
  const repeatMode = usePlaybackStore((s) => s.queue?.repeatMode ?? 'off');
  const queueCount = usePlaybackStore(
    (s) => (s.queue?.priorityItems.length ?? 0) + (s.queue?.regularItems.length ?? 0),
  );
  const restoredPaused = usePlaybackStore((s) => s.restoredPaused);
  const audioState = usePlaybackStore((s) => s.audio.state);
  const deviceDisconnected = usePlaybackStore((s) => s.audio.deviceDisconnected);
  const artwork = usePlaybackStore((s) => s.currentTrackArtwork);

  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const next = usePlaybackStore((s) => s.next);
  const previous = usePlaybackStore((s) => s.previous);
  const setShuffle = usePlaybackStore((s) => s.setShuffle);
  const setRepeat = usePlaybackStore((s) => s.setRepeat);
  const clearError = usePlaybackStore((s) => s.clearError);
  const clearNotification = usePlaybackStore((s) => s.clearNotification);

  const libraryTrack = useMusicLibraryStore((s) =>
    currentTrackId ? s.tracksPage.items.find((t) => t.id === currentTrackId) ?? null : null,
  );
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);

  const [fetchedFavorite, setFetchedFavorite] = useState<{
    trackId: string;
    isFavorite: boolean;
  } | null>(null);

  useEffect(() => {
    if (!currentTrackId || libraryTrack) return;
    let cancelled = false;
    void getServices()
      .music.getTrackById(currentTrackId)
      .then((detail) => {
        if (!cancelled && detail) {
          setFetchedFavorite({ trackId: currentTrackId, isFavorite: detail.isFavorite });
        }
      })
      .catch(() => {
        // Leave favorite state unknown without interrupting playback.
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrackId, libraryTrack]);

  const hasTrack = Boolean(currentTrackId || currentTitle);
  const isPlaying = audioState === 'playing';
  const activeSourceLabel =
    sources.find((s) => s.id === activeSourceId)?.displayName ?? 'Local Library';
  const stateLabel = formatPlaybackStateLabel(audioState, deviceDisconnected);
  const fileStatusMeta =
    libraryTrack && libraryTrack.fileStatus !== 'ready'
      ? MUSIC_FILE_STATUS_META[libraryTrack.fileStatus]
      : null;
  const trackIsFav = libraryTrack
    ? libraryTrack.isFavorite
    : fetchedFavorite?.trackId === currentTrackId
      ? fetchedFavorite.isFavorite
      : false;
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;
  const bannerText = error ?? notification;
  const isErrorBanner = Boolean(error);

  return (
    <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Music size={16} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
          <h3 className="truncate text-[15px] font-semibold text-text-primary">Now Playing</h3>
        </div>

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => navigate('music')}
          aria-label="Open Music workspace"
          title="Open Music"
          className="h-7 w-7"
        >
          <ArrowUpRight size={15} strokeWidth={1.9} aria-hidden="true" />
        </Button>
      </div>

      {bannerText ? (
        <div
          role={isErrorBanner ? 'alert' : 'status'}
          className={cn(
            'flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px]',
            isErrorBanner
              ? 'border-danger-border bg-danger-soft text-danger'
              : 'border-border-subtle bg-bg/60 text-text-secondary',
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {isErrorBanner ? (
              <AlertCircle size={12} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            ) : null}
            <span className="truncate">{bannerText}</span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => (isErrorBanner ? clearError() : clearNotification())}
            aria-label="Dismiss playback notice"
            className="h-5 w-5 shrink-0"
          >
            <X size={11} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {loading && !initialized ? (
        <div role="status" className="py-5 text-center text-xs text-text-muted">
          Loading playback state...
        </div>
      ) : !hasTrack ? (
        <div className="flex flex-col items-start gap-2.5 rounded-md border border-border-subtle bg-bg/40 p-3">
          <div className="flex items-center gap-3">
            <MusicArtwork src={null} alt="" size="md" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-text-primary">No track selected</div>
              <div className="text-xs text-text-secondary">
                {activeSourceLabel} · {stateLabel}
              </div>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate('music')}>
            Open Music Workspace
          </Button>
        </div>
      ) : (
        <>
          {/* Track metadata + Decision 1B artwork */}
          <div className="flex items-center gap-3">
            <MusicArtwork
              src={artwork?.isPlaceholder ? null : artwork?.protocolUrl}
              alt={currentTitle ? `${currentTitle} artwork` : ''}
              size="md"
            />

            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-text-primary">
                {currentTitle ?? 'Untitled track'}
              </div>
              <div className="truncate text-xs text-text-secondary">
                {currentArtist || 'Unknown artist'}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                <span>
                  {stateLabel}
                  {restoredPaused && audioState === 'paused' ? ' (restored)' : ''}
                </span>
                {fileStatusMeta ? (
                  <Badge tone={fileStatusMeta.tone}>{fileStatusMeta.label}</Badge>
                ) : deviceDisconnected ? (
                  <Badge tone="warning">Disconnected</Badge>
                ) : null}
              </div>
            </div>

            {currentTrackId ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={() => {
                  void toggleFavorite(currentTrackId).then((saved) => {
                    if (saved !== null) {
                      setFetchedFavorite({ trackId: currentTrackId, isFavorite: saved });
                    }
                  });
                }}
                aria-pressed={trackIsFav}
                aria-label={trackIsFav ? 'Remove from favorites' : 'Add to favorites'}
                className={cn('h-7 w-7 shrink-0', trackIsFav && 'text-danger')}
              >
                <Heart
                  size={15}
                  strokeWidth={1.9}
                  fill={trackIsFav ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </Button>
            ) : null}
          </div>

          <DashboardProgressBar disabled={!hasTrack || Boolean(fileStatusMeta && !fileStatusMeta.playable)} />
        </>
      )}

      {/* Transport controls wired to PlaybackCoordinator */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => {
            void setShuffle(!shuffleEnabled);
          }}
          aria-pressed={shuffleEnabled}
          aria-label={shuffleEnabled ? 'Disable shuffle' : 'Enable shuffle'}
          className={cn('h-7 w-7', shuffleEnabled && 'text-accent-secondary')}
        >
          <Shuffle size={14} strokeWidth={1.85} aria-hidden="true" />
        </Button>

        <div className="flex items-center gap-2">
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
            disabled={!hasTrack}
            onClick={() => {
              void togglePlayPause();
            }}
            aria-pressed={isPlaying}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="h-9 w-9 rounded-pill"
          >
            {isPlaying ? (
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

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => {
            void setRepeat(nextRepeatMode(repeatMode));
          }}
          aria-pressed={repeatMode !== 'off'}
          aria-label={repeatLabel(repeatMode)}
          className={cn('h-7 w-7', repeatMode !== 'off' && 'text-accent-secondary')}
        >
          <RepeatIcon size={14} strokeWidth={1.85} aria-hidden="true" />
        </Button>
      </div>
    </Card>
  );
}
