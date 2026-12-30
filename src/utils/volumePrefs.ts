export const VOLUME_STORAGE_KEY = 'orbit.music.volume';
export const MUTED_STORAGE_KEY = 'orbit.music.muted';
export const LAST_NON_ZERO_VOLUME_STORAGE_KEY = 'orbit.music.lastNonZeroVolume';
export const DEFAULT_VOLUME_LEVEL = 0.5;

export interface VolumePreferences {
  /** Normalized linear volume in `[0.0, 1.0]`. */
  volume: number;
  muted: boolean;
  /** Last positive volume in `(0.0, 1.0]` used when unmuting. */
  lastNonZeroVolume: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function clampNormalizedVolume(value: unknown, fallback = DEFAULT_VOLUME_LEVEL): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

export function clampVolumePercent(value: number): number {
  if (!Number.isFinite(value)) return Math.round(DEFAULT_VOLUME_LEVEL * 100);
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Safely reads persisted volume/mute/lastNonZeroVolume from `localStorage`.
 * Returns `hasStored: false` on fresh install so callers know whether to apply
 * the `0.5` (50%) default without overwriting existing SQLite preferences.
 */
export function readVolumePrefs(
  storage: StorageLike | null = defaultStorage(),
): VolumePreferences & { hasStored: boolean } {
  if (!storage) {
    return {
      volume: DEFAULT_VOLUME_LEVEL,
      muted: false,
      lastNonZeroVolume: DEFAULT_VOLUME_LEVEL,
      hasStored: false,
    };
  }
  try {
    const rawVol = storage.getItem(VOLUME_STORAGE_KEY);
    const rawMuted = storage.getItem(MUTED_STORAGE_KEY);
    const rawLast = storage.getItem(LAST_NON_ZERO_VOLUME_STORAGE_KEY);
    const hasStored = rawVol !== null || rawMuted !== null;

    const volume =
      rawVol !== null && rawVol.trim() !== ''
        ? clampNormalizedVolume(rawVol, DEFAULT_VOLUME_LEVEL)
        : DEFAULT_VOLUME_LEVEL;
    const muted = rawMuted === '1' || rawMuted === 'true';

    const parsedLast =
      rawLast !== null && rawLast.trim() !== ''
        ? clampNormalizedVolume(rawLast, DEFAULT_VOLUME_LEVEL)
        : volume > 0
          ? volume
          : DEFAULT_VOLUME_LEVEL;
    const lastNonZeroVolume = parsedLast > 0 ? parsedLast : DEFAULT_VOLUME_LEVEL;

    return { volume, muted, lastNonZeroVolume, hasStored };
  } catch {
    return {
      volume: DEFAULT_VOLUME_LEVEL,
      muted: false,
      lastNonZeroVolume: DEFAULT_VOLUME_LEVEL,
      hasStored: false,
    };
  }
}

export function writeVolumePrefs(
  prefs: VolumePreferences,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const vol = clampNormalizedVolume(prefs.volume, DEFAULT_VOLUME_LEVEL);
    const last = clampNormalizedVolume(prefs.lastNonZeroVolume, DEFAULT_VOLUME_LEVEL);
    storage.setItem(VOLUME_STORAGE_KEY, String(Number(vol.toFixed(4))));
    storage.setItem(MUTED_STORAGE_KEY, prefs.muted ? '1' : '0');
    storage.setItem(
      LAST_NON_ZERO_VOLUME_STORAGE_KEY,
      String(Number((last > 0 ? last : DEFAULT_VOLUME_LEVEL).toFixed(4))),
    );
  } catch {
    // Ignore storage quota or restricted environment errors.
  }
}
