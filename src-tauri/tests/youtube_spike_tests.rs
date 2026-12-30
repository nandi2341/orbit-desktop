use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use orbit_lib::audio::{
    AudioEngine, AudioFormatKind, AudioPlaybackState, DecodePacketResult, MockOutputBackend,
    TrackDecoder,
};
use orbit_lib::lyrics::http::{CancellationToken, HttpResponse};
use orbit_lib::youtube::{
    detect_ytdlp_in_paths, extract_expire_unix, parse_album_browse_response,
    parse_artist_browse_response, parse_duration_ms, parse_search_response,
    parse_ytdlp_print_output, upscale_google_thumbnail_url, validate_browse_id,
    validate_googlevideo_url, validate_video_id, validate_youtube_thumbnail_url, PostRequest,
    PostTransport, ResolvedAudioStream, StreamFileCache, StreamUrlCache, YouTubeErrorCode,
    YouTubeMusicSearchClient, YouTubeResult, YouTubeStreamResolver, DEFAULT_MAX_STREAM_CACHE_BYTES,
    DEFAULT_MAX_TRACK_BYTES,
};

struct MockPostTransport {
    captured: Mutex<Option<PostRequest>>,
    response: HttpResponse,
}

impl PostTransport for MockPostTransport {
    fn execute(
        &self,
        request: &PostRequest,
        token: &CancellationToken,
    ) -> YouTubeResult<HttpResponse> {
        if token.is_cancelled() {
            return Err(orbit_lib::youtube::YouTubeError::new(
                YouTubeErrorCode::Cancelled,
                "cancelled",
            ));
        }
        *self.captured.lock().unwrap() = Some(request.clone());
        Ok(self.response.clone())
    }
}

fn sample_innertube_json() -> Vec<u8> {
    serde_json::json!({
        "contents": {
            "tabbedSearchResultsRenderer": {
                "tabs": [{
                    "tabRenderer": {
                        "content": {
                            "sectionListRenderer": {
                                "contents": [{
                                    "musicShelfRenderer": {
                                        "contents": [
                                            {
                                                "musicResponsiveListItemRenderer": {
                                                    "playlistItemData": { "videoId": "lYBUbBu4W08" },
                                                    "flexColumns": [
                                                        {
                                                            "musicResponsiveListItemFlexColumnRenderer": {
                                                                "text": { "runs": [{ "text": "Never Gonna Give You Up" }] }
                                                            }
                                                        },
                                                        {
                                                            "musicResponsiveListItemFlexColumnRenderer": {
                                                                "text": {
                                                                    "runs": [
                                                                        {
                                                                            "text": "Rick Astley",
                                                                            "navigationEndpoint": {
                                                                                "browseEndpoint": {
                                                                                    "browseEndpointContextSupportedConfigs": {
                                                                                        "browseEndpointContextMusicConfig": {
                                                                                            "pageType": "MUSIC_PAGE_TYPE_ARTIST"
                                                                                        }
                                                                                    }
                                                                                }
                                                                            }
                                                                        },
                                                                        { "text": " • " },
                                                                        {
                                                                            "text": "Whenever You Need Somebody",
                                                                            "navigationEndpoint": {
                                                                                "browseEndpoint": {
                                                                                    "browseEndpointContextSupportedConfigs": {
                                                                                        "browseEndpointContextMusicConfig": {
                                                                                            "pageType": "MUSIC_PAGE_TYPE_ALBUM"
                                                                                        }
                                                                                    }
                                                                                }
                                                                            }
                                                                        },
                                                                        { "text": " • " },
                                                                        { "text": "3:34" }
                                                                    ]
                                                                }
                                                            }
                                                        }
                                                    ],
                                                    "thumbnail": {
                                                        "musicThumbnailRenderer": {
                                                            "thumbnail": {
                                                                "thumbnails": [
                                                                    { "url": "https://yt3.googleusercontent.com/small", "width": 60, "height": 60 },
                                                                    { "url": "https://yt3.googleusercontent.com/large", "width": 120, "height": 120 }
                                                                ]
                                                            }
                                                        }
                                                    }
                                                }
                                            },
                                            {
                                                "musicResponsiveListItemRenderer": {
                                                    "playlistItemData": { "videoId": "lYBUbBu4W08" },
                                                    "flexColumns": [
                                                        { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Duplicate Entry" }] } } }
                                                    ]
                                                }
                                            },
                                            {
                                                "musicResponsiveListItemRenderer": {
                                                    "playlistItemData": { "videoId": "bad-id" },
                                                    "flexColumns": [
                                                        { "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": [{ "text": "Invalid ID Row" }] } } }
                                                    ]
                                                }
                                            }
                                        ]
                                    }
                                }]
                            }
                        }
                    }
                }]
            }
        }
    })
    .to_string()
    .into_bytes()
}

#[test]
fn video_id_and_duration_validation_rules() {
    assert_eq!(validate_video_id("lYBUbBu4W08").unwrap(), "lYBUbBu4W08");
    assert_eq!(validate_video_id("  a_B-1234567  ").unwrap(), "a_B-1234567");
    assert_eq!(
        validate_video_id("short").unwrap_err().code,
        YouTubeErrorCode::InvalidVideoId
    );
    assert_eq!(
        validate_video_id("--exec=cmd1").unwrap_err().code,
        YouTubeErrorCode::InvalidVideoId
    );
    assert_eq!(
        validate_video_id("abc/defghij").unwrap_err().code,
        YouTubeErrorCode::InvalidVideoId
    );

    assert_eq!(parse_duration_ms("3:34"), Some(214_000));
    assert_eq!(parse_duration_ms("0:45"), Some(45_000));
    assert_eq!(parse_duration_ms("1:02:03"), Some(3_723_000));
    assert_eq!(parse_duration_ms("3:99"), None);
    assert_eq!(parse_duration_ms("views"), None);
}

#[test]
fn innertube_parser_and_client_extract_deduped_song_metadata() {
    let parsed = parse_search_response(&sample_innertube_json(), 10).unwrap();
    assert_eq!(parsed.len(), 1);
    assert_eq!(parsed[0].video_id, "lYBUbBu4W08");
    assert_eq!(parsed[0].title, "Never Gonna Give You Up");
    assert_eq!(parsed[0].artist, "Rick Astley");
    assert_eq!(
        parsed[0].album.as_deref(),
        Some("Whenever You Need Somebody")
    );
    assert_eq!(parsed[0].duration_ms, Some(214_000));
    assert_eq!(
        parsed[0].thumbnail_url.as_deref(),
        Some("https://yt3.googleusercontent.com/large")
    );

    let mock = Arc::new(MockPostTransport {
        captured: Mutex::new(None),
        response: HttpResponse {
            status_code: 200,
            content_type: Some("application/json".to_string()),
            retry_after_secs: None,
            location: None,
            body: sample_innertube_json(),
        },
    });
    let client = YouTubeMusicSearchClient::new(mock.clone());
    let token = CancellationToken::new();
    let results = client.search_songs("never gonna", 5, &token).unwrap();
    assert_eq!(results.len(), 1);

    let req = mock.captured.lock().unwrap().clone().unwrap();
    assert!(req.url.starts_with("https://music.youtube.com/"));
    assert_eq!(req.allowed_hosts, &["music.youtube.com"]);

    token.cancel();
    assert_eq!(
        client.search_songs("never gonna", 5, &token).unwrap_err().code,
        YouTubeErrorCode::Cancelled
    );
}

#[test]
fn googlevideo_url_validator_and_ytdlp_detection_enforce_policies() {
    let valid = "https://rr2---sn-in2pq-jb3d.googlevideo.com/videoplayback?itag=251&expire=1900000000";
    assert!(validate_googlevideo_url(valid, false).is_ok());
    assert_eq!(extract_expire_unix(valid), Some(1_900_000_000));

    for bad in [
        "http://rr2---sn-in2pq-jb3d.googlevideo.com/videoplayback",
        "https://rr2---sn-in2pq-jb3d.googlevideo.com:8443/videoplayback",
        "https://user:pass@rr2---sn-in2pq-jb3d.googlevideo.com/videoplayback",
        "https://evilgooglevideo.com/videoplayback",
        "https://googlevideo.com/videoplayback",
        "https://127.0.0.1/videoplayback",
        "https://rr1.googlevideo.com/bad url",
    ] {
        assert_eq!(
            validate_googlevideo_url(bad, false).unwrap_err().code,
            YouTubeErrorCode::SecurityRejected,
            "expected SecurityRejected for {bad}"
        );
    }

    let missing = detect_ytdlp_in_paths(vec![PathBuf::from("nonexistent_dir_orbit_spike")])
        .unwrap_err();
    assert_eq!(missing.code, YouTubeErrorCode::YtdlpNotFound);
    assert_eq!(missing.code.as_str(), "YTDLP_NOT_FOUND");
}

#[test]
fn ytdlp_print_parser_and_short_ttl_cache_work_in_memory() {
    let line = "251\twebm\topus\t129.055\t3445462\t214.0\thttps://rr2---sn-in2pq-jb3d.googlevideo.com/videoplayback?itag=251&expire=2000000000";
    let stream = parse_ytdlp_print_output("lYBUbBu4W08", line, false).unwrap();
    assert_eq!(stream.format_id.as_deref(), Some("251"));
    assert_eq!(stream.ext, "webm");
    assert_eq!(stream.codec.as_deref(), Some("opus"));
    assert_eq!(stream.content_length_bytes, Some(3_445_462));
    assert_eq!(stream.duration_ms, Some(214_000));
    assert_eq!(stream.expires_at_unix, Some(2_000_000_000));

    let cache = StreamUrlCache::new(Duration::from_millis(60), 2);
    cache.insert(stream.clone());
    assert_eq!(cache.len(), 1);
    assert!(cache.get("lYBUbBu4W08").is_some());

    // Capacity eviction at max=2.
    let mut s2 = stream.clone();
    s2.video_id = "aaaaaaaaaaa".to_string();
    let mut s3 = stream.clone();
    s3.video_id = "bbbbbbbbbbb".to_string();
    cache.insert(s2);
    thread::sleep(Duration::from_millis(5));
    cache.insert(s3);
    assert_eq!(cache.len(), 2);

    // TTL expiration.
    thread::sleep(Duration::from_millis(80));
    assert!(cache.get("bbbbbbbbbbb").is_none());

    // Already-expired Google URL must not be cached.
    let mut expired = ResolvedAudioStream {
        expires_at_unix: Some(1_000),
        ..stream
    };
    expired.video_id = "ccccccccccc".to_string();
    cache.insert(expired);
    assert!(cache.get("ccccccccccc").is_none());
}

#[test]
#[ignore = "live network spike: run with -- --ignored --nocapture"]
fn live_spike_innertube_search_ytdlp_resolve_and_webm_opus_playback() {
    let token = CancellationToken::new();
    let search_client = YouTubeMusicSearchClient::default();

    // (a) Measure InnerTube search latency across 3 queries.
    let queries = ["never gonna give you up", "lofi hip hop", "bohemian rhapsody"];
    let mut search_times_ms = Vec::new();
    let mut selected = None;
    for q in queries {
        let t0 = Instant::now();
        let results = search_client
            .search_songs(q, 5, &token)
            .unwrap_or_else(|e| panic!("InnerTube search failed for '{q}': {e}"));
        let elapsed = t0.elapsed().as_millis();
        search_times_ms.push(elapsed);
        println!(
            "[SPIKE] InnerTube search '{q}' -> {} results in {elapsed} ms (top: {} - {} [{}])",
            results.len(),
            results[0].artist,
            results[0].title,
            results[0].video_id
        );
        assert!(!results.is_empty(), "expected non-empty search results for '{q}'");
        if selected.is_none() {
            selected = Some(results[0].clone());
        }
    }
    let avg_search_ms = search_times_ms.iter().sum::<u128>() / search_times_ms.len() as u128;
    println!("[SPIKE] Average InnerTube search time: {avg_search_ms} ms");

    let target_track = selected.unwrap();

    // (b) Resolve audio stream via yt-dlp (supports optional ORBIT_TEST_YTDLP_PATH if subshell PATH is stale).
    let mut resolver = YouTubeStreamResolver::new();
    if let Ok(custom) = std::env::var("ORBIT_TEST_YTDLP_PATH") {
        let p = PathBuf::from(custom);
        if p.is_file() {
            resolver = resolver.with_executable(p);
        }
    }

    let t_resolve_1 = Instant::now();
    let (stream, hit_1) = resolver
        .resolve_audio_stream(&target_track.video_id, &token)
        .unwrap_or_else(|e| panic!("yt-dlp resolve failed: {e}"));
    let resolve_cold_ms = t_resolve_1.elapsed().as_millis();
    assert!(!hit_1, "first resolve must be cold miss");

    let t_resolve_2 = Instant::now();
    let (stream_cached, hit_2) = resolver
        .resolve_audio_stream(&target_track.video_id, &token)
        .unwrap();
    let resolve_warm_ms = t_resolve_2.elapsed().as_millis();
    assert!(hit_2, "second resolve must hit in-memory TTL cache");
    assert_eq!(stream.url, stream_cached.url);

    println!(
        "[SPIKE] yt-dlp resolve {} -> format_id={:?} ext={} codec={:?} abr={:?} bytes={:?} dur_ms={:?} | cold={resolve_cold_ms} ms, cache_hit={resolve_warm_ms} ms",
        target_track.video_id,
        stream.format_id,
        stream.ext,
        stream.codec,
        stream.bitrate_kbps,
        stream.content_length_bytes,
        stream.duration_ms
    );

    // (c) Download into bounded temp stream cache and test Symphonia + Opus + AudioEngine!
    let cache_dir = std::env::temp_dir().join(format!("orbit_yt_spike_{}", uuid::Uuid::new_v4()));
    let file_cache = StreamFileCache::new(
        cache_dir.clone(),
        DEFAULT_MAX_STREAM_CACHE_BYTES,
        DEFAULT_MAX_TRACK_BYTES,
    )
    .unwrap();

    let t_dl = Instant::now();
    let (audio_path, dl_bytes, cache_hit) = file_cache
        .get_or_download(&stream, &token)
        .unwrap_or_else(|e| panic!("stream download failed: {e} (details: {:?})", e.details));
    let dl_ms = t_dl.elapsed().as_millis();
    assert!(!cache_hit);
    let mb_per_s = if dl_ms > 0 {
        (dl_bytes as f64 / (1024.0 * 1024.0)) / (dl_ms as f64 / 1000.0)
    } else {
        0.0
    };
    println!(
        "[SPIKE] Downloaded {} bytes in {dl_ms} ms ({mb_per_s:.2} MB/s) -> {}",
        dl_bytes,
        audio_path.display()
    );

    // Native TrackDecoder verification (probe + decode + mid-seek + backward seek + EOF + post-EOF seek).
    let mut dec = TrackDecoder::open(&audio_path)
        .unwrap_or_else(|e| panic!("TrackDecoder::open failed for webm/opus: {e}"));
    println!(
        "[SPIKE] TrackDecoder probed: format={:?} container={} rate={}Hz ch={} dur_ms={:?}",
        dec.info().format,
        dec.info().container,
        dec.info().sample_rate_hz,
        dec.info().channels,
        dec.info().duration_ms
    );
    assert_eq!(dec.info().format, AudioFormatKind::Opus);
    assert_eq!(dec.info().container, "webm");

    let mut scratch = Vec::new();
    let mut initial_frames = 0usize;
    for _ in 0..50 {
        match dec.decode_next_stereo(&mut scratch).unwrap() {
            DecodePacketResult::Samples { frames } => initial_frames += frames,
            DecodePacketResult::EndOfStream => break,
        }
    }
    assert!(initial_frames > 0, "expected decoded Opus frames");

    let fwd = dec.seek_ms(30_000).unwrap();
    println!("[SPIKE] Forward seek(30_000ms) -> actual={fwd}ms");
    assert!((25_000..=35_000).contains(&fwd), "unexpected forward seek pos {fwd}");
    assert!(matches!(
        dec.decode_next_stereo(&mut scratch).unwrap(),
        DecodePacketResult::Samples { frames } if frames > 0
    ));

    let back = dec.seek_ms(10_000).unwrap();
    println!("[SPIKE] Backward seek(10_000ms) -> actual={back}ms");
    assert!((5_000..=15_000).contains(&back), "unexpected backward seek pos {back}");

    // Drain to EOF.
    let mut drained_packets = 0usize;
    while matches!(
        dec.decode_next_stereo(&mut scratch).unwrap(),
        DecodePacketResult::Samples { .. }
    ) {
        drained_packets += 1;
    }
    assert!(dec.at_eof());
    println!("[SPIKE] Drained {drained_packets} packets to EOF cleanly");

    // Post-EOF seek back to 0 and 20s.
    let restart_pos = dec.seek_ms(0).unwrap();
    println!("[SPIKE] Post-EOF seek(0ms) -> actual={restart_pos}ms (reopens={})", dec.reopen_count());
    assert!(matches!(
        dec.decode_next_stereo(&mut scratch).unwrap(),
        DecodePacketResult::Samples { frames } if frames > 0
    ));

    // Also verify post-EOF seek to non-zero position (20s) reopens cleanly.
    while matches!(
        dec.decode_next_stereo(&mut scratch).unwrap(),
        DecodePacketResult::Samples { .. }
    ) {}
    let post_eof_mid = dec
        .seek_ms(20_000)
        .expect("post-EOF seek to 20s must reopen webm/mkv cleanly");
    println!(
        "[SPIKE] Post-EOF seek(20_000ms) -> actual={post_eof_mid}ms (reopens={})",
        dec.reopen_count()
    );
    assert!(
        (15_000..=25_000).contains(&post_eof_mid),
        "unexpected post-EOF seek pos {post_eof_mid}"
    );

    // Exercise AudioEngine lifecycle: Load -> Play -> Volume -> Pause -> Resume -> Seek -> Stop -> Shutdown.
    let engine = AudioEngine::spawn(|| MockOutputBackend::new(48_000), None);
    let snap = engine.load(audio_path.clone()).unwrap();
    assert_eq!(snap.state, AudioPlaybackState::Paused);
    assert_eq!(snap.track.as_ref().unwrap().format, AudioFormatKind::Opus);
    assert_eq!(snap.track.as_ref().unwrap().container, "webm");

    let snap = engine.play().unwrap();
    assert_eq!(snap.state, AudioPlaybackState::Playing);
    let snap = engine.set_volume(0.65, false).unwrap();
    assert!((snap.volume - 0.65).abs() < 1e-6);
    thread::sleep(Duration::from_millis(80));
    let snap = engine.pause().unwrap();
    assert_eq!(snap.state, AudioPlaybackState::Paused);
    let snap = engine.seek(45_000).unwrap();
    assert!((40_000..=50_000).contains(&snap.position_ms));
    let snap = engine.resume().unwrap();
    assert_eq!(snap.state, AudioPlaybackState::Playing);
    let snap = engine.stop().unwrap();
    assert_eq!(snap.state, AudioPlaybackState::Stopped);
    engine.shutdown();

    // Auto-cleanup verification.
    let stats_before = file_cache.stats();
    assert_eq!(stats_before.entry_count, 1);
    drop(file_cache);
    assert!(!audio_path.exists(), "temp stream file must be auto-cleaned on drop");
    let _ = std::fs::remove_dir_all(&cache_dir);
    println!("[SPIKE] Cleanup verified: zero leftover temp files.");
}

#[test]
fn thumbnail_upscale_validation_and_browse_parsers_work() {
    let raw = "https://yt3.googleusercontent.com/abc123=w60-h60-l90-rj";
    assert_eq!(
        upscale_google_thumbnail_url(raw),
        "https://yt3.googleusercontent.com/abc123=w544-h544-l90-rj"
    );
    assert!(validate_youtube_thumbnail_url(raw, false).is_ok());
    assert!(validate_youtube_thumbnail_url("https://i.ytimg.com/vi/lYBUbBu4W08/hqdefault.jpg", false).is_ok());
    assert!(validate_youtube_thumbnail_url("https://lh3.googleusercontent.com/xyz=w120-h120", false).is_ok());
    assert_eq!(
        validate_youtube_thumbnail_url("https://evil.example.com/a.jpg", false)
            .unwrap_err()
            .code,
        YouTubeErrorCode::SecurityRejected
    );
    assert_eq!(
        validate_youtube_thumbnail_url("http://yt3.googleusercontent.com/a.jpg", false)
            .unwrap_err()
            .code,
        YouTubeErrorCode::SecurityRejected
    );

    assert!(validate_browse_id("MPREb_dcYZhAh5urI").is_ok());
    assert!(validate_browse_id("UCwZEU0wAwIyZb4x5G_KJp2w").is_ok());
    assert!(validate_browse_id("../etc").is_err());

    let album_json = serde_json::json!({
        "contents": {
            "twoColumnBrowseResultsRenderer": {
                "tabs": [{
                    "tabRenderer": {
                        "content": {
                            "sectionListRenderer": {
                                "contents": [{
                                    "musicResponsiveHeaderRenderer": {
                                        "title": { "runs": [{ "text": "Whenever You Need Somebody" }] },
                                        "subtitle": { "runs": [{ "text": "Album" }, { "text": " • " }, { "text": "1987" }] },
                                        "straplineTextOne": {
                                            "runs": [{
                                                "text": "Rick Astley",
                                                "navigationEndpoint": {
                                                    "browseEndpoint": {
                                                        "browseId": "UCwZEU0wAwIyZb4x5G_KJp2w",
                                                        "browseEndpointContextSupportedConfigs": {
                                                            "browseEndpointContextMusicConfig": { "pageType": "MUSIC_PAGE_TYPE_ARTIST" }
                                                        }
                                                    }
                                                }
                                            }]
                                        },
                                        "thumbnail": {
                                            "musicThumbnailRenderer": {
                                                "thumbnail": {
                                                    "thumbnails": [{ "url": "https://yt3.googleusercontent.com/alb=w120-h120-l90-rj", "width": 120, "height": 120 }]
                                                }
                                            }
                                        }
                                    }
                                }]
                            }
                        }
                    }
                }],
                "secondaryContents": {
                    "sectionListRenderer": {
                        "contents": [{
                            "musicShelfRenderer": {
                                "contents": [{
                                    "musicResponsiveListItemRenderer": {
                                        "playlistItemData": { "videoId": "dQw4w9WgXcQ" },
                                        "flexColumns": [{
                                            "musicResponsiveListItemFlexColumnRenderer": {
                                                "text": { "runs": [{ "text": "Never Gonna Give You Up" }] }
                                            }
                                        }],
                                        "fixedColumns": [{
                                            "musicResponsiveListItemFixedColumnRenderer": {
                                                "text": { "runs": [{ "text": "3:34" }] }
                                            }
                                        }]
                                    }
                                }]
                            }
                        }]
                    }
                }
            }
        }
    })
    .to_string()
    .into_bytes();

    let album = parse_album_browse_response("MPREb_dcYZhAh5urI", &album_json).unwrap();
    assert_eq!(album.title, "Whenever You Need Somebody");
    assert_eq!(album.artist, "Rick Astley");
    assert_eq!(album.artist_browse_id.as_deref(), Some("UCwZEU0wAwIyZb4x5G_KJp2w"));
    assert_eq!(album.year.as_deref(), Some("1987"));
    assert_eq!(
        album.thumbnail_url.as_deref(),
        Some("https://yt3.googleusercontent.com/alb=w544-h544-l90-rj")
    );
    assert_eq!(album.tracks.len(), 1);
    assert_eq!(album.tracks[0].duration_ms, Some(214_000));

    let artist_json = serde_json::json!({
        "header": {
            "musicImmersiveHeaderRenderer": {
                "title": { "runs": [{ "text": "Rick Astley" }] },
                "thumbnail": {
                    "musicThumbnailRenderer": {
                        "thumbnail": {
                            "thumbnails": [{ "url": "https://yt3.googleusercontent.com/art=w120-h120", "width": 120, "height": 120 }]
                        }
                    }
                }
            }
        },
        "contents": {
            "singleColumnBrowseResultsRenderer": {
                "tabs": [{
                    "tabRenderer": {
                        "content": {
                            "sectionListRenderer": {
                                "contents": [{
                                    "musicCarouselShelfRenderer": {
                                        "header": {
                                            "musicCarouselShelfBasicHeaderRenderer": {
                                                "title": { "runs": [{ "text": "Albums" }] }
                                            }
                                        },
                                        "contents": [{
                                            "musicTwoRowItemRenderer": {
                                                "title": { "runs": [{ "text": "Are We There Yet?" }] },
                                                "subtitle": { "runs": [{ "text": "2023" }] },
                                                "navigationEndpoint": {
                                                    "browseEndpoint": { "browseId": "MPREb_Me5NUhDIBWQ" }
                                                },
                                                "thumbnailRenderer": {
                                                    "musicThumbnailRenderer": {
                                                        "thumbnail": {
                                                            "thumbnails": [{ "url": "https://yt3.googleusercontent.com/aw=w120-h120", "width": 120, "height": 120 }]
                                                        }
                                                    }
                                                }
                                            }
                                        }]
                                    }
                                }]
                            }
                        }
                    }
                }]
            }
        }
    })
    .to_string()
    .into_bytes();

    let artist = parse_artist_browse_response("UCwZEU0wAwIyZb4x5G_KJp2w", &artist_json).unwrap();
    assert_eq!(artist.name, "Rick Astley");
    assert_eq!(artist.albums.len(), 1);
    assert_eq!(artist.albums[0].browse_id, "MPREb_Me5NUhDIBWQ");
    assert_eq!(artist.albums[0].subtitle.as_deref(), Some("2023"));
}
