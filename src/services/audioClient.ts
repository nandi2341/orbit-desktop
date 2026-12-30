import type { AudioDeviceInfo, AudioEngineSnapshot } from '../types/index.ts';
import { createTauriInvoker, mapIpcError, type IpcInvoker } from './sqlite/ipc.ts';

export const AUDIO_STATE_EVENT = 'orbit://audio-state';

export interface AudioEngineClient {
  load(path: string): Promise<AudioEngineSnapshot>;
  play(): Promise<AudioEngineSnapshot>;
  pause(): Promise<AudioEngineSnapshot>;
  resume(): Promise<AudioEngineSnapshot>;
  stop(): Promise<AudioEngineSnapshot>;
  seek(positionMs: number): Promise<AudioEngineSnapshot>;
  setVolume(volume: number, muted: boolean): Promise<AudioEngineSnapshot>;
  getState(): Promise<AudioEngineSnapshot>;
  listDevices(): Promise<AudioDeviceInfo[]>;
  setDevice(deviceId: string | null): Promise<AudioEngineSnapshot>;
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

export function createAudioEngineClient(
  invoker: IpcInvoker = createTauriInvoker(),
): AudioEngineClient {
  return {
    load: (path: string) => call<AudioEngineSnapshot>(invoker, 'audio_load', { path }),
    play: () => call<AudioEngineSnapshot>(invoker, 'audio_play'),
    pause: () => call<AudioEngineSnapshot>(invoker, 'audio_pause'),
    resume: () => call<AudioEngineSnapshot>(invoker, 'audio_resume'),
    stop: () => call<AudioEngineSnapshot>(invoker, 'audio_stop'),
    seek: (positionMs: number) =>
      call<AudioEngineSnapshot>(invoker, 'audio_seek', { positionMs }),
    setVolume: (volume: number, muted: boolean) =>
      call<AudioEngineSnapshot>(invoker, 'audio_set_volume', { volume, muted }),
    getState: () => call<AudioEngineSnapshot>(invoker, 'audio_get_state'),
    listDevices: () => call<AudioDeviceInfo[]>(invoker, 'audio_list_devices'),
    setDevice: (deviceId: string | null) =>
      call<AudioEngineSnapshot>(invoker, 'audio_set_device', { deviceId }),
  };
}
