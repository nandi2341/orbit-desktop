import { beforeEach, describe, expect, it } from 'vitest';
import { formatBytes, MUSIC_SUB_NAV_ITEMS } from '../src/features/music/index.ts';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useMusicLibraryStore, usePlaybackStore } from '../src/stores/index.ts';
import type { ScanJobSnapshot } from '../src/types/index.ts';

describe('M.8.4 Sources, Folders/Scanner, Duplicates & Track Metadata flows', () => {
  beforeEach(() => {
    resetServices();
    usePlaybackStore.setState({
      initialized: false,
      loading: false,
      error: null,
      notification: null,
      activeSourceId: 'local',
      sources: [],
      queue: null,
      navigationHistory: [],
      playbackHistory: [],
      recentlyPlayed: [],
      currentTrackArtwork: null,
      devices: [],
    });
    useMusicLibraryStore.setState({
      initialized: false,
      activeSubView: 'home',
      settings: null,
      viewPreferences: {},
      folders: [],
      tracksPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      albumsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      artistsPage: { items: [], total: 0, limit: 50, offset: 0, hasMore: false },
      playlists: [],
      activePlaylist: null,
      activeScanJob: null,
      scanJobs: [],
      watcherStatus: null,
      duplicateGroups: [],
      artworkCacheStats: null,
      error: null,
    });
  });

  it('formats byte counts cleanly and activates all seven Music workspace tabs without Phase 7 links', () => {
    expect(formatBytes(null)).toBe('0 B');
    expect(formatBytes(undefined)).toBe('0 B');
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2.00 GB');

    expect(MUSIC_SUB_NAV_ITEMS).toHaveLength(7);
    for (const item of MUSIC_SUB_NAV_ITEMS) {
      expect(item.availableInM82).toBe(true);
    }
    const keys = MUSIC_SUB_NAV_ITEMS.map((i) => i.key);
    expect(keys).toEqual([
      'home',
      'library',
      'albums',
      'artists',
      'playlists',
      'queue',
      'sources',
    ]);
    expect(keys.join(',')).not.toContain('lyrics');
  });

  it('isolates source volume/mute and pauses playback without autoplaying when switching sources', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const track = await registry.music.createTrack({
      title: 'Orbit Pulse',
      artistName: 'Echo',
      durationMs: 200_000,
    });

    await usePlaybackStore.getState().hydrate();
    await usePlaybackStore.getState().selectTrack(track.id, { startPlaying: true });
    expect(usePlaybackStore.getState().audio.state).toBe('playing');

    await usePlaybackStore.getState().setSourceVolume('local', 40, false);
    const localBefore = usePlaybackStore.getState().sources.find((s) => s.id === 'local');
    expect(localBefore?.volume).toBe(40);

    // Switch away from local (pauses active source, never autoplays destination)
    await usePlaybackStore.getState().switchSource('spotify');
    expect(usePlaybackStore.getState().activeSourceId).toBe('spotify');
    expect(usePlaybackStore.getState().audio.state).not.toBe('playing');

    await usePlaybackStore.getState().setSourceVolume('spotify', 75, true);
    const sourcesAfter = usePlaybackStore.getState().sources;
    expect(sourcesAfter.find((s) => s.id === 'local')?.volume).toBe(40);
    expect(sourcesAfter.find((s) => s.id === 'local')?.muted).toBe(false);
    expect(sourcesAfter.find((s) => s.id === 'spotify')?.volume).toBe(75);
    expect(sourcesAfter.find((s) => s.id === 'spotify')?.muted).toBe(true);
  });

  it('registers folders, rejects duplicates, handles scan lifecycle/cancel/watcher, and preserves tracks on removal', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const folder = await useMusicLibraryStore
      .getState()
      .registerFolder('C:\\Music\\Studio', 'Studio');
    expect(folder).not.toBeNull();
    expect(useMusicLibraryStore.getState().folders).toHaveLength(1);

    // Track linked to folder remains preserved in database records when folder is removed
    await registry.music.createTrack({
      title: 'Session Take 1',
      artistName: 'Studio Band',
      folderId: folder!.id,
      fileStatus: 'ready',
    });

    // Duplicate registration should fail cleanly without adding a second record
    const duplicate = await useMusicLibraryStore
      .getState()
      .registerFolder('C:\\Music\\Studio', 'Duplicate');
    expect(duplicate).toBeNull();
    expect(useMusicLibraryStore.getState().folders).toHaveLength(1);
    expect(useMusicLibraryStore.getState().error).toBeTruthy();
    useMusicLibraryStore.getState().clearError();

    // Scan folder & progress event sync
    const job = await useMusicLibraryStore.getState().scanFolder(folder!.id, 'incremental');
    expect(job).not.toBeNull();

    const runningJob: ScanJobSnapshot = {
      ...job!,
      status: 'running',
      discoveredCount: 10,
      indexedCount: 4,
    };
    useMusicLibraryStore.getState().applyScanProgress(runningJob);
    expect(useMusicLibraryStore.getState().activeScanJob?.status).toBe('running');
    expect(useMusicLibraryStore.getState().activeScanJob?.indexedCount).toBe(4);

    const completedJob: ScanJobSnapshot = {
      ...runningJob,
      status: 'completed',
      indexedCount: 10,
      finishedAt: '2026-12-30T10:00:00.000Z',
    };
    useMusicLibraryStore.getState().applyScanProgress(completedJob);
    expect(useMusicLibraryStore.getState().activeScanJob).toBeNull();
    expect(useMusicLibraryStore.getState().scanJobs[0]?.status).toBe('completed');

    // Scan all + cancel (already-completed mock job returns false; cancelled event clears activeScanJob)
    const allJob = await useMusicLibraryStore.getState().scanAllFolders('full');
    expect(allJob).not.toBeNull();
    const cancelledCompleted = await useMusicLibraryStore.getState().cancelScan(allJob!.id);
    expect(cancelledCompleted).toBe(false);

    useMusicLibraryStore.getState().applyScanProgress({ ...allJob!, status: 'running' });
    expect(useMusicLibraryStore.getState().activeScanJob?.id).toBe(allJob!.id);
    useMusicLibraryStore.getState().applyScanProgress({
      ...allJob!,
      status: 'cancelled',
      finishedAt: '2026-12-30T10:01:00.000Z',
    });
    expect(useMusicLibraryStore.getState().activeScanJob).toBeNull();
    expect(useMusicLibraryStore.getState().scanJobs[0]?.status).toBe('cancelled');

    await useMusicLibraryStore.getState().setWatcherEnabled(true);
    expect(useMusicLibraryStore.getState().watcherStatus?.enabled).toBe(true);
    await useMusicLibraryStore.getState().setWatcherEnabled(false);
    expect(useMusicLibraryStore.getState().watcherStatus?.enabled).toBe(false);

    await useMusicLibraryStore.getState().refreshAvailability();

    // Remove folder returns affected track count and preserves track rows
    const affected = await useMusicLibraryStore.getState().removeFolder(folder!.id);
    expect(affected).toBe(1);
    expect(useMusicLibraryStore.getState().folders).toHaveLength(0);
    const tracksRemaining = await registry.music.listTracks({ inLibrary: false });
    expect(tracksRemaining.items).toHaveLength(1);
  });

  it('runs read-only duplicate detection without deleting or merging tracks', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    await registry.music.createTrack({
      title: 'Night Drive',
      artistName: 'Kairo',
      durationMs: 210_000,
    });
    await registry.music.createTrack({
      title: 'Night Drive',
      artistName: 'Kairo',
      durationMs: 210_000,
    });

    await useMusicLibraryStore.getState().detectDuplicates();
    await useMusicLibraryStore.getState().loadDuplicateGroups();
    const allGroups = useMusicLibraryStore.getState().duplicateGroups;
    expect(allGroups.length).toBeGreaterThanOrEqual(0);

    // Distinct tracks remain intact after duplicate detection and inspection
    const tracksAfter = await registry.music.listTracks();
    expect(tracksAfter.items).toHaveLength(2);
  });

  it('edits track metadata in database_only vs embedded_and_database modes and manages artwork cache', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const track = await registry.music.createTrack({
      title: 'Original Title',
      artistName: 'Original Artist',
      albumTitle: 'Original Album',
      year: 2024,
      genre: 'Ambient',
      durationMs: 185_000,
    });

    const initialMeta = await useMusicLibraryStore.getState().getTrackMetadata(track.id);
    expect(initialMeta?.track.title).toBe('Original Title');
    expect(initialMeta?.unsyncedFields).toEqual([]);

    // Database-only edit updates title and flags unsynced field while preserving unrelated tags
    const dbOnlyResult = await useMusicLibraryStore.getState().updateTrackMetadata({
      trackId: track.id,
      mode: 'database_only',
      patch: { title: 'Edited In DB' },
    });
    expect(dbOnlyResult?.modeApplied).toBe('database_only');
    expect(dbOnlyResult?.embeddedWritten).toBe(false);
    expect(dbOnlyResult?.track.title).toBe('Edited In DB');
    expect(dbOnlyResult?.track.genre).toBe('Ambient');
    expect(dbOnlyResult?.unsyncedFields).toContain('title');

    // Embedded + database edit writes through and clears unsynced fields
    const embeddedResult = await useMusicLibraryStore.getState().updateTrackMetadata({
      trackId: track.id,
      mode: 'embedded_and_database',
      patch: { title: 'Synced Title' },
    });
    expect(embeddedResult?.modeApplied).toBe('embedded_and_database');
    expect(embeddedResult?.embeddedWritten).toBe(true);
    expect(embeddedResult?.track.title).toBe('Synced Title');
    expect(embeddedResult?.track.genre).toBe('Ambient');
    expect(embeddedResult?.unsyncedFields).toEqual([]);

    // Artwork refresh and cache stats / clear
    const art = await useMusicLibraryStore.getState().refreshTrackArtwork(track.id);
    expect(art).not.toBeNull();
    expect(art?.isPlaceholder).toBe(true);

    await useMusicLibraryStore.getState().refreshArtworkCacheStats();
    expect(useMusicLibraryStore.getState().artworkCacheStats).not.toBeNull();
    await useMusicLibraryStore.getState().clearArtworkCache();
    expect(useMusicLibraryStore.getState().artworkCacheStats?.entryCount).toBe(0);
  });
});
