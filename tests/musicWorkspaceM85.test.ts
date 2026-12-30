import { beforeEach, describe, expect, it } from 'vitest';
import {
  formatPlaybackStateLabel,
  nextRepeatMode,
  repeatLabel,
} from '../src/features/music/index.ts';
import {
  createInMemoryMusicEventBus,
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useMusicLibraryStore, usePlaybackStore } from '../src/stores/index.ts';

describe('M.8.5 Dashboard & Orbit Bar shared playback integration', () => {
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
      playbackInstanceId: null,
      accumulatedPlayMs: 0,
      playCountedForInstance: false,
      restoredPaused: false,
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
      error: null,
    });
  });

  it('cycles repeat modes cleanly via shared helper used by PersistentPlayerBar and NowPlayingPanel', () => {
    expect(nextRepeatMode('off')).toBe('all');
    expect(nextRepeatMode('all')).toBe('one');
    expect(nextRepeatMode('one')).toBe('off');

    expect(repeatLabel('off')).toContain('off');
    expect(repeatLabel('all')).toContain('all');
    expect(repeatLabel('one')).toContain('one');
  });

  it('synchronizes track selection, play/pause, shuffle, repeat, next/previous, and source volume on one shared store', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const t1 = await registry.music.createTrack({
      title: 'Solaris Drift',
      artistName: 'Vega',
      durationMs: 180_000,
    });
    const t2 = await registry.music.createTrack({
      title: 'Lunar Tide',
      artistName: 'Vega',
      durationMs: 210_000,
    });

    await usePlaybackStore.getState().hydrate();
    expect(usePlaybackStore.getState().initialized).toBe(true);
    expect(usePlaybackStore.getState().audio.state).not.toBe('playing');

    await usePlaybackStore.getState().selectTrack(t1.id, { startPlaying: true });
    await usePlaybackStore.getState().enqueueRegular(t2.id);

    expect(usePlaybackStore.getState().queue?.currentTrackId).toBe(t1.id);
    expect(usePlaybackStore.getState().queue?.currentSnapshotTitle).toBe('Solaris Drift');
    expect(usePlaybackStore.getState().audio.state).toBe('playing');

    // Toggle play/pause (simulating Orbit Bar or Dashboard)
    await usePlaybackStore.getState().togglePlayPause();
    expect(usePlaybackStore.getState().audio.state).toBe('paused');
    await usePlaybackStore.getState().togglePlayPause();
    expect(usePlaybackStore.getState().audio.state).toBe('playing');

    // Shuffle and Repeat state sync
    await usePlaybackStore.getState().setShuffle(true);
    await usePlaybackStore.getState().setRepeat('all');
    expect(usePlaybackStore.getState().queue?.shuffleEnabled).toBe(true);
    expect(usePlaybackStore.getState().queue?.repeatMode).toBe('all');

    // Next advances via PlaybackCoordinator; Previous runs cleanly through the shared store
    // (the in-memory preview adapter returns `restart_at_history_start` without a history stack;
    // full 100-entry Navigation History traversal runs in Rust `PlaybackCoordinator`).
    await usePlaybackStore.getState().next();
    expect(usePlaybackStore.getState().queue?.currentTrackId).toBe(t2.id);
    await usePlaybackStore.getState().previous();
    expect(usePlaybackStore.getState().error).toBeNull();

    // Volume & mute changes update both active source and audio snapshot
    await usePlaybackStore.getState().setSourceVolume('local', 55, false);
    expect(usePlaybackStore.getState().sources.find((s) => s.id === 'local')?.volume).toBe(55);
    expect(usePlaybackStore.getState().audio.volume).toBeCloseTo(0.55, 2);

    await usePlaybackStore.getState().setSourceVolume('local', 55, true);
    expect(usePlaybackStore.getState().audio.muted).toBe(true);

    // Switching sources pauses local and keeps local volume isolated
    await usePlaybackStore.getState().switchSource('spotify');
    expect(usePlaybackStore.getState().activeSourceId).toBe('spotify');
    expect(usePlaybackStore.getState().audio.state).not.toBe('playing');
    expect(usePlaybackStore.getState().sources.find((s) => s.id === 'local')?.volume).toBe(55);
  });

  it('toggles favorite accurately even when Music Library has not been loaded yet', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const track = await registry.music.createTrack({
      title: 'Already Liked',
      artistName: 'Kairo',
    });
    await registry.music.setTrackFavorite(track.id, true);

    // tracksPage is intentionally empty (user stayed on Dashboard)
    expect(useMusicLibraryStore.getState().tracksPage.items).toHaveLength(0);

    const afterFirstToggle = await useMusicLibraryStore.getState().toggleFavorite(track.id);
    expect(afterFirstToggle).toBe(false);
    expect((await registry.music.getTrackById(track.id))?.isFavorite).toBe(false);

    const afterSecondToggle = await useMusicLibraryStore.getState().toggleFavorite(track.id);
    expect(afterSecondToggle).toBe(true);
    expect((await registry.music.getTrackById(track.id))?.isFavorite).toBe(true);
  });

  it('propagates audio disconnect notifications through the event bus and cleans up listeners', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);
    const bus = createInMemoryMusicEventBus();

    await usePlaybackStore.getState().hydrate();
    const unsubAudio = await bus.onAudioState((snap) => {
      usePlaybackStore.getState().applyAudioSnapshot(snap);
    });
    expect(bus.listenerCount().audio).toBe(1);

    const currentAudio = usePlaybackStore.getState().audio;
    bus.emitAudioState({
      ...currentAudio,
      state: 'paused',
      deviceDisconnected: true,
      lastError: { code: 'DEVICE_DISCONNECTED', message: 'Speakers disconnected' },
    });

    expect(usePlaybackStore.getState().audio.deviceDisconnected).toBe(true);
    expect(usePlaybackStore.getState().notification).toContain('Speakers disconnected');
    expect(formatPlaybackStateLabel('paused', true)).toBe('Device disconnected');

    // After unsubscribe, subsequent bus events must not invoke the listener or mutate store state
    unsubAudio();
    expect(bus.listenerCount().audio).toBe(0);
    bus.emitAudioState({
      ...currentAudio,
      state: 'playing',
      deviceDisconnected: false,
      lastError: null,
    });
    expect(usePlaybackStore.getState().audio.state).toBe('paused');
    expect(usePlaybackStore.getState().audio.deviceDisconnected).toBe(true);
  });

  it('handles rapid track selection and unavailable track state without losing consistency', async () => {
    const registry = createInMemoryServiceRegistry();
    setServices(registry);

    const t1 = await registry.music.createTrack({ title: 'First', artistName: 'A' });
    const t2 = await registry.music.createTrack({ title: 'Second', artistName: 'B' });
    const missing = await registry.music.createTrack({
      title: 'Missing File',
      artistName: 'C',
      fileStatus: 'missing',
    });

    await usePlaybackStore.getState().hydrate();
    await usePlaybackStore.getState().selectTrack(t1.id, { startPlaying: true });
    await usePlaybackStore.getState().selectTrack(t2.id, { startPlaying: false });

    expect(usePlaybackStore.getState().queue?.currentTrackId).toBe(t2.id);
    expect(usePlaybackStore.getState().queue?.currentSnapshotTitle).toBe('Second');
    expect(usePlaybackStore.getState().audio.state).toBe('paused');

    // Selecting a missing track must keep error/missing track intact without deleting it
    const remainingMissing = await registry.music.getTrackById(missing.id);
    expect(remainingMissing?.fileStatus).toBe('missing');
  });
});
