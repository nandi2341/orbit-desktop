export type AudioPlaybackState =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'stopped'
  | 'ended'
  | 'error';

export type AudioFormatKind =
  | 'mp3'
  | 'wav'
  | 'flac'
  | 'aac'
  | 'alac'
  | 'vorbis'
  | 'opus'
  | 'unsupported';

export interface AudioTrackInfo {
  filePath: string;
  format: AudioFormatKind;
  container: string;
  sampleRateHz: number;
  channels: number;
  durationMs: number | null;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  sampleRateHz: number;
  channels: number;
  isDefault: boolean;
}

export interface AudioEngineErrorPayload {
  code: string;
  message: string;
  entity?: string;
  field?: string;
  details?: string;
}

export interface AudioEngineSnapshot {
  state: AudioPlaybackState;
  track: AudioTrackInfo | null;
  positionMs: number;
  /** Duration of decoded PCM queued ahead of the OS output callback, when known. */
  bufferedMs?: number | null;
  durationMs: number | null;
  volume: number;
  muted: boolean;
  activeDevice: AudioDeviceInfo | null;
  selectedDeviceId: string | null;
  deviceDisconnected: boolean;
  underrunCount: number;
  retryCount: number;
  lastError: AudioEngineErrorPayload | null;
}
