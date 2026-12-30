use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const PARSED_LYRICS_SCHEMA_VERSION: u32 = 1;
pub const MIN_LYRICS_OFFSET_MS: i64 = -60_000;
pub const MAX_LYRICS_OFFSET_MS: i64 = 60_000;
pub const MAX_RAW_LYRICS_BYTES: usize = 1_048_576; // 1 MiB safety cap for local/remote lyrics payloads.
const MAX_META_TEXT_LEN: usize = 512;
const MAX_DETAIL_LEN: usize = 1_000;

macro_rules! lyrics_string_enum {
    (
        $(#[$meta:meta])*
        pub enum $name:ident {
            $( $variant:ident => $db_val:literal ),+ $(,)?
        }
    ) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
        #[serde(rename_all = "snake_case")]
        pub enum $name {
            $( $variant ),+
        }

        impl $name {
            pub fn as_str(self) -> &'static str {
                match self {
                    $( Self::$variant => $db_val ),+
                }
            }

            pub fn from_db(value: &str) -> Result<Self, ()> {
                match value {
                    $( $db_val => Ok(Self::$variant), )+
                    _ => Err(()),
                }
            }
        }
    };
}

lyrics_string_enum! {
    /// Raw format identifier for stored or imported lyrics content.
    pub enum LyricsFormat {
        Plain => "plain",
        Lrc => "lrc",
        EnhancedLrc => "enhanced_lrc",
        Ttml => "ttml",
    }
}

lyrics_string_enum! {
    /// Synchronization granularity supported by a lyrics payload.
    pub enum LyricsSyncKind {
        None => "none",
        Plain => "plain",
        LineSynced => "line_synced",
        WordSynced => "word_synced",
    }
}

lyrics_string_enum! {
    /// Origin/provenance category for a track's lyrics record.
    pub enum LyricsSourceKind {
        UserCreated => "user_created",
        ClipboardPaste => "clipboard_paste",
        FileImport => "file_import",
        Embedded => "embedded",
        Sidecar => "sidecar",
        OnlineProvider => "online_provider",
    }
}

impl LyricsSourceKind {
    /// Returns `true` for origins that represent direct user action or authoring.
    pub fn is_user_origin(self) -> bool {
        matches!(
            self,
            Self::UserCreated | Self::ClipboardPaste | Self::FileImport
        )
    }
}

lyrics_string_enum! {
    /// Supporting evidence required before classifying a track as instrumental.
    /// Ambiguous embedded metadata or missing lyrics never qualify as instrumental evidence.
    pub enum LyricsInstrumentalEvidence {
        UserConfirmed => "user_confirmed",
        ProviderFlag => "provider_flag",
    }
}

/// Complete availability/classification status for a track's lyrics.
///
/// - `ProviderError` is strictly a transient runtime status and MUST NEVER be
///   persisted into SQLite or treated as an instrumental classification.
/// - `ProviderInstrumental` requires `ProviderFlag` evidence and, when provider
///   lookups are implemented (M.7.4), must only be trusted for a sufficiently
///   strong track match.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LyricsStatus {
    Available,
    ConfirmedInstrumental,
    ProviderInstrumental,
    Unavailable,
    ProviderError,
    UnsupportedFormat,
}

impl LyricsStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Available => "available",
            Self::ConfirmedInstrumental => "confirmed_instrumental",
            Self::ProviderInstrumental => "provider_instrumental",
            Self::Unavailable => "unavailable",
            Self::ProviderError => "provider_error",
            Self::UnsupportedFormat => "unsupported_format",
        }
    }

    /// Parses only durable statuses permitted in `music_track_lyrics`.
    /// Transient `provider_error` is deliberately rejected at the DB boundary.
    pub fn from_db(value: &str) -> Result<Self, ()> {
        match value {
            "available" => Ok(Self::Available),
            "confirmed_instrumental" => Ok(Self::ConfirmedInstrumental),
            "provider_instrumental" => Ok(Self::ProviderInstrumental),
            "unavailable" => Ok(Self::Unavailable),
            "unsupported_format" => Ok(Self::UnsupportedFormat),
            _ => Err(()),
        }
    }

    pub fn is_persistable(self) -> bool {
        !matches!(self, Self::ProviderError)
    }

    pub fn is_instrumental(self) -> bool {
        matches!(
            self,
            Self::ConfirmedInstrumental | Self::ProviderInstrumental
        )
    }

    pub fn is_available(self) -> bool {
        matches!(self, Self::Available)
    }
}

/// Normalized word- or syllable-level timing span inside a parsed lyrics line.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ParsedLyricsWord {
    pub start_ms: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_ms: Option<i64>,
    pub text: String,
}

/// Normalized line entry inside a parsed lyrics document.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ParsedLyricsLine {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_ms: Option<i64>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub words: Vec<ParsedLyricsWord>,
}

/// Format-independent parsed lyrics payload persisted in `parsed_json`.
/// Parsing itself belongs to M.7.2; this defines the canonical data contract.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ParsedLyrics {
    pub schema_version: u32,
    pub sync_kind: LyricsSyncKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    pub lines: Vec<ParsedLyricsLine>,
}

/// Provenance and attribution metadata associated with a lyrics record.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LyricsProvenance {
    pub provider_id: Option<String>,
    pub provider_name: Option<String>,
    pub provider_track_ref: Option<String>,
    pub source_ref: Option<String>,
    pub attribution: Option<String>,
    pub instrumental_evidence: Option<LyricsInstrumentalEvidence>,
}

/// Canonical domain model for a track's lyrics record.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrackLyricsRecord {
    pub track_id: String,
    pub status: LyricsStatus,
    pub sync_kind: LyricsSyncKind,
    pub raw_format: Option<LyricsFormat>,
    pub source_kind: LyricsSourceKind,
    pub raw_text: Option<String>,
    pub parsed: Option<ParsedLyrics>,
    pub language: Option<String>,
    pub offset_ms: i64,
    pub user_edited: bool,
    pub lock_auto_overwrite: bool,
    pub edited_at: Option<String>,
    pub provenance: LyricsProvenance,
    pub status_detail: Option<String>,
    pub last_checked_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl TrackLyricsRecord {
    /// Returns `true` if automated/online provider updates must not silently overwrite this record.
    pub fn is_protected_from_auto_overwrite(&self) -> bool {
        self.user_edited || self.lock_auto_overwrite
    }
}

/// Validated write input for inserting or replacing a track's durable lyrics record.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpsertTrackLyricsInput {
    pub track_id: String,
    pub status: LyricsStatus,
    pub sync_kind: LyricsSyncKind,
    pub raw_format: Option<LyricsFormat>,
    pub source_kind: LyricsSourceKind,
    pub raw_text: Option<String>,
    pub parsed: Option<ParsedLyrics>,
    pub language: Option<String>,
    #[serde(default)]
    pub offset_ms: i64,
    #[serde(default)]
    pub user_edited: bool,
    #[serde(default)]
    pub lock_auto_overwrite: bool,
    #[serde(default)]
    pub provenance: LyricsProvenance,
    pub status_detail: Option<String>,
    pub last_checked_at: Option<String>,
}

/// Result returned when applying a provider-originated update with overwrite protection enabled.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "outcome", content = "record", rename_all = "snake_case")]
pub enum LyricsUpsertOutcome {
    Saved(TrackLyricsRecord),
    SkippedProtected(TrackLyricsRecord),
}

const ENTITY: &str = "MusicTrackLyrics";

/// Validates domain invariants before persisting a lyrics record to SQLite.
pub fn validate_lyrics_input(input: &UpsertTrackLyricsInput) -> AppResult<()> {
    if input.track_id.trim().is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "trackId",
            "Track ID is required.",
        ));
    }

    if !input.status.is_persistable() {
        return Err(AppError::validation(
            ENTITY,
            "status",
            "Transient provider/network errors cannot be persisted as permanent lyrics status.",
        ));
    }

    if !(MIN_LYRICS_OFFSET_MS..=MAX_LYRICS_OFFSET_MS).contains(&input.offset_ms) {
        return Err(AppError::validation(
            ENTITY,
            "offsetMs",
            "Lyrics offset must be between -60000 and 60000 milliseconds.",
        ));
    }

    if let Some(raw) = input.raw_text.as_deref() {
        if raw.len() > MAX_RAW_LYRICS_BYTES {
            return Err(AppError::validation(
                ENTITY,
                "rawText",
                "Lyrics content exceeds the 1 MB safety limit.",
            ));
        }
    }

    check_opt_len("language", input.language.as_deref(), 64)?;
    check_opt_len(
        "providerId",
        input.provenance.provider_id.as_deref(),
        MAX_META_TEXT_LEN,
    )?;
    check_opt_len(
        "providerName",
        input.provenance.provider_name.as_deref(),
        MAX_META_TEXT_LEN,
    )?;
    check_opt_len(
        "providerTrackRef",
        input.provenance.provider_track_ref.as_deref(),
        MAX_META_TEXT_LEN,
    )?;
    check_opt_len(
        "sourceRef",
        input.provenance.source_ref.as_deref(),
        MAX_DETAIL_LEN,
    )?;
    check_opt_len(
        "attribution",
        input.provenance.attribution.as_deref(),
        MAX_DETAIL_LEN,
    )?;
    check_opt_len(
        "statusDetail",
        input.status_detail.as_deref(),
        MAX_DETAIL_LEN,
    )?;

    match input.status {
        LyricsStatus::Available => {
            if input.sync_kind == LyricsSyncKind::None {
                return Err(AppError::validation(
                    ENTITY,
                    "syncKind",
                    "Available lyrics must specify plain, line_synced, or word_synced.",
                ));
            }
            if input.provenance.instrumental_evidence.is_some() {
                return Err(AppError::validation(
                    ENTITY,
                    "instrumentalEvidence",
                    "Available lyrics must not carry instrumental evidence.",
                ));
            }
        }
        LyricsStatus::ConfirmedInstrumental => {
            if input.sync_kind != LyricsSyncKind::None {
                return Err(AppError::validation(
                    ENTITY,
                    "syncKind",
                    "Instrumental tracks must have sync_kind set to none.",
                ));
            }
            if input.provenance.instrumental_evidence
                != Some(LyricsInstrumentalEvidence::UserConfirmed)
            {
                return Err(AppError::validation(
                    ENTITY,
                    "instrumentalEvidence",
                    "Confirmed instrumental status requires user_confirmed evidence.",
                ));
            }
        }
        LyricsStatus::ProviderInstrumental => {
            if input.sync_kind != LyricsSyncKind::None {
                return Err(AppError::validation(
                    ENTITY,
                    "syncKind",
                    "Instrumental tracks must have sync_kind set to none.",
                ));
            }
            if input.provenance.instrumental_evidence
                != Some(LyricsInstrumentalEvidence::ProviderFlag)
            {
                return Err(AppError::validation(
                    ENTITY,
                    "instrumentalEvidence",
                    "Provider-indicated instrumental status requires provider_flag evidence.",
                ));
            }
        }
        LyricsStatus::Unavailable | LyricsStatus::UnsupportedFormat => {
            if input.sync_kind != LyricsSyncKind::None {
                return Err(AppError::validation(
                    ENTITY,
                    "syncKind",
                    "Unavailable or unsupported lyrics must have sync_kind set to none.",
                ));
            }
            if input.provenance.instrumental_evidence.is_some() {
                return Err(AppError::validation(
                    ENTITY,
                    "instrumentalEvidence",
                    "Unavailable or unsupported lyrics must not be marked as instrumental.",
                ));
            }
        }
        LyricsStatus::ProviderError => {
            // Already rejected above by `is_persistable()`.
            unreachable!()
        }
    }

    if let Some(parsed) = input.parsed.as_ref() {
        if parsed.schema_version != PARSED_LYRICS_SCHEMA_VERSION {
            return Err(AppError::validation(
                ENTITY,
                "parsed.schemaVersion",
                "Unsupported parsed lyrics schema version.",
            ));
        }
        if parsed.sync_kind != input.sync_kind {
            return Err(AppError::validation(
                ENTITY,
                "parsed.syncKind",
                "Parsed lyrics sync kind must match record sync kind.",
            ));
        }
        for line in &parsed.lines {
            if let (Some(start), Some(end)) = (line.start_ms, line.end_ms) {
                if end < start {
                    return Err(AppError::validation(
                        ENTITY,
                        "parsed.lines",
                        "Lyrics line end timestamp must not precede start timestamp.",
                    ));
                }
            }
            if let Some(start) = line.start_ms {
                if start < 0 {
                    return Err(AppError::validation(
                        ENTITY,
                        "parsed.lines",
                        "Lyrics line start timestamp must not be negative.",
                    ));
                }
            }
            for word in &line.words {
                if word.start_ms < 0 {
                    return Err(AppError::validation(
                        ENTITY,
                        "parsed.lines.words",
                        "Word timestamp must not be negative.",
                    ));
                }
                if let Some(end) = word.end_ms {
                    if end < word.start_ms {
                        return Err(AppError::validation(
                            ENTITY,
                            "parsed.lines.words",
                            "Word end timestamp must not precede start timestamp.",
                        ));
                    }
                }
            }
        }
    }

    Ok(())
}

fn check_opt_len(field: &str, value: Option<&str>, max_len: usize) -> AppResult<()> {
    if let Some(s) = value {
        if s.chars().count() > max_len {
            return Err(AppError::validation(
                ENTITY,
                field,
                format!("{field} is too long (max {max_len} characters)."),
            ));
        }
    }
    Ok(())
}
