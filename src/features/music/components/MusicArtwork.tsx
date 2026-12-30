import { useEffect, useState } from 'react';
import { Disc3, Music } from 'lucide-react';
import { cn } from '../../../utils/cn.ts';
import { buildArtworkUrl } from '../musicHelpers.ts';

export interface MusicArtworkProps {
  /** Direct protocol URL returned by `media_resolve_track_artwork` (Track -> Album -> Source -> Placeholder). */
  src?: string | null;
  /** Optional validated cache key (e.g. from album/playlist summary). */
  cacheKey?: string | null;
  alt: string;
  size: 'xs' | 'sm' | 'md' | 'lg' | 'card';
  variant?: 'track' | 'album';
  className?: string;
}

const SIZE_CLASSES: Record<MusicArtworkProps['size'], string> = {
  xs: 'h-9 w-9',
  sm: 'h-10 w-10',
  md: 'h-11 w-11',
  lg: 'h-14 w-14',
  card: 'aspect-square w-full',
};

const PIXEL_DIMS: Record<MusicArtworkProps['size'], number> = {
  xs: 36,
  sm: 40,
  md: 44,
  lg: 56,
  card: 180,
};

const ICON_SIZES: Record<MusicArtworkProps['size'], number> = {
  xs: 15,
  sm: 16,
  md: 18,
  lg: 22,
  card: 30,
};

/**
 * Renders Music artwork using the approved Decision 1B resolution chain
 * (Track -> Album -> Source -> Placeholder).
 * Falls back cleanly to a matte semantic-token placeholder on missing or failed images.
 * Sets explicit dimensions to prevent layout shift (R-40).
 */
export function MusicArtwork({
  src,
  cacheKey,
  alt,
  size,
  variant = 'track',
  className,
}: MusicArtworkProps) {
  const resolvedUrl = src ?? buildArtworkUrl(cacheKey);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    setFailedUrl(null);
  }, [resolvedUrl]);

  const canShowImage = Boolean(resolvedUrl) && failedUrl !== resolvedUrl;
  const dim = PIXEL_DIMS[size];
  const FallbackIcon = variant === 'album' ? Disc3 : Music;

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden rounded-md border border-border-subtle bg-surface-elevated',
        SIZE_CLASSES[size],
        className,
      )}
    >
      {canShowImage ? (
        <img
          src={resolvedUrl!}
          alt={alt}
          width={dim}
          height={dim}
          loading={size === 'card' ? 'lazy' : 'eager'}
          onError={() => {
            console.warn(
              '[orbit-music] artwork image failed to load:',
              resolvedUrl?.includes('orbit-artwork') ? 'custom-protocol' : 'image-url',
            );
            setFailedUrl(resolvedUrl ?? null);
          }}
          className="h-full w-full object-cover"
        />
      ) : (
        <div
          aria-hidden={alt.length === 0}
          role={alt.length > 0 ? 'img' : undefined}
          aria-label={alt.length > 0 ? alt : undefined}
          className="flex h-full w-full items-center justify-center bg-surface-elevated text-text-muted"
        >
          <FallbackIcon size={ICON_SIZES[size]} strokeWidth={1.7} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
