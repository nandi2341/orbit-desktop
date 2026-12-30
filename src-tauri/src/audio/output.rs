use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream, StreamConfig};

use crate::audio::models::AudioDeviceInfo;
use crate::error::{AppError, AppResult};

/// Bounded real-time-safe stereo PCM buffer between the audio actor thread
/// and the OS audio output callback. Capacity stays small (~250ms stereo f32,
/// ~96 KB at 48 kHz) to protect the 8 GB RAM target.
pub struct SharedPcmBuffer {
    samples: Mutex<VecDeque<f32>>,
    queued_samples_count: AtomicUsize,
    buffer_epoch: AtomicU32,
    /// Packed atomic `(epoch << 32) | delay_us` so stale pre-clear callback writes
    /// are rejected atomically via CAS with zero TOCTOU window or locking.
    in_flight_state: AtomicU64,
    capacity_samples: usize,
    volume_bits: AtomicU32,
    muted: AtomicBool,
    underrun_count: AtomicU64,
    disconnected: AtomicBool,
    last_device_error: Mutex<Option<String>>,
}

impl SharedPcmBuffer {
    pub fn new(sample_rate_hz: u32, buffer_ms: u32) -> Self {
        let frames = ((sample_rate_hz as u64 * buffer_ms as u64) / 1000).max(2048) as usize;
        let capacity_samples = frames * 2;
        Self {
            samples: Mutex::new(VecDeque::with_capacity(capacity_samples)),
            queued_samples_count: AtomicUsize::new(0),
            buffer_epoch: AtomicU32::new(0),
            in_flight_state: AtomicU64::new(0),
            capacity_samples,
            volume_bits: AtomicU32::new(1.0_f32.to_bits()),
            muted: AtomicBool::new(false),
            underrun_count: AtomicU64::new(0),
            disconnected: AtomicBool::new(false),
            last_device_error: Mutex::new(None),
        }
    }

    pub fn capacity_samples(&self) -> usize {
        self.capacity_samples
    }

    pub fn available_space(&self) -> usize {
        self.samples
            .lock()
            .map(|q| self.capacity_samples.saturating_sub(q.len()))
            .unwrap_or(0)
    }

    pub fn queued_samples(&self) -> usize {
        self.samples.lock().map(|q| q.len()).unwrap_or(0)
    }

    /// Lock-free queued stereo sample count for lightweight actor telemetry.
    pub fn queued_samples_relaxed(&self) -> usize {
        self.queued_samples_count.load(Ordering::Relaxed)
    }

    /// Lock-free in-flight output duration (microseconds) reported by the most recent
    /// CPAL callback for the current buffer epoch: previously submitted unconsumed audio
    /// + stream latency + real (non-underrun) frames drained into that callback slice.
    pub fn in_flight_output_us_relaxed(&self) -> u64 {
        let curr_epoch = self.buffer_epoch.load(Ordering::Acquire);
        let packed = self.in_flight_state.load(Ordering::Acquire);
        if (packed >> 32) as u32 == curr_epoch {
            packed & 0xFFFF_FFFF
        } else {
            0
        }
    }

    /// Atomically records disjoint in-flight output latency from the CPAL output callback
    /// without locking or allocating, rejecting stale writes from an earlier buffer epoch.
    /// `prior_delay` is `info.timestamp().playback - callback`.
    /// Returns `true` if accepted for the active epoch, `false` if dropped as stale.
    pub fn record_output_delay_us(
        &self,
        prior_delay: std::time::Duration,
        drained_frames: usize,
        sample_rate_hz: u32,
        expected_epoch: u32,
    ) -> bool {
        let prior_us = u64::try_from(prior_delay.as_micros()).unwrap_or(u32::MAX as u64);
        let drained_us = if sample_rate_hz > 0 {
            u64::try_from((drained_frames as u128 * 1_000_000) / sample_rate_hz as u128)
                .unwrap_or(u32::MAX as u64)
        } else {
            0
        };
        let total_us = prior_us.saturating_add(drained_us).min(u32::MAX as u64);
        let packed = ((expected_epoch as u64) << 32) | total_us;
        self.in_flight_state
            .try_update(Ordering::AcqRel, Ordering::Acquire, |curr| {
                if (curr >> 32) as u32 == expected_epoch {
                    Some(packed)
                } else {
                    None
                }
            })
            .is_ok()
    }

    pub fn push_samples(&self, data: &[f32]) -> usize {
        if let Ok(mut q) = self.samples.lock() {
            let space = self.capacity_samples.saturating_sub(q.len());
            let to_push = data.len().min(space);
            q.extend(&data[..to_push]);
            self.queued_samples_count.store(q.len(), Ordering::Relaxed);
            to_push
        } else {
            0
        }
    }

    pub fn clear(&self) {
        if let Ok(mut q) = self.samples.lock() {
            q.clear();
            self.queued_samples_count.store(0, Ordering::Relaxed);
            let next_epoch = self.buffer_epoch.load(Ordering::Relaxed).wrapping_add(1);
            self.buffer_epoch.store(next_epoch, Ordering::Release);
            self.in_flight_state
                .store((next_epoch as u64) << 32, Ordering::Release);
        } else {
            let next_epoch = self.buffer_epoch.load(Ordering::Relaxed).wrapping_add(1);
            self.buffer_epoch.store(next_epoch, Ordering::Release);
            self.in_flight_state
                .store((next_epoch as u64) << 32, Ordering::Release);
        }
    }

    pub fn set_volume(&self, volume: f32, muted: bool) {
        let clamped = if volume.is_finite() {
            volume.clamp(0.0, 1.0)
        } else {
            1.0
        };
        self.volume_bits.store(clamped.to_bits(), Ordering::Relaxed);
        self.muted.store(muted, Ordering::Relaxed);
    }

    pub fn volume(&self) -> f32 {
        f32::from_bits(self.volume_bits.load(Ordering::Relaxed))
    }

    pub fn is_muted(&self) -> bool {
        self.muted.load(Ordering::Relaxed)
    }

    pub fn underrun_count(&self) -> u64 {
        self.underrun_count.load(Ordering::Relaxed)
    }

    pub fn mark_disconnected(&self, reason: String) {
        if let Ok(mut err) = self.last_device_error.lock() {
            *err = Some(reason);
        }
        self.disconnected.store(true, Ordering::Release);
    }

    pub fn take_disconnected_error(&self) -> Option<String> {
        if !self.disconnected.swap(false, Ordering::AcqRel) {
            return None;
        }
        self.last_device_error
            .lock()
            .ok()
            .and_then(|mut g| g.take())
            .or_else(|| Some("Audio output device was disconnected.".to_string()))
    }

    /// Real-time callback drain. Never allocates, never blocks (`try_lock`), never panics.
    /// Returns `(drained_frames, observed_epoch)` where `drained_frames` counts only real
    /// stereo frames (excluding underrun zero-padding) and `observed_epoch` is `Some(epoch)`
    /// when the queue mutex was acquired cleanly.
    pub fn drain_into_f32(&self, out: &mut [f32], channels: usize) -> (usize, Option<u32>) {
        let ch = channels.max(1);
        let gain = if self.muted.load(Ordering::Relaxed) {
            0.0
        } else {
            f32::from_bits(self.volume_bits.load(Ordering::Relaxed))
        };

        let mut drained_frames = 0usize;
        let mut observed_epoch = None;
        let mut had_underrun = false;
        match self.samples.try_lock() {
            Ok(mut q) => {
                observed_epoch = Some(self.buffer_epoch.load(Ordering::Acquire));
                for frame in out.chunks_mut(ch) {
                    let (l, r) = match (q.pop_front(), q.pop_front()) {
                        (Some(l), Some(r)) => {
                            drained_frames += 1;
                            (l * gain, r * gain)
                        }
                        _ => {
                            had_underrun = true;
                            (0.0, 0.0)
                        }
                    };
                    if ch == 1 {
                        frame[0] = (l + r) * 0.5;
                    } else {
                        frame[0] = l;
                        if ch > 1 {
                            frame[1] = r;
                        }
                        for extra in frame.iter_mut().skip(2) {
                            *extra = 0.0;
                        }
                    }
                }
                self.queued_samples_count.store(q.len(), Ordering::Relaxed);
            }
            Err(_) => {
                had_underrun = true;
                out.fill(0.0);
            }
        }

        if had_underrun {
            self.underrun_count.fetch_add(1, Ordering::Relaxed);
        }
        (drained_frames, observed_epoch)
    }
}

/// Abstract audio output backend owned exclusively by the dedicated audio actor thread.
/// Does NOT require `Send` so `!Send` `cpal::Stream` stays safely pinned to the actor thread.
pub trait AudioOutputBackend {
    fn list_devices(&self) -> Vec<AudioDeviceInfo>;
    fn open_stream(
        &mut self,
        device_id: Option<&str>,
    ) -> AppResult<(AudioDeviceInfo, Arc<SharedPcmBuffer>)>;
    fn play(&mut self) -> AppResult<()>;
    fn pause(&mut self) -> AppResult<()>;
    fn close_stream(&mut self);
}

pub struct CpalOutputBackend {
    stream: Option<Stream>,
}

impl Default for CpalOutputBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl CpalOutputBackend {
    pub fn new() -> Self {
        Self { stream: None }
    }

    fn device_name(device: &cpal::Device) -> String {
        device
            .description()
            .map(|d| d.name().to_string())
            .unwrap_or_else(|_| "Unknown audio device".to_string())
    }
}

impl AudioOutputBackend for CpalOutputBackend {
    fn list_devices(&self) -> Vec<AudioDeviceInfo> {
        let host = cpal::default_host();
        let default_name = host.default_output_device().map(|d| Self::device_name(&d));

        let Ok(devices) = host.output_devices() else {
            return Vec::new();
        };

        let mut list = Vec::new();
        for device in devices {
            let name = Self::device_name(&device);
            let Ok(cfg) = device.default_output_config() else {
                continue;
            };
            let is_default = default_name.as_deref() == Some(name.as_str());
            list.push(AudioDeviceInfo {
                id: name.clone(),
                name,
                sample_rate_hz: cfg.sample_rate(),
                channels: cfg.channels(),
                is_default,
            });
        }
        list
    }

    fn open_stream(
        &mut self,
        device_id: Option<&str>,
    ) -> AppResult<(AudioDeviceInfo, Arc<SharedPcmBuffer>)> {
        self.close_stream();

        let host = cpal::default_host();
        let default_name = host.default_output_device().map(|d| Self::device_name(&d));

        let device = if let Some(target_id) = device_id.map(str::trim).filter(|s| !s.is_empty()) {
            let devices = host.output_devices().map_err(|_| {
                AppError::audio_device("Could not enumerate Windows audio devices.")
            })?;
            devices
                .into_iter()
                .find(|d| Self::device_name(d) == target_id)
                .ok_or_else(|| {
                    AppError::audio_device("Selected audio output device is unavailable.")
                })?
        } else {
            host.default_output_device().ok_or_else(|| {
                AppError::audio_device("No default audio output device is available.")
            })?
        };

        let supported = device.default_output_config().map_err(|_| {
            AppError::audio_device("Could not query audio output device configuration.")
        })?;

        let sample_rate_hz = supported.sample_rate();
        let channels = supported.channels();
        let sample_format = supported.sample_format();
        let stream_config: StreamConfig = supported.into();
        let name = Self::device_name(&device);
        let is_default = default_name.as_deref() == Some(name.as_str());

        let buffer = Arc::new(SharedPcmBuffer::new(sample_rate_hz, 250));
        let cb_buf = Arc::clone(&buffer);
        let err_buf = Arc::clone(&buffer);
        let ch = channels as usize;

        let err_fn = move |err| {
            err_buf.mark_disconnected(format!("Audio output error: {err}"));
        };

        let stream = match sample_format {
            SampleFormat::F32 => device.build_output_stream(
                stream_config,
                move |data: &mut [f32], info: &cpal::OutputCallbackInfo| {
                    let (drained, epoch) = cb_buf.drain_into_f32(data, ch);
                    if let Some(ep) = epoch {
                        let ts = info.timestamp();
                        let prior_delay = ts.playback.saturating_duration_since(ts.callback);
                        cb_buf.record_output_delay_us(prior_delay, drained, sample_rate_hz, ep);
                    }
                },
                err_fn,
                None,
            ),
            SampleFormat::I16 => {
                let mut scratch = Vec::<f32>::new();
                device.build_output_stream(
                    stream_config,
                    move |data: &mut [i16], info: &cpal::OutputCallbackInfo| {
                        if scratch.len() < data.len() {
                            scratch.resize(data.len(), 0.0);
                        }
                        let slice = &mut scratch[..data.len()];
                        let (drained, epoch) = cb_buf.drain_into_f32(slice, ch);
                        if let Some(ep) = epoch {
                            let ts = info.timestamp();
                            let prior_delay = ts.playback.saturating_duration_since(ts.callback);
                            cb_buf.record_output_delay_us(prior_delay, drained, sample_rate_hz, ep);
                        }
                        for (dst, &src) in data.iter_mut().zip(slice.iter()) {
                            *dst = (src.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                        }
                    },
                    err_fn,
                    None,
                )
            }
            SampleFormat::U16 => {
                let mut scratch = Vec::<f32>::new();
                device.build_output_stream(
                    stream_config,
                    move |data: &mut [u16], info: &cpal::OutputCallbackInfo| {
                        if scratch.len() < data.len() {
                            scratch.resize(data.len(), 0.0);
                        }
                        let slice = &mut scratch[..data.len()];
                        let (drained, epoch) = cb_buf.drain_into_f32(slice, ch);
                        if let Some(ep) = epoch {
                            let ts = info.timestamp();
                            let prior_delay = ts.playback.saturating_duration_since(ts.callback);
                            cb_buf.record_output_delay_us(prior_delay, drained, sample_rate_hz, ep);
                        }
                        for (dst, &src) in data.iter_mut().zip(slice.iter()) {
                            *dst = ((src.clamp(-1.0, 1.0) * 0.5 + 0.5) * u16::MAX as f32) as u16;
                        }
                    },
                    err_fn,
                    None,
                )
            }
            _ => {
                return Err(AppError::audio_device(
                    "Audio output device uses an unsupported sample format.",
                ));
            }
        }
        .map_err(|_| AppError::audio_device("Could not open audio output stream."))?;

        self.stream = Some(stream);
        let info = AudioDeviceInfo {
            id: name.clone(),
            name,
            sample_rate_hz,
            channels,
            is_default,
        };
        Ok((info, buffer))
    }

    fn play(&mut self) -> AppResult<()> {
        let Some(stream) = self.stream.as_ref() else {
            return Err(AppError::audio_device("No audio output stream is open."));
        };
        stream
            .play()
            .map_err(|_| AppError::audio_device("Failed to start audio output stream."))
    }

    fn pause(&mut self) -> AppResult<()> {
        let Some(stream) = self.stream.as_ref() else {
            return Ok(());
        };
        stream
            .pause()
            .map_err(|_| AppError::audio_device("Failed to pause audio output stream."))
    }

    fn close_stream(&mut self) {
        self.stream = None;
    }
}

/// Deterministic in-memory output sink used for automated tests without hardware audio devices.
#[cfg(any(test, debug_assertions))]
#[derive(Default)]
pub struct MockOutputBackend {
    pub sample_rate_hz: u32,
    pub channels: u16,
    pub is_playing: bool,
    pub open_calls: u32,
    pub close_calls: u32,
    pub fail_open_remaining: u32,
    pub buffer: Option<Arc<SharedPcmBuffer>>,
}

#[cfg(any(test, debug_assertions))]
impl MockOutputBackend {
    pub fn new(sample_rate_hz: u32) -> Self {
        Self {
            sample_rate_hz,
            channels: 2,
            is_playing: false,
            open_calls: 0,
            close_calls: 0,
            fail_open_remaining: 0,
            buffer: None,
        }
    }
}

#[cfg(any(test, debug_assertions))]
impl AudioOutputBackend for MockOutputBackend {
    fn list_devices(&self) -> Vec<AudioDeviceInfo> {
        vec![AudioDeviceInfo {
            id: "mock-default".to_string(),
            name: "Mock Output".to_string(),
            sample_rate_hz: self.sample_rate_hz,
            channels: self.channels,
            is_default: true,
        }]
    }

    fn open_stream(
        &mut self,
        device_id: Option<&str>,
    ) -> AppResult<(AudioDeviceInfo, Arc<SharedPcmBuffer>)> {
        self.open_calls += 1;
        if self.fail_open_remaining > 0 {
            self.fail_open_remaining -= 1;
            return Err(AppError::audio_device(
                "Simulated output device open failure.",
            ));
        }
        let id = device_id.unwrap_or("mock-default").to_string();
        let buf = Arc::new(SharedPcmBuffer::new(self.sample_rate_hz, 250));
        self.buffer = Some(Arc::clone(&buf));
        Ok((
            AudioDeviceInfo {
                id: id.clone(),
                name: id,
                sample_rate_hz: self.sample_rate_hz,
                channels: self.channels,
                is_default: device_id.is_none(),
            },
            buf,
        ))
    }

    fn play(&mut self) -> AppResult<()> {
        if self.buffer.is_none() {
            return Err(AppError::audio_device("Mock stream not open."));
        }
        self.is_playing = true;
        Ok(())
    }

    fn pause(&mut self) -> AppResult<()> {
        self.is_playing = false;
        Ok(())
    }

    fn close_stream(&mut self) {
        self.is_playing = false;
        self.buffer = None;
        self.close_calls += 1;
    }
}
