use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures::StreamExt;
use rdx_core::error::RdxError;
use rdx_core::state::DownloadState;
use rdx_core::types::{DownloadId, ProgressSnapshot, SpeedCalculator, redact_url};
use reqwest::header;
use tokio::io::AsyncWriteExt;
use tokio::sync::{Notify, mpsc};
use tracing::{debug, info, warn};
use url::Url;

use crate::client::{HttpClient, is_retryable_status, map_reqwest_error, parse_retry_after};
use crate::probe::parse_content_range;
use crate::retry::RetryPolicy;
use crate::throttle::{BandwidthLimiter, throttle_bytes};
use crate::writer::finalize_file;

/// Handle to control an active download (pause/cancel) with instant wakeup.
#[derive(Clone, Debug)]
pub struct DownloadHandle {
    cancel_flag: Arc<AtomicBool>,
    pause_flag: Arc<AtomicBool>,
    wakeup: Arc<Notify>,
}

impl DownloadHandle {
    pub fn new() -> Self {
        Self {
            cancel_flag: Arc::new(AtomicBool::new(false)),
            pause_flag: Arc::new(AtomicBool::new(false)),
            wakeup: Arc::new(Notify::new()),
        }
    }

    /// Request cancellation of the download.
    pub fn cancel(&self) {
        self.cancel_flag.store(true, Ordering::SeqCst);
        self.wakeup.notify_waiters();
    }

    /// Request pause of the download.
    pub fn pause(&self) {
        self.pause_flag.store(true, Ordering::SeqCst);
        self.wakeup.notify_waiters();
    }

    /// Check if cancellation was requested.
    pub fn is_cancelled(&self) -> bool {
        self.cancel_flag.load(Ordering::SeqCst)
    }

    /// Check if pause was requested.
    pub fn is_paused(&self) -> bool {
        self.pause_flag.load(Ordering::SeqCst)
    }

    /// Future that resolves when either pause or cancel is requested.
    pub async fn wait_control(&self) {
        while !self.is_cancelled() && !self.is_paused() {
            self.wakeup.notified().await;
        }
    }

    /// Map current flags to `RdxError::Cancelled` or `RdxError::Paused` if triggered.
    pub fn check_control(&self) -> Result<(), RdxError> {
        if self.is_cancelled() {
            Err(RdxError::Cancelled)
        } else if self.is_paused() {
            Err(RdxError::Paused)
        } else {
            Ok(())
        }
    }
}

impl Default for DownloadHandle {
    fn default() -> Self {
        Self::new()
    }
}

/// Result of a completed download.
#[derive(Debug, Clone)]
pub struct DownloadResult {
    pub destination: PathBuf,
    pub total_bytes: u64,
    pub sha256: String,
}

/// Outcome of running a download execution (completed, paused with committed bytes, or cancelled).
#[derive(Debug, Clone)]
pub enum DownloadOutcome {
    Completed(DownloadResult),
    Paused { committed_bytes: u64 },
    Cancelled,
}

/// Parameters for a single-stream download.
pub struct SingleStreamParams {
    pub download_id: DownloadId,
    pub url: Url,
    pub destination: PathBuf,
    pub temp_path: PathBuf,
    pub total_bytes: Option<u64>,
    pub expected_etag: Option<String>,
    pub expected_last_modified: Option<String>,
    pub expected_sha256: Option<String>,
    pub allow_overwrite: bool,
    pub resume_from: u64,
    pub retry_policy: RetryPolicy,
    pub global_limiter: Option<Arc<BandwidthLimiter>>,
    pub per_download_limiter: Option<Arc<BandwidthLimiter>>,
}

/// Single-stream downloader for servers without range support (or fallback).
pub struct SingleStreamDownloader {
    client: HttpClient,
}

impl SingleStreamDownloader {
    pub fn new(client: HttpClient) -> Self {
        Self { client }
    }

    /// Start a single-stream download and return a control handle + join handle.
    pub fn start(
        &self,
        params: SingleStreamParams,
        progress_tx: mpsc::Sender<ProgressSnapshot>,
        state_tx: Option<mpsc::Sender<DownloadState>>,
    ) -> (
        DownloadHandle,
        tokio::task::JoinHandle<Result<DownloadOutcome, RdxError>>,
    ) {
        let handle = DownloadHandle::new();
        let task_handle = handle.clone();
        let client = self.client.clone();

        let task = tokio::spawn(async move {
            Self::run_with_retries(client, params, task_handle, progress_tx, state_tx).await
        });

        (handle, task)
    }

    async fn run_with_retries(
        client: HttpClient,
        mut params: SingleStreamParams,
        handle: DownloadHandle,
        progress_tx: mpsc::Sender<ProgressSnapshot>,
        state_tx: Option<mpsc::Sender<DownloadState>>,
    ) -> Result<DownloadOutcome, RdxError> {
        let mut attempt: u32 = 0;

        loop {
            if let Err(ctrl) = handle.check_control() {
                return match ctrl {
                    RdxError::Paused => Ok(DownloadOutcome::Paused {
                        committed_bytes: params.resume_from,
                    }),
                    RdxError::Cancelled => Ok(DownloadOutcome::Cancelled),
                    other => Err(other),
                };
            }

            let res = Self::attempt_transfer(&client, &mut params, &handle, &progress_tx).await;

            match res {
                Ok(outcome) => return Ok(outcome),
                Err(RdxError::Paused) => {
                    return Ok(DownloadOutcome::Paused {
                        committed_bytes: params.resume_from,
                    });
                }
                Err(RdxError::Cancelled) => return Ok(DownloadOutcome::Cancelled),
                Err(err) => {
                    if let Some(delay) = params.retry_policy.next_delay(attempt, &err) {
                        attempt += 1;
                        warn!(
                            download_id = %params.download_id,
                            attempt = attempt,
                            delay_ms = delay.as_millis(),
                            error = %err,
                            "Transient error in single-stream download; scheduling retry"
                        );
                        if let Some(ref stx) = state_tx {
                            let _ = stx.try_send(DownloadState::Retrying);
                        }
                        tokio::select! {
                            _ = tokio::time::sleep(delay) => {}
                            _ = handle.wait_control() => {
                                return match handle.check_control() {
                                    Err(RdxError::Paused) => Ok(DownloadOutcome::Paused {
                                        committed_bytes: params.resume_from,
                                    }),
                                    Err(RdxError::Cancelled) => Ok(DownloadOutcome::Cancelled),
                                    _ => Err(err),
                                };
                            }
                        }
                        if let Some(ref stx) = state_tx {
                            let _ = stx.try_send(DownloadState::Downloading);
                        }
                    } else {
                        return Err(err);
                    }
                }
            }
        }
    }

    async fn attempt_transfer(
        client: &HttpClient,
        params: &mut SingleStreamParams,
        handle: &DownloadHandle,
        progress_tx: &mpsc::Sender<ProgressSnapshot>,
    ) -> Result<DownloadOutcome, RdxError> {
        info!(
            download_id = %params.download_id,
            url = %redact_url(&params.url),
            resume_from = params.resume_from,
            "Starting single-stream transfer"
        );

        let mut request = client.inner().get(params.url.clone());
        if params.resume_from > 0 {
            request = request.header(header::RANGE, format!("bytes={}-", params.resume_from));
            if let Some(ref etag) = params.expected_etag {
                request = request.header(header::IF_RANGE, etag.as_str());
            } else if let Some(ref lm) = params.expected_last_modified {
                request = request.header(header::IF_RANGE, lm.as_str());
            }
        }

        let response = tokio::select! {
            res = request.send() => res.map_err(map_reqwest_error)?,
            _ = handle.wait_control() => {
                return Err(handle.check_control().unwrap_err());
            }
        };

        let status = response.status();
        let headers = response.headers().clone();

        if params.resume_from > 0 {
            if status.as_u16() == 206 {
                // Verify ETag/Last-Modified if server sent them
                Self::verify_validators(
                    &headers,
                    &params.expected_etag,
                    &params.expected_last_modified,
                )?;

                // Verify Content-Range starts at resume_from
                let cr_str = headers
                    .get(header::CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .ok_or_else(|| RdxError::InvalidContentRange {
                        details: "Missing Content-Range on 206 resume response".to_string(),
                    })?;
                let cr = parse_content_range(cr_str)?;
                if cr.start != params.resume_from {
                    return Err(RdxError::RangeValidationFailed {
                        details: format!(
                            "Resume requested from {}, server returned start {}",
                            params.resume_from, cr.start
                        ),
                    });
                }
                if let (Some(expected_total), Some(cr_total)) = (params.total_bytes, cr.total)
                    && expected_total != cr_total
                {
                    return Err(RdxError::RepresentationChanged);
                }
            } else if status.as_u16() == 200 {
                // Server either ignored Range or representation changed under If-Range -> restart from 0
                warn!(
                    download_id = %params.download_id,
                    "Server returned 200 instead of 206 on resume; restarting from byte 0"
                );
                params.resume_from = 0;
                // Update validators and total_bytes from fresh 200 response
                params.expected_etag = headers
                    .get(header::ETAG)
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.to_string());
                params.expected_last_modified = headers
                    .get(header::LAST_MODIFIED)
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.to_string());
                if let Some(len) = headers
                    .get(header::CONTENT_LENGTH)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.parse::<u64>().ok())
                {
                    params.total_bytes = Some(len);
                }
            } else if is_retryable_status(status) {
                return Err(RdxError::ServerError {
                    status: status.as_u16(),
                    message: status.canonical_reason().unwrap_or("Unknown").to_string(),
                    retry_after: parse_retry_after(&headers),
                });
            } else {
                return Err(RdxError::ServerError {
                    status: status.as_u16(),
                    message: status.canonical_reason().unwrap_or("Unknown").to_string(),
                    retry_after: None,
                });
            }
        } else if !status.is_success() {
            let retry_after = if is_retryable_status(status) {
                parse_retry_after(&headers)
            } else {
                None
            };
            return Err(RdxError::ServerError {
                status: status.as_u16(),
                message: status.canonical_reason().unwrap_or("Unknown").to_string(),
                retry_after,
            });
        } else {
            // Fresh 200 response: capture content-length & validators if previously missing
            if params.total_bytes.is_none() {
                params.total_bytes = headers
                    .get(header::CONTENT_LENGTH)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.parse::<u64>().ok());
            }
            if params.expected_etag.is_none() {
                params.expected_etag = headers
                    .get(header::ETAG)
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.to_string());
            }
            if params.expected_last_modified.is_none() {
                params.expected_last_modified = headers
                    .get(header::LAST_MODIFIED)
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.to_string());
            }
        }

        // Open temp file (verify partial length matches resume_from when appending)
        let mut file = if params.resume_from > 0 {
            let meta = tokio::fs::metadata(&params.temp_path).await?;
            if meta.len() < params.resume_from {
                return Err(RdxError::SizeMismatch {
                    expected: params.resume_from,
                    actual: meta.len(),
                });
            }
            let f = tokio::fs::OpenOptions::new()
                .write(true)
                .open(&params.temp_path)
                .await?;
            f.set_len(params.resume_from).await?;
            drop(f);
            tokio::fs::OpenOptions::new()
                .append(true)
                .open(&params.temp_path)
                .await?
        } else {
            if let Some(parent) = params.temp_path.parent() {
                tokio::fs::create_dir_all(parent).await?;
            }
            tokio::fs::File::create(&params.temp_path).await?
        };

        let mut downloaded = params.resume_from;
        let mut speed_calc = SpeedCalculator::new(Duration::from_secs(3));
        let mut last_progress = std::time::Instant::now();
        let progress_interval = Duration::from_millis(200);
        let mut stream = response.bytes_stream();

        loop {
            let next_item = tokio::select! {
                item = stream.next() => item,
                _ = handle.wait_control() => {
                    file.flush().await?;
                    file.sync_data().await?;
                    params.resume_from = downloaded;
                    return Err(handle.check_control().unwrap_err());
                }
            };

            let Some(chunk_result) = next_item else {
                break;
            };

            let chunk = match chunk_result {
                Ok(c) => c,
                Err(e) => {
                    file.flush().await?;
                    file.sync_data().await?;
                    params.resume_from = downloaded;
                    return Err(map_reqwest_error(e));
                }
            };

            // Apply bandwidth throttling before committing next bytes
            if params.global_limiter.is_some() || params.per_download_limiter.is_some() {
                tokio::select! {
                    _ = throttle_bytes(
                        params.global_limiter.as_deref(),
                        params.per_download_limiter.as_deref(),
                        chunk.len() as u64,
                    ) => {}
                    _ = handle.wait_control() => {
                        file.flush().await?;
                        file.sync_data().await?;
                        params.resume_from = downloaded;
                        return Err(handle.check_control().unwrap_err());
                    }
                }
            }

            file.write_all(&chunk).await?;
            let chunk_len = chunk.len() as u64;
            downloaded += chunk_len;
            params.resume_from = downloaded;
            speed_calc.record(chunk_len);

            if last_progress.elapsed() >= progress_interval {
                let speed = speed_calc.speed_bytes_per_sec();
                let eta = params.total_bytes.and_then(|total| {
                    if downloaded < total {
                        speed_calc.estimate_eta(total - downloaded)
                    } else {
                        None
                    }
                });

                let _ = progress_tx.try_send(ProgressSnapshot {
                    download_id: params.download_id,
                    downloaded_bytes: downloaded,
                    total_bytes: params.total_bytes,
                    speed_bytes_per_sec: speed,
                    eta_seconds: eta,
                    state: DownloadState::Downloading,
                    active_connections: 1,
                });

                last_progress = std::time::Instant::now();
            }
        }

        file.flush().await?;
        file.sync_all().await?;
        drop(file);

        // Verify expected length if known (short stream = interrupted connection!)
        if let Some(expected) = params.total_bytes {
            if downloaded < expected {
                debug!(
                    download_id = %params.download_id,
                    downloaded = downloaded,
                    expected = expected,
                    "Single-stream ended early before Content-Length"
                );
                return Err(RdxError::StreamInterrupted);
            }
            if downloaded > expected {
                return Err(RdxError::SizeMismatch {
                    expected,
                    actual: downloaded,
                });
            }
        }

        // Send final 100% progress snapshot before verification
        let _ = progress_tx.try_send(ProgressSnapshot {
            download_id: params.download_id,
            downloaded_bytes: downloaded,
            total_bytes: params.total_bytes,
            speed_bytes_per_sec: speed_calc.speed_bytes_per_sec(),
            eta_seconds: Some(0.0),
            state: DownloadState::Verifying,
            active_connections: 0,
        });

        let (final_bytes, sha256) = finalize_file(
            &params.temp_path,
            &params.destination,
            params.total_bytes,
            params.expected_sha256.as_deref(),
            params.allow_overwrite,
        )
        .await?;

        info!(
            download_id = %params.download_id,
            bytes = final_bytes,
            sha256 = %sha256,
            "Single-stream download completed"
        );

        Ok(DownloadOutcome::Completed(DownloadResult {
            destination: params.destination.clone(),
            total_bytes: final_bytes,
            sha256,
        }))
    }

    fn verify_validators(
        headers: &header::HeaderMap,
        expected_etag: &Option<String>,
        expected_lm: &Option<String>,
    ) -> Result<(), RdxError> {
        if let Some(exp) = expected_etag
            && let Some(actual) = headers.get(header::ETAG).and_then(|v| v.to_str().ok())
            && actual != exp
        {
            return Err(RdxError::RepresentationChanged);
        }
        if let Some(exp) = expected_lm
            && let Some(actual) = headers
                .get(header::LAST_MODIFIED)
                .and_then(|v| v.to_str().ok())
            && actual != exp
        {
            return Err(RdxError::RepresentationChanged);
        }
        Ok(())
    }
}
