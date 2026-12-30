use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use orbit_lib::audio::{
    AudioEngine, AudioFormatKind, AudioPlaybackState, DecodePacketResult, MockOutputBackend,
    SharedPcmBuffer, StereoResampler, TrackDecoder, MAX_AUDIO_RETRIES,
};
use orbit_lib::error::ErrorCode;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(
        r"C:\Users\Dell\.gemini\antigravity\brain\3eb923b6-13dc-4920-acbc-19c6153399f6\scratch\m1-spikes\fixtures",
    )
}

fn fixture_exists(name: &str) -> Option<PathBuf> {
    let p = fixtures_dir().join(name);
    p.exists().then_some(p)
}

#[test]
fn decoder_detects_and_decodes_all_supported_formats_and_rejects_wma_and_corrupt() {
    let cases = [
        ("test.mp3", AudioFormatKind::Mp3),
        ("test.wav", AudioFormatKind::Wav),
        ("test.flac", AudioFormatKind::Flac),
        ("test_aac.m4a", AudioFormatKind::Aac),
        ("test_alac.m4a", AudioFormatKind::Alac),
        ("test.ogg", AudioFormatKind::Vorbis),
        ("test.opus", AudioFormatKind::Opus),
        ("disguised_flac.mp3", AudioFormatKind::Flac), // content detection beats extension
    ];

    let mut scratch = Vec::new();
    for (file, expected_kind) in cases {
        let Some(path) = fixture_exists(file) else {
            panic!("Missing required audio fixture: {file}");
        };
        let mut dec = TrackDecoder::open(&path).unwrap_or_else(|e| panic!("open {file}: {e}"));
        assert_eq!(
            dec.info().format,
            expected_kind,
            "format mismatch for {file}"
        );
        assert!(
            dec.info().duration_ms.unwrap_or(0) >= 9_000,
            "duration too short for {file}"
        );

        let mut total_frames = 0usize;
        loop {
            match dec.decode_next_stereo(&mut scratch).unwrap() {
                DecodePacketResult::Samples { frames } => {
                    assert!(frames > 0);
                    assert_eq!(scratch.len(), frames * 2);
                    total_frames += frames;
                }
                DecodePacketResult::EndOfStream => break,
            }
        }
        assert!(dec.at_eof());
        assert!(total_frames > 0, "expected decoded frames for {file}");
    }

    // Unsupported WMA must fail with structured UnsupportedFormat error.
    let wma_err = TrackDecoder::open(&fixture_exists("test.wma").unwrap())
        .err()
        .expect("WMA must be rejected");
    assert_eq!(wma_err.code, ErrorCode::UnsupportedFormat);

    // Corrupt file must fail cleanly without panicking.
    let corrupt_err = TrackDecoder::open(&fixture_exists("corrupt.mp3").unwrap())
        .err()
        .expect("corrupt MP3 must be rejected");
    assert_eq!(corrupt_err.code, ErrorCode::UnsupportedFormat);

    // Missing file must return FileUnavailable.
    let missing_err = TrackDecoder::open(&fixtures_dir().join("does_not_exist.flac"))
        .err()
        .expect("missing file must error");
    assert_eq!(missing_err.code, ErrorCode::FileUnavailable);
}

#[test]
fn isomp4_aac_and_alac_reopen_reader_when_seeking_or_restarting_after_eof() {
    let mut scratch = Vec::new();
    for file in ["test_aac.m4a", "test_alac.m4a"] {
        let path = fixture_exists(file).expect("m4a fixture");
        let mut dec = TrackDecoder::open(&path).unwrap();

        // Mid-stream seek must succeed without forcing reopen.
        let mid_pos = dec.seek_ms(4_000).unwrap();
        assert!(
            (3_000..=5_500).contains(&mid_pos),
            "{file} mid seek pos={mid_pos}"
        );
        assert_eq!(dec.reopen_count(), 0);

        // Drain to EOF.
        while matches!(
            dec.decode_next_stereo(&mut scratch).unwrap(),
            DecodePacketResult::Samples { .. }
        ) {}
        assert!(dec.at_eof());

        // Post-EOF seek to 5s MUST reopen/re-probe cleanly and decode samples without atom error!
        let post_pos = dec.seek_ms(5_000).unwrap();
        assert!(
            dec.reopen_count() >= 1,
            "{file} must reopen reader after EOF"
        );
        assert!(!dec.at_eof());
        assert!(
            (3_500..=6_500).contains(&post_pos),
            "{file} post-EOF seek pos={post_pos}"
        );

        match dec.decode_next_stereo(&mut scratch).unwrap() {
            DecodePacketResult::Samples { frames } => assert!(frames > 0),
            DecodePacketResult::EndOfStream => {
                panic!("{file} unexpectedly hit EOF after reopen seek")
            }
        }
    }
}

#[test]
fn resampler_handles_48k_to_44k1_and_44k1_to_48k_and_passthrough() {
    // 1. Passthrough 48k -> 48k
    let input_1s_48k: Vec<f32> = (0..48_000).flat_map(|_| [0.25_f32, -0.25_f32]).collect();
    let mut pass = StereoResampler::new(48_000, 48_000);
    let mut out = Vec::new();
    pass.process_interleaved_stereo(&input_1s_48k, &mut out);
    assert_eq!(out.len(), 48_000 * 2);

    // 2. Downsample 48k -> 44.1k
    let mut down = StereoResampler::new(48_000, 44_100);
    out.clear();
    down.process_interleaved_stereo(&input_1s_48k, &mut out);
    let down_frames = out.len() / 2;
    assert!(
        (44_050..=44_150).contains(&down_frames),
        "expected ~44100 frames, got {down_frames}"
    );

    // 3. Upsample 44.1k -> 48k
    let input_1s_44k1: Vec<f32> = (0..44_100).flat_map(|_| [0.5_f32, 0.5_f32]).collect();
    let mut up = StereoResampler::new(44_100, 48_000);
    out.clear();
    up.process_interleaved_stereo(&input_1s_44k1, &mut out);
    let up_frames = out.len() / 2;
    assert!(
        (47_950..=48_050).contains(&up_frames),
        "expected ~48000 frames, got {up_frames}"
    );
}

#[test]
fn shared_pcm_buffer_applies_volume_mute_channels_and_counts_underruns() {
    let buf = SharedPcmBuffer::new(48_000, 100);
    buf.push_samples(&[1.0, -1.0, 0.5, -0.5]);
    buf.set_volume(0.5, false);

    let mut out = [0.0_f32; 4];
    buf.drain_into_f32(&mut out, 2);
    assert!((out[0] - 0.5).abs() < 1e-6);
    assert!((out[1] + 0.5).abs() < 1e-6);
    assert_eq!(buf.underrun_count(), 0);

    // Muted outputs silence while consuming samples.
    buf.set_volume(1.0, true);
    buf.drain_into_f32(&mut out, 2);
    assert_eq!(out, [0.0, 0.0, 0.0, 0.0]);
    assert!(buf.underrun_count() >= 1); // buffer ran dry on second frame
}

#[test]
fn audio_actor_lifecycle_volume_validation_and_shutdown_are_clean() {
    let events = Arc::new(Mutex::new(Vec::<AudioPlaybackState>::new()));
    let ev_clone = Arc::clone(&events);

    let engine = AudioEngine::spawn(
        || MockOutputBackend::new(48_000),
        Some(Arc::new(move |snap| {
            ev_clone.lock().unwrap().push(snap.state);
        })),
    );

    let initial = engine.get_state().unwrap();
    assert_eq!(initial.state, AudioPlaybackState::Idle);

    // Playing with nothing loaded returns validation error.
    assert_eq!(engine.play().unwrap_err().code, ErrorCode::ValidationError);

    // Invalid volume rejected.
    assert_eq!(
        engine.set_volume(1.5, false).unwrap_err().code,
        ErrorCode::ValidationError
    );

    // Load Opus (48 kHz) -> starts Paused at 0 (never autoplays).
    let loaded = engine.load(fixture_exists("test.opus").unwrap()).unwrap();
    assert_eq!(loaded.state, AudioPlaybackState::Paused);
    assert_eq!(loaded.position_ms, 0);
    assert_eq!(loaded.track.unwrap().format, AudioFormatKind::Opus);

    let playing = engine.play().unwrap();
    assert_eq!(playing.state, AudioPlaybackState::Playing);

    let vol = engine.set_volume(0.4, false).unwrap();
    assert!((vol.volume - 0.4).abs() < 1e-5);

    let seeked = engine.seek(4_000).unwrap();
    assert_eq!(seeked.state, AudioPlaybackState::Playing);
    assert!((3_000..=5_500).contains(&seeked.position_ms));

    let paused = engine.pause().unwrap();
    assert_eq!(paused.state, AudioPlaybackState::Paused);

    let stopped = engine.stop().unwrap();
    assert_eq!(stopped.state, AudioPlaybackState::Stopped);
    assert_eq!(stopped.position_ms, 0);

    // Clean shutdown terminates actor thread; subsequent commands return structured error.
    engine.shutdown();
    assert_eq!(
        engine.get_state().unwrap_err().code,
        ErrorCode::AudioDeviceError
    );
    assert!(!events.lock().unwrap().is_empty());
}

#[test]
fn audio_actor_handles_bounded_device_retries_and_disconnect_auto_pause() {
    // 1. Bounded retry failure stops at MAX_AUDIO_RETRIES with structured AudioDeviceError.
    let failing = AudioEngine::spawn(
        || {
            let mut m = MockOutputBackend::new(48_000);
            m.fail_open_remaining = 10;
            m
        },
        None,
    );
    failing.load(fixture_exists("test.flac").unwrap()).unwrap();
    let err = failing.play().unwrap_err();
    assert_eq!(err.code, ErrorCode::AudioDeviceError);
    let snap = failing.get_state().unwrap();
    assert_eq!(snap.state, AudioPlaybackState::Paused);
    assert_eq!(snap.retry_count, MAX_AUDIO_RETRIES);
    assert!(snap.device_disconnected);
    failing.shutdown();

    // 2. Active device disconnect auto-pauses and does NOT auto-resume on device switch.
    let buffer_slot: Arc<Mutex<Option<Arc<SharedPcmBuffer>>>> = Arc::new(Mutex::new(None));
    let slot_clone = Arc::clone(&buffer_slot);

    struct CapturingMock {
        inner: MockOutputBackend,
        slot: Arc<Mutex<Option<Arc<SharedPcmBuffer>>>>,
    }

    impl orbit_lib::audio::AudioOutputBackend for CapturingMock {
        fn list_devices(&self) -> Vec<orbit_lib::audio::AudioDeviceInfo> {
            self.inner.list_devices()
        }
        fn open_stream(
            &mut self,
            device_id: Option<&str>,
        ) -> orbit_lib::error::AppResult<(orbit_lib::audio::AudioDeviceInfo, Arc<SharedPcmBuffer>)>
        {
            let res = self.inner.open_stream(device_id)?;
            *self.slot.lock().unwrap() = Some(Arc::clone(&res.1));
            Ok(res)
        }
        fn play(&mut self) -> orbit_lib::error::AppResult<()> {
            self.inner.play()
        }
        fn pause(&mut self) -> orbit_lib::error::AppResult<()> {
            self.inner.pause()
        }
        fn close_stream(&mut self) {
            self.inner.close_stream();
        }
    }

    let engine = AudioEngine::spawn(
        move || CapturingMock {
            inner: MockOutputBackend::new(44_100),
            slot: slot_clone,
        },
        None,
    );
    engine.load(fixture_exists("test.mp3").unwrap()).unwrap();
    engine.play().unwrap();

    // Inject device disconnect via callback flag.
    buffer_slot
        .lock()
        .unwrap()
        .as_ref()
        .unwrap()
        .mark_disconnected("Headphones unplugged".to_string());

    thread::sleep(Duration::from_millis(45));
    let after_drop = engine.get_state().unwrap();
    assert_eq!(after_drop.state, AudioPlaybackState::Paused);
    assert!(after_drop.device_disconnected);

    // Switching/reconnecting device MUST remain paused (no auto-resume!).
    let after_reconnect = engine.set_device(None).unwrap();
    assert_eq!(after_reconnect.state, AudioPlaybackState::Paused);
    assert!(!after_reconnect.device_disconnected);

    engine.shutdown();
}

#[test]
fn shared_pcm_buffer_tracks_lock_free_queued_samples_and_snapshot_buffered_ms() {
    // 1. Default snapshot omits bufferedMs for backward compatibility.
    let idle = orbit_lib::audio::AudioEngineSnapshot::default();
    assert_eq!(idle.buffered_ms, None);
    let json = serde_json::to_string(&idle).unwrap();
    assert!(!json.contains("bufferedMs"));

    // 2. Lock-free queued_samples_relaxed matches push / drain / clear exactly.
    let buf = SharedPcmBuffer::new(48_000, 250);
    assert_eq!(buf.queued_samples_relaxed(), 0);
    let samples = vec![0.25_f32; 9_600]; // 4,800 stereo frames = 100ms at 48 kHz
    assert_eq!(buf.push_samples(&samples), 9_600);
    assert_eq!(buf.queued_samples_relaxed(), 9_600);
    assert_eq!(buf.queued_samples_relaxed(), buf.queued_samples());

    let mut out = vec![0.0_f32; 4_800]; // drain 2,400 stereo frames = 50ms
    let (drained_frames, epoch_before_clear) = buf.drain_into_f32(&mut out, 2);
    let epoch_before_clear = epoch_before_clear.expect("uncontended drain returns epoch");
    assert_eq!(drained_frames, 2_400);
    assert_eq!(buf.queued_samples_relaxed(), 4_800);
    assert_eq!(buf.queued_samples_relaxed(), buf.queued_samples());

    // Record disjoint callback in-flight delay: prior 25ms + drained 50ms = 75ms.
    // Total accounted = queued 50ms + in-flight 75ms = 125ms (zero double-counting).
    assert!(buf.record_output_delay_us(
        Duration::from_millis(25),
        drained_frames,
        48_000,
        epoch_before_clear
    ));
    assert_eq!(buf.in_flight_output_us_relaxed(), 75_000);

    // Partial underrun: request 4,800 frames (100ms) when only 2,400 frames (50ms) remain.
    // Only the 2,400 real frames may be counted — never zero-padded silence.
    let mut big_out = vec![0.0_f32; 9_600];
    let (real_drained, epoch_underrun) = buf.drain_into_f32(&mut big_out, 2);
    let epoch_underrun = epoch_underrun.expect("uncontended drain returns epoch");
    assert_eq!(real_drained, 2_400);
    assert!(buf.record_output_delay_us(
        Duration::from_millis(10),
        real_drained,
        48_000,
        epoch_underrun
    ));
    assert_eq!(buf.in_flight_output_us_relaxed(), 60_000);

    // Deterministic interleaving regression: clear() advances epoch and zeroes delay;
    // a delayed pre-clear callback write MUST be rejected atomically (never restores stale value).
    buf.clear();
    assert_eq!(buf.queued_samples_relaxed(), 0);
    assert_eq!(buf.in_flight_output_us_relaxed(), 0);
    assert!(!buf.record_output_delay_us(
        Duration::from_millis(25),
        drained_frames,
        48_000,
        epoch_before_clear
    ));
    assert_eq!(buf.in_flight_output_us_relaxed(), 0);

    // A fresh post-clear callback using the new epoch IS accepted normally.
    assert_eq!(buf.push_samples(&vec![0.1_f32; 4_800]), 4_800);
    let (post_drained, post_epoch) = buf.drain_into_f32(&mut out, 2);
    let post_epoch = post_epoch.expect("post-clear epoch");
    assert_ne!(post_epoch, epoch_before_clear);
    assert!(buf.record_output_delay_us(
        Duration::from_millis(12),
        post_drained,
        48_000,
        post_epoch
    ));
    assert_eq!(buf.in_flight_output_us_relaxed(), 62_000);

    // 3. Real actor emits None before stream open, real buffered_ms > 0 while playing,
    //    and Some(0) after stop clears PCM buffers.
    let engine = AudioEngine::spawn(|| MockOutputBackend::new(48_000), None);
    assert_eq!(engine.get_state().unwrap().buffered_ms, None);

    engine.load(fixture_exists("test.flac").unwrap()).unwrap();
    assert_eq!(engine.get_state().unwrap().buffered_ms, None);

    let playing = engine.play().unwrap();
    assert_eq!(playing.state, AudioPlaybackState::Playing);
    assert!(
        playing.buffered_ms.is_some_and(|ms| ms > 0 && ms <= 500),
        "expected realistic queued PCM buffered_ms, got {:?}",
        playing.buffered_ms
    );

    let stopped = engine.stop().unwrap();
    assert_eq!(stopped.buffered_ms, Some(0));

    engine.shutdown();
}
