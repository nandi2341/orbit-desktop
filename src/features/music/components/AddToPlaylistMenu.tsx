import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Check, Loader2, Plus } from 'lucide-react';
import { getServices } from '../../../services/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { cn } from '../../../utils/cn.ts';

export interface AddToPlaylistMenuProps {
  trackIds: readonly string[];
  onClose: () => void;
  onBack?: () => void;
  className?: string;
}

/**
 * Reusable Add to Playlist popover body showing all playlists with checkmarks
 * when all target `trackIds` are already present, plus a single sticky
 * `+ Create new playlist` footer action.
 */
export function AddToPlaylistMenu({
  trackIds,
  onClose,
  onBack,
  className,
}: AddToPlaylistMenuProps) {
  const playlists = useMusicLibraryStore((s) => s.playlists);
  const loadPlaylists = useMusicLibraryStore((s) => s.loadPlaylists);
  const createPlaylist = useMusicLibraryStore((s) => s.createPlaylist);
  const addPlaylistEntry = useMusicLibraryStore((s) => s.addPlaylistEntry);

  const [membership, setMembership] = useState<Record<string, boolean>>({});
  const [loadingMembership, setLoadingMembership] = useState(false);
  const [busyPlaylistId, setBusyPlaylistId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (playlists.length === 0) {
        await loadPlaylists();
      }
      const list = useMusicLibraryStore.getState().playlists;
      if (list.length === 0 || trackIds.length === 0) return;
      setLoadingMembership(true);
      try {
        const music = getServices().music;
        const details = await Promise.all(list.map((pl) => music.getPlaylistById(pl.id)));
        if (cancelled) return;
        const map: Record<string, boolean> = {};
        for (const detail of details) {
          if (!detail) continue;
          const idSet = new Set(detail.entries.map((e) => e.trackId).filter(Boolean));
          map[detail.id] = trackIds.every((id) => idSet.has(id));
        }
        setMembership(map);
      } catch {
        // Non-fatal: still allow adding tracks even if membership check failed.
      } finally {
        if (!cancelled) setLoadingMembership(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [playlists.length, trackIds, loadPlaylists]);

  useEffect(() => {
    if (creating) {
      inputRef.current?.focus();
    }
  }, [creating]);

  async function handleAdd(playlistId: string) {
    if (trackIds.length === 0) return;
    setBusyPlaylistId(playlistId);
    setError(null);
    try {
      for (const trackId of trackIds) {
        await addPlaylistEntry(playlistId, trackId);
      }
      setMembership((prev) => ({ ...prev, [playlistId]: true }));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add to playlist.');
    } finally {
      setBusyPlaylistId(null);
    }
  }

  async function handleCreateSubmit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setBusyPlaylistId('__create__');
    setError(null);
    try {
      const created = await createPlaylist(trimmed);
      if (created) {
        for (const trackId of trackIds) {
          await addPlaylistEntry(created.id, trackId);
        }
        setNewName('');
        setCreating(false);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create playlist.');
    } finally {
      setBusyPlaylistId(null);
    }
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={cn(
        'flex max-h-[300px] w-60 flex-col overflow-hidden rounded-lg border border-border-strong bg-surface text-text-primary shadow-elevated',
        className,
      )}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle px-2.5 py-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to actions"
            className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-hover hover:text-text-primary"
          >
            <ArrowLeft size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
        <span className="truncate text-xs font-semibold text-text-primary">
          Add to playlist
        </span>
        {loadingMembership ? (
          <Loader2
            size={12}
            strokeWidth={2}
            className="ml-auto animate-spin text-text-muted"
            aria-hidden="true"
          />
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="border-b border-danger-border bg-danger-soft px-2.5 py-1.5 text-[11px] text-danger">
          {error}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {playlists.length === 0 ? (
          <div className="px-2.5 py-4 text-center text-[11px] text-text-muted">
            No playlists yet. Create one below.
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {playlists.map((pl) => {
              const hasAll = Boolean(membership[pl.id]);
              const isBusy = busyPlaylistId === pl.id;
              return (
                <li key={pl.id}>
                  <button
                    type="button"
                    disabled={busyPlaylistId !== null}
                    onClick={() => void handleAdd(pl.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-text-primary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring disabled:opacity-50"
                  >
                    <span className="truncate">{pl.name}</span>
                    {isBusy ? (
                      <Loader2
                        size={13}
                        strokeWidth={2}
                        className="shrink-0 animate-spin text-text-muted"
                        aria-hidden="true"
                      />
                    ) : hasAll ? (
                      <Check
                        size={13}
                        strokeWidth={2.4}
                        className="shrink-0 text-accent"
                        aria-label="Already in playlist"
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="shrink-0 border-t border-border-subtle bg-surface p-1.5">
        {creating ? (
          <form onSubmit={(e) => void handleCreateSubmit(e)} className="flex flex-col gap-1.5">
            <input
              ref={inputRef}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setCreating(false);
                  setNewName('');
                }
              }}
              placeholder="Playlist name"
              aria-label="New playlist name"
              className="h-7 w-full rounded-sm border border-border-subtle bg-bg/70 px-2 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <div className="flex justify-end gap-1">
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setNewName('');
                }}
                className="rounded-sm px-2 py-1 text-[11px] font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newName.trim() || busyPlaylistId !== null}
                className="rounded-sm border border-accent bg-accent px-2.5 py-1 text-[11px] font-medium text-text-on-accent hover:bg-accent-hover disabled:opacity-50"
              >
                {busyPlaylistId === '__create__' ? 'Saving...' : 'Create'}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-accent transition-colors duration-[var(--duration-fast)] hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
          >
            <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>Create new playlist</span>
          </button>
        )}
      </div>
    </div>
  );
}
