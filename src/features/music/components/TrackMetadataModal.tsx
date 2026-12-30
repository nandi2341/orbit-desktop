import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Check, RefreshCw, X } from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import type {
  MetadataEditMode,
  TrackMetadataEditResult,
  TrackMetadataPatch,
  TrackMetadataView,
} from '../../../types/index.ts';
import { formatBytes, formatDurationMs, MUSIC_FILE_STATUS_META } from '../musicHelpers.ts';
import { MusicArtwork } from './MusicArtwork.tsx';

export interface TrackMetadataModalProps {
  trackId: string | null;
  onClose: () => void;
}

interface FormState {
  title: string;
  artistName: string;
  albumTitle: string;
  albumArtist: string;
  genre: string;
  trackNumber: string;
  discNumber: string;
  year: string;
  comment: string;
}

function emptyForm(): FormState {
  return {
    title: '',
    artistName: '',
    albumTitle: '',
    albumArtist: '',
    genre: '',
    trackNumber: '',
    discNumber: '',
    year: '',
    comment: '',
  };
}

function parseOptionalInt(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  return Number.parseInt(trimmed, 10);
}

/**
 * Accessible dual-mode metadata editor for local tracks.
 * - Clearly separates editable tags from read-only source-file technical metadata.
 * - Distinguishes Database-only edits (marks fields unsynced) from Embedded file writes.
 * - Never claims original file changed when embedded write fails or is unsupported.
 */
export function TrackMetadataModal({ trackId, onClose }: TrackMetadataModalProps) {
  const getTrackMetadata = useMusicLibraryStore((s) => s.getTrackMetadata);
  const updateTrackMetadata = useMusicLibraryStore((s) => s.updateTrackMetadata);
  const refreshTrackArtwork = useMusicLibraryStore((s) => s.refreshTrackArtwork);
  const artwork = useMusicLibraryStore((s) => (trackId ? s.artworkByTrackId[trackId] : undefined));
  const storeError = useMusicLibraryStore((s) => s.error);
  const clearStoreError = useMusicLibraryStore((s) => s.clearError);

  const [metaView, setMetaView] = useState<TrackMetadataView | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [mode, setMode] = useState<MetadataEditMode>('database_only');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshingArt, setRefreshingArt] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [savedResult, setSavedResult] = useState<TrackMetadataEditResult | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<Element | null>(null);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    if (!trackId) return;
    triggerRef.current = document.activeElement;
    dialogRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (triggerRef.current instanceof HTMLElement) {
        triggerRef.current.focus();
      }
    };
  }, [trackId, onClose]);

  useEffect(() => {
    if (!trackId) {
      setMetaView(null);
      setForm(emptyForm());
      setLocalError(null);
      setSavedResult(null);
      return;
    }

    const seq = ++reqSeqRef.current;
    setLoading(true);
    setLocalError(null);
    setSavedResult(null);
    clearStoreError();

    void getTrackMetadata(trackId).then((view) => {
      if (seq !== reqSeqRef.current) return;
      setLoading(false);
      if (!view) {
        setLocalError('Could not load metadata for this track.');
        return;
      }
      setMetaView(view);
      const t = view.track;
      setForm({
        title: t.title,
        artistName: t.artistName,
        albumTitle: t.albumTitle,
        albumArtist: t.albumArtist ?? '',
        genre: t.genre ?? '',
        trackNumber: t.trackNumber !== null ? String(t.trackNumber) : '',
        discNumber: t.discNumber !== null ? String(t.discNumber) : '',
        year: t.year !== null ? String(t.year) : '',
        comment:
          view.metadataFields.find((f) => f.fieldName === 'comment')?.valueText ?? '',
      });
    });
  }, [trackId, getTrackMetadata, clearStoreError]);

  if (!trackId) return null;

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSavedResult(null);
    setLocalError(null);
  }

  function buildValidatedPatch(): TrackMetadataPatch | null {
    const trimmedTitle = form.title.trim();
    if (!trimmedTitle) {
      setLocalError('Track title must not be empty.');
      return null;
    }
    const trackNo = parseOptionalInt(form.trackNumber);
    if (trackNo === 'invalid' || (trackNo !== null && trackNo > 9999)) {
      setLocalError('Track number must be an integer between 0 and 9999.');
      return null;
    }
    const discNo = parseOptionalInt(form.discNumber);
    if (discNo === 'invalid' || (discNo !== null && discNo > 999)) {
      setLocalError('Disc number must be an integer between 0 and 999.');
      return null;
    }
    const yearVal = parseOptionalInt(form.year);
    if (yearVal === 'invalid' || (yearVal !== null && (yearVal < 1000 || yearVal > 9999))) {
      setLocalError('Year must be between 1000 and 9999.');
      return null;
    }

    const patch: TrackMetadataPatch = {};
    const orig = metaView?.track;
    const origComment =
      metaView?.metadataFields.find((f) => f.fieldName === 'comment')?.valueText ?? '';

    if (!orig || trimmedTitle !== orig.title) patch.title = trimmedTitle;
    if (!orig || form.artistName.trim() !== orig.artistName) {
      patch.artistName = form.artistName.trim() || null;
    }
    if (!orig || form.albumTitle.trim() !== orig.albumTitle) {
      patch.albumTitle = form.albumTitle.trim() || null;
    }
    if (!orig || form.albumArtist.trim() !== (orig.albumArtist ?? '')) {
      patch.albumArtist = form.albumArtist.trim() || null;
    }
    if (!orig || form.genre.trim() !== (orig.genre ?? '')) {
      patch.genre = form.genre.trim() || null;
    }
    if (!orig || trackNo !== orig.trackNumber) patch.trackNumber = trackNo;
    if (!orig || discNo !== orig.discNumber) patch.discNumber = discNo;
    if (!orig || yearVal !== orig.year) patch.year = yearVal;
    if (!orig || form.comment.trim() !== origComment) {
      patch.comment = form.comment.trim() || null;
    }
    return patch;
  }

  async function saveWithMode(targetMode: MetadataEditMode) {
    if (!trackId) return;
    const patch = buildValidatedPatch();
    if (!patch) return;

    if (Object.keys(patch).length === 0) {
      setLocalError('No metadata changes to save.');
      return;
    }

    setSaving(true);
    setLocalError(null);
    setSavedResult(null);
    clearStoreError();

    const result = await updateTrackMetadata({ trackId, mode: targetMode, patch });
    setSaving(false);
    if (!result) {
      setLocalError(
        useMusicLibraryStore.getState().error ??
          (targetMode === 'embedded_and_database'
            ? 'Embedded file write failed. Original file was preserved untouched. You can save as Database only instead.'
            : 'Could not save metadata changes.'),
      );
      return;
    }

    setSavedResult(result);
    const refreshed = await getTrackMetadata(trackId);
    if (refreshed) {
      setMetaView(refreshed);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    await saveWithMode(mode);
  }

  async function handleRefreshArtwork() {
    if (!trackId) return;
    setRefreshingArt(true);
    setLocalError(null);
    await refreshTrackArtwork(trackId);
    setRefreshingArt(false);
  }

  const primaryAsset = metaView?.track.assets.find((a) => a.isPrimary) ?? metaView?.track.assets[0];
  const fileStatusMeta = metaView ? MUSIC_FILE_STATUS_META[metaView.track.fileStatus] : null;
  const unsyncedFields = metaView?.unsyncedFields ?? [];
  const activeError = localError ?? storeError;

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
        aria-labelledby="track-metadata-modal-title"
        className="flex max-h-[calc(100vh-32px)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface text-text-primary shadow-elevated focus:outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="track-metadata-modal-title" className="m-0 truncate text-base font-semibold">
              Track Metadata
            </h2>
            <p className="m-0 truncate text-xs text-text-secondary">
              Edit tags in ORBIT database or write supported tags back to the audio file.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onClose}
            aria-label="Close metadata editor"
            className="h-8 w-8 shrink-0"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {loading ? (
            <div role="status" className="py-12 text-center text-sm text-text-muted">
              Loading track metadata...
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {/* Artwork + Source File Technical Readout (Read-only) */}
              <div className="flex flex-col gap-4 rounded-lg border border-border-subtle bg-bg/40 p-3.5 sm:flex-row">
                <div className="flex flex-col items-center gap-2">
                  <MusicArtwork
                    src={artwork ? (artwork.isPlaceholder ? null : artwork.protocolUrl) : undefined}
                    cacheKey={metaView?.track.artworkCacheKey}
                    alt={`${form.title || 'Track'} artwork`}
                    size="lg"
                    className="h-20 w-20"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={refreshingArt}
                    onClick={() => void handleRefreshArtwork()}
                    className="w-full whitespace-nowrap"
                  >
                    <RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
                    <span>{refreshingArt ? 'Refreshing...' : 'Refresh art'}</span>
                  </Button>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-text-primary">
                      Source file (read-only)
                    </span>
                    {fileStatusMeta ? (
                      <Badge tone={fileStatusMeta.tone}>{fileStatusMeta.label}</Badge>
                    ) : null}
                    {unsyncedFields.length > 0 ? (
                      <Badge tone="warning">
                        {unsyncedFields.length} unsynced {unsyncedFields.length === 1 ? 'field' : 'fields'}
                      </Badge>
                    ) : null}
                  </div>
                  <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-3">
                    <div className="col-span-2 min-w-0 sm:col-span-3">
                      <dt className="inline text-text-muted">Path: </dt>
                      <dd className="inline break-all text-text-secondary">
                        {primaryAsset?.filePath ?? 'No local file asset'}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-text-muted">Codec: </dt>
                      <dd className="inline uppercase text-text-secondary">
                        {primaryAsset?.codec ?? metaView?.track.codec ?? 'Unknown'}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-text-muted">Duration: </dt>
                      <dd className="inline tabular-nums text-text-secondary">
                        {formatDurationMs(metaView?.track.durationMs)}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-text-muted">Size: </dt>
                      <dd className="inline tabular-nums text-text-secondary">
                        {formatBytes(primaryAsset?.fileSizeBytes)}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-text-muted">Sample rate: </dt>
                      <dd className="inline tabular-nums text-text-secondary">
                        {primaryAsset?.sampleRateHz ? `${primaryAsset.sampleRateHz} Hz` : 'Unknown'}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-text-muted">Bitrate: </dt>
                      <dd className="inline tabular-nums text-text-secondary">
                        {primaryAsset?.bitrateKbps ? `${primaryAsset.bitrateKbps} kbps` : 'Unknown'}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-text-muted">Channels: </dt>
                      <dd className="inline tabular-nums text-text-secondary">
                        {primaryAsset?.channels ?? 'Unknown'}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-2 mb-0 text-[11px] text-text-muted">
                    Artwork refreshes from embedded cover art (Track, Album, Source, Placeholder).
                    Custom image upload is not available in this milestone.
                  </p>
                </div>
              </div>

              {/* Editable metadata form */}
              <form id="track-metadata-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="meta-title"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Title *
                    </label>
                    <input
                      id="meta-title"
                      type="text"
                      value={form.title}
                      onChange={(e) => updateField('title', e.target.value)}
                      maxLength={512}
                      required
                      className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 px-3 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="meta-artist"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Artist
                    </label>
                    <input
                      id="meta-artist"
                      type="text"
                      value={form.artistName}
                      onChange={(e) => updateField('artistName', e.target.value)}
                      maxLength={512}
                      className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 px-3 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="meta-album"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Album
                    </label>
                    <input
                      id="meta-album"
                      type="text"
                      value={form.albumTitle}
                      onChange={(e) => updateField('albumTitle', e.target.value)}
                      maxLength={512}
                      className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 px-3 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="meta-album-artist"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Album artist
                    </label>
                    <input
                      id="meta-album-artist"
                      type="text"
                      value={form.albumArtist}
                      onChange={(e) => updateField('albumArtist', e.target.value)}
                      maxLength={512}
                      className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 px-3 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="meta-genre"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Genre
                    </label>
                    <input
                      id="meta-genre"
                      type="text"
                      value={form.genre}
                      onChange={(e) => updateField('genre', e.target.value)}
                      maxLength={512}
                      className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 px-3 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                    <div>
                      <label
                        htmlFor="meta-track-no"
                        className="mb-1 block text-xs font-medium text-text-secondary"
                      >
                        Track #
                      </label>
                      <input
                        id="meta-track-no"
                        type="text"
                        inputMode="numeric"
                        value={form.trackNumber}
                        onChange={(e) => updateField('trackNumber', e.target.value)}
                        className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 px-3 text-xs text-text-primary tabular-nums focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="meta-disc-no"
                        className="mb-1 block text-xs font-medium text-text-secondary"
                      >
                        Disc #
                      </label>
                      <input
                        id="meta-disc-no"
                        type="text"
                        inputMode="numeric"
                        value={form.discNumber}
                        onChange={(e) => updateField('discNumber', e.target.value)}
                        className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 px-3 text-xs text-text-primary tabular-nums focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="meta-year"
                        className="mb-1 block text-xs font-medium text-text-secondary"
                      >
                        Year
                      </label>
                      <input
                        id="meta-year"
                        type="text"
                        inputMode="numeric"
                        value={form.year}
                        onChange={(e) => updateField('year', e.target.value)}
                        className="h-9 w-full rounded-md border border-border-subtle bg-bg/70 px-3 text-xs text-text-primary tabular-nums focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="meta-comment"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Comment
                    </label>
                    <textarea
                      id="meta-comment"
                      rows={2}
                      value={form.comment}
                      onChange={(e) => updateField('comment', e.target.value)}
                      maxLength={4000}
                      className="w-full rounded-md border border-border-subtle bg-bg/70 px-3 py-2 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>
                </div>

                {/* Write mode selector */}
                <fieldset className="m-0 rounded-lg border border-border-subtle bg-bg/40 p-3">
                  <legend className="px-1 text-xs font-semibold text-text-primary">
                    Save mode
                  </legend>
                  <div className="flex flex-col gap-2 text-xs sm:flex-row sm:gap-5">
                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="radio"
                        name="metadata-edit-mode"
                        checked={mode === 'database_only'}
                        onChange={() => setMode('database_only')}
                        className="mt-0.5 accent-[var(--color-accent)]"
                      />
                      <span>
                        <span className="font-medium text-text-primary">Database only</span>
                        <span className="block text-[11px] text-text-muted">
                          Original audio file stays untouched. Edits are marked unsynced.
                        </span>
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="radio"
                        name="metadata-edit-mode"
                        checked={mode === 'embedded_and_database'}
                        onChange={() => setMode('embedded_and_database')}
                        className="mt-0.5 accent-[var(--color-accent)]"
                      />
                      <span>
                        <span className="font-medium text-text-primary">
                          Embedded file and database
                        </span>
                        <span className="block text-[11px] text-text-muted">
                          Writes supported tags safely via temporary copy; keeps unrelated tags.
                        </span>
                      </span>
                    </label>
                  </div>
                </fieldset>

                {activeError ? (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
                  >
                    <span className="flex items-center gap-2">
                      <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                      <span>{activeError}</span>
                    </span>
                    {mode === 'embedded_and_database' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => void saveWithMode('database_only')}
                      >
                        Save database only instead
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                {savedResult ? (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-ready-border bg-ready-soft px-3.5 py-2 text-xs text-ready"
                  >
                    <Check size={14} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />
                    <span>
                      {savedResult.embeddedWritten
                        ? 'Updated audio file tags and ORBIT database.'
                        : savedResult.warning ?? 'Saved to ORBIT database only.'}
                    </span>
                  </div>
                ) : null}
              </form>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            type="submit"
            form="track-metadata-form"
            variant="primary"
            size="sm"
            disabled={loading || saving}
          >
            {saving ? 'Saving...' : mode === 'embedded_and_database' ? 'Write tags and save' : 'Save to database'}
          </Button>
        </div>
      </div>
    </div>
  );
}
