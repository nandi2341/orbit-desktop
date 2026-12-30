use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension, Transaction};

use crate::error::{AppError, AppResult};
use crate::playback_models::{
    NavigationHistoryEntry, PlaybackEndedReason, PlaybackHistoryEntry, PlaybackItemAvailability,
    QueueItem, QueueLane, QueueSessionSnapshot, RecentlyPlayedEntry, RepeatMode,
    TrackPlayStatistics,
};
use crate::validation::{new_id, now_utc_iso};

pub const NAVIGATION_HISTORY_CAP: i64 = 100;
pub const RECENTLY_PLAYED_CAP: i64 = 100;
pub const PLAY_COUNT_THRESHOLD_MS: u64 = 30_000;
pub const PREVIOUS_RESTART_THRESHOLD_MS: u64 = 3_000;

const SESSION_ENTITY: &str = "MusicQueueSession";
const ITEM_ENTITY: &str = "MusicQueueItem";
const TRACK_ENTITY: &str = "MusicTrack";
const NAV_ENTITY: &str = "MusicNavigationHistory";
const PBH_ENTITY: &str = "MusicPlaybackHistory";
const RP_ENTITY: &str = "MusicRecentlyPlayed";
const STAT_ENTITY: &str = "MusicPlayStatistics";

fn map_enum<T>(res: Result<T, ()>, col: usize, msg: &'static str) -> rusqlite::Result<T> {
    res.map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(col, rusqlite::types::Type::Text, msg.into())
    })
}

fn ensure_session_row(tx: &Transaction<'_>, source_id: &str, now: &str) -> AppResult<()> {
    let exists: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM music_sources WHERE id = ?1",
            params![source_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    if exists.is_none() {
        return Err(AppError::not_found("MusicSource", source_id));
    }

    tx.execute(
        r#"
        INSERT OR IGNORE INTO music_queue_sessions
            (source_id, current_queue_item_id, current_track_id, current_snapshot_title,
             current_snapshot_artist, current_snapshot_duration_ms, position_ms,
             shuffle_enabled, repeat_mode, cycle_generation, history_pointer_id, updated_at)
        VALUES (?1, NULL, NULL, NULL, '', NULL, 0, 0, 'off', 0, NULL, ?2)
        "#,
        params![source_id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    Ok(())
}

fn map_availability_from_track(
    source_id: &str,
    in_library: bool,
    file_status: &str,
) -> PlaybackItemAvailability {
    if source_id == "youtube_music" {
        return if file_status == "ready" {
            PlaybackItemAvailability::Ready
        } else {
            PlaybackItemAvailability::Unavailable
        };
    }
    if !in_library {
        return PlaybackItemAvailability::Unavailable;
    }
    match file_status {
        "ready" => PlaybackItemAvailability::Ready,
        "missing" => PlaybackItemAvailability::Missing,
        "unsupported" => PlaybackItemAvailability::Unsupported,
        "corrupted" => PlaybackItemAvailability::Corrupted,
        _ => PlaybackItemAvailability::Unavailable,
    }
}

fn load_track_snapshot(
    tx: &Transaction<'_>,
    track_id: &str,
) -> AppResult<(
    String,
    String,
    Option<i64>,
    Option<String>,
    PlaybackItemAvailability,
)> {
    let row: Option<(String, String, String, Option<i64>, bool, String, Option<String>)> = tx
        .query_row(
            r#"
            SELECT t.source_id, t.title, t.artist_name, t.duration_ms, t.in_library, t.file_status,
                   (SELECT a.file_path FROM music_file_assets a
                    WHERE a.track_id = t.id ORDER BY a.is_primary DESC, a.created_at ASC LIMIT 1)
            FROM music_tracks t
            WHERE t.id = ?1
            "#,
            params![track_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get::<_, i64>(4)? != 0,
                    r.get(5)?,
                    r.get(6)?,
                ))
            },
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, TRACK_ENTITY))?;

    let (source_id, title, artist, duration_ms, in_library, file_status, file_path) =
        row.ok_or_else(|| AppError::not_found(TRACK_ENTITY, track_id))?;

    let availability = map_availability_from_track(&source_id, in_library, &file_status);
    Ok((title, artist, duration_ms, file_path, availability))
}

fn read_queue_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<QueueItem> {
    let lane = map_enum(
        QueueLane::from_db(&row.get::<_, String>(2)?),
        2,
        "Invalid queue lane",
    )?;
    let availability = map_enum(
        PlaybackItemAvailability::from_db(&row.get::<_, String>(12)?),
        12,
        "Invalid queue item availability",
    )?;
    Ok(QueueItem {
        id: row.get(0)?,
        source_id: row.get(1)?,
        lane,
        track_id: row.get(3)?,
        original_position: row.get(4)?,
        shuffle_position: row.get(5)?,
        cycle_generation: row.get(6)?,
        played_in_cycle: row.get::<_, i64>(7)? != 0,
        snapshot_title: row.get(8)?,
        snapshot_artist: row.get(9)?,
        snapshot_duration_ms: row.get(10)?,
        file_path_snapshot: row.get(11)?,
        availability,
        added_at: row.get(13)?,
    })
}

fn read_nav_entry(row: &rusqlite::Row<'_>) -> rusqlite::Result<NavigationHistoryEntry> {
    let availability = map_enum(
        PlaybackItemAvailability::from_db(&row.get::<_, String>(9)?),
        9,
        "Invalid navigation entry availability",
    )?;
    Ok(NavigationHistoryEntry {
        id: row.get(0)?,
        source_id: row.get(1)?,
        seq: row.get(2)?,
        track_id: row.get(3)?,
        queue_item_id: row.get(4)?,
        snapshot_title: row.get(5)?,
        snapshot_artist: row.get(6)?,
        snapshot_duration_ms: row.get(7)?,
        file_path_snapshot: row.get(8)?,
        availability,
        recorded_at: row.get(10)?,
    })
}

pub fn get_queue_snapshot(conn: &Connection, source_id: &str) -> AppResult<QueueSessionSnapshot> {
    let session = conn
        .query_row(
            r#"
            SELECT source_id, current_queue_item_id, current_track_id, current_snapshot_title,
                   current_snapshot_artist, current_snapshot_duration_ms, position_ms,
                   shuffle_enabled, repeat_mode, cycle_generation, history_pointer_id, updated_at
            FROM music_queue_sessions WHERE source_id = ?1
            "#,
            params![source_id],
            |row| {
                let repeat = map_enum(
                    RepeatMode::from_db(&row.get::<_, String>(8)?),
                    8,
                    "Invalid repeat mode",
                )?;
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, Option<i64>>(5)?,
                    row.get::<_, i64>(6)?,
                    row.get::<_, i64>(7)? != 0,
                    repeat,
                    row.get::<_, i64>(9)?,
                    row.get::<_, Option<String>>(10)?,
                    row.get::<_, String>(11)?,
                ))
            },
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?
        .ok_or_else(|| AppError::not_found(SESSION_ENTITY, source_id))?;

    let mut pri_stmt = conn
        .prepare(
            r#"
            SELECT id, source_id, lane, track_id, original_position, shuffle_position,
                   cycle_generation, played_in_cycle, snapshot_title, snapshot_artist,
                   snapshot_duration_ms, file_path_snapshot, availability, added_at
            FROM music_queue_items
            WHERE source_id = ?1 AND lane = 'priority'
            ORDER BY original_position ASC, id ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    let priority_items: Vec<QueueItem> = pri_stmt
        .query_map(params![source_id], read_queue_item)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?
        .collect::<Result<_, _>>()
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    let shuffle_enabled = session.7;
    let reg_sql = if shuffle_enabled {
        r#"
        SELECT id, source_id, lane, track_id, original_position, shuffle_position,
               cycle_generation, played_in_cycle, snapshot_title, snapshot_artist,
               snapshot_duration_ms, file_path_snapshot, availability, added_at
        FROM music_queue_items
        WHERE source_id = ?1 AND lane = 'regular'
        ORDER BY COALESCE(shuffle_position, original_position) ASC, original_position ASC, id ASC
        "#
    } else {
        r#"
        SELECT id, source_id, lane, track_id, original_position, shuffle_position,
               cycle_generation, played_in_cycle, snapshot_title, snapshot_artist,
               snapshot_duration_ms, file_path_snapshot, availability, added_at
        FROM music_queue_items
        WHERE source_id = ?1 AND lane = 'regular'
        ORDER BY original_position ASC, id ASC
        "#
    };
    let mut reg_stmt = conn
        .prepare(reg_sql)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    let regular_items: Vec<QueueItem> = reg_stmt
        .query_map(params![source_id], read_queue_item)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?
        .collect::<Result<_, _>>()
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    Ok(QueueSessionSnapshot {
        source_id: session.0,
        current_queue_item_id: session.1,
        current_track_id: session.2,
        current_snapshot_title: session.3,
        current_snapshot_artist: session.4,
        current_snapshot_duration_ms: session.5,
        position_ms: session.6,
        shuffle_enabled,
        repeat_mode: session.8,
        cycle_generation: session.9,
        history_pointer_id: session.10,
        priority_items,
        regular_items,
        updated_at: session.11,
    })
}

/// Appends a track to Priority (Play Next, FIFO) or Regular Queue (Add to Queue).
/// Never changes current track or truncates Navigation History.
pub fn enqueue_track(
    conn: &mut Connection,
    source_id: &str,
    track_id: &str,
    lane: QueueLane,
) -> AppResult<QueueItem> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    let now = now_utc_iso();
    ensure_session_row(&tx, source_id, &now)?;
    let (title, artist, duration_ms, file_path, availability) = load_track_snapshot(&tx, track_id)?;

    let (shuffle_enabled, cycle_gen): (bool, i64) = tx
        .query_row(
            "SELECT shuffle_enabled, cycle_generation FROM music_queue_sessions WHERE source_id = ?1",
            params![source_id],
            |r| Ok((r.get::<_, i64>(0)? != 0, r.get(1)?)),
        )
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;

    let next_orig: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(original_position) + 1, 0) FROM music_queue_items WHERE source_id = ?1 AND lane = ?2",
            params![source_id, lane.as_str()],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    let shuffle_pos: Option<i64> = if lane == QueueLane::Regular && shuffle_enabled {
        let next_shuf: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(COALESCE(shuffle_position, original_position)) + 1, 0) FROM music_queue_items WHERE source_id = ?1 AND lane = 'regular'",
                params![source_id],
                |r| r.get(0),
            )
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        Some(next_shuf)
    } else {
        None
    };

    let id = new_id("mqi");
    tx.execute(
        r#"
        INSERT INTO music_queue_items
            (id, source_id, lane, track_id, original_position, shuffle_position,
             cycle_generation, played_in_cycle, snapshot_title, snapshot_artist,
             snapshot_duration_ms, file_path_snapshot, availability, added_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?11, ?12, ?13)
        "#,
        params![
            id,
            source_id,
            lane.as_str(),
            track_id,
            next_orig,
            shuffle_pos,
            cycle_gen,
            title,
            artist,
            duration_ms,
            file_path,
            availability.as_str(),
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    tx.execute(
        "UPDATE music_queue_sessions SET updated_at = ?1 WHERE source_id = ?2",
        params![now, source_id],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    Ok(QueueItem {
        id,
        source_id: source_id.to_string(),
        lane,
        track_id: Some(track_id.to_string()),
        original_position: next_orig,
        shuffle_position: shuffle_pos,
        cycle_generation: cycle_gen,
        played_in_cycle: false,
        snapshot_title: title,
        snapshot_artist: artist,
        snapshot_duration_ms: duration_ms,
        file_path_snapshot: file_path,
        availability,
        added_at: now,
    })
}

/// Removes a single queue entry by unique Queue Item ID.
/// Does NOT stop playback if the removed entry was the current track (Decision #57).
pub fn remove_queue_item(
    conn: &mut Connection,
    source_id: &str,
    queue_item_id: &str,
) -> AppResult<QueueSessionSnapshot> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    let deleted = tx
        .execute(
            "DELETE FROM music_queue_items WHERE source_id = ?1 AND id = ?2",
            params![source_id, queue_item_id],
        )
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    if deleted == 0 {
        return Err(AppError::not_found(ITEM_ENTITY, queue_item_id));
    }

    let now = now_utc_iso();
    tx.execute(
        r#"
        UPDATE music_queue_sessions
        SET current_queue_item_id = CASE WHEN current_queue_item_id = ?2 THEN NULL ELSE current_queue_item_id END,
            updated_at = ?3
        WHERE source_id = ?1
        "#,
        params![source_id, queue_item_id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    get_queue_snapshot(conn, source_id)
}

/// Reorders entries within a lane.
/// When Shuffle is enabled on Regular Queue, modifies `shuffle_position` ONLY so `original_position`
/// is preserved intact (Decisions #11, #12).
pub fn reorder_queue_items(
    conn: &mut Connection,
    source_id: &str,
    lane: QueueLane,
    ordered_item_ids: &[String],
) -> AppResult<QueueSessionSnapshot> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    let now = now_utc_iso();
    ensure_session_row(&tx, source_id, &now)?;

    let shuffle_enabled: bool = tx
        .query_row(
            "SELECT shuffle_enabled FROM music_queue_sessions WHERE source_id = ?1",
            params![source_id],
            |r| Ok(r.get::<_, i64>(0)? != 0),
        )
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;

    let mut existing = HashSet::new();
    {
        let mut stmt = tx
            .prepare("SELECT id FROM music_queue_items WHERE source_id = ?1 AND lane = ?2")
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        let rows = stmt
            .query_map(params![source_id, lane.as_str()], |r| r.get::<_, String>(0))
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        for row in rows {
            existing.insert(row.map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?);
        }
    }

    let mut seen = HashSet::with_capacity(ordered_item_ids.len());
    for id in ordered_item_ids {
        if !existing.contains(id) {
            return Err(AppError::not_found(ITEM_ENTITY, id));
        }
        if !seen.insert(id.as_str()) {
            return Err(AppError::validation(
                ITEM_ENTITY,
                "orderedItemIds",
                "Duplicate queue item IDs are not allowed when reordering.",
            ));
        }
    }

    let update_shuffle = lane == QueueLane::Regular && shuffle_enabled;
    let sql = if update_shuffle {
        "UPDATE music_queue_items SET shuffle_position = ?1 WHERE source_id = ?2 AND lane = ?3 AND id = ?4"
    } else {
        "UPDATE music_queue_items SET original_position = ?1 WHERE source_id = ?2 AND lane = ?3 AND id = ?4"
    };
    let mut stmt = tx
        .prepare_cached(sql)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    for (idx, id) in ordered_item_ids.iter().enumerate() {
        stmt.execute(params![idx as i64, source_id, lane.as_str(), id])
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    }
    drop(stmt);

    tx.execute(
        "UPDATE music_queue_sessions SET updated_at = ?1 WHERE source_id = ?2",
        params![now, source_id],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    get_queue_snapshot(conn, source_id)
}

/// Moves a queue entry to `target_lane` at `target_index` (supports intra-lane and
/// cross-lane `Priority <-> Regular` drag-and-drop). Keeps unique `id` intact for duplicates.
pub fn move_queue_item(
    conn: &mut Connection,
    source_id: &str,
    queue_item_id: &str,
    target_lane: QueueLane,
    target_index: usize,
) -> AppResult<QueueSessionSnapshot> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    let now = now_utc_iso();
    ensure_session_row(&tx, source_id, &now)?;

    let shuffle_enabled: bool = tx
        .query_row(
            "SELECT shuffle_enabled FROM music_queue_sessions WHERE source_id = ?1",
            params![source_id],
            |r| Ok(r.get::<_, i64>(0)? != 0),
        )
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;

    let existing_lane_str: Option<String> = tx
        .query_row(
            "SELECT lane FROM music_queue_items WHERE source_id = ?1 AND id = ?2",
            params![source_id, queue_item_id],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    let Some(existing_lane_str) = existing_lane_str else {
        return Err(AppError::not_found(ITEM_ENTITY, queue_item_id));
    };
    let source_lane = map_enum(
        QueueLane::from_db(&existing_lane_str),
        0,
        "Invalid queue lane",
    )
    .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    let query_lane_ids = |tx: &Transaction<'_>, lane: QueueLane| -> AppResult<Vec<String>> {
        let sql = if lane == QueueLane::Regular && shuffle_enabled {
            "SELECT id FROM music_queue_items WHERE source_id = ?1 AND lane = ?2 ORDER BY COALESCE(shuffle_position, original_position) ASC, original_position ASC, id ASC"
        } else {
            "SELECT id FROM music_queue_items WHERE source_id = ?1 AND lane = ?2 ORDER BY original_position ASC, id ASC"
        };
        let mut stmt = tx
            .prepare(sql)
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        let ids = stmt
            .query_map(params![source_id, lane.as_str()], |r| r.get::<_, String>(0))
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        Ok(ids)
    };

    let mut target_ids = query_lane_ids(&tx, target_lane)?;
    target_ids.retain(|id| id != queue_item_id);
    let insert_at = target_index.min(target_ids.len());
    target_ids.insert(insert_at, queue_item_id.to_string());

    if source_lane != target_lane {
        let mut source_ids = query_lane_ids(&tx, source_lane)?;
        source_ids.retain(|id| id != queue_item_id);

        if target_lane == QueueLane::Priority {
            tx.execute(
                "UPDATE music_queue_items SET lane = 'priority', shuffle_position = NULL WHERE source_id = ?1 AND id = ?2",
                params![source_id, queue_item_id],
            )
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        } else {
            let max_orig: i64 = tx
                .query_row(
                    "SELECT COALESCE(MAX(original_position), -1) FROM music_queue_items WHERE source_id = ?1 AND lane = 'regular'",
                    params![source_id],
                    |r| r.get(0),
                )
                .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
            tx.execute(
                "UPDATE music_queue_items SET lane = 'regular', original_position = ?3, shuffle_position = ?4 WHERE source_id = ?1 AND id = ?2",
                params![
                    source_id,
                    queue_item_id,
                    max_orig + 1,
                    if shuffle_enabled {
                        Some(insert_at as i64)
                    } else {
                        None
                    }
                ],
            )
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        }

        let src_update_shuffle = source_lane == QueueLane::Regular && shuffle_enabled;
        let src_sql = if src_update_shuffle {
            "UPDATE music_queue_items SET shuffle_position = ?1 WHERE source_id = ?2 AND lane = ?3 AND id = ?4"
        } else {
            "UPDATE music_queue_items SET original_position = ?1 WHERE source_id = ?2 AND lane = ?3 AND id = ?4"
        };
        let mut src_stmt = tx
            .prepare_cached(src_sql)
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        for (idx, id) in source_ids.iter().enumerate() {
            src_stmt
                .execute(params![idx as i64, source_id, source_lane.as_str(), id])
                .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        }
    }

    let tgt_update_shuffle = target_lane == QueueLane::Regular && shuffle_enabled;
    let tgt_sql = if tgt_update_shuffle {
        "UPDATE music_queue_items SET shuffle_position = ?1 WHERE source_id = ?2 AND lane = ?3 AND id = ?4"
    } else {
        "UPDATE music_queue_items SET original_position = ?1 WHERE source_id = ?2 AND lane = ?3 AND id = ?4"
    };
    let mut tgt_stmt = tx
        .prepare_cached(tgt_sql)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    for (idx, id) in target_ids.iter().enumerate() {
        tgt_stmt
            .execute(params![idx as i64, source_id, target_lane.as_str(), id])
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    }
    drop(tgt_stmt);

    tx.execute(
        "UPDATE music_queue_sessions SET updated_at = ?1 WHERE source_id = ?2",
        params![now, source_id],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    get_queue_snapshot(conn, source_id)
}

/// Clears queue items in a specific lane or both lanes without interrupting the current track snapshot.
pub fn clear_queue(
    conn: &mut Connection,
    source_id: &str,
    lane: Option<QueueLane>,
) -> AppResult<QueueSessionSnapshot> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    let now = now_utc_iso();
    ensure_session_row(&tx, source_id, &now)?;

    match lane {
        Some(l) => {
            tx.execute(
                "DELETE FROM music_queue_items WHERE source_id = ?1 AND lane = ?2",
                params![source_id, l.as_str()],
            )
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        }
        None => {
            tx.execute(
                "DELETE FROM music_queue_items WHERE source_id = ?1",
                params![source_id],
            )
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        }
    }

    tx.execute(
        "UPDATE music_queue_sessions SET current_queue_item_id = NULL, updated_at = ?2 WHERE source_id = ?1",
        params![source_id, now],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;

    get_queue_snapshot(conn, source_id)
}

/// Lightweight deterministic PRNG (xorshift64*) for dependency-free Fisher-Yates shuffle.
fn deterministic_shuffle<T>(items: &mut [T], mut seed: u64) {
    if seed == 0 {
        seed = 0x9E37_79B9_7F4A_7C15;
    }
    for i in (1..items.len()).rev() {
        seed ^= seed >> 12;
        seed ^= seed << 25;
        seed ^= seed >> 27;
        let rnd = seed.wrapping_mul(0x2545_F491_4F6C_DD1D);
        let j = (rnd as usize) % (i + 1);
        items.swap(i, j);
    }
}

/// Toggles Shuffle mode on Regular Queue ONLY (Priority Queue unaffected).
/// Turning Shuffle ON pins the current Regular Queue item at index 0 and shuffles the remaining tail.
/// Turning Shuffle OFF clears `shuffle_position` and restores `original_position` order.
pub fn set_shuffle(
    conn: &mut Connection,
    source_id: &str,
    enabled: bool,
    seed: Option<u64>,
) -> AppResult<QueueSessionSnapshot> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    let now = now_utc_iso();
    ensure_session_row(&tx, source_id, &now)?;

    let current_item_id: Option<String> = tx
        .query_row(
            "SELECT current_queue_item_id FROM music_queue_sessions WHERE source_id = ?1",
            params![source_id],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;

    if !enabled {
        tx.execute(
            "UPDATE music_queue_items SET shuffle_position = NULL WHERE source_id = ?1 AND lane = 'regular'",
            params![source_id],
        )
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    } else {
        let mut played_ids: Vec<String> = Vec::new();
        let mut unplayed_ids: Vec<String> = Vec::new();
        let mut pinned_id: Option<String> = None;

        {
            let mut stmt = tx
                .prepare(
                    "SELECT id, played_in_cycle FROM music_queue_items WHERE source_id = ?1 AND lane = 'regular' ORDER BY original_position ASC, id ASC",
                )
                .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
            let rows = stmt
                .query_map(params![source_id], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? != 0))
                })
                .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
            for row in rows {
                let (id, played) = row.map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
                if current_item_id.as_deref() == Some(id.as_str()) {
                    pinned_id = Some(id);
                } else if played {
                    played_ids.push(id);
                } else {
                    unplayed_ids.push(id);
                }
            }
        }

        let rng_seed = seed.unwrap_or_else(|| {
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos() as u64)
                .unwrap_or(42)
        });
        deterministic_shuffle(&mut unplayed_ids, rng_seed);

        let mut order = Vec::with_capacity(played_ids.len() + unplayed_ids.len() + 1);
        if let Some(pin) = pinned_id {
            order.push(pin);
        }
        order.extend(unplayed_ids);
        order.extend(played_ids);

        let mut update = tx
            .prepare_cached(
                "UPDATE music_queue_items SET shuffle_position = ?1 WHERE source_id = ?2 AND lane = 'regular' AND id = ?3",
            )
            .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        for (idx, id) in order.iter().enumerate() {
            update
                .execute(params![idx as i64, source_id, id])
                .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        }
    }

    tx.execute(
        "UPDATE music_queue_sessions SET shuffle_enabled = ?1, updated_at = ?2 WHERE source_id = ?3",
        params![i64::from(enabled), now, source_id],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;

    get_queue_snapshot(conn, source_id)
}

pub fn set_repeat_mode(
    conn: &mut Connection,
    source_id: &str,
    repeat_mode: RepeatMode,
) -> AppResult<QueueSessionSnapshot> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    let now = now_utc_iso();
    ensure_session_row(&tx, source_id, &now)?;
    tx.execute(
        "UPDATE music_queue_sessions SET repeat_mode = ?1, updated_at = ?2 WHERE source_id = ?3",
        params![repeat_mode.as_str(), now, source_id],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    get_queue_snapshot(conn, source_id)
}

pub fn checkpoint_session_position(
    conn: &mut Connection,
    source_id: &str,
    position_ms: u64,
) -> AppResult<()> {
    let now = now_utc_iso();
    conn.execute(
        "UPDATE music_queue_sessions SET position_ms = ?1, updated_at = ?2 WHERE source_id = ?3",
        params![position_ms as i64, now, source_id],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    Ok(())
}

pub fn set_current_session_track(
    conn: &mut Connection,
    source_id: &str,
    queue_item_id: Option<&str>,
    track_id: Option<&str>,
    snapshot_title: Option<&str>,
    snapshot_artist: &str,
    snapshot_duration_ms: Option<i64>,
    position_ms: u64,
) -> AppResult<()> {
    let now = now_utc_iso();
    conn.execute(
        r#"
        UPDATE music_queue_sessions
        SET current_queue_item_id = ?1,
            current_track_id = ?2,
            current_snapshot_title = ?3,
            current_snapshot_artist = ?4,
            current_snapshot_duration_ms = ?5,
            position_ms = ?6,
            updated_at = ?7
        WHERE source_id = ?8
        "#,
        params![
            queue_item_id,
            track_id,
            snapshot_title,
            snapshot_artist,
            snapshot_duration_ms,
            position_ms as i64,
            now,
            source_id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    Ok(())
}

pub fn mark_queue_item_played(conn: &mut Connection, queue_item_id: &str) -> AppResult<()> {
    conn.execute(
        "UPDATE music_queue_items SET played_in_cycle = 1 WHERE id = ?1",
        params![queue_item_id],
    )
    .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    Ok(())
}

pub fn pop_priority_item(conn: &mut Connection, queue_item_id: &str) -> AppResult<()> {
    conn.execute(
        "DELETE FROM music_queue_items WHERE id = ?1 AND lane = 'priority'",
        params![queue_item_id],
    )
    .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
    Ok(())
}

/// Starts a fresh Repeat All cycle on Regular Queue, incrementing `cycle_generation`,
/// resetting `played_in_cycle = 0`, and reshuffling if Shuffle is active.
pub fn start_next_regular_cycle(
    conn: &mut Connection,
    source_id: &str,
    seed: Option<u64>,
) -> AppResult<QueueSessionSnapshot> {
    let (shuffle_enabled, next_gen) = {
        let tx = conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
        let now = now_utc_iso();
        ensure_session_row(&tx, source_id, &now)?;
        let (shuf, cur_gen): (bool, i64) = tx
            .query_row(
                "SELECT shuffle_enabled, cycle_generation FROM music_queue_sessions WHERE source_id = ?1",
                params![source_id],
                |r| Ok((r.get::<_, i64>(0)? != 0, r.get(1)?)),
            )
            .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
        let next_gen = cur_gen.saturating_add(1);
        tx.execute(
            "UPDATE music_queue_items SET played_in_cycle = 0, cycle_generation = ?2 WHERE source_id = ?1 AND lane = 'regular'",
            params![source_id, next_gen],
        )
        .map_err(|err| AppError::from_sqlite(err, ITEM_ENTITY))?;
        tx.execute(
            "UPDATE music_queue_sessions SET cycle_generation = ?2, current_queue_item_id = NULL, updated_at = ?3 WHERE source_id = ?1",
            params![source_id, next_gen, now],
        )
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
        tx.commit()
            .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
        (shuf, next_gen)
    };
    let _ = next_gen;

    if shuffle_enabled {
        set_shuffle(conn, source_id, true, seed)
    } else {
        get_queue_snapshot(conn, source_id)
    }
}

// --- Navigation History (separate from Playback History & Recently Played, cap=100 FIFO) ---

pub fn list_navigation_history(
    conn: &Connection,
    source_id: &str,
) -> AppResult<Vec<NavigationHistoryEntry>> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, source_id, seq, track_id, queue_item_id, snapshot_title, snapshot_artist,
                   snapshot_duration_ms, file_path_snapshot, availability, recorded_at
            FROM music_navigation_history
            WHERE source_id = ?1
            ORDER BY seq ASC
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;
    let rows = stmt
        .query_map(params![source_id], read_nav_entry)
        .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))
}

fn trim_navigation_history(tx: &Transaction<'_>, source_id: &str) -> AppResult<()> {
    let count: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM music_navigation_history WHERE source_id = ?1",
            params![source_id],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;

    if count <= NAVIGATION_HISTORY_CAP {
        return Ok(());
    }

    let overflow = count - NAVIGATION_HISTORY_CAP;
    tx.execute(
        r#"
        DELETE FROM music_navigation_history
        WHERE id IN (
            SELECT id FROM music_navigation_history
            WHERE source_id = ?1
            ORDER BY seq ASC
            LIMIT ?2
        )
        "#,
        params![source_id, overflow],
    )
    .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;

    // Preserve pointer integrity if the active pointer itself was trimmed.
    let ptr: Option<String> = tx
        .query_row(
            "SELECT history_pointer_id FROM music_queue_sessions WHERE source_id = ?1",
            params![source_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?
        .flatten();

    if let Some(pointer_id) = ptr {
        let still_exists: Option<i64> = tx
            .query_row(
                "SELECT 1 FROM music_navigation_history WHERE id = ?1",
                params![pointer_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;
        if still_exists.is_none() {
            let earliest: Option<String> = tx
                .query_row(
                    "SELECT id FROM music_navigation_history WHERE source_id = ?1 ORDER BY seq ASC LIMIT 1",
                    params![source_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;
            tx.execute(
                "UPDATE music_queue_sessions SET history_pointer_id = ?1 WHERE source_id = ?2",
                params![earliest, source_id],
            )
            .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
        }
    }

    Ok(())
}

/// Records a Navigation History entry after a track loads successfully.
/// - `truncate_forward = true` for direct selections (branches History, truncates forward entries).
/// - Skips creating consecutive duplicate entry when selecting the exact same current track.
pub fn record_navigation_entry(
    conn: &mut Connection,
    source_id: &str,
    track_id: &str,
    queue_item_id: Option<&str>,
    truncate_forward: bool,
) -> AppResult<NavigationHistoryEntry> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;
    let now = now_utc_iso();
    ensure_session_row(&tx, source_id, &now)?;
    let (title, artist, duration_ms, file_path, availability) = load_track_snapshot(&tx, track_id)?;

    let pointer_id: Option<String> = tx
        .query_row(
            "SELECT history_pointer_id FROM music_queue_sessions WHERE source_id = ?1",
            params![source_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?
        .flatten();

    if let Some(pid) = pointer_id.as_deref() {
        if let Some(current) = tx
            .query_row(
                r#"
                SELECT id, source_id, seq, track_id, queue_item_id, snapshot_title, snapshot_artist,
                       snapshot_duration_ms, file_path_snapshot, availability, recorded_at
                FROM music_navigation_history WHERE id = ?1
                "#,
                params![pid],
                read_nav_entry,
            )
            .optional()
            .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?
        {
            if truncate_forward {
                tx.execute(
                    "DELETE FROM music_navigation_history WHERE source_id = ?1 AND seq > ?2",
                    params![source_id, current.seq],
                )
                .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;
            }
            // Avoid consecutive duplicate entry for the exact same track.
            if current.track_id.as_deref() == Some(track_id) {
                tx.commit()
                    .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;
                return Ok(current);
            }
        }
    }

    let next_seq: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(seq) + 1, 1) FROM music_navigation_history WHERE source_id = ?1",
            params![source_id],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;

    let id = new_id("mnav");
    tx.execute(
        r#"
        INSERT INTO music_navigation_history
            (id, source_id, seq, track_id, queue_item_id, snapshot_title, snapshot_artist,
             snapshot_duration_ms, file_path_snapshot, availability, recorded_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        "#,
        params![
            id,
            source_id,
            next_seq,
            track_id,
            queue_item_id,
            title,
            artist,
            duration_ms,
            file_path,
            availability.as_str(),
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;

    tx.execute(
        "UPDATE music_queue_sessions SET history_pointer_id = ?1, updated_at = ?2 WHERE source_id = ?3",
        params![id, now, source_id],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;

    trim_navigation_history(&tx, source_id)?;
    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, NAV_ENTITY))?;

    Ok(NavigationHistoryEntry {
        id,
        source_id: source_id.to_string(),
        seq: next_seq,
        track_id: Some(track_id.to_string()),
        queue_item_id: queue_item_id.map(str::to_string),
        snapshot_title: title,
        snapshot_artist: artist,
        snapshot_duration_ms: duration_ms,
        file_path_snapshot: file_path,
        availability,
        recorded_at: now,
    })
}

pub fn set_navigation_pointer(
    conn: &mut Connection,
    source_id: &str,
    entry_id: &str,
) -> AppResult<()> {
    let now = now_utc_iso();
    conn.execute(
        "UPDATE music_queue_sessions SET history_pointer_id = ?1, updated_at = ?2 WHERE source_id = ?3",
        params![entry_id, now, source_id],
    )
    .map_err(|err| AppError::from_sqlite(err, SESSION_ENTITY))?;
    Ok(())
}

// --- Playback History, Recently Played (cap=100) & Play Count (30s threshold) ---

pub fn record_playback_start(
    conn: &mut Connection,
    source_id: &str,
    playback_instance_id: &str,
    track_id: &str,
) -> AppResult<PlaybackHistoryEntry> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;
    let now = now_utc_iso();
    ensure_session_row(&tx, source_id, &now)?;
    let (title, artist, duration_ms, _, _) = load_track_snapshot(&tx, track_id)?;

    // Idempotent insert by unique `playback_instance_id`.
    let existing: Option<PlaybackHistoryEntry> = tx
        .query_row(
            r#"
            SELECT id, source_id, playback_instance_id, track_id, snapshot_title, snapshot_artist,
                   snapshot_duration_ms, started_at, played_ms, counted_play, ended_reason
            FROM music_playback_history WHERE playback_instance_id = ?1
            "#,
            params![playback_instance_id],
            |r| {
                let ended = r
                    .get::<_, Option<String>>(10)?
                    .map(|s| map_enum(PlaybackEndedReason::from_db(&s), 10, "Invalid ended reason"))
                    .transpose()?;
                Ok(PlaybackHistoryEntry {
                    id: r.get(0)?,
                    source_id: r.get(1)?,
                    playback_instance_id: r.get(2)?,
                    track_id: r.get(3)?,
                    snapshot_title: r.get(4)?,
                    snapshot_artist: r.get(5)?,
                    snapshot_duration_ms: r.get(6)?,
                    started_at: r.get(7)?,
                    played_ms: r.get(8)?,
                    counted_play: r.get::<_, i64>(9)? != 0,
                    ended_reason: ended,
                })
            },
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;

    if let Some(entry) = existing {
        tx.commit()
            .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;
        return Ok(entry);
    }

    let id = new_id("mpbh");
    tx.execute(
        r#"
        INSERT INTO music_playback_history
            (id, source_id, playback_instance_id, track_id, snapshot_title, snapshot_artist,
             snapshot_duration_ms, started_at, played_ms, counted_play, ended_reason)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, 0, NULL)
        "#,
        params![
            id,
            source_id,
            playback_instance_id,
            track_id,
            title,
            artist,
            duration_ms,
            now
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;

    // Upsert Recently Played (one entry per logical track per source; moves replay to top).
    let next_seq: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(seq) + 1, 1) FROM music_recently_played WHERE source_id = ?1",
            params![source_id],
            |r| r.get(0),
        )
        .map_err(|err| AppError::from_sqlite(err, RP_ENTITY))?;

    tx.execute(
        r#"
        INSERT INTO music_recently_played
            (source_id, track_id, snapshot_title, snapshot_artist, snapshot_duration_ms, last_played_at, seq)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ON CONFLICT(source_id, track_id) DO UPDATE SET
            snapshot_title = excluded.snapshot_title,
            snapshot_artist = excluded.snapshot_artist,
            snapshot_duration_ms = excluded.snapshot_duration_ms,
            last_played_at = excluded.last_played_at,
            seq = excluded.seq
        "#,
        params![source_id, track_id, title, artist, duration_ms, now, next_seq],
    )
    .map_err(|err| AppError::from_sqlite(err, RP_ENTITY))?;

    // Cap Recently Played at 100 entries FIFO.
    tx.execute(
        r#"
        DELETE FROM music_recently_played
        WHERE source_id = ?1 AND track_id NOT IN (
            SELECT track_id FROM music_recently_played
            WHERE source_id = ?1
            ORDER BY seq DESC
            LIMIT ?2
        )
        "#,
        params![source_id, RECENTLY_PLAYED_CAP],
    )
    .map_err(|err| AppError::from_sqlite(err, RP_ENTITY))?;

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;

    Ok(PlaybackHistoryEntry {
        id,
        source_id: source_id.to_string(),
        playback_instance_id: playback_instance_id.to_string(),
        track_id: Some(track_id.to_string()),
        snapshot_title: title,
        snapshot_artist: artist,
        snapshot_duration_ms: duration_ms,
        started_at: now,
        played_ms: 0,
        counted_play: false,
        ended_reason: None,
    })
}

/// Records actual accumulated playback time for an instance.
/// Increments `music_play_statistics.play_count` at most ONCE per `playback_instance_id`
/// strictly when `played_ms >= 30_000`.
pub fn update_playback_progress_and_count(
    conn: &mut Connection,
    playback_instance_id: &str,
    played_ms: u64,
    ended_reason: Option<PlaybackEndedReason>,
) -> AppResult<bool> {
    let tx = conn
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;

    let row: Option<(Option<String>, i64, bool)> = tx
        .query_row(
            "SELECT track_id, played_ms, counted_play FROM music_playback_history WHERE playback_instance_id = ?1",
            params![playback_instance_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? != 0)),
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;

    let Some((track_id_opt, prev_ms, already_counted)) = row else {
        return Ok(false);
    };

    let new_played_ms = (played_ms as i64).max(prev_ms);
    let delta_ms = (new_played_ms - prev_ms).max(0);
    let should_count = !already_counted && (new_played_ms as u64) >= PLAY_COUNT_THRESHOLD_MS;
    let now = now_utc_iso();

    tx.execute(
        r#"
        UPDATE music_playback_history
        SET played_ms = ?1,
            counted_play = CASE WHEN ?2 THEN 1 ELSE counted_play END,
            ended_reason = COALESCE(?3, ended_reason)
        WHERE playback_instance_id = ?4
        "#,
        params![
            new_played_ms,
            should_count,
            ended_reason.map(|r| r.as_str()),
            playback_instance_id
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;

    if let Some(track_id) = track_id_opt {
        if delta_ms > 0 || should_count {
            tx.execute(
                r#"
                INSERT INTO music_play_statistics (track_id, play_count, total_played_ms, last_counted_at, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5)
                ON CONFLICT(track_id) DO UPDATE SET
                    play_count = music_play_statistics.play_count + excluded.play_count,
                    total_played_ms = music_play_statistics.total_played_ms + excluded.total_played_ms,
                    last_counted_at = COALESCE(excluded.last_counted_at, music_play_statistics.last_counted_at),
                    updated_at = excluded.updated_at
                "#,
                params![
                    track_id,
                    i64::from(should_count),
                    delta_ms,
                    if should_count { Some(now.as_str()) } else { None },
                    now
                ],
            )
            .map_err(|err| AppError::from_sqlite(err, STAT_ENTITY))?;
        }
    }

    tx.commit()
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;
    Ok(should_count)
}

pub fn list_playback_history(
    conn: &Connection,
    source_id: &str,
    limit: Option<i64>,
) -> AppResult<Vec<PlaybackHistoryEntry>> {
    let lim = limit.unwrap_or(50).clamp(1, 200);
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, source_id, playback_instance_id, track_id, snapshot_title, snapshot_artist,
                   snapshot_duration_ms, started_at, played_ms, counted_play, ended_reason
            FROM music_playback_history
            WHERE source_id = ?1
            ORDER BY started_at DESC, id DESC
            LIMIT ?2
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;
    let rows = stmt
        .query_map(params![source_id, lim], |r| {
            let ended = r
                .get::<_, Option<String>>(10)?
                .map(|s| map_enum(PlaybackEndedReason::from_db(&s), 10, "Invalid ended reason"))
                .transpose()?;
            Ok(PlaybackHistoryEntry {
                id: r.get(0)?,
                source_id: r.get(1)?,
                playback_instance_id: r.get(2)?,
                track_id: r.get(3)?,
                snapshot_title: r.get(4)?,
                snapshot_artist: r.get(5)?,
                snapshot_duration_ms: r.get(6)?,
                started_at: r.get(7)?,
                played_ms: r.get(8)?,
                counted_play: r.get::<_, i64>(9)? != 0,
                ended_reason: ended,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, PBH_ENTITY))
}

pub fn list_recently_played(
    conn: &Connection,
    source_id: &str,
    limit: Option<i64>,
) -> AppResult<Vec<RecentlyPlayedEntry>> {
    let lim = limit.unwrap_or(100).clamp(1, 100);
    let mut stmt = conn
        .prepare(
            r#"
            SELECT source_id, track_id, snapshot_title, snapshot_artist, snapshot_duration_ms, last_played_at, seq
            FROM music_recently_played
            WHERE source_id = ?1
            ORDER BY seq DESC
            LIMIT ?2
            "#,
        )
        .map_err(|err| AppError::from_sqlite(err, RP_ENTITY))?;
    let rows = stmt
        .query_map(params![source_id, lim], |r| {
            Ok(RecentlyPlayedEntry {
                source_id: r.get(0)?,
                track_id: r.get(1)?,
                snapshot_title: r.get(2)?,
                snapshot_artist: r.get(3)?,
                snapshot_duration_ms: r.get(4)?,
                last_played_at: r.get(5)?,
                seq: r.get(6)?,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, RP_ENTITY))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|err| AppError::from_sqlite(err, RP_ENTITY))
}

pub fn get_track_play_statistics(
    conn: &Connection,
    track_id: &str,
) -> AppResult<TrackPlayStatistics> {
    conn.query_row(
        "SELECT track_id, play_count, total_played_ms, last_counted_at, updated_at FROM music_play_statistics WHERE track_id = ?1",
        params![track_id],
        |r| {
            Ok(TrackPlayStatistics {
                track_id: r.get(0)?,
                play_count: r.get(1)?,
                total_played_ms: r.get(2)?,
                last_counted_at: r.get(3)?,
                updated_at: r.get(4)?,
            })
        },
    )
    .optional()
    .map_err(|err| AppError::from_sqlite(err, STAT_ENTITY))?
    .map_or_else(
        || {
            Ok(TrackPlayStatistics {
                track_id: track_id.to_string(),
                play_count: 0,
                total_played_ms: 0,
                last_counted_at: None,
                updated_at: now_utc_iso(),
            })
        },
        Ok,
    )
}
