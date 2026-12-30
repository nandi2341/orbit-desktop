import { useEffect, useState } from 'react';
import { ListMusic } from 'lucide-react';
import { getServices } from '../../../services/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { cn } from '../../../utils/cn.ts';
import { buildArtworkUrl } from '../musicHelpers.ts';
import { MusicArtwork } from './MusicArtwork.tsx';

export interface PlaylistArtworkProps {
  playlistId: string;
  customArtworkCacheKey?: string | null;
  entryTrackIds?: readonly (string | null)[];
  alt: string;
  size?: 'sm' | 'md' | 'lg' | 'card';
  className?: string;
}

const SIZE_CLASS: Record<'sm' | 'md' | 'lg' | 'card', string> = {
  sm: 'h-9 w-9',
  md: 'h-11 w-11',
  lg: 'h-16 w-16',
  card: 'aspect-square w-full',
};

/**
 * Playlist artwork with deterministic fallback chain:
 * 1. Custom playlist cover (`customArtworkCacheKey`, pinned outside 250 MB LRU)
 * 2. Auto-collage 2x2 (up to 4 unique track artworks) or single artwork
 * 3. ORBIT playlist placeholder
 */
export function PlaylistArtwork({
  playlistId,
  customArtworkCacheKey,
  entryTrackIds,
  alt,
  size = 'lg',
  className,
}: PlaylistArtworkProps) {
  const artworkByTrackId = useMusicLibraryStore((s) => s.artworkByTrackId);
  const tracksItems = useMusicLibraryStore((s) => s.tracksPage.items);
  const resolveTrackArtwork = useMusicLibraryStore((s) => s.resolveTrackArtwork);

  const [fetchedTrackIds, setFetchedTrackIds] = useState<string[]>([]);

  useEffect(() => {
    if (customArtworkCacheKey) return;
    if (entryTrackIds) return;
    let cancelled = false;
    void getServices()
      .music.getPlaylistById(playlistId)
      .then((detail) => {
        if (cancelled || !detail) return;
        const ids = detail.entries
          .map((e) => e.trackId)
          .filter((id): id is string => Boolean(id));
        setFetchedTrackIds(ids);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [playlistId, customArtworkCacheKey, entryTrackIds]);

  const effectiveIds = entryTrackIds
    ? entryTrackIds.filter((id): id is string => Boolean(id))
    : fetchedTrackIds;

  useEffect(() => {
    if (customArtworkCacheKey) return;
    for (const tid of effectiveIds.slice(0, 8)) {
      if (artworkByTrackId[tid] === undefined) {
        void resolveTrackArtwork(tid);
      }
    }
  }, [customArtworkCacheKey, effectiveIds, artworkByTrackId, resolveTrackArtwork]);

  if (customArtworkCacheKey) {
    return (
      <MusicArtwork
        cacheKey={customArtworkCacheKey}
        alt={alt}
        size={size}
        className={className}
      />
    );
  }

  // Deduplicate up to 4 unique artwork URLs from tracks in the playlist.
  const seenKeys = new Set<string>();
  const uniqueUrls: string[] = [];
  for (const tid of effectiveIds) {
    const resolved = artworkByTrackId[tid];
    const cacheKey =
      resolved?.cacheKey ?? tracksItems.find((t) => t.id === tid)?.artworkCacheKey ?? null;
    const url =
      resolved && !resolved.isPlaceholder && resolved.protocolUrl
        ? resolved.protocolUrl
        : buildArtworkUrl(cacheKey);
    const dedupKey = cacheKey ?? url;
    if (!url || !dedupKey || seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    uniqueUrls.push(url);
    if (uniqueUrls.length >= 4) break;
  }

  if (uniqueUrls.length === 1) {
    return (
      <div
        className={cn(
          'shrink-0 overflow-hidden rounded-md border border-border-subtle bg-surface-elevated',
          SIZE_CLASS[size],
          className,
        )}
      >
        <img src={uniqueUrls[0]} alt={alt} className="h-full w-full object-cover" />
      </div>
    );
  }

  if (uniqueUrls.length >= 2) {
    const cells =
      uniqueUrls.length >= 4
        ? uniqueUrls.slice(0, 4)
        : [uniqueUrls[0], uniqueUrls[1], uniqueUrls[1], uniqueUrls[2] ?? uniqueUrls[0]];
    return (
      <div
        aria-label={alt}
        className={cn(
          'grid shrink-0 grid-cols-2 grid-rows-2 overflow-hidden rounded-md border border-border-subtle bg-surface-elevated',
          SIZE_CLASS[size],
          className,
        )}
      >
        {cells.map((url, idx) => (
          <img
            key={`${url}-${idx}`}
            src={url}
            alt=""
            className="h-full w-full object-cover"
          />
        ))}
      </div>
    );
  }

  return (
    <div
      aria-label={alt}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface-elevated text-text-muted',
        SIZE_CLASS[size],
        className,
      )}
    >
      <ListMusic size={size === 'sm' ? 14 : size === 'md' ? 18 : 22} strokeWidth={1.75} aria-hidden="true" />
    </div>
  );
}
