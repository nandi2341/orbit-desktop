import { useEffect, useRef, useState } from 'react';
import {
  createLyricsSyncController,
  type ActiveLyricsPosition,
  type LyricsSyncController,
} from '../services/lyricsSync.ts';
import { usePlaybackStore } from '../stores/playbackStore.ts';
import type { ParsedLyrics } from '../types/index.ts';

export interface UseLyricsSyncOptions {
  parsed: ParsedLyrics | null;
  offsetMs: number;
  active: boolean;
}

/**
 * Thin React bridge around M.7.3 `createLyricsSyncController`.
 * - Runs `requestAnimationFrame` strictly while mounted, visible, playing, connected, and synced.
 * - Subscribes imperatively to `usePlaybackStore` so 4 Hz ticks never force unrelated re-renders.
 * - Updates React state only when active line or active word index changes.
 */
export function useLyricsSync({
  parsed,
  offsetMs,
  active,
}: UseLyricsSyncOptions): ActiveLyricsPosition {
  const [position, setPosition] = useState<ActiveLyricsPosition>({
    lineIndex: -1,
    wordIndex: -1,
  });
  const controllerRef = useRef<LyricsSyncController | null>(null);

  useEffect(() => {
    const controller = createLyricsSyncController({
      onChange: (next) => {
        setPosition((prev) =>
          prev.lineIndex === next.lineIndex && prev.wordIndex === next.wordIndex ? prev : next,
        );
      },
    });
    controllerRef.current = controller;

    let lastKey = '';
    const pushPlayback = () => {
      const s = usePlaybackStore.getState();
      const trackKey = s.queue?.currentTrackId ?? null;
      const bufferedMs = s.audio.bufferedMs ?? null;
      const durationMs = s.audio.durationMs ?? s.queue?.currentSnapshotDurationMs ?? null;
      const nextKey = `${s.audio.state}|${trackKey ?? ''}|${s.audio.positionMs}|${bufferedMs ?? ''}|${durationMs ?? ''}|${s.audio.deviceDisconnected ? 1 : 0}`;
      if (nextKey === lastKey) return;
      lastKey = nextKey;
      controller.updatePlayback({
        state: s.audio.state,
        trackKey,
        decoderPositionMs: s.audio.positionMs,
        bufferedMs,
        durationMs,
        deviceDisconnected: s.audio.deviceDisconnected,
      });
    };

    const handleVisibility = () => {
      controller.setVisible(typeof document === 'undefined' ? true : !document.hidden);
    };

    controller.setVisible(typeof document === 'undefined' ? true : !document.hidden);
    controller.setActive(active);
    pushPlayback();

    const unsubPlayback = usePlaybackStore.subscribe(pushPlayback);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      unsubPlayback();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setActive(active);
  }, [active]);

  useEffect(() => {
    controllerRef.current?.setLyrics(parsed, offsetMs);
  }, [parsed, offsetMs]);

  return position;
}
