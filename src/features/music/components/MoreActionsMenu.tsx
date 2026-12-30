import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Disc3,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  MoreVertical,
  Play,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { isYouTubeTrackId, type MusicTrack } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { MUSIC_FILE_STATUS_META } from '../musicHelpers.ts';
import {
  navigateToTrackAlbumById,
  navigateToTrackArtistById,
} from '../navigationHelpers.ts';
import { AddToPlaylistMenu } from './AddToPlaylistMenu.tsx';

function computePortalCoords(
  anchor: HTMLElement | null,
  menuWidth = 224,
  menuHeight = 220,
  preferredPlacement: 'bottom' | 'top' = 'bottom',
): { top: number; left: number } {
  if (!anchor || typeof window === 'undefined') return { top: 80, left: 80 };
  const rect = anchor.getBoundingClientRect();
  const margin = 8;
  let left = preferredPlacement === 'top' ? rect.left : rect.right - menuWidth;
  if (left < margin) left = Math.max(margin, rect.left);
  if (left + menuWidth > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - menuWidth - margin);
  }
  const fitsBelow = rect.bottom + 6 + menuHeight <= window.innerHeight - margin;
  const fitsAbove = rect.top - 6 - menuHeight >= margin;
  let top: number;
  if (preferredPlacement === 'top') {
    top = fitsAbove || !fitsBelow ? Math.max(margin, rect.top - menuHeight - 6) : rect.bottom + 6;
  } else {
    top = fitsBelow || !fitsAbove ? rect.bottom + 6 : Math.max(margin, rect.top - menuHeight - 6);
  }
  return { top, left };
}

function AnchoredPortal({
  open,
  anchorRef,
  onClose,
  menuWidth = 240,
  preferredPlacement = 'bottom',
  layoutKey,
  children,
}: {
  open: boolean;
  anchorRef: { current: HTMLElement | null };
  onClose: () => void;
  menuWidth?: number;
  preferredPlacement?: 'bottom' | 'top';
  layoutKey?: string;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open) return;
    const measuredH = menuRef.current?.getBoundingClientRect().height ?? 220;
    const measuredW = menuRef.current?.getBoundingClientRect().width ?? menuWidth;
    setCoords(computePortalCoords(anchorRef.current, measuredW, measuredH, preferredPlacement));
  }, [open, anchorRef, menuWidth, preferredPlacement, layoutKey]);

  useEffect(() => {
    if (!open) return;
    const el = menuRef.current;
    const reposition = () => {
      const measuredH = menuRef.current?.getBoundingClientRect().height ?? 220;
      const measuredW = menuRef.current?.getBoundingClientRect().width ?? menuWidth;
      setCoords(computePortalCoords(anchorRef.current, measuredW, measuredH, preferredPlacement));
    };
    const observer =
      el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(reposition) : null;
    if (el && observer) observer.observe(el);

    function handleOutside(event: MouseEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        anchorRef.current?.focus();
      }
    }
    document.addEventListener('mousedown', handleOutside, true);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      observer?.disconnect();
      document.removeEventListener('mousedown', handleOutside, true);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, anchorRef, onClose, menuWidth, preferredPlacement]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      style={{ top: coords.top, left: coords.left }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-[var(--z-modal)]"
    >
      {children}
    </div>,
    document.body,
  );
}

/**
 * Reusable icon button opening the portaled `AddToPlaylistMenu` for one or more tracks.
 * Safe inside overflow-clipped rows, popovers, and search dropdowns.
 */
export function AddToPlaylistButton({
  trackIds,
  disabled,
  label = 'Add to playlist',
  className,
}: {
  trackIds: readonly string[];
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled || trackIds.length === 0}
        onClick={(e: ReactMouseEvent<HTMLButtonElement>) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseDown={(e) => e.stopPropagation()}
        aria-label={label}
        aria-expanded={open}
        title={label}
        className={cn(
          'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-transparent bg-transparent text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-50',
          open && 'border-accent-border bg-accent-soft text-accent',
          className,
        )}
      >
        <ListPlus size={14} strokeWidth={1.85} aria-hidden="true" />
      </button>

      <AnchoredPortal open={open} anchorRef={btnRef} onClose={() => setOpen(false)} menuWidth={240}>
        <AddToPlaylistMenu trackIds={trackIds} onClose={() => setOpen(false)} />
      </AnchoredPortal>
    </>
  );
}

/**
 * Reusable three-dot (`⋮`) action menu for a single track (used in Search hits, etc.).
 * Portaled to `document.body` so popovers never clip it.
 */
export function TrackMoreMenu({
  track,
  onEditMetadata,
  onFavoriteToggled,
  preferredPlacement = 'bottom',
  className,
}: {
  track: Pick<MusicTrack, 'id' | 'title' | 'isFavorite' | 'fileStatus'> &
    Partial<Pick<MusicTrack, 'albumId' | 'artistId' | 'albumTitle' | 'artistName'>>;
  onEditMetadata?: (trackId: string) => void;
  onFavoriteToggled?: (trackId: string, nextFav: boolean) => void;
  preferredPlacement?: 'bottom' | 'top';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'actions' | 'playlist'>('actions');
  const btnRef = useRef<HTMLButtonElement>(null);

  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const enqueuePriority = usePlaybackStore((s) => s.enqueuePriority);
  const enqueueRegular = usePlaybackStore((s) => s.enqueueRegular);
  const playable = MUSIC_FILE_STATUS_META[track.fileStatus].playable;
  const isYt = isYouTubeTrackId(track.id);
  const canGoToAlbum = isYt || Boolean(track.albumId);
  const canGoToArtist = isYt || Boolean(track.artistId);

  function close() {
    setOpen(false);
    setMode('actions');
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setMode('actions');
          setOpen((v) => !v);
        }}
        onMouseDown={(e) => e.stopPropagation()}
        aria-label={`More actions for ${track.title}`}
        aria-expanded={open}
        title="More actions"
        className={cn(
          'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-transparent bg-transparent text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
          open && 'border-accent-border bg-accent-soft text-accent',
          className,
        )}
      >
        <MoreVertical size={14} strokeWidth={1.9} aria-hidden="true" />
      </button>

      <AnchoredPortal
        open={open}
        anchorRef={btnRef}
        onClose={close}
        menuWidth={mode === 'playlist' ? 240 : 210}
        preferredPlacement={preferredPlacement}
        layoutKey={mode}
      >
        {mode === 'playlist' ? (
          <AddToPlaylistMenu
            trackIds={[track.id]}
            onBack={() => setMode('actions')}
            onClose={close}
          />
        ) : (
          <div
            role="menu"
            aria-label={`Actions for ${track.title}`}
            className="flex w-[210px] flex-col gap-0.5 rounded-lg border border-border-strong bg-surface p-1 text-xs text-text-primary shadow-elevated"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void toggleFavorite(track.id).then((saved) => {
                  if (saved !== null) onFavoriteToggled?.(track.id, saved);
                });
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover"
            >
              <Heart
                size={13}
                strokeWidth={1.9}
                className={track.isFavorite ? 'text-danger' : 'text-text-muted'}
                fill={track.isFavorite ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <span>{track.isFavorite ? 'Unfavorite' : 'Favorite'}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={!playable}
              onClick={() => {
                void enqueuePriority(track.id);
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover disabled:opacity-50"
            >
              <ListStart size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
              <span>Play next</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={!playable}
              onClick={() => {
                void enqueueRegular(track.id);
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover disabled:opacity-50"
            >
              <ListEnd size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
              <span>Add to queue</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={(e) => {
                e.stopPropagation();
                setMode('playlist');
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover"
            >
              <ListPlus size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
              <span>Add to playlist</span>
            </button>

            {canGoToArtist || canGoToAlbum ? (
              <div className="my-0.5 h-px bg-border-subtle" role="separator" />
            ) : null}

            {canGoToArtist ? (
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  close();
                  void navigateToTrackArtistById(track.id, {
                    artistId: track.artistId,
                    title: track.title,
                    artist: track.artistName,
                  });
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover"
              >
                <UserRound size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
                <span>Go to artist</span>
              </button>
            ) : null}

            {canGoToAlbum ? (
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  close();
                  void navigateToTrackAlbumById(track.id, {
                    albumId: track.albumId,
                    title: track.title,
                    artist: track.artistName,
                  });
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover"
              >
                <Disc3 size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
                <span>Go to album</span>
              </button>
            ) : null}

            {onEditMetadata ? (
              <button
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditMetadata(track.id);
                  close();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover"
              >
                <SlidersHorizontal
                  size={13}
                  strokeWidth={1.9}
                  className="text-text-muted"
                  aria-hidden="true"
                />
                <span>Edit metadata</span>
              </button>
            ) : null}
          </div>
        )}
      </AnchoredPortal>
    </>
  );
}

/**
 * Reusable three-dot (`⋮`) action menu for Album or Artist collections.
 * Resolves tracks lazily via `loadTrackIds()` so cards stay lightweight.
 */
export function CollectionMoreMenu({
  label,
  loadTracks,
  className,
}: {
  label: string;
  loadTracks: () => Promise<MusicTrack[]>;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'actions' | 'playlist'>('actions');
  const [resolvedIds, setResolvedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  const selectTrack = usePlaybackStore((s) => s.selectTrack);
  const enqueuePriority = usePlaybackStore((s) => s.enqueuePriority);
  const enqueueRegular = usePlaybackStore((s) => s.enqueueRegular);

  function close() {
    setOpen(false);
    setMode('actions');
  }

  async function runAction(kind: 'play' | 'playNext' | 'queue' | 'playlist') {
    setBusy(true);
    try {
      const tracks = await loadTracks();
      if (tracks.length === 0) {
        if (kind !== 'playlist') close();
        return;
      }
      if (kind === 'playlist') {
        setResolvedIds(tracks.map((t) => t.id));
        setMode('playlist');
        return;
      }
      const playable = tracks.filter((t) => MUSIC_FILE_STATUS_META[t.fileStatus].playable);
      if (playable.length === 0) {
        close();
        return;
      }
      if (kind === 'play') {
        await selectTrack(playable[0].id, { startPlaying: true });
        for (const t of playable.slice(1)) {
          await enqueueRegular(t.id);
        }
      } else if (kind === 'playNext') {
        for (const t of playable) {
          await enqueuePriority(t.id);
        }
      } else {
        for (const t of playable) {
          await enqueueRegular(t.id);
        }
      }
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setMode('actions');
          setOpen((v) => !v);
        }}
        onMouseDown={(e) => e.stopPropagation()}
        aria-label={`More actions for ${label}`}
        aria-expanded={open}
        title="More actions"
        className={cn(
          'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-transparent bg-transparent text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
          open && 'border-accent-border bg-accent-soft text-accent',
          className,
        )}
      >
        <MoreVertical size={14} strokeWidth={1.9} aria-hidden="true" />
      </button>

      <AnchoredPortal open={open} anchorRef={btnRef} onClose={close} menuWidth={mode === 'playlist' ? 240 : 196}>
        {mode === 'playlist' ? (
          <AddToPlaylistMenu
            trackIds={resolvedIds}
            onBack={() => setMode('actions')}
            onClose={close}
          />
        ) : (
          <div
            role="menu"
            aria-label={`Actions for ${label}`}
            className="flex w-[196px] flex-col gap-0.5 rounded-lg border border-border-strong bg-surface p-1 text-xs text-text-primary shadow-elevated"
          >
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void runAction('play')}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover disabled:opacity-50"
            >
              <Play size={13} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
              <span>Play</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void runAction('playNext')}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover disabled:opacity-50"
            >
              <ListStart size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
              <span>Play next</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void runAction('queue')}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover disabled:opacity-50"
            >
              <ListEnd size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
              <span>Add to queue</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void runAction('playlist')}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-surface-hover disabled:opacity-50"
            >
              <ListPlus size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
              <span>Add to playlist</span>
            </button>
          </div>
        )}
      </AnchoredPortal>
    </>
  );
}
