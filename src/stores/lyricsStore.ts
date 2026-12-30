import { create } from 'zustand';
import { getServices, isRepositoryError } from '../services/index.ts';
import { clampLyricsOffsetMs } from '../services/lyricsSync.ts';
import type {
  ApplyProviderCandidateResult,
  EntityId,
  LocalLyricsResolution,
  LyricsLookupQuery,
  ParsedLyricsDocument,
  ProviderDescriptor,
  ProviderLyricsCandidate,
  TrackLyricsRecord,
  UpsertTrackLyricsInput,
} from '../types/index.ts';

export type LyricsLoadState = 'idle' | 'loading' | 'ready' | 'error';
export type LyricsSearchState =
  | 'idle'
  | 'searching'
  | 'found'
  | 'not_found'
  | 'rate_limited'
  | 'error'
  | 'cancelled';

function errorMessage(err: unknown, fallback: string): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

let loadSeq = 0;
let searchSeq = 0;

export interface LyricsState {
  activeTrackId: EntityId | null;
  record: TrackLyricsRecord | null;
  localResolution: LocalLyricsResolution | null;
  loadState: LyricsLoadState;
  error: string | null;
  notice: string | null;
  saving: boolean;

  providers: ProviderDescriptor[];
  searchState: LyricsSearchState;
  searchRequestId: number | null;
  searchResults: ProviderLyricsCandidate[];
  searchError: string | null;
  retryAfterSecs: number | null;

  loadProviders: () => Promise<void>;
  loadForTrack: (trackId: EntityId | null, options?: { refreshLocal?: boolean }) => Promise<void>;
  parseDraft: (rawText: string, extensionHint?: string | null) => Promise<ParsedLyricsDocument>;
  saveLocal: (input: UpsertTrackLyricsInput) => Promise<TrackLyricsRecord | null>;
  setOffset: (trackId: EntityId, offsetMs: number) => Promise<TrackLyricsRecord | null>;
  setProtection: (trackId: EntityId, lockAutoOverwrite: boolean) => Promise<TrackLyricsRecord | null>;
  deleteLyrics: (trackId: EntityId) => Promise<boolean>;
  confirmInstrumental: (trackId: EntityId) => Promise<TrackLyricsRecord | null>;

  searchOnline: (query: LyricsLookupQuery, providerId?: string) => Promise<void>;
  exactLookupOnline: (query: LyricsLookupQuery, providerId?: string) => Promise<void>;
  cancelSearch: () => Promise<void>;
  applyCandidate: (
    trackId: EntityId,
    candidate: ProviderLyricsCandidate,
    replaceProtected?: boolean,
  ) => Promise<ApplyProviderCandidateResult | null>;

  clearSearch: () => void;
  clearError: () => void;
  clearNotice: () => void;
  reset: () => void;
}

export const useLyricsStore = create<LyricsState>((set, get) => ({
  activeTrackId: null,
  record: null,
  localResolution: null,
  loadState: 'idle',
  error: null,
  notice: null,
  saving: false,

  providers: [],
  searchState: 'idle',
  searchRequestId: null,
  searchResults: [],
  searchError: null,
  retryAfterSecs: null,

  loadProviders: async () => {
    try {
      const providers = await getServices().lyrics.listProviders();
      set({ providers });
    } catch {
      // Leave provider list empty; UI handles missing provider metadata gracefully.
    }
  },

  loadForTrack: async (trackId, options = {}) => {
    const prevTrackId = get().activeTrackId;
    if (prevTrackId && prevTrackId !== trackId) {
      // Cancel any pending provider request belonging to the previous track immediately.
      searchSeq += 1;
      void getServices().lyrics.cancelForTrack(prevTrackId).catch(() => {});
    }

    if (!trackId) {
      loadSeq += 1;
      set({
        activeTrackId: null,
        record: null,
        localResolution: null,
        loadState: 'idle',
        error: null,
        searchState: 'idle',
        searchRequestId: null,
        searchResults: [],
        searchError: null,
        retryAfterSecs: null,
      });
      return;
    }

    const reqId = ++loadSeq;
    const switchedTrack = prevTrackId !== trackId;

    set((s) => ({
      activeTrackId: trackId,
      record: switchedTrack ? null : s.record,
      localResolution: switchedTrack ? null : s.localResolution,
      loadState: 'loading',
      error: null,
      ...(switchedTrack
        ? {
            searchState: 'idle' as const,
            searchRequestId: null,
            searchResults: [],
            searchError: null,
            retryAfterSecs: null,
          }
        : {}),
    }));

    try {
      const client = getServices().lyrics;
      const persisted = await client.getTrackLyrics(trackId);
      if (reqId !== loadSeq) return;

      let localRes: LocalLyricsResolution | null = null;
      if (!persisted || options.refreshLocal) {
        localRes = await client.resolveLocal(trackId);
        if (reqId !== loadSeq) return;
      }

      set({
        activeTrackId: trackId,
        record: persisted,
        localResolution: localRes,
        loadState: 'ready',
      });
    } catch (err) {
      if (reqId !== loadSeq) return;
      set({
        loadState: 'error',
        error: errorMessage(err, 'Could not load lyrics for this track.'),
      });
    }
  },

  parseDraft: async (rawText, extensionHint) => {
    return getServices().lyrics.parseText(rawText, extensionHint ?? null);
  },

  saveLocal: async (input) => {
    set({ saving: true, error: null, notice: null });
    try {
      const saved = await getServices().lyrics.saveLocal(input);
      if (get().activeTrackId === input.trackId) {
        loadSeq += 1;
        set({
          record: saved,
          localResolution: null,
          loadState: 'ready',
          saving: false,
          notice: 'Lyrics saved to ORBIT database.',
        });
      } else {
        set({ saving: false });
      }
      return saved;
    } catch (err) {
      set({
        saving: false,
        error: errorMessage(err, 'Could not save lyrics changes.'),
      });
      return null;
    }
  },

  setOffset: async (trackId, offsetMs) => {
    const clamped = clampLyricsOffsetMs(offsetMs);
    set({ error: null });
    try {
      const updated = await getServices().lyrics.setOffset(trackId, clamped);
      if (get().activeTrackId === trackId) {
        loadSeq += 1;
        set({ record: updated });
      }
      return updated;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not update lyrics timing offset.') });
      return null;
    }
  },

  setProtection: async (trackId, lockAutoOverwrite) => {
    set({ error: null });
    try {
      const updated = await getServices().lyrics.setProtection(trackId, lockAutoOverwrite);
      if (get().activeTrackId === trackId) {
        loadSeq += 1;
        set({
          record: updated,
          notice: lockAutoOverwrite
            ? 'Auto-overwrite protection enabled.'
            : 'Auto-overwrite protection disabled.',
        });
      }
      return updated;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not update overwrite protection.') });
      return null;
    }
  },

  deleteLyrics: async (trackId) => {
    set({ error: null, notice: null });
    try {
      const removed = await getServices().lyrics.deleteLyrics(trackId);
      if (removed && get().activeTrackId === trackId) {
        loadSeq += 1;
        set({
          record: null,
          localResolution: null,
          notice: 'Saved lyrics removed from ORBIT database.',
        });
      }
      return removed;
    } catch (err) {
      set({ error: errorMessage(err, 'Could not delete saved lyrics.') });
      return false;
    }
  },

  confirmInstrumental: async (trackId) => {
    return get().saveLocal({
      trackId,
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
      provenance: {
        providerId: null,
        providerName: null,
        providerTrackRef: null,
        sourceRef: null,
        attribution: null,
        instrumentalEvidence: 'user_confirmed',
      },
      statusDetail: 'Confirmed as instrumental by user.',
      lastCheckedAt: null,
    });
  },

  searchOnline: async (query, providerId) => {
    if (get().activeTrackId !== query.trackId) return;
    const reqSeq = ++searchSeq;
    set({
      searchState: 'searching',
      searchRequestId: null,
      searchResults: [],
      searchError: null,
      retryAfterSecs: null,
    });

    try {
      const res = await getServices().lyrics.search(query, providerId);
      if (reqSeq !== searchSeq || get().activeTrackId !== query.trackId) {
        // Stale response after track switch or newer search; discard silently.
        return;
      }
      applyProviderOutcome(res, set);
    } catch (err) {
      if (reqSeq !== searchSeq || get().activeTrackId !== query.trackId) return;
      set({
        searchState: 'error',
        searchRequestId: null,
        searchError: errorMessage(err, 'Online lyrics search failed.'),
      });
    }
  },

  exactLookupOnline: async (query, providerId) => {
    if (get().activeTrackId !== query.trackId) return;
    const reqSeq = ++searchSeq;
    set({
      searchState: 'searching',
      searchRequestId: null,
      searchResults: [],
      searchError: null,
      retryAfterSecs: null,
    });

    try {
      const res = await getServices().lyrics.getExact(query, providerId);
      if (reqSeq !== searchSeq || get().activeTrackId !== query.trackId) {
        return;
      }
      applyProviderOutcome(res, set);
    } catch (err) {
      if (reqSeq !== searchSeq || get().activeTrackId !== query.trackId) return;
      set({
        searchState: 'error',
        searchRequestId: null,
        searchError: errorMessage(err, 'Online lyrics lookup failed.'),
      });
    }
  },

  cancelSearch: async () => {
    const activeId = get().searchRequestId;
    const trackId = get().activeTrackId;
    const wasSearching = get().searchState === 'searching';
    searchSeq += 1;
    if (wasSearching) {
      set({
        searchState: 'cancelled',
        searchRequestId: null,
        searchError: null,
        retryAfterSecs: null,
      });
    }
    try {
      if (activeId !== null) {
        await getServices().lyrics.cancelRequest(activeId);
      } else if (trackId) {
        await getServices().lyrics.cancelForTrack(trackId);
      }
    } catch {
      // Cancellation is best-effort after local state has already invalidated stale responses.
    }
  },

  applyCandidate: async (trackId, candidate, replaceProtected = false) => {
    set({ saving: true, error: null, notice: null });
    try {
      const result = await getServices().lyrics.applyProviderCandidate(
        trackId,
        candidate,
        replaceProtected,
      );
      if (get().activeTrackId === trackId) {
        if (result.outcome === 'saved' && result.record) {
          loadSeq += 1;
          set({
            record: result.record,
            localResolution: null,
            loadState: 'ready',
            saving: false,
            notice: `Applied lyrics from ${candidate.providerName}.`,
          });
        } else if (result.outcome === 'unchanged' && result.record) {
          set({
            record: result.record,
            saving: false,
            notice: 'These lyrics are already saved.',
          });
        } else if (result.outcome === 'skipped_protected') {
          set({
            saving: false,
            notice: 'Existing lyrics are protected. Confirm replacement to overwrite them.',
          });
        } else if (result.outcome === 'skipped_local_precedence') {
          set({
            saving: false,
            notice: 'Existing local lyrics kept. Confirm replacement to use the online result.',
          });
        } else {
          set({
            saving: false,
            error: 'Selected result could not be saved.',
          });
        }
      } else {
        set({ saving: false });
      }
      return result;
    } catch (err) {
      set({
        saving: false,
        error: errorMessage(err, 'Could not apply selected provider result.'),
      });
      return null;
    }
  },

  clearSearch: () => {
    searchSeq += 1;
    set({
      searchState: 'idle',
      searchRequestId: null,
      searchResults: [],
      searchError: null,
      retryAfterSecs: null,
    });
  },

  clearError: () => set({ error: null }),
  clearNotice: () => set({ notice: null }),

  reset: () => {
    loadSeq += 1;
    searchSeq += 1;
    set({
      activeTrackId: null,
      record: null,
      localResolution: null,
      loadState: 'idle',
      error: null,
      notice: null,
      saving: false,
      providers: [],
      searchState: 'idle',
      searchRequestId: null,
      searchResults: [],
      searchError: null,
      retryAfterSecs: null,
    });
  },
}));

function applyProviderOutcome(
  res: {
    requestId: number;
    outcome:
      | { kind: 'found'; candidate: ProviderLyricsCandidate }
      | { kind: 'candidates'; candidates: ProviderLyricsCandidate[] }
      | { kind: 'not_found' }
      | { kind: 'cancelled' }
      | { kind: 'rate_limited'; retryAfterSecs: number | null; message: string }
      | { kind: 'error'; errorKind: string; message: string };
  },
  set: (partial: Partial<LyricsState>) => void,
): void {
  const { outcome, requestId } = res;
  switch (outcome.kind) {
    case 'found':
      set({
        searchState: 'found',
        searchRequestId: requestId,
        searchResults: [outcome.candidate],
        searchError: null,
        retryAfterSecs: null,
      });
      break;
    case 'candidates':
      set({
        searchState: outcome.candidates.length > 0 ? 'found' : 'not_found',
        searchRequestId: requestId,
        searchResults: outcome.candidates,
        searchError: null,
        retryAfterSecs: null,
      });
      break;
    case 'not_found':
      set({
        searchState: 'not_found',
        searchRequestId: requestId,
        searchResults: [],
        searchError: null,
        retryAfterSecs: null,
      });
      break;
    case 'cancelled':
      set({
        searchState: 'cancelled',
        searchRequestId: null,
        searchError: null,
        retryAfterSecs: null,
      });
      break;
    case 'rate_limited':
      set({
        searchState: 'rate_limited',
        searchRequestId: requestId,
        searchResults: [],
        searchError: outcome.message,
        retryAfterSecs: outcome.retryAfterSecs,
      });
      break;
    case 'error':
      set({
        searchState: 'error',
        searchRequestId: requestId,
        searchResults: [],
        searchError: outcome.message,
        retryAfterSecs: null,
      });
      break;
  }
}
