import { ArrowUpRight, Loader2, Music, Pause, Play } from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import { MusicArtwork } from '../../music/index.ts';

/**
 * Compact Focus Music card connected to `usePlaybackStore` (PlaybackCoordinator).
 * Omits `positionMs` subscription so 4 Hz audio ticks never re-render FocusView.
 */
export function FocusMusicCard() {
  const navigate = useAppStore((s) => s.navigate);
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const currentArtist = usePlaybackStore((s) => s.queue?.currentSnapshotArtist ?? '');
  const artwork = usePlaybackStore((s) => s.currentTrackArtwork);
  const audioState = usePlaybackStore((s) => s.audio.state);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const loadingYouTubeVideoId = useYouTubeStore((s) => s.loadingTrackVideoId);

  const hasTrack = Boolean(currentTrackId || currentTitle);
  const isPlaying = audioState === 'playing';
  const isLoading = audioState === 'loading' || loadingYouTubeVideoId !== null;

  return (
    <Card
      variant="default"
      padding="md"
      className="flex min-w-0 items-center justify-between gap-3"
    >
      {hasTrack || isLoading ? (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <MusicArtwork
              src={artwork?.isPlaceholder ? null : artwork?.protocolUrl}
              alt={currentTitle ? `${currentTitle} artwork` : ''}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-text-primary">
                Focus Music
              </div>
              <div className="truncate text-xs text-text-secondary">
                {isLoading && !currentTitle
                  ? 'Loading audio stream...'
                  : `${currentTitle ?? 'Untitled track'}${currentArtist ? ` / ${currentArtist}` : ''}`}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              iconOnly
              disabled={!hasTrack || isLoading}
              onClick={() => {
                void togglePlayPause();
              }}
              aria-pressed={isPlaying}
              aria-label={
                isLoading
                  ? 'Loading stream'
                  : isPlaying
                    ? 'Pause music'
                    : 'Play music'
              }
              className="h-9 w-9 rounded-pill"
            >
              {isLoading ? (
                <Loader2 size={15} strokeWidth={2} className="animate-spin" aria-hidden="true" />
              ) : isPlaying ? (
                <Pause size={15} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Play size={15} strokeWidth={2.2} className="translate-x-[1px]" aria-hidden="true" />
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => navigate('music')}
              aria-label="Open Music module"
              title="Open Music"
              className="h-9 w-9"
            >
              <ArrowUpRight size={16} strokeWidth={1.9} aria-hidden="true" />
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface-elevated text-text-muted">
              <Music size={18} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-text-primary">
                Focus Music
              </div>
              <div className="truncate text-xs text-text-secondary">
                No track active. Pick background audio in Music.
              </div>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => navigate('music')}
            className="shrink-0"
          >
            <span>Open Music</span>
            <ArrowUpRight size={14} strokeWidth={1.9} aria-hidden="true" />
          </Button>
        </>
      )}
    </Card>
  );
}
