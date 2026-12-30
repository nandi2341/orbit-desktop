import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Copy,
  FolderPlus,
  Globe,
  HardDrive,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import type { BadgeTone } from '../../../components/ui/Badge.tsx';
import { useMusicLibraryStore } from '../../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type { MusicFolder, MusicSourceRecord } from '../../../types/index.ts';
import { formatBytes, formatPlaybackStateLabel, pluralize } from '../musicHelpers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

function sourceStatusTone(status: MusicSourceRecord['status']): BadgeTone {
  switch (status) {
    case 'ready':
    case 'connected':
      return 'ready';
    case 'disconnected':
    case 'unavailable':
      return 'warning';
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

function sourceNote(source: MusicSourceRecord): string {
  switch (source.sourceType) {
    case 'local':
      return 'Native Rust audio engine (Symphonia + CPAL). Works completely offline without external services.';
    case 'youtube_music':
      return 'Unauthenticated InnerTube search + on-demand yt-dlp audio streaming (WebM/Opus). No login or cookies required; stream URLs stay in memory only.';
    case 'windows_media':
      return 'Windows Media Session adapter is not implemented in this milestone. Session state and volume remain isolated.';
    default:
      return 'External playback source.';
  }
}

function folderTone(avail: MusicFolder['availability']): BadgeTone {
  if (avail === 'ready') return 'ready';
  if (avail === 'missing') return 'danger';
  return 'warning';
}

/**
 * Sources, local folders/scanner controls, duplicate review, output device, and
 * artwork cache management aligned with `music-sources.jpg` and M.8.4 scope.
 * Never auto-deletes files and never duplicates backend scan/queue logic.
 */
export function MusicSourcesView() {
  const sources = usePlaybackStore((s) => s.sources);
  const activeSourceId = usePlaybackStore((s) => s.activeSourceId);
  const audioState = usePlaybackStore((s) => s.audio.state);
  const deviceDisconnected = usePlaybackStore((s) => s.audio.deviceDisconnected);
  const selectedDeviceId = usePlaybackStore((s) => s.audio.selectedDeviceId);
  const devices = usePlaybackStore((s) => s.devices);
  const switchSource = usePlaybackStore((s) => s.switchSource);
  const setSourceVolume = usePlaybackStore((s) => s.setSourceVolume);
  const refreshDevices = usePlaybackStore((s) => s.refreshDevices);
  const selectDevice = usePlaybackStore((s) => s.selectDevice);
  const queueCount = usePlaybackStore(
    (s) => (s.queue?.priorityItems.length ?? 0) + (s.queue?.regularItems.length ?? 0),
  );

  const folders = useMusicLibraryStore((s) => s.folders);
  const activeScanJob = useMusicLibraryStore((s) => s.activeScanJob);
  const scanJobs = useMusicLibraryStore((s) => s.scanJobs);
  const watcherStatus = useMusicLibraryStore((s) => s.watcherStatus);
  const duplicateGroups = useMusicLibraryStore((s) => s.duplicateGroups);
  const artworkCacheStats = useMusicLibraryStore((s) => s.artworkCacheStats);
  const error = useMusicLibraryStore((s) => s.error);
  const scanning = useMusicLibraryStore((s) => s.loading.scan);

  const registerFolder = useMusicLibraryStore((s) => s.registerFolder);
  const removeFolder = useMusicLibraryStore((s) => s.removeFolder);
  const scanFolder = useMusicLibraryStore((s) => s.scanFolder);
  const scanAllFolders = useMusicLibraryStore((s) => s.scanAllFolders);
  const cancelScan = useMusicLibraryStore((s) => s.cancelScan);
  const setWatcherEnabled = useMusicLibraryStore((s) => s.setWatcherEnabled);
  const detectDuplicates = useMusicLibraryStore((s) => s.detectDuplicates);
  const refreshAvailability = useMusicLibraryStore((s) => s.refreshAvailability);
  const clearArtworkCache = useMusicLibraryStore((s) => s.clearArtworkCache);
  const backfillMissingArtwork = useMusicLibraryStore((s) => s.backfillMissingArtwork);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);
  const clearError = useMusicLibraryStore((s) => s.clearError);

  const ytdlpStatus = useYouTubeStore((s) => s.ytdlpStatus);
  const checkingYtdlp = useYouTubeStore((s) => s.checkingStatus);
  const savingCustomPath = useYouTubeStore((s) => s.savingCustomPath);
  const streamCacheStats = useYouTubeStore((s) => s.cacheStats);
  const clearingStreamCache = useYouTubeStore((s) => s.clearingCache);
  const refreshYtdlpStatus = useYouTubeStore((s) => s.refreshStatus);
  const saveYtdlpCustomPath = useYouTubeStore((s) => s.saveCustomPath);
  const refreshStreamCacheStats = useYouTubeStore((s) => s.refreshCacheStats);
  const clearStreamCache = useYouTubeStore((s) => s.clearCache);

  const [folderPath, setFolderPath] = useState('');
  const [folderLabel, setFolderLabel] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<MusicFolder | null>(null);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [confirmClearStreamCache, setConfirmClearStreamCache] = useState(false);
  const [recoveringArt, setRecoveringArt] = useState(false);
  const [recoverySummary, setRecoverySummary] = useState<string | null>(null);
  const [customYtdlpDraft, setCustomYtdlpDraft] = useState('');

  useEffect(() => {
    void refreshYtdlpStatus();
    void refreshStreamCacheStats();
  }, [refreshYtdlpStatus, refreshStreamCacheStats]);

  useEffect(() => {
    if (ytdlpStatus?.customPath !== undefined) {
      setCustomYtdlpDraft(ytdlpStatus.customPath ?? '');
    }
  }, [ytdlpStatus?.customPath]);

  const visibleSources = sources.filter((s) => s.sourceType !== 'spotify');

  async function handleRegisterSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = folderPath.trim();
    if (!trimmed) {
      setFolderError('Enter a local folder path to register.');
      return;
    }
    setFolderError(null);
    const created = await registerFolder(trimmed, folderLabel.trim() || undefined);
    if (!created) {
      setFolderError(
        useMusicLibraryStore.getState().error ??
          'Could not register folder. Verify the path and check for duplicates.',
      );
      return;
    }
    setFolderPath('');
    setFolderLabel('');
    void scanFolder(created.id, 'initial');
  }

  async function handleConfirmRemoveFolder() {
    if (!removeTarget) return;
    const id = removeTarget.id;
    setRemoveTarget(null);
    await removeFolder(id);
  }

  async function handleConfirmClearCache() {
    setConfirmClearCache(false);
    await clearArtworkCache();
  }

  async function handleConfirmClearStreamCache() {
    setConfirmClearStreamCache(false);
    await clearStreamCache();
  }

  async function handleSaveCustomYtdlp(event: FormEvent) {
    event.preventDefault();
    await saveYtdlpCustomPath(customYtdlpDraft.trim() || null);
  }

  const lastCompletedJob = scanJobs[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">
          Music sources
        </h2>
        <p className="mt-1 mb-0 text-xs text-text-secondary">
          Manage playback sources, local folders, scanning, duplicate review, and cache settings.
        </p>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <Button variant="ghost" size="sm" iconOnly onClick={clearError} aria-label="Dismiss error">
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {/* Section 1: Playback sources */}
      <section aria-labelledby="sources-list-heading" className="flex flex-col gap-3">
        <h3 id="sources-list-heading" className="m-0 text-sm font-semibold text-text-primary">
          Playback sources
        </h3>
        <div className="flex flex-col gap-2.5">
          {visibleSources.map((source) => {
            const isActive = source.id === activeSourceId;
            const isYouTube = source.sourceType === 'youtube_music';
            const effectiveVol = source.muted ? 0 : source.volume;
            const effectiveBadgeTone: BadgeTone = isYouTube
              ? ytdlpStatus?.available
                ? 'ready'
                : 'warning'
              : sourceStatusTone(source.status);
            const effectiveBadgeLabel = isYouTube
              ? checkingYtdlp
                ? 'checking'
                : ytdlpStatus?.available
                  ? 'ready'
                  : 'unavailable'
              : source.status;
            const SourceIcon = isYouTube ? Globe : HardDrive;

            return (
              <div
                key={source.id}
                className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-bg/40 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <SourceIcon
                        size={15}
                        strokeWidth={1.85}
                        className={isActive ? 'text-accent' : 'text-text-muted'}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-semibold text-text-primary">
                        {source.displayName}
                      </span>
                      <Badge tone={effectiveBadgeTone}>{effectiveBadgeLabel}</Badge>
                      {isActive ? <Badge tone="accent">Active</Badge> : null}
                    </div>
                    <p className="mt-1 mb-0 text-xs text-text-secondary">{sourceNote(source)}</p>
                    {source.lastError ? (
                      <p className="mt-1 mb-0 text-xs text-danger">{source.lastError}</p>
                    ) : null}
                    {isActive ? (
                      <p className="mt-1.5 mb-0 text-[11px] text-text-muted tabular-nums">
                        State: {formatPlaybackStateLabel(audioState, deviceDisconnected)} ·{' '}
                        {queueCount} {pluralize(queueCount, 'item')} queued
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {source.sourceType === 'local' && isActive ? (
                      <Button variant="secondary" size="sm" onClick={() => setSubView('library')}>
                        Browse library
                      </Button>
                    ) : (
                      <Button
                        variant={isActive ? 'secondary' : 'primary'}
                        size="sm"
                        disabled={isActive}
                        onClick={() => void switchSource(source.id)}
                      >
                        {isActive ? 'Active source' : 'Switch source'}
                      </Button>
                    )}
                  </div>
                </div>

                {/* yt-dlp detection & optional custom executable path for YouTube Music */}
                {isYouTube ? (
                  <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-text-primary">yt-dlp status:</span>
                        {checkingYtdlp ? (
                          <span className="text-text-muted">Checking availability...</span>
                        ) : ytdlpStatus?.available ? (
                          <span className="text-ready tabular-nums">
                            Ready{ytdlpStatus.version ? ` (v${ytdlpStatus.version})` : ''} ·{' '}
                            {ytdlpStatus.source === 'custom' ? 'Custom path' : 'PATH'}
                          </span>
                        ) : (
                          <span className="text-warning">
                            Unavailable ({ytdlpStatus?.errorCode ?? 'YTDLP_NOT_FOUND'})
                          </span>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={checkingYtdlp}
                        onClick={() => void refreshYtdlpStatus()}
                      >
                        <RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
                        <span>Recheck</span>
                      </Button>
                    </div>
                    {!ytdlpStatus?.available && !checkingYtdlp ? (
                      <p className="m-0 text-[11px] text-text-secondary">
                        Install with{' '}
                        <code className="rounded-sm bg-bg px-1.5 py-0.5 text-text-primary">
                          winget install yt-dlp.yt-dlp
                        </code>{' '}
                        or specify a custom executable path below.
                      </p>
                    ) : null}
                    <form
                      onSubmit={(e) => void handleSaveCustomYtdlp(e)}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <label htmlFor="ytdlp-custom-path" className="sr-only">
                        Custom yt-dlp executable path (optional)
                      </label>
                      <input
                        id="ytdlp-custom-path"
                        type="text"
                        value={customYtdlpDraft}
                        onChange={(e) => setCustomYtdlpDraft(e.target.value)}
                        placeholder="Optional custom yt-dlp path (e.g. C:\tools\yt-dlp.exe)"
                        className="h-8 min-w-[220px] flex-1 rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
                      />
                      <Button
                        type="submit"
                        variant="secondary"
                        size="sm"
                        disabled={savingCustomPath}
                      >
                        {savingCustomPath ? 'Checking...' : 'Save & check'}
                      </Button>
                      {ytdlpStatus?.customPath ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={savingCustomPath}
                          onClick={() => {
                            setCustomYtdlpDraft('');
                            void saveYtdlpCustomPath(null);
                          }}
                        >
                          Clear
                        </Button>
                      ) : null}
                    </form>
                  </div>
                ) : null}

                {/* Independent per-source volume */}
                <div className="flex items-center gap-2 border-t border-border-subtle pt-2.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => void setSourceVolume(source.id, source.volume, !source.muted)}
                    aria-pressed={source.muted}
                    aria-label={
                      source.muted
                        ? `Unmute ${source.displayName}`
                        : `Mute ${source.displayName}`
                    }
                    className="h-7 w-7 shrink-0"
                  >
                    {source.muted || effectiveVol === 0 ? (
                      <VolumeX size={14} strokeWidth={1.85} aria-hidden="true" />
                    ) : (
                      <Volume2 size={14} strokeWidth={1.85} aria-hidden="true" />
                    )}
                  </Button>
                  <label htmlFor={`source-vol-${source.id}`} className="sr-only">
                    Volume for {source.displayName}
                  </label>
                  <input
                    id={`source-vol-${source.id}`}
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={effectiveVol}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      void setSourceVolume(source.id, v, v === 0);
                    }}
                    className="h-1.5 w-full max-w-[200px] cursor-pointer rounded-pill bg-surface-elevated accent-[var(--color-accent)]"
                  />
                  <span className="w-9 text-right text-xs text-text-muted tabular-nums">
                    {effectiveVol}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Registered folders & scanner */}
      <section aria-labelledby="folders-scanner-heading" className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="folders-scanner-heading" className="m-0 text-sm font-semibold text-text-primary">
              Local folders and scanner
            </h3>
            <p className="m-0 text-xs text-text-secondary">
              Register local folders for incremental scanning. Removing a folder never deletes files from disk.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={scanning || folders.length === 0}
              onClick={() => void scanAllFolders('incremental')}
            >
              <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
              <span>Scan all</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refreshAvailability()}
            >
              Check availability
            </Button>
            <Button
              variant={watcherStatus?.enabled ? 'primary' : 'secondary'}
              size="sm"
              aria-pressed={watcherStatus?.enabled ?? false}
              onClick={() => void setWatcherEnabled(!(watcherStatus?.enabled ?? false))}
            >
              {watcherStatus?.enabled ? 'Watcher On' : 'Watcher Off'}
            </Button>
          </div>
        </div>

        {/* Register folder form (validated path input; native dialog plugin not installed) */}
        <form
          onSubmit={handleRegisterSubmit}
          className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg/40 p-3.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="folder-path-input" className="sr-only">
              Local folder path
            </label>
            <input
              id="folder-path-input"
              type="text"
              value={folderPath}
              onChange={(e) => {
                setFolderPath(e.target.value);
                setFolderError(null);
              }}
              placeholder="C:\Users\You\Music"
              className="h-8 min-w-[240px] flex-1 rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <label htmlFor="folder-label-input" className="sr-only">
              Folder label (optional)
            </label>
            <input
              id="folder-label-input"
              type="text"
              value={folderLabel}
              onChange={(e) => setFolderLabel(e.target.value)}
              placeholder="Label (optional)"
              className="h-8 w-44 rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <Button type="submit" variant="primary" size="sm">
              <FolderPlus size={13} strokeWidth={2} aria-hidden="true" />
              <span>Register folder</span>
            </Button>
          </div>
          <p className="m-0 text-[11px] text-text-muted">
            Enter a local folder path to register and scan. Native OS folder picker requires
            tauri-plugin-dialog, which is not yet installed.
          </p>
          {folderError ? (
            <p role="alert" className="m-0 text-xs text-danger">
              {folderError}
            </p>
          ) : null}
          {watcherStatus?.lastError ? (
            <p role="alert" className="m-0 text-xs text-warning">
              Watcher notice: {watcherStatus.lastError}
            </p>
          ) : null}
        </form>

        {/* Active scan progress or last scan summary */}
        {activeScanJob ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-border bg-accent-soft px-3.5 py-2.5 text-xs"
          >
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-accent">
                Scanning ({activeScanJob.scanMode})
              </div>
              <div className="truncate text-text-secondary tabular-nums">
                Discovered {activeScanJob.discoveredCount}, indexed {activeScanJob.indexedCount},
                skipped {activeScanJob.skippedCount}, failed {activeScanJob.failedCount}
              </div>
              {activeScanJob.currentPath ? (
                <div className="truncate text-[11px] text-text-muted">
                  {activeScanJob.currentPath}
                </div>
              ) : null}
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void cancelScan(activeScanJob.id)}
            >
              Cancel scan
            </Button>
          </div>
        ) : lastCompletedJob ? (
          <div className="rounded-lg border border-border-subtle bg-bg/40 px-3.5 py-2 text-xs text-text-secondary tabular-nums">
            Last scan ({lastCompletedJob.scanMode}):{' '}
            <strong className="font-medium text-text-primary">{lastCompletedJob.status}</strong>,
            indexed {lastCompletedJob.indexedCount}, skipped {lastCompletedJob.skippedCount},
            failed {lastCompletedJob.failedCount}
            {lastCompletedJob.errors.length > 0 ? (
              <span className="ml-2 text-danger">
                ({lastCompletedJob.errors.length} {pluralize(lastCompletedJob.errors.length, 'error')})
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Registered folder list */}
        {folders.length === 0 ? (
          <div className="rounded-lg border border-border-subtle bg-bg/40 px-4 py-6 text-center text-xs text-text-secondary">
            No folders registered yet. Add a folder path above to build your local library.
          </div>
        ) : (
          <div className="flex flex-col gap-2" role="list" aria-label="Registered music folders">
            {folders.map((folder) => (
              <div
                key={folder.id}
                role="listitem"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-bg/40 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[13px] font-semibold text-text-primary">
                      {folder.label}
                    </span>
                    <Badge tone={folderTone(folder.availability)}>{folder.availability}</Badge>
                    <span className="text-[11px] text-text-muted tabular-nums">
                      {folder.trackCount} {pluralize(folder.trackCount, 'track')}
                    </span>
                  </div>
                  <div className="truncate text-[11px] text-text-secondary">{folder.path}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={scanning}
                    onClick={() => void scanFolder(folder.id, 'incremental')}
                  >
                    Rescan
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={scanning}
                    onClick={() => void scanFolder(folder.id, 'full')}
                  >
                    Full scan
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => setRemoveTarget(folder)}
                    aria-label={`Remove folder ${folder.label}`}
                    className="h-8 w-8 hover:text-danger"
                  >
                    <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Duplicate Review (read-only safety) */}
      <section aria-labelledby="duplicates-heading" className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="duplicates-heading" className="m-0 text-sm font-semibold text-text-primary">
              Duplicate review
            </h3>
            <p className="m-0 text-xs text-text-secondary">
              ORBIT detects exact byte matches (SHA-256) and metadata candidates. No files are
              ever deleted or merged automatically.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void detectDuplicates()}>
            <Copy size={13} strokeWidth={2} aria-hidden="true" />
            <span>Scan for duplicates</span>
          </Button>
        </div>

        {duplicateGroups.length === 0 ? (
          <div className="rounded-lg border border-border-subtle bg-bg/40 px-4 py-5 text-xs text-text-secondary">
            No duplicate groups detected. Run Scan for duplicates after indexing your folders.
          </div>
        ) : (
          <div className="flex flex-col gap-2.5" role="list" aria-label="Duplicate groups">
            {duplicateGroups.map((group) => (
              <div
                key={group.id}
                role="listitem"
                className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg/40 p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={group.matchKind === 'exact_bytes' ? 'warning' : 'neutral'}>
                    {group.matchKind === 'exact_bytes' ? 'Exact bytes' : 'Metadata candidate'}
                  </Badge>
                  <span className="text-xs text-text-muted tabular-nums">
                    {group.assets.length} {pluralize(group.assets.length, 'file')}
                  </span>
                </div>
                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                  {group.assets.map((asset) => (
                    <li
                      key={asset.assetId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle/70 bg-surface px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-text-primary">
                          {asset.title} ({asset.artistName || 'Unknown artist'})
                        </div>
                        <div className="truncate text-[11px] text-text-muted">
                          {asset.filePath}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {asset.isPrimary ? <Badge tone="accent">Primary</Badge> : null}
                        <span className="text-[11px] text-text-muted tabular-nums">
                          {formatBytes(asset.fileSizeBytes)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 4: Audio output device, Artwork cache, and Stream cache */}
      <section className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-5 md:grid-cols-3">
        <div className="flex flex-col gap-2.5 rounded-lg border border-border-subtle bg-bg/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold text-text-primary">Output device</h3>
            <Button variant="ghost" size="sm" onClick={() => void refreshDevices()}>
              Refresh
            </Button>
          </div>
          <label htmlFor="audio-output-device" className="sr-only">
            Audio output device
          </label>
          <select
            id="audio-output-device"
            value={selectedDeviceId ?? ''}
            onChange={(e) => void selectDevice(e.target.value || null)}
            className="h-8 w-full rounded-md border border-border-subtle bg-surface px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
          >
            <option value="">System default device</option>
            {devices.map((dev) => (
              <option key={dev.id} value={dev.id}>
                {dev.name} ({dev.sampleRateHz} Hz, {dev.channels} ch)
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-2.5 rounded-lg border border-border-subtle bg-bg/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold text-text-primary">Artwork cache</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={recoveringArt}
                onClick={() => {
                  setRecoveringArt(true);
                  setRecoverySummary(null);
                  void backfillMissingArtwork().then((summary) => {
                    setRecoveringArt(false);
                    if (summary) {
                      setRecoverySummary(
                        `Checked ${summary.checkedCount}: ${summary.extractedCount} extracted, ${summary.backfilledAlbumCount} ${pluralize(summary.backfilledAlbumCount, 'album')} updated, ${summary.failedCount} failed.`,
                      );
                    }
                  });
                }}
              >
                <RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
                <span>{recoveringArt ? 'Recovering...' : 'Recover missing'}</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={(artworkCacheStats?.entryCount ?? 0) === 0}
                onClick={() => setConfirmClearCache(true)}
              >
                Clear cache
              </Button>
            </div>
          </div>
          {recoverySummary ? (
            <p role="status" className="m-0 text-[11px] text-ready tabular-nums">
              {recoverySummary}
            </p>
          ) : null}
          <p className="m-0 text-xs text-text-secondary tabular-nums">
            {artworkCacheStats?.entryCount ?? 0} {pluralize(artworkCacheStats?.entryCount ?? 0, 'entry', 'entries')} ·{' '}
            {formatBytes(artworkCacheStats?.totalBytes)} /{' '}
            {formatBytes(artworkCacheStats?.maxBytes ?? 250 * 1024 * 1024)}
          </p>
          {(artworkCacheStats?.missingFileCount ?? 0) > 0 ? (
            <p className="m-0 text-[11px] text-warning tabular-nums">
              {artworkCacheStats!.missingFileCount} stale cache {pluralize(artworkCacheStats!.missingFileCount, 'record')} will be pruned automatically.
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2.5 rounded-lg border border-border-subtle bg-bg/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold text-text-primary">Stream cache</h3>
            <Button
              variant="secondary"
              size="sm"
              disabled={clearingStreamCache || (streamCacheStats?.entryCount ?? 0) === 0}
              onClick={() => setConfirmClearStreamCache(true)}
            >
              Clear stream cache
            </Button>
          </div>
          <p className="m-0 text-xs text-text-secondary tabular-nums">
            {streamCacheStats?.entryCount ?? 0}{' '}
            {pluralize(streamCacheStats?.entryCount ?? 0, 'entry', 'entries')} ·{' '}
            {formatBytes(streamCacheStats?.totalBytes)} /{' '}
            {formatBytes(streamCacheStats?.maxBytes ?? 150 * 1024 * 1024)}
          </p>
          <p className="m-0 text-[11px] text-text-muted">
            Temporary audio files only. Cleaned automatically on exit; stream URLs are never saved to SQLite.
          </p>
        </div>
      </section>

      <ConfirmDialog
        open={removeTarget !== null}
        title="Remove registered folder?"
        description={`Removing "${removeTarget?.label ?? ''}" takes ${removeTarget?.trackCount ?? 0} ${pluralize(removeTarget?.trackCount ?? 0, 'track')} out of your library. Original audio files on disk will not be deleted.`}
        confirmLabel="Remove folder"
        destructive
        onConfirm={() => void handleConfirmRemoveFolder()}
        onCancel={() => setRemoveTarget(null)}
      />

      <ConfirmDialog
        open={confirmClearCache}
        title="Clear artwork cache?"
        description="Removes cached artwork images from ORBIT's local cache folder. Original audio files and embedded artwork remain untouched."
        confirmLabel="Clear cache"
        destructive
        onConfirm={() => void handleConfirmClearCache()}
        onCancel={() => setConfirmClearCache(false)}
      />

      <ConfirmDialog
        open={confirmClearStreamCache}
        title="Clear stream cache?"
        description="Removes temporary downloaded YouTube Music audio files and clears cached stream URLs in memory."
        confirmLabel="Clear stream cache"
        destructive
        onConfirm={() => void handleConfirmClearStreamCache()}
        onCancel={() => setConfirmClearStreamCache(false)}
      />
    </div>
  );
}
