use std::path::PathBuf;

use tauri::State;

use crate::audio::{AudioDeviceInfo, AudioEngine, AudioEngineSnapshot};
use crate::error::{AppError, AppResult};

async fn run_audio<T: Send + 'static>(
    engine: AudioEngine,
    f: impl FnOnce(AudioEngine) -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(move || f(engine))
        .await
        .map_err(|_| AppError::audio_device("Audio command task failed to complete."))?
}

fn validate_audio_path(raw: &str) -> AppResult<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::validation(
            "AudioEngine",
            "path",
            "Audio file path must not be empty or contain invalid characters.",
        ));
    }
    if trimmed.chars().count() > 2_048 {
        return Err(AppError::validation(
            "AudioEngine",
            "path",
            "Audio file path exceeds maximum allowed length.",
        ));
    }
    Ok(PathBuf::from(trimmed))
}

#[tauri::command]
pub async fn audio_load(
    state: State<'_, AudioEngine>,
    path: String,
) -> AppResult<AudioEngineSnapshot> {
    let validated = validate_audio_path(&path)?;
    let engine = state.inner().clone();
    run_audio(engine, move |e| e.load(validated)).await
}

#[tauri::command]
pub async fn audio_play(state: State<'_, AudioEngine>) -> AppResult<AudioEngineSnapshot> {
    let engine = state.inner().clone();
    run_audio(engine, |e| e.play()).await
}

#[tauri::command]
pub async fn audio_pause(state: State<'_, AudioEngine>) -> AppResult<AudioEngineSnapshot> {
    let engine = state.inner().clone();
    run_audio(engine, |e| e.pause()).await
}

#[tauri::command]
pub async fn audio_resume(state: State<'_, AudioEngine>) -> AppResult<AudioEngineSnapshot> {
    let engine = state.inner().clone();
    run_audio(engine, |e| e.resume()).await
}

#[tauri::command]
pub async fn audio_stop(state: State<'_, AudioEngine>) -> AppResult<AudioEngineSnapshot> {
    let engine = state.inner().clone();
    run_audio(engine, |e| e.stop()).await
}

#[tauri::command]
pub async fn audio_seek(
    state: State<'_, AudioEngine>,
    position_ms: u64,
) -> AppResult<AudioEngineSnapshot> {
    let engine = state.inner().clone();
    run_audio(engine, move |e| e.seek(position_ms)).await
}

#[tauri::command]
pub async fn audio_set_volume(
    state: State<'_, AudioEngine>,
    volume: f32,
    muted: bool,
) -> AppResult<AudioEngineSnapshot> {
    let engine = state.inner().clone();
    run_audio(engine, move |e| e.set_volume(volume, muted)).await
}

#[tauri::command]
pub async fn audio_get_state(state: State<'_, AudioEngine>) -> AppResult<AudioEngineSnapshot> {
    let engine = state.inner().clone();
    run_audio(engine, |e| e.get_state()).await
}

#[tauri::command]
pub async fn audio_list_devices(state: State<'_, AudioEngine>) -> AppResult<Vec<AudioDeviceInfo>> {
    let engine = state.inner().clone();
    run_audio(engine, |e| e.list_devices()).await
}

#[tauri::command]
pub async fn audio_set_device(
    state: State<'_, AudioEngine>,
    device_id: Option<String>,
) -> AppResult<AudioEngineSnapshot> {
    let engine = state.inner().clone();
    run_audio(engine, move |e| e.set_device(device_id)).await
}
