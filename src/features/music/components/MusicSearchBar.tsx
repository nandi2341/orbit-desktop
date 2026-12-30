import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Disc3,
  ListMusic,
  ListPlus,
  Loader2,
  MoreVertical,
  Play,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { getServices } from '../../../services/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type { YouTubeTrackMetadata } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatDurationMs, MUSIC_FILE_STATUS_META } from '../musicHelpers.ts';
import {
  navigateToYouTubeTrackAlbum,
  navigateToYouTubeTrackArtist,
} from '../navigationHelpers.ts';
import { AddToPlaylistMenu } from './AddToPlaylistMenu.tsx';
import { CollectionMoreMenu, TrackMoreMenu } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';

export const MUSIC_SEARCH_DEBOUNCE_MS = 300;
export const YOUTUBE_SEARCH_DEBOUNCE_MS = 400;

export type MusicSearchSourceTab = 'local' | 'youtube_music';

export interface MusicSearchBarProps {
  onEditMetadata?: (trackId: string) => void;
}

function YouTubeResultMoreMenu({
  track,
  onActionComplete,
}: {
  track: YouTubeTrackMetadata;
  onActionComplete?: () => void;
}) {
  const enqueueTrack = useYouTubeStore((s) => s.enqueueTrack);
  const [menuOpen, setMenuOpen] = useState(false);
  const [playlistMode, setPlaylistMode] = useState(false);
  const [upsertedTrackId, setUpsertedTrackId] = useState<string | null>(null);
  const [preparingPlaylist, setPreparingPlaylist] = useState(false);

  async function openAddToPlaylist() {
    if (upsertedTrackId) {
      setPlaylistMode(true);
      return;
    }
    setPreparingPlaylist(true);
    try {
      const ext = await getServices().youtube.upsertTrack(track);
      setUpsertedTrackId(ext.trackId);
      setPlaylistMode(true);
    } finally {
      setPreparingPlaylist(false);
    }
  }

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setMenuOpen((prev) => !prev);
          setPlaylistMode(false);
        }}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`More actions for ${track.title}`}
        className="flex h-7 w-7 items-center justify-center rounded-sm text-text-muted hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
      >
        <MoreVertical size={14} strokeWidth={1.9} aria-hidden="true" />
      </button>

      {menuOpen ? (
        <div
          role="menu"
          className="absolute top-[calc(100%+4px)] right-0 z-[calc(var(--z-overlay)+1)] w-52 rounded-md border border-border-strong bg-surface p-1 shadow-elevated"
        >
          {playlistMode && upsertedTrackId ? (
            <AddToPlaylistMenu
              trackIds={[upsertedTrackId]}
              onBack={() => setPlaylistMode(false)}
              onClose={() => {
                setMenuOpen(false);
                setPlaylistMode(false);
                onActionComplete?.();
              }}
            />
          ) : (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  void enqueueTrack(track, 'priority');
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-primary hover:bg-surface-hover"
              >
                <ListPlus size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Play next</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  void enqueueTrack(track, 'regular');
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-primary hover:bg-surface-hover"
              >
                <ListMusic size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Add to queue</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={preparingPlaylist}
                onClick={(e) => {
                  e.stopPropagation();
                  void openAddToPlaylist();
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-primary hover:bg-surface-hover disabled:opacity-60"
              >
                {preparingPlaylist ? (
                  <Loader2 size={13} strokeWidth={2} className="animate-spin" aria-hidden="true" />
                ) : (
                  <ListPlus size={13} strokeWidth={1.85} aria-hidden="true" />
                )}
                <span>Add to playlist</span>
              </button>
              <div className="my-0.5 h-px bg-border-subtle" role="separator" />
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onActionComplete?.();
                  void navigateToYouTubeTrackArtist(track);
                }}
                className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-primary hover:bg-surface-hover"
              >
                <UserRound size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Go to artist</span>
              </button>
              {track.albumBrowseId || track.album ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onActionComplete?.();
                    void navigateToYouTubeTrackAlbum(track);
                  }}
                  className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-primary hover:bg-surface-hover"
                >
                  <Disc3 size={13} strokeWidth={1.85} aria-hidden="true" />
                  <span>Go to album</span>
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                }}
                className="mt-0.5 w-full rounded-sm border-t border-border-subtle px-2.5 py-1 text-left text-[11px] text-text-muted hover:bg-surface-hover hover:text-text-primary"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Global Music Search bar with `Local` (FTS5, ~300 ms debounce) and `YouTube Music`
 * (InnerTube, ~400 ms debounce with active request cancellation) source tabs.
 */
export function MusicSearchBar({ onEditMetadata }: MusicSearchBarProps = {}) {
  const storeQuery = useMusicLibraryStore((s) => s.searchQuery);
  const searchResults = useMusicLibraryStore((s) => s.searchResults);
  const localSearching = useMusicLibraryStore((s) => s.loading.search);
  const runLocalSearch = useMusicLibraryStore((s) => s.search);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const selectTrack = usePlaybackStore((s) => s.selectTrack);

  const ytResults = useYouTubeStore((s) => s.searchResults);
  const ytSearching = useYouTubeStore((s) => s.searching);
  const ytError = useYouTubeStore((s) => s.searchError);
  const ytStatus = useYouTubeStore((s) => s.ytdlpStatus);
  const loadingVideoId = useYouTubeStore((s) => s.loadingTrackVideoId);
  const searchYouTube = useYouTubeStore((s) => s.searchSongs);
  const cancelYouTubeSearch = useYouTubeStore((s) => s.cancelSearch);
  const clearYouTubeSearch = useYouTubeStore((s) => s.clearSearch);
  const playYouTubeTrack = useYouTubeStore((s) => s.playTrack);
  const refreshYtdlpStatus = useYouTubeStore((s) => s.refreshStatus);
  const requestedSearchDraft = useYouTubeStore((s) => s.requestedSearchDraft);

  const [sourceTab, setSourceTab] = useState<MusicSearchSourceTab>('local');
  const [draft, setDraft] = useState(storeQuery);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!requestedSearchDraft?.query) return;
    setSourceTab('youtube_music');
    setDraft(requestedSearchDraft.query);
    setOpen(true);
  }, [requestedSearchDraft]);

  // Local FTS5 search debounce.
  useEffect(() => {
    if (sourceTab !== 'local') return;
    const trimmed = draft.trim();
    if (!trimmed) {
      void runLocalSearch('');
      setOpen(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void runLocalSearch(trimmed);
      setOpen(true);
    }, MUSIC_SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft, sourceTab, runLocalSearch]);

  // YouTube Music InnerTube search debounce + cancellation on change/unmount.
  useEffect(() => {
    if (sourceTab !== 'youtube_music') return;
    const trimmed = draft.trim();
    if (!trimmed) {
      clearYouTubeSearch();
      setOpen(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchYouTube(trimmed);
      setOpen(true);
    }, YOUTUBE_SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      cancelYouTubeSearch();
    };
  }, [draft, sourceTab, searchYouTube, cancelYouTubeSearch, clearYouTubeSearch]);

  useEffect(() => {
    if (sourceTab === 'youtube_music' && ytStatus === null) {
      void refreshYtdlpStatus();
    }
  }, [sourceTab, ytStatus, refreshYtdlpStatus]);

  const hasQuery = draft.trim().length > 0;
  const isSearching = sourceTab === 'local' ? localSearching : ytSearching;
  const localHits =
    (searchResults?.tracks.length ?? 0) +
    (searchResults?.albums.length ?? 0) +
    (searchResults?.artists.length ?? 0) +
    (searchResults?.playlists.length ?? 0);

  function switchTab(next: MusicSearchSourceTab) {
    if (next === sourceTab) return;
    if (sourceTab === 'youtube_music') {
      cancelYouTubeSearch();
    }
    setSourceTab(next);
    if (draft.trim()) {
      setOpen(true);
    }
  }

  function clear() {
    setDraft('');
    setOpen(false);
    if (sourceTab === 'local') {
      void runLocalSearch('');
    } else {
      clearYouTubeSearch();
    }
  }

  return (
    <div className="relative flex w-full max-w-[540px] flex-wrap items-center gap-2 sm:flex-nowrap">
      <div
        role="tablist"
        aria-label="Music search source"
        className="flex shrink-0 items-center rounded-md border border-border-subtle bg-bg/70 p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={sourceTab === 'local'}
          onClick={() => switchTab('local')}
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
          onClick={() => switchTab('youtube_music')}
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

      <div className="relative min-w-[200px] flex-1">
        <label htmlFor="music-global-search" className="sr-only">
          {sourceTab === 'local'
            ? 'Search local tracks, albums, artists, and playlists'
            : 'Search YouTube Music songs'}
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
            if (hasQuery && (sourceTab === 'local' ? searchResults : ytResults.length > 0 || ytError)) {
              setOpen(true);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              clear();
            }
          }}
          placeholder={
            sourceTab === 'local'
              ? 'Search tracks, albums, artists...'
              : 'Search songs on YouTube Music...'
          }
          className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 pr-9 pl-9 text-[13px] text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
        />
        {isSearching ? (
          <Loader2
            size={14}
            strokeWidth={2}
            aria-label="Searching music"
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

        {/* Local results dropdown */}
        {sourceTab === 'local' && open && hasQuery && searchResults ? (
          <div
            role="region"
            aria-label="Music search results"
            className="absolute top-[calc(100%+6px)] right-0 left-0 z-[var(--z-overlay)] max-h-[360px] overflow-y-auto rounded-lg border border-border-strong bg-surface p-2 shadow-elevated"
          >
            <div className="mb-1 flex items-center justify-between px-2 py-1 text-[11px] text-text-muted">
              <span>
                {localHits} {localHits === 1 ? 'result' : 'results'} for &ldquo;{searchResults.query}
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

            {localHits === 0 ? (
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
                            <TrackMoreMenu track={track} onEditMetadata={onEditMetadata} />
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

        {/* YouTube Music results dropdown */}
        {sourceTab === 'youtube_music' && open && hasQuery ? (
          <div
            role="region"
            aria-label="YouTube Music search results"
            className="absolute top-[calc(100%+6px)] right-0 left-0 z-[var(--z-overlay)] max-h-[400px] overflow-y-auto rounded-lg border border-border-strong bg-surface p-2 shadow-elevated"
          >
            <div className="mb-1 flex items-center justify-between px-2 py-1 text-[11px] text-text-muted">
              <span>
                {ytSearching
                  ? 'Searching YouTube Music...'
                  : `${ytResults.length} ${ytResults.length === 1 ? 'song' : 'songs'} on YouTube Music`}
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelYouTubeSearch();
                  setOpen(false);
                }}
                className="rounded-sm px-1.5 py-0.5 text-text-secondary hover:bg-surface-hover hover:text-text-primary"
              >
                Close
              </button>
            </div>

            {ytStatus && !ytStatus.available ? (
              <div
                role="status"
                className="mb-2 flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft px-2.5 py-2 text-[11px] text-warning"
              >
                <AlertCircle size={13} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  yt-dlp is unavailable ({ytStatus.errorCode ?? 'YTDLP_NOT_FOUND'}). Search works,
                  but playback requires yt-dlp (check Music sources).
                </span>
              </div>
            ) : null}

            {ytError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-soft px-2.5 py-2 text-xs text-danger"
              >
                <AlertCircle size={13} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{ytError}</span>
              </div>
            ) : ytSearching && ytResults.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-text-muted">
                <Loader2 size={14} strokeWidth={2} className="animate-spin" aria-hidden="true" />
                <span>Searching songs...</span>
              </div>
            ) : ytResults.length === 0 ? (
              <p className="m-0 px-2 py-4 text-center text-xs text-text-muted">
                No YouTube Music songs matched &ldquo;{draft.trim()}&rdquo;.
              </p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {ytResults.map((item) => {
                  const isRowLoading = loadingVideoId === item.videoId;
                  return (
                    <li
                      key={item.videoId}
                      className="flex items-center gap-1 rounded-md pr-1 hover:bg-surface-hover"
                    >
                      <button
                        type="button"
                        disabled={isRowLoading}
                        onClick={() => {
                          void playYouTubeTrack(item);
                          setOpen(false);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs disabled:opacity-70"
                      >
                        <MusicArtwork
                          src={item.thumbnailUrl}
                          alt={`${item.title} cover`}
                          size="xs"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-text-primary">
                            {item.title}
                          </div>
                          <div className="truncate text-[11px] text-text-muted">
                            {item.artist}
                            {item.album ? ` · ${item.album}` : ''}
                          </div>
                        </div>
                        <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-text-muted tabular-nums">
                          {isRowLoading ? (
                            <Loader2
                              size={12}
                              strokeWidth={2}
                              className="animate-spin text-accent"
                              aria-label="Loading stream"
                            />
                          ) : (
                            <Play
                              size={11}
                              strokeWidth={2}
                              className="text-accent"
                              aria-hidden="true"
                            />
                          )}
                          <span>{formatDurationMs(item.durationMs)}</span>
                        </span>
                      </button>
                      <YouTubeResultMoreMenu track={item} onActionComplete={() => setOpen(false)} />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
