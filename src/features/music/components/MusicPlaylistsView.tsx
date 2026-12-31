import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  GripVertical,
  ListMusic,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { usePointerReorder } from '../../../hooks/usePointerReorder.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { isYouTubeTrackId } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatDurationMs, moveItem, pluralize } from '../musicHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { PlaylistArtwork } from './PlaylistArtwork.tsx';
import { PlaylistArtworkModal } from './PlaylistArtworkModal.tsx';

/**
 * Playlists overview and detail editor aligned with `music-playlist.jpg`.
 * Supports create, rename, delete (with confirmation), add/remove entries,
 * keyboard-accessible reordering, and visible preservation of unavailable entries.
 */
export function MusicPlaylistsView() {
  const playlists = useMusicLibraryStore((s) => s.playlists);
  const activePlaylist = useMusicLibraryStore((s) => s.activePlaylist);
  const tracks = useMusicLibraryStore((s) => s.tracksPage.items);
  const loading = useMusicLibraryStore((s) => s.loading.playlists);
  const error = useMusicLibraryStore((s) => s.error);

  const loadPlaylists = useMusicLibraryStore((s) => s.loadPlaylists);
  const openPlaylist = useMusicLibraryStore((s) => s.openPlaylist);
  const createPlaylist = useMusicLibraryStore((s) => s.createPlaylist);
  const renamePlaylist = useMusicLibraryStore((s) => s.renamePlaylist);
  const deletePlaylist = useMusicLibraryStore((s) => s.deletePlaylist);
  const addPlaylistEntry = useMusicLibraryStore((s) => s.addPlaylistEntry);
  const removePlaylistEntry = useMusicLibraryStore((s) => s.removePlaylistEntry);
  const reorderPlaylistEntries = useMusicLibraryStore((s) => s.reorderPlaylistEntries);
  const clearError = useMusicLibraryStore((s) => s.clearError);

  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const selectTrack = usePlaybackStore((s) => s.selectTrack);

  const [inDetail, setInDetail] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [addingTrack, setAddingTrack] = useState(false);
  const [selectedTrackToAdd, setSelectedTrackToAdd] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [artworkModalOpen, setArtworkModalOpen] = useState(false);

  const { containerRef, dragState, dropIndex, startDrag } = usePointerReorder(
    (_entryId, sourceIdx, targetIdx) => {
      if (!activePlaylist) return;
      const next = [...activePlaylist.entries];
      const [moved] = next.splice(sourceIdx, 1);
      if (!moved) return;
      next.splice(targetIdx, 0, moved);
      void reorderPlaylistEntries(
        activePlaylist.id,
        next.map((e) => e.id),
      );
    },
  );

  async function handleCreateSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setFormError('Enter a playlist name.');
      return;
    }
    setFormError(null);
    const created = await createPlaylist(trimmed, newDesc.trim() || undefined);
    if (created) {
      setNewName('');
      setNewDesc('');
      setCreating(false);
      await openPlaylist(created.id);
      setInDetail(true);
    }
  }

  async function handleRenameSubmit(event: FormEvent) {
    event.preventDefault();
    if (!activePlaylist) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setFormError('Playlist name must not be empty.');
      return;
    }
    setFormError(null);
    await renamePlaylist(activePlaylist.id, trimmed);
    setRenaming(false);
  }

  async function handleAddTrackSubmit(event: FormEvent) {
    event.preventDefault();
    if (!activePlaylist || !selectedTrackToAdd) return;
    await addPlaylistEntry(activePlaylist.id, selectedTrackToAdd);
    setSelectedTrackToAdd('');
    setAddingTrack(false);
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleteTarget(null);
    await deletePlaylist(id);
    if (activePlaylist?.id === id) {
      setInDetail(false);
    }
  }

  if (inDetail && activePlaylist) {
    const entries = activePlaylist.entries;

    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setInDetail(false);
              setRenaming(false);
              setAddingTrack(false);
              setFormError(null);
            }}
          >
            <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
            <span>Back to Playlists</span>
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setAddingTrack((prev) => !prev);
                setRenaming(false);
              }}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>Add track</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setRenameValue(activePlaylist.name);
                setRenaming((prev) => !prev);
                setAddingTrack(false);
                setFormError(null);
              }}
            >
              <Pencil size={13} strokeWidth={2} aria-hidden="true" />
              <span>Rename</span>
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() =>
                setDeleteTarget({ id: activePlaylist.id, name: activePlaylist.name })
              }
            >
              <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
              <span>Delete</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <button
            type="button"
            onClick={() => setArtworkModalOpen(true)}
            aria-label={`Change artwork for ${activePlaylist.name}`}
            title="Add, change, or remove playlist cover"
            className="group relative h-20 w-20 shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <PlaylistArtwork
              playlistId={activePlaylist.id}
              customArtworkCacheKey={activePlaylist.customArtworkCacheKey}
              entryTrackIds={entries.map((e) => e.trackId)}
              alt={`${activePlaylist.name} playlist artwork`}
              size="lg"
              className="h-20 w-20"
            />
            <span
              aria-hidden="true"
              className="absolute right-1 bottom-1 inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border-strong bg-surface text-text-primary shadow-card transition-colors group-hover:bg-accent group-hover:text-text-on-accent"
            >
              <Camera size={12} strokeWidth={2} />
            </span>
          </button>
          <div className="min-w-0">
            <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">
              {activePlaylist.name}
            </h2>
            <p className="mt-1 mb-0 text-xs text-text-secondary">
              {activePlaylist.description ? `${activePlaylist.description} · ` : ''}
              {entries.length} {pluralize(entries.length, 'track')}
            </p>
          </div>
        </div>

        {renaming ? (
          <form
            onSubmit={handleRenameSubmit}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-accent-border bg-bg/60 p-3"
          >
            <label htmlFor="playlist-rename-input" className="sr-only">
              New playlist name
            </label>
            <input
              id="playlist-rename-input"
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              autoFocus
              className="h-8 min-w-[200px] flex-1 rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <Button type="submit" variant="primary" size="sm">
              Save name
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setRenaming(false)}>
              Cancel
            </Button>
            {formError ? (
              <p role="alert" className="m-0 w-full text-xs text-danger">
                {formError}
              </p>
            ) : null}
          </form>
        ) : null}

        {addingTrack ? (
          <form
            onSubmit={handleAddTrackSubmit}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-border-strong bg-bg/60 p-3"
          >
            <label htmlFor="playlist-add-track-select" className="sr-only">
              Choose a track to add
            </label>
            <select
              id="playlist-add-track-select"
              value={selectedTrackToAdd}
              onChange={(e) => setSelectedTrackToAdd(e.target.value)}
              className="h-8 min-w-[220px] flex-1 rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            >
              <option value="">Select a track from loaded library...</option>
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.artistName || 'Unknown artist'})
                </option>
              ))}
            </select>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!selectedTrackToAdd}
            >
              Add to playlist
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAddingTrack(false)}>
              Cancel
            </Button>
          </form>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2 text-xs text-danger"
          >
            <span>{error}</span>
            <Button variant="ghost" size="sm" iconOnly onClick={clearError} aria-label="Dismiss error">
              <X size={13} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
        ) : null}

        {entries.length === 0 ? (
          <div className="rounded-lg border border-border-subtle bg-bg/40 px-6 py-10 text-center text-xs text-text-secondary">
            This playlist is empty. Click Add track to append songs from your library.
          </div>
        ) : (
          <div
            ref={containerRef}
            className={cn('flex flex-col gap-1', dragState && 'select-none')}
            role="list"
            aria-label={`${activePlaylist.name} entries`}
          >
            {entries.map((entry, idx) => {
              const isAvailable = entry.availability === 'ready' && Boolean(entry.trackId);
              const isCurrent = Boolean(entry.trackId && entry.trackId === currentTrackId);
              const isDragging = dragState?.itemId === entry.id;
              const showTopIndicator = Boolean(dragState) && dropIndex === idx;
              const showBottomIndicator =
                Boolean(dragState) && idx === entries.length - 1 && dropIndex === entries.length;
              return (
                <div
                  key={entry.id}
                  role="listitem"
                  aria-current={isCurrent ? 'true' : undefined}
                  data-reorder-index={idx}
                  className={cn(
                    'relative flex items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-colors duration-[var(--duration-fast)]',
                    isDragging
                      ? 'border-accent-border bg-surface-elevated opacity-55'
                      : isCurrent
                        ? 'border-accent-border bg-accent-soft'
                        : 'border-transparent hover:border-border-subtle hover:bg-surface-hover',
                    showTopIndicator && 'border-t-2 border-t-accent',
                    showBottomIndicator && 'border-b-2 border-b-accent',
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label={`Drag handle for ${entry.snapshotTitle}`}
                      title="Drag to reorder"
                      onPointerDown={(e) => startDrag(e, entry.id, idx)}
                      className="flex h-7 w-5 shrink-0 touch-none cursor-grab items-center justify-center rounded-sm text-text-muted select-none hover:text-text-primary active:cursor-grabbing"
                    >
                      <GripVertical size={14} strokeWidth={1.9} aria-hidden="true" />
                    </span>
                    <span className="w-5 shrink-0 text-right text-xs text-text-muted tabular-nums">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      disabled={!isAvailable}
                      onClick={() => {
                        if (entry.trackId) {
                          void selectTrack(entry.trackId, { startPlaying: true });
                        }
                      }}
                      aria-label={
                        isAvailable
                          ? `Play ${entry.snapshotTitle}`
                          : `${entry.snapshotTitle} (${entry.availability})`
                      }
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-elevated hover:text-text-primary disabled:opacity-40"
                    >
                      <Play size={13} strokeWidth={2.1} aria-hidden="true" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            'truncate text-[13px] font-semibold',
                            isCurrent
                              ? 'text-accent'
                              : isAvailable
                                ? 'text-text-primary'
                                : 'text-text-muted',
                          )}
                        >
                          {entry.snapshotTitle}
                        </span>
                        {isYouTubeTrackId(entry.trackId) ? (
                          <Badge tone="accent">YouTube Music</Badge>
                        ) : null}
                        {entry.availability !== 'ready' ? (
                          <Badge tone={entry.availability === 'missing' ? 'danger' : 'warning'}>
                            {entry.availability === 'missing' ? 'Missing' : 'Unavailable'}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="truncate text-xs text-text-secondary">
                        {entry.snapshotArtist || 'Unknown artist'}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <span className="w-11 text-right text-xs text-text-muted tabular-nums">
                      {formatDurationMs(entry.snapshotDurationMs)}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      disabled={idx === 0}
                      onClick={() => {
                        const reordered = moveItem(entries, idx, -1).map((e) => e.id);
                        void reorderPlaylistEntries(activePlaylist.id, reordered);
                      }}
                      aria-label={`Move ${entry.snapshotTitle} up`}
                      className="h-7 w-7"
                    >
                      <ArrowUp size={13} strokeWidth={2} aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      disabled={idx === entries.length - 1}
                      onClick={() => {
                        const reordered = moveItem(entries, idx, 1).map((e) => e.id);
                        void reorderPlaylistEntries(activePlaylist.id, reordered);
                      }}
                      aria-label={`Move ${entry.snapshotTitle} down`}
                      className="h-7 w-7"
                    >
                      <ArrowDown size={13} strokeWidth={2} aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => void removePlaylistEntry(activePlaylist.id, entry.id)}
                      aria-label={`Remove ${entry.snapshotTitle} from playlist`}
                      className="h-7 w-7 hover:text-danger"
                    >
                      <X size={13} strokeWidth={2} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <PlaylistArtworkModal
          playlist={artworkModalOpen ? activePlaylist : null}
          entryTrackIds={entries.map((e) => e.trackId)}
          onClose={() => setArtworkModalOpen(false)}
        />

        <ConfirmDialog
          open={deleteTarget !== null}
          title="Delete playlist?"
          description={`Deleting "${deleteTarget?.name ?? ''}" removes the playlist and its entries. Tracks in your library and files on disk will not be deleted.`}
          confirmLabel="Delete playlist"
          destructive
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setDeleteTarget(null)}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">Playlists</h2>
          <p className="mt-1 mb-0 text-xs text-text-secondary tabular-nums">
            {playlists.length} {pluralize(playlists.length, 'playlist')}
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setCreating((prev) => !prev);
            setFormError(null);
          }}
        >
          <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
          <span>Create playlist</span>
        </Button>
      </div>

      {creating ? (
        <form
          onSubmit={handleCreateSubmit}
          className="flex flex-col gap-2.5 rounded-lg border border-accent-border bg-bg/60 p-3.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="playlist-new-name" className="sr-only">
              Playlist name
            </label>
            <input
              id="playlist-new-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Playlist name"
              autoFocus
              className="h-8 min-w-[200px] flex-1 rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <label htmlFor="playlist-new-desc" className="sr-only">
              Playlist description (optional)
            </label>
            <input
              id="playlist-new-desc"
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Description (optional)"
              className="h-8 min-w-[200px] flex-1 rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <Button type="submit" variant="primary" size="sm">
              Create
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </div>
          {formError ? (
            <p role="alert" className="m-0 text-xs text-danger">
              {formError}
            </p>
          ) : null}
        </form>
      ) : null}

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
              void loadPlaylists();
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}

      {loading && playlists.length === 0 ? (
        <div role="status" className="py-12 text-center text-sm text-text-muted">
          Loading playlists...
        </div>
      ) : null}

      {!loading && playlists.length === 0 && !error ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border-subtle bg-bg/40 px-6 py-12 text-center">
          <ListMusic size={28} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
          <h3 className="m-0 text-sm font-semibold text-text-primary">No playlists yet</h3>
          <p className="m-0 max-w-sm text-xs text-text-secondary">
            Create a playlist to group tracks without changing files in your local library.
          </p>
        </div>
      ) : null}

      {playlists.length > 0 ? (
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
          role="list"
          aria-label="Playlists"
        >
          {playlists.map((playlist) => (
            <div key={playlist.id} role="listitem">
              <button
                type="button"
                onClick={() => {
                  void openPlaylist(playlist.id).then(() => setInDetail(true));
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-border-subtle bg-bg/40 p-3 text-left transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <PlaylistArtwork
                  playlistId={playlist.id}
                  customArtworkCacheKey={playlist.customArtworkCacheKey}
                  alt={`${playlist.name} artwork`}
                  size="lg"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-text-primary">
                    {playlist.name}
                  </div>
                  <div className="truncate text-xs text-text-muted tabular-nums">
                    {playlist.entryCount} {pluralize(playlist.entryCount, 'track')}
                  </div>
                </div>
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
