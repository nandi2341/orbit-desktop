import type {
  AudioDeviceInfo,
  AudioEngineSnapshot,
  AvailabilityRefreshSummary,
  DuplicateGroup,
  DuplicateMatchKind,
  EnqueueTrackInput,
  EntityId,
  FileAvailabilityInfo,
  NavigationHistoryEntry,
  PlaybackCoordinatorSnapshot,
  PlaybackHistoryEntry,
  PlaybackTransitionResult,
  QueueItem,
  QueueLane,
  QueueSessionSnapshot,
  RecentlyPlayedEntry,
  RepeatMode,
  ResolvedArtwork,
  ScanJobSnapshot,
  ScanMode,
  SelectTrackInput,
  SetSourceVolumeInput,
  SourceSwitchResult,
  TrackMetadataEditResult,
  TrackMetadataView,
  TrackPlayStatistics,
  UpdateTrackMetadataInput,
  WatcherStatus,
} from '../../types/index.ts';
import type { AudioEngineClient } from '../audioClient.ts';
import { notFoundError, validationError } from '../errors.ts';
import {
  ARTWORK_CACHE_MAX_BYTES,
  buildArtworkProtocolUrl,
  type MediaClient,
} from '../mediaClient.ts';
import type { InMemoryMusicEventBus } from '../musicEvents.ts';
import type { PlaybackClient } from '../playbackClient.ts';
import type { MusicRepository } from '../repositories.ts';
import type { ScannerClient } from '../scannerClient.ts';
import { defaultClock, type Clock } from './helpers.ts';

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

function emptyQueueSession(sourceId: string, nowIso: string): QueueSessionSnapshot {
  return {
    sourceId,
    currentQueueItemId: null,
    currentTrackId: null,
    currentSnapshotTitle: null,
    currentSnapshotArtist: '',
    currentSnapshotDurationMs: null,
    positionMs: 0,
    shuffleEnabled: false,
    repeatMode: 'off',
    cycleGeneration: 0,
    historyPointerId: null,
    priorityItems: [],
    regularItems: [],
    updatedAt: nowIso,
  };
}

export function createInMemoryAudioClient(
  eventBus?: InMemoryMusicEventBus,
): AudioEngineClient {
  let snapshot = defaultAudioSnapshot();
  const devices: AudioDeviceInfo[] = [
    {
      id: 'default-preview',
      name: 'Preview Output Device',
      sampleRateHz: 48_000,
      channels: 2,
      isDefault: true,
    },
  ];

  const emit = () => {
    eventBus?.emitAudioState({ ...snapshot });
  };

  return {
    load: async (path) => {
      if (!path.trim()) {
        throw validationError('AudioEngine', 'path', 'Audio file path must not be empty.');
      }
      snapshot = {
        ...snapshot,
        state: 'paused',
        track: {
          filePath: path,
          format: 'flac',
          container: 'flac',
          sampleRateHz: 44_100,
          channels: 2,
          durationMs: 180_000,
        },
        durationMs: 180_000,
        positionMs: 0,
        lastError: null,
      };
      emit();
      return { ...snapshot };
    },
    play: async () => {
      snapshot = { ...snapshot, state: 'playing', lastError: null };
      emit();
      return { ...snapshot };
    },
    pause: async () => {
      snapshot = { ...snapshot, state: snapshot.track ? 'paused' : 'idle' };
      emit();
      return { ...snapshot };
    },
    resume: async () => {
      snapshot = { ...snapshot, state: 'playing' };
      emit();
      return { ...snapshot };
    },
    stop: async () => {
      snapshot = { ...snapshot, state: snapshot.track ? 'stopped' : 'idle', positionMs: 0 };
      emit();
      return { ...snapshot };
    },
    seek: async (positionMs) => {
      snapshot = { ...snapshot, positionMs: Math.max(0, positionMs) };
      emit();
      return { ...snapshot };
    },
    setVolume: async (volume, muted) => {
      if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
        throw validationError('AudioEngine', 'volume', 'Volume must be between 0.0 and 1.0.');
      }
      snapshot = { ...snapshot, volume, muted };
      emit();
      return { ...snapshot };
    },
    getState: async () => ({ ...snapshot }),
    listDevices: async () => [...devices],
    setDevice: async (deviceId) => {
      const found = deviceId ? devices.find((d) => d.id === deviceId) ?? null : devices[0] ?? null;
      snapshot = {
        ...snapshot,
        selectedDeviceId: deviceId,
        activeDevice: found,
        state: snapshot.state === 'playing' ? 'paused' : snapshot.state,
      };
      emit();
      return { ...snapshot };
    },
  };
}

export function createInMemoryPlaybackClient(
  musicRepo: MusicRepository,
  audioClient: AudioEngineClient,
  eventBus?: InMemoryMusicEventBus,
  clock: Clock = defaultClock,
): PlaybackClient {
  const sessions = new Map<string, QueueSessionSnapshot>();
  const navHistories = new Map<string, NavigationHistoryEntry[]>();
  const playHistories = new Map<string, PlaybackHistoryEntry[]>();
  const recentLists = new Map<string, RecentlyPlayedEntry[]>();
  let activeSourceId = 'local';
  let seqCounter = 1;

  const nextId = (prefix: string) => `${prefix}_${seqCounter++}`;
  const getSession = (sourceId = activeSourceId): QueueSessionSnapshot => {
    const existing = sessions.get(sourceId);
    if (existing) return existing;
    const created = emptyQueueSession(sourceId, clock());
    sessions.set(sourceId, created);
    return created;
  };

  const makeSnapshot = async (
    sourceId: string,
    restoredPaused = false,
  ): Promise<PlaybackCoordinatorSnapshot> => ({
    queue: structuredClone(getSession(sourceId)),
    audio: await audioClient.getState(),
    playbackInstanceId: getSession(sourceId).currentTrackId ? `pbi_${sourceId}` : null,
    accumulatedPlayMs: 0,
    playCountedForInstance: false,
    restoredPaused,
  });

  const enqueue = async (input: EnqueueTrackInput, lane: QueueLane): Promise<QueueItem> => {
    const sid = input.sourceId ?? activeSourceId;
    const session = getSession(sid);
    const detail = await musicRepo.getTrackById(input.trackId);
    if (!detail) throw notFoundError('MusicTrack', input.trackId);
    const target = lane === 'priority' ? session.priorityItems : session.regularItems;
    const item: QueueItem = {
      id: nextId('mqi'),
      sourceId: sid,
      lane,
      trackId: detail.id,
      originalPosition: target.length,
      shufflePosition: session.shuffleEnabled && lane === 'regular' ? target.length : null,
      cycleGeneration: session.cycleGeneration,
      playedInCycle: false,
      snapshotTitle: detail.title,
      snapshotArtist: detail.artistName,
      snapshotDurationMs: detail.durationMs,
      filePathSnapshot: detail.assets[0]?.filePath ?? null,
      availability: detail.fileStatus === 'ready' ? 'ready' : 'unavailable',
      addedAt: clock(),
    };
    target.push(item);
    session.updatedAt = clock();
    return structuredClone(item);
  };

  return {
    getQueue: async (sourceId) => structuredClone(getSession(sourceId ?? activeSourceId)),
    enqueueRegular: (input) => enqueue(input, 'regular'),
    enqueuePriority: (input) => enqueue(input, 'priority'),
    removeQueueItem: async (queueItemId, sourceId) => {
      const session = getSession(sourceId ?? activeSourceId);
      session.priorityItems = session.priorityItems.filter((i) => i.id !== queueItemId);
      session.regularItems = session.regularItems.filter((i) => i.id !== queueItemId);
      session.updatedAt = clock();
      return structuredClone(session);
    },
    reorderQueue: async (lane, orderedItemIds, sourceId) => {
      const session = getSession(sourceId ?? activeSourceId);
      const list = lane === 'priority' ? session.priorityItems : session.regularItems;
      const byId = new Map(list.map((i) => [i.id, i]));
      const next: QueueItem[] = [];
      for (const id of orderedItemIds) {
        const item = byId.get(id);
        if (item) {
          next.push(item);
          byId.delete(id);
        }
      }
      for (const rest of byId.values()) next.push(rest);
      next.forEach((item, idx) => {
        if (session.shuffleEnabled && lane === 'regular') {
          item.shufflePosition = idx;
        } else {
          item.originalPosition = idx;
        }
      });
      if (lane === 'priority') session.priorityItems = next;
      else session.regularItems = next;
      session.updatedAt = clock();
      return structuredClone(session);
    },
    moveQueueItem: async (queueItemId, targetLane, targetIndex, sourceId) => {
      const session = getSession(sourceId ?? activeSourceId);
      const priIdx = session.priorityItems.findIndex((i) => i.id === queueItemId);
      const regIdx = session.regularItems.findIndex((i) => i.id === queueItemId);
      const sourceLane: QueueLane | null = priIdx >= 0 ? 'priority' : regIdx >= 0 ? 'regular' : null;
      if (!sourceLane) throw notFoundError('MusicQueueItem', queueItemId);

      const srcList = sourceLane === 'priority' ? [...session.priorityItems] : [...session.regularItems];
      const [moved] = srcList.splice(sourceLane === 'priority' ? priIdx : regIdx, 1);
      const tgtList =
        sourceLane === targetLane
          ? srcList
          : targetLane === 'priority'
            ? [...session.priorityItems]
            : [...session.regularItems];
      const clampedIdx = Math.max(0, Math.min(Math.floor(targetIndex), tgtList.length));
      moved.lane = targetLane;
      if (targetLane === 'priority') {
        moved.shufflePosition = null;
      }
      tgtList.splice(clampedIdx, 0, moved);

      const reindex = (list: QueueItem[], lane: QueueLane) => {
        list.forEach((item, idx) => {
          if (session.shuffleEnabled && lane === 'regular') {
            item.shufflePosition = idx;
          } else {
            item.originalPosition = idx;
          }
        });
      };
      if (sourceLane !== targetLane) {
        reindex(srcList, sourceLane);
        if (sourceLane === 'priority') session.priorityItems = srcList;
        else session.regularItems = srcList;
      }
      reindex(tgtList, targetLane);
      if (targetLane === 'priority') session.priorityItems = tgtList;
      else session.regularItems = tgtList;
      session.updatedAt = clock();
      return structuredClone(session);
    },
    clearQueue: async (lane, sourceId) => {
      const session = getSession(sourceId ?? activeSourceId);
      if (!lane || lane === 'priority') session.priorityItems = [];
      if (!lane || lane === 'regular') session.regularItems = [];
      session.updatedAt = clock();
      return structuredClone(session);
    },
    setShuffle: async (enabled, sourceId) => {
      const session = getSession(sourceId ?? activeSourceId);
      session.shuffleEnabled = enabled;
      session.updatedAt = clock();
      return structuredClone(session);
    },
    setRepeat: async (repeatMode: RepeatMode, sourceId) => {
      const session = getSession(sourceId ?? activeSourceId);
      session.repeatMode = repeatMode;
      session.updatedAt = clock();
      return structuredClone(session);
    },
    getNavigationHistory: async (sourceId) =>
      structuredClone(navHistories.get(sourceId ?? activeSourceId) ?? []),
    getPlaybackHistory: async (sourceId, limit) => {
      const list = playHistories.get(sourceId ?? activeSourceId) ?? [];
      return structuredClone(limit ? list.slice(0, limit) : list);
    },
    getRecentlyPlayed: async (sourceId, limit) => {
      const list = recentLists.get(sourceId ?? activeSourceId) ?? [];
      return structuredClone(limit ? list.slice(0, limit) : list);
    },
    getTrackStats: async (trackId): Promise<TrackPlayStatistics> => ({
      trackId,
      playCount: 0,
      totalPlayedMs: 0,
      lastCountedAt: null,
      updatedAt: clock(),
    }),
    restoreSession: async (sourceId) => {
      const sid = sourceId ?? activeSourceId;
      await audioClient.pause();
      return makeSnapshot(sid, true);
    },
    next: async (sourceId): Promise<PlaybackTransitionResult> => {
      const sid = sourceId ?? activeSourceId;
      const session = getSession(sid);
      const nextItem = session.priorityItems.shift() ?? session.regularItems.find((i) => !i.playedInCycle);
      if (!nextItem) {
        await audioClient.stop();
        return {
          action: 'stopped',
          queue: structuredClone(session),
          audio: await audioClient.getState(),
          skippedUnavailableCount: 0,
          notification: 'Queue ended; no more tracks to play.',
        };
      }
      if (nextItem.lane === 'regular') nextItem.playedInCycle = true;
      session.currentQueueItemId = nextItem.id;
      session.currentTrackId = nextItem.trackId;
      session.currentSnapshotTitle = nextItem.snapshotTitle;
      session.currentSnapshotArtist = nextItem.snapshotArtist;
      session.currentSnapshotDurationMs = nextItem.snapshotDurationMs;
      session.positionMs = 0;
      const audio = nextItem.filePathSnapshot
        ? await audioClient.load(nextItem.filePathSnapshot)
        : await audioClient.getState();
      return {
        action: nextItem.lane === 'priority' ? 'manual_next:priority_queue' : 'manual_next:regular_queue',
        queue: structuredClone(session),
        audio,
        skippedUnavailableCount: 0,
        notification: null,
      };
    },
    previous: async (currentPositionMs, sourceId): Promise<PlaybackTransitionResult> => {
      const sid = sourceId ?? activeSourceId;
      const session = getSession(sid);
      if (currentPositionMs > 3_000) {
        session.positionMs = 0;
        const audio = await audioClient.seek(0);
        return {
          action: 'restart_current',
          queue: structuredClone(session),
          audio,
          skippedUnavailableCount: 0,
          notification: null,
        };
      }
      return {
        action: 'restart_at_history_start',
        queue: structuredClone(session),
        audio: await audioClient.getState(),
        skippedUnavailableCount: 0,
        notification: null,
      };
    },
    getState: async (sourceId) => makeSnapshot(sourceId ?? activeSourceId, false),
    selectTrack: async (input: SelectTrackInput): Promise<PlaybackTransitionResult> => {
      const sid = input.sourceId ?? activeSourceId;
      const detail = await musicRepo.getTrackById(input.trackId);
      if (!detail) throw notFoundError('MusicTrack', input.trackId);
      const resolvedPath = input.filePath ?? detail.assets[0]?.filePath ?? `preview://${detail.id}`;
      let audio = await audioClient.load(resolvedPath);
      if (input.startPlaying) {
        audio = await audioClient.play();
      }
      const session = getSession(sid);
      session.currentQueueItemId = input.queueItemId ?? null;
      session.currentTrackId = detail.id;
      session.currentSnapshotTitle = detail.title;
      session.currentSnapshotArtist = detail.artistName;
      session.currentSnapshotDurationMs = detail.durationMs;
      session.positionMs = 0;
      session.updatedAt = clock();
      const nav = navHistories.get(sid) ?? [];
      const entry: NavigationHistoryEntry = {
        id: nextId('mnh'),
        sourceId: sid,
        seq: nav.length + 1,
        trackId: detail.id,
        queueItemId: input.queueItemId ?? null,
        snapshotTitle: detail.title,
        snapshotArtist: detail.artistName,
        snapshotDurationMs: detail.durationMs,
        filePathSnapshot: resolvedPath,
        availability: 'ready',
        recordedAt: clock(),
      };
      nav.push(entry);
      navHistories.set(sid, nav.slice(-100));
      session.historyPointerId = entry.id;
      if (input.startPlaying) {
        const recent = recentLists.get(sid) ?? [];
        const filtered = recent.filter((r) => r.trackId !== detail.id);
        filtered.unshift({
          sourceId: sid,
          trackId: detail.id,
          snapshotTitle: detail.title,
          snapshotArtist: detail.artistName,
          snapshotDurationMs: detail.durationMs,
          lastPlayedAt: clock(),
          seq: seqCounter++,
        });
        recentLists.set(sid, filtered.slice(0, 100));
      }
      const snap = await makeSnapshot(sid, false);
      eventBus?.emitPlaybackState(snap);
      return {
        action: 'direct_select',
        queue: snap.queue,
        audio,
        skippedUnavailableCount: 0,
        notification: null,
      };
    },
    play: async (sourceId) => {
      const sid = sourceId ?? activeSourceId;
      await audioClient.play();
      const snap = await makeSnapshot(sid, false);
      eventBus?.emitPlaybackState(snap);
      return snap;
    },
    pause: async (sourceId) => {
      const sid = sourceId ?? activeSourceId;
      const audio = await audioClient.pause();
      getSession(sid).positionMs = audio.positionMs;
      const snap = await makeSnapshot(sid, false);
      eventBus?.emitPlaybackState(snap);
      return snap;
    },
    stop: async (sourceId) => {
      const sid = sourceId ?? activeSourceId;
      await audioClient.stop();
      getSession(sid).positionMs = 0;
      const snap = await makeSnapshot(sid, false);
      eventBus?.emitPlaybackState(snap);
      return snap;
    },
    seek: async (positionMs, sourceId) => {
      const sid = sourceId ?? activeSourceId;
      const audio = await audioClient.seek(positionMs);
      getSession(sid).positionMs = audio.positionMs;
      const snap = await makeSnapshot(sid, false);
      eventBus?.emitPlaybackState(snap);
      return snap;
    },
    switchSource: async (sourceId): Promise<SourceSwitchResult> => {
      const sources = await musicRepo.listSources();
      const target = sources.find((s) => s.id === sourceId);
      if (!target) throw notFoundError('MusicSource', sourceId);
      const prev = activeSourceId;
      const prevAudio = await audioClient.getState();
      const pausedPrevious = prev !== sourceId && prevAudio.state === 'playing';
      if (pausedPrevious) await audioClient.pause();
      activeSourceId = sourceId;
      await musicRepo.updateSettings({ activeSourceId: sourceId });
      if (sourceId === 'local') {
        await audioClient.setVolume(target.volume / 100, target.muted);
      }
      const snap = await makeSnapshot(sourceId, true);
      eventBus?.emitPlaybackState(snap);
      return {
        previousSourceId: prev,
        activeSourceId: sourceId,
        pausedPrevious,
        volume: target.volume,
        muted: target.muted,
        snapshot: snap,
      };
    },
    setSourceVolume: async (input: SetSourceVolumeInput): Promise<[number, boolean]> => {
      const updated = await musicRepo.updateSourcePreference(input.sourceId, {
        volume: input.volume,
        muted: input.muted,
      });
      if (input.sourceId === 'local') {
        await audioClient.setVolume(updated.volume / 100, updated.muted);
      }
      return [updated.volume, updated.muted];
    },
  };
}

export function createInMemoryScannerClient(
  _musicRepo: MusicRepository,
  eventBus?: InMemoryMusicEventBus,
  clock: Clock = defaultClock,
): ScannerClient {
  const jobs: ScanJobSnapshot[] = [];
  const duplicates: DuplicateGroup[] = [];
  let watcher: WatcherStatus = {
    enabled: false,
    running: false,
    watchedFolders: 0,
    lastError: null,
  };
  let seq = 1;

  const createJob = (folderId: EntityId | null, mode: ScanMode): ScanJobSnapshot => {
    const now = clock();
    const job: ScanJobSnapshot = {
      id: `mscan_${seq++}`,
      folderId,
      scanMode: mode,
      status: 'completed',
      discoveredCount: 0,
      indexedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      currentPath: null,
      errors: [],
      startedAt: now,
      finishedAt: now,
      updatedAt: now,
    };
    jobs.unshift(job);
    eventBus?.emitScanProgress({ ...job });
    return { ...job };
  };

  return {
    scanFolder: async (folderId, mode = 'incremental') => createJob(folderId, mode),
    scanAllFolders: async (mode = 'incremental') => createJob(null, mode),
    cancelJob: async () => false,
    getJob: async (jobId) => jobs.find((j) => j.id === jobId) ?? null,
    listJobs: async (limit) => structuredClone(limit ? jobs.slice(0, limit) : jobs),
    detectDuplicates: async () => structuredClone(duplicates),
    listDuplicateGroups: async (matchKind?: DuplicateMatchKind) =>
      structuredClone(
        matchKind ? duplicates.filter((g) => g.matchKind === matchKind) : duplicates,
      ),
    listFileAvailability: async (): Promise<FileAvailabilityInfo[]> => [],
    refreshAvailability: async (): Promise<AvailabilityRefreshSummary> => ({
      checkedCount: 0,
      readyCount: 0,
      recoveredCount: 0,
      missingCount: 0,
      unavailableCount: 0,
    }),
    setWatcherEnabled: async (enabled) => {
      watcher = { ...watcher, enabled, running: enabled };
      return { ...watcher };
    },
    getWatcherStatus: async () => ({ ...watcher }),
  };
}

export function createInMemoryMediaClient(musicRepo: MusicRepository): MediaClient {
  const resolveByKey = async (
    trackId: EntityId,
    origin: ResolvedArtwork['origin'],
    cacheKey: string | null | undefined,
  ): Promise<ResolvedArtwork | null> => {
    if (!cacheKey) return null;
    const entry = await musicRepo.getArtworkCacheEntry(cacheKey);
    if (!entry) return null;
    return {
      trackId,
      origin,
      cacheKey: entry.cacheKey,
      protocolUrl: buildArtworkProtocolUrl(entry.cacheKey),
      mimeType: entry.mimeType,
      byteSize: entry.byteSize,
      widthPx: entry.widthPx,
      heightPx: entry.heightPx,
      isPlaceholder: false,
    };
  };

  const resolve = async (trackId: EntityId): Promise<ResolvedArtwork> => {
    const detail = await musicRepo.getTrackById(trackId);
    if (!detail) throw notFoundError('MusicTrack', trackId);

    // Decision 1B priority: Track -> Album -> Source -> Placeholder.
    const fromTrack = await resolveByKey(trackId, 'track', detail.artworkCacheKey);
    if (fromTrack) return fromTrack;

    if (detail.albumId) {
      const albums = await musicRepo.listAlbums({ limit: 100 });
      const album = albums.items.find((a) => a.id === detail.albumId);
      const fromAlbum = await resolveByKey(trackId, 'album', album?.artworkCacheKey);
      if (fromAlbum) return fromAlbum;
    }

    return {
      trackId,
      origin: 'placeholder',
      cacheKey: null,
      protocolUrl: null,
      mimeType: null,
      byteSize: null,
      widthPx: null,
      heightPx: null,
      isPlaceholder: true,
    };
  };

  return {
    getTrackMetadata: async (trackId): Promise<TrackMetadataView> => {
      const detail = await musicRepo.getTrackById(trackId);
      if (!detail) throw notFoundError('MusicTrack', trackId);
      return {
        track: detail,
        metadataFields: detail.metadataFields,
        unsyncedFields: detail.metadataFields.filter((f) => !f.synced).map((f) => f.fieldName),
        extracted: null,
      };
    },
    extractTrackMetadata: async (trackId) => {
      const detail = await musicRepo.getTrackById(trackId);
      if (!detail) throw notFoundError('MusicTrack', trackId);
      return {
        track: detail,
        metadataFields: detail.metadataFields,
        unsyncedFields: detail.metadataFields.filter((f) => !f.synced).map((f) => f.fieldName),
        extracted: null,
      };
    },
    updateTrackMetadata: async (input: UpdateTrackMetadataInput): Promise<TrackMetadataEditResult> => {
      const updatedFields = Object.keys(input.patch);
      const updated = await musicRepo.updateTrack(input.trackId, {
        title: input.patch.title,
        artistName: input.patch.artistName ?? undefined,
        albumTitle: input.patch.albumTitle ?? undefined,
        albumArtist: input.patch.albumArtist,
        genre: input.patch.genre,
        trackNumber: input.patch.trackNumber,
        discNumber: input.patch.discNumber,
        year: input.patch.year,
      });
      return {
        track: updated,
        modeApplied: input.mode,
        embeddedWritten: input.mode === 'embedded_and_database',
        unsyncedFields: input.mode === 'database_only' ? updatedFields : [],
        updatedFields,
        warning:
          input.mode === 'database_only'
            ? 'Saved to ORBIT database only; original audio file was not modified.'
            : null,
      };
    },
    resolveTrackArtwork: resolve,
    refreshTrackArtwork: resolve,
    getArtworkCacheStats: async () => ({
      entryCount: 0,
      totalBytes: 0,
      maxBytes: ARTWORK_CACHE_MAX_BYTES,
      maxConcurrentJobs: 2,
      activeJobs: 0,
      missingFileCount: 0,
    }),
    clearArtworkCache: async () => ({
      removedEntries: 0,
      removedFiles: 0,
      freedBytes: 0,
    }),
    backfillMissingArtwork: async () => ({
      checkedCount: 0,
      extractedCount: 0,
      backfilledAlbumCount: 0,
      skippedCount: 0,
      failedCount: 0,
    }),
    setArtistArtworkBase64: async (artistId) => ({
      artistId,
      cacheKey: null,
      protocolUrl: null,
      artworkSource: 'manual',
      artworkAttribution: null,
      artworkSourceUrl: null,
    }),
    searchArtistArtwork: async () => [],
    fetchArtistArtworkPreview: async () => '',
    importArtistArtworkUrl: async (input) => ({
      artistId: input.artistId,
      cacheKey: null,
      protocolUrl: null,
      artworkSource: 'online',
      artworkAttribution: input.attribution ?? null,
      artworkSourceUrl: input.sourceUrl ?? input.imageUrl,
    }),
    clearArtistArtwork: async (artistId) => ({
      artistId,
      cacheKey: null,
      protocolUrl: null,
      artworkSource: null,
      artworkAttribution: null,
      artworkSourceUrl: null,
    }),
    setPlaylistArtworkBase64: async (playlistId) => ({
      playlistId,
      cacheKey: null,
      protocolUrl: null,
    }),
    clearPlaylistArtwork: async (playlistId) => ({
      playlistId,
      cacheKey: null,
      protocolUrl: null,
    }),
  };
}
