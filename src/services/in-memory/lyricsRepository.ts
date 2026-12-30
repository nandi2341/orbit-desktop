import type {
  ApplyProviderCandidateResult,
  EntityId,
  LocalLyricsResolution,
  LyricsFormat,
  LyricsLookupQuery,
  LyricsMetadata,
  LyricsSyncKind,
  ParsedLyricsDocument,
  ParsedLyricsLine,
  ProviderDescriptor,
  ProviderLyricsCandidate,
  ProviderRequestResult,
  TrackLyricsRecord,
  UpsertTrackLyricsInput,
} from '../../types/index.ts';
import { notFoundError, validationError } from '../errors.ts';
import type { LyricsClient } from '../lyricsClient.ts';
import { MAX_LYRICS_OFFSET_MS, MIN_LYRICS_OFFSET_MS } from '../lyricsSync.ts';
import { defaultClock, type Clock } from './helpers.ts';

const MAX_RAW_LYRICS_BYTES = 1_048_576;

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function validateInMemoryInput(input: UpsertTrackLyricsInput): void {
  if (!input.trackId.trim()) {
    throw validationError('MusicTrackLyrics', 'trackId', 'Track ID is required.');
  }
  if (input.status === 'provider_error') {
    throw validationError(
      'MusicTrackLyrics',
      'status',
      'Transient provider errors cannot be saved.',
    );
  }
  const offset = input.offsetMs ?? 0;
  if (!Number.isInteger(offset) || offset < MIN_LYRICS_OFFSET_MS || offset > MAX_LYRICS_OFFSET_MS) {
    throw validationError(
      'MusicTrackLyrics',
      'offsetMs',
      'Lyrics offset must be an integer between -60000 and 60000 milliseconds.',
    );
  }
  if (input.rawText !== null && utf8ByteLength(input.rawText) > MAX_RAW_LYRICS_BYTES) {
    throw validationError(
      'MusicTrackLyrics',
      'rawText',
      'Lyrics content exceeds the 1 MB safety limit.',
    );
  }
  const evidence = input.provenance?.instrumentalEvidence ?? null;
  if (input.status === 'available') {
    if (input.syncKind === 'none') {
      throw validationError(
        'MusicTrackLyrics',
        'syncKind',
        'Available lyrics must specify plain, line_synced, or word_synced.',
      );
    }
    if (evidence !== null) {
      throw validationError(
        'MusicTrackLyrics',
        'instrumentalEvidence',
        'Available lyrics must not carry instrumental evidence.',
      );
    }
  } else if (input.status === 'confirmed_instrumental') {
    if (input.syncKind !== 'none' || evidence !== 'user_confirmed') {
      throw validationError(
        'MusicTrackLyrics',
        'instrumentalEvidence',
        'Confirmed instrumental requires syncKind none and user_confirmed evidence.',
      );
    }
  } else if (input.status === 'provider_instrumental') {
    if (input.syncKind !== 'none' || evidence !== 'provider_flag') {
      throw validationError(
        'MusicTrackLyrics',
        'instrumentalEvidence',
        'Provider instrumental requires syncKind none and provider_flag evidence.',
      );
    }
  } else if (input.syncKind !== 'none' || evidence !== null) {
    throw validationError(
      'MusicTrackLyrics',
      'instrumentalEvidence',
      'Unavailable or unsupported lyrics must not carry sync timing or instrumental evidence.',
    );
  }
}

function emptyMeta(): LyricsMetadata {
  return {
    title: null,
    artist: null,
    album: null,
    by: null,
    creatorTool: null,
    creatorVersion: null,
    lengthMs: null,
    offsetMs: 0,
    language: null,
  };
}

function parsePreviewInMemory(
  rawText: string,
  extensionHint?: string | null,
): ParsedLyricsDocument {
  if (!rawText || rawText.trim().length === 0) {
    throw validationError('MusicTrackLyrics', 'rawText', 'Lyrics content is empty.');
  }
  if (utf8ByteLength(rawText) > MAX_RAW_LYRICS_BYTES) {
    throw validationError(
      'MusicTrackLyrics',
      'rawText',
      'Lyrics content exceeds the 1 MB safety limit.',
    );
  }
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const ext = extensionHint?.replace(/^\./, '').toLowerCase();
  if (ext && ext !== 'lrc' && ext !== 'ttml' && ext !== 'txt') {
    throw validationError(
      'MusicTrackLyrics',
      'extension',
      `Unsupported lyrics file extension ".${ext}" (use .lrc, .ttml, or .txt).`,
    );
  }

  const lrcRe = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\](.*)$/;
  const lines: ParsedLyricsLine[] = [];
  let hasTimed = false;
  let format: LyricsFormat = ext === 'ttml' ? 'ttml' : 'plain';
  let syncKind: LyricsSyncKind = 'plain';

  for (const row of normalized.split('\n')) {
    const trimmed = row.trim();
    const match = trimmed.match(lrcRe);
    if (match) {
      hasTimed = true;
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '';
      const ms =
        fracRaw.length === 1
          ? Number(fracRaw) * 100
          : fracRaw.length === 2
            ? Number(fracRaw) * 10
            : fracRaw.length === 3
              ? Number(fracRaw)
              : 0;
      const startMs = mins * 60_000 + secs * 1000 + ms;
      lines.push({ startMs, text: match[4].trim() });
    } else if (!trimmed.startsWith('[')) {
      lines.push({ text: row.trimEnd() });
    }
  }

  if (hasTimed) {
    format = 'lrc';
    syncKind = 'line_synced';
  }

  return {
    format,
    syncKind,
    parsed: {
      schemaVersion: 1,
      syncKind,
      lines: hasTimed ? lines.filter((l) => l.startMs !== undefined) : lines,
    },
    metadata: emptyMeta(),
    warnings: [],
  };
}

/**
 * In-memory `LyricsClient` for browser preview and deterministic Vitest runs.
 * Mirrors backend provider catalog, overwrite protection, and validation invariants.
 */
export function createInMemoryLyricsClient(clock: Clock = defaultClock): LyricsClient {
  const store = new Map<EntityId, TrackLyricsRecord>();
  const activeTokens = new Map<number, { trackId: string; cancelled: boolean }>();
  let nextRequestId = 1;

  const providers: ProviderDescriptor[] = [
    {
      id: 'lrclib',
      displayName: 'LRCLIB',
      availability: 'ready',
      reason: null,
      attributionRequired: false,
      homepageUrl: 'https://lrclib.net',
    },
    {
      id: 'lrc_red',
      displayName: 'LRC.red',
      availability: 'deferred',
      reason: 'Deferred pending official API documentation verification.',
      attributionRequired: true,
      homepageUrl: 'https://lrc.red',
    },
    {
      id: 'spotify',
      displayName: 'Spotify',
      availability: 'unsupported',
      reason: 'Official Spotify Web API exposes no lyrics endpoint.',
      attributionRequired: false,
      homepageUrl: 'https://developer.spotify.com',
    },
  ];

  function buildRecord(input: UpsertTrackLyricsInput): TrackLyricsRecord {
    const now = clock();
    const existing = store.get(input.trackId);
    const userEdited = Boolean(input.userEdited);
    const lockAutoOverwrite = Boolean(input.lockAutoOverwrite) || userEdited;
    return {
      trackId: input.trackId,
      status: input.status,
      syncKind: input.syncKind,
      rawFormat: input.rawFormat,
      sourceKind: input.sourceKind,
      rawText: input.rawText,
      parsed: input.parsed,
      language: input.language,
      offsetMs: input.offsetMs ?? 0,
      userEdited,
      lockAutoOverwrite,
      editedAt: userEdited ? now : null,
      provenance: input.provenance ?? {
        providerId: null,
        providerName: null,
        providerTrackRef: null,
        sourceRef: null,
        attribution: null,
        instrumentalEvidence: null,
      },
      statusDetail: input.statusDetail,
      lastCheckedAt: input.lastCheckedAt,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  }

  return {
    listProviders: async () => providers.map((p) => ({ ...p })),
    getTrackLyrics: async (trackId) => store.get(trackId) ?? null,
    parseText: async (rawText, extensionHint) => parsePreviewInMemory(rawText, extensionHint),
    resolveLocal: async (trackId): Promise<LocalLyricsResolution> => ({
      trackId,
      status: 'unavailable',
      syncKind: 'none',
      rawFormat: null,
      sourceKind: 'embedded',
      sourceRef: null,
      rawText: null,
      parsed: null,
      metadata: emptyMeta(),
      warnings: [],
      statusDetail: 'No local sidecar or embedded lyrics found in in-memory preview.',
    }),
    saveLocal: async (input) => {
      validateInMemoryInput(input);
      const record = buildRecord(input);
      store.set(input.trackId.trim(), record);
      return record;
    },
    setOffset: async (trackId, offsetMs) => {
      const trimmed = trackId.trim();
      if (!trimmed) {
        throw validationError('MusicTrackLyrics', 'trackId', 'Track ID is required.');
      }
      if (
        !Number.isInteger(offsetMs) ||
        offsetMs < MIN_LYRICS_OFFSET_MS ||
        offsetMs > MAX_LYRICS_OFFSET_MS
      ) {
        throw validationError(
          'MusicTrackLyrics',
          'offsetMs',
          'Lyrics offset must be an integer between -60000 and 60000 milliseconds.',
        );
      }
      const existing = store.get(trimmed);
      if (!existing) throw notFoundError('MusicTrackLyrics', trimmed);
      const updated = { ...existing, offsetMs, updatedAt: clock() };
      store.set(trimmed, updated);
      return updated;
    },
    setProtection: async (trackId, lockAutoOverwrite) => {
      const existing = store.get(trackId);
      if (!existing) throw notFoundError('MusicTrackLyrics', trackId);
      const updated = { ...existing, lockAutoOverwrite, updatedAt: clock() };
      store.set(trackId, updated);
      return updated;
    },
    deleteLyrics: async (trackId) => store.delete(trackId),
    getExact: async (query: LyricsLookupQuery, providerId = 'lrclib'): Promise<ProviderRequestResult> => {
      const requestId = nextRequestId++;
      activeTokens.set(requestId, { trackId: query.trackId, cancelled: false });
      activeTokens.delete(requestId);
      return {
        requestId,
        trackId: query.trackId,
        providerId,
        outcome: { kind: 'not_found' },
      };
    },
    search: async (query: LyricsLookupQuery, providerId = 'lrclib'): Promise<ProviderRequestResult> => {
      const requestId = nextRequestId++;
      activeTokens.set(requestId, { trackId: query.trackId, cancelled: false });
      activeTokens.delete(requestId);
      return {
        requestId,
        trackId: query.trackId,
        providerId,
        outcome: { kind: 'not_found' },
      };
    },
    getById: async (_recordId, context, providerId = 'lrclib'): Promise<ProviderRequestResult> => ({
      requestId: nextRequestId++,
      trackId: context.trackId,
      providerId,
      outcome: { kind: 'not_found' },
    }),
    cancelRequest: async (requestId) => {
      const entry = activeTokens.get(requestId);
      if (!entry) return false;
      entry.cancelled = true;
      activeTokens.delete(requestId);
      return true;
    },
    cancelForTrack: async (trackId) => {
      let cancelled = false;
      for (const [id, entry] of activeTokens.entries()) {
        if (entry.trackId === trackId) {
          entry.cancelled = true;
          activeTokens.delete(id);
          cancelled = true;
        }
      }
      return cancelled;
    },
    applyProviderCandidate: async (
      trackId,
      candidate: ProviderLyricsCandidate,
      replaceProtected = false,
    ): Promise<ApplyProviderCandidateResult> => {
      if (
        candidate.status === 'provider_error' ||
        candidate.status === 'unavailable' ||
        candidate.status === 'unsupported_format'
      ) {
        return { outcome: 'ignored_non_persistable', record: null };
      }
      const trimmed = trackId.trim();
      const existing = store.get(trimmed);
      if (existing) {
        if (!replaceProtected) {
          if (existing.userEdited || existing.lockAutoOverwrite) {
            return { outcome: 'skipped_protected', record: existing };
          }
          if (existing.sourceKind !== 'online_provider' && existing.status === 'available') {
            return { outcome: 'skipped_local_precedence', record: existing };
          }
        }
        if (
          existing.sourceKind === 'online_provider' &&
          existing.status === candidate.status &&
          existing.rawText === candidate.rawText &&
          existing.provenance.providerId === candidate.providerId &&
          existing.provenance.providerTrackRef === candidate.providerTrackRef &&
          existing.provenance.instrumentalEvidence === candidate.instrumentalEvidence
        ) {
          return { outcome: 'unchanged', record: existing };
        }
      }
      const saved = buildRecord({
        trackId: trimmed,
        status: candidate.status,
        syncKind: candidate.syncKind,
        rawFormat: candidate.rawFormat,
        sourceKind: 'online_provider',
        rawText: candidate.rawText,
        parsed: candidate.parsed,
        language: candidate.language,
        offsetMs: 0,
        userEdited: false,
        lockAutoOverwrite: false,
        provenance: {
          providerId: candidate.providerId,
          providerName: candidate.providerName,
          providerTrackRef: candidate.providerTrackRef,
          sourceRef: candidate.sourceUrl,
          attribution: candidate.attribution,
          instrumentalEvidence: candidate.instrumentalEvidence,
        },
        statusDetail: candidate.warnings.length > 0 ? candidate.warnings.join(' | ') : null,
        lastCheckedAt: clock(),
      });
      store.set(trackId, saved);
      return { outcome: 'saved', record: saved };
    },
  };
}
