use tauri::State;

use crate::db::{music, AppDatabaseState};
use crate::error::{AppError, AppResult};
use crate::music_models::{
    AddMusicPlaylistEntryInput, CreateMusicPlaylistInput, CreateMusicTrackInput,
    MusicAlbumSummary, MusicArtistSummary, MusicArtworkCacheEntry, MusicBrowseQuery, MusicFolder,
    MusicPage, MusicPlaylistDetail, MusicPlaylistEntry, MusicPlaylistSummary, MusicSearchResults,
    MusicSettings, MusicSourceRecord, MusicTrack, MusicTrackDetail, MusicTrackFilter,
    MusicViewPreference, RegisterMusicFolderInput, RemoveMusicFolderSummary,
    UpdateMusicFolderInput, UpdateMusicPlaylistInput, UpdateMusicSettingsInput,
    UpdateMusicSourcePreferenceInput, UpdateMusicTrackInput, UpsertMusicArtworkCacheInput,
    UpsertMusicViewPreferenceInput,
};

async fn run_db<T: Send + 'static>(
    state: AppDatabaseState,
    f: impl FnOnce(&AppDatabaseState) -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(move || f(&state))
        .await
        .map_err(|_| AppError::storage("Background database task failed to complete."))?
}

// --- Sources & Settings ---

#[tauri::command]
pub async fn music_sources_list(
    state: State<'_, AppDatabaseState>,
) -> AppResult<Vec<MusicSourceRecord>> {
    let db_state = state.inner().clone();
    run_db(db_state, |s| s.database()?.with_conn(music::list_sources)).await
}

#[tauri::command]
pub async fn music_source_update_preference(
    state: State<'_, AppDatabaseState>,
    source_id: String,
    input: UpdateMusicSourcePreferenceInput,
) -> AppResult<MusicSourceRecord> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::update_source_preference(conn, &source_id, input))
    })
    .await
}

#[tauri::command]
pub async fn music_settings_get(state: State<'_, AppDatabaseState>) -> AppResult<MusicSettings> {
    let db_state = state.inner().clone();
    run_db(db_state, |s| {
        s.database()?.with_conn(music::get_music_settings)
    })
    .await
}

#[tauri::command]
pub async fn music_settings_update(
    state: State<'_, AppDatabaseState>,
    input: UpdateMusicSettingsInput,
) -> AppResult<MusicSettings> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::update_music_settings(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn music_view_preferences_list(
    state: State<'_, AppDatabaseState>,
) -> AppResult<Vec<MusicViewPreference>> {
    let db_state = state.inner().clone();
    run_db(db_state, |s| {
        s.database()?.with_conn(music::list_view_preferences)
    })
    .await
}

#[tauri::command]
pub async fn music_view_preference_upsert(
    state: State<'_, AppDatabaseState>,
    input: UpsertMusicViewPreferenceInput,
) -> AppResult<MusicViewPreference> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::upsert_view_preference(conn, input))
    })
    .await
}

// --- Folders ---

#[tauri::command]
pub async fn music_folders_list(state: State<'_, AppDatabaseState>) -> AppResult<Vec<MusicFolder>> {
    let db_state = state.inner().clone();
    run_db(db_state, |s| s.database()?.with_conn(music::list_folders)).await
}

#[tauri::command]
pub async fn music_folder_register(
    state: State<'_, AppDatabaseState>,
    watcher: State<'_, crate::scanner::LibraryWatcherService>,
    input: RegisterMusicFolderInput,
) -> AppResult<MusicFolder> {
    let db_state = state.inner().clone();
    let folder = run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::register_folder(conn, input))
    })
    .await?;
    let _ = watcher.watch_folder(&folder.id, &folder.path);
    Ok(folder)
}

#[tauri::command]
pub async fn music_folder_update(
    state: State<'_, AppDatabaseState>,
    id: String,
    input: UpdateMusicFolderInput,
) -> AppResult<MusicFolder> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::update_folder(conn, &id, input))
    })
    .await
}

#[tauri::command]
pub async fn music_folder_remove(
    state: State<'_, AppDatabaseState>,
    watcher: State<'_, crate::scanner::LibraryWatcherService>,
    id: String,
) -> AppResult<RemoveMusicFolderSummary> {
    let db_state = state.inner().clone();
    let existing = {
        let s = db_state.clone();
        let fid = id.clone();
        run_db(s, move |db| db.database()?.with_conn(|conn| music::get_folder(conn, &fid))).await?
    };
    let summary = run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::remove_folder(conn, &id))
    })
    .await?;
    if let Some(folder) = existing {
        watcher.unwatch_folder(&folder.path);
    }
    Ok(summary)
}

// --- Artists & Albums ---

#[tauri::command]
pub async fn music_artists_list(
    state: State<'_, AppDatabaseState>,
    query: Option<MusicBrowseQuery>,
) -> AppResult<MusicPage<MusicArtistSummary>> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?.with_conn(|conn| music::list_artists(conn, query))
    })
    .await
}

#[tauri::command]
pub async fn music_albums_list(
    state: State<'_, AppDatabaseState>,
    query: Option<MusicBrowseQuery>,
) -> AppResult<MusicPage<MusicAlbumSummary>> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?.with_conn(|conn| music::list_albums(conn, query))
    })
    .await
}

// --- Tracks, Favorites & Search ---

#[tauri::command]
pub async fn music_tracks_list(
    state: State<'_, AppDatabaseState>,
    filter: Option<MusicTrackFilter>,
) -> AppResult<MusicPage<MusicTrack>> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?.with_conn(|conn| music::list_tracks(conn, filter))
    })
    .await
}

#[tauri::command]
pub async fn music_track_get(
    state: State<'_, AppDatabaseState>,
    id: String,
) -> AppResult<Option<MusicTrackDetail>> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?.with_conn(|conn| music::get_track_detail(conn, &id))
    })
    .await
}

#[tauri::command]
pub async fn music_track_create(
    state: State<'_, AppDatabaseState>,
    input: CreateMusicTrackInput,
) -> AppResult<MusicTrackDetail> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::create_track(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn music_track_update(
    state: State<'_, AppDatabaseState>,
    id: String,
    input: UpdateMusicTrackInput,
) -> AppResult<MusicTrackDetail> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::update_track(conn, &id, input))
    })
    .await
}

#[tauri::command]
pub async fn music_track_delete(
    state: State<'_, AppDatabaseState>,
    id: String,
) -> AppResult<()> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::delete_track(conn, &id))
    })
    .await
}

#[tauri::command]
pub async fn music_track_set_favorite(
    state: State<'_, AppDatabaseState>,
    track_id: String,
    favorite: bool,
) -> AppResult<bool> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::set_track_favorite(conn, &track_id, favorite))
    })
    .await
}

#[tauri::command]
pub async fn music_search(
    state: State<'_, AppDatabaseState>,
    query: String,
    limit_per_group: Option<i64>,
) -> AppResult<MusicSearchResults> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn(|conn| music::search_music(conn, &query, limit_per_group))
    })
    .await
}

// --- Playlists ---

#[tauri::command]
pub async fn music_playlists_list(
    state: State<'_, AppDatabaseState>,
) -> AppResult<Vec<MusicPlaylistSummary>> {
    let db_state = state.inner().clone();
    run_db(db_state, |s| s.database()?.with_conn(music::list_playlists)).await
}

#[tauri::command]
pub async fn music_playlist_get(
    state: State<'_, AppDatabaseState>,
    id: String,
) -> AppResult<Option<MusicPlaylistDetail>> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn(|conn| music::get_playlist_detail(conn, &id))
    })
    .await
}

#[tauri::command]
pub async fn music_playlist_create(
    state: State<'_, AppDatabaseState>,
    input: CreateMusicPlaylistInput,
) -> AppResult<MusicPlaylistSummary> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::create_playlist(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn music_playlist_update(
    state: State<'_, AppDatabaseState>,
    id: String,
    input: UpdateMusicPlaylistInput,
) -> AppResult<MusicPlaylistSummary> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::update_playlist(conn, &id, input))
    })
    .await
}

#[tauri::command]
pub async fn music_playlist_delete(
    state: State<'_, AppDatabaseState>,
    id: String,
) -> AppResult<()> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::delete_playlist(conn, &id))
    })
    .await
}

#[tauri::command]
pub async fn music_playlist_add_entry(
    state: State<'_, AppDatabaseState>,
    input: AddMusicPlaylistEntryInput,
) -> AppResult<MusicPlaylistEntry> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::add_playlist_entry(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn music_playlist_remove_entry(
    state: State<'_, AppDatabaseState>,
    playlist_id: String,
    entry_id: String,
) -> AppResult<()> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::remove_playlist_entry(conn, &playlist_id, &entry_id))
    })
    .await
}

#[tauri::command]
pub async fn music_playlist_reorder_entries(
    state: State<'_, AppDatabaseState>,
    playlist_id: String,
    ordered_entry_ids: Vec<String>,
) -> AppResult<MusicPlaylistDetail> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?.with_conn_mut(|conn| {
            music::reorder_playlist_entries(conn, &playlist_id, &ordered_entry_ids)
        })
    })
    .await
}

// --- Artwork Cache Metadata ---

#[tauri::command]
pub async fn music_artwork_cache_get(
    state: State<'_, AppDatabaseState>,
    cache_key: String,
) -> AppResult<Option<MusicArtworkCacheEntry>> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn(|conn| music::get_artwork_cache_entry(conn, &cache_key))
    })
    .await
}

#[tauri::command]
pub async fn music_artwork_cache_upsert(
    state: State<'_, AppDatabaseState>,
    input: UpsertMusicArtworkCacheInput,
) -> AppResult<MusicArtworkCacheEntry> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::upsert_artwork_cache_entry(conn, input))
    })
    .await
}

#[tauri::command]
pub async fn music_artwork_cache_touch(
    state: State<'_, AppDatabaseState>,
    cache_key: String,
) -> AppResult<()> {
    let db_state = state.inner().clone();
    run_db(db_state, move |s| {
        s.database()?
            .with_conn_mut(|conn| music::touch_artwork_cache_entry(conn, &cache_key))
    })
    .await
}
