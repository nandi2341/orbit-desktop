import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  FileWarning,
  Heart,
  ListEnd,
  Lock,
  Maximize2,
  Minus,
  Music,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { useLyricsSync } from '../../../hooks/useLyricsSync.ts';
import { MAX_LYRICS_OFFSET_MS, MIN_LYRICS_OFFSET_MS } from '../../../services/lyricsSync.ts';
import { useLyricsStore } from '../../../stores/lyricsStore.ts';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import type { LyricsSourceKind, ParsedLyrics } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatDurationMs, formatPlaybackStateLabel } from '../musicHelpers.ts';
import { ArtworkLightbox } from './ArtworkLightbox.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { LyricsEditorModal, type LyricsEditorMode } from './LyricsEditorModal.tsx';
import { AddToPlaylistButton } from './MoreActionsMenu.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';

export interface MusicLyricsViewProps {
  onEditMetadata?: (trackId: string) => void;
}

const FALLBACK_INDONESIAN_MESSAGE = 'Lagu instrumental atau lirik tidak tersedia.';
const LYRICS_FONT_STORAGE_KEY = 'orbit.music.lyricsFontSize';
const MIN_LYRICS_FONT_PCT = 75;
const MAX_LYRICS_FONT_PCT = 200;
const DEFAULT_LYRICS_FONT_PCT = 100;
const STEP_LYRICS_FONT_PCT = 5;
const BASE_LYRICS_FONT_PX = 18;

function clampLyricsFontPct(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_LYRICS_FONT_PCT;
  return Math.max(MIN_LYRICS_FONT_PCT, Math.min(MAX_LYRICS_FONT_PCT, Math.round(value)));
}

function readLyricsFontPct(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_LYRICS_FONT_PCT;
    const raw = window.localStorage.getItem(LYRICS_FONT_STORAGE_KEY);
    if (!raw) return DEFAULT_LYRICS_FONT_PCT;
    const num = Number(raw);
    if (!Number.isFinite(num)) return DEFAULT_LYRICS_FONT_PCT;
    // Migrate older raw-px values (14..32) cleanly into round percentage steps.
    if (num >= 10 && num <= 40) {
      return clampLyricsFontPct(Math.round((num / BASE_LYRICS_FONT_PX) * 100 / 5) * 5);
    }
    return clampLyricsFontPct(num);
  } catch {
    return DEFAULT_LYRICS_FONT_PCT;
  }
}

function writeLyricsFontPct(pct: number): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LYRICS_FONT_STORAGE_KEY, String(pct));
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
}

function sourceLabel(sourceKind: LyricsSourceKind, providerName?: string | null): string {
  switch (sourceKind) {
    case 'user_created':
      return 'User created';
    case 'clipboard_paste':
      return 'Pasted from clipboard';
    case 'file_import':
      return 'Local file import';
    case 'sidecar':
      return 'Local sidecar file';
    case 'embedded':
      return 'Embedded audio tag';
    case 'online_provider':
      return providerName ? `${providerName}` : 'Online provider';
    default:
      return 'Local';
  }
}

function syncLabel(syncKind: string): string {
  if (syncKind === 'word_synced') return 'Word Sync';
  if (syncKind === 'line_synced') return 'Line Sync';
  if (syncKind === 'plain') return 'Plain Text';
  return 'Unsynced';
}

/**
 * Isolated scrollable lyrics renderer subscribing to active line/word updates from
 * `useLyricsSync` (M.7.3) so 4 Hz audio ticks never re-render the left track panel.
 */
function SyncedLyricsPanel({
  parsed,
  offsetMs,
  active,
  seekLocked,
  fontSizePx,
  onChangeFontSize,
  onSeekLine,
}: {
  parsed: ParsedLyrics;
  offsetMs: number;
  active: boolean;
  seekLocked: boolean;
  fontSizePx: number;
  onChangeFontSize: (delta: number) => void;
  onSeekLine?: (positionMs: number) => void;
}) {
  const { lineIndex, wordIndex } = useLyricsSync({ parsed, offsetMs, active });
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLElement | null>>([]);
  const [followPlayback, setFollowPlayback] = useState(true);
  const programmaticScrollRef = useRef(false);
  const onChangeFontSizeRef = useRef(onChangeFontSize);
  onChangeFontSizeRef.current = onChangeFontSize;

  const isSynced = parsed.syncKind === 'line_synced' || parsed.syncKind === 'word_synced';
  const activeFontPx = Math.round(fontSizePx * 1.22);
  const plainFontPx = Math.max(13, fontSizePx - 2);
  const rowGapPx = Math.max(6, Math.round(fontSizePx * 0.45));

  useEffect(() => {
    setFollowPlayback(true);
  }, [parsed]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.deltaY === 0) return;
      onChangeFontSizeRef.current(event.deltaY < 0 ? STEP_LYRICS_FONT_PCT : -STEP_LYRICS_FONT_PCT);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  useEffect(() => {
    if (!followPlayback || !isSynced || lineIndex < 0) return;
    const el = lineRefs.current[lineIndex];
    const container = containerRef.current;
    if (!el || !container) return;

    programmaticScrollRef.current = true;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
    const timer = window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 350);
    return () => window.clearTimeout(timer);
  }, [lineIndex, followPlayback, isSynced, fontSizePx]);

  function handleScroll() {
    if (programmaticScrollRef.current || !isSynced) return;
    if (followPlayback) {
      setFollowPlayback(false);
    }
  }

  return (
    <div className="relative flex min-h-[320px] flex-1 flex-col lg:min-h-0">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex flex-1 flex-col overflow-y-auto px-2 py-3 lg:absolute lg:inset-0"
      >
        {/* Static centered inner block so el.offsetTop remains relative to containerRef */}
        <div
          className="mx-auto flex w-full max-w-2xl flex-col px-3 sm:px-5"
          style={{ gap: `${rowGapPx}px` }}
        >
          {parsed.lines.map((line, idx) => {
            const isCurrent = isSynced && idx === lineIndex;
            const isPast = isSynced && lineIndex >= 0 && idx < lineIndex;
            const hasWords =
              isCurrent && parsed.syncKind === 'word_synced' && (line.words?.length ?? 0) > 0;
            const startMs = line.startMs;
            const canSeek =
              isSynced &&
              !seekLocked &&
              Boolean(onSeekLine) &&
              typeof startMs === 'number' &&
              Number.isFinite(startMs) &&
              startMs >= 0;

            const lineStyle = isSynced
              ? isCurrent
                ? { fontSize: `${activeFontPx}px`, lineHeight: 1.45 }
                : { fontSize: `${fontSizePx}px`, lineHeight: 1.55 }
              : { fontSize: `${plainFontPx}px`, lineHeight: 1.6 };

            const lineClass = cn(
              'm-0 w-full rounded-md border px-3 py-1.5 text-left transition-colors duration-[var(--duration-fast)]',
              isSynced
                ? isCurrent
                  ? 'border-accent-border bg-accent-soft font-semibold text-text-primary'
                  : isPast
                    ? 'border-transparent bg-transparent text-text-secondary'
                    : 'border-transparent bg-transparent text-text-muted'
                : 'border-transparent bg-transparent text-text-primary',
              canSeek &&
                !isCurrent &&
                'cursor-pointer hover:bg-surface-hover/70 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring',
              canSeek &&
                isCurrent &&
                'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring',
            );

            const content = hasWords
              ? line.words!.map((word, wIdx) => (
                  <span
                    key={wIdx}
                    className={cn(
                      'transition-colors duration-[var(--duration-fast)]',
                      wIdx === wordIndex
                        ? 'text-accent'
                        : wIdx < wordIndex
                          ? 'text-text-primary'
                          : 'text-text-secondary',
                    )}
                  >
                    {word.text}
                    {wIdx < line.words!.length - 1 ? ' ' : ''}
                  </span>
                ))
              : line.text || '\u00A0';

            if (canSeek && onSeekLine && typeof startMs === 'number') {
              return (
                <button
                  key={idx}
                  type="button"
                  ref={(node) => {
                    lineRefs.current[idx] = node;
                  }}
                  aria-current={isCurrent ? 'true' : undefined}
                  title={`Seek to ${formatDurationMs(startMs)}`}
                  onClick={() => onSeekLine(Math.max(0, Math.round(startMs)))}
                  style={lineStyle}
                  className={lineClass}
                >
                  {content}
                </button>
              );
            }

            return (
              <p
                key={idx}
                ref={(node) => {
                  lineRefs.current[idx] = node;
                }}
                aria-current={isCurrent ? 'true' : undefined}
                style={lineStyle}
                className={lineClass}
              >
                {content}
              </p>
            );
          })}
        </div>
      </div>

      {isSynced && !followPlayback ? (
        <div className="pointer-events-none absolute right-2 bottom-2 z-10 flex justify-end">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setFollowPlayback(true)}
            className="pointer-events-auto shadow-card"
          >
            <ArrowDown size={13} strokeWidth={2} aria-hidden="true" />
            <span>Follow playback</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Lyrics & Editor sub-view aligned with `design/reference/06-music/music-lyrics_editor.jpg`.
 * Uses semantic theme tokens only, zero backdrop blur, and strict status differentiation.
 */
export function MusicLyricsView({ onEditMetadata }: MusicLyricsViewProps = {}) {
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const currentArtist = usePlaybackStore((s) => s.queue?.currentSnapshotArtist ?? '');
  const currentDurationMs = usePlaybackStore(
    (s) => s.audio.durationMs ?? s.queue?.currentSnapshotDurationMs ?? null,
  );
  const audioState = usePlaybackStore((s) => s.audio.state);
  const deviceDisconnected = usePlaybackStore((s) => s.audio.deviceDisconnected);
  const currentArtwork = usePlaybackStore((s) => s.currentTrackArtwork);
  const activeSourceId = usePlaybackStore((s) => s.activeSourceId);
  const sources = usePlaybackStore((s) => s.sources);
  const enqueueRegular = usePlaybackStore((s) => s.enqueueRegular);
  const seek = usePlaybackStore((s) => s.seek);

  const track = useMusicLibraryStore((s) =>
    currentTrackId ? s.tracksPage.items.find((t) => t.id === currentTrackId) ?? null : null,
  );
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);

  const record = useLyricsStore((s) => s.record);
  const localResolution = useLyricsStore((s) => s.localResolution);
  const loadState = useLyricsStore((s) => s.loadState);
  const autoFetchState = useLyricsStore((s) => s.autoFetchState);
  const error = useLyricsStore((s) => s.error);
  const notice = useLyricsStore((s) => s.notice);
  const loadForTrack = useLyricsStore((s) => s.loadForTrack);
  const autoFetchForTrack = useLyricsStore((s) => s.autoFetchForTrack);
  const cancelAutoFetch = useLyricsStore((s) => s.cancelAutoFetch);
  const setOffset = useLyricsStore((s) => s.setOffset);
  const setProtection = useLyricsStore((s) => s.setProtection);
  const deleteLyrics = useLyricsStore((s) => s.deleteLyrics);
  const confirmInstrumental = useLyricsStore((s) => s.confirmInstrumental);
  const clearError = useLyricsStore((s) => s.clearError);
  const clearNotice = useLyricsStore((s) => s.clearNotice);

  const [editorOpen, setEditorOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<LyricsEditorMode>('new');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmInstOpen, setConfirmInstOpen] = useState(false);
  const [offsetDraft, setOffsetDraft] = useState('0');
  const [seekLocked, setSeekLocked] = useState(false);
  const [fontPercent, setFontPercent] = useState<number>(() => readLyricsFontPct());
  const [fontPopoverOpen, setFontPopoverOpen] = useState(false);
  const [fontDraft, setFontDraft] = useState(() => String(readLyricsFontPct()));
  const fontPopoverRef = useRef<HTMLDivElement>(null);

  const fontSizePx = (fontPercent / 100) * BASE_LYRICS_FONT_PX;

  function updateFontPercent(nextPct: number) {
    const clamped = clampLyricsFontPct(nextPct);
    setFontPercent(clamped);
    setFontDraft(String(clamped));
    writeLyricsFontPct(clamped);
  }

  function stepFontPercent(delta: number) {
    setFontPercent((prev) => {
      const next = clampLyricsFontPct(prev + delta);
      setFontDraft(String(next));
      writeLyricsFontPct(next);
      return next;
    });
  }

  useEffect(() => {
    if (!fontPopoverOpen) return;
    function handleOutside(event: MouseEvent) {
      if (fontPopoverRef.current?.contains(event.target as Node)) return;
      setFontPopoverOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setFontPopoverOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [fontPopoverOpen]);

  useEffect(() => {
    void loadForTrack(currentTrackId);
    return () => {
      void cancelAutoFetch();
    };
  }, [currentTrackId, loadForTrack, cancelAutoFetch]);

  // Metrolist-style auto-fetch from LRCLIB (once per track per session) when no lyrics exist.
  useEffect(() => {
    if (!currentTrackId || loadState !== 'ready') return;
    if (record?.status === 'available' || record?.status === 'confirmed_instrumental') return;
    const lookupTitle = track?.title ?? currentTitle ?? '';
    const lookupArtist = track?.artistName ?? currentArtist ?? '';
    if (!lookupTitle.trim()) return;
    void autoFetchForTrack({
      trackId: currentTrackId,
      title: lookupTitle,
      artist: lookupArtist,
      album: track?.albumTitle || null,
      durationMs: track?.durationMs ?? currentDurationMs ?? null,
      freeTextQuery: null,
    });
  }, [
    currentTrackId,
    loadState,
    record?.status,
    track?.title,
    track?.artistName,
    track?.albumTitle,
    track?.durationMs,
    currentTitle,
    currentArtist,
    currentDurationMs,
    autoFetchForTrack,
  ]);

  useEffect(() => {
    setOffsetDraft(String(record?.offsetMs ?? localResolution?.metadata.offsetMs ?? 0));
  }, [record?.offsetMs, localResolution?.metadata.offsetMs]);

  const effectiveStatus = record?.status ?? localResolution?.status ?? 'unavailable';
  const effectiveSyncKind = record?.syncKind ?? localResolution?.syncKind ?? 'none';
  const effectiveParsed = record?.parsed ?? localResolution?.parsed ?? null;
  const effectiveSourceKind = record?.sourceKind ?? localResolution?.sourceKind ?? null;
  const effectiveOffsetMs = record?.offsetMs ?? localResolution?.metadata.offsetMs ?? 0;
  const effectiveDetail = record?.statusDetail ?? localResolution?.statusDetail ?? null;
  const attribution =
    record?.provenance.attribution ??
    (record?.sourceKind === 'online_provider' ? record.provenance.providerName : null);

  const displayTitle = track?.title ?? currentTitle ?? 'No track selected';
  const displayArtist = track?.artistName ?? currentArtist ?? 'Unknown artist';
  const displayAlbum = track?.albumTitle ?? '';
  const sourceName = sources.find((s) => s.id === activeSourceId)?.displayName ?? 'Local Library';
  const stateLabel = formatPlaybackStateLabel(audioState, deviceDisconnected);

  function openEditor(mode: LyricsEditorMode) {
    setEditorMode(mode);
    setEditorOpen(true);
  }

  function applyOffsetChange(nextMs: number) {
    if (!currentTrackId || !record) return;
    const clamped = Math.max(MIN_LYRICS_OFFSET_MS, Math.min(MAX_LYRICS_OFFSET_MS, Math.round(nextMs)));
    setOffsetDraft(String(clamped));
    void setOffset(currentTrackId, clamped);
  }

  if (!currentTrackId) {
    return (
      <div className="flex min-h-[380px] flex-col items-center justify-center gap-3 rounded-lg border border-border-subtle bg-bg/40 p-8 text-center">
        <Music size={36} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
        <div className="text-base font-semibold text-text-primary">No track selected</div>
        <p className="m-0 max-w-sm text-xs text-text-secondary">
          Select a track from Your Library to view synchronized lyrics, manage timing offset, or add
          lyrics manually.
        </p>
        <Button variant="secondary" size="sm" onClick={() => setSubView('library')}>
          Browse Your Library
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="m-0 text-base font-semibold text-text-primary">Lyrics &amp; Editor</h2>
          {effectiveStatus === 'available' ? (
            <Badge tone={effectiveSyncKind === 'plain' ? 'neutral' : 'ready'}>
              {syncLabel(effectiveSyncKind)}
            </Badge>
          ) : effectiveStatus === 'confirmed_instrumental' ? (
            <Badge tone="accent">Confirmed instrumental</Badge>
          ) : effectiveStatus === 'provider_instrumental' ? (
            <Badge tone="warning">Provider instrumental</Badge>
          ) : effectiveStatus === 'unsupported_format' ? (
            <Badge tone="warning">Unsupported format</Badge>
          ) : loadState === 'error' ? (
            <Badge tone="danger">Error</Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <span>Current Track</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void loadForTrack(currentTrackId, { refreshLocal: true })}
            aria-label="Reload local lyrics"
            title="Reload local lyrics"
          >
            <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2 text-xs text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <Button variant="ghost" size="sm" onClick={clearError}>
            Dismiss
          </Button>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-elevated/60 px-3.5 py-2 text-xs text-text-secondary"
        >
          <span>{notice}</span>
          <Button variant="ghost" size="sm" onClick={clearNotice}>
            Dismiss
          </Button>
        </div>
      ) : null}

      {/* Main 2-column composition aligned with music-lyrics_editor.jpg */}
      <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left: Artwork + Track metadata + Actions + Offset */}
        <div className="flex min-w-0 flex-col gap-3">
          {!currentArtwork?.isPlaceholder && currentArtwork?.protocolUrl ? (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label={`Expand artwork for ${displayTitle}`}
              title="View full artwork"
              className="group relative w-full max-w-[260px] cursor-zoom-in overflow-hidden rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <MusicArtwork
                src={currentArtwork.protocolUrl}
                alt={`${displayTitle} album artwork`}
                size="card"
                className="w-full max-w-[260px]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-2 bottom-2 inline-flex h-7 w-7 items-center justify-center rounded-sm border border-border-strong bg-surface text-text-primary opacity-0 shadow-card transition-opacity duration-[var(--duration-fast)] group-hover:opacity-100 group-focus-visible:opacity-100"
              >
                <Maximize2 size={13} strokeWidth={2} />
              </span>
            </button>
          ) : (
            <MusicArtwork
              src={null}
              alt={`${displayTitle} album artwork`}
              size="card"
              className="w-full max-w-[260px]"
            />
          )}

          <div className="min-w-0">
            <div className="truncate text-base font-semibold text-text-primary">
              {displayTitle}
            </div>
            <div className="truncate text-xs text-text-secondary">
              {displayArtist}
              {displayAlbum ? ` · ${displayAlbum}` : ''}
            </div>
            <div className="mt-0.5 text-[11px] text-text-muted">
              {sourceName} · {stateLabel}
              {currentDurationMs ? ` · ${formatDurationMs(currentDurationMs)}` : ''}
            </div>
          </div>

          {/* Compact track action row aligned with TrackRow */}
          <div className="flex items-center gap-1 border-y border-border-subtle py-1.5">
            <button
              type="button"
              onClick={() => void toggleFavorite(currentTrackId)}
              aria-pressed={track?.isFavorite ?? false}
              aria-label={track?.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              title={track?.isFavorite ? 'Remove from favorites (F)' : 'Add to favorites (F)'}
              className={cn(
                'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-transparent bg-transparent transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                track?.isFavorite ? 'text-danger' : 'text-text-secondary hover:text-text-primary',
              )}
            >
              <Heart
                size={15}
                strokeWidth={1.9}
                fill={track?.isFavorite ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </button>

            <AddToPlaylistButton
              trackIds={[currentTrackId]}
              label="Add to playlist"
              className="h-8 w-8"
            />

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => void enqueueRegular(currentTrackId)}
              aria-label="Add to queue"
              title="Add to queue"
              className="h-8 w-8"
            >
              <ListEnd size={15} strokeWidth={1.85} aria-hidden="true" />
            </Button>

            {onEditMetadata ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={() => onEditMetadata(currentTrackId)}
                aria-label="Edit metadata"
                title="Edit metadata"
                className="h-8 w-8"
              >
                <SlidersHorizontal size={15} strokeWidth={1.85} aria-hidden="true" />
              </Button>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button variant="primary" size="sm" onClick={() => openEditor('new')} className="justify-center">
              <PenLine size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Lyrics editor</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openEditor('online')} className="justify-center whitespace-nowrap">
              <span className="truncate">Add or replace</span>
            </Button>
          </div>

          {/* Offset & Protection controls (persisted records) */}
          {record ? (
            <div className="mt-1 flex flex-col gap-2.5 rounded-lg border border-border-subtle bg-bg/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="lyrics-offset-input" className="text-xs font-medium text-text-secondary">
                  Timing offset (ms)
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => applyOffsetChange(0)}
                  disabled={effectiveOffsetMs === 0}
                  aria-label="Reset timing offset"
                  className="h-6 px-2 text-[11px]"
                >
                  <RotateCcw size={11} strokeWidth={2} aria-hidden="true" />
                  <span>Reset</span>
                </Button>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  iconOnly
                  onClick={() => applyOffsetChange(effectiveOffsetMs - 250)}
                  aria-label="Decrease offset by 250 ms"
                  className="h-8 w-8 shrink-0"
                >
                  <Minus size={13} strokeWidth={2} aria-hidden="true" />
                </Button>
                <input
                  id="lyrics-offset-input"
                  type="number"
                  min={MIN_LYRICS_OFFSET_MS}
                  max={MAX_LYRICS_OFFSET_MS}
                  step={50}
                  value={offsetDraft}
                  onChange={(e) => setOffsetDraft(e.target.value)}
                  onBlur={() => {
                    const num = Number(offsetDraft);
                    if (Number.isFinite(num)) {
                      applyOffsetChange(num);
                    } else {
                      setOffsetDraft(String(effectiveOffsetMs));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const num = Number(offsetDraft);
                      if (Number.isFinite(num)) applyOffsetChange(num);
                    }
                  }}
                  className="h-8 min-w-0 flex-1 rounded-md border border-border-subtle bg-surface px-2 text-center text-xs text-text-primary tabular-nums focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  iconOnly
                  onClick={() => applyOffsetChange(effectiveOffsetMs + 250)}
                  aria-label="Increase offset by 250 ms"
                  className="h-8 w-8 shrink-0"
                >
                  <Plus size={13} strokeWidth={2} aria-hidden="true" />
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={record.userEdited}
                  title={
                    record.userEdited
                      ? 'User-edited lyrics stay protected from automatic overwrite.'
                      : undefined
                  }
                  onClick={() => void setProtection(currentTrackId, !record.lockAutoOverwrite)}
                  aria-pressed={record.userEdited || record.lockAutoOverwrite}
                  className="text-[11px]"
                >
                  {record.userEdited || record.lockAutoOverwrite ? (
                    <ShieldCheck size={12} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Shield size={12} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>
                    {record.userEdited
                      ? 'Auto-overwrite: Off'
                      : record.lockAutoOverwrite
                        ? 'Auto-overwrite: Off'
                        : 'Auto-overwrite: On'}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="text-[11px] text-danger hover:text-danger"
                >
                  <Trash2 size={12} strokeWidth={2} aria-hidden="true" />
                  <span>Remove</span>
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmInstOpen(true)}
              className="self-start text-xs text-text-secondary"
            >
              Mark as confirmed instrumental
            </Button>
          )}
        </div>

        {/* Right: Lyrics viewer / Honest state surface */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2">
            <div className="min-w-0 truncate text-xs text-text-secondary">
              {effectiveSourceKind && effectiveStatus === 'available'
                ? `${sourceLabel(effectiveSourceKind, record?.provenance.providerName)}${attribution ? ` · ${attribution}` : ''}`
                : 'ORBIT Lyrics Workspace'}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {record?.userEdited ? <Badge tone="secondary">User edited</Badge> : null}
              {effectiveStatus === 'available' && effectiveParsed ? (
                <div ref={fontPopoverRef} className="relative">
                  <div
                    role="group"
                    aria-label="Lyrics font size"
                    className="inline-flex h-7 shrink-0 items-center rounded-sm border border-border-subtle bg-bg/50"
                  >
                    <button
                      type="button"
                      disabled={fontPercent <= MIN_LYRICS_FONT_PCT}
                      onClick={() => stepFontPercent(-STEP_LYRICS_FONT_PCT)}
                      aria-label="Decrease lyrics font size"
                      title="Decrease font size by 5% (Ctrl+Scroll down)"
                      className="inline-flex h-full items-center justify-center rounded-l-sm px-2 text-[11px] font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring disabled:opacity-40"
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFontDraft(String(fontPercent));
                        setFontPopoverOpen((v) => !v);
                      }}
                      aria-expanded={fontPopoverOpen}
                      aria-label={`Lyrics font size ${fontPercent}%, open controls`}
                      title="Click to adjust slider or type exact percentage"
                      className="inline-flex h-full min-w-[46px] items-center justify-center border-x border-border-subtle px-1.5 text-[11px] font-medium text-text-primary tabular-nums transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                    >
                      {fontPercent}%
                    </button>
                    <button
                      type="button"
                      disabled={fontPercent >= MAX_LYRICS_FONT_PCT}
                      onClick={() => stepFontPercent(STEP_LYRICS_FONT_PCT)}
                      aria-label="Increase lyrics font size"
                      title="Increase font size by 5% (Ctrl+Scroll up)"
                      className="inline-flex h-full items-center justify-center rounded-r-sm px-2 text-[11px] font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring disabled:opacity-40"
                    >
                      A+
                    </button>
                  </div>

                  {fontPopoverOpen ? (
                    <div
                      role="region"
                      aria-label="Lyrics font size settings"
                      className="absolute top-[calc(100%+6px)] right-0 z-[var(--z-overlay)] flex w-56 flex-col gap-2.5 rounded-lg border border-border-strong bg-surface p-3 shadow-elevated"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="lyrics-font-percent-input"
                          className="text-[11px] font-medium text-text-secondary"
                        >
                          Zoom (%)
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            id="lyrics-font-percent-input"
                            type="number"
                            min={MIN_LYRICS_FONT_PCT}
                            max={MAX_LYRICS_FONT_PCT}
                            step={STEP_LYRICS_FONT_PCT}
                            value={fontDraft}
                            onChange={(e) => setFontDraft(e.target.value)}
                            onBlur={() => {
                              const num = Number(fontDraft);
                              updateFontPercent(Number.isFinite(num) ? num : fontPercent);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const num = Number(fontDraft);
                                updateFontPercent(Number.isFinite(num) ? num : fontPercent);
                              }
                            }}
                            className="h-7 w-16 rounded-sm border border-border-subtle bg-bg/70 px-2 text-right text-xs text-text-primary tabular-nums focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                          />
                          <span className="text-[11px] text-text-muted">%</span>
                        </div>
                      </div>

                      <input
                        type="range"
                        min={MIN_LYRICS_FONT_PCT}
                        max={MAX_LYRICS_FONT_PCT}
                        step={STEP_LYRICS_FONT_PCT}
                        value={fontPercent}
                        onChange={(e) => updateFontPercent(Number(e.target.value))}
                        aria-label="Lyrics font size slider"
                        className="h-1.5 w-full cursor-pointer appearance-none rounded-pill bg-surface-elevated accent-accent"
                      />

                      <div className="flex items-center justify-between text-[10px] text-text-muted tabular-nums">
                        <span>{MIN_LYRICS_FONT_PCT}%</span>
                        <button
                          type="button"
                          onClick={() => updateFontPercent(DEFAULT_LYRICS_FONT_PCT)}
                          disabled={fontPercent === DEFAULT_LYRICS_FONT_PCT}
                          className="rounded-sm px-1.5 py-0.5 text-[11px] font-medium text-accent hover:bg-accent-soft disabled:opacity-40"
                        >
                          Reset 100%
                        </button>
                        <span>{MAX_LYRICS_FONT_PCT}%</span>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {effectiveStatus === 'available' &&
              (effectiveSyncKind === 'line_synced' || effectiveSyncKind === 'word_synced') ? (
                <button
                  type="button"
                  onClick={() => setSeekLocked((prev) => !prev)}
                  aria-pressed={seekLocked}
                  aria-label={
                    seekLocked
                      ? 'Seek locked. Click to unlock click-to-seek.'
                      : 'Seek unlocked. Click to lock click-to-seek.'
                  }
                  title={
                    seekLocked
                      ? 'Seek locked (read-only). Click to unlock.'
                      : 'Click a lyric line to seek. Click to lock.'
                  }
                  className={cn(
                    'inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-sm border px-2 text-[11px] font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    seekLocked
                      ? 'border-accent-border bg-accent-soft text-accent'
                      : 'border-transparent bg-transparent text-text-muted hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  {seekLocked ? (
                    <Lock size={12} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Unlock size={12} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>{seekLocked ? 'Seek locked' : 'Seek unlocked'}</span>
                </button>
              ) : null}
            </div>
          </div>

          {loadState === 'loading' ? (
            <div role="status" className="flex min-h-[300px] items-center justify-center text-sm text-text-muted">
              Loading lyrics...
            </div>
          ) : loadState === 'error' ? (
            <div
              role="alert"
              className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-lg border border-danger-border bg-danger-soft/40 p-6 text-center"
            >
              <AlertCircle size={28} strokeWidth={1.8} className="text-danger" aria-hidden="true" />
              <div className="text-sm font-semibold text-text-primary">Could not load lyrics</div>
              <p className="m-0 max-w-md text-xs text-text-secondary">
                {error ?? 'An error occurred while reading lyrics. This track is not marked as instrumental.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => void loadForTrack(currentTrackId)}>
                  Retry
                </Button>
                <Button variant="primary" size="sm" onClick={() => openEditor('online')}>
                  Search online
                </Button>
              </div>
            </div>
          ) : effectiveStatus === 'available' && effectiveParsed ? (
            <SyncedLyricsPanel
              parsed={effectiveParsed}
              offsetMs={effectiveOffsetMs}
              active={true}
              seekLocked={seekLocked}
              fontSizePx={fontSizePx}
              onChangeFontSize={stepFontPercent}
              onSeekLine={(ms) => void seek(ms)}
            />
          ) : effectiveStatus === 'confirmed_instrumental' ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-lg border border-border-subtle bg-bg/40 p-6 text-center">
              <MusicArtwork
                src={currentArtwork?.isPlaceholder ? null : currentArtwork?.protocolUrl}
                alt={`${displayTitle} album artwork`}
                size="lg"
                className="h-32 w-32"
              />
              <div className="text-sm font-semibold text-text-primary">Confirmed instrumental</div>
              <p className="m-0 max-w-md text-xs text-text-secondary">
                You explicitly marked this track as instrumental.
              </p>
              <Button variant="secondary" size="sm" onClick={() => openEditor('new')}>
                Add lyrics instead
              </Button>
            </div>
          ) : effectiveStatus === 'provider_instrumental' ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-lg border border-warning-border bg-warning-soft/40 p-6 text-center">
              <MusicArtwork
                src={currentArtwork?.isPlaceholder ? null : currentArtwork?.protocolUrl}
                alt={`${displayTitle} album artwork`}
                size="lg"
                className="h-32 w-32"
              />
              <div className="text-sm font-semibold text-text-primary">
                Provider indicates instrumental
              </div>
              <p className="m-0 max-w-md text-xs text-text-secondary">
                {record?.provenance.providerName ?? 'An online provider'} flagged this track as
                instrumental. Confirm manually or add lyrics if vocals are present.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => setConfirmInstOpen(true)}>
                  Confirm instrumental
                </Button>
                <Button variant="primary" size="sm" onClick={() => openEditor('new')}>
                  Add lyrics
                </Button>
              </div>
            </div>
          ) : effectiveStatus === 'unsupported_format' ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-lg border border-warning-border bg-warning-soft/30 p-6 text-center">
              <FileWarning size={28} strokeWidth={1.8} className="text-warning" aria-hidden="true" />
              <div className="text-sm font-semibold text-text-primary">
                Unsupported lyrics format
              </div>
              <p className="m-0 max-w-md text-xs text-text-secondary">
                {effectiveDetail ?? 'The detected lyrics source could not be parsed. This does not confirm the track is instrumental.'}
              </p>
              <Button variant="primary" size="sm" onClick={() => openEditor('clipboard')}>
                Open lyrics editor
              </Button>
            </div>
          ) : autoFetchState === 'searching' ? (
            <div
              role="status"
              className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-lg border border-border-subtle bg-bg/40 p-6 text-center"
            >
              <MusicArtwork
                src={currentArtwork?.isPlaceholder ? null : currentArtwork?.protocolUrl}
                alt={`${displayTitle} album artwork`}
                size="lg"
                className="h-32 w-32"
              />
              <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <RefreshCw size={14} strokeWidth={2} className="animate-spin text-accent" aria-hidden="true" />
                <span>Mencari lirik otomatis...</span>
              </div>
              <p className="m-0 max-w-md text-xs text-text-secondary">
                Searching LRCLIB by title, artist, and duration.
              </p>
            </div>
          ) : (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-lg border border-border-subtle bg-bg/40 p-6 text-center">
              <MusicArtwork
                src={currentArtwork?.isPlaceholder ? null : currentArtwork?.protocolUrl}
                alt={`${displayTitle} album artwork`}
                size="lg"
                className="h-36 w-36"
              />
              <div className="text-base font-semibold text-text-primary">
                {FALLBACK_INDONESIAN_MESSAGE}
              </div>
              <p className="m-0 max-w-md text-xs text-text-secondary">
                No local or saved lyrics were found for this track. Absence of lyrics does not
                confirm that the track is instrumental.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Button variant="primary" size="sm" onClick={() => openEditor('online')}>
                  Search online
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openEditor('file')}>
                  Open lyrics file
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openEditor('clipboard')}>
                  Paste from clipboard
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openEditor('new')}>
                  Start new
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <LyricsEditorModal
        open={editorOpen}
        trackId={currentTrackId}
        trackTitle={displayTitle}
        trackArtist={displayArtist}
        trackAlbum={displayAlbum || null}
        trackDurationMs={currentDurationMs}
        existingRecord={record}
        initialMode={editorMode}
        onClose={() => setEditorOpen(false)}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Remove saved lyrics"
        description="Remove this track's saved lyrics from the ORBIT database? Your original audio file and any external sidecar files remain untouched."
        confirmLabel="Remove lyrics"
        destructive
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          void deleteLyrics(currentTrackId);
        }}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      <ArtworkLightbox
        open={lightboxOpen}
        src={currentArtwork?.isPlaceholder ? null : currentArtwork?.protocolUrl}
        title={displayTitle}
        subtitle={[displayArtist, displayAlbum].filter(Boolean).join(' · ')}
        onClose={() => setLightboxOpen(false)}
      />

      <ConfirmDialog
        open={confirmInstOpen}
        title="Confirm instrumental track"
        description="Mark this track as confirmed instrumental in ORBIT's database? Automatic online lookups will not overwrite this setting."
        confirmLabel="Confirm instrumental"
        onConfirm={() => {
          setConfirmInstOpen(false);
          void confirmInstrumental(currentTrackId);
        }}
        onCancel={() => setConfirmInstOpen(false)}
      />
    </div>
  );
}
