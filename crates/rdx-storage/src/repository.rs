use chrono::{DateTime, Utc};
use rdx_core::config::AppConfig;
use rdx_core::error::RdxError;
use rdx_core::state::DownloadState;
use rdx_core::types::{
    ChunkInfo, ChunkStatus, Download, DownloadCategory, DownloadId, ProbeResult,
};
use sqlx::{Row, SqlitePool};
use std::path::Path;
use tracing::{info, warn};
use url::Url;
use uuid::Uuid;

/// Repository for download records and chunk metadata.
#[derive(Clone)]
pub struct DownloadRepository {
    pool: SqlitePool,
}

impl DownloadRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    /// Insert a new download record (and any initial chunks) in a transaction.
    pub async fn insert(&self, dl: &Download) -> Result<(), RdxError> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        sqlx::query(
            r#"
            INSERT INTO downloads (
                id, url, display_name, destination_path, temporary_path,
                status, total_bytes, downloaded_bytes, content_type,
                etag, last_modified, supports_ranges, connection_count,
                speed_limit_bytes_per_sec, category, queue_position,
                expected_sha256, computed_sha256, retry_count, fallback_reason,
                error_code, error_message, created_at, updated_at,
                started_at, completed_at
            ) VALUES (
                ?, ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?
            )
            "#,
        )
        .bind(dl.id.to_string())
        .bind(dl.url.as_str())
        .bind(&dl.display_name)
        .bind(&dl.destination_path)
        .bind(&dl.temporary_path)
        .bind(dl.state.as_str())
        .bind(dl.total_bytes.map(|v| v as i64))
        .bind(dl.downloaded_bytes as i64)
        .bind(&dl.content_type)
        .bind(&dl.etag)
        .bind(&dl.last_modified)
        .bind(dl.supports_ranges.map(|b| if b { 1i64 } else { 0i64 }))
        .bind(dl.connection_count as i64)
        .bind(dl.speed_limit_bytes_per_sec.map(|v| v as i64))
        .bind(dl.category.as_str())
        .bind(dl.queue_position)
        .bind(&dl.expected_sha256)
        .bind(&dl.computed_sha256)
        .bind(dl.retry_count as i64)
        .bind(&dl.fallback_reason)
        .bind(&dl.error_code)
        .bind(&dl.error_message)
        .bind(dl.created_at.to_rfc3339())
        .bind(dl.updated_at.to_rfc3339())
        .bind(dl.started_at.map(|t| t.to_rfc3339()))
        .bind(dl.completed_at.map(|t| t.to_rfc3339()))
        .execute(&mut *tx)
        .await
        .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        Self::upsert_chunks_tx(&mut tx, dl.id, &dl.chunks).await?;

        tx.commit()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        Ok(())
    }

    /// Get the next available queue position (max + 1).
    pub async fn next_queue_position(&self) -> Result<i64, RdxError> {
        let row =
            sqlx::query("SELECT COALESCE(MAX(queue_position), -1) + 1 AS next_pos FROM downloads")
                .fetch_one(&self.pool)
                .await
                .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        Ok(row.get::<i64, _>("next_pos"))
    }

    /// Load a single download by ID, including its chunks.
    pub async fn get(&self, id: DownloadId) -> Result<Option<Download>, RdxError> {
        let row = sqlx::query("SELECT * FROM downloads WHERE id = ?")
            .bind(id.to_string())
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        let Some(row) = row else {
            return Ok(None);
        };

        let chunks = self.load_chunks(id).await?;
        Ok(Some(Self::row_to_download(&row, chunks)?))
    }

    /// List all downloads ordered by `queue_position ASC, created_at DESC`.
    pub async fn list_all(&self) -> Result<Vec<Download>, RdxError> {
        let rows =
            sqlx::query("SELECT * FROM downloads ORDER BY queue_position ASC, created_at DESC")
                .fetch_all(&self.pool)
                .await
                .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        let mut downloads = Vec::with_capacity(rows.len());
        for row in rows {
            let id_str: String = row.get("id");
            let id = Uuid::parse_str(&id_str)
                .map_err(|e| RdxError::DatabaseError(format!("Invalid UUID {id_str}: {e}")))?;
            let chunks = self.load_chunks(id).await?;
            downloads.push(Self::row_to_download(&row, chunks)?);
        }
        Ok(downloads)
    }

    /// Update state and optional error details.
    pub async fn update_state(
        &self,
        id: DownloadId,
        state: DownloadState,
        error_code: Option<&str>,
        error_message: Option<&str>,
    ) -> Result<(), RdxError> {
        let now = Utc::now().to_rfc3339();
        let started = if state == DownloadState::Downloading {
            Some(now.clone())
        } else {
            None
        };

        sqlx::query(
            r#"
            UPDATE downloads
            SET status = ?,
                error_code = ?,
                error_message = ?,
                started_at = COALESCE(started_at, ?),
                updated_at = ?
            WHERE id = ?
            "#,
        )
        .bind(state.as_str())
        .bind(error_code)
        .bind(error_message)
        .bind(started)
        .bind(&now)
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        Ok(())
    }

    /// Persist probe results and resolved destination/category.
    pub async fn update_probe_metadata(
        &self,
        id: DownloadId,
        probe: &ProbeResult,
        display_name: &str,
        destination_path: &str,
        category: DownloadCategory,
    ) -> Result<(), RdxError> {
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            UPDATE downloads
            SET url = ?,
                display_name = ?,
                destination_path = ?,
                total_bytes = ?,
                content_type = ?,
                etag = ?,
                last_modified = ?,
                supports_ranges = ?,
                category = ?,
                updated_at = ?
            WHERE id = ?
            "#,
        )
        .bind(probe.final_url.as_str())
        .bind(display_name)
        .bind(destination_path)
        .bind(probe.content_length.map(|v| v as i64))
        .bind(&probe.content_type)
        .bind(&probe.etag)
        .bind(&probe.last_modified)
        .bind(if probe.supports_ranges { 1i64 } else { 0i64 })
        .bind(category.as_str())
        .bind(&now)
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        Ok(())
    }

    /// Record fallback reason (e.g., when ranged download fell back to single stream).
    pub async fn set_fallback_reason(
        &self,
        id: DownloadId,
        reason: Option<&str>,
    ) -> Result<(), RdxError> {
        let now = Utc::now().to_rfc3339();
        sqlx::query("UPDATE downloads SET fallback_reason = ?, updated_at = ? WHERE id = ?")
            .bind(reason)
            .bind(&now)
            .bind(id.to_string())
            .execute(&self.pool)
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        Ok(())
    }

    /// Replace chunks for a download atomically (e.g., when partitioning or resetting).
    pub async fn replace_chunks(
        &self,
        id: DownloadId,
        chunks: &[ChunkInfo],
    ) -> Result<(), RdxError> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        sqlx::query("DELETE FROM download_chunks WHERE download_id = ?")
            .bind(id.to_string())
            .execute(&mut *tx)
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        Self::upsert_chunks_tx(&mut tx, id, chunks).await?;

        tx.commit()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        Ok(())
    }

    /// Checkpoint committed progress and chunk states atomically.
    pub async fn checkpoint_progress(
        &self,
        id: DownloadId,
        downloaded_bytes: u64,
        chunks: &[ChunkInfo],
    ) -> Result<(), RdxError> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        let now = Utc::now().to_rfc3339();
        sqlx::query("UPDATE downloads SET downloaded_bytes = ?, updated_at = ? WHERE id = ?")
            .bind(downloaded_bytes as i64)
            .bind(&now)
            .bind(id.to_string())
            .execute(&mut *tx)
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        if !chunks.is_empty() {
            Self::upsert_chunks_tx(&mut tx, id, chunks).await?;
        }

        tx.commit()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        Ok(())
    }

    /// Mark download completed atomically with final byte count, SHA-256, and destination.
    pub async fn mark_completed(
        &self,
        id: DownloadId,
        total_bytes: u64,
        sha256: &str,
        destination_path: &str,
    ) -> Result<(), RdxError> {
        let now = Utc::now().to_rfc3339();
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        sqlx::query(
            r#"
            UPDATE downloads
            SET status = 'completed',
                total_bytes = ?,
                downloaded_bytes = ?,
                computed_sha256 = ?,
                destination_path = ?,
                error_code = NULL,
                error_message = NULL,
                completed_at = ?,
                updated_at = ?
            WHERE id = ?
            "#,
        )
        .bind(total_bytes as i64)
        .bind(total_bytes as i64)
        .bind(sha256)
        .bind(destination_path)
        .bind(&now)
        .bind(&now)
        .bind(id.to_string())
        .execute(&mut *tx)
        .await
        .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        sqlx::query(
            "UPDATE download_chunks SET status = 'completed', updated_at = ? WHERE download_id = ?",
        )
        .bind(&now)
        .bind(id.to_string())
        .execute(&mut *tx)
        .await
        .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        tx.commit()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        Ok(())
    }

    /// Update per-download speed limit.
    pub async fn update_speed_limit(
        &self,
        id: DownloadId,
        limit: Option<u64>,
    ) -> Result<(), RdxError> {
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "UPDATE downloads SET speed_limit_bytes_per_sec = ?, updated_at = ? WHERE id = ?",
        )
        .bind(limit.map(|v| v as i64))
        .bind(&now)
        .bind(id.to_string())
        .execute(&self.pool)
        .await
        .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        Ok(())
    }

    /// Reorder queue positions atomically according to `ordered_ids`.
    pub async fn reorder_queue(&self, ordered_ids: &[DownloadId]) -> Result<(), RdxError> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        let now = Utc::now().to_rfc3339();

        for (pos, id) in ordered_ids.iter().enumerate() {
            sqlx::query("UPDATE downloads SET queue_position = ?, updated_at = ? WHERE id = ?")
                .bind(pos as i64)
                .bind(&now)
                .bind(id.to_string())
                .execute(&mut *tx)
                .await
                .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        }

        tx.commit()
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        Ok(())
    }

    /// Delete a download record (and cascade chunks). Does not touch downloaded files.
    pub async fn delete(&self, id: DownloadId) -> Result<(), RdxError> {
        sqlx::query("DELETE FROM downloads WHERE id = ?")
            .bind(id.to_string())
            .execute(&self.pool)
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        Ok(())
    }

    /// Recover state after an app restart or crash:
    /// - Active states (`probing`, `downloading`, `retrying`, `verifying`, `cancelling`)
    ///   are safely transitioned to `paused` (if partial file exists) or `queued`.
    /// - Verifies completed flag against actual destination file existence/length;
    ///   never blindly trusts a DB completion flag if the file is missing/corrupted?
    ///   (Wait: user may move completed files later, so we leave completed history intact,
    ///   while resetting inconsistent partial downloads cleanly!)
    pub async fn recover_on_startup(&self) -> Result<Vec<Download>, RdxError> {
        let all = self.list_all().await?;
        let mut recovered = Vec::with_capacity(all.len());

        for mut dl in all {
            if dl.state.is_active() || dl.state == DownloadState::Cancelling {
                let temp_exists = Path::new(&dl.temporary_path).exists();
                let new_state = if dl.state == DownloadState::Cancelling {
                    DownloadState::Cancelled
                } else if temp_exists && dl.downloaded_bytes > 0 {
                    // Check temp file length consistency
                    let actual_len = std::fs::metadata(&dl.temporary_path)
                        .map(|m| m.len())
                        .unwrap_or(0);
                    if dl.chunks.is_empty() && actual_len < dl.downloaded_bytes {
                        warn!(
                            download_id = %dl.id,
                            db_bytes = dl.downloaded_bytes,
                            file_bytes = actual_len,
                            "Single-stream partial file shorter than DB; clamping to disk size"
                        );
                        dl.downloaded_bytes = actual_len;
                        self.checkpoint_progress(dl.id, actual_len, &[]).await?;
                    }
                    DownloadState::Paused
                } else {
                    if !temp_exists && dl.downloaded_bytes > 0 {
                        warn!(
                            download_id = %dl.id,
                            "Partial file missing on restart; resetting committed progress to 0"
                        );
                        dl.downloaded_bytes = 0;
                        for c in &mut dl.chunks {
                            c.committed_bytes = 0;
                            c.status = ChunkStatus::Pending;
                        }
                        self.checkpoint_progress(dl.id, 0, &dl.chunks).await?;
                    }
                    DownloadState::Queued
                };

                info!(
                    download_id = %dl.id,
                    from = %dl.state,
                    to = %new_state,
                    "Recovered interrupted download on startup"
                );
                self.update_state(dl.id, new_state, None, None).await?;
                dl.state = new_state;
            }
            recovered.push(dl);
        }

        Ok(recovered)
    }

    async fn upsert_chunks_tx(
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
        download_id: DownloadId,
        chunks: &[ChunkInfo],
    ) -> Result<(), RdxError> {
        for chunk in chunks {
            sqlx::query(
                r#"
                INSERT INTO download_chunks (
                    download_id, chunk_index, range_start, range_end,
                    committed_bytes, status, retry_count, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(download_id, chunk_index) DO UPDATE SET
                    range_start = excluded.range_start,
                    range_end = excluded.range_end,
                    committed_bytes = excluded.committed_bytes,
                    status = excluded.status,
                    retry_count = excluded.retry_count,
                    updated_at = excluded.updated_at
                "#,
            )
            .bind(download_id.to_string())
            .bind(chunk.chunk_index as i64)
            .bind(chunk.range_start as i64)
            .bind(chunk.range_end as i64)
            .bind(chunk.committed_bytes as i64)
            .bind(chunk.status.as_str())
            .bind(chunk.retry_count as i64)
            .bind(chunk.updated_at.to_rfc3339())
            .execute(&mut **tx)
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        }
        Ok(())
    }

    async fn load_chunks(&self, download_id: DownloadId) -> Result<Vec<ChunkInfo>, RdxError> {
        let rows = sqlx::query(
            "SELECT * FROM download_chunks WHERE download_id = ? ORDER BY chunk_index ASC",
        )
        .bind(download_id.to_string())
        .fetch_all(&self.pool)
        .await
        .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        let mut chunks = Vec::with_capacity(rows.len());
        for row in rows {
            let updated_str: String = row.get("updated_at");
            let updated_at = DateTime::parse_from_rfc3339(&updated_str)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let status_str: String = row.get("status");

            chunks.push(ChunkInfo {
                chunk_index: row.get::<i64, _>("chunk_index") as u32,
                range_start: row.get::<i64, _>("range_start") as u64,
                range_end: row.get::<i64, _>("range_end") as u64,
                committed_bytes: row.get::<i64, _>("committed_bytes") as u64,
                status: ChunkStatus::from_str_default(&status_str),
                retry_count: row.get::<i64, _>("retry_count") as u32,
                updated_at,
            });
        }
        Ok(chunks)
    }

    fn row_to_download(
        row: &sqlx::sqlite::SqliteRow,
        chunks: Vec<ChunkInfo>,
    ) -> Result<Download, RdxError> {
        let id_str: String = row.get("id");
        let id = Uuid::parse_str(&id_str)
            .map_err(|e| RdxError::DatabaseError(format!("Invalid UUID: {e}")))?;

        let url_str: String = row.get("url");
        let url = Url::parse(&url_str)
            .map_err(|e| RdxError::DatabaseError(format!("Invalid URL in DB: {e}")))?;

        let status_str: String = row.get("status");
        let state = DownloadState::from_str_checked(&status_str)?;
        let cat_str: String = row.get("category");

        let parse_dt = |col: &str| -> Option<DateTime<Utc>> {
            row.try_get::<Option<String>, _>(col)
                .ok()
                .flatten()
                .and_then(|s| DateTime::parse_from_rfc3339(&s).ok())
                .map(|dt| dt.with_timezone(&Utc))
        };

        Ok(Download {
            id,
            url,
            display_name: row.get("display_name"),
            destination_path: row.get("destination_path"),
            temporary_path: row.get("temporary_path"),
            state,
            total_bytes: row.get::<Option<i64>, _>("total_bytes").map(|v| v as u64),
            downloaded_bytes: row.get::<i64, _>("downloaded_bytes") as u64,
            content_type: row.get("content_type"),
            etag: row.get("etag"),
            last_modified: row.get("last_modified"),
            supports_ranges: row.get::<Option<i64>, _>("supports_ranges").map(|v| v != 0),
            connection_count: row.get::<i64, _>("connection_count") as u32,
            speed_limit_bytes_per_sec: row
                .get::<Option<i64>, _>("speed_limit_bytes_per_sec")
                .map(|v| v as u64),
            category: DownloadCategory::from_str_default(&cat_str),
            queue_position: row.get::<i64, _>("queue_position"),
            expected_sha256: row.get("expected_sha256"),
            computed_sha256: row.get("computed_sha256"),
            retry_count: row.get::<i64, _>("retry_count") as u32,
            fallback_reason: row.get("fallback_reason"),
            error_code: row.get("error_code"),
            error_message: row.get("error_message"),
            created_at: parse_dt("created_at").unwrap_or_else(Utc::now),
            updated_at: parse_dt("updated_at").unwrap_or_else(Utc::now),
            started_at: parse_dt("started_at"),
            completed_at: parse_dt("completed_at"),
            chunks,
        })
    }
}

/// Repository for persisted application settings.
#[derive(Clone)]
pub struct SettingsRepository {
    pool: SqlitePool,
}

impl SettingsRepository {
    const CONFIG_KEY: &'static str = "app_config_v1";

    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn load(&self) -> Result<AppConfig, RdxError> {
        let row = sqlx::query("SELECT value FROM settings WHERE key = ?")
            .bind(Self::CONFIG_KEY)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        match row {
            Some(r) => {
                let json: String = r.get("value");
                let mut cfg: AppConfig = serde_json::from_str(&json)
                    .map_err(|e| RdxError::DatabaseError(format!("Invalid settings JSON: {e}")))?;
                cfg.validate();
                Ok(cfg)
            }
            None => {
                let cfg = AppConfig::default();
                self.save(&cfg).await?;
                Ok(cfg)
            }
        }
    }

    pub async fn save(&self, config: &AppConfig) -> Result<(), RdxError> {
        let mut validated = config.clone();
        validated.validate();
        let json = serde_json::to_string(&validated)
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;
        let now = Utc::now().to_rfc3339();

        sqlx::query(
            r#"
            INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            "#,
        )
        .bind(Self::CONFIG_KEY)
        .bind(json)
        .bind(now)
        .execute(&self.pool)
        .await
        .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[tokio::test]
    async fn test_download_crud_and_restart_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("test.db");
        let db = Database::connect(&format!("sqlite://{}", db_path.display()))
            .await
            .unwrap();
        let repo = DownloadRepository::new(db.pool().clone());

        let id = Uuid::new_v4();
        let temp_file = dir.path().join("part.rdxpart");
        tokio::fs::write(&temp_file, b"0123456789").await.unwrap();

        let dl = Download {
            id,
            url: Url::parse("https://example.com/archive.zip").unwrap(),
            display_name: "archive.zip".to_string(),
            destination_path: dir.path().join("archive.zip").display().to_string(),
            temporary_path: temp_file.display().to_string(),
            state: DownloadState::Downloading,
            total_bytes: Some(100),
            downloaded_bytes: 10,
            content_type: Some("application/zip".to_string()),
            etag: Some("\"v1\"".to_string()),
            last_modified: None,
            supports_ranges: Some(true),
            connection_count: 4,
            speed_limit_bytes_per_sec: None,
            category: DownloadCategory::Archives,
            queue_position: 0,
            expected_sha256: None,
            computed_sha256: None,
            retry_count: 0,
            fallback_reason: None,
            error_code: None,
            error_message: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            started_at: Some(Utc::now()),
            completed_at: None,
            chunks: vec![ChunkInfo {
                chunk_index: 0,
                range_start: 0,
                range_end: 99,
                committed_bytes: 10,
                status: ChunkStatus::Downloading,
                retry_count: 0,
                updated_at: Utc::now(),
            }],
        };

        repo.insert(&dl).await.unwrap();
        let loaded = repo.get(id).await.unwrap().unwrap();
        assert_eq!(loaded.chunks.len(), 1);
        assert_eq!(loaded.downloaded_bytes, 10);

        // Simulate restart recovery while state was Downloading
        let recovered = repo.recover_on_startup().await.unwrap();
        assert_eq!(recovered.len(), 1);
        assert_eq!(recovered[0].state, DownloadState::Paused);

        // Settings persistence
        let settings = SettingsRepository::new(db.pool().clone());
        let mut cfg = settings.load().await.unwrap();
        cfg.max_active_downloads = 5;
        settings.save(&cfg).await.unwrap();
        let reloaded = settings.load().await.unwrap();
        assert_eq!(reloaded.max_active_downloads, 5);
    }
}
