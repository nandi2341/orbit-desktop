import type {
  ApplyProviderCandidateResult,
  EntityId,
  LyricsLookupQuery,
  ProviderDescriptor,
  ProviderLyricsCandidate,
  ProviderRequestResult,
  TrackLyricsRecord,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

/**
 * Typed Tauri IPC client for M.7.4 manual/opt-in online lyrics providers.
 * UI/editor consumption is deferred to M.7.5.
 */
export interface LyricsClient {
  listProviders(): Promise<ProviderDescriptor[]>;
  getTrackLyrics(trackId: EntityId): Promise<TrackLyricsRecord | null>;
  getExact(query: LyricsLookupQuery, providerId?: string): Promise<ProviderRequestResult>;
  search(query: LyricsLookupQuery, providerId?: string): Promise<ProviderRequestResult>;
  getById(
    recordId: string,
    context: LyricsLookupQuery,
    providerId?: string,
  ): Promise<ProviderRequestResult>;
  cancelRequest(requestId: number): Promise<boolean>;
  cancelForTrack(trackId: EntityId): Promise<boolean>;
  applyProviderCandidate(
    trackId: EntityId,
    candidate: ProviderLyricsCandidate,
    replaceProtected?: boolean,
  ): Promise<ApplyProviderCandidateResult>;
}

async function call<T>(
  invoker: IpcInvoker,
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function createLyricsClient(invoker: IpcInvoker = createTauriInvoker()): LyricsClient {
  return {
    listProviders: () => call<ProviderDescriptor[]>(invoker, 'lyrics_list_providers'),
    getTrackLyrics: (trackId: EntityId) =>
      call<TrackLyricsRecord | null>(invoker, 'lyrics_get_track', { trackId }),
    getExact: (query: LyricsLookupQuery, providerId?: string) =>
      call<ProviderRequestResult>(invoker, 'lyrics_provider_get_exact', {
        providerId: providerId ?? null,
        query,
      }),
    search: (query: LyricsLookupQuery, providerId?: string) =>
      call<ProviderRequestResult>(invoker, 'lyrics_provider_search', {
        providerId: providerId ?? null,
        query,
      }),
    getById: (recordId: string, context: LyricsLookupQuery, providerId?: string) =>
      call<ProviderRequestResult>(invoker, 'lyrics_provider_get_by_id', {
        providerId: providerId ?? null,
        recordId,
        context,
      }),
    cancelRequest: (requestId: number) =>
      call<boolean>(invoker, 'lyrics_provider_cancel', { requestId }),
    cancelForTrack: (trackId: EntityId) =>
      call<boolean>(invoker, 'lyrics_provider_cancel_track', { trackId }),
    applyProviderCandidate: (
      trackId: EntityId,
      candidate: ProviderLyricsCandidate,
      replaceProtected = false,
    ) =>
      call<ApplyProviderCandidateResult>(invoker, 'lyrics_apply_provider_candidate', {
        trackId,
        candidate,
        replaceProtected,
      }),
  };
}
