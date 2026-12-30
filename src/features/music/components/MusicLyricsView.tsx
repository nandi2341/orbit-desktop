import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  FileWarning,
  Heart,
  ListMusic,
  ListPlus,
  Lock,
  Minus,
  Music,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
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
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { LyricsEditorModal, type LyricsEditorMode } from './LyricsEditorModal.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';

export interface MusicLyricsViewProps {
  onEditMetadata?: (trackId: string) => void;
}

const FALLBACK_INDONESIAN_MESSAGE = 'Lagu instrumental atau lirik tidak tersedia.';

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
}: {
  parsed: ParsedLyrics;
  offsetMs: number;
  active: boolean;
}) {
  const { lineIndex, wordIndex } = useLyricsSync({ parsed, offsetMs, active });
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLParagraphElement | null>>([]);
  const [followPlayback, setFollowPlayback] = useState(true);
  const programmaticScrollRef = useRef(false);

  const isSynced = parsed.syncKind === 'line_synced' || parsed.syncKind === 'word_synced';

  useEffect(() => {
    setFollowPlayback(true);
  }, [parsed]);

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
  }, [lineIndex, followPlayback, isSynced]);

  function handleScroll() {
    if (programmaticScrollRef.current || !isSynced) return;
    if (followPlayback) {
      setFollowPlayback(false);
    }
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex max-h-[420px] min-h-[300px] flex-1 flex-col gap-3 overflow-y-auto px-1 py-4"
      >
        {parsed.lines.map((line, idx) => {
          const isCurrent = isSynced && idx === lineIndex;
          const isPast = isSynced && lineIndex >= 0 && idx < lineIndex;
          const hasWords = isCurrent && parsed.syncKind === 'word_synced' && (line.words?.length ?? 0) > 0;

          return (
            <p
              key={idx}
              ref={(node) => {
                lineRefs.current[idx] = node;
              }}
              aria-current={isCurrent ? 'true' : undefined}
              className={cn(
                'm-0 rounded-md px-2 py-1 text-lg leading-relaxed transition-colors duration-[var(--duration-fast)]',
                isSynced
                  ? isCurrent
                    ? 'bg-accent-soft/40 text-[22px] font-semibold text-text-primary'
                    : isPast
                      ? 'text-text-secondary'
                      : 'text-text-muted'
                  : 'text-[15px] text-text-primary',
              )}
            >
              {hasWords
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
                : line.text || '\u00A0'}
            </p>
          );
        })}
      </div>

      {isSynced && !followPlayback ? (
        <div className="flex justify-end pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setFollowPlayback(true)}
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

  const track = useMusicLibraryStore((s) =>
    currentTrackId ? s.tracksPage.items.find((t) => t.id === currentTrackId) ?? null : null,
  );
  const playlists = useMusicLibraryStore((s) => s.playlists);
  const toggleFavorite = useMusicLibraryStore((s) => s.toggleFavorite);
  const addPlaylistEntry = useMusicLibraryStore((s) => s.addPlaylistEntry);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);

  const record = useLyricsStore((s) => s.record);
  const localResolution = useLyricsStore((s) => s.localResolution);
  const loadState = useLyricsStore((s) => s.loadState);
  const error = useLyricsStore((s) => s.error);
  const notice = useLyricsStore((s) => s.notice);
  const loadForTrack = useLyricsStore((s) => s.loadForTrack);
  const setOffset = useLyricsStore((s) => s.setOffset);
  const setProtection = useLyricsStore((s) => s.setProtection);
  const deleteLyrics = useLyricsStore((s) => s.deleteLyrics);
  const confirmInstrumental = useLyricsStore((s) => s.confirmInstrumental);
  const clearError = useLyricsStore((s) => s.clearError);
  const clearNotice = useLyricsStore((s) => s.clearNotice);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<LyricsEditorMode>('new');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmInstOpen, setConfirmInstOpen] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [offsetDraft, setOffsetDraft] = useState('0');

  useEffect(() => {
    void loadForTrack(currentTrackId);
    setPlaylistMenuOpen(false);
  }, [currentTrackId, loadForTrack]);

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
    <div className="flex flex-col gap-4">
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
          <span>Now Playing</span>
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left: Artwork + Track metadata + Actions + Offset */}
        <div className="flex min-w-0 flex-col gap-3">
          <MusicArtwork
            src={currentArtwork?.isPlaceholder ? null : currentArtwork?.protocolUrl}
            alt={`${displayTitle} album artwork`}
            size="card"
            className="w-full max-w-[260px]"
          />

          <div className="flex items-start justify-between gap-2">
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

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => void toggleFavorite(currentTrackId)}
              aria-pressed={track?.isFavorite ?? false}
              aria-label={track?.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className={cn('h-8 w-8 shrink-0', track?.isFavorite && 'text-danger')}
            >
              <Heart
                size={16}
                strokeWidth={1.9}
                fill={track?.isFavorite ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            {onEditMetadata ? (
              <Button variant="secondary" size="sm" onClick={() => onEditMetadata(currentTrackId)}>
                <SlidersHorizontal size={13} strokeWidth={1.9} aria-hidden="true" />
                <span>Edit metadata</span>
              </Button>
            ) : null}
            <Button variant="primary" size="sm" onClick={() => openEditor('new')}>
              <PenLine size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Lyrics editor</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openEditor('online')}>
              <span>Add or replace lyrics</span>
            </Button>
          </div>

          <div className="relative flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={playlists.length === 0}
              onClick={() => setPlaylistMenuOpen((v) => !v)}
              aria-expanded={playlistMenuOpen}
            >
              <ListMusic size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Add to playlist</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void enqueueRegular(currentTrackId)}
            >
              <ListPlus size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Add to queue</span>
            </Button>

            {playlistMenuOpen && playlists.length > 0 ? (
              <div className="absolute top-9 left-0 z-[var(--z-overlay)] w-52 rounded-lg border border-border-strong bg-surface p-1 shadow-elevated">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      void addPlaylistEntry(pl.id, currentTrackId);
                      setPlaylistMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs text-text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                  >
                    <span className="truncate">{pl.name}</span>
                  </button>
                ))}
              </div>
            ) : null}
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
                    <Lock size={12} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Unlock size={12} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>
                    {record.userEdited
                      ? 'Protected (edited)'
                      : record.lockAutoOverwrite
                        ? 'Protected'
                        : 'Unlocked'}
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
        <div className="flex min-w-0 flex-col">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2">
            <div className="min-w-0 truncate text-xs text-text-secondary">
              {effectiveSourceKind && effectiveStatus === 'available'
                ? `${sourceLabel(effectiveSourceKind, record?.provenance.providerName)}${attribution ? ` · ${attribution}` : ''}`
                : 'ORBIT Lyrics Workspace'}
            </div>
            {record?.userEdited ? <Badge tone="secondary">User edited</Badge> : null}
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
