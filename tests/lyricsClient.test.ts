import { describe, expect, it } from 'vitest';
import { createLyricsClient } from '../src/services/lyricsClient.ts';
import type { IpcInvoker } from '../src/services/sqlite/ipc.ts';
import type { LyricsLookupQuery, ProviderLyricsCandidate } from '../src/types/index.ts';

describe('M.7.4 lyricsClient typed IPC wrapper', () => {
  it('dispatches exact typed Tauri commands and payloads', async () => {
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const invoker: IpcInvoker = async <T>(cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      return {} as T;
    };

    const client = createLyricsClient(invoker);
    const query: LyricsLookupQuery = {
      trackId: 't-1',
      title: 'A Moment Apart',
      artist: 'ODESZA',
      album: 'A Moment Apart',
      durationMs: 234_000,
    };
    const candidate: ProviderLyricsCandidate = {
      providerId: 'lrclib',
      providerName: 'LRCLIB',
      providerTrackRef: '4242',
      sourceUrl: 'https://lrclib.net/api/get/4242',
      attribution: 'Lyrics provided by LRCLIB (lrclib.net)',
      title: 'A Moment Apart',
      artist: 'ODESZA',
      album: 'A Moment Apart',
      durationMs: 234_000,
      status: 'available',
      syncKind: 'line_synced',
      rawFormat: 'lrc',
      rawText: '[00:01.00]Fold the night',
      parsed: null,
      language: null,
      instrumentalEvidence: null,
      matchConfidence: 'strong',
      matchScore: 100,
      warnings: [],
    };

    await client.listProviders();
    await client.getTrackLyrics('t-1');
    await client.getExact(query, 'lrclib');
    await client.search(query);
    await client.getById('4242', query, 'lrclib');
    await client.cancelRequest(7);
    await client.cancelForTrack('t-1');
    await client.applyProviderCandidate('t-1', candidate, false);

    expect(calls.map((c) => c.cmd)).toEqual([
      'lyrics_list_providers',
      'lyrics_get_track',
      'lyrics_provider_get_exact',
      'lyrics_provider_search',
      'lyrics_provider_get_by_id',
      'lyrics_provider_cancel',
      'lyrics_provider_cancel_track',
      'lyrics_apply_provider_candidate',
    ]);
    expect(calls[2].args).toEqual({ providerId: 'lrclib', query });
    expect(calls[3].args).toEqual({ providerId: null, query });
    expect(calls[7].args).toEqual({
      trackId: 't-1',
      candidate,
      replaceProtected: false,
    });
  });
});
