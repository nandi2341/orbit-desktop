import type {
  ApplyProviderCandidateResult,
  EntityId,
  LocalLyricsResolution,
  LyricsLookupQuery,
  ParsedLyricsDocument,
  ProviderDescriptor,
  ProviderLyricsCandidate,
  ProviderRequestResult,
  TrackLyricsRecord,
  UpsertTrackLyricsInput,
} from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

/**
 * Typed Tauri IPC client for ORBIT Lyrics (local resolution, parsing, persistence, and providers).
 */
export interface LyricsClient {
  listProviders(): Promise<ProviderDescriptor[]>;
  getTrackLyrics(trackId: EntityId): Promise<TrackLyricsRecord | null>;
  parseText(rawText: string, extensionHint?: string | null): Promise<ParsedLyricsDocument>;
  resolveLocal(trackId: EntityId): Promise<LocalLyricsResolution>;
  saveLocal(input: UpsertTrackLyricsInput): Promise<TrackLyricsRecord>;
  setOffset(trackId: EntityId, offsetMs: number): Promise<TrackLyricsRecord>;
  setProtection(trackId: EntityId, lockAutoOverwrite: boolean): Promise<TrackLyricsRecord>;
  deleteLyrics(trackId: EntityId): Promise<boolean>;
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
    parseText: (rawText: string, extensionHint?: string | null) =>
      call<ParsedLyricsDocument>(invoker, 'lyrics_parse_text', {
        rawText,
        extensionHint: extensionHint ?? null,
      }),
    resolveLocal: (trackId: EntityId) =>
      call<LocalLyricsResolution>(invoker, 'lyrics_resolve_local', { trackId }),
    saveLocal: (input: UpsertTrackLyricsInput) =>
      call<TrackLyricsRecord>(invoker, 'lyrics_save_local', { input }),
    setOffset: (trackId: EntityId, offsetMs: number) =>
      call<TrackLyricsRecord>(invoker, 'lyrics_set_offset', { trackId, offsetMs }),
    setProtection: (trackId: EntityId, lockAutoOverwrite: boolean) =>
      call<TrackLyricsRecord>(invoker, 'lyrics_set_protection', { trackId, lockAutoOverwrite }),
    deleteLyrics: (trackId: EntityId) =>
      call<boolean>(invoker, 'lyrics_delete', { trackId }),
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
