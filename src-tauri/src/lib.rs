pub mod audio;
pub mod audio_commands;
pub mod commands;
pub mod db;
pub mod desktop_customization_commands;
pub mod error;
pub mod focus_commands;
pub mod habits_commands;
pub mod listening_stats_commands;
pub mod lyrics;
pub mod lyrics_commands;
pub mod media;
pub mod media_commands;
pub mod models;
pub mod music_commands;
pub mod music_models;
pub mod orbit_bar_commands;
pub mod playback_commands;
pub mod playback_coordinator;
pub mod playback_models;
pub mod playback_runtime;
pub mod scanner;
pub mod scanner_commands;
pub mod system_commands;
pub mod system_monitor;
pub mod themes_commands;
pub mod validation;
pub mod widget_center_commands;
pub mod youtube;
pub mod youtube_commands;

use std::sync::Arc;
use tauri::{Emitter, Manager, RunEvent};

use crate::audio::{AudioEngine, CpalOutputBackend};
use crate::db::{music, scanner as scanner_db, AppDatabaseState, Database, DATABASE_FILENAME};
use crate::error::AppError;
use crate::lyrics::LyricsProviderCoordinator;
use crate::media::{validate_artwork_cache_key, MediaMetadataService, ARTWORK_PROTOCOL_SCHEME};
use crate::playback_coordinator::{PlaybackCoordinator, DEFAULT_SOURCE_ID};
use crate::playback_runtime::PlaybackRuntime;
use crate::scanner::{LibraryScannerService, LibraryWatcherService, StabilityConfig};
use crate::system_monitor::SystemMonitorState;
use crate::youtube::YouTubeMusicService;
use crate::youtube_commands::YouTubeSearchState;

pub const AUDIO_STATE_EVENT: &str = "orbit://audio-state";
pub const PLAYBACK_STATE_EVENT: &str = "orbit://playback-state";
pub const SCAN_PROGRESS_EVENT: &str = "orbit://scan-progress";
pub const ARTWORK_CACHE_DIRNAME: &str = "artwork_cache";
pub const STREAM_CACHE_DIRNAME: &str = "stream_cache";

pub fn run() {
    let app = tauri::Builder::default()
        .register_uri_scheme_protocol(ARTWORK_PROTOCOL_SCHEME, |ctx, request| {
            let key = request.uri().path().trim_matches('/');
            if validate_artwork_cache_key(key).is_err() {
                eprintln!("[orbit-artwork] rejected invalid cache key request");
                return tauri::http::Response::builder()
                    .status(400)
                    .header("X-Content-Type-Options", "nosniff")
                    .body(Vec::new())
                    .expect("valid 400 response");
            }
            if let Some(media) = ctx.app_handle().try_state::<MediaMetadataService>() {
                match media.cache().read_entry(key) {
                    Ok(Some((entry, bytes))) => {
                        return tauri::http::Response::builder()
                            .status(200)
                            .header("Content-Type", entry.mime_type.as_str())
                            .header("X-Content-Type-Options", "nosniff")
                            .header("Access-Control-Allow-Origin", "*")
                            .header("Cross-Origin-Resource-Policy", "cross-origin")
                            .header("Cache-Control", "private, max-age=86400")
                            .body(bytes)
                            .expect("valid 200 artwork response");
                    }
                    Ok(None) => {
                        eprintln!("[orbit-artwork] cache miss for key {key}");
                    }
                    Err(err) => {
                        eprintln!(
                            "[orbit-artwork] cache read error for key {key}: {}",
                            err.code.as_str()
                        );
                    }
                }
            } else {
                eprintln!("[orbit-artwork] media service unavailable");
            }
            tauri::http::Response::builder()
                .status(404)
                .header("X-Content-Type-Options", "nosniff")
                .body(Vec::new())
                .expect("valid 404 response")
        })
        .setup(|app| {
            let (db_state, artwork_dir, stream_cache_dir) = match app.path().app_data_dir() {
                Ok(app_dir) => {
                    let db_path = app_dir.join(DATABASE_FILENAME);
                    let cache_dir = app_dir.join(ARTWORK_CACHE_DIRNAME);
                    let st_dir = app_dir.join(STREAM_CACHE_DIRNAME);
                    let db = match Database::open_at(&db_path) {
                        Ok(db) => AppDatabaseState::ready(db),
                        Err(err) => AppDatabaseState::failed(err),
                    };
                    (db, cache_dir, st_dir)
                }
                Err(_) => (
                    AppDatabaseState::failed(AppError::storage(
                        "Could not resolve the per-user application data directory.",
                    )),
                    std::env::temp_dir().join("orbit_artwork_fallback"),
                    std::env::temp_dir().join("orbit_stream_cache_fallback"),
                ),
            };
            let media_service = MediaMetadataService::new(db_state.clone(), artwork_dir);
            let lyrics_coordinator = LyricsProviderCoordinator::default();
            let youtube_service = YouTubeMusicService::new(&db_state, stream_cache_dir)
                .map_err(|e| std::io::Error::other(e.message))?;
            app.manage(db_state.clone());
            app.manage(media_service.clone());
            app.manage(lyrics_coordinator);
            app.manage(youtube_service.clone());
            app.manage(YouTubeSearchState::default());
            app.manage(Arc::new(SystemMonitorState::new()));

            // Recover any leftover 'queued'/'running' scan jobs and load persisted settings.
            let (watcher_enabled, active_source_id) = if let Ok(db) = db_state.database() {
                let _ = db.with_conn_mut(scanner_db::recover_interrupted_scan_jobs);
                db.with_conn(music::get_music_settings)
                    .map(|s| (s.watcher_enabled, s.active_source_id))
                    .unwrap_or((false, DEFAULT_SOURCE_ID.to_string()))
            } else {
                (false, DEFAULT_SOURCE_ID.to_string())
            };

            let runtime_slot: Arc<std::sync::Mutex<Option<PlaybackRuntime>>> =
                Arc::new(std::sync::Mutex::new(None));
            let runtime_slot_listener = Arc::clone(&runtime_slot);
            let emitter = app.handle().clone();
            let audio_engine = AudioEngine::spawn(
                CpalOutputBackend::new,
                Some(Arc::new(move |snapshot| {
                    let _ = emitter.emit(AUDIO_STATE_EVENT, snapshot.clone());
                    if let Ok(guard) = runtime_slot_listener.lock() {
                        if let Some(rt) = guard.as_ref() {
                            rt.on_audio_event(snapshot);
                        }
                    }
                })),
            );
            let coordinator =
                PlaybackCoordinator::new(db_state.clone(), Arc::new(audio_engine.clone()))
                    .with_youtube(Arc::new(youtube_service));
            let pb_emitter = app.handle().clone();
            let playback_runtime = PlaybackRuntime::spawn(
                coordinator.clone(),
                Some(Arc::new(move |snapshot| {
                    let _ = pb_emitter.emit(PLAYBACK_STATE_EVENT, snapshot);
                })),
            );
            if let Ok(mut guard) = runtime_slot.lock() {
                *guard = Some(playback_runtime.clone());
            }
            // Restore saved session strictly PAUSED (never autoplays) off the setup thread.
            playback_runtime.schedule_startup_restore(active_source_id);

            let scan_emitter = app.handle().clone();
            let scanner_service = LibraryScannerService::new(
                db_state.clone(),
                Some(Arc::new(move |snapshot| {
                    let _ = scan_emitter.emit(SCAN_PROGRESS_EVENT, snapshot);
                })),
                StabilityConfig::default(),
            )
            .with_media(media_service);
            let watcher_service = LibraryWatcherService::new(
                db_state,
                scanner_service.clone(),
                std::time::Duration::from_millis(600),
            );
            if watcher_enabled {
                let _ = watcher_service.set_enabled(true);
            }

            app.manage(audio_engine);
            app.manage(coordinator);
            app.manage(playback_runtime);
            app.manage(scanner_service);
            app.manage(watcher_service);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_database_health,
            commands::create_database_backup,
            commands::notes_list,
            commands::notes_get,
            commands::notes_create,
            commands::notes_update,
            commands::notes_delete,
            commands::notes_list_folders,
            commands::notes_create_folder,
            commands::notes_list_tags,
            commands::notes_create_tag,
            commands::tasks_list,
            commands::tasks_get,
            commands::tasks_create,
            commands::tasks_update,
            commands::tasks_delete,
            commands::tasks_list_projects,
            commands::tasks_create_project,
            commands::tasks_add_subtask,
            commands::tasks_toggle_subtask,
            commands::tasks_delete_subtask,
            commands::tasks_reorder,
            commands::calendar_list,
            commands::calendar_get,
            commands::calendar_create,
            commands::calendar_update,
            commands::calendar_delete,
            commands::settings_get,
            commands::settings_update,
            commands::themes_list,
            commands::themes_get,
            commands::themes_save,
            commands::themes_delete,
            music_commands::music_sources_list,
            music_commands::music_source_update_preference,
            music_commands::music_settings_get,
            music_commands::music_settings_update,
            music_commands::music_view_preferences_list,
            music_commands::music_view_preference_upsert,
            music_commands::music_folders_list,
            music_commands::music_folder_register,
            music_commands::music_folder_update,
            music_commands::music_folder_remove,
            music_commands::music_artists_list,
            music_commands::music_albums_list,
            music_commands::music_tracks_list,
            music_commands::music_track_get,
            music_commands::music_track_create,
            music_commands::music_track_update,
            music_commands::music_track_delete,
            music_commands::music_track_set_favorite,
            music_commands::music_search,
            music_commands::music_playlists_list,
            music_commands::music_playlist_get,
            music_commands::music_playlist_create,
            music_commands::music_playlist_update,
            music_commands::music_playlist_delete,
            music_commands::music_playlist_add_entry,
            music_commands::music_playlist_remove_entry,
            music_commands::music_playlist_reorder_entries,
            music_commands::music_artwork_cache_get,
            music_commands::music_artwork_cache_upsert,
            music_commands::music_artwork_cache_touch,
            audio_commands::audio_load,
            audio_commands::audio_play,
            audio_commands::audio_pause,
            audio_commands::audio_resume,
            audio_commands::audio_stop,
            audio_commands::audio_seek,
            audio_commands::audio_set_volume,
            audio_commands::audio_get_state,
            audio_commands::audio_list_devices,
            audio_commands::audio_set_device,
            playback_commands::playback_get_queue,
            playback_commands::playback_enqueue_regular,
            playback_commands::playback_enqueue_priority,
            playback_commands::playback_remove_queue_item,
            playback_commands::playback_reorder_queue,
            playback_commands::playback_move_queue_item,
            playback_commands::playback_clear_queue,
            playback_commands::playback_set_shuffle,
            playback_commands::playback_set_repeat,
            playback_commands::playback_get_navigation_history,
            playback_commands::playback_get_history,
            playback_commands::playback_get_recently_played,
            playback_commands::playback_get_track_stats,
            playback_commands::playback_restore_session,
            playback_commands::playback_next,
            playback_commands::playback_previous,
            playback_commands::playback_get_state,
            playback_commands::playback_select_track,
            playback_commands::playback_play,
            playback_commands::playback_pause,
            playback_commands::playback_stop,
            playback_commands::playback_seek,
            playback_commands::playback_switch_source,
            playback_commands::playback_set_source_volume,
            scanner_commands::scanner_scan_folder,
            scanner_commands::scanner_scan_all_folders,
            scanner_commands::scanner_cancel_job,
            scanner_commands::scanner_get_job,
            scanner_commands::scanner_list_jobs,
            scanner_commands::scanner_detect_duplicates,
            scanner_commands::scanner_list_duplicate_groups,
            scanner_commands::scanner_list_file_availability,
            scanner_commands::scanner_refresh_availability,
            scanner_commands::scanner_set_watcher_enabled,
            scanner_commands::scanner_get_watcher_status,
            media_commands::media_get_track_metadata,
            media_commands::media_extract_track_metadata,
            media_commands::media_update_track_metadata,
            media_commands::media_resolve_track_artwork,
            media_commands::media_refresh_track_artwork,
            media_commands::media_get_artwork_cache_stats,
            media_commands::media_clear_artwork_cache,
            media_commands::media_backfill_missing_artwork,
            media_commands::media_set_artist_artwork_base64,
            media_commands::media_search_artist_artwork,
            media_commands::media_fetch_artist_artwork_preview,
            media_commands::media_import_artist_artwork_url,
            media_commands::media_clear_artist_artwork,
            media_commands::media_set_playlist_artwork_base64,
            media_commands::media_clear_playlist_artwork,
            lyrics_commands::lyrics_list_providers,
            lyrics_commands::lyrics_get_track,
            lyrics_commands::lyrics_parse_text,
            lyrics_commands::lyrics_resolve_local,
            lyrics_commands::lyrics_save_local,
            lyrics_commands::lyrics_set_offset,
            lyrics_commands::lyrics_set_protection,
            lyrics_commands::lyrics_delete,
            lyrics_commands::lyrics_provider_get_exact,
            lyrics_commands::lyrics_provider_search,
            lyrics_commands::lyrics_provider_get_by_id,
            lyrics_commands::lyrics_provider_cancel,
            lyrics_commands::lyrics_provider_cancel_track,
            lyrics_commands::lyrics_apply_provider_candidate,
            youtube_commands::youtube_get_ytdlp_status,
            youtube_commands::youtube_set_ytdlp_custom_path,
            youtube_commands::youtube_search_songs,
            youtube_commands::youtube_cancel_search,
            youtube_commands::youtube_get_cache_stats,
            youtube_commands::youtube_clear_cache,
            youtube_commands::youtube_upsert_track,
            youtube_commands::youtube_ensure_artwork,
            youtube_commands::youtube_get_album_detail,
            youtube_commands::youtube_get_artist_detail,
            youtube_commands::youtube_get_track_browse_ids,
            youtube_commands::youtube_resolve_track_browse_ids,
            youtube_commands::youtube_list_recent_albums,
            youtube_commands::youtube_list_recent_artists,
            youtube_commands::youtube_list_saved_tracks,
            youtube_commands::youtube_get_external_track,
            youtube_commands::youtube_play_track,
            youtube_commands::youtube_enqueue_track,
            youtube_commands::youtube_add_to_playlist,
            listening_stats_commands::music_get_listening_stats_summary,
            listening_stats_commands::music_get_listening_stats,
            focus_commands::record_focus_session,
            focus_commands::list_focus_sessions,
            focus_commands::delete_focus_session,
            focus_commands::get_focus_stats,
            focus_commands::get_focus_daily_goal,
            focus_commands::set_focus_daily_goal,
            habits_commands::get_habits_overview,
            habits_commands::create_habit,
            habits_commands::update_habit,
            habits_commands::delete_habit,
            habits_commands::toggle_habit_log,
            themes_commands::get_appearance_settings,
            themes_commands::update_appearance_settings,
            themes_commands::list_custom_themes,
            themes_commands::save_custom_theme,
            themes_commands::delete_custom_theme,
            orbit_bar_commands::get_orbit_bar_settings,
            orbit_bar_commands::update_orbit_bar_settings,
            orbit_bar_commands::reset_orbit_bar_settings,
            desktop_customization_commands::get_desktop_customization_settings,
            desktop_customization_commands::update_desktop_customization_settings,
            desktop_customization_commands::reset_desktop_customization_settings,
            system_commands::get_system_snapshot,
            system_commands::get_hardware_info,
            system_commands::list_running_applications,
            widget_center_commands::get_widget_center_settings,
            widget_center_commands::update_widget_center_settings,
            widget_center_commands::reset_widget_center_settings,
        ])
        .build(tauri::generate_context!())
        .expect("error while building ORBIT desktop application");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            if let Some(lyrics_coord) = app_handle.try_state::<LyricsProviderCoordinator>() {
                lyrics_coord.cancel_all();
            }
            if let Some(yt_search) = app_handle.try_state::<YouTubeSearchState>() {
                yt_search.cancel();
            }
            if let Some(yt_svc) = app_handle.try_state::<YouTubeMusicService>() {
                yt_svc.shutdown();
            }
            if let Some(watcher) = app_handle.try_state::<LibraryWatcherService>() {
                watcher.shutdown();
            }
            if let Some(scanner) = app_handle.try_state::<LibraryScannerService>() {
                scanner.cancel_all();
            }
            if let Some(runtime) = app_handle.try_state::<PlaybackRuntime>() {
                runtime.shutdown();
            }
            if let Some(coordinator) = app_handle.try_state::<PlaybackCoordinator>() {
                let active_source = coordinator.active_source_id();
                coordinator.shutdown_checkpoint(&active_source);
            }
            if let Some(engine) = app_handle.try_state::<AudioEngine>() {
                engine.shutdown();
            }
        }
    });
}
