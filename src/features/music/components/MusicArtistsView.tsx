import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, ImagePlus, Users } from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { getServices, isRepositoryError } from '../../../services/index.ts';
import { DEFAULT_LIBRARY_PAGE_SIZE, useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import type { MusicAlbumSummary, MusicArtistSummary, MusicTrack } from '../../../types/index.ts';
import { pluralize } from '../musicHelpers.ts';
import { ArtistArtworkModal } from './ArtistArtworkModal.tsx';
import { CollectionMoreMenu } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';
import { TrackRow } from './TrackRow.tsx';

/**
 * Paginated Artists circular grid and artist detail view (associated albums + tracks)
 * aligned with `music-artist.jpg`. Uses monotonic request sequence guards against stale fetches.
 */
export interface MusicArtistsViewProps {
  onEditMetadata?: (trackId: string) => void;
}

export function MusicArtistsView({ onEditMetadata }: MusicArtistsViewProps = {}) {
  const artistsPage = useMusicLibraryStore((s) => s.artistsPage);
  const loadingArtists = useMusicLibraryStore((s) => s.loading.artists);
  const error = useMusicLibraryStore((s) => s.error);
  const artworkByTrackId = useMusicLibraryStore((s) => s.artworkByTrackId);
  const loadArtistsPage = useMusicLibraryStore((s) => s.loadArtistsPage);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const clearError = useMusicLibraryStore((s) => s.clearError);

  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const isPlaying = usePlaybackStore((s) => s.audio.state === 'playing');
  const selectTrack = usePlaybackStore((s) => s.selectTrack);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const enqueuePriority = usePlaybackStore((s) => s.enqueuePriority);
  const enqueueRegular = usePlaybackStore((s) => s.enqueueRegular);

  const [selectedArtist, setSelectedArtist] = useState<MusicArtistSummary | null>(null);
  const [artistAlbums, setArtistAlbums] = useState<MusicAlbumSummary[]>([]);
  const [artistTracks, setArtistTracks] = useState<MusicTrack[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [editingArtwork, setEditingArtwork] = useState(false);
  const reqSeqRef = useRef(0);

  async function openArtist(artist: MusicArtistSummary) {
    const seq = ++reqSeqRef.current;
    setSelectedArtist(artist);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const { music } = getServices();
      const [albumsRes, tracksRes] = await Promise.all([
        music.listAlbums({ artistId: artist.id, limit: 100, offset: 0 }),
        music.listTracks({
          artistId: artist.id,
          sortBy: 'title',
          sortDir: 'asc',
          limit: 200,
          offset: 0,
        }),
      ]);
      if (seq !== reqSeqRef.current) return;
      setArtistAlbums(albumsRes.items);
      setArtistTracks(tracksRes.items);
      setDetailLoading(false);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setDetailLoading(false);
      setDetailError(isRepositoryError(err) ? err.message : 'Could not load artist details.');
    }
  }

  useEffect(() => {
    return () => {
      reqSeqRef.current++;
    };
  }, []);

  function handlePlayTrack(trackId: string) {
    if (currentTrackId === trackId) {
      void togglePlayPause();
    } else {
      void selectTrack(trackId, { startPlaying: true });
    }
  }

  if (selectedArtist) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              reqSeqRef.current++;
              setSelectedArtist(null);
              setArtistAlbums([]);
              setArtistTracks([]);
              setDetailError(null);
            }}
          >
            <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
            <span>Back to Artists</span>
          </Button>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <MusicArtwork
            cacheKey={selectedArtist.artworkCacheKey}
            alt={`${selectedArtist.name} artwork`}
            size="lg"
            className="h-20 w-20 rounded-pill"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">
                {selectedArtist.name}
              </h2>
              {selectedArtist.artworkSource === 'manual' ? (
                <Badge tone="ready">Custom</Badge>
              ) : selectedArtist.artworkSource === 'online' ? (
                <Badge tone="accent">Online</Badge>
              ) : null}
            </div>
            <p className="mt-1 mb-0 text-xs text-text-secondary tabular-nums">
              {selectedArtist.albumCount} {pluralize(selectedArtist.albumCount, 'album')} ·{' '}
              {selectedArtist.trackCount} {pluralize(selectedArtist.trackCount, 'track')}
            </p>
            {selectedArtist.artworkAttribution ? (
              <p className="mt-0.5 mb-0 truncate text-[11px] text-text-muted">
                {selectedArtist.artworkAttribution}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2 self-start sm:self-center">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditingArtwork(true)}
            >
              <ImagePlus size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>Edit artwork</span>
            </Button>
            <CollectionMoreMenu
              label={selectedArtist.name}
              loadTracks={async () => artistTracks}
              className="h-8 w-8"
            />
          </div>
        </div>

        <ArtistArtworkModal
          artist={editingArtwork ? selectedArtist : null}
          onClose={() => setEditingArtwork(false)}
          onUpdated={(result) => {
            setSelectedArtist((prev) =>
              prev && prev.id === result.artistId
                ? {
                    ...prev,
                    artworkCacheKey: result.cacheKey,
                    artworkSource: result.artworkSource,
                    artworkAttribution: result.artworkAttribution,
                    artworkSourceUrl: result.artworkSourceUrl,
                  }
                : prev,
            );
          }}
        />

        {detailError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
          >
            <span className="flex items-center gap-2">
              <AlertCircle size={14} strokeWidth={2} aria-hidden="true" />
              <span>{detailError}</span>
            </span>
            <Button variant="secondary" size="sm" onClick={() => void openArtist(selectedArtist)}>
              Retry
            </Button>
          </div>
        ) : null}

        {detailLoading ? (
          <div role="status" className="py-10 text-center text-sm text-text-muted">
            Loading artist details...
          </div>
        ) : (
          <>
            {artistAlbums.length > 0 ? (
              <section aria-labelledby="artist-albums-heading" className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 id="artist-albums-heading" className="m-0 text-sm font-semibold text-text-primary">
                    Albums
                  </h3>
                  <Button variant="ghost" size="sm" onClick={() => setSubView('albums')}>
                    Browse all albums
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {artistAlbums.map((album) => (
                    <div
                      key={album.id}
                      className="flex flex-col gap-1.5 rounded-lg border border-border-subtle bg-bg/40 p-2"
                    >
                      <MusicArtwork
                        cacheKey={album.artworkCacheKey}
                        alt={`${album.title} artwork`}
                        size="card"
                        variant="album"
                      />
                      <div className="truncate text-xs font-semibold text-text-primary">
                        {album.title}
                      </div>
                      <div className="text-[11px] text-text-muted tabular-nums">
                        {album.year ? `${album.year} · ` : ''}
                        {album.trackCount} {pluralize(album.trackCount, 'track')}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <section aria-labelledby="artist-tracks-heading" className="flex flex-col gap-2">
              <h3 id="artist-tracks-heading" className="m-0 text-sm font-semibold text-text-primary">
                Tracks
              </h3>
              {artistTracks.length === 0 && !detailError ? (
                <div className="rounded-lg border border-border-subtle bg-bg/40 px-6 py-8 text-center text-xs text-text-secondary">
                  No indexed tracks found for this artist.
                </div>
              ) : (
                <div className="flex flex-col gap-1" role="list" aria-label={`${selectedArtist.name} tracks`}>
                  {artistTracks.map((track) => (
                    <div key={track.id} role="listitem">
                      <TrackRow
                        track={track}
                        artwork={artworkByTrackId[track.id]}
                        isCurrent={currentTrackId === track.id}
                        isPlaying={isPlaying}
                        onPlay={handlePlayTrack}
                        onPlayNext={(id) => void enqueuePriority(id)}
                        onAddToQueue={(id) => void enqueueRegular(id)}
                        onToggleFavorite={(id) => {
                          void toggleFavorite(id).then((saved) => {
                            if (saved !== null) {
                              setArtistTracks((prev) =>
                                prev.map((t) => (t.id === id ? { ...t, isFavorite: saved } : t)),
                              );
                            }
                          });
                        }}
                        onEditMetadata={onEditMetadata}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    );
  }

  const remaining = Math.max(0, artistsPage.total - artistsPage.items.length);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">Artists</h2>
        <p className="mt-1 mb-0 text-xs text-text-secondary tabular-nums">
          {artistsPage.total} {pluralize(artistsPage.total, 'artist')}
          {artistsPage.items.length < artistsPage.total
            ? ` (showing ${artistsPage.items.length})`
            : ''}
        </p>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} aria-hidden="true" />
            <span>{error}</span>
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              clearError();
              void loadArtistsPage(true);
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}

      {loadingArtists && artistsPage.items.length === 0 ? (
        <div role="status" className="py-12 text-center text-sm text-text-muted">
          Loading artists...
        </div>
      ) : null}

      {!loadingArtists && artistsPage.items.length === 0 && !error ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-bg/40 px-6 py-12 text-center">
          <Users size={28} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
          <h3 className="m-0 text-sm font-semibold text-text-primary">No artists yet</h3>
          <p className="m-0 max-w-sm text-xs text-text-secondary">
            Artists appear automatically once tracks with metadata are indexed.
          </p>
        </div>
      ) : null}

      {artistsPage.items.length > 0 ? (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
          role="list"
          aria-label="Artists"
        >
          {artistsPage.items.map((artist) => (
            <div
              key={artist.id}
              role="listitem"
              className="group relative rounded-lg border border-transparent transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover"
            >
              <button
                type="button"
                onClick={() => void openArtist(artist)}
                className="flex w-full flex-col items-center gap-2 rounded-lg p-3 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <MusicArtwork
                  cacheKey={artist.artworkCacheKey}
                  alt={`${artist.name} artwork`}
                  size="card"
                  className="max-w-[112px] rounded-pill"
                />
                <div className="w-full min-w-0">
                  <div className="truncate text-[13px] font-semibold text-text-primary">
                    {artist.name}
                  </div>
                  <div className="text-[11px] text-text-muted tabular-nums">
                    {artist.trackCount} {pluralize(artist.trackCount, 'track')}
                  </div>
                </div>
              </button>
              <CollectionMoreMenu
                label={artist.name}
                loadTracks={async () =>
                  (
                    await getServices().music.listTracks({
                      artistId: artist.id,
                      sortBy: 'title',
                      sortDir: 'asc',
                      limit: 200,
                      offset: 0,
                    })
                  ).items
                }
                className="absolute top-2 right-2"
              />
            </div>
          ))}
        </div>
      ) : null}

      {artistsPage.hasMore ? (
        <div className="flex justify-center pt-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={loadingArtists}
            onClick={() => void loadArtistsPage(false)}
          >
            {loadingArtists
              ? 'Loading more...'
              : `Load more (${Math.min(DEFAULT_LIBRARY_PAGE_SIZE, remaining)} of ${remaining} remaining)`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
