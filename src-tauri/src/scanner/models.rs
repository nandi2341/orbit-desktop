use serde::{Deserialize, Serialize};

use crate::music_models::{MusicFileStatus, MusicFormatStatus};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ScanMode {
    Initial,
    Incremental,
    Full,
}

impl ScanMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Initial => "initial",
            Self::Incremental => "incremental",
            Self::Full => "full",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "initial" => Ok(Self::Initial),
            "incremental" => Ok(Self::Incremental),
            "full" => Ok(Self::Full),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ScanJobStatus {
    Queued,
    Running,
    Completed,
    Cancelled,
    Failed,
    Interrupted,
}

impl ScanJobStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Running => "running",
            Self::Completed => "completed",
            Self::Cancelled => "cancelled",
            Self::Failed => "failed",
            Self::Interrupted => "interrupted",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "queued" => Ok(Self::Queued),
            "running" => Ok(Self::Running),
            "completed" => Ok(Self::Completed),
            "cancelled" => Ok(Self::Cancelled),
            "failed" => Ok(Self::Failed),
            "interrupted" => Ok(Self::Interrupted),
            _ => Err(()),
        }
    }

    pub fn is_terminal(self) -> bool {
        matches!(
            self,
            Self::Completed | Self::Cancelled | Self::Failed | Self::Interrupted
        )
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ScanErrorEntry {
    pub path: Option<String>,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ScanJobSnapshot {
    pub id: String,
    pub folder_id: Option<String>,
    pub scan_mode: ScanMode,
    pub status: ScanJobStatus,
    pub discovered_count: i64,
    pub indexed_count: i64,
    pub skipped_count: i64,
    pub failed_count: i64,
    pub current_path: Option<String>,
    pub errors: Vec<ScanErrorEntry>,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DuplicateMatchKind {
    ExactBytes,
    MetadataCandidate,
}

impl DuplicateMatchKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ExactBytes => "exact_bytes",
            Self::MetadataCandidate => "metadata_candidate",
        }
    }

    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "exact_bytes" => Ok(Self::ExactBytes),
            "metadata_candidate" => Ok(Self::MetadataCandidate),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroupAsset {
    pub asset_id: String,
    pub track_id: String,
    pub file_path: String,
    pub file_size_bytes: i64,
    pub status: MusicFileStatus,
    pub is_primary: bool,
    pub title: String,
    pub artist_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub id: String,
    pub match_kind: DuplicateMatchKind,
    pub group_key: String,
    pub primary_asset_id: Option<String>,
    pub assets: Vec<DuplicateGroupAsset>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileAvailabilityInfo {
    pub asset_id: String,
    pub track_id: String,
    pub folder_id: Option<String>,
    pub file_path: String,
    pub status: MusicFileStatus,
    pub format_status: MusicFormatStatus,
    pub last_verified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AvailabilityRefreshSummary {
    pub checked_count: i64,
    pub ready_count: i64,
    pub recovered_count: i64,
    pub missing_count: i64,
    pub unavailable_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WatcherStatus {
    pub enabled: bool,
    pub running: bool,
    pub watched_folders: usize,
    pub last_error: Option<String>,
}
