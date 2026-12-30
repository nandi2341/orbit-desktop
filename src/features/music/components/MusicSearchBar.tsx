import { useEffect, useState } from 'react';
import { Loader2, Play, Search, X } from 'lucide-react';
import { getServices } from '../../../services/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { formatDurationMs, MUSIC_FILE_STATUS_META } from '../musicHelpers.ts';
import { CollectionMoreMenu, TrackMoreMenu } from './MoreActionsMenu.tsx';

export const MUSIC_SEARCH_DEBOUNCE_MS = 300;

export interface MusicSearchBarProps {
  onEditMetadata?: (trackId: string) => void;
}

/**
 * Global Music Search bar with ~300 ms debounce over backend FTS5 search.
 * Shows live matches across tracks, albums, artists, and playlists without
 * duplicating ranking logic in the frontend.
 */
export function MusicSearchBar({ onEditMetadata }: MusicSearchBarProps = {}) {
  const storeQuery = useMusicLibraryStore((s) => s.searchQuery);
  const searchResults = useMusicLibraryStore((s) => s.searchResults);
  const searching = useMusicLibraryStore((s) => s.loading.search);
  const runSearch = useMusicLibraryStore((s) => s.search);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const selectTrack = usePlaybackStore((s) => s.selectTrack);

  const [draft, setDraft] = useState(storeQuery);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const trimmed = draft.trim();
    if (!trimmed) {
      void runSearch('');
      setOpen(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void runSearch(trimmed);
      setOpen(true);
    }, MUSIC_SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft, runSearch]);

  const hasQuery = draft.trim().length > 0;
  const totalHits =
    (searchResults?.tracks.length ?? 0) +
    (searchResults?.albums.length ?? 0) +
    (searchResults?.artists.length ?? 0) +
    (searchResults?.playlists.length ?? 0);

  function clear() {
    setDraft('');
    setOpen(false);
    void runSearch('');
  }

  return (
    <div className="relative w-full max-w-[440px]">
      <label htmlFor="music-global-search" className="sr-only">
        Search tracks, albums, artists, and playlists
      </label>
      <Search
        size={15}
        strokeWidth={1.85}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted"
      />
      <input
        id="music-global-search"
        type="search"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => {
          if (hasQuery && searchResults) setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            clear();
          }
        }}
        placeholder="Search tracks, albums, artists..."
        className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 pr-9 pl-9 text-[13px] text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
      />
      {searching ? (
        <Loader2
          size={14}
          strokeWidth={2}
          aria-label="Searching music library"
          className="absolute top-1/2 right-3 -translate-y-1/2 animate-spin text-text-muted"
        />
      ) : hasQuery ? (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear search"
          className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary"
        >
          <X size={13} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}

      {open && hasQuery && searchResults ? (
        <div
          role="region"
          aria-label="Music search results"
          className="absolute top-[calc(100%+6px)] right-0 left-0 z-[var(--z-overlay)] max-h-[360px] overflow-y-auto rounded-lg border border-border-strong bg-surface p-2 shadow-elevated"
        >
          <div className="mb-1 flex items-center justify-between px-2 py-1 text-[11px] text-text-muted">
            <span>
              {totalHits} {totalHits === 1 ? 'result' : 'results'} for &ldquo;{searchResults.query}
              &rdquo;
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-sm px-1.5 py-0.5 text-text-secondary hover:bg-surface-hover hover:text-text-primary"
            >
              Close
            </button>
          </div>

          {totalHits === 0 ? (
            <p className="m-0 px-2 py-4 text-center text-xs text-text-muted">
              No matching tracks, albums, artists, or playlists found.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {searchResults.tracks.length > 0 ? (
                <div>
                  <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">Tracks</div>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {searchResults.tracks.map((track) => {
                      const playable = MUSIC_FILE_STATUS_META[track.fileStatus].playable;
                      return (
                        <li key={track.id} className="flex items-center gap-1 rounded-md pr-1 hover:bg-surface-hover">
                          <button
                            type="button"
                            disabled={!playable}
                            onClick={() => {
                              void selectTrack(track.id, { startPlaying: true });
                              setOpen(false);
                            }}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs disabled:opacity-60"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Play
                                size={12}
                                strokeWidth={2}
                                className="shrink-0 text-accent"
                                aria-hidden="true"
                              />
                              <span className="truncate font-medium text-text-primary">
                                {track.title}
                              </span>
                              <span className="truncate text-text-muted">
                                {track.artistName || 'Unknown artist'}
                              </span>
                            </span>
                            <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                              {formatDurationMs(track.durationMs)}
                            </span>
                          </button>
                          <TrackMoreMenu
                            track={track}
                            onEditMetadata={onEditMetadata}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {searchResults.albums.length > 0 ? (
                <div>
                  <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">Albums</div>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {searchResults.albums.map((album) => (
                      <li key={album.id} className="flex items-center gap-1 rounded-md pr-1 hover:bg-surface-hover">
                        <button
                          type="button"
                          onClick={() => {
                            setSubView('albums');
                            setOpen(false);
                          }}
                          className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs"
                        >
                          <span className="truncate font-medium text-text-primary">
                            {album.title}
                          </span>
                          <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                            {album.trackCount} {album.trackCount === 1 ? 'track' : 'tracks'}
                          </span>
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
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {searchResults.artists.length > 0 ? (
                <div>
                  <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">Artists</div>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {searchResults.artists.map((artist) => (
                      <li key={artist.id} className="flex items-center gap-1 rounded-md pr-1 hover:bg-surface-hover">
                        <button
                          type="button"
                          onClick={() => {
                            setSubView('artists');
                            setOpen(false);
                          }}
                          className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs"
                        >
                          <span className="truncate font-medium text-text-primary">
                            {artist.name}
                          </span>
                          <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                            {artist.trackCount} {artist.trackCount === 1 ? 'track' : 'tracks'}
                          </span>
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
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {searchResults.playlists.length > 0 ? (
                <div>
                  <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                    Playlists
                  </div>
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                    {searchResults.playlists.map((pl) => (
                      <li key={pl.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSubView('playlists');
                            setOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-hover"
                        >
                          <span className="truncate font-medium text-text-primary">{pl.name}</span>
                          <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                            {pl.entryCount} {pl.entryCount === 1 ? 'track' : 'tracks'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
