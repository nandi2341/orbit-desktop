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
import { toggleMusicOverlayView } from '../../../hooks/usePlaybackShortcuts.ts';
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
  const activeRoute = useAppStore((s) => s.activeRoute);
  const activeSubView = useMusicLibraryStore((s) => s.activeSubView);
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
  const artwork = usePlaybackStore((s) => s.currentTrackArtwork);
  const notification = usePlaybackStore((s) => s.notification);
  const error = usePlaybackStore((s) => s.error);

  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const next = usePlaybackStore((s) => s.next);
  const previous = usePlaybackStore((s) => s.previous);
  const setShuffle = usePlaybackStore((s) => s.setShuffle);
  const setRepeat = usePlaybackStore((s) => s.setRepeat);
  const setVolumeDraft = usePlaybackStore((s) => s.setVolumeDraft);
  const flushVolume = usePlaybackStore((s) => s.flushVolume);
  const toggleMute = usePlaybackStore((s) => s.toggleMute);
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
              title={trackIsFav ? 'Remove from favorites (F)' : 'Add to favorites (F)'}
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
              title={shuffleEnabled ? 'Disable shuffle (S)' : 'Enable shuffle (S)'}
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
              title="Previous track (Ctrl+Left)"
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
              title="Play / Pause (Space)"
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
              title="Next track (Ctrl+Right)"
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
              title={`${repeatLabel(repeatMode)} (R)`}
              aria-pressed={repeatMode !== 'off'}
              className={cn('h-7 w-7', repeatMode !== 'off' && 'text-accent-secondary')}
            >
              <RepeatIcon size={14} strokeWidth={1.85} aria-hidden="true" />
            </Button>
          </div>

          <PlayerProgressBar disabled={!hasTrack} />
        </div>

        {/* Right: Lyrics & queue toggle shortcuts & independent source volume */}
        <div className="hidden min-w-0 items-center justify-end gap-2 md:flex">
          {(() => {
            const isOnLyrics = activeRoute === 'music' && activeSubView === 'lyrics';
            const isOnQueue = activeRoute === 'music' && activeSubView === 'queue';

            return (
              <>
                <button
                  type="button"
                  onClick={() => toggleMusicOverlayView('lyrics')}
                  aria-label={isOnLyrics ? 'Close lyrics and go back' : 'Open lyrics and editor'}
                  aria-pressed={isOnLyrics}
                  title={isOnLyrics ? 'Close lyrics (L)' : 'Lyrics (L)'}
                  className={cn(
                    'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    isOnLyrics
                      ? 'border-accent-border bg-accent-soft text-accent'
                      : 'border-transparent bg-transparent text-text-muted hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  <AlignLeft
                    size={15}
                    strokeWidth={isOnLyrics ? 2.1 : 1.85}
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => toggleMusicOverlayView('queue')}
                  aria-label={isOnQueue ? 'Close queue and go back' : 'Open queue'}
                  aria-pressed={isOnQueue}
                  title={isOnQueue ? 'Close queue (Q)' : 'Queue (Q)'}
                  className={cn(
                    'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    isOnQueue
                      ? 'border-accent-border bg-accent-soft text-accent'
                      : 'border-transparent bg-transparent text-text-muted hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  <ListVideo
                    size={15}
                    strokeWidth={isOnQueue ? 2.1 : 1.85}
                    aria-hidden="true"
                  />
                </button>
              </>
            );
          })()}

          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => {
              void toggleMute();
            }}
            aria-pressed={muted}
            aria-label={muted ? 'Unmute volume' : 'Mute volume'}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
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
              setVolumeDraft(Number(e.target.value));
            }}
            onPointerUp={() => void flushVolume()}
            onKeyUp={() => void flushVolume()}
            onBlur={() => void flushVolume()}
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
