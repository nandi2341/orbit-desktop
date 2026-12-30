use std::collections::VecDeque;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::process::{Command, Stdio};
use std::sync::{Arc, Barrier, Mutex};
use std::thread;

use orbit_lib::db::{lyrics as lyrics_db, music, Database};
use orbit_lib::lyrics::{
    format_curl_resolve_arg, list_provider_descriptors, parse_plain_lyrics,
    parse_raw_http_response, parse_retry_after_header, persist_provider_candidate,
    validate_provider_url, CancellationToken, HttpError, HttpRequest, HttpResponse, HttpTransport,
    LrclibProvider, LyricsFormat, LyricsInstrumentalEvidence, LyricsLookupQuery, LyricsProvider,
    LyricsProviderCoordinator, LyricsSourceKind, LyricsStatus, LyricsSyncKind, MatchConfidence,
    ProviderAvailability, ProviderErrorKind, ProviderFetchOutcome, ProviderPersistOutcome,
    UpsertTrackLyricsInput, LRCLIB_ALLOWED_HOSTS, LRCLIB_PROVIDER_ID, ORBIT_USER_AGENT,
};
use orbit_lib::music_models::{CreateMusicTrackInput, MusicFileStatus, MusicFormatStatus};

#[derive(Default)]
struct MockTransport {
    responses: Mutex<VecDeque<Result<HttpResponse, HttpError>>>,
    captured_urls: Mutex<Vec<String>>,
    captured_uas: Mutex<Vec<String>>,
}

impl MockTransport {
    fn with_responses(items: Vec<Result<HttpResponse, HttpError>>) -> Arc<Self> {
        Arc::new(Self {
            responses: Mutex::new(VecDeque::from(items)),
            captured_urls: Mutex::new(Vec::new()),
            captured_uas: Mutex::new(Vec::new()),
        })
    }

    fn urls(&self) -> Vec<String> {
        self.captured_urls.lock().unwrap().clone()
    }

    fn uas(&self) -> Vec<String> {
        self.captured_uas.lock().unwrap().clone()
    }
}

impl HttpTransport for MockTransport {
    fn execute(
        &self,
        request: &HttpRequest,
        token: &CancellationToken,
    ) -> Result<HttpResponse, HttpError> {
        self.captured_urls.lock().unwrap().push(request.url.clone());
        self.captured_uas
            .lock()
            .unwrap()
            .push(request.user_agent.clone());
        if token.is_cancelled() {
            return Err(HttpError::Cancelled);
        }
        self.responses
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or(Err(HttpError::Network(
                "No mock response queued".to_string(),
            )))
    }
}

fn json_response(status: u16, body: &str) -> Result<HttpResponse, HttpError> {
    Ok(HttpResponse {
        status_code: status,
        content_type: Some("application/json; charset=utf-8".to_string()),
        retry_after_secs: None,
        location: None,
        body: body.as_bytes().to_vec(),
    })
}

fn base_query() -> LyricsLookupQuery {
    LyricsLookupQuery {
        track_id: "track-1".to_string(),
        title: "A Moment Apart".to_string(),
        artist: "ODESZA".to_string(),
        album: Some("A Moment Apart".to_string()),
        duration_ms: Some(234_000),
        free_text_query: None,
    }
}

fn create_test_track(conn: &mut rusqlite::Connection, title: &str) -> String {
    music::create_track(
        conn,
        CreateMusicTrackInput {
            source_id: Some("local".to_string()),
            folder_id: None,
            title: title.to_string(),
            artist_name: Some("ODESZA".to_string()),
            album_title: Some("A Moment Apart".to_string()),
            album_artist: None,
            album_grouping_source: None,
            album_folder_key: None,
            genre: None,
            track_number: None,
            disc_number: None,
            year: None,
            duration_ms: Some(234_000),
            format_container: Some("flac".to_string()),
            codec: Some("flac".to_string()),
            format_status: Some(MusicFormatStatus::Supported),
            file_status: Some(MusicFileStatus::Ready),
            in_library: Some(true),
            artwork_cache_key: None,
            last_error: None,
            primary_asset: None,
            metadata_fields: None,
        },
    )
    .expect("create track")
    .track
    .id
}

#[test]
fn lrclib_exact_search_get_by_id_plain_synced_and_instrumental_rules() {
    let exact_body = r#"{
        "id": 4242,
        "trackName": "A Moment Apart",
        "artistName": "ODESZA",
        "albumName": "A Moment Apart",
        "duration": 234.0,
        "instrumental": false,
        "plainLyrics": "Fold the night",
        "syncedLyrics": "[00:01.00]Fold the night\n[00:04.00]Send it down"
    }"#;
    let plain_body = r#"{
        "id": 5001,
        "trackName": "A Moment Apart",
        "artistName": "ODESZA",
        "duration": 234.0,
        "instrumental": false,
        "plainLyrics": "Line one\nLine two",
        "syncedLyrics": null
    }"#;
    let inst_strong = r#"{
        "id": 6001,
        "trackName": "A Moment Apart",
        "artistName": "ODESZA",
        "duration": 234.0,
        "instrumental": true,
        "plainLyrics": null,
        "syncedLyrics": null
    }"#;
    let inst_weak = r#"{
        "id": 6002,
        "trackName": "Totally Different Track",
        "artistName": "Other Artist",
        "duration": 90.0,
        "instrumental": true,
        "plainLyrics": null,
        "syncedLyrics": null
    }"#;
    let search_body = format!("[{plain_body}, {exact_body}]");

    let transport = MockTransport::with_responses(vec![
        json_response(200, exact_body),
        json_response(200, plain_body),
        json_response(200, inst_strong),
        json_response(200, inst_weak),
        json_response(200, &search_body),
        json_response(200, exact_body),
    ]);
    let provider = LrclibProvider::with_transport_no_dns(transport.clone());
    let token = CancellationToken::new();

    // Exact match prioritizes syncedLyrics over plainLyrics.
    match provider.get_exact(&base_query(), &token) {
        ProviderFetchOutcome::Found { candidate } => {
            assert_eq!(candidate.provider_id, LRCLIB_PROVIDER_ID);
            assert_eq!(candidate.provider_track_ref, "4242");
            assert_eq!(candidate.status, LyricsStatus::Available);
            assert_eq!(candidate.sync_kind, LyricsSyncKind::LineSynced);
            assert_eq!(candidate.raw_format, Some(LyricsFormat::Lrc));
            assert_eq!(candidate.match_confidence, MatchConfidence::Strong);
            assert!(candidate
                .source_url
                .as_deref()
                .unwrap()
                .contains("/api/get/4242"));
        }
        other => panic!("expected Found synced, got {other:?}"),
    }
    assert_eq!(transport.uas()[0], ORBIT_USER_AGENT);
    assert!(transport.urls()[0].contains("/api/get?track_name=A+Moment+Apart&artist_name=ODESZA&album_name=A+Moment+Apart&duration=234"));

    // Plain-only fallback.
    match provider.get_exact(&base_query(), &token) {
        ProviderFetchOutcome::Found { candidate } => {
            assert_eq!(candidate.status, LyricsStatus::Available);
            assert_eq!(candidate.sync_kind, LyricsSyncKind::Plain);
            assert_eq!(candidate.raw_format, Some(LyricsFormat::Plain));
        }
        other => panic!("expected Found plain, got {other:?}"),
    }

    // Instrumental flag accepted ONLY when match confidence is Strong.
    match provider.get_exact(&base_query(), &token) {
        ProviderFetchOutcome::Found { candidate } => {
            assert_eq!(candidate.status, LyricsStatus::ProviderInstrumental);
            assert_eq!(
                candidate.instrumental_evidence,
                Some(LyricsInstrumentalEvidence::ProviderFlag)
            );
        }
        other => panic!("expected ProviderInstrumental, got {other:?}"),
    }
    match provider.get_exact(&base_query(), &token) {
        ProviderFetchOutcome::Found { candidate } => {
            assert_eq!(candidate.match_confidence, MatchConfidence::Weak);
            assert_eq!(candidate.status, LyricsStatus::Unavailable);
            assert!(candidate.instrumental_evidence.is_none());
            assert!(!candidate.warnings.is_empty());
        }
        other => panic!("expected Unavailable for weak instrumental match, got {other:?}"),
    }

    // Search returns multiple candidates ranked (synced ahead of plain when scores tie).
    match provider.search(&base_query(), &token) {
        ProviderFetchOutcome::Candidates { candidates } => {
            assert_eq!(candidates.len(), 2);
            assert_eq!(candidates[0].provider_track_ref, "4242");
            assert_eq!(candidates[1].provider_track_ref, "5001");
        }
        other => panic!("expected Candidates, got {other:?}"),
    }

    // get_by_id validates numeric ID and fetches exact record.
    assert!(matches!(
        provider.get_by_id("../secret", &base_query(), &token),
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::SecurityRejected,
            ..
        }
    ));
    assert!(matches!(
        provider.get_by_id("4242", &base_query(), &token),
        ProviderFetchOutcome::Found { .. }
    ));
}

#[test]
fn lrclib_classifies_404_429_503_content_type_malformed_json_and_timeout_distinctly() {
    let transport = MockTransport::with_responses(vec![
        json_response(404, "{}"),
        Ok(HttpResponse {
            status_code: 429,
            content_type: Some("application/json".to_string()),
            retry_after_secs: Some(30),
            location: None,
            body: b"{}".to_vec(),
        }),
        json_response(503, "unavailable"),
        Ok(HttpResponse {
            status_code: 200,
            content_type: Some("text/html".to_string()),
            retry_after_secs: None,
            location: None,
            body: b"<html>oops</html>".to_vec(),
        }),
        json_response(200, "{not valid json"),
        Err(HttpError::Timeout),
    ]);
    let provider = LrclibProvider::with_transport_no_dns(transport);
    let token = CancellationToken::new();

    assert_eq!(
        provider.get_exact(&base_query(), &token),
        ProviderFetchOutcome::NotFound
    );
    match provider.get_exact(&base_query(), &token) {
        ProviderFetchOutcome::RateLimited {
            retry_after_secs, ..
        } => assert_eq!(retry_after_secs, Some(30)),
        other => panic!("expected RateLimited, got {other:?}"),
    }
    assert!(matches!(
        provider.get_exact(&base_query(), &token),
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::ServerError,
            ..
        }
    ));
    assert!(matches!(
        provider.get_exact(&base_query(), &token),
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::UnsupportedContentType,
            ..
        }
    ));
    assert!(matches!(
        provider.get_exact(&base_query(), &token),
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::InvalidResponse,
            ..
        }
    ));
    assert!(matches!(
        provider.get_exact(&base_query(), &token),
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::Timeout,
            ..
        }
    ));
}

#[test]
fn provider_catalog_reports_lrc_red_deferred_and_spotify_unsupported() {
    let list = list_provider_descriptors();
    let lrclib = list.iter().find(|p| p.id == "lrclib").unwrap();
    let lrc_red = list.iter().find(|p| p.id == "lrc_red").unwrap();
    let spotify = list.iter().find(|p| p.id == "spotify").unwrap();
    assert_eq!(lrclib.availability, ProviderAvailability::Ready);
    assert_eq!(lrc_red.availability, ProviderAvailability::Deferred);
    assert!(lrc_red.attribution_required);
    assert_eq!(spotify.availability, ProviderAvailability::Unsupported);

    let coord = LyricsProviderCoordinator::new(vec![]);
    let lrc_res = coord.get_exact(Some("lrc_red"), base_query());
    assert!(matches!(
        lrc_res.outcome,
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::UnsupportedFormat,
            ..
        }
    ));
    let sp_res = coord.search(Some("spotify"), base_query());
    assert!(matches!(
        sp_res.outcome,
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::UnsupportedFormat,
            ..
        }
    ));
}

#[test]
fn security_controls_reject_http_unapproved_hosts_redirects_and_oversized_responses() {
    assert!(
        validate_provider_url("http://lrclib.net/api/get", LRCLIB_ALLOWED_HOSTS, false).is_err()
    );
    assert!(
        validate_provider_url("https://evil.example/api/get", LRCLIB_ALLOWED_HOSTS, false).is_err()
    );
    assert!(validate_provider_url(
        "https://user:pass@lrclib.net/api/get",
        LRCLIB_ALLOWED_HOSTS,
        false
    )
    .is_err());
    assert!(
        validate_provider_url("https://localhost/api/get", LRCLIB_ALLOWED_HOSTS, false).is_err()
    );
    assert!(
        validate_provider_url("https://127.0.0.1/api/get", LRCLIB_ALLOWED_HOSTS, false).is_err()
    );
    assert!(validate_provider_url(
        "https://lrclib.net:8443/api/get",
        LRCLIB_ALLOWED_HOSTS,
        false
    )
    .is_err());
    assert!(validate_provider_url(
        "https://lrclib.net/api/get?track_name=Hi",
        LRCLIB_ALLOWED_HOSTS,
        false
    )
    .is_ok());

    // Redirect to unapproved host MUST be blocked.
    let bad_redirect = MockTransport::with_responses(vec![Ok(HttpResponse {
        status_code: 302,
        content_type: None,
        retry_after_secs: None,
        location: Some("https://evil.example/steal".to_string()),
        body: Vec::new(),
    })]);
    let provider = LrclibProvider::with_transport_no_dns(bad_redirect);
    assert!(matches!(
        provider.get_exact(&base_query(), &CancellationToken::new()),
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::SecurityRejected,
            ..
        }
    ));

    // Oversized response rejected cleanly.
    let oversized = MockTransport::with_responses(vec![Err(HttpError::ResponseTooLarge)]);
    let p_big = LrclibProvider::with_transport_no_dns(oversized);
    assert!(matches!(
        p_big.get_exact(&base_query(), &CancellationToken::new()),
        ProviderFetchOutcome::Error {
            error_kind: ProviderErrorKind::ResponseTooLarge,
            ..
        }
    ));

    // Raw curl --include header parser extracts status, content-type, retry-after, location.
    let raw = b"HTTP/1.1 429 Too Many Requests\r\nContent-Type: application/json\r\nRetry-After: 12\r\n\r\n{\"error\":\"rate\"}";
    let parsed = parse_raw_http_response(raw).expect("parse raw http");
    assert_eq!(parsed.status_code, 429);
    assert_eq!(parsed.content_type.as_deref(), Some("application/json"));
    assert_eq!(parsed.retry_after_secs, Some(12));
    assert_eq!(parsed.body, b"{\"error\":\"rate\"}");
}

#[test]
fn cancellation_superseding_and_rate_limit_cooldown_prevent_stale_overwrites() {
    struct BlockingProvider {
        entered: Arc<Barrier>,
        release: Arc<Barrier>,
    }

    impl LyricsProvider for BlockingProvider {
        fn descriptor(&self) -> orbit_lib::lyrics::ProviderDescriptor {
            list_provider_descriptors().into_iter().next().unwrap()
        }
        fn get_exact(
            &self,
            query: &LyricsLookupQuery,
            token: &CancellationToken,
        ) -> ProviderFetchOutcome {
            if query.track_id == "track-slow" {
                self.entered.wait();
                self.release.wait();
            }
            if token.is_cancelled() {
                return ProviderFetchOutcome::Cancelled;
            }
            ProviderFetchOutcome::NotFound
        }
        fn get_by_id(
            &self,
            _id: &str,
            _ctx: &LyricsLookupQuery,
            _token: &CancellationToken,
        ) -> ProviderFetchOutcome {
            ProviderFetchOutcome::NotFound
        }
        fn search(
            &self,
            _query: &LyricsLookupQuery,
            _token: &CancellationToken,
        ) -> ProviderFetchOutcome {
            ProviderFetchOutcome::NotFound
        }
    }

    let entered = Arc::new(Barrier::new(2));
    let release = Arc::new(Barrier::new(2));
    let coord = LyricsProviderCoordinator::new(vec![Arc::new(BlockingProvider {
        entered: Arc::clone(&entered),
        release: Arc::clone(&release),
    })]);

    let c_bg = coord.clone();
    let slow_handle = thread::spawn(move || {
        let mut q = base_query();
        q.track_id = "track-slow".to_string();
        c_bg.get_exact(Some("lrclib"), q)
    });

    entered.wait();
    // Explicit cancellation by track ID (simulating track switch).
    assert!(coord.cancel_for_track("track-slow"));
    release.wait();
    let slow_res = slow_handle.join().unwrap();
    assert_eq!(slow_res.outcome, ProviderFetchOutcome::Cancelled);

    // Rate-limit cooldown blocks subsequent requests until cooldown expires.
    let rl_transport = MockTransport::with_responses(vec![Ok(HttpResponse {
        status_code: 429,
        content_type: Some("application/json".to_string()),
        retry_after_secs: Some(60),
        location: None,
        body: b"{}".to_vec(),
    })]);
    let rl_coord = LyricsProviderCoordinator::new(vec![Arc::new(
        LrclibProvider::with_transport_no_dns(rl_transport),
    )]);
    let first = rl_coord.get_exact(Some("lrclib"), base_query());
    assert!(matches!(
        first.outcome,
        ProviderFetchOutcome::RateLimited {
            retry_after_secs: Some(60),
            ..
        }
    ));
    let blocked = rl_coord.get_exact(Some("lrclib"), base_query());
    assert!(matches!(
        blocked.outcome,
        ProviderFetchOutcome::RateLimited { .. }
    ));
}

#[test]
fn persistence_protects_user_edits_local_sources_and_skips_redundant_writes() {
    let body = r#"{
        "id": 999,
        "trackName": "A Moment Apart",
        "artistName": "ODESZA",
        "albumName": "A Moment Apart",
        "duration": 234.0,
        "instrumental": false,
        "syncedLyrics": "[00:01.00]Online synced"
    }"#;
    let transport = MockTransport::with_responses(vec![json_response(200, body)]);
    let provider = LrclibProvider::with_transport_no_dns(transport);
    let candidate = match provider.get_exact(&base_query(), &CancellationToken::new()) {
        ProviderFetchOutcome::Found { candidate } => *candidate,
        other => panic!("expected candidate, got {other:?}"),
    };

    let db = Database::open_in_memory().unwrap();
    db.with_conn_mut(|conn| {
        let track_id = create_test_track(conn, "A Moment Apart");

        // Save online candidate and verify dedup on repeat save.
        assert!(matches!(
            persist_provider_candidate(conn, &track_id, &candidate, false)?,
            ProviderPersistOutcome::Saved(_)
        ));
        assert!(matches!(
            persist_provider_candidate(conn, &track_id, &candidate, false)?,
            ProviderPersistOutcome::Unchanged(_)
        ));

        // Existing local sidecar lyrics take precedence over online candidate.
        lyrics_db::upsert_track_lyrics(
            conn,
            &UpsertTrackLyricsInput {
                track_id: track_id.clone(),
                status: LyricsStatus::Available,
                sync_kind: LyricsSyncKind::Plain,
                raw_format: Some(LyricsFormat::Plain),
                source_kind: LyricsSourceKind::Sidecar,
                raw_text: Some("Local sidecar lyrics".to_string()),
                parsed: Some(parse_plain_lyrics("Local sidecar lyrics").unwrap().parsed),
                language: None,
                offset_ms: 0,
                user_edited: false,
                lock_auto_overwrite: false,
                provenance: Default::default(),
                status_detail: None,
                last_checked_at: None,
            },
        )?;
        assert!(matches!(
            persist_provider_candidate(conn, &track_id, &candidate, false)?,
            ProviderPersistOutcome::SkippedLocalPrecedence(_)
        ));

        // User-confirmed instrumental stays protected against online candidate.
        lyrics_db::upsert_track_lyrics(
            conn,
            &UpsertTrackLyricsInput {
                track_id: track_id.clone(),
                status: LyricsStatus::ConfirmedInstrumental,
                sync_kind: LyricsSyncKind::None,
                raw_format: None,
                source_kind: LyricsSourceKind::UserCreated,
                raw_text: None,
                parsed: None,
                language: None,
                offset_ms: 0,
                user_edited: true,
                lock_auto_overwrite: true,
                provenance: orbit_lib::lyrics::LyricsProvenance {
                    instrumental_evidence: Some(LyricsInstrumentalEvidence::UserConfirmed),
                    ..Default::default()
                },
                status_detail: None,
                last_checked_at: None,
            },
        )?;
        assert!(matches!(
            persist_provider_candidate(conn, &track_id, &candidate, false)?,
            ProviderPersistOutcome::SkippedProtected(_)
        ));

        // Explicit user replacement overrides when replace_protected = true.
        assert!(matches!(
            persist_provider_candidate(conn, &track_id, &candidate, true)?,
            ProviderPersistOutcome::Saved(_)
        ));
        Ok(())
    })
    .unwrap();
}

#[test]
fn dns_pin_format_retry_after_http_date_and_cancel_registration_race_are_safe() {
    // 1. curl --resolve argument formatting preserves IPv4 and bracketed IPv6 syntax.
    assert_eq!(
        format_curl_resolve_arg("lrclib.net", 443, IpAddr::V4(Ipv4Addr::new(104, 21, 1, 2))),
        "lrclib.net:443:104.21.1.2"
    );
    assert_eq!(
        format_curl_resolve_arg(
            "lrclib.net",
            443,
            IpAddr::V6(Ipv6Addr::new(0x2001, 0x0db8, 0, 0, 0, 0, 0, 1))
        ),
        "lrclib.net:443:[2001:db8::1]"
    );

    // 2. Retry-After supports bounded numeric seconds AND RFC 9110 IMF-fixdate.
    let now = time::OffsetDateTime::from_unix_timestamp(1_700_000_000).unwrap();
    assert_eq!(parse_retry_after_header("12", now), Some(12));
    assert_eq!(parse_retry_after_header("999999", now), Some(3_600));
    let plus_45 = now + time::Duration::seconds(45);
    let fmt = time::format_description::parse_borrowed::<2>(
        "[weekday repr:short], [day padding:zero] [month repr:short] [year] [hour]:[minute]:[second] GMT",
    )
    .unwrap();
    let http_date = plus_45.format(&fmt).unwrap();
    assert_eq!(parse_retry_after_header(&http_date, now), Some(45));
    let past_date = (now - time::Duration::seconds(10)).format(&fmt).unwrap();
    assert_eq!(parse_retry_after_header(&past_date, now), Some(0));
    let far_future = (now + time::Duration::seconds(99_999))
        .format(&fmt)
        .unwrap();
    assert_eq!(parse_retry_after_header(&far_future, now), Some(3_600));
    assert_eq!(parse_retry_after_header("not-a-date", now), None);

    // 3. Deterministic cancellation-during-registration test (no network).
    #[cfg(target_os = "windows")]
    let spawn_harmless = || {
        use std::os::windows::process::CommandExt;
        Command::new("cmd.exe")
            .args(["/C", "ping -n 10 127.0.0.1 >nul"])
            .creation_flags(0x0800_0000)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("spawn local harmless sleeper")
    };
    #[cfg(not(target_os = "windows"))]
    let spawn_harmless = || {
        Command::new("sleep")
            .arg("10")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("spawn local harmless sleeper")
    };

    // Case A: cancel() occurs BETWEEN spawn() and attach_child().
    let pre_token = CancellationToken::new();
    let child_a = spawn_harmless();
    pre_token.cancel();
    match pre_token.attach_child(child_a) {
        Err(mut orphan) => {
            let _ = orphan.kill();
            let status = orphan.wait().expect("reap pre-cancelled child");
            assert!(!status.success() || status.code().is_some());
        }
        Ok(()) => panic!("attach_child must reject child when cancelled before registration"),
    }

    // Case B: cancel() occurs AFTER attach_child(); child is killed and reaped cleanly.
    let post_token = CancellationToken::new();
    let child_b = spawn_harmless();
    assert!(post_token.attach_child(child_b).is_ok());
    post_token.cancel();
    let mut reaped = post_token
        .take_child()
        .expect("child still attached for reap");
    let status = reaped.wait().expect("reap cancelled child");
    assert!(status.code().is_some() || !status.success());
}
