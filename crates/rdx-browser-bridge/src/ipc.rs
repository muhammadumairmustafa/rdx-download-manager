use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rdx_core::error::RdxError;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::protocol::ValidatedHandoff;

/// Maximum single IPC request/response line (64 KB).
pub const MAX_IPC_LINE_BYTES: usize = 64 * 1024;

/// Metadata written by `rdx-desktop` so `rdx-browser-bridge` can connect securely on localhost.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IpcEndpointInfo {
    pub port: u16,
    pub token: String,
    pub pid: u32,
}

/// Authenticated IPC request from `rdx-browser-bridge` to `rdx-desktop`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum IpcCommand {
    Ping,
    Handoff(ValidatedHandoff),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IpcRequest {
    pub token: String,
    pub command: IpcCommand,
}

/// IPC response from `rdx-desktop`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IpcResponse {
    pub ok: bool,
    pub auto_started: bool,
    pub error: Option<String>,
}

/// Generate a fresh random 64-hex-character per-session IPC secret token.
pub fn generate_session_token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

/// Constant-time string comparison for IPC bearer tokens.
pub fn tokens_equal(a: &str, b: &str) -> bool {
    let a = a.as_bytes();
    let b = b.as_bytes();
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Resolve the default `ipc.json` path matching Tauri's `app_data_dir` for `com.rdx.download-manager`.
pub fn default_ipc_file_path() -> Result<PathBuf, RdxError> {
    #[cfg(target_os = "windows")]
    {
        let appdata = std::env::var("APPDATA").map_err(|_| {
            RdxError::ConfigError("APPDATA environment variable is not set".to_string())
        })?;
        Ok(PathBuf::from(appdata)
            .join("com.rdx.download-manager")
            .join("ipc.json"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let base = std::env::var("XDG_DATA_HOME")
            .or_else(|_| std::env::var("HOME").map(|h| format!("{h}/.local/share")))
            .map_err(|_| RdxError::ConfigError("HOME directory is not set".to_string()))?;
        Ok(PathBuf::from(base)
            .join("com.rdx.download-manager")
            .join("ipc.json"))
    }
}

pub fn load_ipc_endpoint(path: &Path) -> Result<IpcEndpointInfo, RdxError> {
    let raw = std::fs::read_to_string(path)?;
    serde_json::from_str(&raw)
        .map_err(|e| RdxError::Other(format!("Invalid IPC endpoint metadata: {e}")))
}

/// Send an authenticated IPC command to the running desktop instance.
pub fn send_ipc_command(
    endpoint: &IpcEndpointInfo,
    command: IpcCommand,
) -> Result<IpcResponse, RdxError> {
    let addr: SocketAddr = ([127, 0, 0, 1], endpoint.port).into();
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(2))?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;

    let req = IpcRequest {
        token: endpoint.token.clone(),
        command,
    };
    let mut line = serde_json::to_vec(&req)
        .map_err(|e| RdxError::Other(format!("Failed to serialize IPC request: {e}")))?;
    line.push(b'\n');

    stream.write_all(&line)?;
    stream.flush()?;

    let mut reader = BufReader::new(stream);
    let mut resp_line = String::new();
    let read_bytes = reader.read_line(&mut resp_line)?;
    if read_bytes == 0 || read_bytes > MAX_IPC_LINE_BYTES {
        return Err(RdxError::Other(
            "Empty or oversized IPC response".to_string(),
        ));
    }

    serde_json::from_str::<IpcResponse>(resp_line.trim())
        .map_err(|e| RdxError::Other(format!("Invalid IPC response JSON: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_constant_time_token_cmp() {
        let tok = generate_session_token();
        assert_eq!(tok.len(), 64);
        assert!(tokens_equal(&tok, &tok));
        assert!(!tokens_equal(&tok, "short"));
        let mut altered = tok.clone();
        altered.replace_range(0..1, if tok.starts_with('a') { "b" } else { "a" });
        assert!(!tokens_equal(&tok, &altered));
    }
}
