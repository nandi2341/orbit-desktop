export type LyricsFormat = 'plain' | 'lrc' | 'enhanced_lrc' | 'ttml';
export type LyricsSyncKind = 'none' | 'plain' | 'line_synced' | 'word_synced';
export type LyricsSourceKind =
  | 'user_created'
  | 'clipboard_paste'
  | 'file_import'
  | 'embedded'
  | 'sidecar'
  | 'online_provider';
export type LyricsInstrumentalEvidence = 'user_confirmed' | 'provider_flag';
export type LyricsStatus =
  | 'available'
  | 'confirmed_instrumental'
  | 'provider_instrumental'
  | 'unavailable'
  | 'provider_error'
  | 'unsupported_format';

export type ProviderAvailability = 'ready' | 'deferred' | 'unsupported';
export type MatchConfidence = 'strong' | 'medium' | 'weak';
export type ProviderErrorKind =
  | 'timeout'
  | 'network'
  | 'server_error'
  | 'invalid_response'
  | 'unsupported_content_type'
  | 'security_rejected'
  | 'response_too_large'
  | 'unsupported_format';

/** Normalized word- or syllable-level timing span inside a parsed lyrics line. */
export interface ParsedLyricsWord {
  startMs: number;
  endMs?: number;
  text: string;
}

/** Normalized line entry matching Rust `ParsedLyricsLine` (`parsed_json`). */
export interface ParsedLyricsLine {
  startMs?: number;
  endMs?: number;
  text: string;
  words?: ParsedLyricsWord[];
}

/** Format-independent parsed lyrics payload matching Rust `ParsedLyrics`. */
export interface ParsedLyrics {
  schemaVersion: number;
  syncKind: LyricsSyncKind;
  language?: string;
  lines: ParsedLyricsLine[];
}

export interface LyricsProvenance {
  providerId: string | null;
  providerName: string | null;
  providerTrackRef: string | null;
  sourceRef: string | null;
  attribution: string | null;
  instrumentalEvidence: LyricsInstrumentalEvidence | null;
}

export interface TrackLyricsRecord {
  trackId: string;
  status: LyricsStatus;
  syncKind: LyricsSyncKind;
  rawFormat: LyricsFormat | null;
  sourceKind: LyricsSourceKind;
  rawText: string | null;
  parsed: ParsedLyrics | null;
  language: string | null;
  offsetMs: number;
  userEdited: boolean;
  lockAutoOverwrite: boolean;
  editedAt: string | null;
  provenance: LyricsProvenance;
  statusDetail: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderDescriptor {
  id: string;
  displayName: string;
  availability: ProviderAvailability;
  reason: string | null;
  attributionRequired: boolean;
  homepageUrl: string | null;
}

export interface LyricsLookupQuery {
  trackId: string;
  title: string;
  artist: string;
  album?: string | null;
  durationMs?: number | null;
  freeTextQuery?: string | null;
}

export interface ProviderLyricsCandidate {
  providerId: string;
  providerName: string;
  providerTrackRef: string;
  sourceUrl: string | null;
  attribution: string | null;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  status: LyricsStatus;
  syncKind: LyricsSyncKind;
  rawFormat: LyricsFormat | null;
  rawText: string | null;
  parsed: ParsedLyrics | null;
  language: string | null;
  instrumentalEvidence: LyricsInstrumentalEvidence | null;
  matchConfidence: MatchConfidence;
  matchScore: number;
  warnings: string[];
}

export type ProviderFetchOutcome =
  | { kind: 'found'; candidate: ProviderLyricsCandidate }
  | { kind: 'candidates'; candidates: ProviderLyricsCandidate[] }
  | { kind: 'not_found' }
  | { kind: 'cancelled' }
  | { kind: 'rate_limited'; retryAfterSecs: number | null; message: string }
  | { kind: 'error'; errorKind: ProviderErrorKind; message: string };

export interface ProviderRequestResult {
  requestId: number;
  trackId: string;
  providerId: string;
  outcome: ProviderFetchOutcome;
}

export interface ApplyProviderCandidateResult {
  outcome:
    | 'saved'
    | 'unchanged'
    | 'skipped_protected'
    | 'skipped_local_precedence'
    | 'ignored_non_persistable';
  record: TrackLyricsRecord | null;
}

export interface LyricsMetadata {
  title: string | null;
  artist: string | null;
  album: string | null;
  by: string | null;
  creatorTool: string | null;
  creatorVersion: string | null;
  lengthMs: number | null;
  offsetMs: number;
  language: string | null;
}

export interface ParsedLyricsDocument {
  format: LyricsFormat;
  syncKind: LyricsSyncKind;
  parsed: ParsedLyrics;
  metadata: LyricsMetadata;
  warnings: string[];
}

export interface LocalLyricsResolution {
  trackId: string;
  status: LyricsStatus;
  syncKind: LyricsSyncKind;
  rawFormat: LyricsFormat | null;
  sourceKind: LyricsSourceKind;
  sourceRef: string | null;
  rawText: string | null;
  parsed: ParsedLyrics | null;
  metadata: LyricsMetadata;
  warnings: string[];
  statusDetail: string | null;
}

export interface UpsertTrackLyricsInput {
  trackId: string;
  status: LyricsStatus;
  syncKind: LyricsSyncKind;
  rawFormat: LyricsFormat | null;
  sourceKind: LyricsSourceKind;
  rawText: string | null;
  parsed: ParsedLyrics | null;
  language: string | null;
  offsetMs?: number;
  userEdited?: boolean;
  lockAutoOverwrite?: boolean;
  provenance?: LyricsProvenance;
  statusDetail: string | null;
  lastCheckedAt: string | null;
}
