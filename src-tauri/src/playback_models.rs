use serde::{Deserialize, Serialize};

use crate::audio::AudioEngineSnapshot;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum QueueLane {
    Priority,
    Regular,
}

impl QueueLane {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Priority => "priority",
            Self::Regular => "regular",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "priority" => Ok(Self::Priority),
            "regular" => Ok(Self::Regular),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RepeatMode {
    Off,
    One,
    All,
}

impl RepeatMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::One => "one",
            Self::All => "all",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "off" => Ok(Self::Off),
            "one" => Ok(Self::One),
            "all" => Ok(Self::All),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackItemAvailability {
    Ready,
    Unavailable,
    Missing,
    Unsupported,
    Corrupted,
}

impl PlaybackItemAvailability {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ready => "ready",
            Self::Unavailable => "unavailable",
            Self::Missing => "missing",
            Self::Unsupported => "unsupported",
            Self::Corrupted => "corrupted",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "ready" => Ok(Self::Ready),
            "unavailable" => Ok(Self::Unavailable),
            "missing" => Ok(Self::Missing),
            "unsupported" => Ok(Self::Unsupported),
            "corrupted" => Ok(Self::Corrupted),
            _ => Err(()),
        }
    }

    pub fn is_playable(self) -> bool {
        matches!(self, Self::Ready)
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackEndedReason {
    Natural,
    Skipped,
    Stopped,
    Switched,
    Error,
}

impl PlaybackEndedReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Natural => "natural",
            Self::Skipped => "skipped",
            Self::Stopped => "stopped",
            Self::Switched => "switched",
            Self::Error => "error",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "natural" => Ok(Self::Natural),
            "skipped" => Ok(Self::Skipped),
            "stopped" => Ok(Self::Stopped),
            "switched" => Ok(Self::Switched),
            "error" => Ok(Self::Error),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueueItem {
    pub id: String,
    pub source_id: String,
    pub lane: QueueLane,
    pub track_id: Option<String>,
    pub original_position: i64,
    pub shuffle_position: Option<i64>,
    pub cycle_generation: i64,
    pub played_in_cycle: bool,
    pub snapshot_title: String,
    pub snapshot_artist: String,
    pub snapshot_duration_ms: Option<i64>,
    pub file_path_snapshot: Option<String>,
    pub availability: PlaybackItemAvailability,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueueSessionSnapshot {
    pub source_id: String,
    pub current_queue_item_id: Option<String>,
    pub current_track_id: Option<String>,
    pub current_snapshot_title: Option<String>,
    pub current_snapshot_artist: String,
    pub current_snapshot_duration_ms: Option<i64>,
    pub position_ms: i64,
    pub shuffle_enabled: bool,
    pub repeat_mode: RepeatMode,
    pub cycle_generation: i64,
    pub history_pointer_id: Option<String>,
    pub priority_items: Vec<QueueItem>,
    pub regular_items: Vec<QueueItem>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnqueueTrackInput {
    pub source_id: Option<String>,
    pub track_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NavigationHistoryEntry {
    pub id: String,
    pub source_id: String,
    pub seq: i64,
    pub track_id: Option<String>,
    pub queue_item_id: Option<String>,
    pub snapshot_title: String,
    pub snapshot_artist: String,
    pub snapshot_duration_ms: Option<i64>,
    pub file_path_snapshot: Option<String>,
    pub availability: PlaybackItemAvailability,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackHistoryEntry {
    pub id: String,
    pub source_id: String,
    pub playback_instance_id: String,
    pub track_id: Option<String>,
    pub snapshot_title: String,
    pub snapshot_artist: String,
    pub snapshot_duration_ms: Option<i64>,
    pub started_at: String,
    pub played_ms: i64,
    pub counted_play: bool,
    pub ended_reason: Option<PlaybackEndedReason>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecentlyPlayedEntry {
    pub source_id: String,
    pub track_id: String,
    pub snapshot_title: String,
    pub snapshot_artist: String,
    pub snapshot_duration_ms: Option<i64>,
    pub last_played_at: String,
    pub seq: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrackPlayStatistics {
    pub track_id: String,
    pub play_count: i64,
    pub total_played_ms: i64,
    pub last_counted_at: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackTransitionResult {
    pub action: String,
    pub queue: QueueSessionSnapshot,
    pub audio: Option<AudioEngineSnapshot>,
    pub skipped_unavailable_count: u32,
    pub notification: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackCoordinatorSnapshot {
    pub queue: QueueSessionSnapshot,
    pub audio: AudioEngineSnapshot,
    pub playback_instance_id: Option<String>,
    pub accumulated_play_ms: u64,
    pub play_counted_for_instance: bool,
    pub restored_paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectTrackInput {
    pub source_id: Option<String>,
    pub track_id: String,
    pub queue_item_id: Option<String>,
    pub file_path: Option<String>,
    pub start_playing: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetSourceVolumeInput {
    pub source_id: String,
    pub volume: i64,
    pub muted: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SourceSwitchResult {
    pub previous_source_id: String,
    pub active_source_id: String,
    pub paused_previous: bool,
    pub volume: i64,
    pub muted: bool,
    pub snapshot: PlaybackCoordinatorSnapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeEventOutcome {
    pub transitioned: bool,
    pub state_changed: bool,
    pub action: Option<String>,
    pub snapshot: Option<PlaybackCoordinatorSnapshot>,
}
