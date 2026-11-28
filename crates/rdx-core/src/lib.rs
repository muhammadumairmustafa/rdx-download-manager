// RDX Core — Domain types, state machine, errors, and configuration
//
// This crate has no dependency on Tauri or any UI framework.

pub mod config;
pub mod error;
pub mod events;
pub mod state;
pub mod types;

pub use config::AppConfig;
pub use error::{ErrorInfo, RdxError, RdxResult};
pub use events::RdxEvent;
pub use state::DownloadState;
pub use types::*;
