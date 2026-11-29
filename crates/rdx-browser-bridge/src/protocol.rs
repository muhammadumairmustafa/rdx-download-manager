use std::io::{Read, Write};

use rdx_core::error::RdxError;
use rdx_engine::filename;
use rdx_engine::probe::ProbeService;
use serde::{Deserialize, Serialize};
use url::Url;

/// Strict upper bound on incoming native messaging payloads (64 KB).
pub const MAX_NATIVE_MESSAGE_BYTES: usize = 64 * 1024;

/// Host identifier registered with Chromium / Edge Native Messaging.
pub const NATIVE_HOST_NAME: &str = "com.rdx.bridge";

/// Deterministic Chromium Extension ID derived from the public key in `browser-extension/manifest.json`.
pub const DEFAULT_EXTENSION_ID: &str = "hnmhnfbllklmjfoejaheocgbfjmfpfha";

/// Incoming message from the browser extension.
///
/// Intentionally minimal — never accepts shell commands, arbitrary filesystem paths,
/// credentials, or custom URL schemes.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BridgeRequest {
    Ping,
    EnqueueDownload {
        url: String,
        #[serde(default)]
        filename: Option<String>,
        #[serde(default)]
        referrer_origin: Option<String>,
    },
}

/// Validated, sanitized handoff ready to send to the desktop app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValidatedHandoff {
    pub url: String,
    pub suggested_filename: Option<String>,
    pub origin: Option<String>,
}

/// Response returned to the browser extension over stdout.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub desktop_running: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_started: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl BridgeResponse {
    pub fn pong(desktop_running: bool) -> Self {
        Self {
            ok: true,
            version: Some(env!("CARGO_PKG_VERSION").to_string()),
            desktop_running: Some(desktop_running),
            auto_started: None,
            error: None,
        }
    }

    pub fn accepted(auto_started: bool) -> Self {
        Self {
            ok: true,
            version: None,
            desktop_running: Some(true),
            auto_started: Some(auto_started),
            error: None,
        }
    }

    pub fn err(msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            version: None,
            desktop_running: None,
            auto_started: None,
            error: Some(msg.into()),
        }
    }
}

/// Normalize an optional HTTP/HTTPS URL into a `scheme://host[:port]` origin string.
pub fn normalize_origin(raw: Option<&str>) -> Option<String> {
    let raw = raw?.trim();
    if raw.is_empty() {
        return None;
    }
    let parsed = Url::parse(raw).ok()?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return None;
    }
    let host = parsed.host_str()?;
    match parsed.port() {
        Some(port) => Some(format!("{}://{}:{}", parsed.scheme(), host, port)),
        None => Some(format!("{}://{}", parsed.scheme(), host)),
    }
}

/// Strictly validate and sanitize a browser handoff request.
pub fn validate_handoff(
    url: &str,
    suggested_filename: Option<&str>,
    referrer_origin: Option<&str>,
) -> Result<ValidatedHandoff, RdxError> {
    let parsed_url = ProbeService::validate_url(url)?;

    let safe_filename = match suggested_filename {
        Some(raw) if !raw.trim().is_empty() => Some(filename::sanitize(raw.trim())?),
        _ => None,
    };

    let origin = normalize_origin(referrer_origin);

    Ok(ValidatedHandoff {
        url: parsed_url.to_string(),
        suggested_filename: safe_filename,
        origin,
    })
}

/// Read one length-prefixed Native Messaging JSON frame from `reader`.
/// Returns `Ok(None)` on clean EOF.
pub fn read_native_message<R: Read>(reader: &mut R) -> Result<Option<BridgeRequest>, RdxError> {
    let mut len_buf = [0u8; 4];
    match reader.read_exact(&mut len_buf) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(RdxError::IoError(e)),
    }

    let len = u32::from_ne_bytes(len_buf) as usize;
    if len == 0 || len > MAX_NATIVE_MESSAGE_BYTES {
        return Err(RdxError::InvalidPath {
            reason: format!(
                "Native message size {len} out of bounds (1..={MAX_NATIVE_MESSAGE_BYTES})"
            ),
        });
    }

    let mut payload = vec![0u8; len];
    reader.read_exact(&mut payload)?;

    serde_json::from_slice::<BridgeRequest>(&payload)
        .map(Some)
        .map_err(|e| RdxError::Other(format!("Invalid bridge request JSON: {e}")))
}

/// Write one length-prefixed Native Messaging JSON frame to `writer`.
pub fn write_native_message<W: Write>(
    writer: &mut W,
    response: &BridgeResponse,
) -> Result<(), RdxError> {
    let json = serde_json::to_vec(response)
        .map_err(|e| RdxError::Other(format!("Failed to serialize response: {e}")))?;
    if json.len() > MAX_NATIVE_MESSAGE_BYTES {
        return Err(RdxError::Other(
            "Bridge response exceeds size limit".to_string(),
        ));
    }
    let len_bytes = (json.len() as u32).to_ne_bytes();
    writer.write_all(&len_bytes)?;
    writer.write_all(&json)?;
    writer.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn test_validate_handoff_rejects_bad_schemes_and_traversal() {
        assert!(validate_handoff("file:///C:/Windows/win.ini", None, None).is_err());
        assert!(validate_handoff("javascript:alert(1)", None, None).is_err());
        assert!(
            validate_handoff("https://example.com/a.zip", Some("../../evil.exe"), None).is_err()
        );
    }

    #[test]
    fn test_validate_handoff_sanitizes_and_normalizes_origin() {
        let h = validate_handoff(
            "https://cdn.example.com/downloads/app.zip?token=123",
            Some("folder/my:app.zip"),
            Some("https://example.com/some/page?q=1"),
        )
        .unwrap();
        assert_eq!(h.url, "https://cdn.example.com/downloads/app.zip?token=123");
        assert_eq!(h.suggested_filename.as_deref(), Some("my_app.zip"));
        assert_eq!(h.origin.as_deref(), Some("https://example.com"));
    }

    #[test]
    fn test_native_framing_roundtrip_and_bounds() {
        let req_json = br#"{"type":"ping"}"#;
        let mut frame = Vec::new();
        frame.extend_from_slice(&(req_json.len() as u32).to_ne_bytes());
        frame.extend_from_slice(req_json);

        let mut cursor = Cursor::new(frame);
        let decoded = read_native_message(&mut cursor).unwrap().unwrap();
        assert!(matches!(decoded, BridgeRequest::Ping));
        assert!(read_native_message(&mut cursor).unwrap().is_none());

        // Oversized frame rejected
        let mut oversized = Vec::new();
        oversized.extend_from_slice(&((MAX_NATIVE_MESSAGE_BYTES as u32) + 1).to_ne_bytes());
        let mut bad_cursor = Cursor::new(oversized);
        assert!(read_native_message(&mut bad_cursor).is_err());
    }
}
