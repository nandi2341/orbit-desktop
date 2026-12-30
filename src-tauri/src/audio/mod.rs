pub mod actor;
pub mod decoder;
pub mod models;
pub mod output;

pub use actor::{AudioEngine, StateListener, MAX_AUDIO_RETRIES};
pub use decoder::{build_codec_registry, DecodePacketResult, StereoResampler, TrackDecoder};
pub use models::{
    AudioDeviceInfo, AudioEngineSnapshot, AudioFormatKind, AudioPlaybackState, AudioTrackInfo,
};
pub use output::{AudioOutputBackend, CpalOutputBackend, SharedPcmBuffer};

#[cfg(any(test, debug_assertions))]
pub use output::MockOutputBackend;
