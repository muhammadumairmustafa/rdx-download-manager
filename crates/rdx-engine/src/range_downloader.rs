use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use chrono::Utc;
use futures::StreamExt;
use rdx_core::error::RdxError;
use rdx_core::state::DownloadState;
use rdx_core::types::{ChunkInfo, ChunkStatus, DownloadId, ProgressSnapshot, SpeedCalculator};
use reqwest::header;
use tokio::sync::{Mutex, Semaphore, mpsc};
use tracing::{debug, info, warn};
use url::Url;

use crate::client::{HttpClient, is_retryable_status, map_reqwest_error, parse_retry_after};
use crate::probe::parse_content_range;
use crate::range::{partition_chunks, validate_chunks};
use crate::retry::RetryPolicy;
use crate::single_stream::{DownloadHandle, DownloadResult};
use crate::throttle::{BandwidthLimiter, throttle_bytes};
use crate::writer::{DedicatedWriterHandle, PositionalWriter, finalize_file};

/// Parameters for a ranged multi-connection download.
pub struct RangeDownloadParams {
    pub download_id: DownloadId,
    pub url: Url,
    pub destination: PathBuf,
    pub temp_path: PathBuf,
    pub total_bytes: u64,
    pub connection_count: u32,
    pub expected_etag: Option<String>,
    pub expected_last_modified: Option<String>,
    pub expected_sha256: Option<String>,
    pub allow_overwrite: bool,
    /// Existing chunks when resuming; empty when starting fresh.
    pub existing_chunks: Vec<ChunkInfo>,
    pub retry_policy: RetryPolicy,
    pub global_limiter: Option<Arc<BandwidthLimiter>>,
    pub per_download_limiter: Option<Arc<BandwidthLimiter>>,
}

/// Outcome of a ranged download attempt.
#[derive(Debug)]
pub enum RangeOutcome {
    Completed(DownloadResult),
    Paused {
        committed_bytes: u64,
        chunks: Vec<ChunkInfo>,
    },
    Cancelled,
    /// Server does not behave safely for ranged downloads (e.g. ignored Range with 200,
    /// malformed Content-Range, wrong byte count). Caller should fall back to single stream.
    FallbackToSingleStream {
        reason: String,
    },
    /// Remote file changed mid-download (ETag/Last-Modified mismatch).
    RepresentationChanged,
}

/// Checkpoint snapshot emitted periodically and on pause so persistence stays consistent.
#[derive(Debug, Clone)]
pub struct ChunkCheckpoint {
    pub download_id: DownloadId,
    pub downloaded_bytes: u64,
    pub chunks: Vec<ChunkInfo>,
}

/// Bounded concurrent ranged downloader with strict 206/Content-Range/validator verification.
pub struct RangeDownloader {
    client: HttpClient,
}

impl RangeDownloader {
    pub fn new(client: HttpClient) -> Self {
        Self { client }
    }

    pub fn start(
        &self,
        params: RangeDownloadParams,
        progress_tx: mpsc::Sender<ProgressSnapshot>,
        checkpoint_tx: Option<mpsc::Sender<ChunkCheckpoint>>,
    ) -> (
        DownloadHandle,
        tokio::task::JoinHandle<Result<RangeOutcome, RdxError>>,
    ) {
        let handle = DownloadHandle::new();
        let task_handle = handle.clone();
        let client = self.client.clone();

        let task = tokio::spawn(async move {
            Self::execute(client, params, task_handle, progress_tx, checkpoint_tx).await
        });

        (handle, task)
    }

    async fn execute(
        client: HttpClient,
        params: RangeDownloadParams,
        handle: DownloadHandle,
        progress_tx: mpsc::Sender<ProgressSnapshot>,
        checkpoint_tx: Option<mpsc::Sender<ChunkCheckpoint>>,
    ) -> Result<RangeOutcome, RdxError> {
        let total = params.total_bytes;
        if total == 0 {
            return Ok(RangeOutcome::FallbackToSingleStream {
                reason: "Empty file (0 bytes) uses single-stream path".to_string(),
            });
        }

        let is_resume = !params.existing_chunks.is_empty() && params.temp_path.exists();
        let mut chunks = if is_resume {
            if let Err(reason) = validate_chunks(&params.existing_chunks, total) {
                warn!(
                    download_id = %params.download_id,
                    reason = %reason,
                    "Persisted chunk metadata invalid; repartitioning cleanly"
                );
                partition_chunks(total, params.connection_count)
            } else {
                params.existing_chunks.clone()
            }
        } else {
            partition_chunks(total, params.connection_count)
        };

        // Ensure temp file exists with exact pre-allocated size
        let writer = if is_resume && chunks.iter().any(|c| c.committed_bytes > 0) {
            PositionalWriter::open_existing(&params.temp_path, total).await?
        } else {
            // Reset committed_bytes if temp file didn't exist
            for c in &mut chunks {
                c.committed_bytes = 0;
                c.status = ChunkStatus::Pending;
            }
            PositionalWriter::create(&params.temp_path, total).await?
        };

        let (writer_handle, writer_task) = DedicatedWriterHandle::spawn(writer);

        // Per-chunk atomic committed byte counters (never double-counted!)
        let chunk_committed: Vec<Arc<AtomicU64>> = chunks
            .iter()
            .map(|c| Arc::new(AtomicU64::new(c.committed_bytes)))
            .collect();
        let chunk_states = Arc::new(Mutex::new(chunks));
        let active_connections = Arc::new(AtomicU64::new(0));
        let delta_bytes_since_tick = Arc::new(AtomicU64::new(0));

        // Signal if any worker discovers a fallback or representation-change condition
        let fallback_reason: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let repr_changed = Arc::new(AtomicBoolWrapper::new(false));
        let worker_abort = DownloadHandle::new();

        // Forward parent pause/cancel to worker_abort
        let parent_handle_watch = handle.clone();
        let worker_abort_fwd = worker_abort.clone();
        let control_fwd_task = tokio::spawn(async move {
            parent_handle_watch.wait_control().await;
            if parent_handle_watch.is_cancelled() {
                worker_abort_fwd.cancel();
            } else if parent_handle_watch.is_paused() {
                worker_abort_fwd.pause();
            }
        });

        // Progress + checkpoint reporter task (throttled ~5Hz progress, ~1Hz checkpoint)
        let stop_reporter = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let stop_rep_clone = stop_reporter.clone();
        let committed_clone = chunk_committed.clone();
        let active_clone = active_connections.clone();
        let delta_clone = delta_bytes_since_tick.clone();
        let states_clone = chunk_states.clone();
        let progress_tx_rep = progress_tx.clone();
        let checkpoint_tx_rep = checkpoint_tx.clone();
        let dl_id = params.download_id;

        let reporter_task = tokio::spawn(async move {
            let mut speed_calc = SpeedCalculator::new(Duration::from_secs(3));
            let mut tick_count: u64 = 0;
            loop {
                tokio::time::sleep(Duration::from_millis(200)).await;
                if stop_rep_clone.load(Ordering::SeqCst) {
                    break;
                }
                tick_count += 1;

                let delta = delta_clone.swap(0, Ordering::SeqCst);
                speed_calc.record(delta);
                let total_committed: u64 = committed_clone
                    .iter()
                    .map(|c| c.load(Ordering::SeqCst))
                    .sum();
                let speed = speed_calc.speed_bytes_per_sec();
                let eta = if total_committed < total {
                    speed_calc.estimate_eta(total - total_committed)
                } else {
                    Some(0.0)
                };

                let _ = progress_tx_rep.try_send(ProgressSnapshot {
                    download_id: dl_id,
                    downloaded_bytes: total_committed,
                    total_bytes: Some(total),
                    speed_bytes_per_sec: speed,
                    eta_seconds: eta,
                    state: DownloadState::Downloading,
                    active_connections: active_clone.load(Ordering::SeqCst) as u32,
                });

                if tick_count.is_multiple_of(5)
                    && let Some(ref cp_tx) = checkpoint_tx_rep
                {
                    let mut guard = states_clone.lock().await;
                    for (idx, c) in guard.iter_mut().enumerate() {
                        c.committed_bytes = committed_clone[idx].load(Ordering::SeqCst);
                        c.updated_at = Utc::now();
                    }
                    let _ = cp_tx.try_send(ChunkCheckpoint {
                        download_id: dl_id,
                        downloaded_bytes: total_committed,
                        chunks: guard.clone(),
                    });
                }
            }
        });

        // Bounded concurrency semaphore (at most connection_count workers active)
        let max_workers = params.connection_count.clamp(1, 16) as usize;
        let semaphore = Arc::new(Semaphore::new(max_workers));
        let mut worker_tasks = Vec::new();

        let num_chunks = {
            let guard = chunk_states.lock().await;
            guard.len()
        };

        for idx in 0..num_chunks {
            let chunk_snapshot = {
                let guard = chunk_states.lock().await;
                guard[idx].clone()
            };
            if chunk_snapshot.is_complete() {
                continue;
            }

            let permit = tokio::select! {
                p = semaphore.clone().acquire_owned() => p.map_err(|_| RdxError::Other("Semaphore closed".into()))?,
                _ = worker_abort.wait_control() => break,
            };

            let client_w = client.clone();
            let url_w = params.url.clone();
            let etag_w = params.expected_etag.clone();
            let lm_w = params.expected_last_modified.clone();
            let retry_w = params.retry_policy.clone();
            let writer_w = writer_handle.clone();
            let committed_atomic = chunk_committed[idx].clone();
            let states_w = chunk_states.clone();
            let active_w = active_connections.clone();
            let delta_w = delta_bytes_since_tick.clone();
            let global_lim = params.global_limiter.clone();
            let per_dl_lim = params.per_download_limiter.clone();
            let abort_w = worker_abort.clone();
            let fb_reason_w = fallback_reason.clone();
            let repr_w = repr_changed.clone();

            let jh = tokio::spawn(async move {
                let _permit = permit;
                active_w.fetch_add(1, Ordering::SeqCst);
                let res = Self::run_chunk_with_retries(
                    dl_id,
                    client_w,
                    url_w,
                    total,
                    chunk_snapshot,
                    etag_w,
                    lm_w,
                    retry_w,
                    writer_w,
                    committed_atomic,
                    states_w,
                    delta_w,
                    global_lim,
                    per_dl_lim,
                    abort_w.clone(),
                )
                .await;
                active_w.fetch_sub(1, Ordering::SeqCst);

                match &res {
                    Err(RdxError::RepresentationChanged) => {
                        repr_w.set(true);
                        abort_w.cancel();
                    }
                    Err(RdxError::RangeNotSupported)
                    | Err(RdxError::InvalidContentRange { .. })
                    | Err(RdxError::RangeValidationFailed { .. }) => {
                        let mut fb = fb_reason_w.lock().await;
                        if fb.is_none() {
                            *fb = Some(res.as_ref().unwrap_err().to_string());
                        }
                        abort_w.cancel();
                    }
                    Err(RdxError::Paused) | Err(RdxError::Cancelled) => {}
                    Err(_) => {
                        // Fatal non-transient chunk error -> stop sibling workers
                        abort_w.cancel();
                    }
                    Ok(()) => {}
                }

                res
            });

            worker_tasks.push(jh);
        }

        // Wait for all spawned worker tasks to terminate cleanly before closing writer!
        let mut first_error: Option<RdxError> = None;
        for jh in worker_tasks {
            match jh.await {
                Ok(Ok(())) => {}
                Ok(Err(RdxError::Paused)) | Ok(Err(RdxError::Cancelled)) => {}
                Ok(Err(e)) => {
                    if first_error.is_none() {
                        first_error = Some(e);
                    }
                }
                Err(join_err) => {
                    if first_error.is_none() {
                        first_error = Some(RdxError::Other(format!("Worker panicked: {join_err}")));
                    }
                }
            }
        }

        // Stop reporter and control forwarder
        stop_reporter.store(true, Ordering::SeqCst);
        control_fwd_task.abort();
        let _ = reporter_task.await;

        // Flush and close dedicated writer cleanly BEFORE checking results or touching temp file
        writer_handle.close().await?;
        let _ = writer_task.await;

        // Reconcile chunk states with atomic counters
        let final_chunks = {
            let mut guard = chunk_states.lock().await;
            for (idx, c) in guard.iter_mut().enumerate() {
                c.committed_bytes = chunk_committed[idx].load(Ordering::SeqCst);
                if c.is_complete() {
                    c.status = ChunkStatus::Completed;
                } else if handle.is_paused() {
                    c.status = ChunkStatus::Paused;
                }
                c.updated_at = Utc::now();
            }
            guard.clone()
        };
        let total_committed: u64 = final_chunks.iter().map(|c| c.committed_bytes).sum();

        // Check special abort conditions first (parent control > repr change > fallback > error)
        if handle.is_cancelled() {
            return Ok(RangeOutcome::Cancelled);
        }
        if handle.is_paused() {
            return Ok(RangeOutcome::Paused {
                committed_bytes: total_committed,
                chunks: final_chunks,
            });
        }
        if repr_changed.get() {
            return Ok(RangeOutcome::RepresentationChanged);
        }
        if let Some(reason) = fallback_reason.lock().await.clone() {
            return Ok(RangeOutcome::FallbackToSingleStream { reason });
        }
        if let Some(err) = first_error {
            return Err(err);
        }

        // Verify all chunks are strictly complete and total matches exact size
        if total_committed != total || !final_chunks.iter().all(|c| c.is_complete()) {
            return Err(RdxError::SizeMismatch {
                expected: total,
                actual: total_committed,
            });
        }

        let _ = progress_tx.try_send(ProgressSnapshot {
            download_id: dl_id,
            downloaded_bytes: total_committed,
            total_bytes: Some(total),
            speed_bytes_per_sec: 0.0,
            eta_seconds: Some(0.0),
            state: DownloadState::Verifying,
            active_connections: 0,
        });

        let (final_bytes, sha256) = finalize_file(
            &params.temp_path,
            &params.destination,
            Some(total),
            params.expected_sha256.as_deref(),
            params.allow_overwrite,
        )
        .await?;

        info!(
            download_id = %dl_id,
            bytes = final_bytes,
            chunks = final_chunks.len(),
            sha256 = %sha256,
            "Ranged download completed and verified"
        );

        Ok(RangeOutcome::Completed(DownloadResult {
            destination: params.destination,
            total_bytes: final_bytes,
            sha256,
        }))
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_chunk_with_retries(
        download_id: DownloadId,
        client: HttpClient,
        url: Url,
        expected_total: u64,
        mut chunk: ChunkInfo,
        expected_etag: Option<String>,
        expected_lm: Option<String>,
        retry_policy: RetryPolicy,
        writer: DedicatedWriterHandle,
        committed_atomic: Arc<AtomicU64>,
        chunk_states: Arc<Mutex<Vec<ChunkInfo>>>,
        delta_bytes: Arc<AtomicU64>,
        global_limiter: Option<Arc<BandwidthLimiter>>,
        per_dl_limiter: Option<Arc<BandwidthLimiter>>,
        handle: DownloadHandle,
    ) -> Result<(), RdxError> {
        let mut attempt = chunk.retry_count;

        loop {
            handle.check_control()?;

            chunk.committed_bytes = committed_atomic.load(Ordering::SeqCst);
            if chunk.is_complete() {
                return Ok(());
            }

            let res = Self::download_chunk_once(
                download_id,
                &client,
                &url,
                expected_total,
                &chunk,
                &expected_etag,
                &expected_lm,
                &writer,
                &committed_atomic,
                &delta_bytes,
                global_limiter.as_deref(),
                per_dl_limiter.as_deref(),
                &handle,
            )
            .await;

            match res {
                Ok(()) => {
                    let mut guard = chunk_states.lock().await;
                    if let Some(c) = guard.get_mut(chunk.chunk_index as usize) {
                        c.committed_bytes = committed_atomic.load(Ordering::SeqCst);
                        c.status = ChunkStatus::Completed;
                        c.updated_at = Utc::now();
                    }
                    return Ok(());
                }
                Err(RdxError::Paused) => return Err(RdxError::Paused),
                Err(RdxError::Cancelled) => return Err(RdxError::Cancelled),
                Err(err) => {
                    if let Some(delay) = retry_policy.next_delay(attempt, &err) {
                        attempt += 1;
                        {
                            let mut guard = chunk_states.lock().await;
                            if let Some(c) = guard.get_mut(chunk.chunk_index as usize) {
                                c.retry_count = attempt;
                                c.updated_at = Utc::now();
                            }
                        }
                        warn!(
                            download_id = %download_id,
                            chunk = chunk.chunk_index,
                            attempt = attempt,
                            delay_ms = delay.as_millis(),
                            error = %err,
                            "Retrying chunk after transient error"
                        );
                        tokio::select! {
                            _ = tokio::time::sleep(delay) => {}
                            _ = handle.wait_control() => {
                                return Err(handle.check_control().unwrap_err());
                            }
                        }
                    } else {
                        let mut guard = chunk_states.lock().await;
                        if let Some(c) = guard.get_mut(chunk.chunk_index as usize) {
                            c.status = ChunkStatus::Failed;
                            c.updated_at = Utc::now();
                        }
                        return Err(err);
                    }
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn download_chunk_once(
        download_id: DownloadId,
        client: &HttpClient,
        url: &Url,
        expected_total: u64,
        chunk: &ChunkInfo,
        expected_etag: &Option<String>,
        expected_lm: &Option<String>,
        writer: &DedicatedWriterHandle,
        committed_atomic: &Arc<AtomicU64>,
        delta_bytes: &Arc<AtomicU64>,
        global_limiter: Option<&BandwidthLimiter>,
        per_dl_limiter: Option<&BandwidthLimiter>,
        handle: &DownloadHandle,
    ) -> Result<(), RdxError> {
        let already = committed_atomic.load(Ordering::SeqCst);
        let req_start = chunk.range_start + already;
        let req_end = chunk.range_end;
        if req_start > req_end {
            return Ok(());
        }
        let expected_len = req_end - req_start + 1;

        let mut req = client
            .inner()
            .get(url.clone())
            .header(header::RANGE, format!("bytes={req_start}-{req_end}"));

        if let Some(etag) = expected_etag {
            req = req.header(header::IF_RANGE, etag.as_str());
        } else if let Some(lm) = expected_lm {
            req = req.header(header::IF_RANGE, lm.as_str());
        }

        let resp = tokio::select! {
            r = req.send() => r.map_err(map_reqwest_error)?,
            _ = handle.wait_control() => {
                return Err(handle.check_control().unwrap_err());
            }
        };

        let status = resp.status();
        let headers = resp.headers().clone();

        // Check representation validators on ANY 200 or 206 response
        if let Some(exp_etag) = expected_etag
            && let Some(actual) = headers.get(header::ETAG).and_then(|v| v.to_str().ok())
            && actual != exp_etag
        {
            return Err(RdxError::RepresentationChanged);
        }
        if let Some(exp_lm) = expected_lm
            && let Some(actual) = headers
                .get(header::LAST_MODIFIED)
                .and_then(|v| v.to_str().ok())
            && actual != exp_lm
        {
            return Err(RdxError::RepresentationChanged);
        }

        if status.as_u16() == 200 {
            // If we had an ETag/Last-Modified with If-Range, 200 can mean representation changed OR server ignored Range.
            // Either way, we must NOT merge 200 full body into a chunk!
            warn!(
                download_id = %download_id,
                chunk = chunk.chunk_index,
                "Server returned 200 OK instead of 206 Partial Content for range request"
            );
            return Err(RdxError::RangeNotSupported);
        }

        if status.as_u16() != 206 {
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
        }

        // Strict Content-Range validation
        let cr_val = headers
            .get(header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| RdxError::InvalidContentRange {
                details: "206 response missing Content-Range header".to_string(),
            })?;

        let cr = parse_content_range(cr_val)?;
        if cr.start != req_start || cr.end != req_end {
            return Err(RdxError::RangeValidationFailed {
                details: format!(
                    "Requested bytes={req_start}-{req_end}, server returned {}-{}",
                    cr.start, cr.end
                ),
            });
        }
        if let Some(cr_total) = cr.total
            && cr_total != expected_total
        {
            return Err(RdxError::RepresentationChanged);
        }

        if let Some(cl) = headers
            .get(header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok())
            && cl != expected_len
        {
            return Err(RdxError::RangeValidationFailed {
                details: format!(
                    "Chunk Content-Length {cl} does not match expected {expected_len}"
                ),
            });
        }

        let mut received_this_attempt: u64 = 0;
        let mut stream = resp.bytes_stream();

        loop {
            let item = tokio::select! {
                next = stream.next() => next,
                _ = handle.wait_control() => {
                    return Err(handle.check_control().unwrap_err());
                }
            };

            let Some(chunk_res) = item else {
                break;
            };

            let bytes = chunk_res.map_err(map_reqwest_error)?;
            if bytes.is_empty() {
                continue;
            }

            let len = bytes.len() as u64;
            if received_this_attempt + len > expected_len {
                return Err(RdxError::RangeValidationFailed {
                    details: format!(
                        "Server sent more bytes ({}) than expected range length ({})",
                        received_this_attempt + len,
                        expected_len
                    ),
                });
            }

            if global_limiter.is_some() || per_dl_limiter.is_some() {
                tokio::select! {
                    _ = throttle_bytes(global_limiter, per_dl_limiter, len) => {}
                    _ = handle.wait_control() => {
                        return Err(handle.check_control().unwrap_err());
                    }
                }
            }

            let write_offset = req_start + received_this_attempt;
            writer
                .write_at(write_offset, bytes, chunk.range_start, chunk.range_end)
                .await?;

            received_this_attempt += len;
            // Only update committed progress AFTER writer actor confirmed disk write
            committed_atomic.fetch_add(len, Ordering::SeqCst);
            delta_bytes.fetch_add(len, Ordering::SeqCst);
        }

        if received_this_attempt < expected_len {
            debug!(
                download_id = %download_id,
                chunk = chunk.chunk_index,
                received = received_this_attempt,
                expected = expected_len,
                "Chunk stream ended early; marking transient interruption"
            );
            return Err(RdxError::StreamInterrupted);
        }

        Ok(())
    }
}

struct AtomicBoolWrapper(std::sync::atomic::AtomicBool);

impl AtomicBoolWrapper {
    fn new(v: bool) -> Self {
        Self(std::sync::atomic::AtomicBool::new(v))
    }
    fn set(&self, v: bool) {
        self.0.store(v, Ordering::SeqCst);
    }
    fn get(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}
