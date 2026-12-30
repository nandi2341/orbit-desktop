import { describe, expect, it, vi } from 'vitest';
import {
  LyricsClockInterpolator,
  applyLyricsOffsetMs,
  computeAudiblePositionMs,
  createLyricsSyncController,
  createLyricsSyncIndex,
  findActiveLineIndex,
  findActiveWordIndex,
  resolveActiveLyricsPosition,
} from '../src/services/lyricsSync.ts';
import type { ParsedLyrics } from '../src/types/index.ts';

function sampleLineLyrics(): ParsedLyrics {
  return {
    schemaVersion: 1,
    syncKind: 'line_synced',
    lines: [
      { startMs: 1_000, text: 'First line' },
      { startMs: 4_000, text: 'Second line' },
      { startMs: 4_000, text: 'Duplicate second line' },
      { startMs: 8_000, endMs: 10_000, text: 'Timed end line' },
      { text: 'Untimed note line' },
    ],
  };
}

function sampleWordLyrics(): ParsedLyrics {
  return {
    schemaVersion: 1,
    syncKind: 'word_synced',
    lines: [
      {
        startMs: 1_000,
        endMs: 5_000,
        text: 'Fold the night',
        words: [
          { startMs: 1_000, endMs: 1_600, text: 'Fold' },
          { startMs: 1_600, endMs: 2_000, text: 'the' },
          { startMs: 2_000, text: 'night' },
        ],
      },
      {
        startMs: 6_000,
        text: 'Line only second',
        words: [],
      },
    ],
  };
}

describe('M.7.3 audible position & offset calculations', () => {
  it('compensates buffered PCM and known output latency without inventing values', () => {
    expect(computeAudiblePositionMs({ decoderPositionMs: 1_000 })).toBe(1_000);
    expect(computeAudiblePositionMs({ decoderPositionMs: 1_000, bufferedMs: 0 })).toBe(1_000);
    expect(computeAudiblePositionMs({ decoderPositionMs: 1_000, bufferedMs: null })).toBe(1_000);
    expect(computeAudiblePositionMs({ decoderPositionMs: 1_000, bufferedMs: 180 })).toBe(820);
    expect(
      computeAudiblePositionMs({
        decoderPositionMs: 1_000,
        bufferedMs: 180,
        knownOutputLatencyMs: 40,
      }),
    ).toBe(780);
    // Clamps at 0 when buffer exceeds decoder position.
    expect(computeAudiblePositionMs({ decoderPositionMs: 100, bufferedMs: 250 })).toBe(0);
    // Ignores negative/NaN latency values instead of shifting forward.
    expect(
      computeAudiblePositionMs({
        decoderPositionMs: 1_000,
        bufferedMs: Number.NaN,
        knownOutputLatencyMs: -50,
      }),
    ).toBe(1_000);
    // Clamps at track duration when supplied.
    expect(
      computeAudiblePositionMs({
        decoderPositionMs: 20_000,
        durationMs: 15_000,
      }),
    ).toBe(15_000);
  });

  it('applies positive and negative offsets once and clamps to domain bounds', () => {
    expect(applyLyricsOffsetMs(5_000, 500)).toBe(5_500);
    expect(applyLyricsOffsetMs(5_000, -500)).toBe(4_500);
    expect(applyLyricsOffsetMs(1_000, 999_999)).toBe(61_000);
    expect(applyLyricsOffsetMs(1_000, -999_999)).toBe(-59_000);
    expect(applyLyricsOffsetMs(1_000, null)).toBe(1_000);
  });
});

describe('M.7.3 binary-search line and word lookup', () => {
  it('handles before-first, exact boundary, between, duplicate, endMs, untimed, and plain lyrics', () => {
    const idx = createLyricsSyncIndex(sampleLineLyrics())!;
    expect(idx.hasUsableTiming).toBe(true);
    expect(findActiveLineIndex(idx, 999)).toBe(-1); // before first
    expect(findActiveLineIndex(idx, 1_000)).toBe(0); // exact boundary
    expect(findActiveLineIndex(idx, 3_500)).toBe(0); // between lines
    expect(findActiveLineIndex(idx, 4_000)).toBe(2); // duplicate timestamp resolves deterministically
    expect(findActiveLineIndex(idx, 8_000)).toBe(3); // timed end line start
    expect(findActiveLineIndex(idx, 10_000)).toBe(3); // exact endMs inclusive
    expect(findActiveLineIndex(idx, 10_001)).toBe(-1); // after explicit endMs

    const plainIdx = createLyricsSyncIndex({
      schemaVersion: 1,
      syncKind: 'plain',
      lines: [{ text: 'Plain line' }],
    })!;
    expect(plainIdx.hasUsableTiming).toBe(false);
    expect(findActiveLineIndex(plainIdx, 5_000)).toBe(-1);
  });

  it('resolves word-level timing, half-open boundaries, open endMs, and line-only fallbacks', () => {
    const wordLyrics = sampleWordLyrics();
    const idx = createLyricsSyncIndex(wordLyrics)!;
    expect(idx.hasWordTiming).toBe(true);

    expect(findActiveWordIndex(wordLyrics.lines[0], 999)).toBe(-1);
    expect(findActiveWordIndex(wordLyrics.lines[0], 1_000)).toBe(0); // Fold
    expect(findActiveWordIndex(wordLyrics.lines[0], 1_599)).toBe(0);
    expect(findActiveWordIndex(wordLyrics.lines[0], 1_600)).toBe(1); // the (half-open boundary)
    expect(findActiveWordIndex(wordLyrics.lines[0], 2_000)).toBe(2); // night (open endMs)
    expect(findActiveWordIndex(wordLyrics.lines[0], 4_500)).toBe(2);

    // Line-only timing returns wordIndex = -1.
    expect(resolveActiveLyricsPosition(idx, 6_500, 0)).toEqual({
      lineIndex: 1,
      wordIndex: -1,
    });

    // Offset shifts effective lookup without mutating raw parsed data.
    expect(resolveActiveLyricsPosition(idx, 1_200, 500)).toEqual({
      lineIndex: 0,
      wordIndex: 1,
    });
    expect(wordLyrics.lines[0].startMs).toBe(1_000);
  });
});

describe('M.7.3 monotonic interpolation & animation lifecycle controller', () => {
  it('interpolates while playing, freezes when paused/stopped/disconnected, caps stalls, and rebases on seeks', () => {
    const clock = new LyricsClockInterpolator(1_500);
    clock.rebase(
      {
        state: 'playing',
        trackKey: 'track-1',
        decoderPositionMs: 2_200,
        bufferedMs: 200,
        durationMs: 10_000,
      },
      100,
    );

    expect(clock.sample(100)).toEqual({
      audiblePositionMs: 2_000,
      extrapolated: false,
      capped: false,
    });
    expect(clock.sample(350)).toEqual({
      audiblePositionMs: 2_250,
      extrapolated: true,
      capped: false,
    });
    // Capped after maxExtrapolationMs (1500ms) when backend stops sending updates.
    expect(clock.sample(5_000)).toEqual({
      audiblePositionMs: 3_500,
      extrapolated: true,
      capped: true,
    });

    // Seek backward rebases immediately with zero drift.
    clock.rebase(
      {
        state: 'playing',
        trackKey: 'track-1',
        decoderPositionMs: 1_100,
        bufferedMs: 100,
        durationMs: 10_000,
      },
      5_000,
    );
    expect(clock.sample(5_100).audiblePositionMs).toBe(1_100);

    // Pause freezes position cleanly.
    clock.rebase(
      {
        state: 'paused',
        trackKey: 'track-1',
        decoderPositionMs: 1_100,
        bufferedMs: 0,
        durationMs: 10_000,
      },
      5_200,
    );
    expect(clock.sample(9_999)).toEqual({
      audiblePositionMs: 1_100,
      extrapolated: false,
      capped: false,
    });
  });

  it('starts rAF strictly when eligible, stops on pause/hide/disconnect/dispose, and emits only on changes', () => {
    let fakeNow = 0;
    let nextId = 1;
    const frames = new Map<number, FrameRequestCallback>();
    const onChange = vi.fn();

    const controller = createLyricsSyncController({
      now: () => fakeNow,
      requestFrame: (cb) => {
        const id = nextId++;
        frames.set(id, cb);
        return id;
      },
      cancelFrame: (id) => {
        frames.delete(id);
      },
      maxExtrapolationMs: 1_000,
      onChange,
    });

    const flushFrame = (advanceMs: number) => {
      fakeNow += advanceMs;
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, cb] of pending) {
        cb(fakeNow);
      }
    };

    controller.setLyrics(sampleWordLyrics(), 0);
    controller.updatePlayback({
      state: 'playing',
      trackKey: 'track-1',
      decoderPositionMs: 1_200,
      bufferedMs: 200,
      durationMs: 10_000,
    });

    // Not active/visible yet -> rAF must NOT start.
    expect(controller.isRunning()).toBe(false);
    expect(frames.size).toBe(0);

    controller.setActive(true);
    expect(controller.isRunning()).toBe(false);

    controller.setVisible(true);
    expect(controller.isRunning()).toBe(true);
    expect(controller.getPosition()).toEqual({ lineIndex: 0, wordIndex: 0 });
    onChange.mockClear();

    // Advance 200ms within same word -> onChange MUST NOT fire.
    flushFrame(200);
    expect(onChange).not.toHaveBeenCalled();

    // Advance 450ms -> crosses 1600ms boundary into word 1 ("the").
    flushFrame(450);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({ lineIndex: 0, wordIndex: 1 });

    // Pause stops rAF immediately.
    controller.updatePlayback({
      state: 'paused',
      trackKey: 'track-1',
      decoderPositionMs: 1_650,
      bufferedMs: 0,
      durationMs: 10_000,
    });
    expect(controller.isRunning()).toBe(false);
    expect(frames.size).toBe(0);

    // Resume restarts rAF.
    controller.updatePlayback({
      state: 'playing',
      trackKey: 'track-1',
      decoderPositionMs: 1_650,
      bufferedMs: 0,
      durationMs: 10_000,
    });
    expect(controller.isRunning()).toBe(true);

    // Hide stops rAF.
    controller.setVisible(false);
    expect(controller.isRunning()).toBe(false);
    controller.setVisible(true);
    expect(controller.isRunning()).toBe(true);

    // Backend disconnect stops rAF immediately.
    controller.updatePlayback({
      state: 'playing',
      trackKey: 'track-1',
      decoderPositionMs: 1_800,
      bufferedMs: 0,
      durationMs: 10_000,
      deviceDisconnected: true,
    });
    expect(controller.isRunning()).toBe(false);

    // Reconnect and exceed maxExtrapolationMs -> loop stops automatically.
    controller.updatePlayback({
      state: 'playing',
      trackKey: 'track-1',
      decoderPositionMs: 1_800,
      bufferedMs: 0,
      durationMs: 10_000,
    });
    expect(controller.isRunning()).toBe(true);
    flushFrame(2_000);
    expect(controller.isRunning()).toBe(false);

    // Switching to plain lyrics stops rAF.
    controller.setLyrics({
      schemaVersion: 1,
      syncKind: 'plain',
      lines: [{ text: 'Plain only' }],
    });
    expect(controller.isRunning()).toBe(false);

    // Dispose cancels any running frame and ignores future updates.
    controller.setLyrics(sampleWordLyrics());
    controller.updatePlayback({
      state: 'playing',
      trackKey: 'track-2',
      decoderPositionMs: 1_000,
      bufferedMs: 0,
      durationMs: 10_000,
    });
    expect(controller.isRunning()).toBe(true);
    controller.dispose();
    expect(controller.isRunning()).toBe(false);
    expect(frames.size).toBe(0);
  });
});
