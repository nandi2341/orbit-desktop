import {
  AlertCircle,
  AlignLeft,
  Heart,
  ListVideo,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { cn } from '../../../utils/cn.ts';
import {
  clampSeekMs,
  formatDurationMs,
  formatPlaybackStateLabel,
  nextRepeatMode,
  repeatLabel,
} from '../musicHelpers.ts';
import { MusicArtwork } from './MusicArtwork.tsx';

/**
 * Isolated seek/time component subscribing strictly to position and duration so
 * 4 Hz audio-state ticks never re-render MusicView or library rows.
 */
function PlayerProgressBar({ disabled }: { disabled: boolean }) {
  const positionMs = usePlaybackStore((s) => s.audio.positionMs);
  const durationMs = usePlaybackStore(
    (s) => s.audio.durationMs ?? s.queue?.currentSnapshotDurationMs ?? null,
  );
  const seek = usePlaybackStore((s) => s.seek);

  const maxMs = durationMs && durationMs > 0 ? durationMs : 0;
  const currentMs = clampSeekMs(positionMs, maxMs > 0 ? maxMs : null);

  return (
    <div className="flex w-full min-w-0 items-center gap-2">
      <span className="w-10 shrink-0 text-right text-[11px] text-text-muted tabular-nums">
        {formatDurationMs(currentMs)}
      </span>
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
        className="h-1.5 w-full min-w-0 cursor-pointer rounded-pill bg-surface-elevated accent-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
      />
      <span className="w-10 shrink-0 text-left text-[11px] text-text-muted tabular-nums">
        {formatDurationMs(maxMs > 0 ? maxMs : null)}
      </span>
    </div>
  );
}

/**
 * Adaptive persistent bottom player bar mounted inside AppShell.
 * Uses semantic design tokens only (no backdrop blur, protecting Intel HD Graphics 530).
 */
export function PersistentPlayerBar() {
  const navigate = useAppStore((s) => s.navigate);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const trackIsFav = useMusicLibraryStore((s) =>
    currentTrackId
      ? (s.tracksPage.items.find((t) => t.id === currentTrackId)?.isFavorite ?? false)
      : false,
  );
  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const currentArtist = usePlaybackStore((s) => s.queue?.currentSnapshotArtist ?? '');
  const shuffleEnabled = usePlaybackStore((s) => s.queue?.shuffleEnabled ?? false);
  const repeatMode = usePlaybackStore((s) => s.queue?.repeatMode ?? 'off');
  const queueCount = usePlaybackStore(
    (s) => (s.queue?.priorityItems.length ?? 0) + (s.queue?.regularItems.length ?? 0),
  );
  const audioState = usePlaybackStore((s) => s.audio.state);
  const deviceDisconnected = usePlaybackStore((s) => s.audio.deviceDisconnected);
  const volume = usePlaybackStore((s) => s.audio.volume);
  const muted = usePlaybackStore((s) => s.audio.muted);
  const activeSourceId = usePlaybackStore((s) => s.activeSourceId);
  const artwork = usePlaybackStore((s) => s.currentTrackArtwork);
  const notification = usePlaybackStore((s) => s.notification);
  const error = usePlaybackStore((s) => s.error);

  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const next = usePlaybackStore((s) => s.next);
  const previous = usePlaybackStore((s) => s.previous);
  const setShuffle = usePlaybackStore((s) => s.setShuffle);
  const setRepeat = usePlaybackStore((s) => s.setRepeat);
  const setSourceVolume = usePlaybackStore((s) => s.setSourceVolume);
  const clearNotification = usePlaybackStore((s) => s.clearNotification);
  const clearError = usePlaybackStore((s) => s.clearError);

  const hasTrack = Boolean(currentTrackId || currentTitle);
  const isPlaying = audioState === 'playing';
  const volumePercent = muted ? 0 : Math.round(volume * 100);
  const stateLabel = formatPlaybackStateLabel(audioState, deviceDisconnected);
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;

  const bannerText = error ?? notification;
  const isErrorBanner = Boolean(error);

  return (
    <section
      aria-label="Persistent music player"
      className="flex shrink-0 flex-col border-t border-border-subtle bg-surface text-text-primary"
    >
      {bannerText ? (
        <div
          role={isErrorBanner ? 'alert' : 'status'}
          className={cn(
            'flex items-center justify-between gap-2 border-b px-4 py-1.5 text-xs',
            isErrorBanner
              ? 'border-danger-border bg-danger-soft text-danger'
              : 'border-border-subtle bg-surface-elevated/60 text-text-secondary',
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {isErrorBanner ? (
              <AlertCircle size={13} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            ) : null}
            <span className="truncate">{bannerText}</span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => (isErrorBanner ? clearError() : clearNotification())}
            aria-label="Dismiss playback notice"
            className="h-6 w-6"
          >
            <X size={12} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 px-4 py-2.5 md:grid md:grid-cols-[minmax(0,1fr)_minmax(280px,1.5fr)_minmax(0,1fr)] md:items-center md:gap-4">
        {/* Left: Track artwork, metadata, favorite */}
        <div className="flex min-w-0 items-center gap-3">
          <MusicArtwork
            src={artwork?.isPlaceholder ? null : artwork?.protocolUrl}
            alt={currentTitle ? `${currentTitle} artwork` : ''}
            size="md"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold text-text-primary">
              {currentTitle ?? 'No track selected'}
            </div>
            <div className="truncate text-[11px] text-text-secondary">
              {hasTrack
                ? `${currentArtist || 'Unknown artist'} · ${stateLabel}`
                : 'Select a track from Your Library'}
            </div>
          </div>
          {currentTrackId ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => {
                void toggleFavorite(currentTrackId);
              }}
              aria-pressed={trackIsFav}
              aria-label={trackIsFav ? 'Remove from favorites' : 'Add to favorites'}
              className={cn('h-8 w-8 shrink-0', trackIsFav && 'text-danger')}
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

        {/* Center: Transport controls + isolated seek bar */}
        <div className="flex min-w-0 flex-col items-center gap-1">
          <div className="flex items-center gap-2">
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

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => {
                void setRepeat(nextRepeatMode(repeatMode));
              }}
              aria-label={repeatLabel(repeatMode)}
              aria-pressed={repeatMode !== 'off'}
              className={cn('h-7 w-7', repeatMode !== 'off' && 'text-accent-secondary')}
            >
              <RepeatIcon size={14} strokeWidth={1.85} aria-hidden="true" />
            </Button>
          </div>

          <PlayerProgressBar disabled={!hasTrack} />
        </div>

        {/* Right: Lyrics & queue shortcuts & independent source volume */}
        <div className="hidden min-w-0 items-center justify-end gap-2 md:flex">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => {
              setSubView('lyrics');
              navigate('music');
            }}
            aria-label="Open lyrics and editor"
            title="Open lyrics and editor"
            className="h-8 w-8 shrink-0"
          >
            <AlignLeft size={15} strokeWidth={1.85} aria-hidden="true" />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => {
              setSubView('queue');
              navigate('music');
            }}
            aria-label="Open queue"
            title="Open queue"
            className="h-8 w-8 shrink-0"
          >
            <ListVideo size={15} strokeWidth={1.85} aria-hidden="true" />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => {
              void setSourceVolume(activeSourceId, Math.round(volume * 100), !muted);
            }}
            aria-pressed={muted}
            aria-label={muted ? 'Unmute volume' : 'Mute volume'}
            className="h-8 w-8 shrink-0"
          >
            {muted || volumePercent === 0 ? (
              <VolumeX size={15} strokeWidth={1.85} aria-hidden="true" />
            ) : (
              <Volume2 size={15} strokeWidth={1.85} aria-hidden="true" />
            )}
          </Button>

          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={volumePercent}
            onChange={(e) => {
              const nextVol = Number(e.target.value);
              void setSourceVolume(activeSourceId, nextVol, nextVol === 0 ? true : false);
            }}
            aria-label="Playback volume"
            className="h-1.5 w-24 shrink-0 cursor-pointer rounded-pill bg-surface-elevated accent-[var(--color-accent)]"
          />
          <span className="w-8 shrink-0 text-right text-[11px] text-text-muted tabular-nums">
            {volumePercent}%
          </span>
        </div>
      </div>
    </section>
  );
}
