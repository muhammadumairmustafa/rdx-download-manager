use std::io::{self, BufWriter};
use std::path::Path;
use std::time::Duration;

use rdx_browser_bridge::ipc::{
    IpcCommand, IpcEndpointInfo, default_ipc_file_path, load_ipc_endpoint, send_ipc_command,
};
use rdx_browser_bridge::protocol::{
    BridgeRequest, BridgeResponse, read_native_message, validate_handoff, write_native_message,
};

fn try_connect_ping(ipc_path: &Path) -> Option<IpcEndpointInfo> {
    let endpoint = load_ipc_endpoint(ipc_path).ok()?;
    let resp = send_ipc_command(&endpoint, IpcCommand::Ping).ok()?;
    if resp.ok { Some(endpoint) } else { None }
}

/// Launch only the fixed sibling `rdx-desktop.exe` binary (no shell, no user args).
fn ensure_desktop_running(ipc_path: &Path) -> Result<IpcEndpointInfo, String> {
    if let Some(ep) = try_connect_ping(ipc_path) {
        return Ok(ep);
    }

    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let parent = current_exe
        .parent()
        .ok_or_else(|| "Cannot resolve bridge directory".to_string())?;

    #[cfg(target_os = "windows")]
    let desktop_bin = parent.join("rdx-desktop.exe");
    #[cfg(not(target_os = "windows"))]
    let desktop_bin = parent.join("rdx-desktop");

    if !desktop_bin.exists() {
        return Err("RDX desktop app is not running. Please open RDX and try again.".to_string());
    }

    std::process::Command::new(&desktop_bin)
        .spawn()
        .map_err(|e| format!("Failed to start RDX desktop app: {e}"))?;

    for _ in 0..25 {
        std::thread::sleep(Duration::from_millis(200));
        if let Some(ep) = try_connect_ping(ipc_path) {
            return Ok(ep);
        }
    }

    Err("Timed out waiting for RDX desktop app to initialize".to_string())
}

fn handle_request(req: BridgeRequest) -> BridgeResponse {
    let Ok(ipc_path) = default_ipc_file_path() else {
        return BridgeResponse::err("Could not resolve RDX IPC directory");
    };

    match req {
        BridgeRequest::Ping => BridgeResponse::pong(try_connect_ping(&ipc_path).is_some()),
        BridgeRequest::EnqueueDownload {
            url,
            filename,
            referrer_origin,
        } => {
            let validated =
                match validate_handoff(&url, filename.as_deref(), referrer_origin.as_deref()) {
                    Ok(v) => v,
                    Err(e) => return BridgeResponse::err(e.user_message()),
                };

            let endpoint = match ensure_desktop_running(&ipc_path) {
                Ok(ep) => ep,
                Err(msg) => return BridgeResponse::err(msg),
            };

            match send_ipc_command(&endpoint, IpcCommand::Handoff(validated)) {
                Ok(resp) if resp.ok => BridgeResponse::accepted(resp.auto_started),
                Ok(resp) => {
                    BridgeResponse::err(resp.error.unwrap_or_else(|| "RDX rejected handoff".into()))
                }
                Err(e) => BridgeResponse::err(e.user_message()),
            }
        }
    }
}

fn main() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = stdin.lock();
    let mut writer = BufWriter::new(stdout.lock());

    loop {
        match read_native_message(&mut reader) {
            Ok(Some(req)) => {
                let resp = handle_request(req);
                if write_native_message(&mut writer, &resp).is_err() {
                    break;
                }
            }
            Ok(None) => break,
            Err(e) => {
                let _ = write_native_message(&mut writer, &BridgeResponse::err(e.user_message()));
                break;
            }
        }
    }
}
