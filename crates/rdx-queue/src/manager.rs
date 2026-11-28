use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::Utc;
use rdx_core::config::AppConfig;
use rdx_core::error::RdxError;
use rdx_core::events::RdxEvent;
use rdx_core::state::DownloadState;
use rdx_core::types::{
    CollisionPolicy, CreateDownloadRequest, Download, DownloadCategory, DownloadId, redact_url,
};
use rdx_engine::HttpClient;
use rdx_engine::filename;
use rdx_engine::probe::{ProbeService, resolve_destination};
use rdx_engine::range_downloader::{
    ChunkCheckpoint, RangeDownloadParams, RangeDownloader, RangeOutcome,
};
use rdx_engine::retry::RetryPolicy;
use rdx_engine::single_stream::{
    DownloadHandle, DownloadOutcome, SingleStreamDownloader, SingleStreamParams,
};
use rdx_engine::throttle::BandwidthLimiter;
use rdx_storage::{Database, DownloadRepository, SettingsRepository};
use tokio::sync::{Mutex, RwLock, mpsc};
use tracing::{info, warn};
use uuid::Uuid;

/// Minimum file size (256 KB) before using multi-connection ranged downloads.
const MIN_RANGED_BYTES: u64 = 256 * 1024;

struct ActiveExecution {
    handle: DownloadHandle,
    per_download_limiter: Arc<BandwidthLimiter>,
    join_handle: tokio::task::JoinHandle<()>,
}

/// Queue manager — orchestrates download lifecycle, persistence, speed limits, and concurrency.
#[derive(Clone)]
pub struct QueueManager {
    inner: Arc<QueueInner>,
}

struct QueueInner {
    repo: DownloadRepository,
    settings_repo: SettingsRepository,
    http_client: HttpClient,
    config: RwLock<AppConfig>,
    global_limiter: Arc<BandwidthLimiter>,
    active: Mutex<HashMap<DownloadId, ActiveExecution>>,
    event_tx: mpsc::Sender<RdxEvent>,
    /// Tracks per-download collision policy override for the current session.
    collision_overrides: Mutex<HashMap<DownloadId, CollisionPolicy>>,
}

impl QueueManager {
    /// Initialize QueueManager backed by SQLite, recovering any interrupted jobs.
    pub async fn new(db: Database, event_tx: mpsc::Sender<RdxEvent>) -> Result<Self, RdxError> {
        let pool = db.pool().clone();
        let repo = DownloadRepository::new(pool.clone());
        let settings_repo = SettingsRepository::new(pool);

        let config = settings_repo.load().await?;
        let global_limiter = BandwidthLimiter::new(config.global_speed_limit);
        let http_client = HttpClient::for_download()?;

        let manager = Self {
            inner: Arc::new(QueueInner {
                repo,
                settings_repo,
                http_client,
                config: RwLock::new(config),
                global_limiter,
                active: Mutex::new(HashMap::new()),
                event_tx,
                collision_overrides: Mutex::new(HashMap::new()),
            }),
        };

        manager.recover_on_startup().await?;
        Ok(manager)
    }

    async fn recover_on_startup(&self) -> Result<(), RdxError> {
        let recovered = self.inner.repo.recover_on_startup().await?;
        info!(count = recovered.len(), "Startup recovery scan finished");
        self.emit_queue_changed().await;
        self.schedule_next().await;
        Ok(())
    }

    /// Create and enqueue a new download.
    pub async fn create_download(&self, req: CreateDownloadRequest) -> Result<Download, RdxError> {
        let url = ProbeService::validate_url(&req.url)?;
        let cfg = self.inner.config.read().await.clone();

        let dest_dir = req
            .destination_dir
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(&cfg.download_dir));

        tokio::fs::create_dir_all(&dest_dir).await?;

        let raw_name = req
            .filename
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map(String::from)
            .or_else(|| filename::from_url(&url))
            .unwrap_or_else(|| "download".to_string());
        let safe_name = filename::sanitize(&raw_name)?;

        let id = Uuid::new_v4();
        let policy = req.collision_policy.unwrap_or(cfg.collision_policy);
        let dest_path = resolve_destination(&dest_dir, &safe_name, policy)?;
        let temp_path = dest_dir.join(format!(".{id}.rdxpart"));

        let conn_count = req
            .connection_count
            .unwrap_or(cfg.default_connection_count)
            .clamp(1, 16);
        let queue_pos = self.inner.repo.next_queue_position().await?;
        let now = Utc::now();

        let dl = Download {
            id,
            url: url.clone(),
            display_name: dest_path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(&safe_name)
                .to_string(),
            destination_path: dest_path.display().to_string(),
            temporary_path: temp_path.display().to_string(),
            state: DownloadState::Queued,
            total_bytes: None,
            downloaded_bytes: 0,
            content_type: None,
            etag: None,
            last_modified: None,
            supports_ranges: None,
            connection_count: conn_count,
            speed_limit_bytes_per_sec: req.speed_limit_bytes_per_sec,
            category: DownloadCategory::from_content_type(None, Some(&safe_name)),
            queue_position: queue_pos,
            expected_sha256: req.expected_sha256,
            computed_sha256: None,
            retry_count: 0,
            fallback_reason: None,
            error_code: None,
            error_message: None,
            created_at: now,
            updated_at: now,
            started_at: None,
            completed_at: None,
            chunks: vec![],
        };

        self.inner.repo.insert(&dl).await?;
        if let Some(p) = req.collision_policy {
            self.inner.collision_overrides.lock().await.insert(id, p);
        }

        let _ = self
            .inner
            .event_tx
            .send(RdxEvent::DownloadCreated {
                download_id: id,
                url: redact_url(&url),
                display_name: dl.display_name.clone(),
            })
            .await;

        self.emit_queue_changed().await;
        self.schedule_next().await;

        Ok(dl)
    }

    /// List all downloads.
    pub async fn get_downloads(&self) -> Result<Vec<Download>, RdxError> {
        self.inner.repo.list_all().await
    }

    /// Get detailed info for one download.
    pub async fn get_download_details(&self, id: DownloadId) -> Result<Option<Download>, RdxError> {
        self.inner.repo.get(id).await
    }

    /// Pause a queued or active download.
    pub async fn pause_download(&self, id: DownloadId) -> Result<(), RdxError> {
        let dl = self
            .inner
            .repo
            .get(id)
            .await?
            .ok_or_else(|| RdxError::Other(format!("Download {id} not found")))?;

        if !dl.state.can_pause() {
            return Err(RdxError::InvalidStateTransition {
                from: dl.state,
                to: DownloadState::Paused,
            });
        }

        // If currently running, signal pause and wait for task to flush/checkpoint cleanly
        let active_exec = self.inner.active.lock().await.remove(&id);
        if let Some(exec) = active_exec {
            exec.handle.pause();
            let _ = exec.join_handle.await;
        } else {
            self.transition_state(id, dl.state, DownloadState::Paused, None, None)
                .await?;
        }

        self.emit_queue_changed().await;
        self.schedule_next().await;
        Ok(())
    }

    /// Resume a paused download (enqueues it and schedules immediately if slot available).
    pub async fn resume_download(&self, id: DownloadId) -> Result<(), RdxError> {
        let dl = self
            .inner
            .repo
            .get(id)
            .await?
            .ok_or_else(|| RdxError::Other(format!("Download {id} not found")))?;

        if !dl.state.can_resume() {
            return Err(RdxError::InvalidStateTransition {
                from: dl.state,
                to: DownloadState::Queued,
            });
        }

        self.transition_state(id, dl.state, DownloadState::Queued, None, None)
            .await?;
        self.emit_queue_changed().await;
        self.schedule_next().await;
        Ok(())
    }

    /// Cancel a download, waiting for active tasks to stop before touching the partial file.
    pub async fn cancel_download(
        &self,
        id: DownloadId,
        delete_partial: bool,
    ) -> Result<(), RdxError> {
        let dl = self
            .inner
            .repo
            .get(id)
            .await?
            .ok_or_else(|| RdxError::Other(format!("Download {id} not found")))?;

        if !dl.state.can_cancel() {
            return Err(RdxError::InvalidStateTransition {
                from: dl.state,
                to: DownloadState::Cancelling,
            });
        }

        self.transition_state(id, dl.state, DownloadState::Cancelling, None, None)
            .await?;

        let active_exec = self.inner.active.lock().await.remove(&id);
        if let Some(exec) = active_exec {
            exec.handle.cancel();
            let _ = exec.join_handle.await;
        }

        if delete_partial {
            let temp = Path::new(&dl.temporary_path);
            if temp.exists()
                && let Err(e) = tokio::fs::remove_file(temp).await
            {
                warn!(download_id = %id, error = %e, "Failed to delete partial file");
            }
            self.inner.repo.checkpoint_progress(id, 0, &[]).await?;
        }

        self.transition_state(
            id,
            DownloadState::Cancelling,
            DownloadState::Cancelled,
            None,
            None,
        )
        .await?;

        self.emit_queue_changed().await;
        self.schedule_next().await;
        Ok(())
    }

    /// Retry a failed or cancelled download.
    pub async fn retry_download(&self, id: DownloadId) -> Result<(), RdxError> {
        let dl = self
            .inner
            .repo
            .get(id)
            .await?
            .ok_or_else(|| RdxError::Other(format!("Download {id} not found")))?;

        if !dl.state.can_retry() {
            return Err(RdxError::InvalidStateTransition {
                from: dl.state,
                to: DownloadState::Queued,
            });
        }

        self.transition_state(id, dl.state, DownloadState::Queued, None, None)
            .await?;
        self.emit_queue_changed().await;
        self.schedule_next().await;
        Ok(())
    }

    /// Remove a download record from history/queue. Optionally deletes completed/partial file.
    pub async fn remove_download(&self, id: DownloadId, delete_file: bool) -> Result<(), RdxError> {
        let dl = self.inner.repo.get(id).await?;
        if let Some(exec) = self.inner.active.lock().await.remove(&id) {
            exec.handle.cancel();
            let _ = exec.join_handle.await;
        }

        if let Some(dl) = dl
            && delete_file
        {
            let dest = Path::new(&dl.destination_path);
            if dest.exists() {
                let _ = tokio::fs::remove_file(dest).await;
            }
            let temp = Path::new(&dl.temporary_path);
            if temp.exists() {
                let _ = tokio::fs::remove_file(temp).await;
            }
        }

        self.inner.repo.delete(id).await?;
        self.emit_queue_changed().await;
        self.schedule_next().await;
        Ok(())
    }

    /// Reorder queued items.
    pub async fn reorder_queue(&self, ordered_ids: Vec<DownloadId>) -> Result<(), RdxError> {
        self.inner.repo.reorder_queue(&ordered_ids).await?;
        self.emit_queue_changed().await;
        Ok(())
    }

    /// Update global speed limit dynamically.
    pub async fn set_global_speed_limit(&self, limit: Option<u64>) -> Result<(), RdxError> {
        let mut cfg = self.inner.config.write().await;
        cfg.global_speed_limit = limit;
        cfg.validate();
        let validated_limit = cfg.global_speed_limit;
        self.inner.settings_repo.save(&cfg).await?;
        drop(cfg);

        self.inner.global_limiter.set_rate(validated_limit).await;
        Ok(())
    }

    /// Update per-download speed limit dynamically.
    pub async fn set_download_speed_limit(
        &self,
        id: DownloadId,
        limit: Option<u64>,
    ) -> Result<(), RdxError> {
        self.inner.repo.update_speed_limit(id, limit).await?;
        if let Some(exec) = self.inner.active.lock().await.get(&id) {
            exec.per_download_limiter.set_rate(limit).await;
        }
        Ok(())
    }

    /// Get current configuration.
    pub async fn get_config(&self) -> AppConfig {
        self.inner.config.read().await.clone()
    }

    /// Update application configuration and reschedule queue if concurrency increased.
    pub async fn update_config(&self, mut config: AppConfig) -> Result<AppConfig, RdxError> {
        config.validate();
        self.inner.settings_repo.save(&config).await?;
        self.inner
            .global_limiter
            .set_rate(config.global_speed_limit)
            .await;

        {
            let mut guard = self.inner.config.write().await;
            *guard = config.clone();
        }

        self.schedule_next().await;
        Ok(config)
    }

    /// Schedule queued downloads up to `max_active_downloads`.
    pub fn schedule_next(
        &self,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + '_>> {
        Box::pin(async move {
            let max_active = self.inner.config.read().await.max_active_downloads as usize;
            let all = match self.inner.repo.list_all().await {
                Ok(d) => d,
                Err(e) => {
                    warn!(error = %e, "Failed to list downloads for scheduling");
                    return;
                }
            };

            let mut active_guard = self.inner.active.lock().await;
            for dl in all {
                if active_guard.len() >= max_active {
                    break;
                }
                if dl.state != DownloadState::Queued || active_guard.contains_key(&dl.id) {
                    continue;
                }

                let handle = DownloadHandle::new();
                let per_dl_limiter = BandwidthLimiter::new(dl.speed_limit_bytes_per_sec);
                let manager_c = self.clone();
                let dl_id = dl.id;
                let handle_c = handle.clone();
                let limiter_c = per_dl_limiter.clone();

                let jh = tokio::spawn(async move {
                    manager_c.execute_download(dl, handle_c, limiter_c).await;
                });

                active_guard.insert(
                    dl_id,
                    ActiveExecution {
                        handle,
                        per_download_limiter: per_dl_limiter,
                        join_handle: jh,
                    },
                );
            }
        })
    }

    async fn execute_download(
        &self,
        mut dl: Download,
        control: DownloadHandle,
        per_dl_limiter: Arc<BandwidthLimiter>,
    ) {
        let id = dl.id;
        let cfg = self.inner.config.read().await.clone();

        // 1. Transition Queued -> Probing
        if let Err(e) = self
            .transition_state(id, dl.state, DownloadState::Probing, None, None)
            .await
        {
            warn!(download_id = %id, error = %e, "Cannot start probing");
            self.inner.active.lock().await.remove(&id);
            return;
        }
        dl.state = DownloadState::Probing;

        // 2. Probe server (and revalidate representation if resuming)
        let probe_svc = ProbeService::new(self.inner.http_client.clone());
        let probe_res = tokio::select! {
            r = probe_svc.probe(&dl.url) => r,
            _ = control.wait_control() => {
                self.handle_pre_transfer_control(id, dl.state, &control).await;
                self.inner.active.lock().await.remove(&id);
                return;
            }
        };

        let probe = match probe_res {
            Ok(p) => p,
            Err(err) => {
                let _ = self
                    .transition_state(
                        id,
                        dl.state,
                        DownloadState::Failed,
                        Some(err.error_code()),
                        Some(&err.user_message()),
                    )
                    .await;
                let _ = self
                    .inner
                    .event_tx
                    .send(RdxEvent::DownloadFailed {
                        download_id: id,
                        error_code: err.error_code().to_string(),
                        error_message: err.user_message(),
                        is_transient: err.is_transient(),
                    })
                    .await;
                self.inner.active.lock().await.remove(&id);
                self.emit_queue_changed().await;
                self.schedule_next().await;
                return;
            }
        };

        // Check representation change on resume!
        let mut repr_changed_on_resume = false;
        if dl.downloaded_bytes > 0 {
            if let (Some(old_etag), Some(new_etag)) = (&dl.etag, &probe.etag)
                && old_etag != new_etag
            {
                repr_changed_on_resume = true;
            }
            if let (Some(old_len), Some(new_len)) = (dl.total_bytes, probe.content_length)
                && old_len != new_len
            {
                repr_changed_on_resume = true;
            }
        }

        if repr_changed_on_resume {
            warn!(
                download_id = %id,
                "Remote file changed while paused; discarding partial data and restarting"
            );
            let _ = tokio::fs::remove_file(&dl.temporary_path).await;
            dl.downloaded_bytes = 0;
            dl.chunks.clear();
            let _ = self.inner.repo.replace_chunks(id, &[]).await;
            let _ = self.inner.repo.checkpoint_progress(id, 0, &[]).await;
            let _ = self
                .inner
                .repo
                .set_fallback_reason(
                    id,
                    Some("Remote file changed on server; restarted cleanly from byte 0"),
                )
                .await;
        }

        // Update destination if this is a fresh download (no prior downloaded bytes)
        let policy = self
            .inner
            .collision_overrides
            .lock()
            .await
            .get(&id)
            .copied()
            .unwrap_or(cfg.collision_policy);

        let dest_dir = Path::new(&dl.destination_path)
            .parent()
            .unwrap_or_else(|| Path::new(&cfg.download_dir))
            .to_path_buf();

        let dest_path = if dl.downloaded_bytes == 0 {
            let name = probe
                .suggested_filename
                .as_deref()
                .unwrap_or(&dl.display_name);
            match resolve_destination(&dest_dir, name, policy) {
                Ok(p) => p,
                Err(err) => {
                    let _ = self
                        .transition_state(
                            id,
                            dl.state,
                            DownloadState::Failed,
                            Some(err.error_code()),
                            Some(&err.user_message()),
                        )
                        .await;
                    self.inner.active.lock().await.remove(&id);
                    self.emit_queue_changed().await;
                    self.schedule_next().await;
                    return;
                }
            }
        } else {
            PathBuf::from(&dl.destination_path)
        };

        let display_name = dest_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&dl.display_name)
            .to_string();
        let category =
            DownloadCategory::from_content_type(probe.content_type.as_deref(), Some(&display_name));

        let _ = self
            .inner
            .repo
            .update_probe_metadata(
                id,
                &probe,
                &display_name,
                &dest_path.display().to_string(),
                category,
            )
            .await;

        dl.url = probe.final_url.clone();
        dl.display_name = display_name;
        dl.destination_path = dest_path.display().to_string();
        dl.total_bytes = probe.content_length;
        dl.etag = probe.etag.clone();
        dl.last_modified = probe.last_modified.clone();
        dl.supports_ranges = Some(probe.supports_ranges);

        // 3. Transition Probing -> Downloading
        if self
            .transition_state(id, dl.state, DownloadState::Downloading, None, None)
            .await
            .is_err()
        {
            self.inner.active.lock().await.remove(&id);
            return;
        }
        dl.state = DownloadState::Downloading;

        let allow_overwrite = policy == CollisionPolicy::Overwrite;
        let use_ranged = probe.supports_ranges
            && dl.connection_count > 1
            && probe.content_length.unwrap_or(0) >= MIN_RANGED_BYTES;

        // Progress forwarding channel
        let (prog_tx, mut prog_rx) = mpsc::channel(32);
        let event_tx_prog = self.inner.event_tx.clone();
        let prog_fwd = tokio::spawn(async move {
            while let Some(snapshot) = prog_rx.recv().await {
                let _ = event_tx_prog
                    .send(RdxEvent::DownloadProgress { snapshot })
                    .await;
            }
        });

        let (cp_tx, mut cp_rx) = mpsc::channel::<ChunkCheckpoint>(16);
        let repo_cp = self.inner.repo.clone();
        let cp_task = tokio::spawn(async move {
            while let Some(cp) = cp_rx.recv().await {
                let _ = repo_cp
                    .checkpoint_progress(cp.download_id, cp.downloaded_bytes, &cp.chunks)
                    .await;
            }
        });

        let mut run_single_stream = !use_ranged;

        if use_ranged {
            let total = probe.content_length.unwrap();
            let (engine_handle, engine_task) = RangeDownloader::new(self.inner.http_client.clone())
                .start(
                    RangeDownloadParams {
                        download_id: id,
                        url: dl.url.clone(),
                        destination: PathBuf::from(&dl.destination_path),
                        temp_path: PathBuf::from(&dl.temporary_path),
                        total_bytes: total,
                        connection_count: dl.connection_count,
                        expected_etag: dl.etag.clone(),
                        expected_last_modified: dl.last_modified.clone(),
                        expected_sha256: dl.expected_sha256.clone(),
                        allow_overwrite,
                        existing_chunks: dl.chunks.clone(),
                        retry_policy: RetryPolicy::default(),
                        global_limiter: Some(self.inner.global_limiter.clone()),
                        per_download_limiter: Some(per_dl_limiter.clone()),
                    },
                    prog_tx.clone(),
                    Some(cp_tx.clone()),
                );

            // Forward control handle signals
            let ctrl_watch = control.clone();
            let eh_fwd = engine_handle.clone();
            let fwd_task = tokio::spawn(async move {
                ctrl_watch.wait_control().await;
                if ctrl_watch.is_cancelled() {
                    eh_fwd.cancel();
                } else if ctrl_watch.is_paused() {
                    eh_fwd.pause();
                }
            });

            let outcome = engine_task.await;
            fwd_task.abort();

            match outcome {
                Ok(Ok(RangeOutcome::Completed(res))) => {
                    self.finish_completed(id, res.total_bytes, &res.sha256, &res.destination)
                        .await;
                }
                Ok(Ok(RangeOutcome::Paused {
                    committed_bytes,
                    chunks,
                })) => {
                    let _ = self
                        .inner
                        .repo
                        .checkpoint_progress(id, committed_bytes, &chunks)
                        .await;
                    let _ = self
                        .transition_state(
                            id,
                            DownloadState::Downloading,
                            DownloadState::Paused,
                            None,
                            None,
                        )
                        .await;
                }
                Ok(Ok(RangeOutcome::Cancelled)) => {
                    // Handled by cancel_download caller or clean transition
                }
                Ok(Ok(RangeOutcome::FallbackToSingleStream { reason })) => {
                    warn!(download_id = %id, reason = %reason, "Falling back to single-stream download");
                    let _ = self.inner.repo.set_fallback_reason(id, Some(&reason)).await;
                    let _ = tokio::fs::remove_file(&dl.temporary_path).await;
                    let _ = self.inner.repo.replace_chunks(id, &[]).await;
                    dl.downloaded_bytes = 0;
                    run_single_stream = true;
                }
                Ok(Ok(RangeOutcome::RepresentationChanged)) => {
                    warn!(download_id = %id, "Remote representation changed during ranged download; restarting in single-stream");
                    let _ = self
                        .inner
                        .repo
                        .set_fallback_reason(
                            id,
                            Some("Remote file changed during transfer; restarted"),
                        )
                        .await;
                    let _ = tokio::fs::remove_file(&dl.temporary_path).await;
                    let _ = self.inner.repo.replace_chunks(id, &[]).await;
                    dl.downloaded_bytes = 0;
                    run_single_stream = true;
                }
                Ok(Err(err)) => {
                    self.finish_failed(id, dl.state, &err).await;
                }
                Err(join_err) => {
                    self.finish_failed(
                        id,
                        dl.state,
                        &RdxError::Other(format!("Download task panicked: {join_err}")),
                    )
                    .await;
                }
            }
        }

        if run_single_stream && !control.is_cancelled() && !control.is_paused() {
            let (state_tx, mut state_rx) = mpsc::channel(8);
            let mgr_state = self.clone();
            let state_task = tokio::spawn(async move {
                let mut cur = DownloadState::Downloading;
                while let Some(next) = state_rx.recv().await {
                    if mgr_state
                        .transition_state(id, cur, next, None, None)
                        .await
                        .is_ok()
                    {
                        cur = next;
                    }
                }
            });

            let (engine_handle, engine_task) =
                SingleStreamDownloader::new(self.inner.http_client.clone()).start(
                    SingleStreamParams {
                        download_id: id,
                        url: dl.url.clone(),
                        destination: PathBuf::from(&dl.destination_path),
                        temp_path: PathBuf::from(&dl.temporary_path),
                        total_bytes: dl.total_bytes,
                        expected_etag: dl.etag.clone(),
                        expected_last_modified: dl.last_modified.clone(),
                        expected_sha256: dl.expected_sha256.clone(),
                        allow_overwrite,
                        resume_from: dl.downloaded_bytes,
                        retry_policy: RetryPolicy::default(),
                        global_limiter: Some(self.inner.global_limiter.clone()),
                        per_download_limiter: Some(per_dl_limiter),
                    },
                    prog_tx.clone(),
                    Some(state_tx),
                );

            let ctrl_watch = control.clone();
            let eh_fwd = engine_handle.clone();
            let fwd_task = tokio::spawn(async move {
                ctrl_watch.wait_control().await;
                if ctrl_watch.is_cancelled() {
                    eh_fwd.cancel();
                } else if ctrl_watch.is_paused() {
                    eh_fwd.pause();
                }
            });

            let outcome = engine_task.await;
            fwd_task.abort();
            let _ = state_task.await;

            match outcome {
                Ok(Ok(DownloadOutcome::Completed(res))) => {
                    self.finish_completed(id, res.total_bytes, &res.sha256, &res.destination)
                        .await;
                }
                Ok(Ok(DownloadOutcome::Paused { committed_bytes })) => {
                    let _ = self
                        .inner
                        .repo
                        .checkpoint_progress(id, committed_bytes, &[])
                        .await;
                    let cur_state = self
                        .inner
                        .repo
                        .get(id)
                        .await
                        .ok()
                        .flatten()
                        .map(|d| d.state)
                        .unwrap_or(DownloadState::Downloading);
                    let _ = self
                        .transition_state(id, cur_state, DownloadState::Paused, None, None)
                        .await;
                }
                Ok(Ok(DownloadOutcome::Cancelled)) => {}
                Ok(Err(err)) => {
                    let cur_state = self
                        .inner
                        .repo
                        .get(id)
                        .await
                        .ok()
                        .flatten()
                        .map(|d| d.state)
                        .unwrap_or(DownloadState::Downloading);
                    self.finish_failed(id, cur_state, &err).await;
                }
                Err(join_err) => {
                    self.finish_failed(
                        id,
                        DownloadState::Downloading,
                        &RdxError::Other(format!("Download task panicked: {join_err}")),
                    )
                    .await;
                }
            }
        }

        drop(prog_tx);
        drop(cp_tx);
        let _ = prog_fwd.await;
        let _ = cp_task.await;

        self.inner.active.lock().await.remove(&id);
        self.emit_queue_changed().await;
        self.schedule_next().await;
    }

    async fn handle_pre_transfer_control(
        &self,
        id: DownloadId,
        current: DownloadState,
        control: &DownloadHandle,
    ) {
        if control.is_paused() {
            let _ = self
                .transition_state(id, current, DownloadState::Paused, None, None)
                .await;
        }
    }

    async fn finish_completed(
        &self,
        id: DownloadId,
        total_bytes: u64,
        sha256: &str,
        destination: &Path,
    ) {
        let dest_str = destination.display().to_string();
        if let Err(e) = self
            .inner
            .repo
            .mark_completed(id, total_bytes, sha256, &dest_str)
            .await
        {
            warn!(download_id = %id, error = %e, "Failed to persist completed state");
        }
        let _ = self
            .inner
            .event_tx
            .send(RdxEvent::DownloadStateChanged {
                download_id: id,
                previous_state: DownloadState::Downloading,
                new_state: DownloadState::Completed,
            })
            .await;
        let _ = self
            .inner
            .event_tx
            .send(RdxEvent::DownloadCompleted {
                download_id: id,
                destination: dest_str,
                total_bytes,
            })
            .await;
    }

    async fn finish_failed(&self, id: DownloadId, current: DownloadState, err: &RdxError) {
        let _ = self
            .transition_state(
                id,
                current,
                DownloadState::Failed,
                Some(err.error_code()),
                Some(&err.user_message()),
            )
            .await;
        let _ = self
            .inner
            .event_tx
            .send(RdxEvent::DownloadFailed {
                download_id: id,
                error_code: err.error_code().to_string(),
                error_message: err.user_message(),
                is_transient: err.is_transient(),
            })
            .await;
    }

    async fn transition_state(
        &self,
        id: DownloadId,
        from: DownloadState,
        to: DownloadState,
        error_code: Option<&str>,
        error_message: Option<&str>,
    ) -> Result<(), RdxError> {
        from.validate_transition(to)?;
        self.inner
            .repo
            .update_state(id, to, error_code, error_message)
            .await?;
        let _ = self
            .inner
            .event_tx
            .send(RdxEvent::DownloadStateChanged {
                download_id: id,
                previous_state: from,
                new_state: to,
            })
            .await;
        Ok(())
    }

    async fn emit_queue_changed(&self) {
        if let Ok(all) = self.inner.repo.list_all().await {
            let active_count = all.iter().filter(|d| d.state.is_active()).count() as u32;
            let queued_count = all
                .iter()
                .filter(|d| d.state == DownloadState::Queued)
                .count() as u32;
            let completed_count = all
                .iter()
                .filter(|d| d.state == DownloadState::Completed)
                .count() as u32;

            let _ = self
                .inner
                .event_tx
                .send(RdxEvent::QueueChanged {
                    active_count,
                    queued_count,
                    completed_count,
                })
                .await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn start_simple_range_server(payload: Arc<Vec<u8>>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else {
                    break;
                };
                let data = payload.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let Ok(n) = sock.read(&mut buf).await else {
                        return;
                    };
                    if n == 0 {
                        return;
                    }
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let method = req.split_whitespace().next().unwrap_or("GET");
                    let mut range = None;
                    for line in req.lines() {
                        if let Some((k, v)) = line.split_once(':')
                            && k.eq_ignore_ascii_case("range")
                            && let Some((s, e)) = v
                                .trim()
                                .strip_prefix("bytes=")
                                .and_then(|r| r.split_once('-'))
                            && let Ok(sv) = s.trim().parse::<usize>()
                        {
                            let ev = e.trim().parse::<usize>().ok();
                            range = Some((sv, ev));
                        }
                    }
                    let total = data.len();
                    if method == "HEAD" {
                        let hdr = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nETag: \"q1\"\r\nConnection: close\r\n\r\n"
                        );
                        let _ = sock.write_all(hdr.as_bytes()).await;
                    } else if let Some((s, e_opt)) = range {
                        let e = e_opt.unwrap_or(total - 1).min(total - 1);
                        let slice = &data[s..=e];
                        let hdr = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {s}-{e}/{total}\r\nETag: \"q1\"\r\nConnection: close\r\n\r\n",
                            slice.len()
                        );
                        let _ = sock.write_all(hdr.as_bytes()).await;
                        let _ = sock.write_all(slice).await;
                    } else {
                        let hdr = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {total}\r\nAccept-Ranges: bytes\r\nETag: \"q1\"\r\nConnection: close\r\n\r\n"
                        );
                        let _ = sock.write_all(hdr.as_bytes()).await;
                        let _ = sock.write_all(&data).await;
                    }
                });
            }
        });
        format!("http://{addr}/bundle.bin")
    }

    #[tokio::test]
    async fn test_queue_end_to_end_download_and_history() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("queue.db");
        let db = Database::connect(&format!("sqlite://{}", db_path.display()))
            .await
            .unwrap();
        let (tx, mut rx) = mpsc::channel(64);

        let mgr = QueueManager::new(db, tx).await.unwrap();
        let payload = Arc::new(vec![0x5A; 300 * 1024]);
        let url = start_simple_range_server(payload.clone()).await;

        let dl = mgr
            .create_download(CreateDownloadRequest {
                url,
                destination_dir: Some(dir.path().display().to_string()),
                filename: Some("bundle.bin".to_string()),
                connection_count: Some(4),
                speed_limit_bytes_per_sec: None,
                expected_sha256: None,
                collision_policy: Some(CollisionPolicy::Rename),
            })
            .await
            .unwrap();

        // Wait for DownloadCompleted event
        let deadline = tokio::time::timeout(Duration::from_secs(10), async {
            while let Some(ev) = rx.recv().await {
                if let RdxEvent::DownloadCompleted { download_id, .. } = ev
                    && download_id == dl.id
                {
                    return;
                }
            }
        })
        .await;
        assert!(deadline.is_ok(), "Timed out waiting for DownloadCompleted");

        let final_dl = mgr.get_download_details(dl.id).await.unwrap().unwrap();
        assert_eq!(final_dl.state, DownloadState::Completed);
        assert_eq!(final_dl.downloaded_bytes, payload.len() as u64);
        assert!(final_dl.computed_sha256.is_some());
        assert_eq!(
            tokio::fs::read(&final_dl.destination_path).await.unwrap(),
            *payload
        );
    }
}
