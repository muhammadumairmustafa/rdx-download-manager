// RDX Engine — HTTP download engine
//
// Probing, single-stream downloads, ranged downloads, retry, throttling, and file finalization.
// This crate is independently testable without Tauri.

pub mod client;
pub mod filename;
pub mod probe;
pub mod range;
pub mod range_downloader;
pub mod retry;
pub mod single_stream;
pub mod throttle;
pub mod writer;

pub use client::HttpClient;
pub use probe::{ContentRange, ProbeService, parse_content_range, resolve_destination};
pub use range::{partition_chunks, validate_chunks};
pub use range_downloader::{ChunkCheckpoint, RangeDownloadParams, RangeDownloader, RangeOutcome};
pub use retry::RetryPolicy;
pub use single_stream::{
    DownloadHandle, DownloadOutcome, DownloadResult, SingleStreamDownloader, SingleStreamParams,
};
pub use throttle::BandwidthLimiter;
pub use writer::{PositionalWriter, finalize_file, hash_file_streaming};
