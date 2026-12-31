import { useEffect } from 'react';
import { Heart, ListEnd, ListStart, Pause, Play, SlidersHorizontal } from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import type { MusicTrack, ResolvedArtwork } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatDurationMs, MUSIC_FILE_STATUS_META } from '../musicHelpers.ts';
import { AddToPlaylistButton } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';

export interface TrackRowProps {
  track: MusicTrack;
  artwork?: ResolvedArtwork | null;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToQueue: (trackId: string) => void;
  onToggleFavorite: (trackId: string) => void;
  onEditMetadata?: (trackId: string) => void;
}

/**
 * Reusable library track row aligned with `music-library.jpg`.
 * Keeps actions limited to verified M.8.1 store operations (zero placebo controls).
 */
export function TrackRow({
  track,
  artwork,
  isCurrent,
  isPlaying,
  onPlay,
  onPlayNext,
  onAddToQueue,
  onToggleFavorite,
  onEditMetadata,
}: TrackRowProps) {
  const statusMeta = MUSIC_FILE_STATUS_META[track.fileStatus];
  const playable = statusMeta.playable;
  const resolveTrackArtwork = useMusicLibraryStore((s) => s.resolveTrackArtwork);
  const openAlbumById = useMusicLibraryStore((s) => s.openAlbumById);
  const navigate = useAppStore((s) => s.navigate);
  const artSrc = artwork ? (artwork.isPlaceholder ? null : artwork.protocolUrl) : undefined;

  // Lazily resolve Track -> Album -> Source artwork only when the track lacks a cached entry.
  // Store deduplicates in-flight requests and prevents endless retries on failure.
  useEffect(() => {
    if (artwork === undefined && !track.artworkCacheKey) {
      void resolveTrackArtwork(track.id);
    }
  }, [artwork, track.artworkCacheKey, track.id, resolveTrackArtwork]);

  return (
    <div
      aria-current={isCurrent ? 'true' : undefined}
      className={cn(
        'group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border px-2.5 py-2 transition-colors duration-[var(--duration-fast)] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_auto]',
        isCurrent
          ? 'border-accent-border bg-accent-soft'
          : 'border-transparent hover:border-border-subtle hover:bg-surface-hover',
      )}
    >
      {/* Left: Play trigger + artwork + title/artist */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          disabled={!playable}
          onClick={() => onPlay(track.id)}
          aria-label={
            !playable
              ? `${track.title} cannot be played (${statusMeta.label})`
              : isCurrent && isPlaying
                ? `Pause ${track.title}`
                : `Play ${track.title}`
          }
          title={!playable ? statusMeta.description : undefined}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-65"
        >
          <div className="relative shrink-0">
            <MusicArtwork
              src={artSrc}
              cacheKey={track.artworkCacheKey}
              alt=""
              size="sm"
            />
            {playable ? (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-0 flex items-center justify-center rounded-md bg-bg/70 text-text-primary transition-opacity',
                  isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
                )}
              >
                {isCurrent && isPlaying ? (
                  <Pause size={15} strokeWidth={2.2} />
                ) : (
                  <Play size={15} strokeWidth={2.2} className="translate-x-[1px]" />
                )}
              </span>
            ) : null}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'truncate text-[13px] font-semibold',
                  isCurrent ? 'text-accent' : 'text-text-primary',
                )}
              >
                {track.title}
              </span>
              {track.fileStatus !== 'ready' ? (
                <Badge tone={statusMeta.tone} className="shrink-0">
                  {statusMeta.label}
                </Badge>
              ) : null}
            </div>
            <div className="truncate text-xs text-text-secondary">
              {track.artistName || 'Unknown artist'}
            </div>
          </div>
        </button>
      </div>

      {/* Middle: Album (hidden on narrow windows) */}
      <div className="hidden min-w-0 lg:block">
        {track.albumId ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openAlbumById(track.albumId!);
              navigate('music');
            }}
            title={`Open album: ${track.albumTitle || 'Unknown album'}`}
            className="block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-xs text-text-muted hover:text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            {track.albumTitle || 'Unknown album'}
          </button>
        ) : (
          <span className="block truncate text-xs text-text-muted">
            {track.albumTitle || 'Unknown album'}
          </span>
        )}
      </div>

      {/* Right: Favorite, duration, Play Next, Add to Queue */}
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => onToggleFavorite(track.id)}
          aria-pressed={track.isFavorite}
          aria-label={
            track.isFavorite
              ? `Remove ${track.title} from favorites`
              : `Add ${track.title} to favorites`
          }
          className={cn('h-7 w-7', track.isFavorite && 'text-danger')}
        >
          <Heart
            size={14}
            strokeWidth={1.9}
            fill={track.isFavorite ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </Button>

        <span className="w-11 text-right text-xs text-text-muted tabular-nums">
          {formatDurationMs(track.durationMs)}
        </span>

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          disabled={!playable}
          onClick={() => onPlayNext(track.id)}
          aria-label={`Play ${track.title} next`}
          title="Play next (Priority Queue)"
          className="h-7 w-7"
        >
          <ListStart size={14} strokeWidth={1.85} aria-hidden="true" />
        </Button>

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          disabled={!playable}
          onClick={() => onAddToQueue(track.id)}
          aria-label={`Add ${track.title} to queue`}
          title="Add to queue"
          className="h-7 w-7"
        >
          <ListEnd size={14} strokeWidth={1.85} aria-hidden="true" />
        </Button>

        <AddToPlaylistButton
          trackIds={[track.id]}
          label={`Add ${track.title} to playlist`}
        />

        {onEditMetadata ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => onEditMetadata(track.id)}
            aria-label={`Edit metadata for ${track.title}`}
            title="Edit metadata"
            className="h-7 w-7"
          >
            <SlidersHorizontal size={14} strokeWidth={1.85} aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
