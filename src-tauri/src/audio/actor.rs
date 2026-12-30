use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::audio::decoder::{DecodePacketResult, StereoResampler, TrackDecoder};
use crate::audio::models::{AudioDeviceInfo, AudioEngineSnapshot, AudioPlaybackState};
use crate::audio::output::{AudioOutputBackend, SharedPcmBuffer};
use crate::error::{AppError, AppResult};

pub const MAX_AUDIO_RETRIES: u32 = 3;
const PLAY_LOOP_INTERVAL: Duration = Duration::from_millis(12);
const EMIT_THROTTLE: Duration = Duration::from_millis(250);

pub type StateListener = Arc<dyn Fn(AudioEngineSnapshot) + Send + Sync>;

enum AudioCommand {
    Load {
        path: PathBuf,
        reply: Sender<AppResult<AudioEngineSnapshot>>,
    },
    Play {
        reply: Sender<AppResult<AudioEngineSnapshot>>,
    },
    Pause {
        reply: Sender<AppResult<AudioEngineSnapshot>>,
    },
    Resume {
        reply: Sender<AppResult<AudioEngineSnapshot>>,
    },
    Stop {
        reply: Sender<AppResult<AudioEngineSnapshot>>,
    },
    Seek {
        position_ms: u64,
        reply: Sender<AppResult<AudioEngineSnapshot>>,
    },
    SetVolume {
        volume: f32,
        muted: bool,
        reply: Sender<AppResult<AudioEngineSnapshot>>,
    },
    SetDevice {
        device_id: Option<String>,
        reply: Sender<AppResult<AudioEngineSnapshot>>,
    },
    GetState {
        reply: Sender<AudioEngineSnapshot>,
    },
    ListDevices {
        reply: Sender<Vec<AudioDeviceInfo>>,
    },
    Shutdown,
}

struct ActorState<B: AudioOutputBackend> {
    backend: B,
    decoder: Option<TrackDecoder>,
    buffer: Option<Arc<SharedPcmBuffer>>,
    resampler: StereoResampler,
    decode_scratch: Vec<f32>,
    resample_scratch: Vec<f32>,
    pending_pcm: Vec<f32>,
    pending_offset: usize,
    snapshot: AudioEngineSnapshot,
    listener: Option<StateListener>,
    last_emit: Instant,
}

impl<B: AudioOutputBackend> ActorState<B> {
    fn new(backend: B, listener: Option<StateListener>) -> Self {
        Self {
            backend,
            decoder: None,
            buffer: None,
            resampler: StereoResampler::new(44_100, 48_000),
            decode_scratch: Vec::with_capacity(4096),
            resample_scratch: Vec::with_capacity(4096),
            pending_pcm: Vec::new(),
            pending_offset: 0,
            snapshot: AudioEngineSnapshot::default(),
            listener,
            last_emit: Instant::now() - EMIT_THROTTLE,
        }
    }

    fn refresh_snapshot_telemetry(&mut self) {
        if let Some(buf) = self.buffer.as_ref() {
            self.snapshot.underrun_count = buf.underrun_count();
        }
        if let Some(dec) = self.decoder.as_ref() {
            self.snapshot.position_ms = dec.position_ms();
        }
        self.snapshot.buffered_ms =
            match (self.buffer.as_ref(), self.snapshot.active_device.as_ref()) {
                (Some(buf), Some(dev)) if dev.sample_rate_hz > 0 => {
                    let pending_samples =
                        self.pending_pcm.len().saturating_sub(self.pending_offset);
                    let total_samples =
                        buf.queued_samples_relaxed().saturating_add(pending_samples);
                    let frames = (total_samples / 2) as u128;
                    let queued_us = (frames * 1_000_000) / dev.sample_rate_hz as u128;
                    let in_flight_us = buf.in_flight_output_us_relaxed() as u128;
                    Some((queued_us.saturating_add(in_flight_us) / 1000) as u64)
                }
                _ => None,
            };
    }

    fn emit(&mut self, force: bool) {
        self.refresh_snapshot_telemetry();
        if !force && self.last_emit.elapsed() < EMIT_THROTTLE {
            return;
        }
        self.last_emit = Instant::now();
        if let Some(cb) = self.listener.as_ref() {
            cb(self.snapshot.clone());
        }
    }

    fn clear_audio_buffers(&mut self) {
        self.pending_pcm.clear();
        self.pending_offset = 0;
        self.resampler.reset();
        if let Some(buf) = self.buffer.as_ref() {
            buf.clear();
        }
    }

    fn ensure_output_stream(&mut self) -> AppResult<()> {
        if self.buffer.is_some() && !self.snapshot.device_disconnected {
            return Ok(());
        }
        let mut last_err = None;
        let device_id = self.snapshot.selected_device_id.clone();

        for attempt in 1..=MAX_AUDIO_RETRIES {
            self.snapshot.retry_count = attempt;
            match self.backend.open_stream(device_id.as_deref()) {
                Ok((info, buf)) => {
                    buf.set_volume(self.snapshot.volume, self.snapshot.muted);
                    if let Some(dec) = self.decoder.as_ref() {
                        self.resampler
                            .set_rates(dec.info().sample_rate_hz, info.sample_rate_hz);
                    }
                    self.snapshot.active_device = Some(info);
                    self.snapshot.device_disconnected = false;
                    self.snapshot.last_error = None;
                    self.snapshot.retry_count = 0;
                    self.buffer = Some(buf);
                    return Ok(());
                }
                Err(err) => {
                    last_err = Some(err);
                }
            }
        }

        let err = last_err
            .unwrap_or_else(|| AppError::audio_device("Audio output device could not be opened."));
        self.snapshot.active_device = None;
        self.snapshot.device_disconnected = true;
        self.snapshot.last_error = Some(err.clone());
        Err(err)
    }

    fn handle_load(&mut self, path: PathBuf) -> AppResult<AudioEngineSnapshot> {
        let _ = self.backend.pause();
        self.clear_audio_buffers();
        self.snapshot.state = AudioPlaybackState::Loading;
        self.emit(true);

        match TrackDecoder::open(&path) {
            Ok(decoder) => {
                let info = decoder.info().clone();
                if let Some(dev) = self.snapshot.active_device.as_ref() {
                    self.resampler
                        .set_rates(info.sample_rate_hz, dev.sample_rate_hz);
                }
                self.snapshot.track = Some(info.clone());
                self.snapshot.duration_ms = info.duration_ms;
                self.snapshot.position_ms = 0;
                self.snapshot.state = AudioPlaybackState::Paused;
                self.snapshot.last_error = None;
                self.snapshot.retry_count = 0;
                self.decoder = Some(decoder);
                self.emit(true);
                Ok(self.snapshot.clone())
            }
            Err(err) => {
                self.decoder = None;
                self.snapshot.track = None;
                self.snapshot.duration_ms = None;
                self.snapshot.position_ms = 0;
                self.snapshot.state = AudioPlaybackState::Error;
                self.snapshot.last_error = Some(err.clone());
                self.emit(true);
                Err(err)
            }
        }
    }

    fn handle_play(&mut self) -> AppResult<AudioEngineSnapshot> {
        if self.decoder.is_none() {
            return Err(AppError::validation(
                "AudioEngine",
                "track",
                "No track is loaded for playback.",
            ));
        }

        // If at EOF, reopen/re-probe cleanly before starting (critical for AAC/ALAC ISOMP4).
        let at_eof = self.decoder.as_ref().is_some_and(TrackDecoder::at_eof);
        if at_eof {
            if let Some(dec) = self.decoder.as_mut() {
                dec.reopen_and_seek(0)?;
            }
            self.clear_audio_buffers();
        }

        if let Err(err) = self.ensure_output_stream() {
            // Auto-pause on device failure; never auto-resume later.
            self.snapshot.state = AudioPlaybackState::Paused;
            self.emit(true);
            return Err(err);
        }

        self.fill_buffer_chunk();
        if let Err(err) = self.backend.play() {
            self.snapshot.state = AudioPlaybackState::Paused;
            self.snapshot.device_disconnected = true;
            self.snapshot.last_error = Some(err.clone());
            self.emit(true);
            return Err(err);
        }

        self.snapshot.state = AudioPlaybackState::Playing;
        self.snapshot.last_error = None;
        self.emit(true);
        Ok(self.snapshot.clone())
    }

    fn handle_pause(&mut self) -> AppResult<AudioEngineSnapshot> {
        if self.decoder.is_none() {
            return Ok(self.snapshot.clone());
        }
        let _ = self.backend.pause();
        if self.snapshot.state == AudioPlaybackState::Playing {
            self.snapshot.state = AudioPlaybackState::Paused;
        }
        self.emit(true);
        Ok(self.snapshot.clone())
    }

    fn handle_stop(&mut self) -> AppResult<AudioEngineSnapshot> {
        let _ = self.backend.pause();
        self.clear_audio_buffers();
        if let Some(dec) = self.decoder.as_mut() {
            let _ = dec.reopen_and_seek(0);
            self.snapshot.position_ms = 0;
            self.snapshot.state = AudioPlaybackState::Stopped;
        } else {
            self.snapshot.position_ms = 0;
            self.snapshot.state = AudioPlaybackState::Idle;
        }
        self.emit(true);
        Ok(self.snapshot.clone())
    }

    fn handle_seek(&mut self, position_ms: u64) -> AppResult<AudioEngineSnapshot> {
        let was_playing = self.snapshot.state == AudioPlaybackState::Playing;
        let Some(dec) = self.decoder.as_mut() else {
            return Err(AppError::validation(
                "AudioEngine",
                "track",
                "No track is loaded to seek.",
            ));
        };

        let actual_ms = dec.seek_ms(position_ms)?;
        self.clear_audio_buffers();
        self.snapshot.position_ms = actual_ms;
        if was_playing {
            self.fill_buffer_chunk();
            self.snapshot.state = AudioPlaybackState::Playing;
        } else if self.snapshot.state == AudioPlaybackState::Ended {
            self.snapshot.state = AudioPlaybackState::Paused;
        }
        self.emit(true);
        Ok(self.snapshot.clone())
    }

    fn handle_set_volume(&mut self, volume: f32, muted: bool) -> AppResult<AudioEngineSnapshot> {
        if !volume.is_finite() || !(0.0..=1.0).contains(&volume) {
            return Err(AppError::validation(
                "AudioEngine",
                "volume",
                "Volume must be between 0.0 and 1.0.",
            ));
        }
        self.snapshot.volume = volume;
        self.snapshot.muted = muted;
        if let Some(buf) = self.buffer.as_ref() {
            buf.set_volume(volume, muted);
        }
        self.emit(true);
        Ok(self.snapshot.clone())
    }

    fn handle_set_device(&mut self, device_id: Option<String>) -> AppResult<AudioEngineSnapshot> {
        let was_playing = self.snapshot.state == AudioPlaybackState::Playing;
        let _ = self.backend.pause();
        self.backend.close_stream();
        self.buffer = None;
        self.snapshot.selected_device_id = device_id.filter(|s| !s.trim().is_empty());
        self.snapshot.active_device = None;
        self.snapshot.device_disconnected = false;
        // Per Decision #45 / #93: never auto-resume on device switch/reconnect.
        if was_playing {
            self.snapshot.state = AudioPlaybackState::Paused;
        }

        if let Err(err) = self.ensure_output_stream() {
            self.emit(true);
            return Err(err);
        }
        self.emit(true);
        Ok(self.snapshot.clone())
    }

    /// Checks whether the CPAL output stream raised a disconnect/error callback.
    /// Automatically pauses and preserves playback position (never auto-resumes).
    fn check_device_disconnect(&mut self) -> bool {
        let err_msg = self
            .buffer
            .as_ref()
            .and_then(|b| b.take_disconnected_error());
        let Some(msg) = err_msg else {
            return false;
        };

        let _ = self.backend.pause();
        self.backend.close_stream();
        self.buffer = None;
        self.snapshot.active_device = None;
        self.snapshot.device_disconnected = true;
        if self.snapshot.state == AudioPlaybackState::Playing {
            self.snapshot.state = AudioPlaybackState::Paused;
        }
        self.snapshot.last_error = Some(AppError::audio_device(msg));
        self.emit(true);
        true
    }

    fn fill_buffer_chunk(&mut self) {
        let Some(buf) = self.buffer.clone() else {
            return;
        };
        let Some(dec) = self.decoder.as_mut() else {
            return;
        };

        // Drain leftover resampled samples first.
        if self.pending_offset < self.pending_pcm.len() {
            let pushed = buf.push_samples(&self.pending_pcm[self.pending_offset..]);
            self.pending_offset += pushed;
            if self.pending_offset >= self.pending_pcm.len() {
                self.pending_pcm.clear();
                self.pending_offset = 0;
            }
            if buf.available_space() < 2048 {
                return;
            }
        }

        while buf.available_space() >= 2048 {
            match dec.decode_next_stereo(&mut self.decode_scratch) {
                Ok(DecodePacketResult::Samples { .. }) => {
                    self.resample_scratch.clear();
                    self.resampler.process_interleaved_stereo(
                        &self.decode_scratch,
                        &mut self.resample_scratch,
                    );
                    let pushed = buf.push_samples(&self.resample_scratch);
                    if pushed < self.resample_scratch.len() {
                        self.pending_pcm.clear();
                        self.pending_pcm
                            .extend_from_slice(&self.resample_scratch[pushed..]);
                        self.pending_offset = 0;
                        break;
                    }
                }
                Ok(DecodePacketResult::EndOfStream) => {
                    let _ = self.backend.pause();
                    self.snapshot.state = AudioPlaybackState::Ended;
                    self.snapshot.duration_ms = self
                        .snapshot
                        .duration_ms
                        .or_else(|| Some(dec.position_ms()));
                    self.emit(true);
                    break;
                }
                Err(err) => {
                    self.snapshot.retry_count = self.snapshot.retry_count.saturating_add(1);
                    if self.snapshot.retry_count >= MAX_AUDIO_RETRIES {
                        let _ = self.backend.pause();
                        self.snapshot.state = AudioPlaybackState::Error;
                        self.snapshot.last_error = Some(err);
                        self.emit(true);
                        break;
                    }
                }
            }
        }
    }

    fn shutdown(mut self) {
        let _ = self.backend.pause();
        self.backend.close_stream();
        self.decoder = None;
        self.buffer = None;
    }
}

/// Thread-safe handle to the dedicated native audio actor thread.
/// Safe to store in Tauri managed state (`Clone + Send + Sync`).
#[derive(Clone)]
pub struct AudioEngine {
    tx: Sender<AudioCommand>,
    join_handle: Arc<Mutex<Option<JoinHandle<()>>>>,
}

impl AudioEngine {
    pub fn spawn<B: AudioOutputBackend + 'static>(
        backend_factory: impl FnOnce() -> B + Send + 'static,
        listener: Option<StateListener>,
    ) -> Self {
        let (tx, rx): (Sender<AudioCommand>, Receiver<AudioCommand>) = mpsc::channel();
        let handle = thread::Builder::new()
            .name("orbit-audio-actor".to_string())
            .spawn(move || {
                let backend = backend_factory();
                let mut state = ActorState::new(backend, listener);
                loop {
                    let is_playing = state.snapshot.state == AudioPlaybackState::Playing;
                    let cmd_opt = if is_playing {
                        match rx.recv_timeout(PLAY_LOOP_INTERVAL) {
                            Ok(cmd) => Some(cmd),
                            Err(RecvTimeoutError::Timeout) => None,
                            Err(RecvTimeoutError::Disconnected) => break,
                        }
                    } else {
                        match rx.recv() {
                            Ok(cmd) => Some(cmd),
                            Err(_) => break,
                        }
                    };

                    if let Some(cmd) = cmd_opt {
                        match cmd {
                            AudioCommand::Load { path, reply } => {
                                let _ = reply.send(state.handle_load(path));
                            }
                            AudioCommand::Play { reply } => {
                                let _ = reply.send(state.handle_play());
                            }
                            AudioCommand::Pause { reply } => {
                                let _ = reply.send(state.handle_pause());
                            }
                            AudioCommand::Resume { reply } => {
                                let _ = reply.send(state.handle_play());
                            }
                            AudioCommand::Stop { reply } => {
                                let _ = reply.send(state.handle_stop());
                            }
                            AudioCommand::Seek { position_ms, reply } => {
                                let _ = reply.send(state.handle_seek(position_ms));
                            }
                            AudioCommand::SetVolume {
                                volume,
                                muted,
                                reply,
                            } => {
                                let _ = reply.send(state.handle_set_volume(volume, muted));
                            }
                            AudioCommand::SetDevice { device_id, reply } => {
                                let _ = reply.send(state.handle_set_device(device_id));
                            }
                            AudioCommand::GetState { reply } => {
                                state.refresh_snapshot_telemetry();
                                let _ = reply.send(state.snapshot.clone());
                            }
                            AudioCommand::ListDevices { reply } => {
                                let _ = reply.send(state.backend.list_devices());
                            }
                            AudioCommand::Shutdown => {
                                state.shutdown();
                                return;
                            }
                        }
                    }

                    if state.snapshot.state == AudioPlaybackState::Playing {
                        if !state.check_device_disconnect() {
                            state.fill_buffer_chunk();
                            state.emit(false);
                        }
                    }
                }
                state.shutdown();
            })
            .expect("spawn orbit-audio-actor thread");

        Self {
            tx,
            join_handle: Arc::new(Mutex::new(Some(handle))),
        }
    }

    fn send_cmd<T>(&self, make: impl FnOnce(Sender<AppResult<T>>) -> AudioCommand) -> AppResult<T> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.tx
            .send(make(reply_tx))
            .map_err(|_| AppError::audio_device("Audio engine actor is not running."))?;
        reply_rx
            .recv_timeout(Duration::from_secs(10))
            .map_err(|_| AppError::audio_device("Audio engine command timed out."))?
    }

    pub fn load(&self, path: PathBuf) -> AppResult<AudioEngineSnapshot> {
        self.send_cmd(|reply| AudioCommand::Load { path, reply })
    }

    pub fn play(&self) -> AppResult<AudioEngineSnapshot> {
        self.send_cmd(|reply| AudioCommand::Play { reply })
    }

    pub fn pause(&self) -> AppResult<AudioEngineSnapshot> {
        self.send_cmd(|reply| AudioCommand::Pause { reply })
    }

    pub fn resume(&self) -> AppResult<AudioEngineSnapshot> {
        self.send_cmd(|reply| AudioCommand::Resume { reply })
    }

    pub fn stop(&self) -> AppResult<AudioEngineSnapshot> {
        self.send_cmd(|reply| AudioCommand::Stop { reply })
    }

    pub fn seek(&self, position_ms: u64) -> AppResult<AudioEngineSnapshot> {
        self.send_cmd(|reply| AudioCommand::Seek { position_ms, reply })
    }

    pub fn set_volume(&self, volume: f32, muted: bool) -> AppResult<AudioEngineSnapshot> {
        self.send_cmd(|reply| AudioCommand::SetVolume {
            volume,
            muted,
            reply,
        })
    }

    pub fn set_device(&self, device_id: Option<String>) -> AppResult<AudioEngineSnapshot> {
        self.send_cmd(|reply| AudioCommand::SetDevice { device_id, reply })
    }

    pub fn get_state(&self) -> AppResult<AudioEngineSnapshot> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.tx
            .send(AudioCommand::GetState { reply: reply_tx })
            .map_err(|_| AppError::audio_device("Audio engine actor is not running."))?;
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| AppError::audio_device("Audio engine state request timed out."))
    }

    pub fn list_devices(&self) -> AppResult<Vec<AudioDeviceInfo>> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.tx
            .send(AudioCommand::ListDevices { reply: reply_tx })
            .map_err(|_| AppError::audio_device("Audio engine actor is not running."))?;
        reply_rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| AppError::audio_device("Audio device enumeration timed out."))
    }

    /// Gracefully stops playback, drops the CPAL output stream, and joins the actor thread.
    pub fn shutdown(&self) {
        let _ = self.tx.send(AudioCommand::Shutdown);
        if let Ok(mut guard) = self.join_handle.lock() {
            if let Some(handle) = guard.take() {
                let _ = handle.join();
            }
        }
    }
}
