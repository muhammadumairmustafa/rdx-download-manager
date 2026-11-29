use serde::{Deserialize, Serialize};

use crate::state::DownloadState;
use crate::types::{DownloadId, ProgressSnapshot};

/// Events emitted by the download engine and queue to the frontend.
///
/// These are serialized through Tauri's event system.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RdxEvent {
    /// A new download was created.
    DownloadCreated {
        download_id: DownloadId,
        url: String,
        display_name: String,
    },

    /// Download state changed.
    DownloadStateChanged {
        download_id: DownloadId,
        previous_state: DownloadState,
        new_state: DownloadState,
    },

    /// Progress update (throttled).
    DownloadProgress { snapshot: ProgressSnapshot },

    /// Download completed successfully.
    DownloadCompleted {
        download_id: DownloadId,
        destination: String,
        total_bytes: u64,
    },

    /// Download failed.
    DownloadFailed {
        download_id: DownloadId,
        error_code: String,
        error_message: String,
        is_transient: bool,
    },

    /// Queue changed (reorder, add, remove).
    QueueChanged {
        active_count: u32,
        queued_count: u32,
        completed_count: u32,
    },

    /// Global speed update.
    GlobalSpeedUpdate {
        total_speed_bytes_per_sec: f64,
        active_downloads: u32,
    },

    /// Browser extension handoff received via native messaging.
    BrowserHandoff {
        url: String,
        suggested_filename: Option<String>,
        origin: Option<String>,
        auto_started: bool,
    },
}

impl RdxEvent {
    /// Tauri event name for routing.
    pub fn event_name(&self) -> &'static str {
        match self {
            Self::DownloadCreated { .. } => "rdx://download-created",
            Self::DownloadStateChanged { .. } => "rdx://download-state-changed",
            Self::DownloadProgress { .. } => "rdx://download-progress",
            Self::DownloadCompleted { .. } => "rdx://download-completed",
            Self::DownloadFailed { .. } => "rdx://download-failed",
            Self::QueueChanged { .. } => "rdx://queue-changed",
            Self::GlobalSpeedUpdate { .. } => "rdx://global-speed-update",
            Self::BrowserHandoff { .. } => "rdx://browser-handoff",
        }
    }
}
