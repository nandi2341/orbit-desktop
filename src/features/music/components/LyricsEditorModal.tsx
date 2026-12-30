import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  FileText,
  Globe,
  PenLine,
  Search,
  X,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { useLyricsStore } from '../../../stores/lyricsStore.ts';
import type {
  LyricsSourceKind,
  ParsedLyricsDocument,
  ProviderLyricsCandidate,
  TrackLyricsRecord,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatDurationMs } from '../musicHelpers.ts';

export type LyricsEditorMode = 'clipboard' | 'online' | 'file' | 'new';

export interface LyricsEditorModalProps {
  open: boolean;
  trackId: string;
  trackTitle: string;
  trackArtist: string;
  trackAlbum?: string | null;
  trackDurationMs?: number | null;
  existingRecord: TrackLyricsRecord | null;
  initialMode?: LyricsEditorMode;
  onClose: () => void;
}

const MAX_LYRICS_FILE_BYTES = 1_048_576; // 1 MiB
const ALLOWED_EXTS = ['lrc', 'ttml', 'txt'] as const;

const ENTRY_TABS: ReadonlyArray<{
  key: LyricsEditorMode;
  label: string;
  icon: typeof ClipboardPaste;
}> = [
  { key: 'clipboard', label: 'Paste from Clipboard', icon: ClipboardPaste },
  { key: 'online', label: 'Search Online', icon: Globe },
  { key: 'file', label: 'Open Lyrics File', icon: FileText },
  { key: 'new', label: 'Start New', icon: PenLine },
];

function syncBadgeLabel(syncKind: string): string {
  if (syncKind === 'word_synced') return 'Word Sync';
  if (syncKind === 'line_synced') return 'Line Sync';
  if (syncKind === 'plain') return 'Plain Text';
  return 'None';
}

function sourceForMode(mode: LyricsEditorMode): LyricsSourceKind {
  if (mode === 'clipboard') return 'clipboard_paste';
  if (mode === 'file') return 'file_import';
  if (mode === 'online') return 'online_provider';
  return 'user_created';
}

/**
 * Accessible Lyrics Editor supporting all four approved local entry methods:
 * 1. Paste from Clipboard (plain, LRC, TTML)
 * 2. Search Online (manual opt-in LRCLIB; LRC.red deferred; Spotify unsupported)
 * 3. Open Lyrics File (.lrc, .ttml, .txt via FileReader, never modifies audio files)
 * 4. Start New (manual editor with live Rust parser validation and preview)
 */
export function LyricsEditorModal({
  open,
  trackId,
  trackTitle,
  trackArtist,
  trackAlbum,
  trackDurationMs,
  existingRecord,
  initialMode = 'new',
  onClose,
}: LyricsEditorModalProps) {
  const providers = useLyricsStore((s) => s.providers);
  const searchState = useLyricsStore((s) => s.searchState);
  const searchResults = useLyricsStore((s) => s.searchResults);
  const searchError = useLyricsStore((s) => s.searchError);
  const retryAfterSecs = useLyricsStore((s) => s.retryAfterSecs);
  const saving = useLyricsStore((s) => s.saving);
  const storeError = useLyricsStore((s) => s.error);

  const loadProviders = useLyricsStore((s) => s.loadProviders);
  const parseDraft = useLyricsStore((s) => s.parseDraft);
  const saveLocal = useLyricsStore((s) => s.saveLocal);
  const searchOnline = useLyricsStore((s) => s.searchOnline);
  const exactLookupOnline = useLyricsStore((s) => s.exactLookupOnline);
  const cancelSearch = useLyricsStore((s) => s.cancelSearch);
  const applyCandidate = useLyricsStore((s) => s.applyCandidate);
  const clearSearch = useLyricsStore((s) => s.clearSearch);
  const clearError = useLyricsStore((s) => s.clearError);

  const [mode, setMode] = useState<LyricsEditorMode>(initialMode);
  const [draftText, setDraftText] = useState('');
  const [draftExtHint, setDraftExtHint] = useState<string | null>(null);
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<ParsedLyricsDocument | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [pendingCandidate, setPendingCandidate] = useState<ProviderLyricsCandidate | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<ProviderLyricsCandidate | null>(null);

  const [queryText, setQueryText] = useState('');
  const [queryTitle, setQueryTitle] = useState(trackTitle);
  const [queryArtist, setQueryArtist] = useState(trackArtist);

  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<Element | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const parseSeqRef = useRef(0);
  const initSnapshotRef = useRef({ initialMode, trackTitle, trackArtist, rawText: existingRecord?.rawText ?? '' });
  initSnapshotRef.current = { initialMode, trackTitle, trackArtist, rawText: existingRecord?.rawText ?? '' };
  const attemptCloseRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!open) return;
    const snap = initSnapshotRef.current;
    triggerRef.current = document.activeElement;
    dialogRef.current?.focus();
    void loadProviders();

    setMode(snap.initialMode);
    setQueryTitle(snap.trackTitle);
    setQueryArtist(snap.trackArtist);
    setQueryText('');
    setConfirmDiscard(false);
    setConfirmReplace(false);
    setPendingCandidate(null);
    setSelectedCandidate(null);
    setImportedFileName(null);
    setDraftExtHint(null);
    setParseError(null);
    setPreviewDoc(null);
    setDirty(false);
    clearError();
    clearSearch();

    if (snap.initialMode === 'new' && snap.rawText) {
      setDraftText(snap.rawText);
    } else {
      setDraftText('');
    }

    return () => {
      void cancelSearch();
      if (triggerRef.current instanceof HTMLElement) {
        triggerRef.current.focus();
      }
    };
  }, [open, trackId, loadProviders, cancelSearch, clearError, clearSearch]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        attemptCloseRef.current();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  if (!open) return null;

  function attemptClose() {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose();
  }
  attemptCloseRef.current = attemptClose;

  async function runParsePreview(text: string, extHint: string | null) {
    const seq = ++parseSeqRef.current;
    if (!text.trim()) {
      setPreviewDoc(null);
      setParseError(null);
      return;
    }
    setParsing(true);
    setParseError(null);
    try {
      const doc = await parseDraft(text, extHint);
      if (seq !== parseSeqRef.current) return;
      setPreviewDoc(doc);
    } catch (err) {
      if (seq !== parseSeqRef.current) return;
      setPreviewDoc(null);
      setParseError(err instanceof Error ? err.message : 'Could not parse lyrics content.');
    } finally {
      if (seq === parseSeqRef.current) {
        setParsing(false);
      }
    }
  }

  async function handlePasteFromClipboard() {
    setParseError(null);
    clearError();
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      setParseError(
        'Clipboard access is unavailable here. Paste lyrics directly into the text box below.',
      );
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        setParseError('Clipboard is empty. Copy plain text, LRC, or TTML lyrics first.');
        return;
      }
      setDraftText(clipText);
      setDraftExtHint(null);
      setDirty(true);
      setConfirmDiscard(false);
      await runParsePreview(clipText, null);
    } catch {
      setParseError(
        'Could not read clipboard automatically. Paste lyrics directly into the text box below.',
      );
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED_EXTS.includes(ext as (typeof ALLOWED_EXTS)[number])) {
      setParseError(`Unsupported file extension ".${ext}". Choose a .lrc, .ttml, or .txt file.`);
      setPreviewDoc(null);
      setImportedFileName(null);
      return;
    }
    if (file.size === 0) {
      setParseError('Selected lyrics file is empty.');
      setPreviewDoc(null);
      setImportedFileName(null);
      return;
    }
    if (file.size > MAX_LYRICS_FILE_BYTES) {
      setParseError('Lyrics file exceeds the 1 MiB safety limit.');
      setPreviewDoc(null);
      setImportedFileName(null);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      setParseError('Could not read the selected lyrics file.');
    };
    reader.onload = () => {
      if (!(reader.result instanceof ArrayBuffer)) {
        setParseError('Could not read the selected lyrics file.');
        return;
      }
      if (reader.result.byteLength > MAX_LYRICS_FILE_BYTES) {
        setParseError('Lyrics file exceeds the 1 MiB safety limit.');
        return;
      }
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(reader.result);
      } catch {
        setParseError('Lyrics file must be valid UTF-8 text.');
        setPreviewDoc(null);
        setImportedFileName(null);
        return;
      }
      if (!text.trim() || text.includes('\0')) {
        setParseError('Selected lyrics file is empty or contains invalid binary data.');
        setPreviewDoc(null);
        setImportedFileName(null);
        return;
      }
      setImportedFileName(file.name);
      setDraftText(text);
      setDraftExtHint(ext);
      setDirty(true);
      setConfirmDiscard(false);
      void runParsePreview(text, ext);
    };
    reader.readAsArrayBuffer(file);
  }

  async function handleOnlineSearchSubmit(event: FormEvent) {
    event.preventDefault();
    clearError();
    setSelectedCandidate(null);
    await searchOnline({
      trackId,
      title: queryTitle.trim() || trackTitle,
      artist: queryArtist.trim() || trackArtist,
      album: trackAlbum ?? null,
      durationMs: trackDurationMs ?? null,
      freeTextQuery: queryText.trim() || null,
    });
  }

  async function handleExactLookup() {
    clearError();
    setSelectedCandidate(null);
    await exactLookupOnline({
      trackId,
      title: queryTitle.trim() || trackTitle,
      artist: queryArtist.trim() || trackArtist,
      album: trackAlbum ?? null,
      durationMs: trackDurationMs ?? null,
    });
  }

  async function performSaveDraft(replaceExistingConfirmed: boolean) {
    if (!draftText.trim()) {
      setParseError('Enter or import lyrics content before saving.');
      return;
    }
    if (
      !replaceExistingConfirmed &&
      existingRecord &&
      (existingRecord.userEdited || existingRecord.lockAutoOverwrite)
    ) {
      setConfirmReplace(true);
      return;
    }

    let doc = previewDoc;
    if (!doc) {
      try {
        doc = await parseDraft(draftText, draftExtHint);
        setPreviewDoc(doc);
      } catch (err) {
        setParseError(err instanceof Error ? err.message : 'Lyrics validation failed.');
        return;
      }
    }

    const hasExplicitOffset = /^\s*\[offset\s*:/im.test(draftText);
    const saved = await saveLocal({
      trackId,
      status: 'available',
      syncKind: doc.syncKind,
      rawFormat: doc.format,
      sourceKind: sourceForMode(mode),
      rawText: draftText,
      parsed: doc.parsed,
      language: doc.metadata.language ?? null,
      offsetMs: hasExplicitOffset ? doc.metadata.offsetMs : (existingRecord?.offsetMs ?? 0),
      userEdited: true,
      lockAutoOverwrite: true,
      provenance: {
        providerId: null,
        providerName: null,
        providerTrackRef: null,
        sourceRef: mode === 'file' ? importedFileName : null,
        attribution: null,
        instrumentalEvidence: null,
      },
      statusDetail: doc.warnings.length > 0 ? doc.warnings.join(' | ') : null,
      lastCheckedAt: null,
    });

    if (saved) {
      setDirty(false);
      setConfirmReplace(false);
      onClose();
    }
  }

  async function performApplyCandidate(
    candidate: ProviderLyricsCandidate,
    replaceProtected: boolean,
  ) {
    if (
      !replaceProtected &&
      existingRecord &&
      (existingRecord.userEdited || existingRecord.lockAutoOverwrite || existingRecord.sourceKind !== 'online_provider')
    ) {
      setPendingCandidate(candidate);
      return;
    }
    const result = await applyCandidate(trackId, candidate, replaceProtected);
    if (result && (result.outcome === 'saved' || result.outcome === 'unchanged')) {
      setPendingCandidate(null);
      setDirty(false);
      onClose();
    }
  }

  const activeError = parseError ?? storeError;
  const lrclibDesc = providers.find((p) => p.id === 'lrclib');
  const otherProviders = providers.filter((p) => p.id !== 'lrclib');

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/80 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) attemptClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lyrics-editor-modal-title"
        className="flex max-h-[calc(100vh-32px)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface text-text-primary shadow-elevated focus:outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="lyrics-editor-modal-title" className="m-0 truncate text-base font-semibold">
              Lyrics Editor
            </h2>
            <p className="m-0 truncate text-xs text-text-secondary">
              {trackTitle} {trackArtist ? `· ${trackArtist}` : ''} · Saves to ORBIT database (audio
              file stays untouched)
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={attemptClose}
            aria-label="Close lyrics editor"
            className="h-8 w-8 shrink-0"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>

        {/* 4 Entry method tabs */}
        <div
          role="tablist"
          aria-label="Lyrics entry methods"
          className="flex flex-wrap gap-1 border-b border-border-subtle bg-bg/40 px-4 py-2"
        >
          {ENTRY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setMode(tab.key);
                  if (tab.key !== 'file') {
                    setImportedFileName(null);
                    setDraftExtHint(null);
                  }
                  setParseError(null);
                  setConfirmReplace(false);
                  setPendingCandidate(null);
                  clearError();
                }}
                className={cn(
                  'flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  active
                    ? 'border-accent-border bg-accent-soft font-semibold text-text-primary'
                    : 'border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                <Icon
                  size={14}
                  strokeWidth={active ? 2.1 : 1.8}
                  className={cn(active ? 'text-accent' : 'text-text-muted')}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {confirmDiscard ? (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
            >
              <span>You have unsaved lyrics changes. Discard them and close?</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmDiscard(false)}
                >
                  Keep editing
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setConfirmDiscard(false);
                    setDirty(false);
                    onClose();
                  }}
                >
                  Discard changes
                </Button>
              </div>
            </div>
          ) : null}

          {confirmReplace ? (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
            >
              <span>
                This track already has saved or protected lyrics. Replace them in the ORBIT
                database?
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmReplace(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={saving}
                  onClick={() => void performSaveDraft(true)}
                >
                  Replace lyrics
                </Button>
              </div>
            </div>
          ) : null}

          {pendingCandidate ? (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
            >
              <span>
                Replace existing local or protected lyrics with this {pendingCandidate.providerName}{' '}
                result?
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setPendingCandidate(null)}
                >
                  Keep existing
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={saving}
                  onClick={() => void performApplyCandidate(pendingCandidate, true)}
                >
                  Replace with online result
                </Button>
              </div>
            </div>
          ) : null}

          {mode === 'online' ? (
            <div className="flex flex-col gap-4">
              <form
                onSubmit={handleOnlineSearchSubmit}
                className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-bg/40 p-3.5"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="lyrics-search-title"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Title
                    </label>
                    <input
                      id="lyrics-search-title"
                      type="text"
                      value={queryTitle}
                      onChange={(e) => setQueryTitle(e.target.value)}
                      className="h-9 w-full rounded-md border border-border-subtle bg-surface px-3 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="lyrics-search-artist"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Artist
                    </label>
                    <input
                      id="lyrics-search-artist"
                      type="text"
                      value={queryArtist}
                      onChange={(e) => setQueryArtist(e.target.value)}
                      className="h-9 w-full rounded-md border border-border-subtle bg-surface px-3 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="lyrics-search-query"
                      className="mb-1 block text-xs font-medium text-text-secondary"
                    >
                      Free-text search (optional)
                    </label>
                    <input
                      id="lyrics-search-query"
                      type="text"
                      value={queryText}
                      onChange={(e) => setQueryText(e.target.value)}
                      placeholder="Leave empty to search by title and artist"
                      className="h-9 w-full rounded-md border border-border-subtle bg-surface px-3 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                    <span>
                      Primary source: <strong className="text-text-secondary">{lrclibDesc?.displayName ?? 'LRCLIB'}</strong> (manual lookup only)
                    </span>
                    {otherProviders.map((p) => (
                      <span key={p.id} title={p.reason ?? undefined}>
                        <Badge tone="neutral">
                          {p.displayName}: {p.availability}
                        </Badge>
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    {searchState === 'searching' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void cancelSearch()}
                      >
                        Cancel search
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={searchState === 'searching'}
                      onClick={() => void handleExactLookup()}
                    >
                      Exact match
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={searchState === 'searching'}
                    >
                      <Search size={13} strokeWidth={2} aria-hidden="true" />
                      <span>{searchState === 'searching' ? 'Searching...' : 'Search LRCLIB'}</span>
                    </Button>
                  </div>
                </div>
              </form>

              {searchState === 'searching' ? (
                <div role="status" className="py-6 text-center text-xs text-text-muted">
                  Searching LRCLIB for matching lyrics...
                </div>
              ) : searchState === 'cancelled' ? (
                <div role="status" className="py-4 text-center text-xs text-text-muted">
                  Search cancelled. No existing lyrics were modified.
                </div>
              ) : searchState === 'not_found' ? (
                <div role="status" className="rounded-lg border border-border-subtle bg-bg/40 p-4 text-center text-xs text-text-secondary">
                  No matching lyrics found on LRCLIB. This does not mean the track is instrumental.
                </div>
              ) : searchState === 'rate_limited' ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-3.5 py-2.5 text-xs text-warning"
                >
                  <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                  <span>
                    {searchError ?? 'Rate limit reached.'}
                    {retryAfterSecs ? ` Retry in about ${retryAfterSecs}s.` : ''}
                  </span>
                </div>
              ) : searchState === 'error' ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
                >
                  <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                  <span>{searchError ?? 'Online lyrics lookup failed.'}</span>
                </div>
              ) : null}

              {searchResults.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-semibold text-text-secondary">
                      Matching candidates ({searchResults.length})
                    </div>
                    <ul className="m-0 flex max-h-72 list-none flex-col gap-1.5 overflow-y-auto p-0 pr-1">
                      {searchResults.map((cand) => {
                        const isSelected = selectedCandidate?.providerTrackRef === cand.providerTrackRef;
                        return (
                          <li key={`${cand.providerId}:${cand.providerTrackRef}`}>
                            <button
                              type="button"
                              onClick={() => setSelectedCandidate(cand)}
                              className={cn(
                                'flex w-full flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                                isSelected
                                  ? 'border-accent-border bg-accent-soft'
                                  : 'border-border-subtle bg-bg/40 hover:bg-surface-hover',
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-semibold text-text-primary">
                                  {cand.title}
                                </span>
                                <Badge
                                  tone={
                                    cand.status === 'provider_instrumental'
                                      ? 'warning'
                                      : cand.syncKind !== 'plain' && cand.syncKind !== 'none'
                                        ? 'ready'
                                        : 'neutral'
                                  }
                                >
                                  {cand.status === 'provider_instrumental'
                                    ? 'Provider instrumental'
                                    : syncBadgeLabel(cand.syncKind)}
                                </Badge>
                              </div>
                              <div className="truncate text-[11px] text-text-secondary">
                                {cand.artist}
                                {cand.album ? ` · ${cand.album}` : ''}
                                {cand.durationMs ? ` · ${formatDurationMs(cand.durationMs)}` : ''}
                              </div>
                              <div className="flex items-center justify-between text-[10px] text-text-muted">
                                <span>
                                  {cand.providerName} #{cand.providerTrackRef}
                                </span>
                                <span>
                                  Match: {cand.matchConfidence} ({cand.matchScore})
                                </span>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-semibold text-text-secondary">Candidate preview</div>
                    {selectedCandidate ? (
                      <div className="flex h-72 flex-col justify-between gap-3 rounded-lg border border-border-subtle bg-bg/40 p-3">
                        <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap text-xs text-text-primary">
                          {selectedCandidate.status === 'provider_instrumental'
                            ? 'Provider indicates this track is instrumental (no vocal lyrics).'
                            : selectedCandidate.rawText ?? 'No lyrics text returned.'}
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2">
                          <span className="truncate text-[11px] text-text-muted">
                            {selectedCandidate.attribution ?? selectedCandidate.providerName}
                          </span>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={saving || selectedCandidate.status === 'unavailable' || selectedCandidate.status === 'unsupported_format'}
                            onClick={() => void performApplyCandidate(selectedCandidate, false)}
                          >
                            <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                            <span>{saving ? 'Applying...' : 'Apply lyrics'}</span>
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex h-72 items-center justify-center rounded-lg border border-border-subtle bg-bg/40 p-4 text-center text-xs text-text-muted">
                        Select a candidate to preview lyrics before saving.
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="flex flex-col gap-3">
                {mode === 'clipboard' ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-text-secondary">
                      Supports plain text, LRC, or TTML (supported subset).
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void handlePasteFromClipboard()}
                    >
                      <ClipboardPaste size={13} strokeWidth={2} aria-hidden="true" />
                      <span>Read clipboard</span>
                    </Button>
                  </div>
                ) : null}

                {mode === 'file' ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg/40 p-3">
                    <div className="min-w-0 text-xs text-text-secondary">
                      {importedFileName ? (
                        <span className="truncate font-medium text-text-primary">
                          Loaded: {importedFileName}
                        </span>
                      ) : (
                        <span>Choose a local .lrc, .ttml, or .txt file (max 1 MiB).</span>
                      )}
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".lrc,.ttml,.txt"
                      onChange={handleFileChange}
                      aria-label="Choose lyrics file"
                      className="sr-only"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FileText size={13} strokeWidth={2} aria-hidden="true" />
                      <span>Browse file</span>
                    </Button>
                  </div>
                ) : null}

                {mode === 'new' ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                    <span>Starter template:</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const tpl = '[00:00.00]First lyric line\n[00:04.00]Second lyric line\n';
                        setDraftText(tpl);
                        setDraftExtHint('lrc');
                        setDirty(true);
                        void runParsePreview(tpl, 'lrc');
                      }}
                    >
                      LRC lines
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const tpl = 'First lyric line\nSecond lyric line\n';
                        setDraftText(tpl);
                        setDraftExtHint('txt');
                        setDirty(true);
                        void runParsePreview(tpl, 'txt');
                      }}
                    >
                      Plain text
                    </Button>
                  </div>
                ) : null}

                <div>
                  <label
                    htmlFor="lyrics-draft-textarea"
                    className="mb-1 block text-xs font-medium text-text-secondary"
                  >
                    Lyrics content
                  </label>
                  <textarea
                    id="lyrics-draft-textarea"
                    rows={12}
                    value={draftText}
                    onChange={(e) => {
                      setDraftText(e.target.value);
                      setDirty(true);
                      setConfirmReplace(false);
                      setPreviewDoc(null);
                      setParseError(null);
                    }}
                    placeholder={
                      mode === 'clipboard'
                        ? 'Paste plain text, LRC, or TTML lyrics here...'
                        : 'Write lyrics in plain text or [mm:ss.xx] LRC format...'
                    }
                    className="w-full rounded-md border border-border-subtle bg-bg/70 px-3 py-2 font-mono text-xs leading-relaxed text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                  />
                </div>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={parsing || !draftText.trim()}
                    onClick={() => void runParsePreview(draftText, draftExtHint)}
                  >
                    {parsing ? 'Validating...' : 'Validate & preview'}
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-secondary">Parsed preview</span>
                  {previewDoc ? (
                    <Badge tone={previewDoc.syncKind === 'plain' ? 'neutral' : 'ready'}>
                      {previewDoc.format.toUpperCase()} · {syncBadgeLabel(previewDoc.syncKind)}
                    </Badge>
                  ) : null}
                </div>

                <div className="h-72 overflow-y-auto rounded-lg border border-border-subtle bg-bg/40 p-3">
                  {previewDoc ? (
                    <div className="flex flex-col gap-1.5">
                      {previewDoc.warnings.length > 0 ? (
                        <div className="mb-2 rounded-md border border-warning-border bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning">
                          {previewDoc.warnings.slice(0, 3).join(' ')}
                        </div>
                      ) : null}
                      {previewDoc.parsed.lines.map((line, i) => (
                        <div key={i} className="flex items-baseline gap-2 text-xs">
                          {line.startMs !== undefined ? (
                            <span className="w-12 shrink-0 font-mono text-[10px] text-text-muted tabular-nums">
                              {formatDurationMs(line.startMs)}
                            </span>
                          ) : null}
                          <span className="text-text-primary">{line.text || '\u00A0'}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex h-full items-center justify-center text-center text-xs text-text-muted">
                      Click &quot;Validate &amp; preview&quot; to inspect parsed lines and timing
                      before saving.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeError ? (
            <div
              role="alert"
              className="mt-4 flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
            >
              <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
              <span>{activeError}</span>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <Button type="button" variant="secondary" size="sm" onClick={attemptClose}>
            Close
          </Button>
          {mode !== 'online' ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={saving || !draftText.trim()}
              onClick={() => void performSaveDraft(false)}
            >
              {saving ? 'Saving...' : 'Save lyrics'}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
