import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownAZ,
  ArrowLeft,
  ArrowUpAZ,
  ImagePlus,
  Users,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { getServices, isRepositoryError } from '../../../services/index.ts';
import { DEFAULT_LIBRARY_PAGE_SIZE, useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type {
  MusicAlbumSummary,
  MusicArtistSummary,
  MusicSortDirection,
  MusicTrack,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { pluralize } from '../musicHelpers.ts';

type CatalogSourceTab = 'local' | 'youtube_music';
const ARTISTS_TAB_STORAGE_KEY = 'orbit.music.artistsSourceTab';

function readArtistsSourceTab(): CatalogSourceTab {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'local';
    return window.localStorage.getItem(ARTISTS_TAB_STORAGE_KEY) === 'youtube_music'
      ? 'youtube_music'
      : 'local';
  } catch {
    return 'local';
  }
}

function writeArtistsSourceTab(tab: CatalogSourceTab): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(ARTISTS_TAB_STORAGE_KEY, tab);
  } catch {
    // Ignore storage errors.
  }
}
import { ArtistArtworkModal } from './ArtistArtworkModal.tsx';
import { CollectionMoreMenu } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';
import { TrackRow } from './TrackRow.tsx';

type ArtistAlbumSortBy = 'year' | 'title' | 'track_count';
type ArtistTrackSortBy = 'title' | 'album' | 'duration' | 'created_at';

interface ArtistDetailSortPrefs {
  albumBy: ArtistAlbumSortBy;
  albumDir: MusicSortDirection;
  trackBy: ArtistTrackSortBy;
  trackDir: MusicSortDirection;
}

const ARTIST_SORT_STORAGE_KEY = 'orbit.music.artistDetailSort';
const VALID_ALBUM_SORTS: readonly ArtistAlbumSortBy[] = ['year', 'title', 'track_count'];
const VALID_TRACK_SORTS: readonly ArtistTrackSortBy[] = ['title', 'album', 'duration', 'created_at'];
const DEFAULT_SORT_PREFS: ArtistDetailSortPrefs = {
  albumBy: 'year',
  albumDir: 'desc',
  trackBy: 'title',
  trackDir: 'asc',
};

function readSortPrefs(): ArtistDetailSortPrefs {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_SORT_PREFS;
    const raw = window.localStorage.getItem(ARTIST_SORT_STORAGE_KEY);
    if (!raw) return DEFAULT_SORT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ArtistDetailSortPrefs>;
    return {
      albumBy: VALID_ALBUM_SORTS.includes(parsed.albumBy as ArtistAlbumSortBy)
        ? (parsed.albumBy as ArtistAlbumSortBy)
        : DEFAULT_SORT_PREFS.albumBy,
      albumDir: parsed.albumDir === 'asc' || parsed.albumDir === 'desc'
        ? parsed.albumDir
        : DEFAULT_SORT_PREFS.albumDir,
      trackBy: VALID_TRACK_SORTS.includes(parsed.trackBy as ArtistTrackSortBy)
        ? (parsed.trackBy as ArtistTrackSortBy)
        : DEFAULT_SORT_PREFS.trackBy,
      trackDir: parsed.trackDir === 'asc' || parsed.trackDir === 'desc'
        ? parsed.trackDir
        : DEFAULT_SORT_PREFS.trackDir,
    };
  } catch {
    return DEFAULT_SORT_PREFS;
  }
}

function writeSortPrefs(prefs: ArtistDetailSortPrefs): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(ARTIST_SORT_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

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
  const pendingArtistId = useMusicLibraryStore((s) => s.pendingArtistId);
  const clearPendingDetail = useMusicLibraryStore((s) => s.clearPendingDetail);
  const openAlbumById = useMusicLibraryStore((s) => s.openAlbumById);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const clearError = useMusicLibraryStore((s) => s.clearError);

  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const isPlaying = usePlaybackStore((s) => s.audio.state === 'playing');
  const selectTrack = usePlaybackStore((s) => s.selectTrack);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const enqueuePriority = usePlaybackStore((s) => s.enqueuePriority);
  const enqueueRegular = usePlaybackStore((s) => s.enqueueRegular);

  const recentYtArtists = useYouTubeStore((s) => s.recentArtists);
  const recentYtLoading = useYouTubeStore((s) => s.recentArtistsLoading);
  const recentYtError = useYouTubeStore((s) => s.recentError);
  const loadRecentYtArtists = useYouTubeStore((s) => s.loadRecentArtists);
  const openYouTubeArtist = useYouTubeStore((s) => s.openArtist);
  const requestYouTubeSearch = useYouTubeStore((s) => s.requestYouTubeSearch);

  const [sourceTab, setSourceTab] = useState<CatalogSourceTab>(() => readArtistsSourceTab());
  const [selectedArtist, setSelectedArtist] = useState<MusicArtistSummary | null>(null);
  const [artistAlbums, setArtistAlbums] = useState<MusicAlbumSummary[]>([]);
  const [artistTracks, setArtistTracks] = useState<MusicTrack[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [editingArtwork, setEditingArtwork] = useState(false);
  const [sortPrefs, setSortPrefs] = useState<ArtistDetailSortPrefs>(() => readSortPrefs());
  const reqSeqRef = useRef(0);

  function switchSourceTab(next: CatalogSourceTab) {
    setSourceTab(next);
    writeArtistsSourceTab(next);
    if (next === 'youtube_music') {
      void loadRecentYtArtists();
    }
  }

  useEffect(() => {
    if (sourceTab === 'youtube_music') {
      void loadRecentYtArtists();
    }
  }, [sourceTab, loadRecentYtArtists]);

  function updateSortPrefs(patch: Partial<ArtistDetailSortPrefs>) {
    setSortPrefs((prev) => {
      const next = { ...prev, ...patch };
      writeSortPrefs(next);
      return next;
    });
  }

  const sortedAlbums = useMemo(() => {
    const dir = sortPrefs.albumDir === 'asc' ? 1 : -1;
    return [...artistAlbums].sort((a, b) => {
      if (sortPrefs.albumBy === 'year') {
        const aHas = typeof a.year === 'number' && Number.isFinite(a.year);
        const bHas = typeof b.year === 'number' && Number.isFinite(b.year);
        // Always push missing years to the end regardless of sort direction.
        if (aHas !== bHas) return aHas ? -1 : 1;
        if (aHas && bHas && a.year !== b.year) return ((a.year ?? 0) - (b.year ?? 0)) * dir;
      } else if (sortPrefs.albumBy === 'track_count') {
        if (a.trackCount !== b.trackCount) return (a.trackCount - b.trackCount) * dir;
      } else {
        const cmp = compareText(a.title, b.title);
        if (cmp !== 0) return cmp * dir;
      }
      return compareText(a.title, b.title);
    });
  }, [artistAlbums, sortPrefs.albumBy, sortPrefs.albumDir]);

  const sortedTracks = useMemo(() => {
    const dir = sortPrefs.trackDir === 'asc' ? 1 : -1;
    return [...artistTracks].sort((a, b) => {
      if (sortPrefs.trackBy === 'album') {
        const albumCmp = compareText(a.albumTitle || '', b.albumTitle || '');
        if (albumCmp !== 0) return albumCmp * dir;
        const aNum = a.trackNumber ?? Number.MAX_SAFE_INTEGER;
        const bNum = b.trackNumber ?? Number.MAX_SAFE_INTEGER;
        if (aNum !== bNum) return aNum - bNum;
      } else if (sortPrefs.trackBy === 'duration') {
        const aHas = typeof a.durationMs === 'number' && Number.isFinite(a.durationMs);
        const bHas = typeof b.durationMs === 'number' && Number.isFinite(b.durationMs);
        if (aHas !== bHas) return aHas ? -1 : 1;
        if (aHas && bHas && a.durationMs !== b.durationMs) {
          return ((a.durationMs ?? 0) - (b.durationMs ?? 0)) * dir;
        }
      } else if (sortPrefs.trackBy === 'created_at') {
        const aTs = Date.parse(a.createdAt || '');
        const bTs = Date.parse(b.createdAt || '');
        const aHas = Number.isFinite(aTs);
        const bHas = Number.isFinite(bTs);
        if (aHas !== bHas) return aHas ? -1 : 1;
        if (aHas && bHas && aTs !== bTs) return (aTs - bTs) * dir;
      } else {
        const cmp = compareText(a.title, b.title);
        if (cmp !== 0) return cmp * dir;
      }
      return compareText(a.title, b.title);
    });
  }, [artistTracks, sortPrefs.trackBy, sortPrefs.trackDir]);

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

  useEffect(() => {
    if (!pendingArtistId) return;
    let cancelled = false;
    async function resolveAndOpen(artistId: string) {
      const cached = artistsPage.items.find((a) => a.id === artistId);
      if (cached) {
        clearPendingDetail();
        void openArtist(cached);
        return;
      }
      try {
        const res = await getServices().music.listArtists({ limit: 500, offset: 0 });
        if (cancelled) return;
        const found = res.items.find((a) => a.id === artistId);
        clearPendingDetail();
        if (found) {
          void openArtist(found);
        }
      } catch {
        if (!cancelled) clearPendingDetail();
      }
    }
    void resolveAndOpen(pendingArtistId);
    return () => {
      cancelled = true;
    };
  }, [pendingArtistId, artistsPage.items, clearPendingDetail]);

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
            {sortedAlbums.length > 0 ? (
              <section aria-labelledby="artist-albums-heading" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="artist-albums-heading" className="m-0 text-sm font-semibold text-text-primary">
                    Albums
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1">
                      <label htmlFor="artist-albums-sort" className="sr-only">
                        Sort albums by
                      </label>
                      <select
                        id="artist-albums-sort"
                        value={sortPrefs.albumBy}
                        onChange={(e) =>
                          updateSortPrefs({ albumBy: e.target.value as ArtistAlbumSortBy })
                        }
                        className="h-7 rounded-sm border border-border-subtle bg-bg/70 px-2 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                      >
                        <option value="year">Year</option>
                        <option value="title">Title</option>
                        <option value="track_count">Track count</option>
                      </select>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        onClick={() =>
                          updateSortPrefs({
                            albumDir: sortPrefs.albumDir === 'asc' ? 'desc' : 'asc',
                          })
                        }
                        aria-label={`Sort albums ${sortPrefs.albumDir === 'asc' ? 'descending' : 'ascending'}`}
                        title={sortPrefs.albumDir === 'asc' ? 'Ascending' : 'Descending'}
                        className="h-7 w-7"
                      >
                        {sortPrefs.albumDir === 'asc' ? (
                          <ArrowDownAZ size={14} strokeWidth={1.9} aria-hidden="true" />
                        ) : (
                          <ArrowUpAZ size={14} strokeWidth={1.9} aria-hidden="true" />
                        )}
                      </Button>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setSubView('albums')}>
                      Browse all albums
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {sortedAlbums.map((album) => (
                    <div
                      key={album.id}
                      className="group relative rounded-lg border border-border-subtle bg-bg/40 transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-hover"
                    >
                      <button
                        type="button"
                        onClick={() => openAlbumById(album.id)}
                        className="flex w-full cursor-pointer flex-col gap-1.5 rounded-lg p-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                      >
                        <MusicArtwork
                          cacheKey={album.artworkCacheKey}
                          alt={`${album.title} artwork`}
                          size="card"
                          variant="album"
                        />
                        <div className="min-w-0 pr-6">
                          <div className="truncate text-xs font-semibold text-text-primary">
                            {album.title}
                          </div>
                          <div className="text-[11px] text-text-muted tabular-nums">
                            {album.year ? `${album.year} · ` : ''}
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
                        className="absolute right-1.5 bottom-1.5"
                      />
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <section aria-labelledby="artist-tracks-heading" className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="artist-tracks-heading" className="m-0 text-sm font-semibold text-text-primary">
                  Tracks
                </h3>
                {sortedTracks.length > 0 ? (
                  <div className="flex items-center gap-1">
                    <label htmlFor="artist-tracks-sort" className="sr-only">
                      Sort tracks by
                    </label>
                    <select
                      id="artist-tracks-sort"
                      value={sortPrefs.trackBy}
                      onChange={(e) =>
                        updateSortPrefs({ trackBy: e.target.value as ArtistTrackSortBy })
                      }
                      className="h-7 rounded-sm border border-border-subtle bg-bg/70 px-2 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    >
                      <option value="title">Title</option>
                      <option value="album">Album</option>
                      <option value="duration">Duration</option>
                      <option value="created_at">Date added</option>
                    </select>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() =>
                        updateSortPrefs({
                          trackDir: sortPrefs.trackDir === 'asc' ? 'desc' : 'asc',
                        })
                      }
                      aria-label={`Sort tracks ${sortPrefs.trackDir === 'asc' ? 'descending' : 'ascending'}`}
                      title={sortPrefs.trackDir === 'asc' ? 'Ascending' : 'Descending'}
                      className="h-7 w-7"
                    >
                      {sortPrefs.trackDir === 'asc' ? (
                        <ArrowDownAZ size={14} strokeWidth={1.9} aria-hidden="true" />
                      ) : (
                        <ArrowUpAZ size={14} strokeWidth={1.9} aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                ) : null}
              </div>
              {sortedTracks.length === 0 && !detailError ? (
                <div className="rounded-lg border border-border-subtle bg-bg/40 px-6 py-8 text-center text-xs text-text-secondary">
                  No indexed tracks found for this artist.
                </div>
              ) : (
                <div className="flex flex-col gap-1" role="list" aria-label={`${selectedArtist.name} tracks`}>
                  {sortedTracks.map((track) => (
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">Artists</h2>
          <p className="mt-1 mb-0 text-xs text-text-secondary tabular-nums">
            {sourceTab === 'local' ? (
              <>
                {artistsPage.total} {pluralize(artistsPage.total, 'artist')}
                {artistsPage.items.length < artistsPage.total
                  ? ` (showing ${artistsPage.items.length})`
                  : ''}
              </>
            ) : (
              'Recently played on YouTube Music (up to 20)'
            )}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Artists source"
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
              <Button variant="secondary" size="sm" onClick={() => void loadRecentYtArtists()}>
                Retry
              </Button>
            </div>
          ) : null}

          {recentYtLoading && recentYtArtists.length === 0 ? (
            <div role="status" className="py-12 text-center text-sm text-text-muted">
              Loading recent YouTube Music artists...
            </div>
          ) : null}

          {!recentYtLoading && recentYtArtists.length === 0 && !recentYtError ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-bg/40 px-6 py-12 text-center">
              <Users size={28} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
              <h3 className="m-0 text-sm font-semibold text-text-primary">
                No recent YouTube Music artists yet
              </h3>
              <p className="m-0 max-w-sm text-xs text-text-secondary">
                Play songs from YouTube Music search results to see their artists here (up to 20).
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

          {recentYtArtists.length > 0 ? (
            <div
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
              role="list"
              aria-label="Recent YouTube Music artists"
            >
              {recentYtArtists.map((art) => (
                <button
                  key={art.key}
                  type="button"
                  role="listitem"
                  onClick={() => {
                    if (art.browseId) {
                      void openYouTubeArtist(art.browseId);
                    } else {
                      requestYouTubeSearch(art.name);
                    }
                  }}
                  className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-transparent p-2.5 text-center transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                >
                  <MusicArtwork
                    src={art.thumbnailUrl}
                    cacheKey={art.artworkCacheKey}
                    alt={`${art.name} photo`}
                    size="card"
                    className="rounded-pill"
                  />
                  <div className="w-full min-w-0">
                    <div className="truncate text-xs font-semibold text-text-primary">
                      {art.name}
                    </div>
                    <div className="truncate text-[11px] text-text-muted tabular-nums">
                      {art.trackCount} {pluralize(art.trackCount, 'song')} played
                    </div>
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
        </>
      )}
    </div>
  );
}
