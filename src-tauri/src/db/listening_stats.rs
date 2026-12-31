use std::collections::{BTreeSet, HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use time::{Date, Duration, OffsetDateTime, UtcOffset};

use crate::error::{AppError, AppResult};
use crate::media::validate_artwork_cache_key;

const ENTITY: &str = "MusicListeningEvent";

pub const MIN_LISTENING_EVENT_MS: u64 = 10_000;
pub const SHORT_TRACK_DURATION_THRESHOLD_MS: u64 = 20_000;
pub const COMPLETED_PLAY_THRESHOLD_MS: u64 = 30_000;
pub const SESSION_GAP_MS: i64 = 1_800_000; // 30 minutes

const MAX_TOP_SONGS: usize = 10;
const MAX_TOP_ARTISTS: usize = 10;
const MAX_TOP_ALBUMS: usize = 10;
const MAX_TOP_GENRES: usize = 8;

const MIN_TZ_OFFSET_MINUTES: i32 = -14 * 60;
const MAX_TZ_OFFSET_MINUTES: i32 = 14 * 60;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ListeningStatsRange {
    Week,
    Month,
    AllTime,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ListeningStatsSourceFilter {
    All,
    Local,
    YoutubeMusic,
}

impl ListeningStatsSourceFilter {
    fn source_id(self) -> Option<&'static str> {
        match self {
            Self::All => None,
            Self::Local => Some("local"),
            Self::YoutubeMusic => Some("youtube_music"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ListeningStatsTopTrack {
    pub track_id: Option<String>,
    pub source_id: String,
    pub title: String,
    pub artist: String,
    pub artwork_cache_key: Option<String>,
    pub plays: i64,
    pub listened_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ListeningStatsSummary {
    pub range: ListeningStatsRange,
    pub source_filter: ListeningStatsSourceFilter,
    pub total_plays: i64,
    pub total_listened_ms: i64,
    pub previous_period_listened_ms: Option<i64>,
    pub explored_tracks: i64,
    pub unique_artists: i64,
    pub unique_albums: i64,
    pub top_track: Option<ListeningStatsTopTrack>,
    pub current_streak_days: i64,
    pub longest_streak_days: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ListeningStatsSessions {
    pub total_sessions: i64,
    pub avg_session_ms: i64,
    pub longest_session_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ListeningHeatmapCell {
    /// 0 = Monday .. 6 = Sunday
    pub day: u8,
    /// 0 = 00–04 Night, 1 = 04–08 Early, 2 = 08–12 Morn,
    /// 3 = 12–16 Midday, 4 = 16–20 Eve, 5 = 20–24 Late
    pub slot: u8,
    pub listened_ms: i64,
    pub plays: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TopSongEntry {
    pub track_id: Option<String>,
    pub source_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub artwork_cache_key: Option<String>,
    pub plays: i64,
    pub listened_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TopArtistEntry {
    pub artist: String,
    pub artwork_cache_key: Option<String>,
    pub plays: i64,
    pub listened_ms: i64,
    pub track_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TopAlbumEntry {
    pub album: String,
    pub artist: String,
    pub artwork_cache_key: Option<String>,
    pub plays: i64,
    pub listened_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TopGenreEntry {
    pub genre: String,
    pub plays: i64,
    pub listened_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ListeningStatsReport {
    pub summary: ListeningStatsSummary,
    pub sessions: ListeningStatsSessions,
    /// 7 rows (Mon..Sun) x 6 columns (00-04 .. 20-24)
    pub heatmap: Vec<Vec<ListeningHeatmapCell>>,
    pub top_songs: Vec<TopSongEntry>,
    pub top_artists: Vec<TopArtistEntry>,
    pub top_albums: Vec<TopAlbumEntry>,
    pub top_genres: Vec<TopGenreEntry>,
}

#[derive(Debug, Clone)]
pub struct RecordListeningEventInput {
    pub track_id: String,
    pub fallback_source_id: String,
    pub fallback_duration_ms: Option<u64>,
    pub started_at: i64,
    pub ended_at: i64,
    pub listened_ms: u64,
}

pub fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Ignores quick skips under 10s, unless the track is shorter than 20s and >= 50% was played.
pub fn should_record_listening_event(listened_ms: u64, duration_ms: Option<u64>) -> bool {
    if listened_ms == 0 {
        return false;
    }
    if listened_ms >= MIN_LISTENING_EVENT_MS {
        return true;
    }
    if let Some(dur) = duration_ms.filter(|&d| d > 0 && d < SHORT_TRACK_DURATION_THRESHOLD_MS) {
        return listened_ms.saturating_mul(2) >= dur;
    }
    false
}

/// Marks a listening event completed if listened >= 30s or >= 50% of the track's duration.
pub fn is_listening_event_completed(listened_ms: u64, duration_ms: Option<u64>) -> bool {
    if listened_ms >= COMPLETED_PLAY_THRESHOLD_MS {
        return true;
    }
    if let Some(dur) = duration_ms.filter(|&d| d > 0) {
        return listened_ms.saturating_mul(2) >= dur;
    }
    false
}

fn sanitize_artwork_key(raw: Option<String>) -> Option<String> {
    raw.and_then(|key| {
        let trimmed = key.trim();
        if validate_artwork_cache_key(trimmed).is_ok() {
            Some(trimmed.to_string())
        } else {
            None
        }
    })
}

/// Inserts a single validated listening event into `music_listening_events`.
/// Returns `Ok(Some(id))` if persisted, or `Ok(None)` if ignored by the minimum skip rule
/// or if the referenced track no longer exists.
///
/// Uses canonical metadata from `music_tracks` / `music_external_tracks` as snapshot fields
/// and NEVER stores stream URLs or temp file paths.
pub fn record_listening_event(
    conn: &mut Connection,
    input: &RecordListeningEventInput,
) -> AppResult<Option<i64>> {
    if input.listened_ms == 0 {
        return Ok(None);
    }

    let meta: Option<(
        String,
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<i64>,
    )> = conn
        .query_row(
            r#"
            SELECT t.source_id, t.title, t.artist_name, t.album_title, t.genre,
                   COALESCE(e.artwork_cache_key, t.artwork_cache_key), t.duration_ms
            FROM music_tracks t
            LEFT JOIN music_external_tracks e ON e.track_id = t.id
            WHERE t.id = ?1
            "#,
            params![input.track_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                ))
            },
        )
        .optional()
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let Some((source_id, title, artist, album, genre, raw_artwork_key, db_duration_ms)) = meta
    else {
        return Ok(None);
    };

    let effective_duration_ms = db_duration_ms
        .filter(|&d| d > 0)
        .map(|d| d as u64)
        .or_else(|| input.fallback_duration_ms.filter(|&d| d > 0));

    if !should_record_listening_event(input.listened_ms, effective_duration_ms) {
        return Ok(None);
    }

    let completed = is_listening_event_completed(input.listened_ms, effective_duration_ms);
    let safe_source_id = {
        let trimmed = source_id.trim();
        if trimmed.is_empty() {
            input.fallback_source_id.trim().to_string()
        } else {
            trimmed.to_string()
        }
    };
    let safe_title = title.trim();
    if safe_source_id.is_empty() || safe_title.is_empty() {
        return Ok(None);
    }

    let safe_artwork = sanitize_artwork_key(raw_artwork_key);
    let safe_genre = genre
        .as_deref()
        .map(str::trim)
        .filter(|g| !g.is_empty())
        .map(str::to_string);
    let ended_at = input.ended_at.max(0);
    let started_at = input.started_at.max(0).min(ended_at);
    let listened_ms = input.listened_ms.min(i64::MAX as u64) as i64;
    let duration_col = effective_duration_ms.map(|d| d.min(i64::MAX as u64) as i64);

    conn.execute(
        r#"
        INSERT INTO music_listening_events (
            track_id, source_id, title_snapshot, artist_snapshot, album_snapshot,
            genre_snapshot, artwork_cache_key, duration_ms, started_at, ended_at,
            listened_ms, completed
        )
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        "#,
        params![
            input.track_id,
            safe_source_id,
            safe_title,
            artist.trim(),
            album.trim(),
            safe_genre,
            safe_artwork,
            duration_col,
            started_at,
            ended_at,
            listened_ms,
            i64::from(completed),
        ],
    )
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    Ok(Some(conn.last_insert_rowid()))
}

struct LoadedEventRow {
    track_id: Option<String>,
    source_id: String,
    title: String,
    artist: String,
    album: String,
    genre: Option<String>,
    artwork_cache_key: Option<String>,
    artist_artwork_cache_key: Option<String>,
    started_at: i64,
    ended_at: i64,
    listened_ms: i64,
    completed: bool,
}

impl LoadedEventRow {
    fn track_key(&self) -> String {
        if let Some(tid) = self.track_id.as_deref() {
            tid.to_string()
        } else {
            format!(
                "deleted:{}:{}:{}",
                self.source_id,
                self.title.trim().to_lowercase(),
                self.artist.trim().to_lowercase()
            )
        }
    }
}

fn clamp_tz_offset(tz_offset_minutes: i32) -> UtcOffset {
    let clamped = tz_offset_minutes.clamp(MIN_TZ_OFFSET_MINUTES, MAX_TZ_OFFSET_MINUTES);
    UtcOffset::from_whole_seconds(clamped * 60).unwrap_or(UtcOffset::UTC)
}

fn epoch_ms_to_local(epoch_ms: i64, offset: UtcOffset) -> OffsetDateTime {
    let secs = epoch_ms.div_euclid(1_000);
    let nanos = epoch_ms.rem_euclid(1_000) * 1_000_000;
    let base = OffsetDateTime::from_unix_timestamp(secs).unwrap_or(OffsetDateTime::UNIX_EPOCH);
    (base + Duration::nanoseconds(nanos)).to_offset(offset)
}

fn local_day_start_ms(date: Date, offset: UtcOffset) -> i64 {
    date.midnight().assume_offset(offset).unix_timestamp() * 1_000
}

fn shift_date_days(date: Date, days_back: i64) -> Date {
    date - Duration::days(days_back)
}

fn compute_period_bounds(
    range: ListeningStatsRange,
    now_ms: i64,
    offset: UtcOffset,
) -> (Option<i64>, Option<(i64, i64)>) {
    let today = epoch_ms_to_local(now_ms, offset).date();
    match range {
        ListeningStatsRange::Week => {
            let cur_start = local_day_start_ms(shift_date_days(today, 6), offset);
            let prev_start = local_day_start_ms(shift_date_days(today, 13), offset);
            (Some(cur_start), Some((prev_start, cur_start)))
        }
        ListeningStatsRange::Month => {
            let cur_start = local_day_start_ms(shift_date_days(today, 29), offset);
            let prev_start = local_day_start_ms(shift_date_days(today, 59), offset);
            (Some(cur_start), Some((prev_start, cur_start)))
        }
        ListeningStatsRange::AllTime => (None, None),
    }
}

fn load_events(
    conn: &Connection,
    source_filter: ListeningStatsSourceFilter,
    start_ms_inclusive: Option<i64>,
    end_ms_exclusive: Option<i64>,
) -> AppResult<Vec<LoadedEventRow>> {
    let mut sql = String::from(
        r#"
        SELECT
            ev.track_id,
            ev.source_id,
            COALESCE(NULLIF(TRIM(t.title), ''), ev.title_snapshot) AS title,
            COALESCE(NULLIF(TRIM(t.artist_name), ''), ev.artist_snapshot) AS artist,
            COALESCE(NULLIF(TRIM(t.album_title), ''), ev.album_snapshot) AS album,
            COALESCE(NULLIF(TRIM(t.genre), ''), NULLIF(TRIM(ev.genre_snapshot), '')) AS genre,
            COALESCE(e.artwork_cache_key, t.artwork_cache_key, ev.artwork_cache_key) AS artwork_cache_key,
            ar.artwork_cache_key AS artist_artwork_cache_key,
            ev.started_at,
            ev.ended_at,
            ev.listened_ms,
            ev.completed
        FROM music_listening_events ev
        LEFT JOIN music_tracks t ON t.id = ev.track_id
        LEFT JOIN music_external_tracks e ON e.track_id = ev.track_id
        LEFT JOIN music_artists ar ON ar.id = t.artist_id
        WHERE 1 = 1
        "#,
    );

    let mut bind: Vec<rusqlite::types::Value> = Vec::new();
    if let Some(sid) = source_filter.source_id() {
        bind.push(rusqlite::types::Value::Text(sid.to_string()));
        sql.push_str(&format!(" AND ev.source_id = ?{}", bind.len()));
    }
    if let Some(start) = start_ms_inclusive {
        bind.push(rusqlite::types::Value::Integer(start));
        sql.push_str(&format!(" AND ev.started_at >= ?{}", bind.len()));
    }
    if let Some(end) = end_ms_exclusive {
        bind.push(rusqlite::types::Value::Integer(end));
        sql.push_str(&format!(" AND ev.started_at < ?{}", bind.len()));
    }
    sql.push_str(" ORDER BY ev.started_at ASC, ev.ended_at ASC, ev.id ASC");

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(bind), |r| {
            Ok(LoadedEventRow {
                track_id: r.get(0)?,
                source_id: r.get(1)?,
                title: r.get(2)?,
                artist: r.get(3)?,
                album: r.get(4)?,
                genre: r.get(5)?,
                artwork_cache_key: r.get(6)?,
                artist_artwork_cache_key: r.get(7)?,
                started_at: r.get(8)?,
                ended_at: r.get(9)?,
                listened_ms: r.get(10)?,
                completed: r.get::<_, i64>(11)? != 0,
            })
        })
        .map_err(|err| AppError::from_sqlite(err, ENTITY))?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
    }
    Ok(out)
}

fn sum_previous_period_listened_ms(
    conn: &Connection,
    source_filter: ListeningStatsSourceFilter,
    start_ms_inclusive: i64,
    end_ms_exclusive: i64,
) -> AppResult<i64> {
    let total: i64 = match source_filter.source_id() {
        Some(sid) => conn.query_row(
            r#"
            SELECT COALESCE(SUM(listened_ms), 0)
            FROM music_listening_events
            WHERE source_id = ?1 AND started_at >= ?2 AND started_at < ?3
            "#,
            params![sid, start_ms_inclusive, end_ms_exclusive],
            |r| r.get(0),
        ),
        None => conn.query_row(
            r#"
            SELECT COALESCE(SUM(listened_ms), 0)
            FROM music_listening_events
            WHERE started_at >= ?1 AND started_at < ?2
            "#,
            params![start_ms_inclusive, end_ms_exclusive],
            |r| r.get(0),
        ),
    }
    .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
    Ok(total)
}

fn compute_streaks(
    conn: &Connection,
    source_filter: ListeningStatsSourceFilter,
    now_ms: i64,
    offset: UtcOffset,
) -> AppResult<(i64, i64)> {
    let mut active_days: BTreeSet<Date> = BTreeSet::new();
    let mut push_ts = |ts: i64| {
        active_days.insert(epoch_ms_to_local(ts, offset).date());
    };

    match source_filter.source_id() {
        Some(sid) => {
            let mut stmt = conn
                .prepare(
                    "SELECT started_at FROM music_listening_events WHERE source_id = ?1 ORDER BY started_at ASC",
                )
                .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
            let rows = stmt
                .query_map(params![sid], |r| r.get::<_, i64>(0))
                .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
            for r in rows {
                push_ts(r.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
            }
        }
        None => {
            let mut stmt = conn
                .prepare("SELECT started_at FROM music_listening_events ORDER BY started_at ASC")
                .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
            let rows = stmt
                .query_map([], |r| r.get::<_, i64>(0))
                .map_err(|err| AppError::from_sqlite(err, ENTITY))?;
            for r in rows {
                push_ts(r.map_err(|err| AppError::from_sqlite(err, ENTITY))?);
            }
        }
    }

    if active_days.is_empty() {
        return Ok((0, 0));
    }

    let mut longest: i64 = 0;
    let mut run: i64 = 0;
    let mut prev: Option<Date> = None;
    for day in &active_days {
        if let Some(p) = prev {
            if p.next_day() == Some(*day) {
                run += 1;
            } else {
                run = 1;
            }
        } else {
            run = 1;
        }
        if run > longest {
            longest = run;
        }
        prev = Some(*day);
    }

    let today = epoch_ms_to_local(now_ms, offset).date();
    let anchor = if active_days.contains(&today) {
        Some(today)
    } else if let Some(yesterday) = today.previous_day() {
        if active_days.contains(&yesterday) {
            Some(yesterday)
        } else {
            None
        }
    } else {
        None
    };

    let mut current: i64 = 0;
    let mut cursor = anchor;
    while let Some(d) = cursor {
        if active_days.contains(&d) {
            current += 1;
            cursor = d.previous_day();
        } else {
            break;
        }
    }

    Ok((current, longest))
}

fn compute_sessions(events: &[LoadedEventRow]) -> ListeningStatsSessions {
    if events.is_empty() {
        return ListeningStatsSessions {
            total_sessions: 0,
            avg_session_ms: 0,
            longest_session_ms: 0,
        };
    }

    // `events` are sorted by (started_at ASC, ended_at ASC, id ASC).
    let mut total_sessions: i64 = 1;
    let mut cur_end = events[0].ended_at;
    let mut cur_listened = events[0].listened_ms;
    let mut total_session_ms: i64 = 0;
    let mut longest_session_ms: i64 = 0;

    for ev in &events[1..] {
        if ev.started_at.saturating_sub(cur_end) <= SESSION_GAP_MS {
            cur_end = cur_end.max(ev.ended_at);
            cur_listened = cur_listened.saturating_add(ev.listened_ms);
        } else {
            total_session_ms = total_session_ms.saturating_add(cur_listened);
            longest_session_ms = longest_session_ms.max(cur_listened);
            total_sessions += 1;
            cur_end = ev.ended_at;
            cur_listened = ev.listened_ms;
        }
    }

    total_session_ms = total_session_ms.saturating_add(cur_listened);
    longest_session_ms = longest_session_ms.max(cur_listened);
    let avg_session_ms = total_session_ms / total_sessions;

    ListeningStatsSessions {
        total_sessions,
        avg_session_ms,
        longest_session_ms,
    }
}

struct SongAcc {
    track_id: Option<String>,
    source_id: String,
    title: String,
    artist: String,
    album: String,
    artwork_cache_key: Option<String>,
    plays: i64,
    listened_ms: i64,
}

struct ArtistAcc {
    display_name: String,
    display_listened_ms: i64,
    artwork_cache_key: Option<String>,
    has_canonical_artist_art: bool,
    plays: i64,
    listened_ms: i64,
    tracks: HashSet<String>,
}

struct AlbumAcc {
    display_name: String,
    artist: String,
    artwork_cache_key: Option<String>,
    plays: i64,
    listened_ms: i64,
}

struct GenreAcc {
    display_name: String,
    plays: i64,
    listened_ms: i64,
}

fn aggregate_report(
    conn: &Connection,
    range: ListeningStatsRange,
    source_filter: ListeningStatsSourceFilter,
    tz_offset_minutes: i32,
    now_ms: i64,
) -> AppResult<ListeningStatsReport> {
    let offset = clamp_tz_offset(tz_offset_minutes);
    let (cur_start_opt, prev_bounds_opt) = compute_period_bounds(range, now_ms, offset);
    let cur_end_exclusive = match range {
        ListeningStatsRange::AllTime => None,
        ListeningStatsRange::Week | ListeningStatsRange::Month => Some(now_ms.saturating_add(1)),
    };

    let events = load_events(conn, source_filter, cur_start_opt, cur_end_exclusive)?;
    let previous_period_listened_ms = match prev_bounds_opt {
        Some((p_start, p_end)) => Some(sum_previous_period_listened_ms(
            conn,
            source_filter,
            p_start,
            p_end,
        )?),
        None => None,
    };
    let (current_streak_days, longest_streak_days) =
        compute_streaks(conn, source_filter, now_ms, offset)?;
    let sessions = compute_sessions(&events);

    let mut heatmap: Vec<Vec<ListeningHeatmapCell>> = (0..7u8)
        .map(|day| {
            (0..6u8)
                .map(|slot| ListeningHeatmapCell {
                    day,
                    slot,
                    listened_ms: 0,
                    plays: 0,
                })
                .collect()
        })
        .collect();

    let mut total_plays: i64 = 0;
    let mut total_listened_ms: i64 = 0;
    let mut songs: HashMap<String, SongAcc> = HashMap::new();
    let mut artists: HashMap<String, ArtistAcc> = HashMap::new();
    let mut albums: HashMap<String, AlbumAcc> = HashMap::new();
    let mut genres: HashMap<String, GenreAcc> = HashMap::new();

    for ev in &events {
        let play_inc = i64::from(ev.completed);
        total_plays += play_inc;
        total_listened_ms = total_listened_ms.saturating_add(ev.listened_ms);

        // Heatmap (7 days Mon..Sun x 6 4-hour slots in local timezone)
        let local_dt = epoch_ms_to_local(ev.started_at, offset);
        let day_idx = local_dt.weekday().number_days_from_monday() as usize;
        let slot_idx = (local_dt.hour() / 4) as usize;
        let cell = &mut heatmap[day_idx][slot_idx];
        cell.listened_ms = cell.listened_ms.saturating_add(ev.listened_ms);
        cell.plays += play_inc;

        // Songs
        let tkey = ev.track_key();
        let song = songs.entry(tkey.clone()).or_insert_with(|| SongAcc {
            track_id: ev.track_id.clone(),
            source_id: ev.source_id.clone(),
            title: ev.title.trim().to_string(),
            artist: ev.artist.trim().to_string(),
            album: ev.album.trim().to_string(),
            artwork_cache_key: sanitize_artwork_key(ev.artwork_cache_key.clone()),
            plays: 0,
            listened_ms: 0,
        });
        song.plays += play_inc;
        song.listened_ms = song.listened_ms.saturating_add(ev.listened_ms);
        if song.artwork_cache_key.is_none() {
            song.artwork_cache_key = sanitize_artwork_key(ev.artwork_cache_key.clone());
        }

        // Artists (deduplicated case-insensitively across Local & YouTube Music)
        let artist_trimmed = ev.artist.trim();
        if !artist_trimmed.is_empty() {
            let akey = artist_trimmed.to_lowercase();
            let canonical_art = sanitize_artwork_key(ev.artist_artwork_cache_key.clone());
            let fallback_art = sanitize_artwork_key(ev.artwork_cache_key.clone());
            let artist_entry = artists.entry(akey).or_insert_with(|| ArtistAcc {
                display_name: artist_trimmed.to_string(),
                display_listened_ms: 0,
                artwork_cache_key: canonical_art.clone().or_else(|| fallback_art.clone()),
                has_canonical_artist_art: canonical_art.is_some(),
                plays: 0,
                listened_ms: 0,
                tracks: HashSet::new(),
            });
            artist_entry.plays += play_inc;
            artist_entry.listened_ms = artist_entry.listened_ms.saturating_add(ev.listened_ms);
            artist_entry.tracks.insert(tkey.clone());
            if ev.listened_ms > artist_entry.display_listened_ms {
                artist_entry.display_listened_ms = ev.listened_ms;
                artist_entry.display_name = artist_trimmed.to_string();
            }
            if !artist_entry.has_canonical_artist_art {
                if let Some(art) = canonical_art {
                    artist_entry.artwork_cache_key = Some(art);
                    artist_entry.has_canonical_artist_art = true;
                } else if artist_entry.artwork_cache_key.is_none() {
                    artist_entry.artwork_cache_key = fallback_art;
                }
            }
        }

        // Albums (ignore empty/null)
        let album_trimmed = ev.album.trim();
        if !album_trimmed.is_empty() {
            let alb_key = album_trimmed.to_lowercase();
            let album_entry = albums.entry(alb_key).or_insert_with(|| AlbumAcc {
                display_name: album_trimmed.to_string(),
                artist: artist_trimmed.to_string(),
                artwork_cache_key: sanitize_artwork_key(ev.artwork_cache_key.clone()),
                plays: 0,
                listened_ms: 0,
            });
            album_entry.plays += play_inc;
            album_entry.listened_ms = album_entry.listened_ms.saturating_add(ev.listened_ms);
            if album_entry.artwork_cache_key.is_none() {
                album_entry.artwork_cache_key = sanitize_artwork_key(ev.artwork_cache_key.clone());
            }
            if album_entry.artist.is_empty() && !artist_trimmed.is_empty() {
                album_entry.artist = artist_trimmed.to_string();
            }
        }

        // Genres (ignore empty/null)
        if let Some(g_raw) = ev.genre.as_deref() {
            let g_trimmed = g_raw.trim();
            if !g_trimmed.is_empty() {
                let g_key = g_trimmed.to_lowercase();
                let genre_entry = genres.entry(g_key).or_insert_with(|| GenreAcc {
                    display_name: g_trimmed.to_string(),
                    plays: 0,
                    listened_ms: 0,
                });
                genre_entry.plays += play_inc;
                genre_entry.listened_ms = genre_entry.listened_ms.saturating_add(ev.listened_ms);
            }
        }
    }

    let explored_tracks = songs.len() as i64;
    let unique_artists = artists.len() as i64;
    let unique_albums = albums.len() as i64;

    let mut top_songs: Vec<TopSongEntry> = songs
        .into_values()
        .map(|s| TopSongEntry {
            track_id: s.track_id,
            source_id: s.source_id,
            title: s.title,
            artist: s.artist,
            album: s.album,
            artwork_cache_key: s.artwork_cache_key,
            plays: s.plays,
            listened_ms: s.listened_ms,
        })
        .collect();
    top_songs.sort_by(|a, b| {
        b.plays
            .cmp(&a.plays)
            .then_with(|| b.listened_ms.cmp(&a.listened_ms))
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });
    top_songs.truncate(MAX_TOP_SONGS);

    let top_track = top_songs.first().map(|s| ListeningStatsTopTrack {
        track_id: s.track_id.clone(),
        source_id: s.source_id.clone(),
        title: s.title.clone(),
        artist: s.artist.clone(),
        artwork_cache_key: s.artwork_cache_key.clone(),
        plays: s.plays,
        listened_ms: s.listened_ms,
    });

    let mut top_artists: Vec<TopArtistEntry> = artists
        .into_values()
        .map(|a| TopArtistEntry {
            artist: a.display_name,
            artwork_cache_key: a.artwork_cache_key,
            plays: a.plays,
            listened_ms: a.listened_ms,
            track_count: a.tracks.len() as i64,
        })
        .collect();
    top_artists.sort_by(|a, b| {
        b.plays
            .cmp(&a.plays)
            .then_with(|| b.listened_ms.cmp(&a.listened_ms))
            .then_with(|| a.artist.to_lowercase().cmp(&b.artist.to_lowercase()))
    });
    top_artists.truncate(MAX_TOP_ARTISTS);

    let mut top_albums: Vec<TopAlbumEntry> = albums
        .into_values()
        .map(|a| TopAlbumEntry {
            album: a.display_name,
            artist: a.artist,
            artwork_cache_key: a.artwork_cache_key,
            plays: a.plays,
            listened_ms: a.listened_ms,
        })
        .collect();
    top_albums.sort_by(|a, b| {
        b.plays
            .cmp(&a.plays)
            .then_with(|| b.listened_ms.cmp(&a.listened_ms))
            .then_with(|| a.album.to_lowercase().cmp(&b.album.to_lowercase()))
    });
    top_albums.truncate(MAX_TOP_ALBUMS);

    let mut top_genres: Vec<TopGenreEntry> = genres
        .into_values()
        .map(|g| TopGenreEntry {
            genre: g.display_name,
            plays: g.plays,
            listened_ms: g.listened_ms,
        })
        .collect();
    top_genres.sort_by(|a, b| {
        b.plays
            .cmp(&a.plays)
            .then_with(|| b.listened_ms.cmp(&a.listened_ms))
            .then_with(|| a.genre.to_lowercase().cmp(&b.genre.to_lowercase()))
    });
    top_genres.truncate(MAX_TOP_GENRES);

    let summary = ListeningStatsSummary {
        range,
        source_filter,
        total_plays,
        total_listened_ms,
        previous_period_listened_ms,
        explored_tracks,
        unique_artists,
        unique_albums,
        top_track,
        current_streak_days,
        longest_streak_days,
    };

    Ok(ListeningStatsReport {
        summary,
        sessions,
        heatmap,
        top_songs,
        top_artists,
        top_albums,
        top_genres,
    })
}

pub fn get_listening_stats_at(
    conn: &Connection,
    range: ListeningStatsRange,
    source_filter: ListeningStatsSourceFilter,
    tz_offset_minutes: i32,
    now_ms: i64,
) -> AppResult<ListeningStatsReport> {
    aggregate_report(conn, range, source_filter, tz_offset_minutes, now_ms)
}

pub fn get_listening_stats(
    conn: &Connection,
    range: ListeningStatsRange,
    source_filter: ListeningStatsSourceFilter,
    tz_offset_minutes: i32,
) -> AppResult<ListeningStatsReport> {
    get_listening_stats_at(conn, range, source_filter, tz_offset_minutes, now_epoch_ms())
}

pub fn get_listening_stats_summary_at(
    conn: &Connection,
    range: ListeningStatsRange,
    source_filter: ListeningStatsSourceFilter,
    tz_offset_minutes: i32,
    now_ms: i64,
) -> AppResult<ListeningStatsSummary> {
    Ok(get_listening_stats_at(conn, range, source_filter, tz_offset_minutes, now_ms)?.summary)
}

pub fn get_listening_stats_summary(
    conn: &Connection,
    range: ListeningStatsRange,
    source_filter: ListeningStatsSourceFilter,
    tz_offset_minutes: i32,
) -> AppResult<ListeningStatsSummary> {
    get_listening_stats_summary_at(conn, range, source_filter, tz_offset_minutes, now_epoch_ms())
}
