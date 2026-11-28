use std::path::Path;

use rdx_core::config::AppConfig;
use rdx_core::events::RdxEvent;
use rdx_core::types::{CreateDownloadRequest, Download, DownloadId};
use rdx_queue::QueueManager;
use rdx_storage::Database;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;
use tracing::{error, info};
use uuid::Uuid;

/// Application state shared across Tauri commands.
pub struct AppState {
    pub queue: QueueManager,
}

/// Response wrapper for Tauri commands.
#[derive(Debug, Serialize, Deserialize)]
pub struct CommandResponse<T: Serialize> {
    pub success: bool,
    pub data: Option<T>,
    pub error: Option<String>,
}

impl<T: Serialize> CommandResponse<T> {
    pub fn ok(data: T) -> Self {
        Self {
            success: true,
            data: Some(data),
            error: None,
        }
    }

    pub fn err(message: impl Into<String>) -> Self {
        Self {
            success: false,
            data: None,
            error: Some(message.into()),
        }
    }
}

fn parse_id(id: &str) -> Result<DownloadId, String> {
    Uuid::parse_str(id).map_err(|e| format!("Invalid download ID '{id}': {e}"))
}

// --- Tauri Commands (thin adapters — no download logic here) ---

#[tauri::command]
async fn create_download(
    state: State<'_, AppState>,
    request: CreateDownloadRequest,
) -> Result<CommandResponse<Download>, String> {
    match state.queue.create_download(request).await {
        Ok(dl) => Ok(CommandResponse::ok(dl)),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn get_downloads(
    state: State<'_, AppState>,
) -> Result<CommandResponse<Vec<Download>>, String> {
    match state.queue.get_downloads().await {
        Ok(list) => Ok(CommandResponse::ok(list)),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn get_download_details(
    state: State<'_, AppState>,
    id: String,
) -> Result<CommandResponse<Download>, String> {
    let dl_id = match parse_id(&id) {
        Ok(i) => i,
        Err(e) => return Ok(CommandResponse::err(e)),
    };
    match state.queue.get_download_details(dl_id).await {
        Ok(Some(dl)) => Ok(CommandResponse::ok(dl)),
        Ok(None) => Ok(CommandResponse::err("Download not found")),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn pause_download(
    state: State<'_, AppState>,
    id: String,
) -> Result<CommandResponse<()>, String> {
    let dl_id = match parse_id(&id) {
        Ok(i) => i,
        Err(e) => return Ok(CommandResponse::err(e)),
    };
    match state.queue.pause_download(dl_id).await {
        Ok(()) => Ok(CommandResponse::ok(())),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn resume_download(
    state: State<'_, AppState>,
    id: String,
) -> Result<CommandResponse<()>, String> {
    let dl_id = match parse_id(&id) {
        Ok(i) => i,
        Err(e) => return Ok(CommandResponse::err(e)),
    };
    match state.queue.resume_download(dl_id).await {
        Ok(()) => Ok(CommandResponse::ok(())),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn cancel_download(
    state: State<'_, AppState>,
    id: String,
    delete_partial: Option<bool>,
) -> Result<CommandResponse<()>, String> {
    let dl_id = match parse_id(&id) {
        Ok(i) => i,
        Err(e) => return Ok(CommandResponse::err(e)),
    };
    match state
        .queue
        .cancel_download(dl_id, delete_partial.unwrap_or(false))
        .await
    {
        Ok(()) => Ok(CommandResponse::ok(())),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn retry_download(
    state: State<'_, AppState>,
    id: String,
) -> Result<CommandResponse<()>, String> {
    let dl_id = match parse_id(&id) {
        Ok(i) => i,
        Err(e) => return Ok(CommandResponse::err(e)),
    };
    match state.queue.retry_download(dl_id).await {
        Ok(()) => Ok(CommandResponse::ok(())),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn remove_download(
    state: State<'_, AppState>,
    id: String,
    delete_file: Option<bool>,
) -> Result<CommandResponse<()>, String> {
    let dl_id = match parse_id(&id) {
        Ok(i) => i,
        Err(e) => return Ok(CommandResponse::err(e)),
    };
    match state
        .queue
        .remove_download(dl_id, delete_file.unwrap_or(false))
        .await
    {
        Ok(()) => Ok(CommandResponse::ok(())),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn reorder_queue(
    state: State<'_, AppState>,
    ordered_ids: Vec<String>,
) -> Result<CommandResponse<()>, String> {
    let mut ids = Vec::with_capacity(ordered_ids.len());
    for raw in ordered_ids {
        match parse_id(&raw) {
            Ok(id) => ids.push(id),
            Err(e) => return Ok(CommandResponse::err(e)),
        }
    }
    match state.queue.reorder_queue(ids).await {
        Ok(()) => Ok(CommandResponse::ok(())),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn set_global_speed_limit(
    state: State<'_, AppState>,
    limit_bytes_per_sec: Option<u64>,
) -> Result<CommandResponse<()>, String> {
    match state
        .queue
        .set_global_speed_limit(limit_bytes_per_sec)
        .await
    {
        Ok(()) => Ok(CommandResponse::ok(())),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn set_download_speed_limit(
    state: State<'_, AppState>,
    id: String,
    limit_bytes_per_sec: Option<u64>,
) -> Result<CommandResponse<()>, String> {
    let dl_id = match parse_id(&id) {
        Ok(i) => i,
        Err(e) => return Ok(CommandResponse::err(e)),
    };
    match state
        .queue
        .set_download_speed_limit(dl_id, limit_bytes_per_sec)
        .await
    {
        Ok(()) => Ok(CommandResponse::ok(())),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> Result<CommandResponse<AppConfig>, String> {
    Ok(CommandResponse::ok(state.queue.get_config().await))
}

#[tauri::command]
async fn update_settings(
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<CommandResponse<AppConfig>, String> {
    match state.queue.update_config(config).await {
        Ok(updated) => Ok(CommandResponse::ok(updated)),
        Err(e) => Ok(CommandResponse::err(e.user_message())),
    }
}

/// Reveals the containing folder of a completed download without ever executing the file.
#[tauri::command]
async fn open_download_folder(
    state: State<'_, AppState>,
    id: String,
) -> Result<CommandResponse<()>, String> {
    let dl_id = match parse_id(&id) {
        Ok(i) => i,
        Err(e) => return Ok(CommandResponse::err(e)),
    };
    let dl = match state.queue.get_download_details(dl_id).await {
        Ok(Some(d)) => d,
        Ok(None) => return Ok(CommandResponse::err("Download not found")),
        Err(e) => return Ok(CommandResponse::err(e.user_message())),
    };

    let dest = Path::new(&dl.destination_path);
    let folder = dest.parent().unwrap_or(dest);
    if !folder.exists() {
        return Ok(CommandResponse::err("Destination folder does not exist"));
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer.exe");
        if dest.exists() {
            cmd.arg("/select,").arg(dest);
        } else {
            cmd.arg(folder);
        }
        if let Err(e) = cmd.spawn() {
            return Ok(CommandResponse::err(format!(
                "Failed to open Explorer: {e}"
            )));
        }
    }

    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(folder).spawn();
    }

    #[cfg(target_os = "linux")]
    {
        let _ = std::process::Command::new("xdg-open").arg(folder).spawn();
    }

    Ok(CommandResponse::ok(()))
}

fn spawn_event_forwarder(app: AppHandle, mut rx: mpsc::Receiver<RdxEvent>) {
    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            let name = event.event_name();
            if let Err(e) = app.emit(name, &event) {
                error!(event = name, error = %e, "Failed to emit Tauri event");
            }
        }
    });
}

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "rdx=debug,info".parse().unwrap()),
        )
        .init();

    info!("RDX Desktop starting");

    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to resolve app data dir");
            std::fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("rdx.db");
            let db_url = format!("sqlite://{}", db_path.display());

            let (event_tx, event_rx) = mpsc::channel::<RdxEvent>(128);
            let app_handle = app.handle().clone();

            let queue = tauri::async_runtime::block_on(async move {
                let db = Database::connect(&db_url)
                    .await
                    .expect("Failed to initialize SQLite database");
                QueueManager::new(db, event_tx)
                    .await
                    .expect("Failed to initialize QueueManager")
            });

            spawn_event_forwarder(app_handle, event_rx);
            app.manage(AppState { queue });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            create_download,
            get_downloads,
            get_download_details,
            pause_download,
            resume_download,
            cancel_download,
            retry_download,
            remove_download,
            reorder_queue,
            set_global_speed_limit,
            set_download_speed_limit,
            get_settings,
            update_settings,
            open_download_folder,
        ])
        .run(tauri::generate_context!())
        .expect("Failed to run RDX desktop application");
}
