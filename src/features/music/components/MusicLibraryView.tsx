import { useEffect } from 'react';
import {
  AlertCircle,
  ArrowDownAZ,
  ArrowUpAZ,
  Heart,
  LayoutGrid,
  List,
  ListPlus,
  ListStart,
  Music,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import {
  DEFAULT_LIBRARY_PAGE_SIZE,
  useMusicLibraryStore,
} from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import type { MusicLayoutMode, MusicTrackSortBy } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatDurationMs,
  MUSIC_FILE_STATUS_META,
  MUSIC_TRACK_SORT_OPTIONS,
} from '../musicHelpers.ts';
import { MusicArtwork } from './MusicArtwork.tsx';
import { TrackRow } from './TrackRow.tsx';

/**
 * Your Library view aligned with `design/reference/06-music/music-library.jpg`.
 * Supports List/Grid toggle, sorting, folder & favorite filters, status badges,
 * backend pagination (50 tracks per page), and explicit loading/empty/error states.
 */
export interface MusicLibraryViewProps {
  onEditMetadata?: (trackId: string) => void;
}

export function MusicLibraryView({ onEditMetadata }: MusicLibraryViewProps = {}) {
  const tracksPage = useMusicLibraryStore((s) => s.tracksPage);
  const tracksFilter = useMusicLibraryStore((s) => s.tracksFilter);
  const folders = useMusicLibraryStore((s) => s.folders);
  const viewPref = useMusicLibraryStore((s) => s.viewPreferences.library);
  const artworkByTrackId = useMusicLibraryStore((s) => s.artworkByTrackId);
  const loadingTracks = useMusicLibraryStore((s) => s.loading.tracks);
  const error = useMusicLibraryStore((s) => s.error);

  const loadTracksPage = useMusicLibraryStore((s) => s.loadTracksPage);
  const setTracksFilter = useMusicLibraryStore((s) => s.setTracksFilter);
  const upsertViewPreference = useMusicLibraryStore((s) => s.upsertViewPreference);
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const resolveTrackArtwork = useMusicLibraryStore((s) => s.resolveTrackArtwork);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const clearError = useMusicLibraryStore((s) => s.clearError);

  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const isPlaying = usePlaybackStore((s) => s.audio.state === 'playing');
  const selectTrack = usePlaybackStore((s) => s.selectTrack);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const enqueuePriority = usePlaybackStore((s) => s.enqueuePriority);
  const enqueueRegular = usePlaybackStore((s) => s.enqueueRegular);

  const layoutMode: MusicLayoutMode = viewPref?.layoutMode ?? 'list';
  const sortBy: MusicTrackSortBy = tracksFilter.sortBy ?? 'title';
  const sortDir = tracksFilter.sortDir ?? 'asc';
  const favOnly = tracksFilter.favorite === true;
  const selectedFolderId =
    typeof tracksFilter.folderId === 'string' ? tracksFilter.folderId : '';

  const hasFilters = favOnly || selectedFolderId.length > 0;
  const remainingCount = Math.max(0, tracksPage.total - tracksPage.items.length);

  useEffect(() => {
    if (layoutMode !== 'grid') return;
    for (const track of tracksPage.items) {
      if (artworkByTrackId[track.id] === undefined && !track.artworkCacheKey) {
        void resolveTrackArtwork(track.id);
      }
    }
  }, [layoutMode, tracksPage.items, artworkByTrackId, resolveTrackArtwork]);

  function handlePlayTrack(trackId: string) {
    if (currentTrackId === trackId) {
      void togglePlayPause();
    } else {
      void selectTrack(trackId, { startPlaying: true });
    }
  }

  function handleLayoutChange(nextLayout: MusicLayoutMode) {
    void upsertViewPreference({
      viewKey: 'library',
      sortBy,
      sortDir,
      layoutMode: nextLayout,
    });
  }

  function handleSortChange(nextSort: MusicTrackSortBy) {
    void setTracksFilter({ sortBy: nextSort, sortDir });
    void upsertViewPreference({
      viewKey: 'library',
      sortBy: nextSort,
      sortDir,
      layoutMode,
    });
  }

  function handleToggleSortDir() {
    const nextDir = sortDir === 'asc' ? 'desc' : 'asc';
    void setTracksFilter({ sortBy, sortDir: nextDir });
    void upsertViewPreference({
      viewKey: 'library',
      sortBy,
      sortDir: nextDir,
      layoutMode,
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">
            Your Library
          </h2>
          <p className="mt-1 mb-0 text-xs text-text-secondary tabular-nums">
            {tracksPage.total} {tracksPage.total === 1 ? 'track' : 'tracks'}
            {tracksPage.items.length < tracksPage.total
              ? ` (showing ${tracksPage.items.length})`
              : ''}
          </p>
        </div>

        {/* Filter, sort, and view controls */}
        <div className="flex flex-wrap items-center gap-2">
          {folders.length > 0 ? (
            <div className="flex items-center">
              <label htmlFor="music-library-folder" className="sr-only">
                Filter by registered folder
              </label>
              <select
                id="music-library-folder"
                value={selectedFolderId}
                onChange={(e) => {
                  const val = e.target.value;
                  void setTracksFilter({ folderId: val ? val : undefined });
                }}
                className="h-8 rounded-md border border-border-subtle bg-bg/70 px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
              >
                <option value="">All folders</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="flex items-center">
            <label htmlFor="music-library-sort" className="sr-only">
              Sort tracks by
            </label>
            <select
              id="music-library-sort"
              value={sortBy}
              onChange={(e) => handleSortChange(e.target.value as MusicTrackSortBy)}
              className="h-8 rounded-md border border-border-subtle bg-bg/70 px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            >
              {MUSIC_TRACK_SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <Button
            variant="secondary"
            size="sm"
            iconOnly
            onClick={handleToggleSortDir}
            aria-label={sortDir === 'asc' ? 'Sort descending' : 'Sort ascending'}
            title={sortDir === 'asc' ? 'Ascending (click for descending)' : 'Descending (click for ascending)'}
            className="h-8 w-8"
          >
            {sortDir === 'asc' ? (
              <ArrowDownAZ size={14} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <ArrowUpAZ size={14} strokeWidth={1.9} aria-hidden="true" />
            )}
          </Button>

          <Button
            variant={favOnly ? 'primary' : 'secondary'}
            size="sm"
            iconOnly
            onClick={() => void setTracksFilter({ favorite: favOnly ? undefined : true })}
            aria-pressed={favOnly}
            aria-label={favOnly ? 'Show all tracks' : 'Filter favorite tracks only'}
            title="Favorites only"
            className="h-8 w-8"
          >
            <Heart
              size={14}
              strokeWidth={1.9}
              fill={favOnly ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </Button>

          <div
            role="group"
            aria-label="Library layout mode"
            className="flex items-center rounded-md border border-border-subtle bg-bg/60 p-0.5"
          >
            <button
              type="button"
              onClick={() => handleLayoutChange('list')}
              aria-pressed={layoutMode === 'list'}
              aria-label="List view"
              className={cn(
                'flex h-7 w-7 items-center justify-center rounded-sm transition-colors',
                layoutMode === 'list'
                  ? 'bg-surface-elevated text-text-primary'
                  : 'text-text-muted hover:text-text-primary',
              )}
            >
              <List size={14} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleLayoutChange('grid')}
              aria-pressed={layoutMode === 'grid'}
              aria-label="Grid view"
              className={cn(
                'flex h-7 w-7 items-center justify-center rounded-sm transition-colors',
                layoutMode === 'grid'
                  ? 'bg-surface-elevated text-text-primary'
                  : 'text-text-muted hover:text-text-primary',
              )}
            >
              <LayoutGrid size={14} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Error state */}
      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                clearError();
                void loadTracksPage(true);
              }}
            >
              Retry
            </Button>
          </div>
        </div>
      ) : null}

      {/* Loading initial state */}
      {loadingTracks && tracksPage.items.length === 0 ? (
        <div role="status" className="py-12 text-center text-sm text-text-muted">
          Loading tracks...
        </div>
      ) : null}

      {/* Empty / filtered-empty state */}
      {!loadingTracks && tracksPage.items.length === 0 && !error ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-border-subtle bg-bg/40 px-6 py-12 text-center">
          <Music size={28} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
          <div className="max-w-sm">
            <h3 className="m-0 text-sm font-semibold text-text-primary">
              {hasFilters ? 'No tracks match these filters' : 'Your local library is empty'}
            </h3>
            <p className="mt-1 mb-0 text-xs text-text-secondary">
              {hasFilters
                ? 'Clear the active folder or favorites filter to see all indexed tracks.'
                : 'No local audio tracks are indexed yet. Register a local folder in Sources to scan your music.'}
            </p>
          </div>
          {hasFilters ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void setTracksFilter({ favorite: undefined, folderId: undefined })}
            >
              Clear filters
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={() => setSubView('sources')}>
              Open Sources
            </Button>
          )}
        </div>
      ) : null}

      {/* Track List view */}
      {tracksPage.items.length > 0 && layoutMode === 'list' ? (
        <div className="flex flex-col gap-1" role="list" aria-label="Library tracks">
          {tracksPage.items.map((track) => (
            <div key={track.id} role="listitem">
              <TrackRow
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
            </div>
          ))}
        </div>
      ) : null}

      {/* Track Grid view */}
      {tracksPage.items.length > 0 && layoutMode === 'grid' ? (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
          role="list"
          aria-label="Library tracks"
        >
          {tracksPage.items.map((track) => {
            const statusMeta = MUSIC_FILE_STATUS_META[track.fileStatus];
            const playable = statusMeta.playable;
            const isCurrent = currentTrackId === track.id;
            const art = artworkByTrackId[track.id];
            return (
              <div
                key={track.id}
                role="listitem"
                className={cn(
                  'group flex flex-col gap-2 rounded-lg border p-2.5 transition-colors duration-[var(--duration-fast)]',
                  isCurrent
                    ? 'border-accent-border bg-accent-soft'
                    : 'border-border-subtle bg-bg/40 hover:bg-surface-hover',
                )}
              >
                <button
                  type="button"
                  disabled={!playable}
                  onClick={() => handlePlayTrack(track.id)}
                  aria-label={
                    playable ? `Play ${track.title}` : `${track.title} (${statusMeta.label})`
                  }
                  className="relative w-full overflow-hidden rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-65"
                >
                  <MusicArtwork
                    src={art ? (art.isPlaceholder ? null : art.protocolUrl) : undefined}
                    cacheKey={track.artworkCacheKey}
                    alt={`${track.title} artwork`}
                    size="card"
                  />
                  {playable ? (
                    <span
                      aria-hidden="true"
                      className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-pill bg-accent text-text-on-accent opacity-0 shadow-card transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                    >
                      <Play size={14} strokeWidth={2.2} className="translate-x-[1px]" />
                    </span>
                  ) : null}
                </button>

                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        'truncate text-[13px] font-semibold',
                        isCurrent ? 'text-accent' : 'text-text-primary',
                      )}
                    >
                      {track.title}
                    </span>
                    <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                      {formatDurationMs(track.durationMs)}
                    </span>
                  </div>
                  <div className="truncate text-xs text-text-secondary">
                    {track.artistName || 'Unknown artist'}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1 pt-0.5">
                  <div className="min-w-0">
                    {track.fileStatus !== 'ready' ? (
                      <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => void toggleFavorite(track.id)}
                      aria-pressed={track.isFavorite}
                      aria-label={
                        track.isFavorite
                          ? `Remove ${track.title} from favorites`
                          : `Add ${track.title} to favorites`
                      }
                      className={cn('h-7 w-7', track.isFavorite && 'text-danger')}
                    >
                      <Heart
                        size={13}
                        strokeWidth={1.9}
                        fill={track.isFavorite ? 'currentColor' : 'none'}
                        aria-hidden="true"
                      />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      disabled={!playable}
                      onClick={() => void enqueuePriority(track.id)}
                      aria-label={`Play ${track.title} next`}
                      className="h-7 w-7"
                    >
                      <ListStart size={13} strokeWidth={1.85} aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      disabled={!playable}
                      onClick={() => void enqueueRegular(track.id)}
                      aria-label={`Add ${track.title} to queue`}
                      className="h-7 w-7"
                    >
                      <ListPlus size={13} strokeWidth={1.85} aria-hidden="true" />
                    </Button>
                    {onEditMetadata ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        onClick={() => onEditMetadata(track.id)}
                        aria-label={`Edit metadata for ${track.title}`}
                        className="h-7 w-7"
                      >
                        <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Incremental Pagination (50 per page) */}
      {tracksPage.hasMore ? (
        <div className="flex justify-center pt-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={loadingTracks}
            onClick={() => void loadTracksPage(false)}
          >
            {loadingTracks
              ? 'Loading more...'
              : `Load more (${Math.min(DEFAULT_LIBRARY_PAGE_SIZE, remainingCount)} of ${remainingCount} remaining)`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
