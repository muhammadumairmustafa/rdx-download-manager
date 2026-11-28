use serde::{Deserialize, Serialize};
use std::time::Duration;
use thiserror::Error;

use crate::state::DownloadState;

/// Typed error for the RDX download engine.
#[derive(Debug, Error)]
pub enum RdxError {
    // --- URL and scheme errors ---
    #[error("Invalid URL: {reason}")]
    InvalidUrl { reason: String },

    #[error("Unsupported scheme '{scheme}' — only HTTP and HTTPS are supported")]
    UnsupportedScheme { scheme: String },

    // --- Network errors ---
    #[error("HTTP request failed: {message}")]
    HttpError { message: String, is_transient: bool },

    #[error("Server returned {status}: {message}")]
    ServerError {
        status: u16,
        message: String,
        retry_after: Option<Duration>,
    },

    #[error("Too many redirects")]
    TooManyRedirects,

    #[error("Connection timeout")]
    ConnectionTimeout,

    #[error("Connection interrupted before expected end of stream")]
    StreamInterrupted,

    // --- Range/chunk errors ---
    #[error("Range request not supported by server")]
    RangeNotSupported,

    #[error("Invalid Content-Range header: {details}")]
    InvalidContentRange { details: String },

    #[error("Range response validation failed: {details}")]
    RangeValidationFailed { details: String },

    #[error("Representation changed on remote server (ETag/Last-Modified mismatch)")]
    RepresentationChanged,

    // --- File system errors ---
    #[error("IO error: {0}")]
    IoError(#[from] std::io::Error),

    #[error("Destination file already exists: {path}")]
    FileExists { path: String },

    #[error("Invalid destination path: {reason}")]
    InvalidPath { reason: String },

    #[error("Path traversal detected in filename")]
    PathTraversal,

    // --- State machine errors ---
    #[error("Invalid state transition from {from} to {to}")]
    InvalidStateTransition {
        from: DownloadState,
        to: DownloadState,
    },

    // --- Database errors ---
    #[error("Database error: {0}")]
    DatabaseError(String),

    // --- Control flow ---
    #[error("Download was paused")]
    Paused,

    #[error("Download was cancelled")]
    Cancelled,

    // --- Verification ---
    #[error("Checksum mismatch: expected {expected}, got {actual}")]
    ChecksumMismatch { expected: String, actual: String },

    #[error("File size mismatch: expected {expected} bytes, got {actual} bytes")]
    SizeMismatch { expected: u64, actual: u64 },

    // --- Configuration ---
    #[error("Configuration error: {0}")]
    ConfigError(String),

    // --- Generic ---
    #[error("{0}")]
    Other(String),
}

impl RdxError {
    /// Convenience constructor for ServerError without Retry-After.
    pub fn server(status: u16, message: impl Into<String>) -> Self {
        Self::ServerError {
            status,
            message: message.into(),
            retry_after: None,
        }
    }

    /// Extract server-suggested Retry-After duration if present.
    pub fn retry_after(&self) -> Option<Duration> {
        match self {
            Self::ServerError { retry_after, .. } => *retry_after,
            _ => None,
        }
    }

    /// A stable error code for persistence and UI mapping.
    pub fn error_code(&self) -> &'static str {
        match self {
            Self::InvalidUrl { .. } => "INVALID_URL",
            Self::UnsupportedScheme { .. } => "UNSUPPORTED_SCHEME",
            Self::HttpError { .. } => "HTTP_ERROR",
            Self::ServerError { .. } => "SERVER_ERROR",
            Self::TooManyRedirects => "TOO_MANY_REDIRECTS",
            Self::ConnectionTimeout => "CONNECTION_TIMEOUT",
            Self::StreamInterrupted => "STREAM_INTERRUPTED",
            Self::RangeNotSupported => "RANGE_NOT_SUPPORTED",
            Self::InvalidContentRange { .. } => "INVALID_CONTENT_RANGE",
            Self::RangeValidationFailed { .. } => "RANGE_VALIDATION_FAILED",
            Self::RepresentationChanged => "REPRESENTATION_CHANGED",
            Self::IoError(_) => "IO_ERROR",
            Self::FileExists { .. } => "FILE_EXISTS",
            Self::InvalidPath { .. } => "INVALID_PATH",
            Self::PathTraversal => "PATH_TRAVERSAL",
            Self::InvalidStateTransition { .. } => "INVALID_STATE_TRANSITION",
            Self::DatabaseError(_) => "DATABASE_ERROR",
            Self::Paused => "PAUSED",
            Self::Cancelled => "CANCELLED",
            Self::ChecksumMismatch { .. } => "CHECKSUM_MISMATCH",
            Self::SizeMismatch { .. } => "SIZE_MISMATCH",
            Self::ConfigError(_) => "CONFIG_ERROR",
            Self::Other(_) => "UNKNOWN",
        }
    }

    /// Whether this error is likely transient and worth retrying.
    pub fn is_transient(&self) -> bool {
        match self {
            Self::HttpError { is_transient, .. } => *is_transient,
            Self::ServerError { status, .. } => {
                *status == 408 || *status == 429 || (*status >= 500 && *status < 600)
            }
            Self::ConnectionTimeout | Self::StreamInterrupted => true,
            _ => false,
        }
    }

    /// A user-facing message that explains what happened and what can be done.
    pub fn user_message(&self) -> String {
        match self {
            Self::InvalidUrl { reason } => format!("The URL is not valid: {reason}"),
            Self::UnsupportedScheme { scheme } => {
                format!("Only HTTP and HTTPS downloads are supported. The URL uses '{scheme}'.")
            }
            Self::ServerError { status, .. } if *status == 404 => {
                "The file was not found on the server (404). Check the URL.".to_string()
            }
            Self::ServerError { status, .. } if *status == 403 => {
                "Access denied (403). The file may require authentication.".to_string()
            }
            Self::ServerError { status, .. } if *status == 429 => {
                "Too many requests (429). RDX will retry automatically after a delay.".to_string()
            }
            Self::ServerError {
                status, message, ..
            } => {
                format!("Server error ({status}): {message}")
            }
            Self::ConnectionTimeout => {
                "Connection timed out. Check your network and try again.".to_string()
            }
            Self::StreamInterrupted => {
                "Connection was interrupted before the download finished.".to_string()
            }
            Self::FileExists { path } => {
                format!("A file already exists at: {path}")
            }
            Self::RepresentationChanged => {
                "The remote file changed since the download started.".to_string()
            }
            Self::ChecksumMismatch { .. } => {
                "File verification failed — the downloaded data may be corrupted.".to_string()
            }
            Self::Paused => "Download paused.".to_string(),
            Self::Cancelled => "Download was cancelled.".to_string(),
            _ => self.to_string(),
        }
    }
}

/// Serializable error info for the frontend.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorInfo {
    pub code: String,
    pub message: String,
    pub is_transient: bool,
}

impl From<&RdxError> for ErrorInfo {
    fn from(e: &RdxError) -> Self {
        Self {
            code: e.error_code().to_string(),
            message: e.user_message(),
            is_transient: e.is_transient(),
        }
    }
}

pub type RdxResult<T> = Result<T, RdxError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_error_codes() {
        let err = RdxError::InvalidUrl {
            reason: "empty".into(),
        };
        assert_eq!(err.error_code(), "INVALID_URL");
        assert!(!err.is_transient());

        let err = RdxError::ConnectionTimeout;
        assert_eq!(err.error_code(), "CONNECTION_TIMEOUT");
        assert!(err.is_transient());
    }

    #[test]
    fn test_server_error_transient() {
        let err = RdxError::server(503, "Service Unavailable");
        assert!(err.is_transient());

        let err = RdxError::ServerError {
            status: 429,
            message: "Too Many Requests".into(),
            retry_after: Some(Duration::from_secs(2)),
        };
        assert!(err.is_transient());
        assert_eq!(err.retry_after(), Some(Duration::from_secs(2)));

        let err = RdxError::server(404, "Not Found");
        assert!(!err.is_transient());
    }
}
