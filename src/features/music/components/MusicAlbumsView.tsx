import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Disc3, Maximize2 } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import { getServices, isRepositoryError } from '../../../services/index.ts';
import { DEFAULT_LIBRARY_PAGE_SIZE, useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type { MusicAlbumSummary, MusicTrack } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { buildArtworkUrl, pluralize } from '../musicHelpers.ts';

type CatalogSourceTab = 'local' | 'youtube_music';
const ALBUMS_TAB_STORAGE_KEY = 'orbit.music.albumsSourceTab';

function readAlbumsSourceTab(): CatalogSourceTab {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'local';
    return window.localStorage.getItem(ALBUMS_TAB_STORAGE_KEY) === 'youtube_music'
      ? 'youtube_music'
      : 'local';
  } catch {
    return 'local';
  }
}

function writeAlbumsSourceTab(tab: CatalogSourceTab): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(ALBUMS_TAB_STORAGE_KEY, tab);
  } catch {
    // Ignore storage errors.
  }
}
import { ArtworkLightbox } from './ArtworkLightbox.tsx';
import { CollectionMoreMenu } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';
import { TrackRow } from './TrackRow.tsx';

/**
 * Paginated Albums grid and album detail track list aligned with `music-album.jpg`.
 * Guards async track fetches with a monotonic request counter so rapid album
 * switches never let stale responses overwrite the active selection.
 */
export interface MusicAlbumsViewProps {
  onEditMetadata?: (trackId: string) => void;
}

export function MusicAlbumsView({ onEditMetadata }: MusicAlbumsViewProps = {}) {
  const albumsPage = useMusicLibraryStore((s) => s.albumsPage);
  const loadingAlbums = useMusicLibraryStore((s) => s.loading.albums);
  const error = useMusicLibraryStore((s) => s.error);
  const artworkByTrackId = useMusicLibraryStore((s) => s.artworkByTrackId);
  const loadAlbumsPage = useMusicLibraryStore((s) => s.loadAlbumsPage);
  const pendingAlbumId = useMusicLibraryStore((s) => s.pendingAlbumId);
  const clearPendingDetail = useMusicLibraryStore((s) => s.clearPendingDetail);
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const clearError = useMusicLibraryStore((s) => s.clearError);

  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const isPlaying = usePlaybackStore((s) => s.audio.state === 'playing');
  const selectTrack = usePlaybackStore((s) => s.selectTrack);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const enqueuePriority = usePlaybackStore((s) => s.enqueuePriority);
  const enqueueRegular = usePlaybackStore((s) => s.enqueueRegular);

  const recentYtAlbums = useYouTubeStore((s) => s.recentAlbums);
  const recentYtLoading = useYouTubeStore((s) => s.recentAlbumsLoading);
  const recentYtError = useYouTubeStore((s) => s.recentError);
  const loadRecentYtAlbums = useYouTubeStore((s) => s.loadRecentAlbums);
  const openYouTubeAlbum = useYouTubeStore((s) => s.openAlbum);
  const requestYouTubeSearch = useYouTubeStore((s) => s.requestYouTubeSearch);

  const [sourceTab, setSourceTab] = useState<CatalogSourceTab>(() => readAlbumsSourceTab());
  const [selectedAlbum, setSelectedAlbum] = useState<MusicAlbumSummary | null>(null);
  const [albumTracks, setAlbumTracks] = useState<MusicTrack[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const reqSeqRef = useRef(0);

  function switchSourceTab(next: CatalogSourceTab) {
    setSourceTab(next);
    writeAlbumsSourceTab(next);
    if (next === 'youtube_music') {
      void loadRecentYtAlbums();
    }
  }

  useEffect(() => {
    if (sourceTab === 'youtube_music') {
      void loadRecentYtAlbums();
    }
  }, [sourceTab, loadRecentYtAlbums]);

  async function openAlbum(album: MusicAlbumSummary) {
    const seq = ++reqSeqRef.current;
    setSelectedAlbum(album);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const page = await getServices().music.listTracks({
        albumId: album.id,
        sortBy: 'title',
        sortDir: 'asc',
        limit: 200,
        offset: 0,
      });
      if (seq !== reqSeqRef.current) return;
      setAlbumTracks(page.items);
      setDetailLoading(false);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setDetailLoading(false);
      setDetailError(
        isRepositoryError(err) ? err.message : 'Could not load tracks for this album.',
      );
    }
  }

  useEffect(() => {
    return () => {
      reqSeqRef.current++;
    };
  }, []);

  useEffect(() => {
    if (!pendingAlbumId) return;
    let cancelled = false;
    async function resolveAndOpen(albumId: string) {
      const cached = albumsPage.items.find((a) => a.id === albumId);
      if (cached) {
        clearPendingDetail();
        void openAlbum(cached);
        return;
      }
      try {
        const res = await getServices().music.listAlbums({ limit: 500, offset: 0 });
        if (cancelled) return;
        const found = res.items.find((a) => a.id === albumId);
        clearPendingDetail();
        if (found) {
          void openAlbum(found);
        }
      } catch {
        if (!cancelled) clearPendingDetail();
      }
    }
    void resolveAndOpen(pendingAlbumId);
    return () => {
      cancelled = true;
    };
  }, [pendingAlbumId, albumsPage.items, clearPendingDetail]);

  function handlePlayTrack(trackId: string) {
    if (currentTrackId === trackId) {
      void togglePlayPause();
    } else {
      void selectTrack(trackId, { startPlaying: true });
    }
  }

  if (selectedAlbum) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              reqSeqRef.current++;
              setSelectedAlbum(null);
              setAlbumTracks([]);
              setDetailError(null);
            }}
          >
            <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
            <span>Back to Albums</span>
          </Button>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          {selectedAlbum.artworkCacheKey ? (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label={`Expand artwork for ${selectedAlbum.title}`}
              title="View full artwork"
              className="group relative h-24 w-24 shrink-0 cursor-zoom-in overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <MusicArtwork
                cacheKey={selectedAlbum.artworkCacheKey}
                alt={`${selectedAlbum.title} album artwork`}
                size="lg"
                variant="album"
                className="h-24 w-24"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-1.5 bottom-1.5 inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border-strong bg-surface text-text-primary opacity-0 shadow-card transition-opacity duration-[var(--duration-fast)] group-hover:opacity-100 group-focus-visible:opacity-100"
              >
                <Maximize2 size={12} strokeWidth={2} />
              </span>
            </button>
          ) : (
            <MusicArtwork
              cacheKey={null}
              alt={`${selectedAlbum.title} album artwork`}
              size="lg"
              variant="album"
              className="h-24 w-24"
            />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">
              {selectedAlbum.title}
            </h2>
            <p className="mt-1 mb-0 text-xs text-text-secondary">
              {selectedAlbum.albumArtist || 'Various artists'}
              {selectedAlbum.year ? ` · ${selectedAlbum.year}` : ''}
              {` · ${selectedAlbum.trackCount} ${pluralize(selectedAlbum.trackCount, 'track')}`}
            </p>
          </div>
          <CollectionMoreMenu
            label={selectedAlbum.title}
            loadTracks={async () => albumTracks}
            className="h-8 w-8 self-start sm:self-end"
          />
        </div>

        {detailError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
          >
            <span className="flex items-center gap-2">
              <AlertCircle size={14} strokeWidth={2} aria-hidden="true" />
              <span>{detailError}</span>
            </span>
            <Button variant="secondary" size="sm" onClick={() => void openAlbum(selectedAlbum)}>
              Retry
            </Button>
          </div>
        ) : null}

        {detailLoading ? (
          <div role="status" className="py-10 text-center text-sm text-text-muted">
            Loading album tracks...
          </div>
        ) : albumTracks.length === 0 && !detailError ? (
          <div className="rounded-lg border border-border-subtle bg-bg/40 px-6 py-10 text-center text-xs text-text-secondary">
            No tracks are currently indexed under this album.
          </div>
        ) : (
          <div className="flex flex-col gap-1" role="list" aria-label={`${selectedAlbum.title} tracks`}>
            {albumTracks.map((track) => (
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
                        setAlbumTracks((prev) =>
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
        <ArtworkLightbox
          open={lightboxOpen}
          src={buildArtworkUrl(selectedAlbum.artworkCacheKey)}
          title={selectedAlbum.title}
          subtitle={selectedAlbum.albumArtist || 'Various artists'}
          onClose={() => setLightboxOpen(false)}
        />
      </div>
    );
  }

  const remaining = Math.max(0, albumsPage.total - albumsPage.items.length);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">Albums</h2>
          <p className="mt-1 mb-0 text-xs text-text-secondary tabular-nums">
            {sourceTab === 'local' ? (
              <>
                {albumsPage.total} {pluralize(albumsPage.total, 'album')}
                {albumsPage.items.length < albumsPage.total
                  ? ` (showing ${albumsPage.items.length})`
                  : ''}
              </>
            ) : (
              'Recently played on YouTube Music (up to 20)'
            )}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Albums source"
          className="flex shrink-0 items-center rounded-md border border-border-subtle bg-bg/70 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={sourceTab === 'local'}
            onClick={() => switchSourceTab('local')}
            className={cn(
              'rounded-sm px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
              sourceTab === 'local'
                ? 'bg-surface-elevated text-text-primary'
                : 'text-text-muted hover:text-text-primary',
            )}
          >
            Local
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sourceTab === 'youtube_music'}
            onClick={() => switchSourceTab('youtube_music')}
            className={cn(
              'rounded-sm px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
              sourceTab === 'youtube_music'
                ? 'bg-accent-soft text-accent'
                : 'text-text-muted hover:text-text-primary',
            )}
          >
            YouTube Music
          </button>
        </div>
      </div>

      {sourceTab === 'youtube_music' ? (
        <>
          {recentYtError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
            >
              <span className="flex items-center gap-2">
                <AlertCircle size={14} strokeWidth={2} aria-hidden="true" />
                <span>{recentYtError}</span>
              </span>
              <Button variant="secondary" size="sm" onClick={() => void loadRecentYtAlbums()}>
                Retry
              </Button>
            </div>
          ) : null}

          {recentYtLoading && recentYtAlbums.length === 0 ? (
            <div role="status" className="py-12 text-center text-sm text-text-muted">
              Loading recent YouTube Music albums...
            </div>
          ) : null}

          {!recentYtLoading && recentYtAlbums.length === 0 && !recentYtError ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-bg/40 px-6 py-12 text-center">
              <Disc3 size={28} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
              <h3 className="m-0 text-sm font-semibold text-text-primary">
                No recent YouTube Music albums yet
              </h3>
              <p className="m-0 max-w-sm text-xs text-text-secondary">
                Play songs from YouTube Music search results to see their albums here (up to 20).
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => requestYouTubeSearch('Top Songs')}
              >
                Search YouTube Music
              </Button>
            </div>
          ) : null}

          {recentYtAlbums.length > 0 ? (
            <div
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
              role="list"
              aria-label="Recent YouTube Music albums"
            >
              {recentYtAlbums.map((alb) => (
                <button
                  key={alb.key}
                  type="button"
                  role="listitem"
                  onClick={() => {
                    if (alb.browseId) {
                      void openYouTubeAlbum(alb.browseId);
                    } else {
                      requestYouTubeSearch(`${alb.title} ${alb.artist}`);
                    }
                  }}
                  className="flex cursor-pointer flex-col gap-2 rounded-lg border border-transparent p-2 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                >
                  <MusicArtwork
                    src={alb.thumbnailUrl}
                    cacheKey={alb.artworkCacheKey}
                    alt={`${alb.title} cover`}
                    size="card"
                    variant="album"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-text-primary">
                      {alb.title}
                    </div>
                    <div className="truncate text-[11px] text-text-muted">{alb.artist}</div>
                  </div>
                </button>
              ))}
            </div>
          ) : null}
        </>
      ) : (
        <>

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
              void loadAlbumsPage(true);
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}

      {loadingAlbums && albumsPage.items.length === 0 ? (
        <div role="status" className="py-12 text-center text-sm text-text-muted">
          Loading albums...
        </div>
      ) : null}

      {!loadingAlbums && albumsPage.items.length === 0 && !error ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-bg/40 px-6 py-12 text-center">
          <Disc3 size={28} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
          <h3 className="m-0 text-sm font-semibold text-text-primary">No albums yet</h3>
          <p className="m-0 max-w-sm text-xs text-text-secondary">
            Albums appear automatically when local audio tracks are indexed into your library.
          </p>
        </div>
      ) : null}

      {albumsPage.items.length > 0 ? (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
          role="list"
          aria-label="Albums"
        >
          {albumsPage.items.map((album) => (
            <div
              key={album.id}
              role="listitem"
              className="group relative rounded-lg border border-transparent transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover"
            >
              <button
                type="button"
                onClick={() => void openAlbum(album)}
                className="flex w-full flex-col gap-2 rounded-lg p-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <MusicArtwork
                  cacheKey={album.artworkCacheKey}
                  alt={`${album.title} artwork`}
                  size="card"
                  variant="album"
                />
                <div className="min-w-0 pr-6">
                  <div className="truncate text-[13px] font-semibold text-text-primary">
                    {album.title}
                  </div>
                  <div className="truncate text-xs text-text-secondary">
                    {album.albumArtist || 'Various artists'}
                  </div>
                  <div className="text-[11px] text-text-muted tabular-nums">
                    {album.trackCount} {pluralize(album.trackCount, 'track')}
                  </div>
                </div>
              </button>
              <CollectionMoreMenu
                label={album.title}
                loadTracks={async () =>
                  (
                    await getServices().music.listTracks({
                      albumId: album.id,
                      sortBy: 'title',
                      sortDir: 'asc',
                      limit: 200,
                      offset: 0,
                    })
                  ).items
                }
                className="absolute right-1.5 bottom-2"
              />
            </div>
          ))}
        </div>
      ) : null}

      {albumsPage.hasMore ? (
        <div className="flex justify-center pt-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={loadingAlbums}
            onClick={() => void loadAlbumsPage(false)}
          >
            {loadingAlbums
              ? 'Loading more...'
              : `Load more (${Math.min(DEFAULT_LIBRARY_PAGE_SIZE, remaining)} of ${remaining} remaining)`}
          </Button>
        </div>
      ) : null}
        </>
      )}
    </div>
  );
}
