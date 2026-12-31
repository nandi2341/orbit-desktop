import { useEffect, useState } from 'react';
import { BarChart3, ChevronRight, Music, Play } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import { getServices } from '../../../services/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import type { ListeningStatsSummary } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatListenedShort } from '../listeningStatsHelpers.ts';
import { TrackMoreMenu } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';
import { PlaylistArtwork } from './PlaylistArtwork.tsx';
import { TrackRow } from './TrackRow.tsx';

/**
 * Music Home overview aligned with `design/reference/06-music/music-home.jpg`.
 * Displays real persisted data only (Listening Stats summary, Recently Played,
 * Playlists, Favorite Tracks) with honest empty states guiding users to Your Library
 * (R-17, R-27, R-38).
 */
export interface MusicHomeViewProps {
  onEditMetadata?: (trackId: string) => void;
  onOpenListeningStats?: () => void;
}

export function MusicHomeView({
  onEditMetadata,
  onOpenListeningStats,
}: MusicHomeViewProps) {
  const recentlyPlayed = usePlaybackStore((s) => s.recentlyPlayed);
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const isPlaying = usePlaybackStore((s) => s.audio.state === 'playing');
  const selectTrack = usePlaybackStore((s) => s.selectTrack);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const enqueuePriority = usePlaybackStore((s) => s.enqueuePriority);
  const enqueueRegular = usePlaybackStore((s) => s.enqueueRegular);

  const playlists = useMusicLibraryStore((s) => s.playlists);
  const tracks = useMusicLibraryStore((s) => s.tracksPage.items);
  const artworkByTrackId = useMusicLibraryStore((s) => s.artworkByTrackId);
  const hydrating = useMusicLibraryStore((s) => s.loading.hydrating);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const resolveTrackArtwork = useMusicLibraryStore((s) => s.resolveTrackArtwork);

  const [statsSummary, setStatsSummary] = useState<ListeningStatsSummary | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatsLoading(true);
    setStatsError(false);
    void getServices()
      .listeningStats.getSummary('week', 'all')
      .then((summary) => {
        if (!cancelled) setStatsSummary(summary);
      })
      .catch(() => {
        if (!cancelled) setStatsError(true);
      })
      .finally(() => {
        if (!cancelled) setStatsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [recentlyPlayed.length, currentTrackId]);

  useEffect(() => {
    for (const entry of recentlyPlayed.slice(0, 6)) {
      if (artworkByTrackId[entry.trackId] === undefined) {
        void resolveTrackArtwork(entry.trackId);
      }
    }
  }, [recentlyPlayed, artworkByTrackId, resolveTrackArtwork]);

  const favoriteTracks = tracks.filter((t) => t.isFavorite).slice(0, 5);
  const hasAnyContent =
    recentlyPlayed.length > 0 || playlists.length > 0 || favoriteTracks.length > 0;

  function handlePlayTrack(trackId: string) {
    if (currentTrackId === trackId) {
      void togglePlayPause();
    } else {
      void selectTrack(trackId, { startPlaying: true });
    }
  }

  if (hydrating && !hasAnyContent) {
    return (
      <div role="status" className="py-12 text-center text-sm text-text-muted">
        Loading your music workspace...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">Home</h2>
        <p className="mt-1 mb-0 text-xs text-text-secondary">
          Recent listening, playlists, and favorite tracks from your local library.
        </p>
      </div>

      {/* Listening stats quick card (2x2) */}
      <button
        type="button"
        onClick={onOpenListeningStats}
        disabled={!onOpenListeningStats}
        aria-label="Open Listening stats details"
        className="group flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg/50 p-4 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 size={16} strokeWidth={2} className="text-accent" aria-hidden="true" />
            <span className="text-sm font-semibold text-text-primary">Listening stats</span>
            <span className="text-xs text-text-muted">Last 7 days</span>
          </div>
          <span className="flex items-center gap-0.5 text-xs font-medium text-text-secondary group-hover:text-text-primary">
            <span>Details</span>
            <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
          </span>
        </div>

        {statsError ? (
          <p className="m-0 text-xs text-text-muted">
            Stats temporarily unavailable. Open to retry.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-x-6 gap-y-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-text-muted">Plays</div>
              <div className="mt-0.5 text-lg font-bold text-text-primary tabular-nums">
                {statsLoading && !statsSummary ? '--' : (statsSummary?.totalPlays ?? 0)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-text-muted">Listened</div>
              <div className="mt-0.5 text-lg font-bold text-text-primary tabular-nums">
                {statsLoading && !statsSummary
                  ? '--'
                  : formatListenedShort(statsSummary?.totalListenedMs ?? 0)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-text-muted">Explored</div>
              <div className="mt-0.5 text-lg font-bold text-text-primary tabular-nums">
                {statsLoading && !statsSummary ? '--' : (statsSummary?.exploredTracks ?? 0)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-text-muted">Top track</div>
              <div className="mt-0.5 truncate text-sm font-semibold text-text-primary">
                {statsLoading && !statsSummary
                  ? '--'
                  : (statsSummary?.topTrack?.title ?? 'None yet')}
              </div>
            </div>
          </div>
        )}
      </button>

      {!hasAnyContent ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-border-subtle bg-bg/40 px-6 py-12 text-center">
          <Music size={28} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
          <div className="max-w-sm">
            <h3 className="m-0 text-sm font-semibold text-text-primary">
              No recent listening yet
            </h3>
            <p className="mt-1 mb-0 text-xs text-text-secondary">
              Play a track from Your Library to populate Recently Played, or register a local
              folder in Sources to index tracks.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button variant="primary" size="sm" onClick={() => setSubView('sources')}>
              Open Sources
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setSubView('library')}>
              Open Your Library
            </Button>
          </div>
        </div>
      ) : null}

      {/* Recently Played */}
      {recentlyPlayed.length > 0 ? (
        <section aria-labelledby="music-home-recent-heading" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3
              id="music-home-recent-heading"
              className="m-0 text-sm font-semibold text-text-primary"
            >
              Recently Played
            </h3>
            <Button variant="ghost" size="sm" onClick={() => setSubView('library')}>
              View library
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            {recentlyPlayed.slice(0, 6).map((entry) => {
              const art = artworkByTrackId[entry.trackId];
              const isCurrent = currentTrackId === entry.trackId;
              const existingTrack = tracks.find((t) => t.id === entry.trackId);
              const menuTrack = existingTrack ?? {
                id: entry.trackId,
                title: entry.snapshotTitle,
                isFavorite: false,
                fileStatus: 'ready' as const,
              };
              return (
                <div
                  key={entry.trackId}
                  aria-current={isCurrent ? 'true' : undefined}
                  className={cn(
                    'group relative flex flex-col gap-2 rounded-lg border p-2 text-left transition-colors duration-[var(--duration-fast)]',
                    isCurrent
                      ? 'border-accent-border bg-accent-soft'
                      : 'border-transparent hover:border-border-subtle hover:bg-surface-hover',
                  )}
                >
                  <div className="relative w-full">
                    <button
                      type="button"
                      onClick={() => handlePlayTrack(entry.trackId)}
                      aria-label={`Play ${entry.snapshotTitle}`}
                      className="block w-full overflow-hidden rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    >
                      <MusicArtwork
                        src={art ? (art.isPlaceholder ? null : art.protocolUrl) : undefined}
                        alt={`${entry.snapshotTitle} artwork`}
                        size="card"
                        variant="album"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute bottom-2 left-2 flex h-8 w-8 items-center justify-center rounded-pill bg-accent text-text-on-accent opacity-0 shadow-card transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                      >
                        <Play size={14} strokeWidth={2.2} className="translate-x-[1px]" />
                      </span>
                    </button>
                    <TrackMoreMenu
                      track={menuTrack}
                      onEditMetadata={onEditMetadata}
                      className="absolute right-2 bottom-2 h-7 w-7 rounded-sm border border-border-strong bg-surface text-text-primary shadow-card hover:bg-surface-elevated"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePlayTrack(entry.trackId)}
                    className="min-w-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    <div
                      className={cn(
                        'truncate text-[13px] font-semibold',
                        isCurrent ? 'text-accent' : 'text-text-primary',
                      )}
                    >
                      {entry.snapshotTitle}
                    </div>
                    <div className="truncate text-xs text-text-secondary">
                      {entry.snapshotArtist || 'Unknown artist'}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Your Playlists */}
      {playlists.length > 0 ? (
        <section aria-labelledby="music-home-playlists-heading" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3
              id="music-home-playlists-heading"
              className="m-0 text-sm font-semibold text-text-primary"
            >
              Your Playlists
            </h3>
            <Button variant="ghost" size="sm" onClick={() => setSubView('playlists')}>
              View playlists
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {playlists.slice(0, 6).map((playlist) => (
              <button
                key={playlist.id}
                type="button"
                onClick={() => setSubView('playlists')}
                className="flex items-center gap-3 rounded-lg border border-border-subtle bg-bg/40 p-2.5 text-left transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <PlaylistArtwork
                  playlistId={playlist.id}
                  customArtworkCacheKey={playlist.customArtworkCacheKey}
                  alt={`${playlist.name} artwork`}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-text-primary">
                    {playlist.name}
                  </div>
                  <div className="text-xs text-text-muted tabular-nums">
                    {playlist.entryCount} {playlist.entryCount === 1 ? 'track' : 'tracks'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Favorite Tracks */}
      {favoriteTracks.length > 0 ? (
        <section aria-labelledby="music-home-favorites-heading" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3
              id="music-home-favorites-heading"
              className="m-0 text-sm font-semibold text-text-primary"
            >
              Favorite Tracks
            </h3>
            <Button variant="ghost" size="sm" onClick={() => setSubView('library')}>
              View all
            </Button>
          </div>
          <div className="flex flex-col gap-1">
            {favoriteTracks.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                artwork={artworkByTrackId[track.id]}
                isCurrent={currentTrackId === track.id}
                isPlaying={isPlaying}
                onPlay={handlePlayTrack}
                onPlayNext={(id) => void enqueuePriority(id)}
                onAddToQueue={(id) => void enqueueRegular(id)}
                onToggleFavorite={(id) => void toggleFavorite(id)}
                onEditMetadata={onEditMetadata}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
