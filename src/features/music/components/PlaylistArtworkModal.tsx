import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle, ImagePlus, Trash2, Upload, X } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import type { MusicPlaylistSummary } from '../../../types/index.ts';
import { PlaylistArtwork } from './PlaylistArtwork.tsx';

export interface PlaylistArtworkModalProps {
  playlist: MusicPlaylistSummary | null;
  entryTrackIds?: readonly (string | null)[];
  onClose: () => void;
}

const MAX_LOCAL_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MiB input limit before downscale
const MAX_DIMENSION_PX = 512;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Downscales large images client-side via `<canvas>` to max 512x512 JPEG (or PNG when small)
 * to keep pinned custom playlist covers compact on disk.
 */
function downscaleImageToBase64(dataUrl: string, preferPng: boolean): Promise<{
  previewUrl: string;
  base64: string;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not initialize image processor.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const mime = preferPng ? 'image/png' : 'image/jpeg';
      const outUrl = preferPng ? canvas.toDataURL(mime) : canvas.toDataURL(mime, 0.86);
      const comma = outUrl.indexOf(',');
      if (comma < 0) {
        reject(new Error('Could not encode image data.'));
        return;
      }
      resolve({ previewUrl: outUrl, base64: outUrl.slice(comma + 1) });
    };
    img.onerror = () => reject(new Error('Selected file is not a valid image.'));
    img.src = dataUrl;
  });
}

/**
 * Custom Playlist Artwork modal matching `ArtistArtworkModal.tsx` conventions:
 * `<input type="file">` + `FileReader` (no `tauri-plugin-dialog`), client-side downscale,
 * pinned persistence outside 250 MB LRU eviction.
 */
export function PlaylistArtworkModal({
  playlist,
  entryTrackIds,
  onClose,
}: PlaylistArtworkModalProps) {
  const setPlaylistArtworkBase64 = useMusicLibraryStore((s) => s.setPlaylistArtworkBase64);
  const clearPlaylistArtwork = useMusicLibraryStore((s) => s.clearPlaylistArtwork);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [encodedBase64, setEncodedBase64] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!playlist) return;
    setPreviewUrl(null);
    setEncodedBase64(null);
    setError(null);
    setBusy(false);
    dialogRef.current?.focus();

    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [playlist, onClose]);

  if (!playlist) return null;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Select a PNG, JPEG, or WebP image file.');
      return;
    }
    if (file.size === 0 || file.size > MAX_LOCAL_IMAGE_BYTES) {
      setError('Image must be non-empty and under 10 MiB.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const scaled = await downscaleImageToBase64(dataUrl, file.type === 'image/png' && file.size < 200_000);
      setPreviewUrl(scaled.previewUrl);
      setEncodedBase64(scaled.base64);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load selected image.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSave() {
    if (!playlist || !encodedBase64) return;
    setBusy(true);
    setError(null);
    try {
      const res = await setPlaylistArtworkBase64(playlist.id, encodedBase64);
      if (res) {
        onClose();
      } else {
        setError('Could not save playlist artwork.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (!playlist) return;
    setBusy(true);
    setError(null);
    try {
      await clearPlaylistArtwork(playlist.id);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/80 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="playlist-artwork-modal-title"
        className="flex w-full max-w-md flex-col overflow-hidden rounded-xl border border-border-strong bg-surface text-text-primary shadow-elevated focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="playlist-artwork-modal-title" className="m-0 truncate text-base font-semibold">
              Playlist artwork
            </h2>
            <p className="m-0 truncate text-xs text-text-secondary">{playlist.name}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onClose}
            aria-label="Close playlist artwork dialog"
            className="h-8 w-8 shrink-0"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-col items-center gap-4 p-5">
          <div className="flex h-40 w-40 items-center justify-center overflow-hidden rounded-lg border border-border-subtle bg-bg/40">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Selected playlist cover preview"
                className="h-full w-full object-cover"
              />
            ) : (
              <PlaylistArtwork
                playlistId={playlist.id}
                customArtworkCacheKey={playlist.customArtworkCacheKey}
                entryTrackIds={entryTrackIds}
                alt={`${playlist.name} current artwork`}
                size="card"
                className="h-full w-full rounded-none border-0"
              />
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
            aria-label="Choose playlist artwork image"
          />

          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} strokeWidth={2} aria-hidden="true" />
              <span>{playlist.customArtworkCacheKey ? 'Replace image' : 'Choose image'}</span>
            </Button>

            {playlist.customArtworkCacheKey ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => void handleRemove()}
              >
                <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                <span>Remove cover</span>
              </Button>
            ) : null}
          </div>

          <p className="m-0 text-center text-[11px] text-text-muted">
            PNG, JPEG, or WebP (downscaled up to 512px). Pinned outside automatic 250 MB LRU cache
            pruning. Removing reverts to auto-collage.
          </p>

          {error ? (
            <div
              role="alert"
              className="flex w-full items-center gap-2 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={busy || !encodedBase64}
            onClick={() => void handleSave()}
          >
            <ImagePlus size={13} strokeWidth={2} aria-hidden="true" />
            <span>{busy ? 'Saving...' : 'Save cover'}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
