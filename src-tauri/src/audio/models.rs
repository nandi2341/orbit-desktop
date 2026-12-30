use serde::{Deserialize, Serialize};

use crate::error::AppError;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AudioPlaybackState {
    Idle,
    Loading,
    Playing,
    Paused,
    Stopped,
    Ended,
    Error,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AudioFormatKind {
    Mp3,
    Wav,
    Flac,
    Aac,
    Alac,
    Vorbis,
    Opus,
    Unsupported,
}

impl AudioFormatKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Mp3 => "mp3",
            Self::Wav => "wav",
            Self::Flac => "flac",
            Self::Aac => "aac",
            Self::Alac => "alac",
            Self::Vorbis => "vorbis",
            Self::Opus => "opus",
            Self::Unsupported => "unsupported",
        }
    }

    pub fn is_supported(self) -> bool {
        !matches!(self, Self::Unsupported)
    }

    pub fn is_isomp4_container(self) -> bool {
        matches!(self, Self::Aac | Self::Alac)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioTrackInfo {
    pub file_path: String,
    pub format: AudioFormatKind,
    pub container: String,
    pub sample_rate_hz: u32,
    pub channels: u16,
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub sample_rate_hz: u32,
    pub channels: u16,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioEngineSnapshot {
    pub state: AudioPlaybackState,
    pub track: Option<AudioTrackInfo>,
    pub position_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub buffered_ms: Option<u64>,
    pub duration_ms: Option<u64>,
    pub volume: f32,
    pub muted: bool,
    pub active_device: Option<AudioDeviceInfo>,
    pub selected_device_id: Option<String>,
    pub device_disconnected: bool,
    pub underrun_count: u64,
    pub retry_count: u32,
    pub last_error: Option<AppError>,
}

impl Default for AudioEngineSnapshot {
    fn default() -> Self {
        Self {
            state: AudioPlaybackState::Idle,
            track: None,
            position_ms: 0,
            buffered_ms: None,
            duration_ms: None,
            volume: 1.0,
            muted: false,
            active_device: None,
            selected_device_id: None,
            device_disconnected: false,
            underrun_count: 0,
            retry_count: 0,
            last_error: None,
        }
    }
}
