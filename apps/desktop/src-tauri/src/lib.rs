use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use rdx_browser_bridge::ipc::{
    IpcCommand, IpcEndpointInfo, IpcRequest, IpcResponse, MAX_IPC_LINE_BYTES,
    generate_session_token, tokens_equal,
};
use rdx_browser_bridge::protocol::{DEFAULT_EXTENSION_ID, NATIVE_HOST_NAME};
use rdx_core::config::AppConfig;
use rdx_core::events::RdxEvent;
use rdx_core::types::{CollisionPolicy, CreateDownloadRequest, Download, DownloadId};
use rdx_queue::QueueManager;
use rdx_storage::Database;
use serde::{Deserialize, Serialize};
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tracing::{error, info, warn};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordedHandoff {
    pub url: String,
    pub suggested_filename: Option<String>,
    pub origin: Option<String>,
    pub auto_started: bool,
    pub received_at_ms: u64,
    pub outcome: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrowserRegistryStatus {
    pub browser: String,
    pub registry_key: String,
    pub registered: bool,
    pub points_to_manifest: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrowserBridgeStatus {
    pub ipc_listening: bool,
    pub ipc_port: Option<u16>,
    pub bridge_binary_path: Option<String>,
    pub bridge_binary_exists: bool,
    pub manifest_path: String,
    pub manifest_exists: bool,
    pub extension_id: String,
    pub registered_browsers: Vec<BrowserRegistryStatus>,
    pub last_ping_at_ms: Option<u64>,
    pub recent_handoffs: Vec<RecordedHandoff>,
}

#[derive(Default)]
pub struct BridgeRuntimeState {
    pub ipc_port: Option<u16>,
    pub last_ping_at_ms: Option<u64>,
    pub recent_handoffs: VecDeque<RecordedHandoff>,
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Application state shared across Tauri commands.
pub struct AppState {
    pub queue: QueueManager,
    pub minimize_to_tray: Arc<AtomicBool>,
    pub data_dir: PathBuf,
    pub bridge_state: Arc<Mutex<BridgeRuntimeState>>,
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
        Ok(updated) => {
            state
                .minimize_to_tray
                .store(updated.minimize_to_tray_on_close, Ordering::SeqCst);
            sync_windows_startup(&updated);
            Ok(CommandResponse::ok(updated))
        }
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

#[cfg(windows)]
fn inspect_browser_registrations(manifest_path: &Path) -> Vec<BrowserRegistryStatus> {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let browsers = [
        (
            "Google Chrome",
            r"Software\Google\Chrome\NativeMessagingHosts",
        ),
        (
            "Microsoft Edge",
            r"Software\Microsoft\Edge\NativeMessagingHosts",
        ),
        ("Chromium", r"Software\Chromium\NativeMessagingHosts"),
        (
            "Brave",
            r"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts",
        ),
    ];
    let expected = manifest_path.to_string_lossy();

    browsers
        .into_iter()
        .map(|(browser, base)| {
            let subkey = format!(r"{base}\{NATIVE_HOST_NAME}");
            match hkcu.open_subkey(&subkey) {
                Ok(key) => {
                    let val: String = key.get_value("").unwrap_or_default();
                    let points = !val.is_empty() && val.eq_ignore_ascii_case(&expected);
                    BrowserRegistryStatus {
                        browser: browser.to_string(),
                        registry_key: format!(r"HKCU\{subkey}"),
                        registered: true,
                        points_to_manifest: points,
                    }
                }
                Err(_) => BrowserRegistryStatus {
                    browser: browser.to_string(),
                    registry_key: format!(r"HKCU\{subkey}"),
                    registered: false,
                    points_to_manifest: false,
                },
            }
        })
        .collect()
}

#[cfg(not(windows))]
fn inspect_browser_registrations(_manifest_path: &Path) -> Vec<BrowserRegistryStatus> {
    Vec::new()
}

#[tauri::command]
async fn get_browser_bridge_status(
    state: State<'_, AppState>,
) -> Result<CommandResponse<BrowserBridgeStatus>, String> {
    let bridge_exe = find_bridge_executable();
    let manifest_path = state.data_dir.join(format!("{NATIVE_HOST_NAME}.json"));
    let registered_browsers = inspect_browser_registrations(&manifest_path);

    let (ipc_port, last_ping_at_ms, recent_handoffs) = {
        let guard = state
            .bridge_state
            .lock()
            .map_err(|_| "Bridge runtime lock poisoned".to_string())?;
        (
            guard.ipc_port,
            guard.last_ping_at_ms,
            guard.recent_handoffs.iter().cloned().collect(),
        )
    };

    Ok(CommandResponse::ok(BrowserBridgeStatus {
        ipc_listening: ipc_port.is_some(),
        ipc_port,
        bridge_binary_path: bridge_exe
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned()),
        bridge_binary_exists: bridge_exe.is_some(),
        manifest_path: manifest_path.to_string_lossy().into_owned(),
        manifest_exists: manifest_path.is_file(),
        extension_id: DEFAULT_EXTENSION_ID.to_string(),
        registered_browsers,
        last_ping_at_ms,
        recent_handoffs,
    }))
}

#[tauri::command]
async fn reregister_browser_bridge(
    state: State<'_, AppState>,
) -> Result<CommandResponse<BrowserBridgeStatus>, String> {
    auto_register_native_messaging_host(&state.data_dir);
    get_browser_bridge_status(state).await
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

fn spawn_browser_ipc_server(
    app: AppHandle,
    queue: QueueManager,
    data_dir: std::path::PathBuf,
    bridge_state: Arc<Mutex<BridgeRuntimeState>>,
) {
    tauri::async_runtime::spawn(async move {
        let listener = match TcpListener::bind("127.0.0.1:0").await {
            Ok(l) => l,
            Err(e) => {
                error!(error = %e, "Failed to bind local browser IPC listener");
                return;
            }
        };
        let port = match listener.local_addr() {
            Ok(addr) => addr.port(),
            Err(e) => {
                error!(error = %e, "Failed to read local IPC port");
                return;
            }
        };

        if let Ok(mut guard) = bridge_state.lock() {
            guard.ipc_port = Some(port);
        }

        let token = generate_session_token();
        let endpoint = IpcEndpointInfo {
            port,
            token: token.clone(),
            pid: std::process::id(),
        };
        let ipc_path = data_dir.join("ipc.json");
        if let Ok(json) = serde_json::to_string_pretty(&endpoint)
            && let Err(e) = tokio::fs::write(&ipc_path, json).await
        {
            error!(error = %e, "Failed to write ipc.json");
            return;
        }
        info!(
            port = port,
            "Local browser handoff IPC listening on 127.0.0.1"
        );

        loop {
            let Ok((stream, _)) = listener.accept().await else {
                break;
            };
            let app_c = app.clone();
            let queue_c = queue.clone();
            let token_c = token.clone();
            let bridge_state_c = bridge_state.clone();
            tokio::spawn(async move {
                let (reader, mut writer) = stream.into_split();
                let mut buf_reader = BufReader::new(reader);
                let mut line = String::new();
                let Ok(n) = buf_reader.read_line(&mut line).await else {
                    return;
                };
                if n == 0 || n > MAX_IPC_LINE_BYTES {
                    return;
                }

                let resp = match serde_json::from_str::<IpcRequest>(line.trim()) {
                    Ok(req) if tokens_equal(&req.token, &token_c) => match req.command {
                        IpcCommand::Ping => {
                            if let Ok(mut guard) = bridge_state_c.lock() {
                                guard.last_ping_at_ms = Some(now_epoch_ms());
                            }
                            IpcResponse {
                                ok: true,
                                auto_started: false,
                                error: None,
                            }
                        }
                        IpcCommand::Handoff(handoff) => {
                            let cfg = queue_c.get_config().await;
                            let is_trusted = cfg.auto_start_trusted_handoffs
                                && handoff.origin.as_ref().is_some_and(|orig| {
                                    cfg.trusted_origins
                                        .iter()
                                        .any(|t| t.eq_ignore_ascii_case(orig))
                                });

                            let push_history = |auto_started: bool, outcome: String| {
                                if let Ok(mut guard) = bridge_state_c.lock() {
                                    guard.last_ping_at_ms = Some(now_epoch_ms());
                                    guard.recent_handoffs.push_front(RecordedHandoff {
                                        url: handoff.url.clone(),
                                        suggested_filename: handoff.suggested_filename.clone(),
                                        origin: handoff.origin.clone(),
                                        auto_started,
                                        received_at_ms: now_epoch_ms(),
                                        outcome,
                                    });
                                    while guard.recent_handoffs.len() > 25 {
                                        guard.recent_handoffs.pop_back();
                                    }
                                }
                            };

                            if is_trusted {
                                let policy = match cfg.collision_policy {
                                    CollisionPolicy::Overwrite => CollisionPolicy::Rename,
                                    other => other,
                                };
                                match queue_c
                                    .create_download(CreateDownloadRequest {
                                        url: handoff.url.clone(),
                                        destination_dir: None,
                                        filename: handoff.suggested_filename.clone(),
                                        connection_count: None,
                                        speed_limit_bytes_per_sec: None,
                                        expected_sha256: None,
                                        collision_policy: Some(policy),
                                    })
                                    .await
                                {
                                    Ok(_) => {
                                        push_history(true, "auto_started".to_string());
                                        let ev = RdxEvent::BrowserHandoff {
                                            url: handoff.url,
                                            suggested_filename: handoff.suggested_filename,
                                            origin: handoff.origin,
                                            auto_started: true,
                                        };
                                        let _ = app_c.emit(ev.event_name(), &ev);
                                        IpcResponse {
                                            ok: true,
                                            auto_started: true,
                                            error: None,
                                        }
                                    }
                                    Err(e) => {
                                        let msg = e.user_message();
                                        push_history(false, format!("failed: {msg}"));
                                        IpcResponse {
                                            ok: false,
                                            auto_started: false,
                                            error: Some(msg),
                                        }
                                    }
                                }
                            } else {
                                push_history(false, "prompted".to_string());
                                if let Some(win) = app_c.get_webview_window("main") {
                                    let _ = win.unminimize();
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                                let ev = RdxEvent::BrowserHandoff {
                                    url: handoff.url,
                                    suggested_filename: handoff.suggested_filename,
                                    origin: handoff.origin,
                                    auto_started: false,
                                };
                                let _ = app_c.emit(ev.event_name(), &ev);
                                IpcResponse {
                                    ok: true,
                                    auto_started: false,
                                    error: None,
                                }
                            }
                        }
                    },
                    Ok(_) => {
                        warn!("Rejected unauthorized IPC request");
                        IpcResponse {
                            ok: false,
                            auto_started: false,
                            error: Some("Unauthorized IPC token".to_string()),
                        }
                    }
                    Err(e) => IpcResponse {
                        ok: false,
                        auto_started: false,
                        error: Some(format!("Malformed IPC payload: {e}")),
                    },
                };

                if let Ok(mut out) = serde_json::to_vec(&resp) {
                    out.push(b'\n');
                    let _ = writer.write_all(&out).await;
                    let _ = writer.flush().await;
                }
            });
        }
    });
}

fn find_bridge_executable() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        let candidates = [
            dir.join("rdx-browser-bridge.exe"),
            dir.join("rdx-browser-bridge-x86_64-pc-windows-msvc.exe"),
            dir.join("rdx-browser-bridge"),
        ];
        for candidate in candidates {
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

#[cfg(windows)]
fn sync_windows_startup(config: &AppConfig) {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let run_path = r"Software\Microsoft\Windows\CurrentVersion\Run";
    let Ok((key, _)) = hkcu.create_subkey(run_path) else {
        warn!("Failed to open HKCU Run registry key");
        return;
    };

    if config.launch_at_startup {
        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        let cmd = if config.start_minimized {
            format!("\"{}\" --minimized", exe.display())
        } else {
            format!("\"{}\"", exe.display())
        };
        if let Err(err) = key.set_value("RDX", &cmd) {
            warn!(error = %err, "Failed to update Windows startup Run entry");
        }
    } else if let Err(err) = key.delete_value("RDX")
        && err.kind() != std::io::ErrorKind::NotFound
    {
        warn!(error = %err, "Failed to remove Windows startup Run entry");
    }
}

#[cfg(not(windows))]
fn sync_windows_startup(_config: &AppConfig) {}

#[cfg(windows)]
fn auto_register_native_messaging_host(data_dir: &Path) {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;

    let Some(bridge_exe) = find_bridge_executable() else {
        warn!(
            "rdx-browser-bridge sidecar executable not found next to rdx-desktop.exe; skipping automatic Native Messaging registration"
        );
        return;
    };

    let manifest_path = data_dir.join(format!("{NATIVE_HOST_NAME}.json"));
    let manifest_json = serde_json::json!({
        "name": NATIVE_HOST_NAME,
        "description": "RDX Desktop Download Manager Native Messaging Host",
        "path": bridge_exe.to_string_lossy(),
        "type": "stdio",
        "allowed_origins": [
            format!("chrome-extension://{DEFAULT_EXTENSION_ID}/")
        ]
    });

    let serialized = match serde_json::to_string_pretty(&manifest_json) {
        Ok(s) => s,
        Err(err) => {
            warn!(error = %err, "Failed to serialize Native Messaging manifest");
            return;
        }
    };

    if let Err(err) = std::fs::write(&manifest_path, serialized.as_bytes()) {
        warn!(error = %err, path = %manifest_path.display(), "Failed to write Native Messaging manifest");
        return;
    }

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let browsers = [
        r"Software\Google\Chrome\NativeMessagingHosts",
        r"Software\Microsoft\Edge\NativeMessagingHosts",
        r"Software\Chromium\NativeMessagingHosts",
        r"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts",
    ];

    let manifest_str = manifest_path.to_string_lossy().into_owned();
    for base in browsers {
        let subkey = format!(r"{base}\{NATIVE_HOST_NAME}");
        match hkcu.create_subkey(&subkey) {
            Ok((key, _)) => {
                if let Err(err) = key.set_value("", &manifest_str) {
                    warn!(error = %err, key = %subkey, "Failed to set Native Messaging registry value");
                }
            }
            Err(err) => {
                warn!(error = %err, key = %subkey, "Failed to create Native Messaging registry key");
            }
        }
    }

    info!(
        manifest = %manifest_path.display(),
        bridge = %bridge_exe.display(),
        extension_id = DEFAULT_EXTENSION_ID,
        "Registered Chrome/Edge Native Messaging host"
    );
}

#[cfg(not(windows))]
fn auto_register_native_messaging_host(_data_dir: &Path) {}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "rdx=debug,info".parse().unwrap()),
        )
        .init();

    info!("RDX Desktop starting");

    let launched_minimized = std::env::args().any(|arg| arg == "--minimized" || arg == "-m");

    tauri::Builder::default()
        .setup(move |app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to resolve app data dir");
            std::fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("rdx.db");
            let db_url = format!("sqlite://{}", db_path.display());

            let (event_tx, event_rx) = mpsc::channel::<RdxEvent>(128);
            let app_handle = app.handle().clone();
            let data_dir_for_ipc = data_dir.clone();

            let (queue, config) = tauri::async_runtime::block_on(async move {
                let db = Database::connect(&db_url)
                    .await
                    .expect("Failed to initialize SQLite database");
                let queue = QueueManager::new(db, event_tx)
                    .await
                    .expect("Failed to initialize QueueManager");
                let config = queue.get_config().await;
                (queue, config)
            });

            auto_register_native_messaging_host(&data_dir);
            sync_windows_startup(&config);

            let open_item = MenuItemBuilder::with_id("open", "Open RDX").build(app)?;
            let add_item = MenuItemBuilder::with_id("add", "Add Download...").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit RDX").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&open_item, &add_item])
                .separator()
                .item(&quit_item)
                .build()?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .tooltip("RDX — Download Manager")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_main_window(app),
                    "add" => {
                        show_main_window(app);
                        let _ = app.emit("rdx://open-add-dialog", ());
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            let minimize_to_tray = Arc::new(AtomicBool::new(config.minimize_to_tray_on_close));
            let bridge_state = Arc::new(Mutex::new(BridgeRuntimeState::default()));

            spawn_event_forwarder(app_handle.clone(), event_rx);
            spawn_browser_ipc_server(
                app_handle.clone(),
                queue.clone(),
                data_dir_for_ipc.clone(),
                bridge_state.clone(),
            );
            app.manage(AppState {
                queue,
                minimize_to_tray,
                data_dir: data_dir_for_ipc,
                bridge_state,
            });

            if !launched_minimized {
                show_main_window(&app_handle);
            } else {
                info!("RDX Desktop started minimized to system tray");
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                if state.minimize_to_tray.load(Ordering::SeqCst) {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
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
            get_browser_bridge_status,
            reregister_browser_bridge,
        ])
        .run(tauri::generate_context!())
        .expect("Failed to run RDX desktop application");
}
