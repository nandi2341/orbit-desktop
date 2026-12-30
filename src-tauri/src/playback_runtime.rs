use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::audio::AudioEngineSnapshot;
use crate::playback_coordinator::PlaybackCoordinator;
use crate::playback_models::PlaybackCoordinatorSnapshot;

/// Cadence for actual-playing time accounting while audio is actively playing.
/// Thread sleeps on `rx.recv()` when paused/stopped (0% idle CPU).
pub const RUNTIME_TICK_INTERVAL: Duration = Duration::from_millis(250);
const MAX_SINGLE_TICK_DELTA_MS: u64 = 2_000;

pub type PlaybackSnapshotListener = Arc<dyn Fn(PlaybackCoordinatorSnapshot) + Send + Sync>;

enum RuntimeMsg {
    AudioEvent(AudioEngineSnapshot),
    RestoreStartup(String),
    Shutdown,
}

/// Dedicated, event-driven background worker connecting the native `AudioEngine`
/// actor lifecycle to `PlaybackCoordinator` without ever deadlocking the audio thread.
#[derive(Clone)]
pub struct PlaybackRuntime {
    tx: Sender<RuntimeMsg>,
    join_handle: Arc<Mutex<Option<JoinHandle<()>>>>,
}

impl PlaybackRuntime {
    pub fn spawn(
        coordinator: PlaybackCoordinator,
        listener: Option<PlaybackSnapshotListener>,
    ) -> Self {
        let (tx, rx) = mpsc::channel();
        let handle = thread::Builder::new()
            .name("orbit-playback-runtime".to_string())
            .spawn(move || {
                let mut playing_active = false;
                let mut last_tick_at: Option<Instant> = None;

                loop {
                    let msg_opt = if playing_active {
                        match rx.recv_timeout(RUNTIME_TICK_INTERVAL) {
                            Ok(msg) => Some(msg),
                            Err(RecvTimeoutError::Timeout) => None,
                            Err(RecvTimeoutError::Disconnected) => break,
                        }
                    } else {
                        match rx.recv() {
                            Ok(msg) => Some(msg),
                            Err(_) => break,
                        }
                    };

                    if let Some(msg) = msg_opt {
                        match msg {
                            RuntimeMsg::AudioEvent(snap) => {
                                // Account for any elapsed playing time right before leaving Playing.
                                if playing_active {
                                    if let Some(prev_at) = last_tick_at.take() {
                                        let delta_ms = (prev_at.elapsed().as_millis() as u64)
                                            .min(MAX_SINGLE_TICK_DELTA_MS);
                                        if delta_ms > 0 {
                                            let src = coordinator.active_source_id();
                                            let _ = coordinator.record_play_tick(
                                                &src,
                                                delta_ms,
                                                snap.position_ms,
                                            );
                                        }
                                    }
                                }

                                if let Ok(outcome) = coordinator.handle_runtime_audio_event(&snap) {
                                    playing_active = coordinator.is_playing();
                                    last_tick_at = playing_active.then(Instant::now);
                                    if outcome.state_changed {
                                        if let (Some(cb), Some(snapshot)) =
                                            (listener.as_ref(), outcome.snapshot)
                                        {
                                            cb(snapshot);
                                        }
                                    }
                                }
                            }
                            RuntimeMsg::RestoreStartup(source_id) => {
                                if let Ok(snap) = coordinator.restore_session(&source_id) {
                                    playing_active = false;
                                    last_tick_at = None;
                                    if let Some(cb) = listener.as_ref() {
                                        cb(snap);
                                    }
                                }
                            }
                            RuntimeMsg::Shutdown => {
                                // Flush final elapsed playing tick cleanly before exit.
                                if playing_active {
                                    if let Some(prev_at) = last_tick_at.take() {
                                        let delta_ms = (prev_at.elapsed().as_millis() as u64)
                                            .min(MAX_SINGLE_TICK_DELTA_MS);
                                        if delta_ms > 0 {
                                            let src = coordinator.active_source_id();
                                            let pos = coordinator.current_audio_position_ms();
                                            let _ =
                                                coordinator.record_play_tick(&src, delta_ms, pos);
                                        }
                                    }
                                }
                                break;
                            }
                        }
                    } else if playing_active {
                        // Periodic playing-time accounting & 5-second SQLite checkpointing.
                        let now = Instant::now();
                        let delta_ms = last_tick_at
                            .map(|prev| now.duration_since(prev).as_millis() as u64)
                            .unwrap_or(0)
                            .min(MAX_SINGLE_TICK_DELTA_MS);
                        last_tick_at = Some(now);
                        if delta_ms > 0 {
                            let src = coordinator.active_source_id();
                            let pos = coordinator.current_audio_position_ms();
                            if let Ok(counted_now) =
                                coordinator.record_play_tick(&src, delta_ms, pos)
                            {
                                if counted_now {
                                    if let (Some(cb), Ok(snapshot)) =
                                        (listener.as_ref(), coordinator.snapshot(&src))
                                    {
                                        cb(snapshot);
                                    }
                                }
                            }
                        }
                        playing_active = coordinator.is_playing();
                        if !playing_active {
                            last_tick_at = None;
                        }
                    }
                }
            })
            .expect("spawn orbit-playback-runtime thread");

        Self {
            tx,
            join_handle: Arc::new(Mutex::new(Some(handle))),
        }
    }

    /// Non-blocking handoff from `orbit-audio-actor`'s `StateListener`.
    pub fn on_audio_event(&self, snap: AudioEngineSnapshot) {
        let _ = self.tx.send(RuntimeMsg::AudioEvent(snap));
    }

    /// Queues paused startup session restoration off the main setup thread.
    pub fn schedule_startup_restore(&self, source_id: String) {
        let _ = self.tx.send(RuntimeMsg::RestoreStartup(source_id));
    }

    /// Gracefully flushes final playing time and joins the runtime worker thread.
    pub fn shutdown(&self) {
        let _ = self.tx.send(RuntimeMsg::Shutdown);
        if let Ok(mut guard) = self.join_handle.lock() {
            if let Some(handle) = guard.take() {
                let _ = handle.join();
            }
        }
    }
}
