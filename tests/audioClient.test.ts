import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_STATE_EVENT,
  createAudioEngineClient,
  RepositoryError,
  type IpcInvoker,
} from '../src/services/index.ts';

describe('M.3 native audio engine IPC client', () => {
  it('dispatches typed audio commands and exposes event name', async () => {
    const mockSnapshot = {
      state: 'paused',
      track: null,
      positionMs: 0,
      durationMs: null,
      volume: 1,
      muted: false,
      activeDevice: null,
      selectedDeviceId: null,
      deviceDisconnected: false,
      underrunCount: 0,
      retryCount: 0,
      lastError: null,
    };

    const invoker = vi.fn<IpcInvoker>().mockResolvedValue(mockSnapshot);
    const client = createAudioEngineClient(invoker as unknown as IpcInvoker);

    expect(AUDIO_STATE_EVENT).toBe('orbit://audio-state');
    await client.load('C:\\Music\\song.flac');
    expect(invoker).toHaveBeenCalledWith('audio_load', { path: 'C:\\Music\\song.flac' });

    await client.seek(12_500);
    expect(invoker).toHaveBeenCalledWith('audio_seek', { positionMs: 12_500 });

    await client.setVolume(0.75, false);
    expect(invoker).toHaveBeenCalledWith('audio_set_volume', { volume: 0.75, muted: false });

    await client.setDevice(null);
    expect(invoker).toHaveBeenCalledWith('audio_set_device', { deviceId: null });
  });

  it('maps AUDIO_DEVICE_ERROR and AUDIO_DECODE_ERROR into RepositoryError', async () => {
    const invoker = vi
      .fn<IpcInvoker>()
      .mockRejectedValueOnce({
        code: 'AUDIO_DEVICE_ERROR',
        message: 'Output device disconnected.',
      })
      .mockRejectedValueOnce({
        code: 'AUDIO_DECODE_ERROR',
        message: 'Damaged stream.',
      });

    const client = createAudioEngineClient(invoker as unknown as IpcInvoker);
    await expect(client.play()).rejects.toThrow(RepositoryError);
    await expect(client.seek(1000)).rejects.toMatchObject({ code: 'AUDIO_DECODE_ERROR' });
  });
});
