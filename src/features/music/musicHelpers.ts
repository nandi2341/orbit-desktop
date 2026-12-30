import type { BadgeTone } from '../../components/ui/Badge.tsx';
import { buildArtworkProtocolUrl } from '../../services/mediaClient.ts';
import type {
  AudioPlaybackState,
  MusicFileStatus,
  MusicTrackSortBy,
  MusicViewKey,
  RepeatMode,
} from '../../types/index.ts';

export interface MusicFileStatusMeta {
  label: string;
  tone: BadgeTone;
  playable: boolean;
  description: string;
}

export const MUSIC_FILE_STATUS_META: Record<MusicFileStatus, MusicFileStatusMeta> = {
  ready: {
    label: 'Ready',
    tone: 'ready',
    playable: true,
    description: 'File is verified and ready for playback.',
  },
  scanning: {
    label: 'Scanning',
    tone: 'accent',
    playable: false,
    description: 'File is being scanned.',
  },
  unsupported: {
    label: 'Unsupported',
    tone: 'warning',
    playable: false,
    description: 'Format is not supported for playback. Metadata is kept.',
  },
  missing: {
    label: 'Missing',
    tone: 'danger',
    playable: false,
    description: 'File could not be found in its registered folder.',
  },
  unavailable: {
    label: 'Unavailable',
    tone: 'warning',
    playable: false,
    description: 'Registered folder is temporarily unavailable.',
  },
  corrupted: {
    label: 'Corrupted',
    tone: 'danger',
    playable: false,
    description: 'Audio stream could not be decoded.',
  },
};

export interface MusicSortOption {
  value: MusicTrackSortBy;
  label: string;
}

export const MUSIC_TRACK_SORT_OPTIONS: readonly MusicSortOption[] = [
  { value: 'title', label: 'Title' },
  { value: 'artist', label: 'Artist' },
  { value: 'album', label: 'Album' },
  { value: 'duration', label: 'Duration' },
  { value: 'year', label: 'Year' },
  { value: 'created_at', label: 'Recently added' },
];

export interface MusicSubNavItem {
  key: MusicViewKey;
  label: string;
  section: 'primary' | 'footer';
  availableInM82: boolean;
  plannedMilestone?: string;
}

export const MUSIC_SUB_NAV_ITEMS: readonly MusicSubNavItem[] = [
  { key: 'home', label: 'Home', section: 'primary', availableInM82: true },
  { key: 'library', label: 'Your Library', section: 'primary', availableInM82: true },
  {
    key: 'albums',
    label: 'Albums',
    section: 'primary',
    availableInM82: true,
  },
  {
    key: 'artists',
    label: 'Artists',
    section: 'primary',
    availableInM82: true,
  },
  {
    key: 'playlists',
    label: 'Playlists',
    section: 'primary',
    availableInM82: true,
  },
  {
    key: 'queue',
    label: 'Queue',
    section: 'primary',
    availableInM82: true,
  },
  {
    key: 'lyrics',
    label: 'Lyrics & Editor',
    section: 'primary',
    availableInM82: true,
  },
  {
    key: 'sources',
    label: 'Sources',
    section: 'footer',
    availableInM82: true,
  },
];

export function formatDurationMs(durationMs: number | null | undefined): string {
  if (durationMs === null || durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) {
    return '--:--';
  }
  const totalSeconds = Math.floor(durationMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedSec = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSec}`;
  }
  return `${minutes}:${paddedSec}`;
}

export function formatPlaybackStateLabel(state: AudioPlaybackState, disconnected: boolean): string {
  if (disconnected) return 'Device disconnected';
  switch (state) {
    case 'playing':
      return 'Playing';
    case 'paused':
      return 'Paused';
    case 'loading':
      return 'Loading';
    case 'stopped':
      return 'Stopped';
    case 'ended':
      return 'Ended';
    case 'error':
      return 'Playback error';
    case 'idle':
    default:
      return 'Ready';
  }
}

export function buildArtworkUrl(
  cacheKey: string | null | undefined,
  isWindows?: boolean,
): string | null {
  if (!cacheKey || !/^art_[0-9a-f]{64}$/.test(cacheKey)) {
    return null;
  }
  return buildArtworkProtocolUrl(cacheKey, isWindows);
}

export function clampSeekMs(positionMs: number, durationMs: number | null | undefined): number {
  const safe = Number.isFinite(positionMs) ? Math.max(0, positionMs) : 0;
  if (durationMs && Number.isFinite(durationMs) && durationMs > 0) {
    return Math.min(safe, durationMs);
  }
  return safe;
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return count === 1 ? singular : (plural ?? `${singular}s`);
}

/**
 * Pure keyboard/button reorder helper returning a new array with the item at
 * `index` shifted by `delta` (`-1` up, `1` down). Returns the original items
 * unchanged when the move would go out of bounds.
 */
export function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

export function nextRepeatMode(current: RepeatMode): RepeatMode {
  if (current === 'off') return 'all';
  if (current === 'all') return 'one';
  return 'off';
}

export function repeatLabel(mode: RepeatMode): string {
  if (mode === 'one') return 'Repeat one enabled (click to turn off)';
  if (mode === 'all') return 'Repeat all enabled (click for repeat one)';
  return 'Repeat off (click for repeat all)';
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
