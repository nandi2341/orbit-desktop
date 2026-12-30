import type {
  AudioPlaybackState,
  ParsedLyrics,
  ParsedLyricsLine,
  ParsedLyricsWord,
} from '../types/index.ts';

export const MIN_LYRICS_OFFSET_MS = -60_000;
export const MAX_LYRICS_OFFSET_MS = 60_000;
/**
 * Upper bound for monotonic extrapolation between backend snapshots (~6 ticks at 4 Hz).
 * Prevents runaway lyric progression if backend events stall or disconnect.
 */
export const DEFAULT_MAX_EXTRAPOLATION_MS = 1_500;

export interface AudiblePositionInput {
  decoderPositionMs: number;
  bufferedMs?: number | null;
  knownOutputLatencyMs?: number | null;
  durationMs?: number | null;
}

export interface TimedLineEntry {
  readonly lineIndex: number;
  readonly startMs: number;
  readonly endMs: number | null;
}

export interface LyricsSyncIndex {
  readonly parsed: ParsedLyrics;
  readonly timedLines: readonly TimedLineEntry[];
  readonly hasUsableTiming: boolean;
  readonly hasWordTiming: boolean;
}

export interface ActiveLyricsPosition {
  readonly lineIndex: number;
  readonly wordIndex: number;
}

export interface LyricsAnchorSnapshot {
  readonly state: AudioPlaybackState;
  readonly trackKey: string | null;
  readonly decoderPositionMs: number;
  readonly bufferedMs?: number | null;
  readonly knownOutputLatencyMs?: number | null;
  readonly durationMs?: number | null;
  readonly deviceDisconnected?: boolean;
}

export interface LyricsClockSample {
  readonly audiblePositionMs: number;
  readonly extrapolated: boolean;
  readonly capped: boolean;
}

export interface LyricsSyncControllerOptions {
  /** Monotonic clock function (defaults to `performance.now`, never `Date.now`). */
  now?: () => number;
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (handle: number) => void;
  maxExtrapolationMs?: number;
  onChange?: (position: ActiveLyricsPosition) => void;
}

function finiteNonNegative(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function clampToDuration(positionMs: number, durationMs?: number | null): number {
  const safe = Number.isFinite(positionMs) ? Math.max(0, positionMs) : 0;
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0) {
    return Math.min(safe, durationMs);
  }
  return safe;
}

/**
 * Computes actual audible playback position from decoder write-head position.
 * Only subtracts reliable, non-negative `bufferedMs` and caller-supplied
 * `knownOutputLatencyMs` — never invents or hardcodes an assumed OS latency.
 */
export function computeAudiblePositionMs(input: AudiblePositionInput): number {
  const decoderMs = finiteNonNegative(input.decoderPositionMs);
  const bufferedMs = finiteNonNegative(input.bufferedMs);
  const outputLatencyMs = finiteNonNegative(input.knownOutputLatencyMs);
  const compensated = Math.max(0, decoderMs - bufferedMs - outputLatencyMs);
  return clampToDuration(compensated, input.durationMs);
}

/**
 * Clamps persisted lyrics offset to the domain range `[-60000, 60000]` ms.
 */
export function clampLyricsOffsetMs(offsetMs: number | null | undefined): number {
  if (typeof offsetMs !== 'number' || !Number.isFinite(offsetMs)) {
    return 0;
  }
  return Math.max(MIN_LYRICS_OFFSET_MS, Math.min(MAX_LYRICS_OFFSET_MS, Math.round(offsetMs)));
}

/**
 * Applies persisted lyrics offset once without mutating raw parsed timestamps.
 * Positive offsets shift lyrics earlier relative to playback (standard LRC semantics);
 * negative offsets delay lyrics.
 */
export function applyLyricsOffsetMs(
  audiblePositionMs: number,
  offsetMs: number | null | undefined,
): number {
  const safeAudible = Number.isFinite(audiblePositionMs) ? Math.max(0, audiblePositionMs) : 0;
  return safeAudible + clampLyricsOffsetMs(offsetMs);
}

/**
 * Precomputes a sorted timing index once per `ParsedLyrics` document so frame lookups
 * execute in `O(log n)` with zero allocations.
 */
export function createLyricsSyncIndex(parsed: ParsedLyrics | null | undefined): LyricsSyncIndex | null {
  if (!parsed || !Array.isArray(parsed.lines) || parsed.lines.length === 0) {
    return null;
  }
  if (parsed.syncKind === 'none' || parsed.syncKind === 'plain') {
    return {
      parsed,
      timedLines: [],
      hasUsableTiming: false,
      hasWordTiming: false,
    };
  }

  const timedLines: TimedLineEntry[] = [];
  let hasWordTiming = false;

  for (let i = 0; i < parsed.lines.length; i += 1) {
    const line = parsed.lines[i];
    if (typeof line.startMs === 'number' && Number.isFinite(line.startMs) && line.startMs >= 0) {
      const validEnd =
        typeof line.endMs === 'number' && Number.isFinite(line.endMs) && line.endMs >= line.startMs
          ? line.endMs
          : null;
      timedLines.push({
        lineIndex: i,
        startMs: line.startMs,
        endMs: validEnd,
      });
    }
    if (Array.isArray(line.words) && line.words.length > 0) {
      hasWordTiming = true;
    }
  }

  // Stable sort by startMs, keeping source order for duplicate timestamps.
  timedLines.sort((a, b) => (a.startMs !== b.startMs ? a.startMs - b.startMs : a.lineIndex - b.lineIndex));

  return {
    parsed,
    timedLines,
    hasUsableTiming: timedLines.length > 0,
    hasWordTiming,
  };
}

/**
 * Finds the active line index via binary search over `index.timedLines` (`O(log n)`).
 *
 * - Returns `-1` before the first timed line or when lyrics have no usable timing.
 * - On duplicate `startMs` entries, returns the last entry in source order so progression is deterministic.
 * - If the matched line defines an explicit `endMs` and `effectivePositionMs > endMs`, returns `-1`.
 */
export function findActiveLineIndex(
  index: LyricsSyncIndex | null | undefined,
  effectivePositionMs: number,
): number {
  if (!index || !index.hasUsableTiming || !Number.isFinite(effectivePositionMs)) {
    return -1;
  }

  const entries = index.timedLines;
  let lo = 0;
  let hi = entries.length - 1;
  let match = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (entries[mid].startMs <= effectivePositionMs) {
      match = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (match < 0) {
    return -1;
  }

  const entry = entries[match];
  if (entry.endMs !== null && effectivePositionMs > entry.endMs) {
    return -1;
  }

  return entry.lineIndex;
}

/**
 * Finds the active word index within a timed lyric line via binary search (`O(log m)`).
 *
 * - Returns `-1` when line has no word timestamps or position is outside word bounds.
 * - Uses half-open `[startMs, endMs)` intervals when `endMs` is present to avoid boundary flicker.
 * - When `endMs` is omitted, a word remains active until the next word starts.
 */
export function findActiveWordIndex(
  line: ParsedLyricsLine | null | undefined,
  effectivePositionMs: number,
): number {
  if (!line || !line.words || line.words.length === 0 || !Number.isFinite(effectivePositionMs)) {
    return -1;
  }

  const words: readonly ParsedLyricsWord[] = line.words;
  let lo = 0;
  let hi = words.length - 1;
  let match = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const startMs = words[mid].startMs;
    if (Number.isFinite(startMs) && startMs <= effectivePositionMs) {
      match = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (match < 0) {
    return -1;
  }

  const word = words[match];
  if (typeof word.endMs === 'number' && Number.isFinite(word.endMs) && effectivePositionMs >= word.endMs) {
    return -1;
  }

  return match;
}

/**
 * Resolves both active line and active word indices for an audible position and offset.
 */
export function resolveActiveLyricsPosition(
  index: LyricsSyncIndex | null | undefined,
  audiblePositionMs: number,
  offsetMs: number | null | undefined,
): ActiveLyricsPosition {
  if (!index || !index.hasUsableTiming) {
    return { lineIndex: -1, wordIndex: -1 };
  }
  const effectiveMs = applyLyricsOffsetMs(audiblePositionMs, offsetMs);
  const lineIndex = findActiveLineIndex(index, effectiveMs);
  if (lineIndex < 0) {
    return { lineIndex: -1, wordIndex: -1 };
  }
  const wordIndex = findActiveWordIndex(index.parsed.lines[lineIndex], effectiveMs);
  return { lineIndex, wordIndex };
}

/**
 * Monotonic playback-clock interpolator rebasing strictly on authoritative backend snapshots.
 * Never uses `Date.now()` and caps extrapolation when updates stop.
 */
export class LyricsClockInterpolator {
  private anchorAudibleMs = 0;
  private anchorNowMs = 0;
  private state: AudioPlaybackState = 'idle';
  private trackKey: string | null = null;
  private durationMs: number | null = null;
  private deviceDisconnected = false;
  private readonly maxExtrapolationMs: number;

  constructor(maxExtrapolationMs = DEFAULT_MAX_EXTRAPOLATION_MS) {
    this.maxExtrapolationMs = Math.max(0, maxExtrapolationMs);
  }

  rebase(snapshot: LyricsAnchorSnapshot, nowMs: number): void {
    const nextTrackKey = snapshot.trackKey ?? null;
    this.trackKey = nextTrackKey;
    this.state = snapshot.state;
    this.durationMs =
      typeof snapshot.durationMs === 'number' && Number.isFinite(snapshot.durationMs) && snapshot.durationMs > 0
        ? snapshot.durationMs
        : null;
    this.deviceDisconnected = Boolean(snapshot.deviceDisconnected);
    this.anchorAudibleMs = computeAudiblePositionMs({
      decoderPositionMs: snapshot.decoderPositionMs,
      bufferedMs: snapshot.bufferedMs,
      knownOutputLatencyMs: snapshot.knownOutputLatencyMs,
      durationMs: this.durationMs,
    });
    this.anchorNowMs = Number.isFinite(nowMs) ? nowMs : 0;
  }

  reset(): void {
    this.anchorAudibleMs = 0;
    this.anchorNowMs = 0;
    this.state = 'idle';
    this.trackKey = null;
    this.durationMs = null;
    this.deviceDisconnected = false;
  }

  getTrackKey(): string | null {
    return this.trackKey;
  }

  getPlaybackState(): AudioPlaybackState {
    return this.state;
  }

  isDeviceDisconnected(): boolean {
    return this.deviceDisconnected;
  }

  sample(nowMs: number): LyricsClockSample {
    if (this.state !== 'playing' || this.deviceDisconnected) {
      return {
        audiblePositionMs: this.anchorAudibleMs,
        extrapolated: false,
        capped: false,
      };
    }

    const safeNow = Number.isFinite(nowMs) ? nowMs : this.anchorNowMs;
    const rawElapsed = Math.max(0, safeNow - this.anchorNowMs);
    const capped = rawElapsed > this.maxExtrapolationMs;
    const elapsed = capped ? this.maxExtrapolationMs : rawElapsed;
    const audiblePositionMs = clampToDuration(this.anchorAudibleMs + elapsed, this.durationMs);

    return {
      audiblePositionMs,
      extrapolated: elapsed > 0,
      capped,
    };
  }
}

export interface LyricsSyncController {
  setActive(active: boolean): void;
  setVisible(visible: boolean): void;
  setLyrics(parsed: ParsedLyrics | null, offsetMs?: number): void;
  setOffsetMs(offsetMs: number): void;
  updatePlayback(snapshot: LyricsAnchorSnapshot): void;
  getPosition(): ActiveLyricsPosition;
  isRunning(): boolean;
  dispose(): void;
}

/**
 * Framework-agnostic animation lifecycle controller for future M.7.5 UI consumption.
 * Runs `requestAnimationFrame` strictly while active, visible, playing, connected,
 * and backed by usable timed lyrics. Emits `onChange` only when line or word changes.
 */
export function createLyricsSyncController(
  options: LyricsSyncControllerOptions = {},
): LyricsSyncController {
  const now = options.now ?? (() => performance.now());
  const requestFrame =
    options.requestFrame ??
    ((cb: FrameRequestCallback) => globalThis.requestAnimationFrame(cb));
  const cancelFrame =
    options.cancelFrame ??
    ((handle: number) => globalThis.cancelAnimationFrame(handle));
  const interpolator = new LyricsClockInterpolator(
    options.maxExtrapolationMs ?? DEFAULT_MAX_EXTRAPOLATION_MS,
  );

  let active = false;
  let visible = false;
  let disposed = false;
  let index: LyricsSyncIndex | null = null;
  let offsetMs = 0;
  let frameHandle: number | null = null;
  let currentLineIndex = -1;
  let currentWordIndex = -1;
  let lastTrackKey: string | null = null;

  function stopLoop(): void {
    if (frameHandle !== null) {
      cancelFrame(frameHandle);
      frameHandle = null;
    }
  }

  function evaluate(sampleNowMs: number): LyricsClockSample {
    const sample = interpolator.sample(sampleNowMs);
    const next = resolveActiveLyricsPosition(index, sample.audiblePositionMs, offsetMs);
    if (next.lineIndex !== currentLineIndex || next.wordIndex !== currentWordIndex) {
      currentLineIndex = next.lineIndex;
      currentWordIndex = next.wordIndex;
      options.onChange?.(next);
    }
    return sample;
  }

  function isEligible(): boolean {
    return (
      !disposed &&
      active &&
      visible &&
      interpolator.getPlaybackState() === 'playing' &&
      !interpolator.isDeviceDisconnected() &&
      Boolean(index?.hasUsableTiming)
    );
  }

  function tick(): void {
    frameHandle = null;
    if (!isEligible()) {
      return;
    }
    const sample = evaluate(now());
    // Stop looping if extrapolation capped out due to stalled/lost backend snapshots.
    if (sample.capped) {
      return;
    }
    frameHandle = requestFrame(tick);
  }

  function syncLoop(): void {
    if (isEligible()) {
      if (frameHandle === null) {
        frameHandle = requestFrame(tick);
      }
    } else {
      stopLoop();
    }
  }

  return {
    setActive(nextActive) {
      if (disposed || active === nextActive) return;
      active = nextActive;
      evaluate(now());
      syncLoop();
    },

    setVisible(nextVisible) {
      if (disposed || visible === nextVisible) return;
      visible = nextVisible;
      evaluate(now());
      syncLoop();
    },

    setLyrics(parsed, nextOffsetMs) {
      if (disposed) return;
      index = createLyricsSyncIndex(parsed);
      if (nextOffsetMs !== undefined) {
        offsetMs = clampLyricsOffsetMs(nextOffsetMs);
      }
      evaluate(now());
      syncLoop();
    },

    setOffsetMs(nextOffsetMs) {
      if (disposed) return;
      offsetMs = clampLyricsOffsetMs(nextOffsetMs);
      evaluate(now());
    },

    updatePlayback(snapshot) {
      if (disposed) return;
      const trackChanged = (snapshot.trackKey ?? null) !== lastTrackKey;
      lastTrackKey = snapshot.trackKey ?? null;
      interpolator.rebase(snapshot, now());
      if (trackChanged) {
        stopLoop();
      }
      evaluate(now());
      syncLoop();
    },

    getPosition() {
      return { lineIndex: currentLineIndex, wordIndex: currentWordIndex };
    },

    isRunning() {
      return frameHandle !== null;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
    },
  };
}
