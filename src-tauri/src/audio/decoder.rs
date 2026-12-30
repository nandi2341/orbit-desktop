use std::fs::File;
use std::path::{Path, PathBuf};

use symphonia::core::audio::GenericAudioBufferRef;
use symphonia::core::codecs::audio::well_known::{
    CODEC_ID_AAC, CODEC_ID_ALAC, CODEC_ID_FLAC, CODEC_ID_MP3, CODEC_ID_OPUS, CODEC_ID_PCM_ALAW,
    CODEC_ID_PCM_F32BE, CODEC_ID_PCM_F32LE, CODEC_ID_PCM_F64BE, CODEC_ID_PCM_F64LE,
    CODEC_ID_PCM_MULAW, CODEC_ID_PCM_S16BE, CODEC_ID_PCM_S16LE, CODEC_ID_PCM_S24BE,
    CODEC_ID_PCM_S24LE, CODEC_ID_PCM_S32BE, CODEC_ID_PCM_S32LE, CODEC_ID_PCM_U8, CODEC_ID_VORBIS,
};
use symphonia::core::codecs::audio::{AudioCodecId, AudioDecoder, AudioDecoderOptions};
use symphonia::core::codecs::registry::CodecRegistry;
use symphonia::core::common::Tier;
use symphonia::core::errors::Error as SymphError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::units::Time;
use symphonia_opus::OpusDecoder;

use crate::audio::models::{AudioFormatKind, AudioTrackInfo};
use crate::error::{AppError, AppResult};

/// Stateful linear stereo resampler converting arbitrary input sample rate to device rate.
/// Runs strictly inside the dedicated audio actor thread with bounded memory.
#[derive(Debug, Clone)]
pub struct StereoResampler {
    src_rate: u32,
    dst_rate: u32,
    phase: f64,
    prev_l: f32,
    prev_r: f32,
    has_prev: bool,
}

impl StereoResampler {
    pub fn new(src_rate: u32, dst_rate: u32) -> Self {
        Self {
            src_rate: src_rate.max(1),
            dst_rate: dst_rate.max(1),
            phase: 0.0,
            prev_l: 0.0,
            prev_r: 0.0,
            has_prev: false,
        }
    }

    pub fn set_rates(&mut self, src_rate: u32, dst_rate: u32) {
        let next_src = src_rate.max(1);
        let next_dst = dst_rate.max(1);
        if self.src_rate != next_src || self.dst_rate != next_dst {
            self.src_rate = next_src;
            self.dst_rate = next_dst;
            self.reset();
        }
    }

    pub fn reset(&mut self) {
        self.phase = 0.0;
        self.prev_l = 0.0;
        self.prev_r = 0.0;
        self.has_prev = false;
    }

    /// Consumes interleaved stereo `input` (`[L, R, L, R, ...]`) and appends resampled stereo frames into `out`.
    pub fn process_interleaved_stereo(&mut self, input: &[f32], out: &mut Vec<f32>) {
        let in_frames = input.len() / 2;
        if in_frames == 0 {
            return;
        }

        if self.src_rate == self.dst_rate {
            out.extend_from_slice(&input[..in_frames * 2]);
            let last = (in_frames - 1) * 2;
            self.prev_l = input[last];
            self.prev_r = input[last + 1];
            self.has_prev = true;
            return;
        }

        let step = self.src_rate as f64 / self.dst_rate as f64;
        if !self.has_prev {
            self.prev_l = input[0];
            self.prev_r = input[1];
            self.has_prev = true;
            self.phase = 0.0;
        }

        // Virtual stream starts with `prev` at index -1.0 and `input[0..in_frames]` at 0..in_frames-1.
        while self.phase < in_frames as f64 {
            let idx_floor = self.phase.floor() as isize;
            let frac = (self.phase - self.phase.floor()) as f32;

            let (l0, r0) = if idx_floor < 0 {
                (self.prev_l, self.prev_r)
            } else {
                let i = (idx_floor as usize).min(in_frames - 1) * 2;
                (input[i], input[i + 1])
            };
            let next_idx = idx_floor + 1;
            let (l1, r1) = if next_idx <= 0 {
                (input[0], input[1])
            } else if (next_idx as usize) >= in_frames {
                break;
            } else {
                let i = (next_idx as usize) * 2;
                (input[i], input[i + 1])
            };

            out.push(l0 + (l1 - l0) * frac);
            out.push(r0 + (r1 - r0) * frac);
            self.phase += step;
        }

        self.phase -= in_frames as f64;
        let last = (in_frames - 1) * 2;
        self.prev_l = input[last];
        self.prev_r = input[last + 1];
    }
}

pub fn build_codec_registry() -> CodecRegistry {
    let mut registry = CodecRegistry::new();
    symphonia::default::register_enabled_codecs(&mut registry);
    registry.register_audio_decoder_at_tier::<OpusDecoder>(Tier::Fallback);
    registry
}

fn classify_codec(codec_id: AudioCodecId) -> AudioFormatKind {
    if codec_id == CODEC_ID_MP3 {
        AudioFormatKind::Mp3
    } else if codec_id == CODEC_ID_FLAC {
        AudioFormatKind::Flac
    } else if codec_id == CODEC_ID_AAC {
        AudioFormatKind::Aac
    } else if codec_id == CODEC_ID_ALAC {
        AudioFormatKind::Alac
    } else if codec_id == CODEC_ID_VORBIS {
        AudioFormatKind::Vorbis
    } else if codec_id == CODEC_ID_OPUS {
        AudioFormatKind::Opus
    } else if matches!(
        codec_id,
        CODEC_ID_PCM_S16LE
            | CODEC_ID_PCM_S16BE
            | CODEC_ID_PCM_S24LE
            | CODEC_ID_PCM_S24BE
            | CODEC_ID_PCM_S32LE
            | CODEC_ID_PCM_S32BE
            | CODEC_ID_PCM_U8
            | CODEC_ID_PCM_F32LE
            | CODEC_ID_PCM_F32BE
            | CODEC_ID_PCM_F64LE
            | CODEC_ID_PCM_F64BE
            | CODEC_ID_PCM_ALAW
            | CODEC_ID_PCM_MULAW
    ) {
        AudioFormatKind::Wav
    } else {
        AudioFormatKind::Unsupported
    }
}

fn container_name_for_format(kind: AudioFormatKind) -> &'static str {
    match kind {
        AudioFormatKind::Mp3 => "mp3",
        AudioFormatKind::Wav => "wav",
        AudioFormatKind::Flac => "flac",
        AudioFormatKind::Aac | AudioFormatKind::Alac => "mp4",
        AudioFormatKind::Vorbis => "ogg",
        AudioFormatKind::Opus => "ogg",
        AudioFormatKind::Unsupported => "unknown",
    }
}

fn detect_container_name(path: &Path, kind: AudioFormatKind) -> &'static str {
    if let Ok(mut f) = File::open(path) {
        use std::io::Read;
        let mut header = [0u8; 64];
        if let Ok(n) = f.read(&mut header) {
            let slice = &header[..n];
            if slice.len() >= 4 && slice[..4] == [0x1A, 0x45, 0xDF, 0xA3] {
                if slice.windows(4).any(|w| w == b"webm") {
                    return "webm";
                }
                return "mkv";
            }
            if slice.len() >= 4 && &slice[..4] == b"OggS" {
                return "ogg";
            }
        }
    }
    container_name_for_format(kind)
}

/// Converts any Symphonia `GenericAudioBufferRef` into interleaved stereo `f32` samples (`[-1.0, 1.0]`).
/// Handles mono→dual-mono and multi-channel downmix to L/R.
fn audio_buffer_to_stereo_f32(buf: GenericAudioBufferRef<'_>, out: &mut Vec<f32>) {
    let frames = buf.frames();
    let channels = buf.num_planes();
    if frames == 0 || channels == 0 {
        return;
    }

    let mut interleaved = Vec::<f32>::with_capacity(frames * channels);
    buf.copy_to_vec_interleaved(&mut interleaved);

    out.reserve(frames * 2);
    if channels == 1 {
        for &s in interleaved.iter().take(frames) {
            let clamped = s.clamp(-1.0, 1.0);
            out.push(clamped);
            out.push(clamped);
        }
    } else {
        for frame in interleaved.chunks_exact(channels).take(frames) {
            out.push(frame[0].clamp(-1.0, 1.0));
            out.push(frame[1].clamp(-1.0, 1.0));
        }
    }
}

pub enum DecodePacketResult {
    Samples { frames: usize },
    EndOfStream,
}

/// Native Symphonia + symphonia-opus track decoder.
/// Explicitly tracks EOF and container kind so AAC/M4A & ALAC/M4A reopen cleanly
/// when seeking or restarting after EOF (avoiding `isomp4: no atom pending read`).
pub struct TrackDecoder {
    path: PathBuf,
    format: Box<dyn FormatReader>,
    decoder: Box<dyn AudioDecoder>,
    track_id: u32,
    info: AudioTrackInfo,
    decoded_frames: u64,
    at_eof: bool,
    reopen_count: u32,
    time_base_num: u64,
    time_base_den: u64,
}

impl TrackDecoder {
    /// Opens and probes an audio file strictly by container/codec content (never extension alone).
    pub fn open(path: &Path) -> AppResult<Self> {
        let codecs = build_codec_registry();
        Self::open_with_registry(path, &codecs, 0)
    }

    fn open_with_registry(
        path: &Path,
        codecs: &CodecRegistry,
        reopen_count: u32,
    ) -> AppResult<Self> {
        if !path.exists() {
            return Err(AppError::file_unavailable(
                "AudioTrack",
                "Audio file could not be found on disk.",
            ));
        }

        let file = File::open(path).map_err(|_| {
            AppError::file_unavailable("AudioTrack", "Audio file could not be opened for reading.")
        })?;
        let mss = MediaSourceStream::new(Box::new(file), Default::default());

        // Intentionally omit extension hint first so disguised/renamed containers are detected by content.
        let mut hint = Hint::new();
        let probe = symphonia::default::get_probe();
        let format = match probe.probe(
            &hint,
            mss,
            FormatOptions::default(),
            MetadataOptions::default(),
        ) {
            Ok(f) => f,
            Err(_) => {
                // Fallback retry with extension hint for headerless MP3 edge cases.
                let file_retry = File::open(path).map_err(|_| {
                    AppError::file_unavailable(
                        "AudioTrack",
                        "Audio file could not be reopened for format probing.",
                    )
                })?;
                if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                    hint.with_extension(ext);
                }
                let mss_retry = MediaSourceStream::new(Box::new(file_retry), Default::default());
                probe
                    .probe(
                        &hint,
                        mss_retry,
                        FormatOptions::default(),
                        MetadataOptions::default(),
                    )
                    .map_err(|_| {
                        AppError::unsupported_format(
                            "AudioTrack",
                            "Unsupported or corrupted audio container format.",
                        )
                    })?
            }
        };

        let Some(track) = format.default_track(TrackType::Audio) else {
            return Err(AppError::unsupported_format(
                "AudioTrack",
                "File does not contain a playable audio stream.",
            ));
        };
        let track_id = track.id;
        let audio_params = track
            .codec_params
            .as_ref()
            .and_then(|p| p.audio())
            .ok_or_else(|| {
                AppError::unsupported_format(
                    "AudioTrack",
                    "Audio stream parameters could not be read.",
                )
            })?
            .clone();

        let format_kind = classify_codec(audio_params.codec);
        if !format_kind.is_supported() {
            return Err(AppError::unsupported_format(
                "AudioTrack",
                "Audio codec is not supported by ORBIT.",
            ));
        }

        let sample_rate_hz = audio_params.sample_rate.unwrap_or(44_100).max(1);
        let channels = audio_params
            .channels
            .as_ref()
            .map(|c| c.count() as u16)
            .unwrap_or(2)
            .max(1);

        let (time_base_num, time_base_den) = track
            .time_base
            .map(|tb| (tb.numer.get() as u64, tb.denom.get() as u64))
            .unwrap_or((1, sample_rate_hz as u64));

        let duration_ms = track.num_frames.map(|frames| {
            let num = frames as u128 * time_base_num as u128 * 1000u128;
            (num / time_base_den.max(1) as u128) as u64
        });

        let decoder = codecs
            .make_audio_decoder(&audio_params, &AudioDecoderOptions::default())
            .map_err(|_| {
                AppError::unsupported_format(
                    "AudioTrack",
                    "No compatible audio decoder is available for this stream.",
                )
            })?;

        let info = AudioTrackInfo {
            file_path: path.to_string_lossy().to_string(),
            format: format_kind,
            container: detect_container_name(path, format_kind).to_string(),
            sample_rate_hz,
            channels,
            duration_ms,
        };

        Ok(Self {
            path: path.to_path_buf(),
            format,
            decoder,
            track_id,
            info,
            decoded_frames: 0,
            at_eof: false,
            reopen_count,
            time_base_num,
            time_base_den,
        })
    }

    pub fn info(&self) -> &AudioTrackInfo {
        &self.info
    }

    pub fn position_ms(&self) -> u64 {
        let sr = self.info.sample_rate_hz.max(1) as u128;
        ((self.decoded_frames as u128 * 1000u128) / sr) as u64
    }

    pub fn at_eof(&self) -> bool {
        self.at_eof
    }

    pub fn reopen_count(&self) -> u32 {
        self.reopen_count
    }

    /// Reopens and re-probes the underlying file reader (used for AAC/M4A & ALAC/M4A
    /// EOF seek/restart per Decision 106).
    pub fn reopen_and_seek(&mut self, target_ms: u64) -> AppResult<u64> {
        let codecs = build_codec_registry();
        let fresh =
            Self::open_with_registry(&self.path, &codecs, self.reopen_count.saturating_add(1))?;
        *self = fresh;
        if target_ms == 0 {
            self.decoded_frames = 0;
            self.at_eof = false;
            return Ok(0);
        }
        self.seek_ms_internal(target_ms)
    }

    /// Seeks to `target_ms`. Automatically reopens/re-probes exhausted ISOMP4 readers
    /// (AAC/M4A, ALAC/M4A) so post-EOF seek/restart never hits `isomp4: no atom pending read`.
    pub fn seek_ms(&mut self, target_ms: u64) -> AppResult<u64> {
        let clamped_ms = match self.info.duration_ms {
            Some(dur) => target_ms.min(dur),
            None => target_ms,
        };

        let needs_reopen_after_eof = self.info.format.is_isomp4_container()
            || matches!(self.info.container.as_str(), "webm" | "mkv");

        if self.at_eof && needs_reopen_after_eof {
            return self.reopen_and_seek(clamped_ms);
        }

        if self.at_eof && clamped_ms == 0 {
            return self.reopen_and_seek(0);
        }

        match self.seek_ms_internal(clamped_ms) {
            Ok(pos) => Ok(pos),
            Err(_) if needs_reopen_after_eof => self.reopen_and_seek(clamped_ms),
            Err(err) => Err(err),
        }
    }

    fn seek_ms_internal(&mut self, target_ms: u64) -> AppResult<u64> {
        let secs = (target_ms / 1000) as i64;
        let nanos = ((target_ms % 1000) as u32) * 1_000_000;
        let seek_time = Time::try_new(secs, nanos).ok_or_else(|| {
            AppError::validation(
                "AudioEngine",
                "positionMs",
                "Seek timestamp is out of range.",
            )
        })?;

        let seeked = self
            .format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time: seek_time,
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|_| {
                AppError::audio_decode("Could not seek to the requested playback position.")
            })?;

        self.decoder.reset();
        self.at_eof = false;

        let ts_nonneg = seeked.actual_ts.get().max(0) as u128;
        let actual_ms = ((ts_nonneg * self.time_base_num as u128 * 1000u128)
            / self.time_base_den.max(1) as u128) as u64;
        self.decoded_frames =
            ((actual_ms as u128 * self.info.sample_rate_hz as u128) / 1000u128) as u64;
        Ok(self.position_ms())
    }

    /// Decodes the next audio packet into interleaved stereo `f32` samples.
    /// Safely skips non-target packets and 0-frame Ogg Vorbis priming packets.
    pub fn decode_next_stereo(&mut self, out: &mut Vec<f32>) -> AppResult<DecodePacketResult> {
        out.clear();
        if self.at_eof {
            return Ok(DecodePacketResult::EndOfStream);
        }

        loop {
            match self.format.next_packet() {
                Ok(Some(packet)) => {
                    if packet.track_id != self.track_id {
                        continue;
                    }
                    match self.decoder.decode(&packet) {
                        Ok(buf) => {
                            let frames = buf.frames();
                            if frames == 0 {
                                // Skip Ogg Vorbis overlap-add / priming packets safely.
                                continue;
                            }
                            self.decoded_frames = self.decoded_frames.saturating_add(frames as u64);
                            audio_buffer_to_stereo_f32(buf, out);
                            return Ok(DecodePacketResult::Samples { frames });
                        }
                        Err(SymphError::ResetRequired) => {
                            self.decoder.reset();
                            continue;
                        }
                        Err(SymphError::DecodeError(_)) => {
                            return Err(AppError::audio_decode(
                                "Audio packet decoding failed due to a damaged stream.",
                            ));
                        }
                        Err(_) => {
                            return Err(AppError::audio_decode(
                                "An unexpected audio decoding error occurred.",
                            ));
                        }
                    }
                }
                Ok(None) => {
                    self.at_eof = true;
                    return Ok(DecodePacketResult::EndOfStream);
                }
                Err(SymphError::IoError(err))
                    if err.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    self.at_eof = true;
                    return Ok(DecodePacketResult::EndOfStream);
                }
                Err(_) => {
                    return Err(AppError::audio_decode(
                        "Audio container read error occurred during playback.",
                    ));
                }
            }
        }
    }
}
