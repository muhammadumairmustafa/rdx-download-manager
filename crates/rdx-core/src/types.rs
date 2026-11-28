use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use url::Url;
use uuid::Uuid;

use crate::state::DownloadState;

/// Unique identifier for a download.
pub type DownloadId = Uuid;

/// Redact sensitive parts of a URL (query string and embedded userinfo) for safe logging.
pub fn redact_url(url: &Url) -> String {
    let mut redacted = url.clone();
    if !redacted.username().is_empty() || redacted.password().is_some() {
        let _ = redacted.set_username("REDACTED");
        let _ = redacted.set_password(None);
    }
    if redacted.query().is_some() {
        redacted.set_query(Some("REDACTED"));
    }
    redacted.to_string()
}

/// Collision policy when the destination file already exists.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CollisionPolicy {
    /// Ask the user what to do (default).
    #[default]
    Ask,
    /// Rename with a numeric suffix.
    Rename,
    /// Overwrite after confirmation.
    Overwrite,
    /// Cancel the download.
    Cancel,
}

impl CollisionPolicy {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Ask => "ask",
            Self::Rename => "rename",
            Self::Overwrite => "overwrite",
            Self::Cancel => "cancel",
        }
    }

    pub fn from_str_default(s: &str) -> Self {
        match s {
            "rename" => Self::Rename,
            "overwrite" => Self::Overwrite,
            "cancel" => Self::Cancel,
            _ => Self::Ask,
        }
    }
}

/// Category for organizing downloads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadCategory {
    Documents,
    Archives,
    Video,
    Audio,
    Software,
    Images,
    Other,
}

impl DownloadCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Documents => "documents",
            Self::Archives => "archives",
            Self::Video => "video",
            Self::Audio => "audio",
            Self::Software => "software",
            Self::Images => "images",
            Self::Other => "other",
        }
    }

    pub fn from_str_default(s: &str) -> Self {
        match s {
            "documents" => Self::Documents,
            "archives" => Self::Archives,
            "video" => Self::Video,
            "audio" => Self::Audio,
            "software" => Self::Software,
            "images" => Self::Images,
            _ => Self::Other,
        }
    }

    /// Guess category from MIME type or file extension.
    pub fn from_content_type(content_type: Option<&str>, filename: Option<&str>) -> Self {
        if let Some(ct) = content_type {
            let ct = ct.to_lowercase();
            if ct.starts_with("video/") {
                return Self::Video;
            }
            if ct.starts_with("audio/") {
                return Self::Audio;
            }
            if ct.starts_with("image/") {
                return Self::Images;
            }
            if ct.contains("pdf")
                || ct.contains("document")
                || ct.contains("text/")
                || ct.contains("spreadsheet")
            {
                return Self::Documents;
            }
            if ct.contains("zip")
                || ct.contains("tar")
                || ct.contains("gzip")
                || ct.contains("rar")
                || ct.contains("7z")
                || ct.contains("compressed")
            {
                return Self::Archives;
            }
            if ct.contains("executable") || ct.contains("x-msdownload") || ct.contains("x-msi") {
                return Self::Software;
            }
        }

        if let Some(name) = filename {
            let name = name.to_lowercase();
            if name.ends_with(".exe")
                || name.ends_with(".msi")
                || name.ends_with(".dmg")
                || name.ends_with(".deb")
                || name.ends_with(".rpm")
                || name.ends_with(".appimage")
            {
                return Self::Software;
            }
            if name.ends_with(".zip")
                || name.ends_with(".tar.gz")
                || name.ends_with(".rar")
                || name.ends_with(".7z")
                || name.ends_with(".tar")
            {
                return Self::Archives;
            }
            if name.ends_with(".mp4")
                || name.ends_with(".mkv")
                || name.ends_with(".webm")
                || name.ends_with(".avi")
            {
                return Self::Video;
            }
            if name.ends_with(".mp3")
                || name.ends_with(".flac")
                || name.ends_with(".wav")
                || name.ends_with(".ogg")
            {
                return Self::Audio;
            }
            if name.ends_with(".png")
                || name.ends_with(".jpg")
                || name.ends_with(".jpeg")
                || name.ends_with(".webp")
                || name.ends_with(".svg")
            {
                return Self::Images;
            }
            if name.ends_with(".pdf")
                || name.ends_with(".doc")
                || name.ends_with(".docx")
                || name.ends_with(".txt")
                || name.ends_with(".csv")
            {
                return Self::Documents;
            }
        }

        Self::Other
    }
}

/// Metadata discovered during capability probing.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProbeResult {
    /// Final URL after redirects.
    pub final_url: Url,
    /// HTTP status code from the probe.
    pub status_code: u16,
    /// Content length, if the server provided it.
    pub content_length: Option<u64>,
    /// Content type header value.
    pub content_type: Option<String>,
    /// Whether the server actually supports range requests (verified by 206).
    pub supports_ranges: bool,
    /// ETag header value (representation validator).
    pub etag: Option<String>,
    /// Last-Modified header value.
    pub last_modified: Option<String>,
    /// Filename parsed from Content-Disposition or final URL.
    pub suggested_filename: Option<String>,
}

/// A single chunk of a ranged download.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChunkInfo {
    pub chunk_index: u32,
    /// Inclusive start byte.
    pub range_start: u64,
    /// Inclusive end byte.
    pub range_end: u64,
    /// Bytes written and committed to disk for this chunk.
    pub committed_bytes: u64,
    /// Chunk-level status.
    pub status: ChunkStatus,
    /// Number of retries attempted for this chunk.
    pub retry_count: u32,
    pub updated_at: DateTime<Utc>,
}

impl ChunkInfo {
    /// Expected number of bytes for this chunk.
    pub fn expected_bytes(&self) -> u64 {
        self.range_end - self.range_start + 1
    }

    /// Whether this chunk is fully downloaded.
    pub fn is_complete(&self) -> bool {
        self.committed_bytes == self.expected_bytes()
    }

    /// Next byte offset to request when resuming this chunk.
    pub fn next_offset(&self) -> u64 {
        self.range_start + self.committed_bytes
    }
}

/// Status of an individual download chunk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChunkStatus {
    Pending,
    Downloading,
    Completed,
    Failed,
    Paused,
}

impl ChunkStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Downloading => "downloading",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Paused => "paused",
        }
    }

    pub fn from_str_default(s: &str) -> Self {
        match s {
            "downloading" => Self::Downloading,
            "completed" => Self::Completed,
            "failed" => Self::Failed,
            "paused" => Self::Paused,
            _ => Self::Pending,
        }
    }
}

/// Full download record with all metadata.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Download {
    pub id: DownloadId,
    pub url: Url,
    pub display_name: String,
    pub destination_path: String,
    pub temporary_path: String,
    pub state: DownloadState,
    pub total_bytes: Option<u64>,
    pub downloaded_bytes: u64,
    pub content_type: Option<String>,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub supports_ranges: Option<bool>,
    pub connection_count: u32,
    pub speed_limit_bytes_per_sec: Option<u64>,
    pub category: DownloadCategory,
    pub queue_position: i64,
    pub expected_sha256: Option<String>,
    pub computed_sha256: Option<String>,
    pub retry_count: u32,
    pub fallback_reason: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub started_at: Option<DateTime<Utc>>,
    pub completed_at: Option<DateTime<Utc>>,
    pub chunks: Vec<ChunkInfo>,
}

/// Progress snapshot for real-time UI updates.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProgressSnapshot {
    pub download_id: DownloadId,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    /// Bytes per second, calculated from a rolling window.
    pub speed_bytes_per_sec: f64,
    /// Estimated time remaining in seconds. `None` when not calculable.
    pub eta_seconds: Option<f64>,
    pub state: DownloadState,
    pub active_connections: u32,
}

/// Request to create a new download.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateDownloadRequest {
    pub url: String,
    pub destination_dir: Option<String>,
    pub filename: Option<String>,
    pub connection_count: Option<u32>,
    pub speed_limit_bytes_per_sec: Option<u64>,
    pub expected_sha256: Option<String>,
    pub collision_policy: Option<CollisionPolicy>,
}

/// Speed measurement sample for rolling window calculation.
#[derive(Debug, Clone)]
pub struct SpeedSample {
    pub bytes: u64,
    pub timestamp: Instant,
}

/// Rolling window speed calculator based on real byte deltas over time.
#[derive(Debug)]
pub struct SpeedCalculator {
    samples: Vec<SpeedSample>,
    window_size: Duration,
    start_time: Option<Instant>,
}

impl SpeedCalculator {
    pub fn new(window_size: Duration) -> Self {
        Self {
            samples: Vec::new(),
            window_size,
            start_time: None,
        }
    }

    /// Record committed bytes written at the current instant.
    pub fn record(&mut self, bytes: u64) {
        self.record_at(bytes, Instant::now());
    }

    /// Record committed bytes written at an explicit instant (for deterministic testing).
    pub fn record_at(&mut self, bytes: u64, now: Instant) {
        if self.start_time.is_none() {
            self.start_time = Some(now);
        }
        self.samples.push(SpeedSample {
            bytes,
            timestamp: now,
        });
        self.prune(now);
    }

    fn prune(&mut self, now: Instant) {
        if let Some(cutoff) = now.checked_sub(self.window_size) {
            self.samples.retain(|s| s.timestamp >= cutoff);
        }
    }

    /// Calculate current speed in bytes/sec from the rolling window at `now`.
    /// Returns 0.0 when the window span is too short (< 100ms) or no samples exist.
    pub fn speed_bytes_per_sec_at(&self, now: Instant) -> f64 {
        if self.samples.is_empty() {
            return 0.0;
        }
        let first_ts = self.samples[0].timestamp;
        let window_start = self
            .start_time
            .map(|st| st.max(now.checked_sub(self.window_size).unwrap_or(st)))
            .unwrap_or(first_ts);
        let effective_start = window_start.min(first_ts);
        let elapsed = now.saturating_duration_since(effective_start).as_secs_f64();
        if elapsed < 0.1 {
            return 0.0;
        }
        let total_bytes: u64 = self.samples.iter().map(|s| s.bytes).sum();
        total_bytes as f64 / elapsed
    }

    /// Calculate current speed in bytes/sec from rolling window.
    pub fn speed_bytes_per_sec(&self) -> f64 {
        self.speed_bytes_per_sec_at(Instant::now())
    }

    /// Estimate remaining time given remaining bytes at `now`.
    /// Returns `None` if speed is unstable/too low (< 1 B/s) or remaining is 0.
    pub fn estimate_eta_at(&self, remaining_bytes: u64, now: Instant) -> Option<f64> {
        let speed = self.speed_bytes_per_sec_at(now);
        if speed < 1.0 || remaining_bytes == 0 || self.samples.len() < 2 {
            return None;
        }
        Some(remaining_bytes as f64 / speed)
    }

    /// Estimate remaining time given remaining bytes.
    pub fn estimate_eta(&self, remaining_bytes: u64) -> Option<f64> {
        self.estimate_eta_at(remaining_bytes, Instant::now())
    }

    /// Reset all samples.
    pub fn reset(&mut self) {
        self.samples.clear();
        self.start_time = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_redact_url_strips_query_and_userinfo() {
        let u =
            Url::parse("https://alice:secret@example.com/path/file.bin?token=abc&sig=xyz").unwrap();
        let r = redact_url(&u);
        assert!(!r.contains("alice"));
        assert!(!r.contains("secret"));
        assert!(!r.contains("abc"));
        assert!(!r.contains("xyz"));
        assert!(r.contains("example.com/path/file.bin"));
    }

    #[test]
    fn test_category_detection() {
        assert_eq!(
            DownloadCategory::from_content_type(Some("video/mp4"), None),
            DownloadCategory::Video
        );
        assert_eq!(
            DownloadCategory::from_content_type(Some("application/pdf"), None),
            DownloadCategory::Documents
        );
        assert_eq!(
            DownloadCategory::from_content_type(None, Some("game.exe")),
            DownloadCategory::Software
        );
        assert_eq!(
            DownloadCategory::from_content_type(None, Some("archive.tar.gz")),
            DownloadCategory::Archives
        );
        assert_eq!(
            DownloadCategory::from_content_type(None, None),
            DownloadCategory::Other
        );
    }

    #[test]
    fn test_chunk_info() {
        let chunk = ChunkInfo {
            chunk_index: 0,
            range_start: 0,
            range_end: 999,
            committed_bytes: 500,
            status: ChunkStatus::Downloading,
            retry_count: 0,
            updated_at: Utc::now(),
        };
        assert_eq!(chunk.expected_bytes(), 1000);
        assert_eq!(chunk.next_offset(), 500);
        assert!(!chunk.is_complete());
    }

    #[test]
    fn test_speed_calculator_deterministic() {
        let mut calc = SpeedCalculator::new(Duration::from_secs(5));
        let t0 = Instant::now();

        assert_eq!(calc.speed_bytes_per_sec_at(t0), 0.0);
        assert_eq!(calc.estimate_eta_at(1000, t0), None);

        calc.record_at(1000, t0);
        calc.record_at(1000, t0 + Duration::from_secs(1));

        let speed = calc.speed_bytes_per_sec_at(t0 + Duration::from_secs(1));
        assert!(
            (speed - 2000.0).abs() < 1.0,
            "expected ~2000 B/s, got {speed}"
        );

        let eta = calc
            .estimate_eta_at(4000, t0 + Duration::from_secs(1))
            .unwrap();
        assert!((eta - 2.0).abs() < 0.01, "expected ~2.0s, got {eta}");
    }
}
