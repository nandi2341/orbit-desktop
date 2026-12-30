import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { usePlaybackStore } from '../src/stores/playbackStore.ts';
import {
  clampNormalizedVolume,
  DEFAULT_VOLUME_LEVEL,
  LAST_NON_ZERO_VOLUME_STORAGE_KEY,
  MUTED_STORAGE_KEY,
  readVolumePrefs,
  VOLUME_STORAGE_KEY,
  writeVolumePrefs,
  type StorageLike,
} from '../src/utils/volumePrefs.ts';

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

describe('volumePrefs & playback volume persistence', () => {
  beforeEach(() => {
    resetServices();
    setServices(createInMemoryServiceRegistry());
  });

  it('clamps out-of-range values and falls back cleanly on corrupt or NaN input', () => {
    expect(clampNormalizedVolume(-0.4)).toBe(0);
    expect(clampNormalizedVolume(1.75)).toBe(1);
    expect(clampNormalizedVolume('not-a-number')).toBe(DEFAULT_VOLUME_LEVEL);
    expect(clampNormalizedVolume(NaN)).toBe(DEFAULT_VOLUME_LEVEL);
    expect(clampNormalizedVolume(Infinity)).toBe(DEFAULT_VOLUME_LEVEL);
    expect(clampNormalizedVolume(null)).toBe(DEFAULT_VOLUME_LEVEL);
    expect(clampNormalizedVolume('0.35')).toBe(0.35);

    const store = createMemoryStorage();
    expect(readVolumePrefs(store)).toEqual({
      volume: 0.5,
      muted: false,
      lastNonZeroVolume: 0.5,
      hasStored: false,
    });

    store.setItem(VOLUME_STORAGE_KEY, 'corrupt');
    store.setItem(MUTED_STORAGE_KEY, '1');
    store.setItem(LAST_NON_ZERO_VOLUME_STORAGE_KEY, '-2');
    const recovered = readVolumePrefs(store);
    expect(recovered.volume).toBe(0.5);
    expect(recovered.muted).toBe(true);
    expect(recovered.lastNonZeroVolume).toBe(0.5);
    expect(recovered.hasStored).toBe(true);
  });

  it('round-trips volume, muted, and lastNonZeroVolume accurately', () => {
    const store = createMemoryStorage();
    writeVolumePrefs({ volume: 0, muted: true, lastNonZeroVolume: 0.72 }, store);
    expect(readVolumePrefs(store)).toEqual({
      volume: 0,
      muted: true,
      lastNonZeroVolume: 0.72,
      hasStored: true,
    });
  });

  it('hydrates saved volume into playbackStore & backend without auto-playing and restores lastNonZeroVolume on unmute', async () => {
    const base = createInMemoryServiceRegistry();
    const setSourceVolumeSpy = vi.fn(base.playback.setSourceVolume);
    const playSpy = vi.fn(base.playback.play);

    await base.playback.setSourceVolume({ sourceId: 'local', volume: 35, muted: false });

    setServices({
      ...base,
      playback: {
        ...base.playback,
        setSourceVolume: setSourceVolumeSpy,
        play: playSpy,
      },
    });

    setSourceVolumeSpy.mockClear();
    await usePlaybackStore.getState().hydrate();

    const state = usePlaybackStore.getState();
    expect(playSpy).not.toHaveBeenCalled();
    expect(state.audio.state).not.toBe('playing');
    expect(Math.round(state.audio.volume * 100)).toBe(35);
    expect(state.audio.muted).toBe(false);
    expect(state.lastNonZeroVolume).toBeCloseTo(0.35, 2);

    // Mute preserves lastNonZeroVolume (35%); unmute restores 35%.
    await usePlaybackStore.getState().toggleMute();
    expect(usePlaybackStore.getState().audio.muted).toBe(true);
    expect(usePlaybackStore.getState().lastNonZeroVolume).toBeCloseTo(0.35, 2);

    // If volume drops to 0 while muted, unmute still restores 35%.
    await usePlaybackStore.getState().setSourceVolume('local', 0, true);
    await usePlaybackStore.getState().toggleMute();
    expect(usePlaybackStore.getState().audio.muted).toBe(false);
    expect(Math.round(usePlaybackStore.getState().audio.volume * 100)).toBe(35);
  });
});
