import { create } from 'zustand';
import { getServices, isRepositoryError, isSqlitePersistence } from '../services/index.ts';
import {
  clampNormalizedVolume,
  DEFAULT_VOLUME_LEVEL,
  readVolumePrefs,
  writeVolumePrefs,
} from '../utils/volumePrefs.ts';
import {
  isYouTubeTrackId,
  type AudioDeviceInfo,
  type AudioEngineSnapshot,
  EntityId,
  MusicSourceRecord,
  NavigationHistoryEntry,
  PlaybackCoordinatorSnapshot,
  PlaybackHistoryEntry,
  QueueLane,
  QueueSessionSnapshot,
  RecentlyPlayedEntry,
  RepeatMode,
  ResolvedArtwork,
} from '../types/index.ts';

function defaultAudioSnapshot(): AudioEngineSnapshot {
  return {
    state: 'idle',
    track: null,
    positionMs: 0,
    durationMs: null,
    volume: 1,
    muted: false,
    activeDevice: null,
    selectedDeviceId: null,
    deviceDisconnected: false,
    underrunCount: 0,
    retryCount: 0,
    lastError: null,
  };
}

function errorMessage(err: unknown, fallback: string): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

let hydrateSeq = 0;
let artworkSeq = 0;
let volumeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let volumeLiveThrottleTimer: ReturnType<typeof setTimeout> | null = null;
let pendingLiveVolume: { volume: number; muted: boolean } | null = null;
let lastLiveVolumeSentAt = 0;
let pendingVolumeCommit: { sourceId: EntityId; volume: number; muted: boolean } | null = null;
let beforeUnloadAttached = false;
const VOLUME_COMMIT_DEBOUNCE_MS = 250;
const VOLUME_LIVE_THROTTLE_MS = 45;

export interface PlaybackState {
  initialized: boolean;
  loading: boolean;
  error: string | null;
  notification: string | null;
  activeSourceId: EntityId;
  sources: MusicSourceRecord[];
  queue: QueueSessionSnapshot | null;
  audio: AudioEngineSnapshot;
  playbackInstanceId: string | null;
  accumulatedPlayMs: number;
  playCountedForInstance: boolean;
  restoredPaused: boolean;
  navigationHistory: NavigationHistoryEntry[];
  playbackHistory: PlaybackHistoryEntry[];
  recentlyPlayed: RecentlyPlayedEntry[];
  currentTrackArtwork: ResolvedArtwork | null;
  devices: AudioDeviceInfo[];
  lastNonZeroVolume: number;
  isDraggingVolume: boolean;

  hydrate: () => Promise<void>;
  applyPlaybackSnapshot: (snapshot: PlaybackCoordinatorSnapshot) => void;
  applyAudioSnapshot: (snapshot: AudioEngineSnapshot) => void;

  selectTrack: (
    trackId: EntityId,
    options?: {
      queueItemId?: EntityId | null;
      filePath?: string | null;
      startPlaying?: boolean;
      sourceId?: EntityId;
    },
  ) => Promise<void>;
  play: () => Promise<void>;
  pause: () => Promise<void>;
  togglePlayPause: () => Promise<void>;
  stop: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;

  enqueueRegular: (trackId: EntityId) => Promise<void>;
  enqueuePriority: (trackId: EntityId) => Promise<void>;
  removeQueueItem: (queueItemId: EntityId) => Promise<void>;
  reorderQueue: (lane: QueueLane, orderedItemIds: readonly EntityId[]) => Promise<void>;
  moveQueueItem: (queueItemId: EntityId, targetLane: QueueLane, targetIndex: number) => Promise<void>;
  clearQueue: (lane?: QueueLane) => Promise<void>;
  setShuffle: (enabled: boolean) => Promise<void>;
  setRepeat: (mode: RepeatMode) => Promise<void>;

  switchSource: (sourceId: EntityId) => Promise<void>;
  setSourceVolume: (sourceId: EntityId, volume: number, muted?: boolean) => Promise<void>;
  setVolumeDragging: (dragging: boolean) => void;
  setVolumeLive: (percent: number) => void;
  commitVolume: (percent?: number) => Promise<void>;
  setVolumeDraft: (percent: number) => void;
  flushVolume: () => Promise<void>;
  toggleMute: () => Promise<void>;

  refreshHistory: () => Promise<void>;
  refreshCurrentArtwork: (trackId: EntityId | null) => Promise<void>;
  refreshDevices: () => Promise<void>;
  selectDevice: (deviceId: string | null) => Promise<void>;

  clearNotification: () => void;
  clearError: () => void;
}

export const usePlaybackStore = create<PlaybackState>((set, get) => ({
  initialized: false,
  loading: false,
  error: null,
  notification: null,
  activeSourceId: 'local',
  sources: [],
  queue: null,
  audio: defaultAudioSnapshot(),
  playbackInstanceId: null,
  accumulatedPlayMs: 0,
  playCountedForInstance: false,
  restoredPaused: false,
  navigationHistory: [],
  playbackHistory: [],
  recentlyPlayed: [],
  currentTrackArtwork: null,
  devices: [],
  lastNonZeroVolume: DEFAULT_VOLUME_LEVEL,
  isDraggingVolume: false,

  hydrate: async () => {
    const reqId = ++hydrateSeq;
    set({ loading: true, error: null });
    try {
      const { music, playback, audio } = getServices();
      const [settings, sources, devices] = await Promise.all([
        music.getSettings(),
        music.listSources(),
        audio.listDevices(),
      ]);
      const sourceId = settings.activeSourceId || 'local';
      const [stateSnap, navHist, playHist, recent] = await Promise.all([
        playback.getState(sourceId),
        playback.getNavigationHistory(sourceId),
        playback.getPlaybackHistory(sourceId, 50),
        playback.getRecentlyPlayed(sourceId, 100),
      ]);
      if (reqId !== hydrateSeq) return;

      // Read persisted preferences BEFORE enabling auto-save writes.
      const storedPrefs = readVolumePrefs();
      const activeSource = sources.find((s) => s.id === sourceId);
      const sqliteMode = isSqlitePersistence();
      const resolvedVolume = sqliteMode
        ? activeSource
          ? clampNormalizedVolume(activeSource.volume / 100, DEFAULT_VOLUME_LEVEL)
          : storedPrefs.volume
        : activeSource && activeSource.volume !== 100
          ? clampNormalizedVolume(activeSource.volume / 100, DEFAULT_VOLUME_LEVEL)
          : storedPrefs.hasStored
            ? storedPrefs.volume
            : DEFAULT_VOLUME_LEVEL;
      const resolvedMuted = sqliteMode
        ? (activeSource?.muted ?? storedPrefs.muted)
        : storedPrefs.hasStored
          ? storedPrefs.muted
          : (activeSource?.muted ?? false);
      const resolvedLastNonZero =
        resolvedVolume > 0
          ? resolvedVolume
          : storedPrefs.lastNonZeroVolume > 0
            ? storedPrefs.lastNonZeroVolume
            : DEFAULT_VOLUME_LEVEL;

      const resolvedPercent = Math.round(resolvedVolume * 100);
      // Sync resolved volume/mute to audio backend immediately without auto-playing.
      let syncedAudio = {
        ...stateSnap.audio,
        volume: resolvedVolume,
        muted: resolvedMuted,
      };
      try {
        const [savedVol, savedMuted] = await playback.setSourceVolume({
          sourceId,
          volume: resolvedPercent,
          muted: resolvedMuted,
        });
        syncedAudio = { ...syncedAudio, volume: savedVol / 100, muted: savedMuted };
        writeVolumePrefs({
          volume: savedVol / 100,
          muted: savedMuted,
          lastNonZeroVolume: savedVol > 0 ? savedVol / 100 : resolvedLastNonZero,
        });
      } catch {
        // Non-fatal during preview/disconnected audio startup.
      }
      if (reqId !== hydrateSeq) return;

      if (!beforeUnloadAttached && typeof window !== 'undefined') {
        beforeUnloadAttached = true;
        window.addEventListener('beforeunload', () => {
          void usePlaybackStore.getState().flushVolume();
        });
      }

      set({
        initialized: true,
        loading: false,
        activeSourceId: sourceId,
        sources: sources.map((s) =>
          s.id === sourceId
            ? { ...s, volume: Math.round(syncedAudio.volume * 100), muted: syncedAudio.muted }
            : s,
        ),
        devices,
        queue: stateSnap.queue,
        audio: syncedAudio,
        lastNonZeroVolume: resolvedLastNonZero,
        playbackInstanceId: stateSnap.playbackInstanceId,
        accumulatedPlayMs: stateSnap.accumulatedPlayMs,
        playCountedForInstance: stateSnap.playCountedForInstance,
        restoredPaused: stateSnap.restoredPaused,
        navigationHistory: navHist,
        playbackHistory: playHist,
        recentlyPlayed: recent,
      });

      void get().refreshCurrentArtwork(stateSnap.queue.currentTrackId);
    } catch (err) {
      if (reqId !== hydrateSeq) return;
      set({
        loading: false,
        error: errorMessage(err, 'Failed to load playback state.'),
      });
    }
  },

  applyPlaybackSnapshot: (snapshot) => {
    const prevTrackId = get().queue?.currentTrackId ?? null;
    const nextTrackId = snapshot.queue.currentTrackId;
    const deviceNotice = snapshot.audio.deviceDisconnected
      ? (snapshot.audio.lastError?.message ?? 'Audio output device disconnected. Playback paused.')
      : null;

    set((state) => ({
      activeSourceId: snapshot.queue.sourceId,
      queue: snapshot.queue,
      audio: state.isDraggingVolume
        ? { ...snapshot.audio, volume: state.audio.volume, muted: state.audio.muted }
        : snapshot.audio,
      playbackInstanceId: snapshot.playbackInstanceId,
      accumulatedPlayMs: snapshot.accumulatedPlayMs,
      playCountedForInstance: snapshot.playCountedForInstance,
      restoredPaused: snapshot.restoredPaused,
      notification: deviceNotice ?? state.notification,
    }));

    if (nextTrackId !== prevTrackId) {
      void get().refreshCurrentArtwork(nextTrackId);
      void get().refreshHistory();
    }
  },

  applyAudioSnapshot: (snapshot) => {
    // Narrow update: only touch audio snapshot (and notification on disconnect/error)
    // so non-progress UI components do not re-render on 4 Hz position updates.
    set((state) => {
      const nextNotification = snapshot.deviceDisconnected
        ? (snapshot.lastError?.message ?? 'Audio output device disconnected. Playback paused.')
        : snapshot.state === 'error' && snapshot.lastError
          ? snapshot.lastError.message
          : state.notification;
      return {
        audio: state.isDraggingVolume
          ? { ...snapshot, volume: state.audio.volume, muted: state.audio.muted }
          : snapshot,
        notification: nextNotification,
      };
    });
  },

  selectTrack: async (trackId, options = {}) => {
    const sourceId = options.sourceId ?? get().activeSourceId;
    set({ error: null });
    try {
      const res = await getServices().playback.selectTrack({
        sourceId,
        trackId,
        queueItemId: options.queueItemId ?? null,
        filePath: options.filePath ?? null,
        startPlaying: options.startPlaying ?? true,
      });
      set((state) => ({
        activeSourceId: res.queue.sourceId,
        queue: res.queue,
        audio: res.audio ?? state.audio,
        notification: res.notification,
        restoredPaused: false,
      }));
      void get().refreshCurrentArtwork(res.queue.currentTrackId);
      void get().refreshHistory();
    } catch (err) {
      set({ error: errorMessage(err, 'Could not load selected track.') });
    }
  },

  play: async () => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const snap = await getServices().playback.play(sourceId);
      get().applyPlaybackSnapshot(snap);
    } catch (err) {
      set({ error: errorMessage(err, 'Could not start playback.') });
    }
  },

  pause: async () => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const snap = await getServices().playback.pause(sourceId);
      get().applyPlaybackSnapshot(snap);
    } catch (err) {
      set({ error: errorMessage(err, 'Could not pause playback.') });
    }
  },

  togglePlayPause: async () => {
    if (get().audio.state === 'playing') {
      await get().pause();
    } else {
      await get().play();
    }
  },

  stop: async () => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const snap = await getServices().playback.stop(sourceId);
      get().applyPlaybackSnapshot(snap);
    } catch (err) {
      set({ error: errorMessage(err, 'Could not stop playback.') });
    }
  },

  seek: async (positionMs) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const snap = await getServices().playback.seek(Math.max(0, Math.round(positionMs)), sourceId);
      get().applyPlaybackSnapshot(snap);
    } catch (err) {
      set({ error: errorMessage(err, 'Could not seek track.') });
    }
  },

  next: async () => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const res = await getServices().playback.next(sourceId);
      set((state) => ({
        queue: res.queue,
        audio: res.audio ?? state.audio,
        notification: res.notification,
      }));
      void get().refreshCurrentArtwork(res.queue.currentTrackId);
      void get().refreshHistory();
    } catch (err) {
      set({ error: errorMessage(err, 'Could not advance to next track.') });
    }
  },

  previous: async () => {
    const sourceId = get().activeSourceId;
    const currentPositionMs = get().audio.positionMs;
    set({ error: null });
    try {
      const res = await getServices().playback.previous(currentPositionMs, sourceId);
      set((state) => ({
        queue: res.queue,
        audio: res.audio ?? state.audio,
        notification: res.notification,
      }));
      void get().refreshCurrentArtwork(res.queue.currentTrackId);
      void get().refreshHistory();
    } catch (err) {
      set({ error: errorMessage(err, 'Could not navigate to previous track.') });
    }
  },

  enqueueRegular: async (trackId) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      await getServices().playback.enqueueRegular({ sourceId, trackId });
      const queue = await getServices().playback.getQueue(sourceId);
      set({ queue, notification: 'Added to queue.' });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not add track to queue.') });
    }
  },

  enqueuePriority: async (trackId) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      await getServices().playback.enqueuePriority({ sourceId, trackId });
      const queue = await getServices().playback.getQueue(sourceId);
      set({ queue, notification: 'Added to Play Next.' });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not add track to Play Next.') });
    }
  },

  removeQueueItem: async (queueItemId) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const queue = await getServices().playback.removeQueueItem(queueItemId, sourceId);
      set({ queue });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not remove queue item.') });
    }
  },

  reorderQueue: async (lane, orderedItemIds) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const queue = await getServices().playback.reorderQueue(lane, orderedItemIds, sourceId);
      set({ queue });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not reorder queue.') });
    }
  },

  moveQueueItem: async (queueItemId, targetLane, targetIndex) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const queue = await getServices().playback.moveQueueItem(
        queueItemId,
        targetLane,
        targetIndex,
        sourceId,
      );
      set({ queue });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not move queue item.') });
    }
  },

  clearQueue: async (lane) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const queue = await getServices().playback.clearQueue(lane, sourceId);
      set({ queue });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not clear queue.') });
    }
  },

  setShuffle: async (enabled) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const queue = await getServices().playback.setShuffle(enabled, sourceId);
      set({ queue });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not update shuffle mode.') });
    }
  },

  setRepeat: async (mode) => {
    const sourceId = get().activeSourceId;
    set({ error: null });
    try {
      const queue = await getServices().playback.setRepeat(mode, sourceId);
      set({ queue });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not update repeat mode.') });
    }
  },

  switchSource: async (sourceId) => {
    set({ error: null });
    try {
      const result = await getServices().playback.switchSource(sourceId);
      set((state) => ({
        activeSourceId: result.activeSourceId,
        queue: result.snapshot.queue,
        audio: result.snapshot.audio,
        restoredPaused: result.snapshot.restoredPaused,
        sources: state.sources.map((s) =>
          s.id === result.activeSourceId
            ? { ...s, volume: result.volume, muted: result.muted }
            : s,
        ),
      }));
      void get().refreshCurrentArtwork(result.snapshot.queue.currentTrackId);
      void get().refreshHistory();
    } catch (err) {
      set({ error: errorMessage(err, 'Could not switch music source.') });
    }
  },

  setSourceVolume: async (sourceId, volume, muted) => {
    if (volumeDebounceTimer) {
      clearTimeout(volumeDebounceTimer);
      volumeDebounceTimer = null;
    }
    if (volumeLiveThrottleTimer) {
      clearTimeout(volumeLiveThrottleTimer);
      volumeLiveThrottleTimer = null;
    }
    pendingLiveVolume = null;
    pendingVolumeCommit = null;
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    const nextMuted = muted ?? get().audio.muted;
    const nextLastNonZero =
      clamped > 0 ? clamped / 100 : get().lastNonZeroVolume || DEFAULT_VOLUME_LEVEL;
    set({ error: null });
    try {
      const [savedVol, savedMuted] = await getServices().playback.setSourceVolume({
        sourceId,
        volume: clamped,
        muted: nextMuted,
      });
      const finalLast = savedVol > 0 ? savedVol / 100 : nextLastNonZero;
      writeVolumePrefs({
        volume: savedVol / 100,
        muted: savedMuted,
        lastNonZeroVolume: finalLast,
      });
      set((state) => ({
        lastNonZeroVolume: finalLast,
        sources: state.sources.map((s) =>
          s.id === sourceId ? { ...s, volume: savedVol, muted: savedMuted } : s,
        ),
        audio:
          sourceId === state.activeSourceId && !state.isDraggingVolume
            ? { ...state.audio, volume: savedVol / 100, muted: savedMuted }
            : state.audio,
      }));
    } catch (err) {
      set({ error: errorMessage(err, 'Could not update source volume.') });
    }
  },

  setVolumeDragging: (dragging) => {
    set({ isDraggingVolume: dragging });
  },

  setVolumeLive: (percent) => {
    const sourceId = get().activeSourceId;
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const nextMuted = clamped === 0;
    const normalized = clamped / 100;
    const nextLastNonZero =
      clamped > 0 ? normalized : get().lastNonZeroVolume || DEFAULT_VOLUME_LEVEL;

    // Immediately reflect optimistic volume for every source (including YouTube Music).
    set((state) => ({
      lastNonZeroVolume: nextLastNonZero,
      sources: state.sources.map((s) =>
        s.id === sourceId ? { ...s, volume: clamped, muted: nextMuted } : s,
      ),
      audio: { ...state.audio, volume: normalized, muted: nextMuted },
    }));

    pendingVolumeCommit = { sourceId, volume: clamped, muted: nextMuted };
    pendingLiveVolume = { volume: normalized, muted: nextMuted };

    const sendLive = () => {
      const next = pendingLiveVolume;
      pendingLiveVolume = null;
      if (!next) return;
      lastLiveVolumeSentAt = Date.now();
      void getServices().audio.setVolume(next.volume, next.muted).catch(() => {});
    };

    const elapsed = Date.now() - lastLiveVolumeSentAt;
    if (elapsed >= VOLUME_LIVE_THROTTLE_MS) {
      if (volumeLiveThrottleTimer) {
        clearTimeout(volumeLiveThrottleTimer);
        volumeLiveThrottleTimer = null;
      }
      sendLive();
    } else if (!volumeLiveThrottleTimer) {
      volumeLiveThrottleTimer = setTimeout(() => {
        volumeLiveThrottleTimer = null;
        sendLive();
      }, Math.max(10, VOLUME_LIVE_THROTTLE_MS - elapsed));
    }
  },

  commitVolume: async (percent) => {
    if (volumeDebounceTimer) {
      clearTimeout(volumeDebounceTimer);
      volumeDebounceTimer = null;
    }
    if (volumeLiveThrottleTimer) {
      clearTimeout(volumeLiveThrottleTimer);
      volumeLiveThrottleTimer = null;
    }
    pendingLiveVolume = null;
    const sourceId = get().activeSourceId;
    const targetPercent =
      percent !== undefined
        ? Math.max(0, Math.min(100, Math.round(percent)))
        : pendingVolumeCommit?.volume;
    pendingVolumeCommit = null;
    set({ isDraggingVolume: false });
    if (targetPercent === undefined) return;
    await get().setSourceVolume(sourceId, targetPercent, targetPercent === 0);
  },

  setVolumeDraft: (percent) => {
    get().setVolumeLive(percent);
    if (get().isDraggingVolume) return;
    if (volumeDebounceTimer) clearTimeout(volumeDebounceTimer);
    volumeDebounceTimer = setTimeout(() => {
      void get().flushVolume();
    }, VOLUME_COMMIT_DEBOUNCE_MS);
  },

  flushVolume: async () => {
    await get().commitVolume();
  },

  toggleMute: async () => {
    const sourceId = get().activeSourceId;
    const currentMuted = get().audio.muted;
    const currentPercent = Math.round(get().audio.volume * 100);
    if (currentMuted) {
      const restoreVol =
        currentPercent > 0
          ? currentPercent
          : Math.max(1, Math.round((get().lastNonZeroVolume || DEFAULT_VOLUME_LEVEL) * 100));
      await get().setSourceVolume(sourceId, restoreVol, false);
    } else {
      await get().setSourceVolume(sourceId, currentPercent, true);
    }
  },

  refreshHistory: async () => {
    const sourceId = get().activeSourceId;
    try {
      const { playback } = getServices();
      const [navHist, playHist, recent] = await Promise.all([
        playback.getNavigationHistory(sourceId),
        playback.getPlaybackHistory(sourceId, 50),
        playback.getRecentlyPlayed(sourceId, 100),
      ]);
      if (get().activeSourceId !== sourceId) return;
      set({
        navigationHistory: navHist,
        playbackHistory: playHist,
        recentlyPlayed: recent,
      });
    } catch {
      // Non-fatal background refresh; preserve previous history.
    }
  },

  refreshCurrentArtwork: async (trackId) => {
    const reqId = ++artworkSeq;
    if (!trackId) {
      set({ currentTrackArtwork: null });
      return;
    }
    if (isYouTubeTrackId(trackId)) {
      try {
        const services = getServices();
        // Prefer local artwork_cache custom protocol (crisp 544x544, zero CSP/offline issues).
        const resolved = await services.media.resolveTrackArtwork(trackId).catch(() => null);
        if (reqId !== artworkSeq) return;
        if (resolved && !resolved.isPlaceholder && resolved.protocolUrl) {
          set({ currentTrackArtwork: resolved });
          return;
        }
        // If not yet cached locally, ask Rust backend to fetch & cache it now.
        const cachedKey = await services.youtube.ensureArtwork(trackId).catch(() => null);
        if (reqId !== artworkSeq) return;
        if (cachedKey) {
          const reResolved = await services.media.resolveTrackArtwork(trackId).catch(() => null);
          if (reqId !== artworkSeq) return;
          if (reResolved && !reResolved.isPlaceholder && reResolved.protocolUrl) {
            set({ currentTrackArtwork: reResolved });
            return;
          }
        }
        // Fallback to direct HTTPS thumbnail URL allowed by strict CSP img-src.
        const ext = await services.youtube.getExternalTrack(trackId);
        if (reqId !== artworkSeq) return;
        if (ext?.thumbnailUrl) {
          set({
            currentTrackArtwork: {
              trackId,
              origin: 'track',
              cacheKey: ext.artworkCacheKey,
              protocolUrl: ext.thumbnailUrl,
              mimeType: null,
              byteSize: null,
              widthPx: null,
              heightPx: null,
              isPlaceholder: false,
            },
          });
          return;
        }
        set({ currentTrackArtwork: null });
        return;
      } catch {
        if (reqId !== artworkSeq) return;
        set({ currentTrackArtwork: null });
        return;
      }
    }
    try {
      const resolved = await getServices().media.resolveTrackArtwork(trackId);
      if (reqId !== artworkSeq) return;
      set({ currentTrackArtwork: resolved });
    } catch (err) {
      if (reqId !== artworkSeq) return;
      console.warn(
        '[orbit-music] active track artwork resolution failed:',
        errorMessage(err, 'unknown error'),
      );
      set({ currentTrackArtwork: null });
    }
  },

  refreshDevices: async () => {
    try {
      const devices = await getServices().audio.listDevices();
      set({ devices });
    } catch (err) {
      set({ error: errorMessage(err, 'Could not enumerate audio devices.') });
    }
  },

  selectDevice: async (deviceId) => {
    set({ error: null });
    try {
      const snap = await getServices().audio.setDevice(deviceId);
      get().applyAudioSnapshot(snap);
    } catch (err) {
      set({ error: errorMessage(err, 'Could not switch audio output device.') });
    }
  },

  clearNotification: () => set({ notification: null }),
  clearError: () => set({ error: null }),
}));
