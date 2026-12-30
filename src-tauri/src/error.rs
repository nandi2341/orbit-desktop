use serde::{Deserialize, Serialize};
use std::fmt;

/// Structured error codes aligned with `src/services/errors.ts` (`RepositoryErrorCode`).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    NotFound,
    ValidationError,
    Conflict,
    StorageError,
    UnsupportedFormat,
    FileUnavailable,
    AudioDeviceError,
    AudioDecodeError,
}

impl ErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NotFound => "NOT_FOUND",
            Self::ValidationError => "VALIDATION_ERROR",
            Self::Conflict => "CONFLICT",
            Self::StorageError => "STORAGE_ERROR",
            Self::UnsupportedFormat => "UNSUPPORTED_FORMAT",
            Self::FileUnavailable => "FILE_UNAVAILABLE",
            Self::AudioDeviceError => "AUDIO_DEVICE_ERROR",
            Self::AudioDecodeError => "AUDIO_DECODE_ERROR",
        }
    }
}

/// Sanitized, typed error returned across Tauri IPC commands.
/// Never exposes raw SQL text, filesystem paths, or internal driver diagnostics.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entity: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

impl AppError {
    pub fn not_found(entity: &str, id: &str) -> Self {
        Self {
            code: ErrorCode::NotFound,
            message: format!("{entity} \"{id}\" was not found."),
            entity: Some(entity.to_string()),
            field: None,
            details: Some(id.to_string()),
        }
    }

    pub fn validation(entity: &str, field: &str, message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::ValidationError,
            message: message.into(),
            entity: Some(entity.to_string()),
            field: Some(field.to_string()),
            details: None,
        }
    }

    pub fn conflict(entity: &str, message: impl Into<String>, details: Option<String>) -> Self {
        Self {
            code: ErrorCode::Conflict,
            message: message.into(),
            entity: Some(entity.to_string()),
            field: None,
            details,
        }
    }

    pub fn storage(message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::StorageError,
            message: message.into(),
            entity: None,
            field: None,
            details: None,
        }
    }

    pub fn unsupported_format(entity: &str, message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::UnsupportedFormat,
            message: message.into(),
            entity: Some(entity.to_string()),
            field: None,
            details: None,
        }
    }

    pub fn file_unavailable(entity: &str, message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::FileUnavailable,
            message: message.into(),
            entity: Some(entity.to_string()),
            field: None,
            details: None,
        }
    }

    pub fn audio_device(message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::AudioDeviceError,
            message: message.into(),
            entity: Some("AudioDevice".to_string()),
            field: None,
            details: None,
        }
    }

    pub fn audio_decode(message: impl Into<String>) -> Self {
        Self {
            code: ErrorCode::AudioDecodeError,
            message: message.into(),
            entity: Some("AudioDecoder".to_string()),
            field: None,
            details: None,
        }
    }

    /// Maps low-level `rusqlite::Error` values to safe, user-facing `AppError` values
    /// without exposing SQL text or filesystem paths.
    pub fn from_sqlite(err: rusqlite::Error, context: &str) -> Self {
        match err {
            rusqlite::Error::SqliteFailure(sqlite_err, _) => match sqlite_err.code {
                rusqlite::ErrorCode::ConstraintViolation => {
                    Self::conflict(context, format!("{context} violates a data integrity constraint."), None)
                }
                rusqlite::ErrorCode::DatabaseBusy | rusqlite::ErrorCode::DatabaseLocked => {
                    Self::storage("Local database is temporarily busy. Please try again.")
                }
                rusqlite::ErrorCode::DiskFull => {
                    Self::storage("Not enough disk space to save changes.")
                }
                rusqlite::ErrorCode::ReadOnly => {
                    Self::storage("Local database is read-only and cannot be modified.")
                }
                rusqlite::ErrorCode::DatabaseCorrupt | rusqlite::ErrorCode::NotADatabase => {
                    Self::storage("Local database appears damaged. Your existing file has been preserved untouched.")
                }
                _ => Self::storage(format!("A local storage error occurred while processing {context}.")),
            },
            _ => Self::storage(format!("A local storage error occurred while processing {context}.")),
        }
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for AppError {}

pub type AppResult<T> = Result<T, AppError>;
