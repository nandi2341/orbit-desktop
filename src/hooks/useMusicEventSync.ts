import { useEffect } from 'react';
import { getServices, type MusicUnsubscribe } from '../services/index.ts';
import { useMusicLibraryStore } from '../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../stores/playbackStore.ts';

/**
 * Single app-lifecycle subscription bridging backend-emitted Music events into
 * `usePlaybackStore` and `useMusicLibraryStore`.
 * Handles async listener registration race safely (including React StrictMode remounts)
 * and always unsubscribes on unmount.
 */
export function useMusicEventSync(): void {
  useEffect(() => {
    const { musicEvents } = getServices();
    let cancelled = false;
    const unsubscribers: MusicUnsubscribe[] = [];

    const register = async () => {
      const [unsubPlayback, unsubAudio, unsubScan] = await Promise.all([
        musicEvents.onPlaybackState((snapshot) => {
          if (!cancelled) {
            usePlaybackStore.getState().applyPlaybackSnapshot(snapshot);
          }
        }),
        musicEvents.onAudioState((snapshot) => {
          if (!cancelled) {
            usePlaybackStore.getState().applyAudioSnapshot(snapshot);
          }
        }),
        musicEvents.onScanProgress((snapshot) => {
          if (!cancelled) {
            useMusicLibraryStore.getState().applyScanProgress(snapshot);
          }
        }),
      ]);

      if (cancelled) {
        unsubPlayback();
        unsubAudio();
        unsubScan();
        return;
      }

      unsubscribers.push(unsubPlayback, unsubAudio, unsubScan);
    };

    void register();

    return () => {
      cancelled = true;
      while (unsubscribers.length > 0) {
        unsubscribers.pop()?.();
      }
    };
  }, []);
}
