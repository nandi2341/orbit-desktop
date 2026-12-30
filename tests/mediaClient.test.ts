import { describe, expect, it, vi } from 'vitest';
import {
  ARTWORK_CACHE_MAX_BYTES,
  ARTWORK_PROTOCOL_SCHEME,
  createMediaClient,
  type IpcInvoker,
} from '../src/services/index.ts';

describe('mediaClient typed IPC wrapper', () => {
  it('uses the approved constants, command names, and payloads', async () => {
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const mockInvoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      return null;
    });
    const client = createMediaClient(mockInvoke as unknown as IpcInvoker);

    expect(ARTWORK_PROTOCOL_SCHEME).toBe('orbit-artwork');
    expect(ARTWORK_CACHE_MAX_BYTES).toBe(250 * 1024 * 1024);

    await client.getTrackMetadata('trk_1');
    await client.extractTrackMetadata('trk_1', true);
    await client.updateTrackMetadata({
      trackId: 'trk_1',
      mode: 'database_only',
      patch: { title: 'Updated', genre: 'Ambient' },
    });
    await client.resolveTrackArtwork('trk_1');
    await client.refreshTrackArtwork('trk_1');
    await client.getArtworkCacheStats();
    await client.clearArtworkCache();

    expect(calls).toEqual([
      { cmd: 'media_get_track_metadata', args: { trackId: 'trk_1' } },
      { cmd: 'media_extract_track_metadata', args: { trackId: 'trk_1', persistRefresh: true } },
      {
        cmd: 'media_update_track_metadata',
        args: {
          input: {
            trackId: 'trk_1',
            mode: 'database_only',
            patch: { title: 'Updated', genre: 'Ambient' },
          },
        },
      },
      { cmd: 'media_resolve_track_artwork', args: { trackId: 'trk_1' } },
      { cmd: 'media_refresh_track_artwork', args: { trackId: 'trk_1' } },
      { cmd: 'media_get_artwork_cache_stats', args: undefined },
      { cmd: 'media_clear_artwork_cache', args: undefined },
    ]);
  });

  it('maps backend UNSUPPORTED_FORMAT errors into RepositoryError', async () => {
    const mockInvoke = vi.fn(async () => {
      throw {
        code: 'UNSUPPORTED_FORMAT',
        message: 'Embedded metadata writing is not supported for WMA files.',
      };
    });
    const client = createMediaClient(mockInvoke as unknown as IpcInvoker);

    await expect(
      client.updateTrackMetadata({
        trackId: 'trk_wma',
        mode: 'embedded_and_database',
        patch: { title: 'Test' },
      }),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Embedded metadata writing is not supported for WMA files.',
    });
  });
});
