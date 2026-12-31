use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use crate::audio::{AudioEngine, AudioEngineSnapshot, AudioPlaybackState};
use crate::db::{listening_stats, media as media_db, music, playback, youtube as yt_db, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::lyrics::http::CancellationToken;
use crate::music_models::{UpdateMusicSettingsInput, UpdateMusicSourcePreferenceInput};
use crate::playback_models::{
    PlaybackCoordinatorSnapshot, PlaybackEndedReason, PlaybackTransitionResult, QueueLane,
    RepeatMode, RuntimeEventOutcome, SourceSwitchResult,
};
use crate::validation::new_id;
use crate::youtube::{PreparedYouTubeStream, YouTubeMusicService};

pub const DEFAULT_SOURCE_ID: &str = "local";
pub const YOUTUBE_MUSIC_SOURCE_ID: &str = yt_db::YOUTUBE_MUSIC_SOURCE_ID;
pub const CHECKPOINT_INTERVAL_MS: u64 = 5_000;
pub const PRE_RESOLVE_LEAD_MS: u64 = 20_000;

/// Minimal port abstracting `YouTubeMusicService` so coordinator cancellation,
/// loading state, fallback duration, and pre-resolve can be tested deterministically.
pub trait YouTubePlaybackPort: Send + Sync {
    fn begin_active_token(&self) -> CancellationToken;
    fn cancel_active(&self);
    fn prepare_track(
        &self,
        video_id: &str,
        duration_hint_ms: Option<u64>,
        token: &CancellationToken,
    ) -> AppResult<PreparedYouTubeStream>;
    fn pre_resolve_next(&self, video_id: String);
}

impl YouTubePlaybackPort for YouTubeMusicService {
    fn begin_active_token(&self) -> CancellationToken {
        self.begin_active_token()
    }

    fn cancel_active(&self) {
        self.cancel_active();
    }

    fn prepare_track(
        &self,
        video_id: &str,
        duration_hint_ms: Option<u64>,
        token: &CancellationToken,
    ) -> AppResult<PreparedYouTubeStream> {
        self.prepare_track_for_playback(video_id, duration_hint_ms, token)
    }

    fn pre_resolve_next(&self, video_id: String) {
        self.pre_resolve_next(video_id);
    }
}

fn uses_native_audio_engine(source_id: &str) -> bool {
    source_id == DEFAULT_SOURCE_ID || source_id == YOUTUBE_MUSIC_SOURCE_ID
}

/// Minimal port abstracting M.3 `AudioEngine` so M.4 Coordinator logic can be
/// tested deterministically without real audio hardware.
pub trait PlaybackAudioPort: Send + Sync {
    fn load_track(&self, path: &str) -> AppResult<AudioEngineSnapshot>;
    fn play(&self) -> AppResult<AudioEngineSnapshot>;
    fn pause(&self) -> AppResult<AudioEngineSnapshot>;
    fn stop(&self) -> AppResult<AudioEngineSnapshot>;
    fn seek(&self, position_ms: u64) -> AppResult<AudioEngineSnapshot>;
    fn set_volume(&self, volume: f32, muted: bool) -> AppResult<AudioEngineSnapshot>;
    fn get_state(&self) -> AppResult<AudioEngineSnapshot>;
}

impl PlaybackAudioPort for AudioEngine {
    fn load_track(&self, path: &str) -> AppResult<AudioEngineSnapshot> {
        self.load(PathBuf::from(path))
    }

    fn play(&self) -> AppResult<AudioEngineSnapshot> {
        self.play()
    }

    fn pause(&self) -> AppResult<AudioEngineSnapshot> {
        self.pause()
    }

    fn stop(&self) -> AppResult<AudioEngineSnapshot> {
        self.stop()
    }

    fn seek(&self, position_ms: u64) -> AppResult<AudioEngineSnapshot> {
        self.seek(position_ms)
    }

    fn set_volume(&self, volume: f32, muted: bool) -> AppResult<AudioEngineSnapshot> {
        self.set_volume(volume, muted)
    }

    fn get_state(&self) -> AppResult<AudioEngineSnapshot> {
        self.get_state()
    }
}

struct RuntimeState {
    source_id: String,
    load_generation: u64,
    active_instance_id: Option<String>,
    handled_end_instance_id: Option<String>,
    current_track_id: Option<String>,
    current_file_path: Option<String>,
    current_duration_ms: Option<u64>,
    is_playing: bool,
    position_ms: u64,
    accumulated_play_ms: u64,
    checkpoint_elapsed_ms: u64,
    play_counted_for_instance: bool,
    restored_paused: bool,
    session_started_at_ms: Option<i64>,
    active_listened_ms: u64,
    session_flushed: bool,
    session_source_id: Option<String>,
    session_track_id: Option<String>,
}

impl Default for RuntimeState {
    fn default() -> Self {
        Self {
            source_id: DEFAULT_SOURCE_ID.to_string(),
            load_generation: 0,
            active_instance_id: None,
            handled_end_instance_id: None,
            current_track_id: None,
            current_file_path: None,
            current_duration_ms: None,
            is_playing: false,
            position_ms: 0,
            accumulated_play_ms: 0,
            checkpoint_elapsed_ms: 0,
            play_counted_for_instance: false,
            restored_paused: false,
            session_started_at_ms: None,
            active_listened_ms: 0,
            session_flushed: false,
            session_source_id: None,
            session_track_id: None,
        }
    }
}

#[derive(Clone)]
pub struct PlaybackCoordinator {
    db: AppDatabaseState,
    audio: Arc<dyn PlaybackAudioPort>,
    youtube: Option<Arc<dyn YouTubePlaybackPort>>,
    runtime: Arc<Mutex<RuntimeState>>,
}

impl PlaybackCoordinator {
    pub fn new(db: AppDatabaseState, audio: Arc<dyn PlaybackAudioPort>) -> Self {
        Self {
            db,
            audio,
            youtube: None,
            runtime: Arc::new(Mutex::new(RuntimeState::default())),
        }
    }

    pub fn with_youtube(mut self, youtube: Arc<dyn YouTubePlaybackPort>) -> Self {
        self.youtube = Some(youtube);
        self
    }

    fn bump_load_generation(&self) -> u64 {
        if let Some(yt) = self.youtube.as_ref() {
            yt.cancel_active();
        }
        self.runtime
            .lock()
            .map(|mut rt| {
                rt.load_generation = rt.load_generation.wrapping_add(1);
                rt.load_generation
            })
            .unwrap_or(0)
    }

    fn apply_duration_fallback(
        mut snap: AudioEngineSnapshot,
        fallback_duration_ms: Option<u64>,
    ) -> AudioEngineSnapshot {
        if snap.duration_ms.is_none() {
            snap.duration_ms = fallback_duration_ms;
        }
        if let Some(track) = snap.track.as_mut() {
            if track.duration_ms.is_none() {
                track.duration_ms = fallback_duration_ms;
            }
        }
        snap
    }

    fn resolve_track_media(
        &self,
        track_id: &str,
        file_path_hint: Option<&str>,
    ) -> AppResult<(String, Option<u64>, u64)> {
        let external = self
            .db
            .database()?
            .with_conn(|conn| yt_db::get_external_track_by_track_id(conn, track_id))?;

        if let Some(ext) = external {
            let yt = self.youtube.as_ref().ok_or_else(|| {
                AppError::file_unavailable(
                    "YouTubeMusic",
                    "YouTube Music playback service is not initialized.",
                )
            })?;
            let token = yt.begin_active_token();
            let gen = self
                .runtime
                .lock()
                .map(|mut rt| {
                    rt.load_generation = rt.load_generation.wrapping_add(1);
                    rt.load_generation
                })
                .unwrap_or(0);
            let dur_hint = ext.duration_ms.filter(|&d| d > 0).map(|d| d as u64);
            let prepared = yt.prepare_track(&ext.video_id, dur_hint, &token)?;
            let stale = token.is_cancelled()
                || self
                    .runtime
                    .lock()
                    .map(|rt| rt.load_generation != gen)
                    .unwrap_or(true);
            if stale {
                return Err(AppError::file_unavailable(
                    "YouTubeStream",
                    "Audio stream load was superseded by a newer track selection.",
                ));
            }
            let path_str = prepared.file_path.to_string_lossy().to_string();
            return Ok((path_str, prepared.duration_ms.or(dur_hint), gen));
        }

        // Local track: cancel any lingering YouTube resolve/download immediately.
        let gen = self.bump_load_generation();
        let resolved_path = match file_path_hint.map(str::trim).filter(|s| !s.is_empty()) {
            Some(p) => p.to_string(),
            None => self
                .db
                .database()?
                .with_conn(|conn| media_db::get_primary_asset_path(conn, track_id))?
                .ok_or_else(|| {
                    AppError::file_unavailable(
                        "MusicTrack",
                        "Selected track has no associated local file asset.",
                    )
                })?,
        };
        Ok((resolved_path, None, gen))
    }

    fn begin_new_instance(rt: &mut RuntimeState, track_id: String) -> String {
        let inst = new_id("pbi");
        rt.active_instance_id = Some(inst.clone());
        rt.handled_end_instance_id = None;
        rt.current_track_id = Some(track_id.clone());
        rt.accumulated_play_ms = 0;
        rt.checkpoint_elapsed_ms = 0;
        rt.play_counted_for_instance = false;
        rt.restored_paused = false;
        rt.session_started_at_ms = rt.is_playing.then(listening_stats::now_epoch_ms);
        rt.active_listened_ms = 0;
        rt.session_flushed = false;
        rt.session_source_id = Some(rt.source_id.clone());
        rt.session_track_id = Some(track_id);
        inst
    }

    fn flush_listening_event(&self) {
        let pending = {
            let Ok(mut rt) = self.runtime.lock() else {
                return;
            };
            if rt.session_flushed || rt.active_listened_ms == 0 {
                rt.session_flushed = true;
                rt.active_listened_ms = 0;
                rt.session_started_at_ms = None;
                return;
            }
            let Some(track_id) = rt.session_track_id.clone().or_else(|| rt.current_track_id.clone())
            else {
                rt.session_flushed = true;
                rt.active_listened_ms = 0;
                rt.session_started_at_ms = None;
                return;
            };
            let ended_at = listening_stats::now_epoch_ms();
            let started_at = rt.session_started_at_ms.unwrap_or(ended_at).min(ended_at);
            let listened_ms = rt.active_listened_ms;
            let fallback_source_id = rt
                .session_source_id
                .clone()
                .unwrap_or_else(|| rt.source_id.clone());
            let fallback_duration_ms = rt.current_duration_ms;

            rt.session_flushed = true;
            rt.active_listened_ms = 0;
            rt.session_started_at_ms = None;

            listening_stats::RecordListeningEventInput {
                track_id,
                fallback_source_id,
                fallback_duration_ms,
                started_at,
                ended_at,
                listened_ms,
            }
        };

        let _ = self.db.database().and_then(|db| {
            db.with_conn_mut(|conn| listening_stats::record_listening_event(conn, &pending))
        });
    }

    fn flush_instance_progress(
        &self,
        instance_id: Option<&str>,
        played_ms: u64,
        ended_reason: Option<PlaybackEndedReason>,
    ) {
        if let Some(inst) = instance_id {
            let _ = self.db.database().and_then(|db| {
                db.with_conn_mut(|conn| {
                    playback::update_playback_progress_and_count(
                        conn,
                        inst,
                        played_ms,
                        ended_reason,
                    )
                })
            });
        }
    }

    /// Restores saved session state from SQLite in PAUSED state — NEVER autoplays.
    pub fn restore_session(&self, source_id: &str) -> AppResult<PlaybackCoordinatorSnapshot> {
        let queue = self
            .db
            .database()?
            .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;

        let mut audio_snap = self
            .audio
            .get_state()
            .unwrap_or_else(|_| AudioEngineSnapshot::default());

        // Apply persisted SQLite volume/mute to CPAL immediately on restore (never autoplay).
        if uses_native_audio_engine(source_id) {
            if let Ok(sources) = self.db.database()?.with_conn(music::list_sources) {
                if let Some(src) = sources.into_iter().find(|s| s.id == source_id) {
                    let vol = (src.volume.clamp(0, 100) as f32) / 100.0;
                    if let Ok(updated) = self.audio.set_volume(vol, src.muted) {
                        audio_snap = updated;
                    }
                }
            }
        }

        let mut loaded_path: Option<String> = None;
        if let Some(track_id) = queue.current_track_id.as_deref() {
            // Try locating file path from queue or history snapshot.
            let candidate_path = queue
                .priority_items
                .iter()
                .chain(queue.regular_items.iter())
                .find(|i| i.track_id.as_deref() == Some(track_id))
                .and_then(|i| i.file_path_snapshot.clone())
                .or_else(|| {
                    self.db
                        .database()
                        .ok()
                        .and_then(|db| {
                            db.with_conn(|conn| playback::list_navigation_history(conn, source_id))
                                .ok()
                        })
                        .and_then(|hist| {
                            hist.into_iter()
                                .rev()
                                .find(|h| h.track_id.as_deref() == Some(track_id))
                                .and_then(|h| h.file_path_snapshot)
                        })
                });

            if let Some(path) = candidate_path {
                if let Ok(loaded) = self.audio.load_track(&path) {
                    loaded_path = Some(path);
                    audio_snap = if queue.position_ms > 0 {
                        self.audio.seek(queue.position_ms as u64).unwrap_or(loaded)
                    } else {
                        loaded
                    };
                    // Guarantee paused state on restore (never autoplay!).
                    if audio_snap.state == AudioPlaybackState::Playing {
                        audio_snap = self.audio.pause().unwrap_or(audio_snap);
                    }
                }
            }
        }

        let mut rt = self
            .runtime
            .lock()
            .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
        rt.source_id = source_id.to_string();
        rt.current_track_id = queue.current_track_id.clone();
        rt.current_file_path = loaded_path;
        rt.is_playing = false;
        rt.position_ms = queue.position_ms.max(0) as u64;
        rt.accumulated_play_ms = 0;
        rt.checkpoint_elapsed_ms = 0;
        rt.play_counted_for_instance = false;
        rt.active_instance_id = None;
        rt.handled_end_instance_id = None;
        rt.restored_paused = true;
        rt.session_started_at_ms = None;
        rt.active_listened_ms = 0;
        rt.session_flushed = false;
        rt.session_source_id = Some(source_id.to_string());
        rt.session_track_id = queue.current_track_id.clone();

        Ok(PlaybackCoordinatorSnapshot {
            queue,
            audio: audio_snap,
            playback_instance_id: None,
            accumulated_play_ms: 0,
            play_counted_for_instance: false,
            restored_paused: true,
        })
    }

    pub fn snapshot(&self, source_id: &str) -> AppResult<PlaybackCoordinatorSnapshot> {
        let queue = self
            .db
            .database()?
            .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;
        let audio = self
            .audio
            .get_state()
            .unwrap_or_else(|_| AudioEngineSnapshot::default());
        let rt = self
            .runtime
            .lock()
            .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
        Ok(PlaybackCoordinatorSnapshot {
            queue,
            audio,
            playback_instance_id: rt.active_instance_id.clone(),
            accumulated_play_ms: rt.accumulated_play_ms,
            play_counted_for_instance: rt.play_counted_for_instance,
            restored_paused: rt.restored_paused,
        })
    }

    /// Directly selects and loads a track.
    /// - Records Navigation History ONLY after successful load (even when paused).
    /// - Truncates forward Navigation History on direct selection.
    /// - Failed/unavailable tracks are never recorded in Navigation History.
    /// - Does NOT record Recently Played or Play Count unless `start_playing == true`.
    pub fn select_track_directly(
        &self,
        source_id: &str,
        track_id: &str,
        queue_item_id: Option<&str>,
        file_path: &str,
        start_playing: bool,
    ) -> AppResult<PlaybackTransitionResult> {
        // Flush previous instance progress before switching.
        let (prev_inst, prev_played) = {
            let rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            (rt.active_instance_id.clone(), rt.accumulated_play_ms)
        };
        self.flush_instance_progress(
            prev_inst.as_deref(),
            prev_played,
            Some(PlaybackEndedReason::Switched),
        );
        self.flush_listening_event();

        // Attempt audio load first — if it fails, do NOT record Navigation History!
        let mut audio_snap = self.audio.load_track(file_path)?;
        if start_playing {
            audio_snap = self.audio.play()?;
        }

        let new_inst = {
            let mut rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            rt.source_id = source_id.to_string();
            rt.current_file_path = Some(file_path.to_string());
            rt.current_duration_ms = audio_snap.duration_ms;
            rt.position_ms = 0;
            rt.is_playing = start_playing;
            Self::begin_new_instance(&mut rt, track_id.to_string())
        };

        let queue = self.db.database()?.with_conn_mut(|conn| {
            let nav = playback::record_navigation_entry(
                conn,
                source_id,
                track_id,
                queue_item_id,
                true, // direct selection truncates forward history
            )?;
            playback::set_current_session_track(
                conn,
                source_id,
                queue_item_id,
                Some(track_id),
                Some(&nav.snapshot_title),
                &nav.snapshot_artist,
                nav.snapshot_duration_ms,
                0,
            )?;
            if start_playing {
                playback::record_playback_start(conn, source_id, &new_inst, track_id)?;
            }
            playback::get_queue_snapshot(conn, source_id)
        })?;

        Ok(PlaybackTransitionResult {
            action: "direct_select".to_string(),
            queue,
            audio: Some(audio_snap),
            skipped_unavailable_count: 0,
            notification: None,
        })
    }

    /// Resolves an optional caller-supplied file path, falling back to either
    /// YouTube Music on-demand stream resolution (`StreamUrlCache` -> `yt-dlp` -> `StreamFileCache`)
    /// or the track's primary local `music_file_assets` path in SQLite.
    pub fn select_track_or_resolve(
        &self,
        source_id: &str,
        track_id: &str,
        queue_item_id: Option<&str>,
        file_path: Option<&str>,
        start_playing: bool,
    ) -> AppResult<PlaybackTransitionResult> {
        let (resolved_path, fallback_dur_ms, gen) =
            self.resolve_track_media(track_id, file_path)?;

        // Guard against race if another track selection arrived while preparing.
        let is_stale = self
            .runtime
            .lock()
            .map(|rt| rt.load_generation != gen)
            .unwrap_or(true);
        if is_stale {
            return Err(AppError::file_unavailable(
                "YouTubeStream",
                "Audio stream load was superseded by a newer track selection.",
            ));
        }

        let mut res = self.select_track_directly(
            source_id,
            track_id,
            queue_item_id,
            &resolved_path,
            start_playing,
        )?;
        if let Some(snap) = res.audio.take() {
            let patched = Self::apply_duration_fallback(snap, fallback_dur_ms);
            if let Ok(mut rt) = self.runtime.lock() {
                rt.current_duration_ms = patched.duration_ms;
            }
            res.audio = Some(patched);
        }
        Ok(res)
    }

    pub fn play_current(&self, source_id: &str) -> AppResult<PlaybackCoordinatorSnapshot> {
        let (inst_id, track_id, already_active) = {
            let mut rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            let Some(tid) = rt.current_track_id.clone() else {
                return Err(AppError::validation(
                    "PlaybackCoordinator",
                    "track",
                    "No track is currently selected for playback.",
                ));
            };
            let existing = rt.active_instance_id.clone();
            rt.is_playing = true;
            rt.restored_paused = false;
            let inst = existing
                .clone()
                .unwrap_or_else(|| Self::begin_new_instance(&mut rt, tid.clone()));
            if rt.session_flushed {
                rt.session_flushed = false;
                rt.active_listened_ms = 0;
                rt.session_started_at_ms = Some(listening_stats::now_epoch_ms());
                rt.session_source_id = Some(source_id.to_string());
                rt.session_track_id = Some(tid.clone());
            } else {
                rt.session_started_at_ms
                    .get_or_insert_with(listening_stats::now_epoch_ms);
                rt.session_source_id
                    .get_or_insert_with(|| source_id.to_string());
                rt.session_track_id.get_or_insert_with(|| tid.clone());
            }
            (inst, tid, existing.is_some())
        };

        let audio_snap = self.audio.play()?;
        let _ = already_active;
        // Idempotent by unique `playback_instance_id`: creates the Playback History & Recently Played
        // row the first time a paused selection actually starts playing, and is a no-op on resume.
        self.db.database()?.with_conn_mut(|conn| {
            playback::record_playback_start(conn, source_id, &inst_id, &track_id)?;
            Ok(())
        })?;

        let _ = audio_snap;
        self.snapshot(source_id)
    }

    pub fn pause_current(&self, source_id: &str) -> AppResult<PlaybackCoordinatorSnapshot> {
        let audio_snap = self.audio.pause()?;
        let (inst, played_ms, pos_ms) = {
            let mut rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            rt.is_playing = false;
            rt.position_ms = audio_snap.position_ms;
            rt.checkpoint_elapsed_ms = 0;
            (
                rt.active_instance_id.clone(),
                rt.accumulated_play_ms,
                rt.position_ms,
            )
        };

        self.flush_instance_progress(inst.as_deref(), played_ms, None);
        self.db
            .database()?
            .with_conn_mut(|conn| playback::checkpoint_session_position(conn, source_id, pos_ms))?;
        self.snapshot(source_id)
    }

    /// Accumulates **actual playing** delta (ignoring paused time!).
    /// Triggers Play Count at 30,000 ms (once per `playback_instance_id`)
    /// and SQLite position checkpoint every 5,000 ms.
    pub fn record_play_tick(
        &self,
        source_id: &str,
        delta_ms: u64,
        position_ms: u64,
    ) -> AppResult<bool> {
        let (inst, total_played, should_checkpoint, is_playing, duration_ms) = {
            let mut rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            if !rt.is_playing {
                return Ok(false);
            }
            rt.position_ms = position_ms;
            rt.accumulated_play_ms = rt.accumulated_play_ms.saturating_add(delta_ms);
            rt.active_listened_ms = rt.active_listened_ms.saturating_add(delta_ms);
            rt.session_started_at_ms
                .get_or_insert_with(listening_stats::now_epoch_ms);
            rt.checkpoint_elapsed_ms = rt.checkpoint_elapsed_ms.saturating_add(delta_ms);
            let do_cp = rt.checkpoint_elapsed_ms >= CHECKPOINT_INTERVAL_MS;
            if do_cp {
                rt.checkpoint_elapsed_ms = 0;
            }
            (
                rt.active_instance_id.clone(),
                rt.accumulated_play_ms,
                do_cp,
                rt.is_playing,
                rt.current_duration_ms,
            )
        };

        if !is_playing {
            return Ok(false);
        }

        // Pre-resolve the next YouTube Music queue track ~15–20s before EOF so transitions feel instant.
        if let (Some(yt), Some(dur)) = (self.youtube.as_ref(), duration_ms) {
            let remaining = dur.saturating_sub(position_ms);
            if dur > PRE_RESOLVE_LEAD_MS && remaining <= PRE_RESOLVE_LEAD_MS {
                if let Ok(db) = self.db.database() {
                    if let Ok(q) = db.with_conn(|conn| playback::get_queue_snapshot(conn, source_id))
                    {
                        let next_track_id = q
                            .priority_items
                            .first()
                            .and_then(|i| i.track_id.clone())
                            .or_else(|| {
                                q.regular_items
                                    .iter()
                                    .find(|i| !i.played_in_cycle)
                                    .and_then(|i| i.track_id.clone())
                            });
                        if let Some(next_tid) = next_track_id {
                            if let Ok(Some(ext)) = db.with_conn(|conn| {
                                yt_db::get_external_track_by_track_id(conn, &next_tid)
                            }) {
                                yt.pre_resolve_next(ext.video_id);
                            }
                        }
                    }
                }
            }
        }

        let mut counted_now = false;
        if let Some(inst_id) = inst.as_deref() {
            if total_played >= playback::PLAY_COUNT_THRESHOLD_MS || should_checkpoint {
                counted_now = self.db.database()?.with_conn_mut(|conn| {
                    let counted = playback::update_playback_progress_and_count(
                        conn,
                        inst_id,
                        total_played,
                        None,
                    )?;
                    if should_checkpoint {
                        playback::checkpoint_session_position(conn, source_id, position_ms)?;
                    }
                    Ok(counted)
                })?;
                if counted_now {
                    if let Ok(mut rt) = self.runtime.lock() {
                        rt.play_counted_for_instance = true;
                    }
                }
            }
        }
        Ok(counted_now)
    }

    pub fn active_source_id(&self) -> String {
        self.runtime
            .lock()
            .map(|rt| rt.source_id.clone())
            .unwrap_or_else(|_| DEFAULT_SOURCE_ID.to_string())
    }

    pub fn is_playing(&self) -> bool {
        self.runtime.lock().map(|rt| rt.is_playing).unwrap_or(false)
    }

    pub fn active_listened_ms(&self) -> u64 {
        self.runtime
            .lock()
            .map(|rt| rt.active_listened_ms)
            .unwrap_or(0)
    }

    pub fn current_audio_position_ms(&self) -> u64 {
        self.audio
            .get_state()
            .map(|s| s.position_ms)
            .unwrap_or_else(|_| self.runtime.lock().map(|rt| rt.position_ms).unwrap_or(0))
    }

    pub fn stop_current(&self, source_id: &str) -> AppResult<PlaybackCoordinatorSnapshot> {
        let _ = self.bump_load_generation();
        let _ = self.audio.stop()?;
        let (inst, played_ms) = {
            let mut rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            rt.is_playing = false;
            rt.position_ms = 0;
            rt.checkpoint_elapsed_ms = 0;
            (rt.active_instance_id.clone(), rt.accumulated_play_ms)
        };
        self.flush_instance_progress(
            inst.as_deref(),
            played_ms,
            Some(PlaybackEndedReason::Stopped),
        );
        self.flush_listening_event();
        self.db
            .database()?
            .with_conn_mut(|conn| playback::checkpoint_session_position(conn, source_id, 0))?;
        self.snapshot(source_id)
    }

    pub fn seek_current(
        &self,
        source_id: &str,
        position_ms: u64,
    ) -> AppResult<PlaybackCoordinatorSnapshot> {
        let audio_snap = self.audio.seek(position_ms)?;
        if let Ok(mut rt) = self.runtime.lock() {
            rt.position_ms = audio_snap.position_ms;
            rt.checkpoint_elapsed_ms = 0;
        }
        self.db.database()?.with_conn_mut(|conn| {
            playback::checkpoint_session_position(conn, source_id, audio_snap.position_ms)
        })?;
        self.snapshot(source_id)
    }

    /// Switches active source while strictly isolating queues, playback state, and volume.
    /// - Pauses previously active source and checkpoints its position.
    /// - Never auto-starts playback on the newly selected source.
    /// - Never auto-switches when a source disconnects or becomes unavailable.
    pub fn switch_source(&self, target_source_id: &str) -> AppResult<SourceSwitchResult> {
        let target_id = target_source_id.trim();
        if target_id.is_empty() {
            return Err(AppError::validation(
                "PlaybackCoordinator",
                "sourceId",
                "Target source ID must not be empty.",
            ));
        }

        let target_source = self
            .db
            .database()?
            .with_conn(music::list_sources)?
            .into_iter()
            .find(|s| s.id == target_id)
            .ok_or_else(|| AppError::not_found("MusicSource", target_id))?;

        let (prev_source_id, was_playing, prev_inst, prev_played, prev_pos) = {
            let rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            (
                rt.source_id.clone(),
                rt.is_playing,
                rt.active_instance_id.clone(),
                rt.accumulated_play_ms,
                rt.position_ms,
            )
        };

        let mut paused_previous = false;
        let mut save_pos = prev_pos;
        if prev_source_id != target_id {
            let _ = self.bump_load_generation();
            if uses_native_audio_engine(&prev_source_id) {
                if let Ok(snap) = self.audio.pause() {
                    save_pos = snap.position_ms;
                    paused_previous = was_playing;
                }
            } else {
                paused_previous = was_playing;
            }
            self.flush_instance_progress(
                prev_inst.as_deref(),
                prev_played,
                Some(PlaybackEndedReason::Switched),
            );
            self.flush_listening_event();
            let _ = self.db.database()?.with_conn_mut(|conn| {
                playback::checkpoint_session_position(conn, &prev_source_id, save_pos)
            });
        }

        // Persist active source preference.
        self.db.database()?.with_conn_mut(|conn| {
            music::update_music_settings(
                conn,
                UpdateMusicSettingsInput {
                    active_source_id: Some(target_id.to_string()),
                    eco_mode: None,
                    crossfade_enabled: None,
                    crossfade_duration_ms: None,
                    watcher_enabled: None,
                    windows_media_enabled: None,
                    output_device_id: None,
                    library_view_mode: None,
                },
            )
        })?;

        // Apply independent saved volume when activating native audio output.
        if uses_native_audio_engine(target_id) {
            let vol = (target_source.volume.clamp(0, 100) as f32) / 100.0;
            let _ = self.audio.set_volume(vol, target_source.muted);
        }

        // Restore target source session strictly in PAUSED state (no autoplay).
        let snap = self.restore_session(target_id)?;
        Ok(SourceSwitchResult {
            previous_source_id: prev_source_id,
            active_source_id: target_id.to_string(),
            paused_previous,
            volume: target_source.volume,
            muted: target_source.muted,
            snapshot: snap,
        })
    }

    /// Updates volume/mute for a specific source without affecting any other source.
    pub fn set_source_volume(
        &self,
        source_id: &str,
        volume: i64,
        muted: Option<bool>,
    ) -> AppResult<(i64, bool)> {
        let updated = self.db.database()?.with_conn_mut(|conn| {
            music::update_source_preference(
                conn,
                source_id,
                UpdateMusicSourcePreferenceInput {
                    volume: Some(volume),
                    muted,
                },
            )
        })?;

        // Push to native audio engine only when changing the currently active native source.
        if uses_native_audio_engine(source_id) && self.active_source_id() == source_id {
            let norm = (updated.volume.clamp(0, 100) as f32) / 100.0;
            let _ = self.audio.set_volume(norm, updated.muted);
        }
        Ok((updated.volume, updated.muted))
    }

    /// Routes events emitted by the native `AudioEngine` actor into coordinator state.
    /// Safe to call from `PlaybackRuntime` (never called synchronously inside `orbit-audio-actor`).
    pub fn handle_runtime_audio_event(
        &self,
        snap: &AudioEngineSnapshot,
    ) -> AppResult<RuntimeEventOutcome> {
        let (active_source, active_inst, cur_path, was_playing, played_ms, prev_pos) = {
            let rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            (
                rt.source_id.clone(),
                rt.active_instance_id.clone(),
                rt.current_file_path.clone(),
                rt.is_playing,
                rt.accumulated_play_ms,
                rt.position_ms,
            )
        };

        // Ignore native engine events while a non-native source (e.g. windows_media/deprecated spotify) is selected.
        if !uses_native_audio_engine(&active_source) {
            return Ok(RuntimeEventOutcome {
                transitioned: false,
                state_changed: false,
                action: Some("ignored_non_local_source".to_string()),
                snapshot: None,
            });
        }

        // Device disconnection: auto-pause, preserve position, never auto-resume or auto-switch.
        if snap.device_disconnected {
            if let Ok(mut rt) = self.runtime.lock() {
                rt.is_playing = false;
                rt.position_ms = snap.position_ms;
                rt.checkpoint_elapsed_ms = 0;
            }
            self.flush_instance_progress(active_inst.as_deref(), played_ms, None);
            let _ = self.db.database().and_then(|db| {
                db.with_conn_mut(|conn| {
                    playback::checkpoint_session_position(conn, &active_source, snap.position_ms)
                })
            });
            return Ok(RuntimeEventOutcome {
                transitioned: false,
                state_changed: was_playing || prev_pos != snap.position_ms,
                action: Some("device_disconnected_auto_paused".to_string()),
                snapshot: self.snapshot(&active_source).ok(),
            });
        }

        match snap.state {
            AudioPlaybackState::Playing => {
                if let Ok(mut rt) = self.runtime.lock() {
                    rt.is_playing = true;
                    rt.position_ms = snap.position_ms;
                }
                Ok(RuntimeEventOutcome {
                    transitioned: false,
                    state_changed: !was_playing,
                    action: Some("playing".to_string()),
                    snapshot: if !was_playing {
                        self.snapshot(&active_source).ok()
                    } else {
                        None
                    },
                })
            }
            AudioPlaybackState::Paused | AudioPlaybackState::Stopped | AudioPlaybackState::Idle => {
                if let Ok(mut rt) = self.runtime.lock() {
                    rt.is_playing = false;
                    rt.position_ms = snap.position_ms;
                    rt.checkpoint_elapsed_ms = 0;
                }
                if was_playing {
                    let ended = matches!(snap.state, AudioPlaybackState::Stopped)
                        .then_some(PlaybackEndedReason::Stopped);
                    self.flush_instance_progress(active_inst.as_deref(), played_ms, ended);
                    if matches!(snap.state, AudioPlaybackState::Stopped) {
                        self.flush_listening_event();
                    }
                    let _ = self.db.database().and_then(|db| {
                        db.with_conn_mut(|conn| {
                            playback::checkpoint_session_position(
                                conn,
                                &active_source,
                                snap.position_ms,
                            )
                        })
                    });
                }
                Ok(RuntimeEventOutcome {
                    transitioned: false,
                    state_changed: was_playing,
                    action: Some(format!("{:?}", snap.state).to_lowercase()),
                    snapshot: if was_playing {
                        self.snapshot(&active_source).ok()
                    } else {
                        None
                    },
                })
            }
            AudioPlaybackState::Error => {
                if let Ok(mut rt) = self.runtime.lock() {
                    rt.is_playing = false;
                    rt.position_ms = snap.position_ms;
                    rt.checkpoint_elapsed_ms = 0;
                }
                self.flush_instance_progress(
                    active_inst.as_deref(),
                    played_ms,
                    Some(PlaybackEndedReason::Error),
                );
                self.flush_listening_event();
                let _ = self.db.database().and_then(|db| {
                    db.with_conn_mut(|conn| {
                        playback::checkpoint_session_position(
                            conn,
                            &active_source,
                            snap.position_ms,
                        )
                    })
                });
                Ok(RuntimeEventOutcome {
                    transitioned: false,
                    state_changed: was_playing,
                    action: Some("error_paused".to_string()),
                    snapshot: self.snapshot(&active_source).ok(),
                })
            }
            AudioPlaybackState::Ended => {
                // Stale EOF guard 1: path in event must match active loaded file path.
                let event_path = snap.track.as_ref().map(|t| t.file_path.as_str());
                if event_path.is_some() && cur_path.as_deref() != event_path {
                    return Ok(RuntimeEventOutcome {
                        transitioned: false,
                        state_changed: false,
                        action: Some("stale_end_path_ignored".to_string()),
                        snapshot: None,
                    });
                }
                // Stale EOF guard 2: confirm live engine is still at Ended (prevents a delayed
                // Ended event from advancing after Repeat One or manual reload already restarted!).
                if let Ok(live) = self.audio.get_state() {
                    if live.state != AudioPlaybackState::Ended {
                        return Ok(RuntimeEventOutcome {
                            transitioned: false,
                            state_changed: false,
                            action: Some("stale_end_live_state_ignored".to_string()),
                            snapshot: None,
                        });
                    }
                }
                let Some(inst_id) = active_inst else {
                    return Ok(RuntimeEventOutcome {
                        transitioned: false,
                        state_changed: false,
                        action: Some("no_active_instance_end_ignored".to_string()),
                        snapshot: None,
                    });
                };

                let res = self.handle_natural_end(&active_source, &inst_id)?;
                let ignored =
                    res.action == "duplicate_end_ignored" || res.action == "stale_end_ignored";
                Ok(RuntimeEventOutcome {
                    transitioned: !ignored,
                    state_changed: !ignored,
                    action: Some(res.action),
                    snapshot: if !ignored {
                        self.snapshot(&active_source).ok()
                    } else {
                        None
                    },
                })
            }
            AudioPlaybackState::Loading => Ok(RuntimeEventOutcome {
                transitioned: false,
                state_changed: false,
                action: Some("loading".to_string()),
                snapshot: None,
            }),
        }
    }

    pub fn shutdown_checkpoint(&self, source_id: &str) {
        let (inst, played_ms, pos_ms) = {
            let Ok(mut rt) = self.runtime.lock() else {
                return;
            };
            rt.is_playing = false;
            (
                rt.active_instance_id.clone(),
                rt.accumulated_play_ms,
                rt.position_ms,
            )
        };
        self.flush_instance_progress(
            inst.as_deref(),
            played_ms,
            Some(PlaybackEndedReason::Stopped),
        );
        self.flush_listening_event();
        let _ = self.db.database().and_then(|db| {
            db.with_conn_mut(|conn| playback::checkpoint_session_position(conn, source_id, pos_ms))
        });
    }

    /// Exact Decision 2A natural track-end transition:
    /// Repeat One -> Forward Navigation History -> Priority Queue (FIFO) ->
    /// Regular Queue (active order) -> Repeat All cycle (draining Priority first) -> Stop.
    pub fn handle_natural_end(
        &self,
        source_id: &str,
        completed_instance_id: &str,
    ) -> AppResult<PlaybackTransitionResult> {
        // Duplicate natural-end event guard.
        {
            let mut rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            if rt.handled_end_instance_id.as_deref() == Some(completed_instance_id) {
                let queue = self
                    .db
                    .database()?
                    .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;
                return Ok(PlaybackTransitionResult {
                    action: "duplicate_end_ignored".to_string(),
                    queue,
                    audio: self.audio.get_state().ok(),
                    skipped_unavailable_count: 0,
                    notification: None,
                });
            }
            if let Some(active) = rt.active_instance_id.as_deref() {
                if active != completed_instance_id {
                    let queue = self
                        .db
                        .database()?
                        .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;
                    return Ok(PlaybackTransitionResult {
                        action: "stale_end_ignored".to_string(),
                        queue,
                        audio: self.audio.get_state().ok(),
                        skipped_unavailable_count: 0,
                        notification: None,
                    });
                }
            }
            rt.handled_end_instance_id = Some(completed_instance_id.to_string());
        }

        let (prev_played, prev_track_id, prev_path) = {
            let rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            (
                rt.accumulated_play_ms,
                rt.current_track_id.clone(),
                rt.current_file_path.clone(),
            )
        };
        self.flush_instance_progress(
            Some(completed_instance_id),
            prev_played,
            Some(PlaybackEndedReason::Natural),
        );
        self.flush_listening_event();

        let queue = self
            .db
            .database()?
            .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;

        // Priority 1: Repeat One takes precedence over Forward History and Priority Queue.
        if queue.repeat_mode == RepeatMode::One {
            if let (Some(tid), Some(path)) = (prev_track_id, prev_path) {
                if let Ok(loaded) = self.audio.load_track(&path) {
                    let audio_snap = self.audio.play().unwrap_or(loaded);
                    let new_inst = {
                        let mut rt = self.runtime.lock().map_err(|_| {
                            AppError::storage("Playback coordinator lock unavailable.")
                        })?;
                        rt.position_ms = 0;
                        rt.is_playing = true;
                        Self::begin_new_instance(&mut rt, tid.clone())
                    };
                    let updated_q = self.db.database()?.with_conn_mut(|conn| {
                        // Each Repeat One cycle is a separate playback session (Decision #39).
                        playback::record_playback_start(conn, source_id, &new_inst, &tid)?;
                        playback::checkpoint_session_position(conn, source_id, 0)?;
                        playback::get_queue_snapshot(conn, source_id)
                    })?;
                    return Ok(PlaybackTransitionResult {
                        action: "repeat_one".to_string(),
                        queue: updated_q,
                        audio: Some(audio_snap),
                        skipped_unavailable_count: 0,
                        notification: None,
                    });
                }
            }
        }

        self.advance_forward(source_id, true, "natural_end")
    }

    /// Manual Next: Forward History -> Priority Queue -> Regular Queue -> Repeat All cycle -> Stop.
    /// Never blocked by Repeat One; Repeat One remains enabled.
    pub fn next_track(&self, source_id: &str) -> AppResult<PlaybackTransitionResult> {
        let (was_playing, prev_inst, prev_played) = {
            let rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            (
                rt.is_playing,
                rt.active_instance_id.clone(),
                rt.accumulated_play_ms,
            )
        };
        self.flush_instance_progress(
            prev_inst.as_deref(),
            prev_played,
            Some(PlaybackEndedReason::Skipped),
        );
        self.flush_listening_event();
        self.advance_forward(source_id, was_playing, "manual_next")
    }

    /// Manual Previous:
    /// - position > 3,000 ms -> restart current track to 0 ms (no new history entry, pointer unchanged).
    /// - position <= 3,000 ms -> step back in Navigation History; at first entry, restart without moving pointer.
    pub fn previous_track(
        &self,
        source_id: &str,
        current_position_ms: u64,
    ) -> AppResult<PlaybackTransitionResult> {
        let was_playing = self
            .runtime
            .lock()
            .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?
            .is_playing;

        if current_position_ms > playback::PREVIOUS_RESTART_THRESHOLD_MS {
            let audio_snap = self.audio.seek(0)?;
            if let Ok(mut rt) = self.runtime.lock() {
                rt.position_ms = 0;
            }
            let queue = self.db.database()?.with_conn_mut(|conn| {
                playback::checkpoint_session_position(conn, source_id, 0)?;
                playback::get_queue_snapshot(conn, source_id)
            })?;
            return Ok(PlaybackTransitionResult {
                action: "restart_current".to_string(),
                queue,
                audio: Some(audio_snap),
                skipped_unavailable_count: 0,
                notification: None,
            });
        }

        let (history, pointer_id) = self.db.database()?.with_conn(|conn| {
            let q = playback::get_queue_snapshot(conn, source_id)?;
            let h = playback::list_navigation_history(conn, source_id)?;
            Ok((h, q.history_pointer_id))
        })?;

        let ptr_idx = pointer_id
            .as_deref()
            .and_then(|pid| history.iter().position(|h| h.id == pid));

        let Some(idx) = ptr_idx else {
            let audio_snap = self.audio.seek(0).ok();
            let queue = self
                .db
                .database()?
                .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;
            return Ok(PlaybackTransitionResult {
                action: "restart_no_history".to_string(),
                queue,
                audio: audio_snap,
                skipped_unavailable_count: 0,
                notification: None,
            });
        };

        if idx == 0 {
            // At first history entry: restart current track, keep pointer unchanged.
            let audio_snap = self.audio.seek(0).ok();
            if let Ok(mut rt) = self.runtime.lock() {
                rt.position_ms = 0;
            }
            let queue = self.db.database()?.with_conn_mut(|conn| {
                playback::checkpoint_session_position(conn, source_id, 0)?;
                playback::get_queue_snapshot(conn, source_id)
            })?;
            return Ok(PlaybackTransitionResult {
                action: "restart_at_history_start".to_string(),
                queue,
                audio: audio_snap,
                skipped_unavailable_count: 0,
                notification: None,
            });
        }

        let mut skipped = 0u32;
        for cand_idx in (0..idx).rev() {
            let entry = &history[cand_idx];
            let Some(path) = entry.file_path_snapshot.as_deref() else {
                skipped += 1;
                continue;
            };
            if !entry.availability.is_playable() {
                skipped += 1;
                continue;
            }
            if let Ok(mut loaded) = self.audio.load_track(path) {
                self.flush_listening_event();
                if was_playing {
                    loaded = self.audio.play().unwrap_or(loaded);
                }
                let new_inst = {
                    let mut rt = self
                        .runtime
                        .lock()
                        .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
                    rt.current_file_path = Some(path.to_string());
                    rt.position_ms = 0;
                    rt.is_playing = was_playing;
                    entry
                        .track_id
                        .clone()
                        .map(|tid| Self::begin_new_instance(&mut rt, tid))
                };
                let queue = self.db.database()?.with_conn_mut(|conn| {
                    playback::set_navigation_pointer(conn, source_id, &entry.id)?;
                    playback::set_current_session_track(
                        conn,
                        source_id,
                        entry.queue_item_id.as_deref(),
                        entry.track_id.as_deref(),
                        Some(&entry.snapshot_title),
                        &entry.snapshot_artist,
                        entry.snapshot_duration_ms,
                        0,
                    )?;
                    if was_playing {
                        if let (Some(inst), Some(tid)) =
                            (new_inst.as_deref(), entry.track_id.as_deref())
                        {
                            playback::record_playback_start(conn, source_id, inst, tid)?;
                        }
                    }
                    playback::get_queue_snapshot(conn, source_id)
                })?;
                let note =
                    (skipped > 0).then(|| format!("Skipped {skipped} unavailable track(s)."));
                return Ok(PlaybackTransitionResult {
                    action: "history_previous".to_string(),
                    queue,
                    audio: Some(loaded),
                    skipped_unavailable_count: skipped,
                    notification: note,
                });
            }
            skipped += 1;
        }

        let _ = self.audio.stop();
        if let Ok(mut rt) = self.runtime.lock() {
            rt.is_playing = false;
        }
        let queue = self
            .db
            .database()?
            .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;
        Ok(PlaybackTransitionResult {
            action: "stopped_no_playable".to_string(),
            queue,
            audio: self.audio.get_state().ok(),
            skipped_unavailable_count: skipped,
            notification: Some("No playable previous track is available.".to_string()),
        })
    }

    fn advance_forward(
        &self,
        source_id: &str,
        should_play: bool,
        reason_label: &str,
    ) -> AppResult<PlaybackTransitionResult> {
        let mut skipped = 0u32;
        let mut checked_ids: HashSet<String> = HashSet::new();

        // Step A: Forward Navigation History.
        let (history, pointer_id) = self.db.database()?.with_conn(|conn| {
            let q = playback::get_queue_snapshot(conn, source_id)?;
            let h = playback::list_navigation_history(conn, source_id)?;
            Ok((h, q.history_pointer_id))
        })?;
        if let Some(pid) = pointer_id.as_deref() {
            if let Some(idx) = history.iter().position(|h| h.id == pid) {
                for entry in history.iter().skip(idx + 1) {
                    if !checked_ids.insert(format!("nav:{}", entry.id)) {
                        continue;
                    }
                    if !entry.availability.is_playable() {
                        skipped += 1;
                        continue;
                    }
                    let Some(path) = entry.file_path_snapshot.as_deref() else {
                        skipped += 1;
                        continue;
                    };
                    if let Ok(mut loaded) = self.audio.load_track(path) {
                        if should_play {
                            loaded = self.audio.play().unwrap_or(loaded);
                        }
                        let new_inst = {
                            let mut rt = self.runtime.lock().map_err(|_| {
                                AppError::storage("Playback coordinator lock unavailable.")
                            })?;
                            rt.current_file_path = Some(path.to_string());
                            rt.position_ms = 0;
                            rt.is_playing = should_play;
                            entry
                                .track_id
                                .clone()
                                .map(|tid| Self::begin_new_instance(&mut rt, tid))
                        };
                        let queue = self.db.database()?.with_conn_mut(|conn| {
                            playback::set_navigation_pointer(conn, source_id, &entry.id)?;
                            playback::set_current_session_track(
                                conn,
                                source_id,
                                entry.queue_item_id.as_deref(),
                                entry.track_id.as_deref(),
                                Some(&entry.snapshot_title),
                                &entry.snapshot_artist,
                                entry.snapshot_duration_ms,
                                0,
                            )?;
                            if should_play {
                                if let (Some(inst), Some(tid)) =
                                    (new_inst.as_deref(), entry.track_id.as_deref())
                                {
                                    playback::record_playback_start(conn, source_id, inst, tid)?;
                                }
                            }
                            playback::get_queue_snapshot(conn, source_id)
                        })?;
                        let note = (skipped > 0)
                            .then(|| format!("Skipped {skipped} unavailable track(s)."));
                        return Ok(PlaybackTransitionResult {
                            action: format!("{reason_label}:history_forward"),
                            queue,
                            audio: Some(loaded),
                            skipped_unavailable_count: skipped,
                            notification: note,
                        });
                    }
                    skipped += 1;
                }
            }
        }

        // Step B: Priority Queue (FIFO, unaffected by Shuffle).
        loop {
            let queue = self
                .db
                .database()?
                .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;
            let Some(item) = queue
                .priority_items
                .iter()
                .find(|i| !checked_ids.contains(&format!("q:{}", i.id)))
                .cloned()
            else {
                break;
            };
            checked_ids.insert(format!("q:{}", item.id));
            // Pop Priority item once attempted (FIFO queue does not repeat).
            let _ = self
                .db
                .database()?
                .with_conn_mut(|conn| playback::pop_priority_item(conn, &item.id));

            if let Some(res) =
                self.try_activate_queue_item(source_id, &item, QueueLane::Priority, should_play)?
            {
                let note =
                    (skipped > 0).then(|| format!("Skipped {skipped} unavailable track(s)."));
                return Ok(PlaybackTransitionResult {
                    action: format!("{reason_label}:priority_queue"),
                    queue: res.0,
                    audio: Some(res.1),
                    skipped_unavailable_count: skipped,
                    notification: note,
                });
            }
            skipped += 1;
        }

        // Step C: Regular Queue (active order) + optional Repeat All cycle (once).
        for cycle_attempt in 0..=1 {
            let queue = self
                .db
                .database()?
                .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;

            let next_regular = queue
                .regular_items
                .iter()
                .find(|i| !i.played_in_cycle && !checked_ids.contains(&format!("q:{}", i.id)))
                .cloned();

            if let Some(item) = next_regular {
                checked_ids.insert(format!("q:{}", item.id));
                let _ = self
                    .db
                    .database()?
                    .with_conn_mut(|conn| playback::mark_queue_item_played(conn, &item.id));

                if let Some(res) =
                    self.try_activate_queue_item(source_id, &item, QueueLane::Regular, should_play)?
                {
                    let note =
                        (skipped > 0).then(|| format!("Skipped {skipped} unavailable track(s)."));
                    return Ok(PlaybackTransitionResult {
                        action: format!(
                            "{reason_label}:{}",
                            if cycle_attempt == 0 {
                                "regular_queue"
                            } else {
                                "repeat_all_cycle"
                            }
                        ),
                        queue: res.0,
                        audio: Some(res.1),
                        skipped_unavailable_count: skipped,
                        notification: note,
                    });
                }
                skipped += 1;
                continue;
            }

            // No unplayed Regular Queue items remain. Check Repeat All ONCE per skip cycle.
            if cycle_attempt == 0
                && queue.repeat_mode == RepeatMode::All
                && !queue.regular_items.is_empty()
            {
                checked_ids.retain(|k| !k.starts_with("q:"));
                let _ = self.db.database()?.with_conn_mut(|conn| {
                    playback::start_next_regular_cycle(conn, source_id, None)
                })?;
                continue;
            }
            break;
        }

        // Step D: Nothing playable remains — stop cleanly and notify user.
        let _ = self.audio.stop();
        if let Ok(mut rt) = self.runtime.lock() {
            rt.is_playing = false;
            rt.position_ms = 0;
        }
        let queue = self
            .db
            .database()?
            .with_conn(|conn| playback::get_queue_snapshot(conn, source_id))?;
        let note = if skipped > 0 {
            format!("Playback stopped. Skipped {skipped} unavailable track(s); no playable tracks remain.")
        } else {
            "Queue ended; no more tracks to play.".to_string()
        };
        Ok(PlaybackTransitionResult {
            action: "stopped".to_string(),
            queue,
            audio: self.audio.get_state().ok(),
            skipped_unavailable_count: skipped,
            notification: Some(note),
        })
    }

    fn try_activate_queue_item(
        &self,
        source_id: &str,
        item: &crate::playback_models::QueueItem,
        _lane: QueueLane,
        should_play: bool,
    ) -> AppResult<
        Option<(
            crate::playback_models::QueueSessionSnapshot,
            AudioEngineSnapshot,
        )>,
    > {
        if !item.availability.is_playable() {
            return Ok(None);
        }
        let Some(track_id) = item.track_id.as_deref() else {
            return Ok(None);
        };
        let Ok((path, fallback_dur_ms, gen)) =
            self.resolve_track_media(track_id, item.file_path_snapshot.as_deref())
        else {
            return Ok(None);
        };
        let is_stale = self
            .runtime
            .lock()
            .map(|rt| rt.load_generation != gen)
            .unwrap_or(true);
        if is_stale {
            return Ok(None);
        }
        let Ok(mut loaded) = self.audio.load_track(&path) else {
            return Ok(None);
        };
        if should_play {
            loaded = self.audio.play().unwrap_or(loaded);
        }
        loaded = Self::apply_duration_fallback(loaded, fallback_dur_ms);

        let new_inst = {
            let mut rt = self
                .runtime
                .lock()
                .map_err(|_| AppError::storage("Playback coordinator lock unavailable."))?;
            rt.current_file_path = Some(path.clone());
            rt.current_duration_ms = loaded.duration_ms;
            rt.position_ms = 0;
            rt.is_playing = should_play;
            Self::begin_new_instance(&mut rt, track_id.to_string())
        };

        let queue = self.db.database()?.with_conn_mut(|conn| {
            // Queue progression appends to Navigation History without truncating forward entries.
            playback::record_navigation_entry(conn, source_id, track_id, Some(&item.id), false)?;
            playback::set_current_session_track(
                conn,
                source_id,
                Some(&item.id),
                Some(track_id),
                Some(&item.snapshot_title),
                &item.snapshot_artist,
                item.snapshot_duration_ms,
                0,
            )?;
            if should_play {
                playback::record_playback_start(conn, source_id, &new_inst, track_id)?;
            }
            playback::get_queue_snapshot(conn, source_id)
        })?;

        Ok(Some((queue, loaded)))
    }
}
