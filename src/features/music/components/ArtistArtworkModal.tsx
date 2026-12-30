import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Globe,
  ImagePlus,
  Link2,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import type {
  ArtistArtworkSearchResult,
  ArtistArtworkUpdateResult,
  MusicArtistSummary,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { MusicArtwork } from './MusicArtwork.tsx';

export interface ArtistArtworkModalProps {
  artist: MusicArtistSummary | null;
  onClose: () => void;
  onUpdated: (result: ArtistArtworkUpdateResult) => void;
}

type EditorTab = 'local' | 'search' | 'url';

const MAX_LOCAL_IMAGE_BYTES = 10 * 1024 * 1024;

function sourceBadgeLabel(source: MusicArtistSummary['artworkSource']): string {
  if (source === 'manual') return 'Manual';
  if (source === 'online') return 'Online';
  if (source === 'auto') return 'Auto';
  return 'Placeholder';
}

function sourceBadgeTone(
  source: MusicArtistSummary['artworkSource'],
): 'accent' | 'ready' | 'neutral' {
  if (source === 'manual') return 'ready';
  if (source === 'online') return 'accent';
  return 'neutral';
}

function fileToBase64(file: File): Promise<{ dataUrl: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (!result || commaIdx < 0) {
        reject(new Error('Could not read selected image file.'));
        return;
      }
      resolve({ dataUrl: result, base64: result.slice(commaIdx + 1) });
    };
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Accessible Artist Artwork Editor supporting:
 * 1. Local image import (PNG/JPEG/WebP, validated & cached in Rust).
 * 2. Online image search (Wikimedia Commons with explicit attribution/license, user confirmation required).
 * 3. Direct image URL import (strict http/https + SSRF guard + magic-byte validation in Rust).
 *
 * Manual and online artist artwork stay strictly independent from track and album artwork.
 */
export function ArtistArtworkModal({ artist, onClose, onUpdated }: ArtistArtworkModalProps) {
  const setArtistArtworkBase64 = useMusicLibraryStore((s) => s.setArtistArtworkBase64);
  const searchArtistArtwork = useMusicLibraryStore((s) => s.searchArtistArtwork);
  const fetchArtistArtworkPreview = useMusicLibraryStore((s) => s.fetchArtistArtworkPreview);
  const importArtistArtworkUrl = useMusicLibraryStore((s) => s.importArtistArtworkUrl);
  const clearArtistArtwork = useMusicLibraryStore((s) => s.clearArtistArtwork);
  const storeError = useMusicLibraryStore((s) => s.error);
  const clearStoreError = useMusicLibraryStore((s) => s.clearError);

  const [tab, setTab] = useState<EditorTab>('local');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Local image state
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [localBase64, setLocalBase64] = useState<string | null>(null);
  const [localFileName, setLocalFileName] = useState<string | null>(null);

  // Online search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<ArtistArtworkSearchResult[]>([]);
  const [previewsByUrl, setPreviewsByUrl] = useState<Record<string, string | null>>({});
  const [selectedResult, setSelectedResult] = useState<ArtistArtworkSearchResult | null>(null);

  // Direct URL state
  const [urlInput, setUrlInput] = useState('');
  const [urlPreview, setUrlPreview] = useState<string | null>(null);
  const [previewingUrl, setPreviewingUrl] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    if (!artist) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();

    setTab('local');
    setError(null);
    setStatusMessage(null);
    setLocalPreview(null);
    setLocalBase64(null);
    setLocalFileName(null);
    setSearchQuery(artist.name);
    setSearchResults([]);
    setPreviewsByUrl({});
    setSelectedResult(null);
    setUrlInput('');
    setUrlPreview(null);
    clearStoreError();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      searchSeqRef.current++;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [artist, onClose, clearStoreError]);

  if (!artist) return null;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setStatusMessage(null);

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Unsupported file type. Choose a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > MAX_LOCAL_IMAGE_BYTES) {
      setError('Image exceeds the 10 MB safety limit.');
      return;
    }

    try {
      const encoded = await fileToBase64(file);
      setLocalPreview(encoded.dataUrl);
      setLocalBase64(encoded.base64);
      setLocalFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read image file.');
    }
  }

  async function handleApplyLocal() {
    if (!artist || !localBase64) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    const res = await setArtistArtworkBase64(artist.id, localBase64);
    setBusy(false);
    if (!res) {
      setError('Could not save local artist image.');
      return;
    }
    onUpdated(res);
    setStatusMessage('Manual artist artwork saved.');
    setLocalPreview(null);
    setLocalBase64(null);
    setLocalFileName(null);
  }

  async function handleSearchOnline(event: FormEvent) {
    event.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setError('Enter an artist name to search.');
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    setError(null);
    setStatusMessage(null);
    setSelectedResult(null);
    setSearchResults([]);
    setPreviewsByUrl({});

    const results = await searchArtistArtwork(trimmed);
    if (seq !== searchSeqRef.current) return;
    setSearching(false);
    setSearchResults(results);
    if (results.length === 0) {
      setStatusMessage('No matching images found on Wikimedia Commons.');
      return;
    }

    // Fetch previews sequentially/in pairs (respecting the 2-job backend media limit).
    for (let i = 0; i < results.length; i += 2) {
      if (seq !== searchSeqRef.current) return;
      const pair = results.slice(i, i + 2);
      const fetched = await Promise.all(
        pair.map(async (item) => {
          const dataUri = await fetchArtistArtworkPreview(item.previewUrl);
          return [item.previewUrl, dataUri] as const;
        }),
      );
      if (seq !== searchSeqRef.current) return;
      setPreviewsByUrl((prev) => {
        const next = { ...prev };
        for (const [k, v] of fetched) {
          next[k] = v;
        }
        return next;
      });
    }
  }

  async function handleApplySelectedOnline() {
    if (!artist || !selectedResult) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    const attributionParts = [
      selectedResult.sourceName,
      selectedResult.attribution,
      selectedResult.license,
    ].filter(Boolean);
    const res = await importArtistArtworkUrl({
      artistId: artist.id,
      imageUrl: selectedResult.downloadUrl,
      attribution: attributionParts.join(' · ') || selectedResult.sourceName,
      sourceUrl: selectedResult.sourceUrl ?? selectedResult.downloadUrl,
    });
    setBusy(false);
    if (!res) {
      setError('Could not import the selected online image.');
      return;
    }
    onUpdated(res);
    setStatusMessage('Selected online artwork saved.');
  }

  async function handlePreviewUrl() {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setError('Enter an http:// or https:// image URL.');
      return;
    }
    setPreviewingUrl(true);
    setError(null);
    setStatusMessage(null);
    setUrlPreview(null);
    const dataUri = await fetchArtistArtworkPreview(trimmed);
    setPreviewingUrl(false);
    if (!dataUri) {
      setError('Could not load preview. Check the URL and ensure it points to a JPEG, PNG, or WebP image.');
      return;
    }
    setUrlPreview(dataUri);
  }

  async function handleApplyUrl() {
    if (!artist) return;
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setError('Enter an http:// or https:// image URL.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    const res = await importArtistArtworkUrl({
      artistId: artist.id,
      imageUrl: trimmed,
      attribution: 'Imported from URL',
      sourceUrl: trimmed,
    });
    setBusy(false);
    if (!res) {
      setError('Could not import image from URL.');
      return;
    }
    onUpdated(res);
    setStatusMessage('Artist artwork imported from URL.');
    setUrlPreview(null);
  }

  async function handleResetArtwork() {
    if (!artist) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    const res = await clearArtistArtwork(artist.id);
    setBusy(false);
    if (!res) {
      setError('Could not reset artist artwork.');
      return;
    }
    onUpdated(res);
    setStatusMessage('Artist artwork reset to automatic / placeholder.');
  }

  const activeError = error ?? storeError;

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
        aria-labelledby="artist-artwork-modal-title"
        className="flex max-h-[calc(100vh-32px)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface text-text-primary shadow-elevated focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <div className="min-w-0">
            <h2
              id="artist-artwork-modal-title"
              className="m-0 truncate text-base font-semibold text-text-primary"
            >
              Artist Artwork: {artist.name}
            </h2>
            <p className="mt-0.5 mb-0 text-[11px] text-text-secondary">
              Custom artist images stay separate from album and track artwork.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onClose}
            aria-label="Close artist artwork editor"
            className="h-8 w-8"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
          {/* Current artwork summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-bg/40 p-3">
            <div className="flex min-w-0 items-center gap-3">
              <MusicArtwork
                cacheKey={artist.artworkCacheKey}
                alt={`${artist.name} current artwork`}
                size="lg"
                className="h-16 w-16 rounded-pill"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-text-primary">Current image</span>
                  <Badge tone={sourceBadgeTone(artist.artworkSource)}>
                    {sourceBadgeLabel(artist.artworkSource)}
                  </Badge>
                </div>
                {artist.artworkAttribution ? (
                  <p className="mt-1 mb-0 truncate text-[11px] text-text-secondary">
                    {artist.artworkAttribution}
                  </p>
                ) : (
                  <p className="mt-1 mb-0 text-[11px] text-text-muted">
                    Priority: Manual, then Online, then Auto, then Placeholder.
                  </p>
                )}
              </div>
            </div>

            {artist.artworkCacheKey || artist.artworkSource ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void handleResetArtwork()}
              >
                <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Remove / Reset</span>
              </Button>
            ) : null}
          </div>

          {activeError ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
              <span>{activeError}</span>
            </div>
          ) : null}

          {statusMessage ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-md border border-ready-border bg-ready-soft px-3 py-2 text-xs text-ready"
            >
              <Check size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          ) : null}

          {/* Input mode tabs */}
          <div
            role="tablist"
            aria-label="Artist artwork input method"
            className="grid grid-cols-3 gap-1 rounded-md border border-border-subtle bg-bg/50 p-1"
          >
            {(
              [
                { id: 'local', label: 'Local Image', Icon: Upload },
                { id: 'search', label: 'Search Online', Icon: Globe },
                { id: 'url', label: 'Import URL', Icon: Link2 },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTab(id);
                    setError(null);
                    setStatusMessage(null);
                  }}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-sm px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                    active
                      ? 'bg-surface-elevated text-text-primary'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  <Icon size={13} strokeWidth={1.9} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab 1: Local Image */}
          {tab === 'local' ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-bg/30 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border-strong bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-surface-hover focus-within:outline-2 focus-within:outline-focus-ring">
                  <ImagePlus size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span>Choose image file</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleFileChange(e)}
                    className="sr-only"
                  />
                </label>
                <span className="text-[11px] text-text-muted">
                  PNG, JPEG, or WebP (max 10 MB)
                </span>
              </div>

              {localPreview ? (
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <img
                    src={localPreview}
                    alt="Selected local artist artwork preview"
                    width={96}
                    height={96}
                    className="h-24 w-24 rounded-pill border border-border-subtle object-cover"
                  />
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-text-primary">
                      {localFileName ?? 'Selected image'}
                    </span>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleApplyLocal()}
                    >
                      {busy ? 'Saving...' : 'Apply image'}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Tab 2: Search Online (Wikimedia Commons) */}
          {tab === 'search' ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-bg/30 p-4">
              <form onSubmit={(e) => void handleSearchOnline(e)} className="flex gap-2">
                <label htmlFor="artist-artwork-search" className="sr-only">
                  Search artist images online
                </label>
                <input
                  id="artist-artwork-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Artist name"
                  className="h-8 min-w-0 flex-1 rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-focus-ring"
                />
                <Button type="submit" variant="secondary" size="sm" disabled={searching || busy}>
                  <Search size={13} strokeWidth={1.9} aria-hidden="true" />
                  <span>{searching ? 'Searching...' : 'Search'}</span>
                </Button>
              </form>

              <p className="m-0 text-[11px] text-text-muted">
                Searches Wikimedia Commons. Review license and attribution before applying.
              </p>

              {searchResults.length > 0 ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {searchResults.map((item) => {
                    const isSelected = selectedResult?.downloadUrl === item.downloadUrl;
                    const previewUri = previewsByUrl[item.previewUrl];
                    return (
                      <button
                        key={item.downloadUrl}
                        type="button"
                        onClick={() => setSelectedResult(item)}
                        aria-pressed={isSelected}
                        className={cn(
                          'flex flex-col gap-1.5 rounded-md border p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                          isSelected
                            ? 'border-accent-border bg-accent-soft'
                            : 'border-border-subtle bg-surface hover:bg-surface-hover',
                        )}
                      >
                        <div className="aspect-square w-full overflow-hidden rounded-sm bg-surface-elevated">
                          {previewUri ? (
                            <img
                              src={previewUri}
                              alt={item.title}
                              width={120}
                              height={120}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[10px] text-text-muted">
                              {previewUri === null ? 'No preview' : 'Loading...'}
                            </div>
                          )}
                        </div>
                        <div className="truncate text-[11px] font-medium text-text-primary">
                          {item.title}
                        </div>
                        <div className="truncate text-[10px] text-text-muted">
                          {item.license ?? item.sourceName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {selectedResult ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent-border bg-accent-soft px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-text-primary">
                      {selectedResult.title}
                    </div>
                    <div className="truncate text-[11px] text-text-secondary">
                      {selectedResult.sourceName}
                      {selectedResult.attribution ? ` · ${selectedResult.attribution}` : ''}
                      {selectedResult.license ? ` · ${selectedResult.license}` : ''}
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleApplySelectedOnline()}
                  >
                    {busy ? 'Importing...' : 'Apply selected'}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Tab 3: Import from URL */}
          {tab === 'url' ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-bg/30 p-4">
              <div className="flex flex-wrap gap-2">
                <label htmlFor="artist-artwork-url" className="sr-only">
                  Image URL
                </label>
                <input
                  id="artist-artwork-url"
                  type="url"
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    setUrlPreview(null);
                  }}
                  placeholder="https://example.com/artist.jpg"
                  className="h-8 min-w-0 flex-1 rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-focus-ring"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={previewingUrl || busy}
                  onClick={() => void handlePreviewUrl()}
                >
                  {previewingUrl ? 'Loading...' : 'Preview'}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy || !urlInput.trim()}
                  onClick={() => void handleApplyUrl()}
                >
                  {busy ? 'Importing...' : 'Apply URL'}
                </Button>
              </div>
              <p className="m-0 text-[11px] text-text-muted">
                Accepts public http:// or https:// JPEG, PNG, or WebP images (max 10 MB).
              </p>
              {urlPreview ? (
                <img
                  src={urlPreview}
                  alt="Remote image preview"
                  width={96}
                  height={96}
                  className="h-24 w-24 rounded-pill border border-border-subtle object-cover"
                />
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end border-t border-border-subtle px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
