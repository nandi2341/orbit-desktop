import { describe, expect, it } from 'vitest';
import {
  buildArtworkUrl,
  clampSeekMs,
  formatDurationMs,
  formatPlaybackStateLabel,
  MUSIC_FILE_STATUS_META,
  MUSIC_SEARCH_DEBOUNCE_MS,
  MUSIC_SUB_NAV_ITEMS,
  MUSIC_TRACK_SORT_OPTIONS,
  YOUTUBE_SEARCH_DEBOUNCE_MS,
} from '../src/features/music/index.ts';
import { buildArtworkProtocolUrl } from '../src/services/index.ts';

describe('M.8.2 Music Workspace helpers', () => {
  it('formats durations accurately including hours and invalid values', () => {
    expect(formatDurationMs(null)).toBe('--:--');
    expect(formatDurationMs(undefined)).toBe('--:--');
    expect(formatDurationMs(-100)).toBe('--:--');
    expect(formatDurationMs(0)).toBe('0:00');
    expect(formatDurationMs(65_000)).toBe('1:05');
    expect(formatDurationMs(234_900)).toBe('3:54');
    expect(formatDurationMs(3_661_000)).toBe('1:01:01');
  });

  it('validates deterministic artwork cache keys strictly against traversal', () => {
    const validKey = `art_${'a1b2c3d4'.repeat(8)}`;
    expect(buildArtworkUrl(validKey)).toBe(buildArtworkProtocolUrl(validKey));
    expect(buildArtworkUrl(validKey, true)).toBe(`http://orbit-artwork.localhost/${validKey}`);
    expect(buildArtworkUrl(validKey, false)).toBe(`orbit-artwork://localhost/${validKey}`);
    expect(buildArtworkUrl('../secret')).toBeNull();
    expect(buildArtworkUrl('art_../../etc/passwd')).toBeNull();
    expect(buildArtworkUrl(`art_${'A'.repeat(64)}`)).toBeNull();
    expect(buildArtworkUrl(null)).toBeNull();
  });

  it('maps file availability statuses and playback state labels cleanly', () => {
    expect(MUSIC_FILE_STATUS_META.ready.playable).toBe(true);
    expect(MUSIC_FILE_STATUS_META.missing.playable).toBe(false);
    expect(MUSIC_FILE_STATUS_META.unavailable.playable).toBe(false);
    expect(MUSIC_FILE_STATUS_META.unsupported.playable).toBe(false);
    expect(MUSIC_FILE_STATUS_META.corrupted.playable).toBe(false);

    expect(formatPlaybackStateLabel('playing', true)).toBe('Device disconnected');
    expect(formatPlaybackStateLabel('playing', false)).toBe('Playing');
    expect(formatPlaybackStateLabel('paused', false)).toBe('Paused');
    expect(formatPlaybackStateLabel('idle', false)).toBe('Ready');
  });

  it('clamps seek bounds, exposes approved nav items including Phase 7 lyrics, and unified search debounces', () => {
    expect(clampSeekMs(-500, 10_000)).toBe(0);
    expect(clampSeekMs(15_000, 10_000)).toBe(10_000);
    expect(clampSeekMs(4_000, 10_000)).toBe(4_000);
    expect(MUSIC_SEARCH_DEBOUNCE_MS).toBe(150);
    expect(YOUTUBE_SEARCH_DEBOUNCE_MS).toBe(400);

    const navKeys = MUSIC_SUB_NAV_ITEMS.map((i) => i.key);
    expect(navKeys).toEqual([
      'home',
      'library',
      'albums',
      'artists',
      'playlists',
      'queue',
      'lyrics',
      'sources',
    ]);
    expect(MUSIC_TRACK_SORT_OPTIONS.map((s) => s.value)).toEqual([
      'title',
      'artist',
      'album',
      'duration',
      'year',
      'created_at',
    ]);
  });
});
