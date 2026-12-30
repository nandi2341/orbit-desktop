import { listen } from '@tauri-apps/api/event';
import type {
  AudioEngineSnapshot,
  PlaybackCoordinatorSnapshot,
  ScanJobSnapshot,
} from '../types/index.ts';
import { AUDIO_STATE_EVENT } from './audioClient.ts';
import { PLAYBACK_STATE_EVENT } from './playbackClient.ts';
import { SCAN_PROGRESS_EVENT } from './scannerClient.ts';
import { isTauriRuntime } from './sqlite/ipc.ts';

export type MusicUnsubscribe = () => void;

export interface MusicEventBus {
  onPlaybackState(
    handler: (snapshot: PlaybackCoordinatorSnapshot) => void,
  ): Promise<MusicUnsubscribe>;
  onAudioState(handler: (snapshot: AudioEngineSnapshot) => void): Promise<MusicUnsubscribe>;
  onScanProgress(handler: (snapshot: ScanJobSnapshot) => void): Promise<MusicUnsubscribe>;
}

export interface InMemoryMusicEventBus extends MusicEventBus {
  emitPlaybackState(snapshot: PlaybackCoordinatorSnapshot): void;
  emitAudioState(snapshot: AudioEngineSnapshot): void;
  emitScanProgress(snapshot: ScanJobSnapshot): void;
  listenerCount(): { playback: number; audio: number; scan: number };
}

const noopUnsubscribe: MusicUnsubscribe = () => {};

/**
 * Tauri 2 event-bus adapter subscribing to backend-emitted Music runtime events.
 * Uses only `core:event:allow-listen` / `core:event:allow-unlisten`.
 */
export function createTauriMusicEventBus(): MusicEventBus {
  return {
    onPlaybackState: async (handler) => {
      if (!isTauriRuntime()) return noopUnsubscribe;
      return listen<PlaybackCoordinatorSnapshot>(PLAYBACK_STATE_EVENT, (event) => {
        handler(event.payload);
      });
    },
    onAudioState: async (handler) => {
      if (!isTauriRuntime()) return noopUnsubscribe;
      return listen<AudioEngineSnapshot>(AUDIO_STATE_EVENT, (event) => {
        handler(event.payload);
      });
    },
    onScanProgress: async (handler) => {
      if (!isTauriRuntime()) return noopUnsubscribe;
      return listen<ScanJobSnapshot>(SCAN_PROGRESS_EVENT, (event) => {
        handler(event.payload);
      });
    },
  };
}

/**
 * Deterministic in-memory event bus for browser preview and Vitest tests.
 * Supports inspecting active listener counts to verify teardown cleanliness.
 */
export function createInMemoryMusicEventBus(): InMemoryMusicEventBus {
  const playbackHandlers = new Set<(snapshot: PlaybackCoordinatorSnapshot) => void>();
  const audioHandlers = new Set<(snapshot: AudioEngineSnapshot) => void>();
  const scanHandlers = new Set<(snapshot: ScanJobSnapshot) => void>();

  return {
    onPlaybackState: async (handler) => {
      playbackHandlers.add(handler);
      return () => {
        playbackHandlers.delete(handler);
      };
    },
    onAudioState: async (handler) => {
      audioHandlers.add(handler);
      return () => {
        audioHandlers.delete(handler);
      };
    },
    onScanProgress: async (handler) => {
      scanHandlers.add(handler);
      return () => {
        scanHandlers.delete(handler);
      };
    },
    emitPlaybackState: (snapshot) => {
      for (const handler of playbackHandlers) handler(snapshot);
    },
    emitAudioState: (snapshot) => {
      for (const handler of audioHandlers) handler(snapshot);
    },
    emitScanProgress: (snapshot) => {
      for (const handler of scanHandlers) handler(snapshot);
    },
    listenerCount: () => ({
      playback: playbackHandlers.size,
      audio: audioHandlers.size,
      scan: scanHandlers.size,
    }),
  };
}
