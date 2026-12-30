import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
  type LyricsClient,
} from '../src/services/index.ts';
import {
  createLyricsSyncController,
  type ActiveLyricsPosition,
} from '../src/services/lyricsSync.ts';
import { useLyricsStore } from '../src/stores/lyricsStore.ts';
import type {
  LyricsLookupQuery,
  ParsedLyrics,
  ProviderLyricsCandidate,
  ProviderRequestResult,
  TrackLyricsRecord,
} from '../src/types/index.ts';

function makeQuery(trackId: string, title = 'Orbit Track'): LyricsLookupQuery {
  return {
    trackId,
    title,
    artist: 'ORBIT Artist',
    album: 'Signals',
    durationMs: 180_000,
  };
}

function makeParsedSynced(lines: Array<{ startMs: number; text: string }>): ParsedLyrics {
  return {
    schemaVersion: 1,
    syncKind: 'line_synced',
    lines: lines.map((l) => ({ startMs: l.startMs, text: l.text, words: [] })),
  };
}

function makeCandidate(overrides: Partial<ProviderLyricsCandidate> = {}): ProviderLyricsCandidate {
  return {
    providerId: 'lrclib',
    providerName: 'LRCLIB',
    providerTrackRef: '101',
    sourceUrl: 'https://lrclib.net/api/get/101',
    attribution: 'Lyrics provided by LRCLIB (lrclib.net)',
    title: 'Orbit Track',
    artist: 'ORBIT Artist',
    album: 'Signals',
    durationMs: 180_000,
    status: 'available',
    syncKind: 'line_synced',
    rawFormat: 'lrc',
    rawText: '[00:01.00]First line\n[00:05.00]Second line',
    parsed: makeParsedSynced([
      { startMs: 1000, text: 'First line' },
      { startMs: 5000, text: 'Second line' },
    ]),
    language: 'en',
    instrumentalEvidence: null,
    matchConfidence: 'strong',
    matchScore: 98,
    warnings: [],
    ...overrides,
  };
}

function makePlainRecord(trackId: string, text: string): TrackLyricsRecord {
  return {
    trackId,
    status: 'available',
    syncKind: 'plain',
    rawFormat: 'plain',
    sourceKind: 'user_created',
    rawText: text,
    parsed: {
      schemaVersion: 1,
      syncKind: 'plain',
      lines: [{ text, words: [] }],
    },
    language: null,
    offsetMs: 0,
    userEdited: true,
    lockAutoOverwrite: true,
    editedAt: '2026-01-01T00:00:00Z',
    provenance: {
      providerId: null,
      providerName: null,
      providerTrackRef: null,
      sourceRef: null,
      attribution: null,
      instrumentalEvidence: null,
    },
    statusDetail: null,
    lastCheckedAt: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('M.7.5 useLyricsStore & in-memory lyrics workspace', () => {
  beforeEach(() => {
    resetServices();
    const registry = createInMemoryServiceRegistry();
    setServices(registry);
    useLyricsStore.getState().reset();
  });

  it('reports LRCLIB ready, LRC.red deferred, and Spotify unsupported', async () => {
    await useLyricsStore.getState().loadProviders();
    const providers = useLyricsStore.getState().providers;
    const byId = Object.fromEntries(providers.map((p) => [p.id, p]));

    expect(byId.lrclib?.availability).toBe('ready');
    expect(byId.lrc_red?.availability).toBe('deferred');
    expect(byId.spotify?.availability).toBe('unsupported');
  });

  it('parses, saves, adjusts offset within [-60000, 60000], toggles protection, and deletes', async () => {
    await useLyricsStore.getState().loadForTrack('track-1');
    const store = useLyricsStore.getState();

    const doc = await store.parseDraft('[00:02.00]Hello\n[00:06.50]World', 'lrc');
    expect(doc.format).toBe('lrc');
    expect(doc.syncKind).toBe('line_synced');
    expect(doc.parsed.lines).toHaveLength(2);

    const saved = await store.saveLocal({
      trackId: 'track-1',
      status: 'available',
      syncKind: doc.syncKind,
      rawFormat: doc.format,
      sourceKind: 'clipboard_paste',
      rawText: '[00:02.00]Hello\n[00:06.50]World',
      parsed: doc.parsed,
      language: null,
      offsetMs: 0,
      userEdited: true,
      lockAutoOverwrite: true,
      statusDetail: null,
      lastCheckedAt: null,
    });
    expect(saved?.userEdited).toBe(true);
    expect(saved?.lockAutoOverwrite).toBe(true);
    expect(useLyricsStore.getState().record?.rawText).toContain('Hello');

    // Store clamps extreme offsets before sending to backend.
    const clampedHigh = await useLyricsStore.getState().setOffset('track-1', 99_999);
    expect(clampedHigh?.offsetMs).toBe(60_000);
    const clampedLow = await useLyricsStore.getState().setOffset('track-1', -99_999);
    expect(clampedLow?.offsetMs).toBe(-60_000);

    const unlocked = await useLyricsStore.getState().setProtection('track-1', false);
    expect(unlocked?.lockAutoOverwrite).toBe(false);

    const deleted = await useLyricsStore.getState().deleteLyrics('track-1');
    expect(deleted).toBe(true);
    expect(useLyricsStore.getState().record).toBeNull();
  });

  it('protects user-edited and confirmed-instrumental records from provider overwrite unless forced', async () => {
    await useLyricsStore.getState().loadForTrack('track-inst');
    const inst = await useLyricsStore.getState().confirmInstrumental('track-inst');
    expect(inst?.status).toBe('confirmed_instrumental');
    expect(inst?.provenance.instrumentalEvidence).toBe('user_confirmed');
    expect(inst?.lockAutoOverwrite).toBe(true);

    const blocked = await useLyricsStore
      .getState()
      .applyCandidate('track-inst', makeCandidate(), false);
    expect(blocked?.outcome).toBe('skipped_protected');
    expect(useLyricsStore.getState().record?.status).toBe('confirmed_instrumental');

    const replaced = await useLyricsStore
      .getState()
      .applyCandidate('track-inst', makeCandidate(), true);
    expect(replaced?.outcome).toBe('saved');
    expect(useLyricsStore.getState().record?.status).toBe('available');
    expect(useLyricsStore.getState().record?.provenance.providerId).toBe('lrclib');
  });

  it('handles searchOnline outcomes (found, not_found, rate_limited, error, cancelled)', async () => {
    const base = createInMemoryServiceRegistry();
    const searchMock = vi.fn<LyricsClient['search']>();
    setServices({
      ...base,
      lyrics: { ...base.lyrics, search: searchMock },
    });

    const query = makeQuery('t-search');
    await useLyricsStore.getState().loadForTrack('t-search');

    searchMock.mockResolvedValueOnce({
      requestId: 1,
      trackId: 't-search',
      providerId: 'lrclib',
      outcome: { kind: 'candidates', candidates: [makeCandidate()] },
    });
    await useLyricsStore.getState().searchOnline(query);
    expect(useLyricsStore.getState().searchState).toBe('found');
    expect(useLyricsStore.getState().searchResults).toHaveLength(1);

    searchMock.mockResolvedValueOnce({
      requestId: 2,
      trackId: 't-search',
      providerId: 'lrclib',
      outcome: { kind: 'not_found' },
    });
    await useLyricsStore.getState().searchOnline(query);
    expect(useLyricsStore.getState().searchState).toBe('not_found');
    expect(useLyricsStore.getState().record).toBeNull();

    searchMock.mockResolvedValueOnce({
      requestId: 3,
      trackId: 't-search',
      providerId: 'lrclib',
      outcome: { kind: 'rate_limited', retryAfterSecs: 45, message: 'Rate limited' },
    });
    await useLyricsStore.getState().searchOnline(query);
    expect(useLyricsStore.getState().searchState).toBe('rate_limited');
    expect(useLyricsStore.getState().retryAfterSecs).toBe(45);

    searchMock.mockResolvedValueOnce({
      requestId: 4,
      trackId: 't-search',
      providerId: 'lrclib',
      outcome: { kind: 'error', errorKind: 'timeout', message: 'Network timeout' },
    });
    await useLyricsStore.getState().searchOnline(query);
    expect(useLyricsStore.getState().searchState).toBe('error');
    expect(useLyricsStore.getState().searchError).toContain('timeout');

    searchMock.mockResolvedValueOnce({
      requestId: 5,
      trackId: 't-search',
      providerId: 'lrclib',
      outcome: { kind: 'cancelled' },
    });
    await useLyricsStore.getState().searchOnline(query);
    expect(useLyricsStore.getState().searchState).toBe('cancelled');
  });

  it('cancels pending search and drops stale responses when switching tracks', async () => {
    const base = createInMemoryServiceRegistry();
    const cancelForTrack = vi.fn(async () => true);
    const pendingSearch = deferred<ProviderRequestResult>();
    const pendingTrackA = deferred<TrackLyricsRecord | null>();

    setServices({
      ...base,
      lyrics: {
        ...base.lyrics,
        cancelForTrack,
        search: () => pendingSearch.promise,
        getTrackLyrics: async (id) => {
          if (id === 'track-a') return pendingTrackA.promise;
          return makePlainRecord('track-b', 'Track B line');
        },
      },
    });

    const loadA = useLyricsStore.getState().loadForTrack('track-a');
    const searchA = useLyricsStore.getState().searchOnline(makeQuery('track-a', 'Track A'));

    // Switch immediately to track-b while track-a load & search are in flight.
    await useLyricsStore.getState().loadForTrack('track-b');
    expect(cancelForTrack).toHaveBeenCalledWith('track-a');
    expect(useLyricsStore.getState().activeTrackId).toBe('track-b');
    expect(useLyricsStore.getState().record?.rawText).toBe('Track B line');

    // Resolve stale track-a responses — neither may overwrite track-b state.
    pendingTrackA.resolve(makePlainRecord('track-a', 'STALE TRACK A'));
    pendingSearch.resolve({
      requestId: 99,
      trackId: 'track-a',
      providerId: 'lrclib',
      outcome: {
        kind: 'candidates',
        candidates: [makeCandidate({ title: 'STALE CANDIDATE' })],
      },
    });

    await Promise.all([loadA, searchA]);
    expect(useLyricsStore.getState().activeTrackId).toBe('track-b');
    expect(useLyricsStore.getState().record?.rawText).toBe('Track B line');
    expect(useLyricsStore.getState().searchResults).toHaveLength(0);
    expect(useLyricsStore.getState().searchState).toBe('idle');
  });

  it('tracks active line/word and stops animation frames on pause, hide, track switch, and dispose', () => {
    let nextRafId = 1;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    const requestFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelFrame = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });
    let now = 1000;
    const changes: ActiveLyricsPosition[] = [];

    const controller = createLyricsSyncController({
      now: () => now,
      requestFrame,
      cancelFrame,
      onChange: (pos) => changes.push(pos),
    });

    controller.setVisible(true);
    controller.setActive(true);
    controller.setLyrics(
      {
        schemaVersion: 1,
        syncKind: 'word_synced',
        lines: [
          {
            startMs: 1000,
            text: 'Hello orbit',
            words: [
              { startMs: 1000, endMs: 1500, text: 'Hello' },
              { startMs: 1500, endMs: 2200, text: 'orbit' },
            ],
          },
        ],
      },
      0,
    );

    controller.updatePlayback({
      state: 'playing',
      trackKey: 'track-1',
      decoderPositionMs: 1100,
      bufferedMs: 0,
      durationMs: 10_000,
      deviceDisconnected: false,
    });
    expect(controller.getPosition()).toEqual({ lineIndex: 0, wordIndex: 0 });
    expect(rafCallbacks.size).toBe(1);

    // Pause cancels rAF loop immediately.
    controller.updatePlayback({
      state: 'paused',
      trackKey: 'track-1',
      decoderPositionMs: 1100,
      bufferedMs: 0,
      durationMs: 10_000,
      deviceDisconnected: false,
    });
    expect(rafCallbacks.size).toBe(0);

    // Resume and hide cancels rAF loop.
    controller.updatePlayback({
      state: 'playing',
      trackKey: 'track-1',
      decoderPositionMs: 1600,
      bufferedMs: 0,
      durationMs: 10_000,
      deviceDisconnected: false,
    });
    expect(controller.getPosition()).toEqual({ lineIndex: 0, wordIndex: 1 });
    expect(rafCallbacks.size).toBe(1);

    controller.setVisible(false);
    expect(rafCallbacks.size).toBe(0);

    controller.setVisible(true);
    expect(rafCallbacks.size).toBe(1);

    // Offset shifts match timing deterministically (-700ms delays line start to 1700ms).
    now = 1000;
    controller.setLyrics(makeParsedSynced([{ startMs: 1000, text: 'Hello orbit' }]), -700);
    expect(controller.getPosition()).toEqual({ lineIndex: -1, wordIndex: -1 });

    controller.dispose();
    expect(rafCallbacks.size).toBe(0);
    expect(changes.length).toBeGreaterThan(0);
  });

  it('enforces in-memory validation parity and prevents load/mutation races and idle cancel churn', async () => {
    const base = createInMemoryServiceRegistry();
    setServices(base);

    // Non-persistable provider candidate is ignored instead of stored.
    const ignored = await base.lyrics.applyProviderCandidate(
      't-parity',
      makeCandidate({ status: 'provider_error', syncKind: 'none', rawText: null, parsed: null }),
      false,
    );
    expect(ignored.outcome).toBe('ignored_non_persistable');

    // Out-of-range offset, non-integer offset, oversized text, and invalid evidence are rejected.
    await expect(
      base.lyrics.saveLocal({
        trackId: 't-parity',
        status: 'confirmed_instrumental',
        syncKind: 'none',
        rawFormat: null,
        sourceKind: 'user_created',
        rawText: null,
        parsed: null,
        language: null,
        offsetMs: 0,
        userEdited: true,
        lockAutoOverwrite: true,
        statusDetail: null,
        lastCheckedAt: null,
      }),
    ).rejects.toThrow(/user_confirmed/i);

    await expect(base.lyrics.parseText('x'.repeat(1_048_577), 'txt')).rejects.toThrow(/1 MB/i);

    await base.lyrics.saveLocal({
      trackId: 't-parity',
      status: 'available',
      syncKind: 'plain',
      rawFormat: 'plain',
      sourceKind: 'user_created',
      rawText: 'Line one',
      parsed: { schemaVersion: 1, syncKind: 'plain', lines: [{ text: 'Line one', words: [] }] },
      language: null,
      offsetMs: 0,
      userEdited: true,
      lockAutoOverwrite: true,
      statusDetail: null,
      lastCheckedAt: null,
    });
    await expect(base.lyrics.setOffset('t-parity', 12.5)).rejects.toThrow(/integer/i);

    // cancelSearch while idle does not flip searchState to cancelled.
    useLyricsStore.getState().reset();
    await useLyricsStore.getState().cancelSearch();
    expect(useLyricsStore.getState().searchState).toBe('idle');

    // In-flight loadForTrack resolving after saveLocal cannot overwrite the saved record.
    const slowLoad = deferred<TrackLyricsRecord | null>();
    setServices({
      ...base,
      lyrics: {
        ...base.lyrics,
        getTrackLyrics: async () => slowLoad.promise,
      },
    });
    const loadPromise = useLyricsStore.getState().loadForTrack('t-race');
    await useLyricsStore.getState().saveLocal({
      trackId: 't-race',
      status: 'available',
      syncKind: 'plain',
      rawFormat: 'plain',
      sourceKind: 'user_created',
      rawText: 'FRESH SAVE',
      parsed: { schemaVersion: 1, syncKind: 'plain', lines: [{ text: 'FRESH SAVE', words: [] }] },
      language: null,
      offsetMs: 0,
      userEdited: true,
      lockAutoOverwrite: true,
      statusDetail: null,
      lastCheckedAt: null,
    });
    slowLoad.resolve(makePlainRecord('t-race', 'STALE LOAD'));
    await loadPromise;
    expect(useLyricsStore.getState().record?.rawText).toBe('FRESH SAVE');
  });
});
