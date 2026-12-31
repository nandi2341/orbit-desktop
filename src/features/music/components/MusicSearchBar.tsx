import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Disc3,
  ListMusic,
  ListPlus,
  Loader2,
  MoreVertical,
  Pause,
  Play,
  RefreshCw,
  Search,
  Tag,
  UserRound,
  X,
} from 'lucide-react';
import { getServices } from '../../../services/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type {
  MusicSearchResults,
  MusicTrack,
  YouTubeTrackMetadata,
  YtdlpStatus,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatDurationMs, MUSIC_FILE_STATUS_META } from '../musicHelpers.ts';
import {
  navigateToYouTubeTrackAlbum,
  navigateToYouTubeTrackArtist,
} from '../navigationHelpers.ts';
import { AddToPlaylistMenu } from './AddToPlaylistMenu.tsx';
import { CollectionMoreMenu, TrackMoreMenu } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';

export const MUSIC_SEARCH_DEBOUNCE_MS = 150;
export const YOUTUBE_SEARCH_DEBOUNCE_MS = 400;
export const RECENT_SEARCHES_STORAGE_KEY = 'orbit.music.recentSearches';
export const MAX_RECENT_SEARCHES = 8;

export type UnifiedSearchFilter = 'all' | 'local' | 'youtube_music';
export type UnifiedSearchCategory =
  | 'all'
  | 'songs'
  | 'albums'
  | 'artists'
  | 'genres'
  | 'playlists';

export const SEARCH_CATEGORY_CHIPS: readonly {
  id: UnifiedSearchCategory;
  label: string;
}[] = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'genres', label: 'Genres' },
  { id: 'playlists', label: 'Playlists' },
];

export interface SearchStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function defaultSearchStorage(): SearchStorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function normalizeRecentList(items: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= MAX_RECENT_SEARCHES) break;
  }
  return out;
}

export function readRecentSearches(
  storage: SearchStorageLike | null = defaultSearchStorage(),
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeRecentList(parsed);
  } catch {
    return [];
  }
}

function persistRecentSearches(
  items: readonly string[],
  storage: SearchStorageLike | null,
): string[] {
  const normalized = normalizeRecentList(items);
  if (!storage) return normalized;
  try {
    if (normalized.length === 0 && storage.removeItem) {
      storage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    } else {
      storage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
  return normalized;
}

export function addRecentSearch(
  query: string,
  current: readonly string[],
  storage: SearchStorageLike | null = defaultSearchStorage(),
): string[] {
  const trimmed = query.trim();
  if (!trimmed) return normalizeRecentList(current);
  return persistRecentSearches([trimmed, ...current], storage);
}

export function removeRecentSearch(
  query: string,
  current: readonly string[],
  storage: SearchStorageLike | null = defaultSearchStorage(),
): string[] {
  const key = query.trim().toLowerCase();
  return persistRecentSearches(
    current.filter((item) => item.trim().toLowerCase() !== key),
    storage,
  );
}

export function clearRecentSearches(
  storage: SearchStorageLike | null = defaultSearchStorage(),
): string[] {
  return persistRecentSearches([], storage);
}

export interface MusicSearchBarProps {
  onEditMetadata?: (trackId: string) => void;
}

export interface DerivedYouTubeAlbumMatch {
  key: string;
  title: string;
  subtitle: string;
  thumbnailUrl: string | null;
  track: YouTubeTrackMetadata;
}

export interface DerivedYouTubeArtistMatch {
  key: string;
  name: string;
  thumbnailUrl: string | null;
  track: YouTubeTrackMetadata;
}

export interface DerivedGenreMatch {
  key: string;
  name: string;
  trackCount: number;
  tracks: MusicTrack[];
}

export function countLocalSearchHits(results: MusicSearchResults | null): number {
  if (!results) return 0;
  return (
    results.tracks.length +
    results.albums.length +
    results.artists.length +
    results.playlists.length
  );
}

/**
 * Extracts real deduplicated local genre matches from indexed tracks and search results.
 */
export function deriveGenreMatches(
  query: string,
  localResults: MusicSearchResults | null,
  libraryTracks: readonly MusicTrack[] = [],
): DerivedGenreMatch[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [];

  const seenTrackIds = new Set<string>();
  const byGenre = new Map<string, { name: string; tracks: MusicTrack[] }>();

  const considerTrack = (track: MusicTrack, forceInclude: boolean) => {
    if (seenTrackIds.has(track.id)) return;
    const genreName = track.genre?.trim() ?? '';
    if (!genreName) return;
    if (!forceInclude && !genreName.toLowerCase().includes(trimmed)) return;
    seenTrackIds.add(track.id);
    const key = genreName.toLowerCase();
    const existing = byGenre.get(key);
    if (existing) {
      existing.tracks.push(track);
    } else {
      byGenre.set(key, { name: genreName, tracks: [track] });
    }
  };

  for (const track of libraryTracks) {
    considerTrack(track, false);
  }
  for (const track of localResults?.tracks ?? []) {
    considerTrack(track, true);
  }

  return Array.from(byGenre.entries())
    .map(([key, entry]) => ({
      key,
      name: entry.name,
      trackCount: entry.tracks.length,
      tracks: entry.tracks,
    }))
    .sort((a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name));
}

/**
 * Extracts real deduplicated YouTube Music album and artist entries from song results
 * that carry verified InnerTube browse IDs (no fabricated entities).
 */
export function deriveYouTubeBrowseMatches(
  tracks: readonly YouTubeTrackMetadata[],
  maxPerGroup = 6,
): {
  albums: DerivedYouTubeAlbumMatch[];
  artists: DerivedYouTubeArtistMatch[];
} {
  const albums: DerivedYouTubeAlbumMatch[] = [];
  const seenAlbums = new Set<string>();
  const artists: DerivedYouTubeArtistMatch[] = [];
  const seenArtists = new Set<string>();

  for (const track of tracks) {
    const albumTitle = track.album?.trim() ?? '';
    const albumBrowseId = track.albumBrowseId?.trim() ?? '';
    if (
      albums.length < maxPerGroup &&
      albumTitle &&
      albumBrowseId &&
      !seenAlbums.has(albumBrowseId)
    ) {
      seenAlbums.add(albumBrowseId);
      albums.push({
        key: albumBrowseId,
        title: albumTitle,
        subtitle: track.artist,
        thumbnailUrl: track.thumbnailUrl ?? null,
        track,
      });
    }

    const artistName = track.artist.trim();
    const artistBrowseId = track.artistBrowseId?.trim() ?? '';
    if (
      artists.length < maxPerGroup &&
      artistName &&
      artistBrowseId &&
      !seenArtists.has(artistBrowseId)
    ) {
      seenArtists.add(artistBrowseId);
      artists.push({
        key: artistBrowseId,
        name: artistName,
        thumbnailUrl: track.thumbnailUrl ?? null,
        track,
      });
    }
  }

  return { albums, artists };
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

export interface UnifiedSearchResultsProps {
  query: string;
  filter: UnifiedSearchFilter;
  category?: UnifiedSearchCategory;
  onFilterChange: (next: UnifiedSearchFilter) => void;
  onCategoryChange?: (next: UnifiedSearchCategory) => void;
  onClose: () => void;
  recentSearches?: readonly string[];
  onSelectRecent?: (query: string) => void;
  onRemoveRecent?: (query: string) => void;
  onClearRecents?: () => void;
  libraryTracks?: readonly MusicTrack[];
  localResults: MusicSearchResults | null;
  localSearching: boolean;
  ytResults: YouTubeTrackMetadata[];
  ytSearching: boolean;
  ytError: string | null;
  ytStatus: YtdlpStatus | null;
  loadingVideoId: string | null;
  currentTrackId: string | null;
  currentTitle: string | null;
  currentArtist?: string | null;
  isAudioPlaying: boolean;
  onPlayLocalTrack: (track: MusicTrack) => void;
  onOpenLocalAlbum: (albumId: string) => void;
  onOpenLocalArtist: (artistId: string) => void;
  onOpenPlaylists: () => void;
  onPlayYouTubeTrack: (track: YouTubeTrackMetadata) => void;
  onOpenYouTubeAlbum: (track: YouTubeTrackMetadata) => void;
  onOpenYouTubeArtist: (track: YouTubeTrackMetadata) => void;
  onRetryYouTube: () => void;
  onEditMetadata?: (trackId: string) => void;
}

/**
 * Presentational panel for Unified Search (`All`, `Local`, `YouTube Music`) with
 * category filter chips (`All`, `Songs`, `Albums`, `Artists`, `Genres`, `Playlists`)
 * and `RECENT SEARCHES` when the query is empty.
 */
export function UnifiedSearchResults({
  query,
  filter,
  category = 'all',
  onFilterChange,
  onCategoryChange,
  onClose,
  recentSearches = [],
  onSelectRecent,
  onRemoveRecent,
  onClearRecents,
  libraryTracks = [],
  localResults,
  localSearching,
  ytResults,
  ytSearching,
  ytError,
  ytStatus,
  loadingVideoId,
  currentTrackId,
  currentTitle,
  currentArtist = null,
  isAudioPlaying,
  onPlayLocalTrack,
  onOpenLocalAlbum,
  onOpenLocalArtist,
  onOpenPlaylists,
  onPlayYouTubeTrack,
  onOpenYouTubeAlbum,
  onOpenYouTubeArtist,
  onRetryYouTube,
  onEditMetadata,
}: UnifiedSearchResultsProps) {
  const hasQuery = query.trim().length > 0;
  const genreMatches = useMemo(
    () => deriveGenreMatches(query, localResults, libraryTracks),
    [query, localResults, libraryTracks],
  );
  const ytBrowseMatches = useMemo(() => deriveYouTubeBrowseMatches(ytResults), [ytResults]);

  const localTracks =
    category === 'all' || category === 'songs' ? (localResults?.tracks ?? []) : [];
  const localAlbums =
    category === 'all' || category === 'albums' ? (localResults?.albums ?? []) : [];
  const localArtists =
    category === 'all' || category === 'artists' ? (localResults?.artists ?? []) : [];
  const localGenres =
    category === 'all' || category === 'genres' ? genreMatches : [];
  const localPlaylists =
    category === 'all' || category === 'playlists' ? (localResults?.playlists ?? []) : [];

  const localVisibleHits =
    localTracks.length +
    localAlbums.length +
    localArtists.length +
    localGenres.length +
    localPlaylists.length;

  const ytSongs = category === 'all' || category === 'songs' ? ytResults : [];
  const ytAlbums = category === 'all' || category === 'albums' ? ytBrowseMatches.albums : [];
  const ytArtists = category === 'all' || category === 'artists' ? ytBrowseMatches.artists : [];
  const ytVisibleHits = ytSongs.length + ytAlbums.length + ytArtists.length;

  const isLocalOnlyCategory = category === 'genres' || category === 'playlists';
  const showLocalSection = filter === 'all' || filter === 'local';
  const showYouTubeSection = filter === 'all' || filter === 'youtube_music';

  const localCountTotal = countLocalSearchHits(localResults);
  const ytCountTotal = ytResults.length;
  const totalCountAll = localCountTotal + ytCountTotal;

  const allEmptyDone =
    hasQuery &&
    filter === 'all' &&
    !localSearching &&
    !ytSearching &&
    !ytError &&
    localVisibleHits === 0 &&
    (isLocalOnlyCategory || ytVisibleHits === 0);

  const collapseLocalRow =
    hasQuery &&
    filter === 'all' &&
    !isLocalOnlyCategory &&
    !localSearching &&
    localVisibleHits === 0 &&
    (ytVisibleHits > 0 || ytSearching || Boolean(ytError));

  const filterPills: Array<{ id: UnifiedSearchFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: totalCountAll },
    { id: 'local', label: 'Local', count: localCountTotal },
    { id: 'youtube_music', label: 'YouTube Music', count: ytCountTotal },
  ];

  return (
    <div
      role="region"
      aria-label="Unified music search results"
      className="absolute top-[calc(100%+6px)] right-0 left-0 z-[var(--z-overlay)] max-h-[480px] overflow-y-auto rounded-lg border border-border-strong bg-surface p-2.5 shadow-elevated"
    >
      {/* Category filter chips row */}
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
        <div
          role="tablist"
          aria-label="Search category filter"
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
        >
          {SEARCH_CATEGORY_CHIPS.map((chip) => {
            const active = category === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onCategoryChange?.(chip.id)}
                className={cn(
                  'shrink-0 cursor-pointer rounded-pill border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                  active
                    ? 'border-accent-border bg-accent-soft text-accent'
                    : 'border-border-subtle bg-bg/50 text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="shrink-0 cursor-pointer rounded-sm px-2 py-0.5 text-[11px] text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
        >
          Close
        </button>
      </div>

      {/* Empty query: Recent Searches */}
      {!hasQuery ? (
        <section aria-label="Recent searches" data-search-section="recent" className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <h3 className="m-0 text-[11px] font-semibold tracking-wide text-text-muted uppercase">
              RECENT SEARCHES
            </h3>
            {recentSearches.length > 0 ? (
              <button
                type="button"
                onClick={() => onClearRecents?.()}
                className="cursor-pointer rounded-sm px-1.5 py-0.5 text-[11px] text-text-muted hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
              >
                Clear all
              </button>
            ) : null}
          </div>

          {recentSearches.length === 0 ? (
            <p className="m-0 px-2 py-4 text-center text-xs text-text-muted">
              No recent searches yet.
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {recentSearches.map((item) => (
                <li
                  key={item}
                  className="flex items-center justify-between gap-1 rounded-md px-1 hover:bg-surface-hover"
                >
                  <button
                    type="button"
                    onClick={() => onSelectRecent?.(item)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-xs text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <Clock
                      size={12}
                      strokeWidth={1.85}
                      className="shrink-0 text-text-muted"
                      aria-hidden="true"
                    />
                    <span className="truncate">{item}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRecent?.(item)}
                    aria-label={`Remove ${item} from recent searches`}
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-text-muted hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <X size={12} strokeWidth={2} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          {/* Source filter pills */}
          <div className="mb-2 flex flex-wrap items-center gap-1 pb-1">
            <div role="tablist" aria-label="Filter search results" className="flex flex-wrap items-center gap-1">
              {filterPills.map((pill) => {
                const active = filter === pill.id;
                const hasCount =
                  pill.id === 'local'
                    ? localResults !== null || !localSearching
                    : pill.id === 'youtube_music'
                      ? ytCountTotal > 0 || (!ytSearching && !ytError)
                      : localResults !== null || ytCountTotal > 0 || (!localSearching && !ytSearching);
                return (
                  <button
                    key={pill.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onFilterChange(pill.id)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-pill border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                      active
                        ? pill.id === 'youtube_music'
                          ? 'border-accent-border bg-accent-soft text-accent'
                          : 'border-border-strong bg-surface-elevated text-text-primary'
                        : 'border-transparent text-text-muted hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <span>{pill.label}</span>
                    {hasCount ? (
                      <span
                        className={cn(
                          'text-[10px] tabular-nums',
                          active ? 'text-current opacity-85' : 'text-text-muted',
                        )}
                      >
                        {pill.count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {allEmptyDone ? (
            <p className="m-0 px-2 py-6 text-center text-xs text-text-muted">
              {isLocalOnlyCategory
                ? `No matching ${category} found in local library for \u201c${query}\u201d.`
                : `No matches found in local library or YouTube Music for \u201c${query}\u201d.`}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {/* Section 1: Local Library (Priority Top) */}
              {showLocalSection ? (
                <section
                  aria-label="Local Library results"
                  data-search-section="local"
                  className="flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2 px-2">
                    <h3 className="m-0 text-[11px] font-semibold tracking-wide text-text-secondary uppercase">
                      Local Library
                    </h3>
                    <span className="text-[11px] text-text-muted tabular-nums">
                      {localSearching
                        ? 'Searching...'
                        : `${localVisibleHits} ${localVisibleHits === 1 ? 'match' : 'matches'}`}
                    </span>
                  </div>

                  {localSearching && localVisibleHits === 0 ? (
                    <div className="flex items-center gap-2 px-2 py-2 text-xs text-text-muted">
                      <Loader2
                        size={13}
                        strokeWidth={2}
                        className="animate-spin text-accent"
                        aria-hidden="true"
                      />
                      <span>Searching local library...</span>
                    </div>
                  ) : collapseLocalRow ? (
                    <p className="m-0 rounded-md border border-border-subtle bg-bg/40 px-2.5 py-1.5 text-xs text-text-muted">
                      No matches in local library
                    </p>
                  ) : localVisibleHits === 0 ? (
                    <p className="m-0 px-2 py-4 text-center text-xs text-text-muted">
                      {category === 'all'
                        ? `No matching local tracks, albums, artists, or playlists found for \u201c${query}\u201d.`
                        : `No matching local ${category} found for \u201c${query}\u201d.`}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {localTracks.length > 0 ? (
                        <div>
                          <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                            Songs
                          </div>
                          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                            {localTracks.map((track) => {
                              const playable = MUSIC_FILE_STATUS_META[track.fileStatus].playable;
                              const isCurrent = currentTrackId === track.id;
                              return (
                                <li
                                  key={track.id}
                                  aria-current={isCurrent ? 'true' : undefined}
                                  className={cn(
                                    'flex items-center gap-1 rounded-md border pr-1 transition-colors',
                                    isCurrent
                                      ? 'border-accent-border bg-accent-soft'
                                      : 'border-transparent hover:bg-surface-hover',
                                  )}
                                >
                                  <button
                                    type="button"
                                    disabled={!playable}
                                    onClick={() => onPlayLocalTrack(track)}
                                    aria-label={
                                      !playable
                                        ? `${track.title} unavailable`
                                        : isCurrent && isAudioPlaying
                                          ? `Pause ${track.title}`
                                          : `Play ${track.title}`
                                    }
                                    className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs disabled:opacity-60"
                                  >
                                    <span className="flex min-w-0 items-center gap-2">
                                      {isCurrent && isAudioPlaying ? (
                                        <Pause
                                          size={12}
                                          strokeWidth={2}
                                          className="shrink-0 text-accent"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Play
                                          size={12}
                                          strokeWidth={2}
                                          className="shrink-0 text-accent"
                                          aria-hidden="true"
                                        />
                                      )}
                                      <span
                                        className={cn(
                                          'truncate font-medium',
                                          isCurrent ? 'text-accent' : 'text-text-primary',
                                        )}
                                      >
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

                      {localAlbums.length > 0 ? (
                        <div>
                          <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                            Albums
                          </div>
                          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                            {localAlbums.map((album) => (
                              <li
                                key={album.id}
                                className="flex items-center gap-1 rounded-md pr-1 hover:bg-surface-hover"
                              >
                                <button
                                  type="button"
                                  onClick={() => onOpenLocalAlbum(album.id)}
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

                      {localArtists.length > 0 ? (
                        <div>
                          <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                            Artists
                          </div>
                          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                            {localArtists.map((artist) => (
                              <li
                                key={artist.id}
                                className="flex items-center gap-1 rounded-md pr-1 hover:bg-surface-hover"
                              >
                                <button
                                  type="button"
                                  onClick={() => onOpenLocalArtist(artist.id)}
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

                      {localGenres.length > 0 ? (
                        <div>
                          <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                            Genres
                          </div>
                          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                            {localGenres.map((genre) => (
                              <li
                                key={genre.key}
                                className="flex items-center gap-1 rounded-md pr-1 hover:bg-surface-hover"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (genre.tracks[0]) {
                                      onPlayLocalTrack(genre.tracks[0]);
                                    }
                                  }}
                                  className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <Tag
                                      size={12}
                                      strokeWidth={1.85}
                                      className="shrink-0 text-accent"
                                      aria-hidden="true"
                                    />
                                    <span className="truncate font-medium text-text-primary">
                                      {genre.name}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                                    {genre.trackCount} {genre.trackCount === 1 ? 'track' : 'tracks'}
                                  </span>
                                </button>
                                <CollectionMoreMenu
                                  label={genre.name}
                                  loadTracks={async () => genre.tracks}
                                />
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      {localPlaylists.length > 0 ? (
                        <div>
                          <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                            Playlists
                          </div>
                          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                            {localPlaylists.map((pl) => (
                              <li key={pl.id}>
                                <button
                                  type="button"
                                  onClick={onOpenPlaylists}
                                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-hover"
                                >
                                  <span className="truncate font-medium text-text-primary">
                                    {pl.name}
                                  </span>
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
                </section>
              ) : null}

              {showLocalSection && showYouTubeSection && !isLocalOnlyCategory ? (
                <div className="h-px bg-border-subtle" role="separator" />
              ) : null}

              {/* Section 2: YouTube Music */}
              {showYouTubeSection && (!isLocalOnlyCategory || filter === 'youtube_music') ? (
                <section
                  aria-label="YouTube Music results"
                  data-search-section="youtube_music"
                  className="flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2 px-2">
                    <h3 className="m-0 text-[11px] font-semibold tracking-wide text-accent uppercase">
                      YouTube Music
                    </h3>
                    <span className="flex items-center gap-1.5 text-[11px] text-text-muted tabular-nums">
                      {isLocalOnlyCategory ? (
                        <span>Local only</span>
                      ) : ytSearching ? (
                        <>
                          <Loader2
                            size={11}
                            strokeWidth={2}
                            className="animate-spin text-accent"
                            aria-hidden="true"
                          />
                          <span>Searching...</span>
                        </>
                      ) : ytError ? (
                        <span>Unavailable</span>
                      ) : (
                        <span>
                          {ytVisibleHits} {ytVisibleHits === 1 ? 'match' : 'matches'}
                        </span>
                      )}
                    </span>
                  </div>

                  {isLocalOnlyCategory ? (
                    <p className="m-0 rounded-md border border-border-subtle bg-bg/40 px-2.5 py-2 text-xs text-text-muted">
                      {category === 'genres' ? 'Genres' : 'Playlists'} are available from Local
                      Library only.
                    </p>
                  ) : (
                    <>
                      {ytStatus && !ytStatus.available ? (
                        <div
                          role="status"
                          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft px-2.5 py-2 text-[11px] text-warning"
                        >
                          <AlertCircle
                            size={13}
                            strokeWidth={2}
                            className="mt-0.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            yt-dlp is unavailable ({ytStatus.errorCode ?? 'YTDLP_NOT_FOUND'}).
                            Search works, but playback requires yt-dlp (check Music sources).
                          </span>
                        </div>
                      ) : null}

                      {ytError ? (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-soft px-2.5 py-2 text-xs text-danger"
                        >
                          <span className="flex min-w-0 items-start gap-2">
                            <AlertCircle
                              size={13}
                              strokeWidth={2}
                              className="mt-0.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="min-w-0 break-words">{ytError}</span>
                          </span>
                          <button
                            type="button"
                            onClick={onRetryYouTube}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm border border-danger-border bg-surface px-2 py-1 text-[11px] font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                          >
                            <RefreshCw size={11} strokeWidth={2} aria-hidden="true" />
                            <span>Retry</span>
                          </button>
                        </div>
                      ) : ytSearching && ytVisibleHits === 0 ? (
                        <div className="flex items-center justify-center gap-2 py-4 text-xs text-text-muted">
                          <Loader2
                            size={14}
                            strokeWidth={2}
                            className="animate-spin text-accent"
                            aria-hidden="true"
                          />
                          <span>Searching YouTube Music...</span>
                        </div>
                      ) : ytVisibleHits === 0 ? (
                        <p className="m-0 px-2 py-3 text-center text-xs text-text-muted">
                          {category === 'all'
                            ? `No YouTube Music songs matched \u201c${query}\u201d.`
                            : `No YouTube Music ${category} matched \u201c${query}\u201d.`}
                        </p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {ytSongs.length > 0 ? (
                            <div>
                              <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                                Songs
                              </div>
                              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                {ytSongs.map((item) => {
                                  const isRowLoading = loadingVideoId === item.videoId;
                                  const isCurrent =
                                    Boolean(currentTrackId?.startsWith('yttrk-')) &&
                                    currentTitle !== null &&
                                    currentTitle.toLowerCase() === item.title.toLowerCase() &&
                                    (!currentArtist ||
                                      currentArtist.toLowerCase() === item.artist.toLowerCase());
                                  return (
                                    <li
                                      key={item.videoId}
                                      aria-current={isCurrent ? 'true' : undefined}
                                      className={cn(
                                        'flex items-center gap-1 rounded-md border pr-1 transition-colors',
                                        isCurrent
                                          ? 'border-accent-border bg-accent-soft'
                                          : 'border-transparent hover:bg-surface-hover',
                                      )}
                                    >
                                      <button
                                        type="button"
                                        disabled={isRowLoading}
                                        onClick={() => onPlayYouTubeTrack(item)}
                                        aria-label={
                                          isCurrent && isAudioPlaying
                                            ? `Pause ${item.title}`
                                            : `Play ${item.title}`
                                        }
                                        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs disabled:opacity-70"
                                      >
                                        <MusicArtwork
                                          src={item.thumbnailUrl}
                                          alt={`${item.title} cover`}
                                          size="xs"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <div
                                            className={cn(
                                              'truncate font-medium',
                                              isCurrent ? 'text-accent' : 'text-text-primary',
                                            )}
                                          >
                                            {item.title}
                                          </div>
                                          <div className="truncate text-[11px] text-text-muted">
                                            {item.artist}
                                            {item.album ? ` \u00b7 ${item.album}` : ''}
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
                                          ) : isCurrent && isAudioPlaying ? (
                                            <Pause
                                              size={11}
                                              strokeWidth={2}
                                              className="text-accent"
                                              aria-hidden="true"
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
                                      <YouTubeResultMoreMenu
                                        track={item}
                                        onActionComplete={onClose}
                                      />
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          ) : null}

                          {ytAlbums.length > 0 ? (
                            <div>
                              <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                                Albums
                              </div>
                              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                {ytAlbums.map((alb) => (
                                  <li key={alb.key}>
                                    <button
                                      type="button"
                                      onClick={() => onOpenYouTubeAlbum(alb.track)}
                                      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-hover"
                                    >
                                      <Disc3
                                        size={13}
                                        strokeWidth={1.85}
                                        className="shrink-0 text-accent"
                                        aria-hidden="true"
                                      />
                                      <div className="min-w-0 flex-1">
                                        <div className="truncate font-medium text-text-primary">
                                          {alb.title}
                                        </div>
                                        <div className="truncate text-[11px] text-text-muted">
                                          {alb.subtitle}
                                        </div>
                                      </div>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}

                          {ytArtists.length > 0 ? (
                            <div>
                              <div className="px-2 pb-1 text-[11px] font-semibold text-text-muted">
                                Artists
                              </div>
                              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                {ytArtists.map((art) => (
                                  <li key={art.key}>
                                    <button
                                      type="button"
                                      onClick={() => onOpenYouTubeArtist(art.track)}
                                      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-hover"
                                    >
                                      <UserRound
                                        size={13}
                                        strokeWidth={1.85}
                                        className="shrink-0 text-accent"
                                        aria-hidden="true"
                                      />
                                      <span className="truncate font-medium text-text-primary">
                                        {art.name}
                                      </span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </>
                  )}
                </section>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Unified Music Search bar querying Local Library (~150 ms debounce) and
 * YouTube Music (~400 ms debounce, or immediate on Enter) in parallel,
 * with category chips and localStorage-backed recent searches.
 */
export function MusicSearchBar({ onEditMetadata }: MusicSearchBarProps = {}) {
  const storeQuery = useMusicLibraryStore((s) => s.searchQuery);
  const searchResults = useMusicLibraryStore((s) => s.searchResults);
  const libraryTracks = useMusicLibraryStore((s) => s.tracksPage.items);
  const localSearching = useMusicLibraryStore((s) => s.loading.search);
  const runLocalSearch = useMusicLibraryStore((s) => s.search);
  const openAlbumById = useMusicLibraryStore((s) => s.openAlbumById);
  const openArtistById = useMusicLibraryStore((s) => s.openArtistById);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const searchOpen = useMusicLibraryStore((s) => s.searchOpen);
  const setSearchOpen = useMusicLibraryStore((s) => s.setSearchOpen);

  const selectTrack = usePlaybackStore((s) => s.selectTrack);
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const currentArtist = usePlaybackStore((s) => s.queue?.currentSnapshotArtist ?? null);
  const isAudioPlaying = usePlaybackStore((s) => s.audio.state === 'playing');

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

  const [draft, setDraft] = useState(storeQuery);
  const [filter, setFilter] = useState<UnifiedSearchFilter>('all');
  const [category, setCategory] = useState<UnifiedSearchCategory>('all');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readRecentSearches());

  const localTimerRef = useRef<number | null>(null);
  const ytTimerRef = useRef<number | null>(null);
  const localReqIdRef = useRef(0);
  const ytReqIdRef = useRef(0);
  const immediateNextRef = useRef(false);
  const hasMountedRef = useRef(false);

  const saveRecent = useCallback((query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => addRecentSearch(trimmed, prev));
  }, []);

  const clearTimers = useCallback(() => {
    if (localTimerRef.current !== null) {
      window.clearTimeout(localTimerRef.current);
      localTimerRef.current = null;
    }
    if (ytTimerRef.current !== null) {
      window.clearTimeout(ytTimerRef.current);
      ytTimerRef.current = null;
    }
  }, []);

  const triggerLocalSearch = useCallback(
    (trimmed: string) => {
      const reqId = ++localReqIdRef.current;
      void runLocalSearch(trimmed).finally(() => {
        if (reqId === localReqIdRef.current) {
          setSearchOpen(true);
        }
      });
    },
    [runLocalSearch, setSearchOpen],
  );

  const triggerYouTubeSearch = useCallback(
    (trimmed: string) => {
      const reqId = ++ytReqIdRef.current;
      void searchYouTube(trimmed).finally(() => {
        if (reqId === ytReqIdRef.current) {
          setSearchOpen(true);
        }
      });
    },
    [searchYouTube, setSearchOpen],
  );

  useEffect(() => {
    if (!requestedSearchDraft?.query) return;
    immediateNextRef.current = true;
    setFilter('youtube_music');
    setCategory('all');
    setDraft(requestedSearchDraft.query);
    setSearchOpen(true);
  }, [requestedSearchDraft, setSearchOpen]);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (!draft.trim()) return;
    }
    const trimmed = draft.trim();
    clearTimers();
    if (!trimmed) {
      localReqIdRef.current += 1;
      ytReqIdRef.current += 1;
      void runLocalSearch('');
      clearYouTubeSearch();
      setFilter('all');
      return;
    }

    if (immediateNextRef.current) {
      immediateNextRef.current = false;
      triggerLocalSearch(trimmed);
      triggerYouTubeSearch(trimmed);
      setSearchOpen(true);
      return;
    }

    // Cancel stale YouTube requests before scheduling a new debounced query.
    ytReqIdRef.current += 1;
    cancelYouTubeSearch();

    localTimerRef.current = window.setTimeout(() => {
      localTimerRef.current = null;
      triggerLocalSearch(trimmed);
      setSearchOpen(true);
    }, MUSIC_SEARCH_DEBOUNCE_MS);

    ytTimerRef.current = window.setTimeout(() => {
      ytTimerRef.current = null;
      triggerYouTubeSearch(trimmed);
      setSearchOpen(true);
    }, YOUTUBE_SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimers();
    };
  }, [
    draft,
    clearTimers,
    runLocalSearch,
    clearYouTubeSearch,
    cancelYouTubeSearch,
    triggerLocalSearch,
    triggerYouTubeSearch,
    setSearchOpen,
  ]);

  useEffect(() => {
    return () => {
      clearTimers();
      localReqIdRef.current += 1;
      ytReqIdRef.current += 1;
      cancelYouTubeSearch();
      setSearchOpen(false);
    };
  }, [clearTimers, cancelYouTubeSearch, setSearchOpen]);

  useEffect(() => {
    if (searchOpen && ytStatus === null) {
      void refreshYtdlpStatus();
    }
  }, [searchOpen, ytStatus, refreshYtdlpStatus]);

  const hasQuery = draft.trim().length > 0;
  const isSearching = localSearching || ytSearching;

  function clear() {
    clearTimers();
    localReqIdRef.current += 1;
    ytReqIdRef.current += 1;
    setDraft('');
    setFilter('all');
    setCategory('all');
    setSearchOpen(false);
    void runLocalSearch('');
    clearYouTubeSearch();
  }

  function runImmediateSearch(query = draft) {
    const trimmed = query.trim();
    if (!trimmed) return;
    clearTimers();
    saveRecent(trimmed);
    triggerLocalSearch(trimmed);
    triggerYouTubeSearch(trimmed);
    setSearchOpen(true);
  }

  function closePanel() {
    cancelYouTubeSearch();
    setSearchOpen(false);
  }

  return (
    <div className="relative w-full max-w-[540px]">
      <label htmlFor="music-global-search" className="sr-only">
        Search local library and YouTube Music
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
        onFocus={() => setSearchOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            clear();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            runImmediateSearch();
          }
        }}
        placeholder="Search local library & YouTube Music..."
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

      {searchOpen ? (
        <UnifiedSearchResults
          query={draft.trim()}
          filter={filter}
          category={category}
          onFilterChange={setFilter}
          onCategoryChange={setCategory}
          onClose={closePanel}
          recentSearches={recentSearches}
          onSelectRecent={(item) => {
            immediateNextRef.current = true;
            saveRecent(item);
            setDraft(item);
          }}
          onRemoveRecent={(item) => {
            setRecentSearches((prev) => removeRecentSearch(item, prev));
          }}
          onClearRecents={() => {
            setRecentSearches(clearRecentSearches());
          }}
          libraryTracks={libraryTracks}
          localResults={searchResults}
          localSearching={localSearching}
          ytResults={ytResults}
          ytSearching={ytSearching}
          ytError={ytError}
          ytStatus={ytStatus}
          loadingVideoId={loadingVideoId}
          currentTrackId={currentTrackId}
          currentTitle={currentTitle}
          currentArtist={currentArtist}
          isAudioPlaying={isAudioPlaying}
          onPlayLocalTrack={(track) => {
            saveRecent(draft);
            void selectTrack(track.id, {
              startPlaying: true,
              sourceId: track.sourceId || 'local',
            });
            setSearchOpen(false);
          }}
          onOpenLocalAlbum={(albumId) => {
            saveRecent(draft);
            openAlbumById(albumId);
            setSearchOpen(false);
          }}
          onOpenLocalArtist={(artistId) => {
            saveRecent(draft);
            openArtistById(artistId);
            setSearchOpen(false);
          }}
          onOpenPlaylists={() => {
            saveRecent(draft);
            setSubView('playlists');
            setSearchOpen(false);
          }}
          onPlayYouTubeTrack={(item) => {
            saveRecent(draft);
            void playYouTubeTrack(item);
            setSearchOpen(false);
          }}
          onOpenYouTubeAlbum={(item) => {
            saveRecent(draft);
            setSearchOpen(false);
            void navigateToYouTubeTrackAlbum(item);
          }}
          onOpenYouTubeArtist={(item) => {
            saveRecent(draft);
            setSearchOpen(false);
            void navigateToYouTubeTrackArtist(item);
          }}
          onRetryYouTube={() => {
            const trimmed = draft.trim();
            if (!trimmed) return;
            triggerYouTubeSearch(trimmed);
          }}
          onEditMetadata={onEditMetadata}
        />
      ) : null}
    </div>
  );
}
