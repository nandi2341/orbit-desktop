use rusqlite::{params, Connection, OptionalExtension, Transaction};

use crate::error::{AppError, AppResult};
use crate::lyrics::models::{
    validate_lyrics_input, LyricsFormat, LyricsInstrumentalEvidence, LyricsProvenance,
    LyricsSourceKind, LyricsStatus, LyricsSyncKind, LyricsUpsertOutcome, ParsedLyrics,
    TrackLyricsRecord, UpsertTrackLyricsInput, MAX_LYRICS_OFFSET_MS, MIN_LYRICS_OFFSET_MS,
};
use crate::validation::now_utc_iso;

const ENTITY: &str = "MusicTrackLyrics";

fn map_enum<T>(res: Result<T, ()>, col: usize, msg: &'static str) -> rusqlite::Result<T> {
    res.map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(col, rusqlite::types::Type::Text, msg.into())
    })
}

fn read_lyrics_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<TrackLyricsRecord> {
    let status = map_enum(
        LyricsStatus::from_db(&row.get::<_, String>(1)?),
        1,
        "Invalid lyrics status",
    )?;
    let sync_kind = map_enum(
        LyricsSyncKind::from_db(&row.get::<_, String>(2)?),
        2,
        "Invalid lyrics sync kind",
    )?;
    let raw_format = match row.get::<_, Option<String>>(3)? {
        Some(v) => Some(map_enum(
            LyricsFormat::from_db(&v),
            3,
            "Invalid lyrics format",
        )?),
        None => None,
    };
    let source_kind = map_enum(
        LyricsSourceKind::from_db(&row.get::<_, String>(4)?),
        4,
        "Invalid lyrics source kind",
    )?;
    let parsed_json: Option<String> = row.get(6)?;
    let parsed = match parsed_json {
        Some(json) => {
            let value: ParsedLyrics = serde_json::from_str(&json).map_err(|err| {
                rusqlite::Error::FromSqlConversionFailure(
                    6,
                    rusqlite::types::Type::Text,
                    Box::new(err),
                )
            })?;
            Some(value)
        }
        None => None,
    };
    let instrumental_evidence = match row.get::<_, Option<String>>(12)? {
        Some(v) => Some(map_enum(
            LyricsInstrumentalEvidence::from_db(&v),
            12,
            "Invalid instrumental evidence",
        )?),
        None => None,
    };

    Ok(TrackLyricsRecord {
        track_id: row.get(0)?,
        status,
        sync_kind,
        raw_format,
        source_kind,
        raw_text: row.get(5)?,
        parsed,
        language: row.get(7)?,
        offset_ms: row.get(8)?,
        user_edited: row.get::<_, i64>(9)? != 0,
        lock_auto_overwrite: row.get::<_, i64>(10)? != 0,
        edited_at: row.get(11)?,
        provenance: LyricsProvenance {
            provider_id: row.get(13)?,
            provider_name: row.get(14)?,
            provider_track_ref: row.get(15)?,
            source_ref: row.get(16)?,
            attribution: row.get(17)?,
            instrumental_evidence,
        },
        status_detail: row.get(18)?,
        last_checked_at: row.get(19)?,
        created_at: row.get(20)?,
        updated_at: row.get(21)?,
    })
}

const SELECT_COLUMNS: &str = r#"
    track_id, status, sync_kind, raw_format, source_kind,
    raw_text, parsed_json, language, offset_ms,
    user_edited, lock_auto_overwrite, edited_at,
    instrumental_evidence, provider_id, provider_name,
    provider_track_ref, source_ref, attribution,
    status_detail, last_checked_at, created_at, updated_at
"#;

fn clean_opt(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn get_track_lyrics_tx(
    tx: &Transaction<'_>,
    track_id: &str,
) -> AppResult<Option<TrackLyricsRecord>> {
    let sql = format!("SELECT {SELECT_COLUMNS} FROM music_track_lyrics WHERE track_id = ?1");
    tx.query_row(&sql, params![track_id], read_lyrics_row)
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

fn write_lyrics_tx(
    tx: &Transaction<'_>,
    input: &UpsertTrackLyricsInput,
) -> AppResult<TrackLyricsRecord> {
    let track_id = input.track_id.trim();
    let now = now_utc_iso();
    let parsed_json = match input.parsed.as_ref() {
        Some(p) => Some(serde_json::to_string(p).map_err(|_| {
            AppError::validation(ENTITY, "parsed", "Could not serialize parsed lyrics.")
        })?),
        None => None,
    };

    let edited_at = if input.user_edited {
        Some(now.clone())
    } else {
        None
    };

    let lock_auto = input.lock_auto_overwrite || input.user_edited;

    tx.execute(
        r#"
        INSERT INTO music_track_lyrics (
            track_id, status, sync_kind, raw_format, source_kind,
            raw_text, parsed_json, language, offset_ms,
            user_edited, lock_auto_overwrite, edited_at,
            instrumental_evidence, provider_id, provider_name,
            provider_track_ref, source_ref, attribution,
            status_detail, last_checked_at, created_at, updated_at
        )
        VALUES (
            ?1, ?2, ?3, ?4, ?5,
            ?6, ?7, ?8, ?9,
            ?10, ?11, ?12,
            ?13, ?14, ?15,
            ?16, ?17, ?18,
            ?19, ?20, ?21, ?21
        )
        ON CONFLICT(track_id) DO UPDATE SET
            status = excluded.status,
            sync_kind = excluded.sync_kind,
            raw_format = excluded.raw_format,
            source_kind = excluded.source_kind,
            raw_text = excluded.raw_text,
            parsed_json = excluded.parsed_json,
            language = excluded.language,
            offset_ms = excluded.offset_ms,
            user_edited = excluded.user_edited,
            lock_auto_overwrite = excluded.lock_auto_overwrite,
            edited_at = excluded.edited_at,
            instrumental_evidence = excluded.instrumental_evidence,
            provider_id = excluded.provider_id,
            provider_name = excluded.provider_name,
            provider_track_ref = excluded.provider_track_ref,
            source_ref = excluded.source_ref,
            attribution = excluded.attribution,
            status_detail = excluded.status_detail,
            last_checked_at = excluded.last_checked_at,
            updated_at = excluded.updated_at
        "#,
        params![
            track_id,
            input.status.as_str(),
            input.sync_kind.as_str(),
            input.raw_format.map(LyricsFormat::as_str),
            input.source_kind.as_str(),
            input.raw_text.as_deref(),
            parsed_json,
            clean_opt(input.language.as_deref()),
            input.offset_ms,
            if input.user_edited { 1_i64 } else { 0_i64 },
            if lock_auto { 1_i64 } else { 0_i64 },
            edited_at,
            input
                .provenance
                .instrumental_evidence
                .map(LyricsInstrumentalEvidence::as_str),
            clean_opt(input.provenance.provider_id.as_deref()),
            clean_opt(input.provenance.provider_name.as_deref()),
            clean_opt(input.provenance.provider_track_ref.as_deref()),
            clean_opt(input.provenance.source_ref.as_deref()),
            clean_opt(input.provenance.attribution.as_deref()),
            clean_opt(input.status_detail.as_deref()),
            clean_opt(input.last_checked_at.as_deref()),
            now,
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    get_track_lyrics_tx(tx, track_id)?.ok_or_else(|| AppError::not_found(ENTITY, track_id))
}

pub fn get_track_lyrics(conn: &Connection, track_id: &str) -> AppResult<Option<TrackLyricsRecord>> {
    let sql = format!("SELECT {SELECT_COLUMNS} FROM music_track_lyrics WHERE track_id = ?1");
    conn.query_row(&sql, params![track_id.trim()], read_lyrics_row)
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))
}

/// Inserts or replaces a track's lyrics record (explicit user/local write path).
/// Rejects transient `ProviderError` statuses and validates all domain invariants.
pub fn upsert_track_lyrics(
    conn: &mut Connection,
    input: &UpsertTrackLyricsInput,
) -> AppResult<TrackLyricsRecord> {
    validate_lyrics_input(input)?;
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let record = write_lyrics_tx(&tx, input)?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    Ok(record)
}

/// Writes a provider- or auto-fetched lyrics record ONLY when the existing row
/// is absent or not protected by `user_edited` / `lock_auto_overwrite`.
/// Prevents background/online refreshes from silently overwriting user edits.
pub fn apply_lyrics_if_unprotected(
    conn: &mut Connection,
    input: &UpsertTrackLyricsInput,
) -> AppResult<LyricsUpsertOutcome> {
    validate_lyrics_input(input)?;
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let track_id = input.track_id.trim();
    if let Some(existing) = get_track_lyrics_tx(&tx, track_id)? {
        if existing.is_protected_from_auto_overwrite() {
            tx.commit()
                .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
            return Ok(LyricsUpsertOutcome::SkippedProtected(existing));
        }
    }

    let record = write_lyrics_tx(&tx, input)?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    Ok(LyricsUpsertOutcome::Saved(record))
}

pub fn set_lyrics_offset(
    conn: &mut Connection,
    track_id: &str,
    offset_ms: i64,
) -> AppResult<TrackLyricsRecord> {
    let trimmed = track_id.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(
            ENTITY,
            "trackId",
            "Track ID is required.",
        ));
    }
    if !(MIN_LYRICS_OFFSET_MS..=MAX_LYRICS_OFFSET_MS).contains(&offset_ms) {
        return Err(AppError::validation(
            ENTITY,
            "offsetMs",
            "Lyrics offset must be between -60000 and 60000 milliseconds.",
        ));
    }
    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE music_track_lyrics SET offset_ms = ?1, updated_at = ?2 WHERE track_id = ?3",
            params![offset_ms, now, trimmed],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    if updated == 0 {
        return Err(AppError::not_found(ENTITY, trimmed));
    }
    get_track_lyrics(conn, trimmed)?.ok_or_else(|| AppError::not_found(ENTITY, trimmed))
}

pub fn set_lyrics_protection(
    conn: &mut Connection,
    track_id: &str,
    lock_auto_overwrite: bool,
) -> AppResult<TrackLyricsRecord> {
    let trimmed = track_id.trim();
    let now = now_utc_iso();
    let updated = conn
        .execute(
            "UPDATE music_track_lyrics SET lock_auto_overwrite = ?1, updated_at = ?2 WHERE track_id = ?3",
            params![if lock_auto_overwrite { 1_i64 } else { 0_i64 }, now, trimmed],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    if updated == 0 {
        return Err(AppError::not_found(ENTITY, trimmed));
    }
    get_track_lyrics(conn, trimmed)?.ok_or_else(|| AppError::not_found(ENTITY, trimmed))
}

pub fn delete_track_lyrics(conn: &mut Connection, track_id: &str) -> AppResult<bool> {
    let removed = conn
        .execute(
            "DELETE FROM music_track_lyrics WHERE track_id = ?1",
            params![track_id.trim()],
        )
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    Ok(removed > 0)
}
