import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlignLeft,
  Heart,
  ListVideo,
  Loader2,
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
import { useVolumeSlider } from '../../../hooks/useVolumeSlider.ts';
import { getServices } from '../../../services/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import { isYouTubeTrackId, type MusicFileStatus } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  clampSeekMs,
  formatDurationMs,
  nextRepeatMode,
  repeatLabel,
} from '../musicHelpers.ts';
import {
  navigateToTrackAlbumById,
  navigateToTrackArtistById,
} from '../navigationHelpers.ts';
import { TrackMoreMenu } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';
import { TrackMetadataModal } from './TrackMetadataModal.tsx';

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
  const navigate = useAppStore((s) => s.navigate);
  const activeSubView = useMusicLibraryStore((s) => s.activeSubView);
  const listeningStatsOpen = useMusicLibraryStore((s) => s.listeningStatsOpen);
  const searchOpen = useMusicLibraryStore((s) => s.searchOpen);
  const openAlbumById = useMusicLibraryStore((s) => s.openAlbumById);
  const openArtistById = useMusicLibraryStore((s) => s.openArtistById);
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const loadedTrack = useMusicLibraryStore((s) =>
    currentTrackId ? s.tracksPage.items.find((t) => t.id === currentTrackId) ?? null : null,
  );
  const trackIsFav = loadedTrack?.isFavorite ?? false;

  const [resolvedMeta, setResolvedMeta] = useState<{
    trackId: string;
    albumId: string | null;
    artistId: string | null;
    fileStatus: MusicFileStatus;
    isFavorite: boolean;
  } | null>(null);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);

  useEffect(() => {
    if (!currentTrackId) {
      setResolvedMeta(null);
      return;
    }
    if (loadedTrack) {
      setResolvedMeta({
        trackId: loadedTrack.id,
        albumId: loadedTrack.albumId,
        artistId: loadedTrack.artistId,
        fileStatus: loadedTrack.fileStatus,
        isFavorite: loadedTrack.isFavorite,
      });
      return;
    }
    let cancelled = false;
    void getServices()
      .music.getTrackById(currentTrackId)
      .then((detail) => {
        if (cancelled || !detail) return;
        setResolvedMeta({
          trackId: detail.id,
          albumId: detail.albumId,
          artistId: detail.artistId,
          fileStatus: detail.fileStatus,
          isFavorite: detail.isFavorite,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentTrackId, loadedTrack]);

  const effectiveAlbumId =
    loadedTrack?.albumId ?? (resolvedMeta?.trackId === currentTrackId ? resolvedMeta.albumId : null);
  const effectiveArtistId =
    loadedTrack?.artistId ?? (resolvedMeta?.trackId === currentTrackId ? resolvedMeta.artistId : null);
  const effectiveFileStatus: MusicFileStatus =
    loadedTrack?.fileStatus ??
    (resolvedMeta?.trackId === currentTrackId ? resolvedMeta.fileStatus : 'ready');
  const effectiveIsFavorite =
    loadedTrack?.isFavorite ??
    (resolvedMeta?.trackId === currentTrackId ? resolvedMeta.isFavorite : trackIsFav);
  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const currentArtist = usePlaybackStore((s) => s.queue?.currentSnapshotArtist ?? '');
  const shuffleEnabled = usePlaybackStore((s) => s.queue?.shuffleEnabled ?? false);
  const repeatMode = usePlaybackStore((s) => s.queue?.repeatMode ?? 'off');
  const queueCount = usePlaybackStore(
    (s) => (s.queue?.priorityItems.length ?? 0) + (s.queue?.regularItems.length ?? 0),
  );
  const audioState = usePlaybackStore((s) => s.audio.state);
  const artwork = usePlaybackStore((s) => s.currentTrackArtwork);
  const notification = usePlaybackStore((s) => s.notification);
  const error = usePlaybackStore((s) => s.error);

  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const next = usePlaybackStore((s) => s.next);
  const previous = usePlaybackStore((s) => s.previous);
  const setShuffle = usePlaybackStore((s) => s.setShuffle);
  const setRepeat = usePlaybackStore((s) => s.setRepeat);
  const toggleMute = usePlaybackStore((s) => s.toggleMute);
  const clearNotification = usePlaybackStore((s) => s.clearNotification);
  const clearError = usePlaybackStore((s) => s.clearError);

  const loadingYouTubeVideoId = useYouTubeStore((s) => s.loadingTrackVideoId);
  const hasYouTubeOverlay = useYouTubeStore((s) => s.browseTarget !== null);
  const currentIsYouTube = isYouTubeTrackId(currentTrackId);
  const volumeSlider = useVolumeSlider();
  const volumePercent = volumeSlider.displayPercent;
  const muted = volumeSlider.muted;

  async function handleTitleClick() {
    if (!currentTrackId || !currentTitle) return;
    if (currentIsYouTube) {
      await navigateToTrackAlbumById(currentTrackId, {
        title: currentTitle,
        artist: currentArtist,
      });
      return;
    }
    if (effectiveAlbumId) {
      openAlbumById(effectiveAlbumId);
      navigate('music');
    }
  }

  async function handleArtistClick() {
    if (!currentTrackId || !currentArtist) return;
    if (currentIsYouTube) {
      await navigateToTrackArtistById(currentTrackId, {
        title: currentTitle ?? undefined,
        artist: currentArtist,
      });
      return;
    }
    if (effectiveArtistId) {
      openArtistById(effectiveArtistId);
      navigate('music');
    }
  }

  const hasTrack = Boolean(currentTrackId || currentTitle);
  const isPlaying = audioState === 'playing';
  const isStreamLoading = audioState === 'loading' || loadingYouTubeVideoId !== null;
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;
  const hasAnyOverlay = hasYouTubeOverlay || listeningStatsOpen || searchOpen;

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
        {/* Left: Track artwork, clickable metadata, favorite, more actions */}
        <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
          <MusicArtwork
            src={artwork?.isPlaceholder ? null : artwork?.protocolUrl}
            alt={currentTitle ? `${currentTitle} artwork` : ''}
            size="md"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
            {currentTitle && (effectiveAlbumId || currentIsYouTube) ? (
              <button
                type="button"
                onClick={() => {
                  void handleTitleClick();
                }}
                title={`Open album for ${currentTitle}`}
                className="block w-full min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                {currentTitle}
              </button>
            ) : (
              <div className="min-w-0 truncate text-[13px] font-semibold text-text-primary">
                {currentTitle ?? (isStreamLoading ? 'Loading track...' : 'No track selected')}
              </div>
            )}
            <div className="flex min-w-0 items-center gap-1.5 overflow-hidden text-[11px] text-text-secondary">
              {hasTrack ? (
                <>
                  {effectiveArtistId || currentIsYouTube ? (
                    <button
                      type="button"
                      onClick={() => {
                        void handleArtistClick();
                      }}
                      title={`Open artist: ${currentArtist || 'Unknown artist'}`}
                      className="min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[11px] text-text-secondary hover:text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    >
                      {currentArtist || 'Unknown artist'}
                    </button>
                  ) : (
                    <span className="min-w-0 truncate">{currentArtist || 'Unknown artist'}</span>
                  )}
                  {currentIsYouTube ? (
                    <span
                      title="YouTube Music"
                      className="shrink-0 rounded-sm border border-accent-border bg-accent-soft px-1.5 py-px text-[10px] leading-tight font-medium text-accent whitespace-nowrap"
                    >
                      YT Music
                    </span>
                  ) : null}
                </>
              ) : isStreamLoading ? (
                <span className="truncate text-accent">Resolving audio stream...</span>
              ) : (
                <span className="truncate">Select a track from Your Library</span>
              )}
            </div>
          </div>
          {currentTrackId ? (
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={() => {
                  void toggleFavorite(currentTrackId);
                }}
                aria-pressed={effectiveIsFavorite}
                aria-label={effectiveIsFavorite ? 'Remove from favorites' : 'Add to favorites'}
                title={effectiveIsFavorite ? 'Remove from favorites (F)' : 'Add to favorites (F)'}
                className={cn('h-8 w-8 shrink-0', effectiveIsFavorite && 'text-danger')}
              >
                <Heart
                  size={15}
                  strokeWidth={1.9}
                  fill={effectiveIsFavorite ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </Button>
              <TrackMoreMenu
                track={{
                  id: currentTrackId,
                  title: currentTitle ?? 'Untitled',
                  isFavorite: effectiveIsFavorite,
                  fileStatus: effectiveFileStatus,
                  albumId: effectiveAlbumId,
                  artistId: effectiveArtistId,
                  artistName: currentArtist,
                }}
                preferredPlacement="top"
                onEditMetadata={currentIsYouTube ? undefined : (id) => setEditingTrackId(id)}
                onFavoriteToggled={(id, nextFav) => {
                  setResolvedMeta((prev) =>
                    prev && prev.trackId === id ? { ...prev, isFavorite: nextFav } : prev,
                  );
                }}
                className="h-8 w-8"
              />
            </div>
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
              disabled={!hasTrack || isStreamLoading}
              onClick={() => {
                void togglePlayPause();
              }}
              aria-label={isStreamLoading ? 'Loading stream' : isPlaying ? 'Pause' : 'Play'}
              title={isStreamLoading ? 'Resolving and buffering audio stream' : 'Play / Pause (Space)'}
              className="h-9 w-9 rounded-pill"
            >
              {isStreamLoading ? (
                <Loader2 size={16} strokeWidth={2.2} className="animate-spin" aria-hidden="true" />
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
            const isOnLyrics = activeRoute === 'music' && activeSubView === 'lyrics' && !hasAnyOverlay;
            const isOnQueue = activeRoute === 'music' && activeSubView === 'queue' && !hasAnyOverlay;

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
            onPointerDown={volumeSlider.handlePointerDown}
            onChange={(e) => {
              volumeSlider.handleChange(Number(e.target.value));
            }}
            onPointerUp={volumeSlider.handlePointerUp}
            onPointerCancel={volumeSlider.handlePointerCancel}
            onKeyUp={volumeSlider.handleKeyUp}
            onBlur={volumeSlider.handleBlur}
            aria-label="Playback volume"
            style={{
              background: `linear-gradient(to right, var(--color-accent) ${volumePercent}%, var(--color-surface-elevated) ${volumePercent}%)`,
            }}
            className={cn(
              'orbit-volume-slider h-1.5 w-24 shrink-0 cursor-pointer rounded-pill',
              volumeSlider.isDragging && 'transition-none',
            )}
          />
          <span className="w-8 shrink-0 text-right text-[11px] text-text-muted tabular-nums">
            {volumePercent}%
          </span>
        </div>
      </div>
      <TrackMetadataModal
        trackId={editingTrackId}
        onClose={() => setEditingTrackId(null)}
      />
    </section>
  );
}
