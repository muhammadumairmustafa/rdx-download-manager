use std::path::Path;

use rdx_core::error::RdxError;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::sync::{mpsc, oneshot};

/// Safe file writer that uses positional writes for disjoint range chunks.
pub struct PositionalWriter {
    file: tokio::fs::File,
}

impl PositionalWriter {
    /// Create a new writer, pre-allocating the file to the given size.
    pub async fn create(path: &Path, total_size: u64) -> Result<Self, RdxError> {
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }

        let file = tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(path)
            .await?;

        file.set_len(total_size).await?;

        Ok(Self { file })
    }

    /// Open an existing partial file for continued writing (resume),
    /// ensuring its length matches `expected_size`.
    pub async fn open_existing(path: &Path, expected_size: u64) -> Result<Self, RdxError> {
        let file = tokio::fs::OpenOptions::new().write(true).open(path).await?;

        let meta = file.metadata().await?;
        if meta.len() != expected_size {
            file.set_len(expected_size).await?;
        }

        Ok(Self { file })
    }

    /// Write data at a specific byte position, strictly enforcing chunk interval bounds.
    pub async fn write_at(
        &mut self,
        offset: u64,
        data: &[u8],
        range_start: u64,
        range_end: u64,
    ) -> Result<(), RdxError> {
        if data.is_empty() {
            return Ok(());
        }
        let end_exclusive = offset.checked_add(data.len() as u64).ok_or_else(|| {
            RdxError::RangeValidationFailed {
                details: "Byte offset overflow".to_string(),
            }
        })?;

        if offset < range_start || end_exclusive > range_end + 1 {
            return Err(RdxError::RangeValidationFailed {
                details: format!(
                    "Write at offset {} with {} bytes exceeds range [{}, {}]",
                    offset,
                    data.len(),
                    range_start,
                    range_end
                ),
            });
        }

        self.file.seek(std::io::SeekFrom::Start(offset)).await?;
        self.file.write_all(data).await?;

        Ok(())
    }

    /// Flush and sync the file to disk.
    pub async fn flush(&mut self) -> Result<(), RdxError> {
        self.file.flush().await?;
        self.file.sync_all().await?;
        Ok(())
    }
}

enum WriterCmd {
    Write {
        offset: u64,
        data: bytes::Bytes,
        range_start: u64,
        range_end: u64,
        ack: oneshot::Sender<Result<(), RdxError>>,
    },
    Flush {
        ack: oneshot::Sender<Result<(), RdxError>>,
    },
    Close {
        ack: oneshot::Sender<Result<(), RdxError>>,
    },
}

/// Handle to a dedicated sequential writer actor owning the partial file.
///
/// Guarantees:
/// - No shared mutex during disk I/O
/// - Strict range interval checking before every write
/// - Acknowledgements sent only after `write_all` completes
#[derive(Clone)]
pub struct DedicatedWriterHandle {
    tx: mpsc::Sender<WriterCmd>,
}

impl DedicatedWriterHandle {
    pub fn spawn(mut writer: PositionalWriter) -> (Self, tokio::task::JoinHandle<()>) {
        let (tx, mut rx) = mpsc::channel::<WriterCmd>(64);

        let task = tokio::spawn(async move {
            while let Some(cmd) = rx.recv().await {
                match cmd {
                    WriterCmd::Write {
                        offset,
                        data,
                        range_start,
                        range_end,
                        ack,
                    } => {
                        let res = writer.write_at(offset, &data, range_start, range_end).await;
                        let _ = ack.send(res);
                    }
                    WriterCmd::Flush { ack } => {
                        let res = writer.flush().await;
                        let _ = ack.send(res);
                    }
                    WriterCmd::Close { ack } => {
                        let res = writer.flush().await;
                        drop(writer);
                        let _ = ack.send(res);
                        break;
                    }
                }
            }
        });

        (Self { tx }, task)
    }

    pub async fn write_at(
        &self,
        offset: u64,
        data: bytes::Bytes,
        range_start: u64,
        range_end: u64,
    ) -> Result<(), RdxError> {
        let (ack_tx, ack_rx) = oneshot::channel();
        self.tx
            .send(WriterCmd::Write {
                offset,
                data,
                range_start,
                range_end,
                ack: ack_tx,
            })
            .await
            .map_err(|_| RdxError::Other("Writer actor closed".to_string()))?;

        ack_rx
            .await
            .map_err(|_| RdxError::Other("Writer actor dropped ack".to_string()))?
    }

    pub async fn flush(&self) -> Result<(), RdxError> {
        let (ack_tx, ack_rx) = oneshot::channel();
        self.tx
            .send(WriterCmd::Flush { ack: ack_tx })
            .await
            .map_err(|_| RdxError::Other("Writer actor closed".to_string()))?;

        ack_rx
            .await
            .map_err(|_| RdxError::Other("Writer actor dropped ack".to_string()))?
    }

    pub async fn close(&self) -> Result<(), RdxError> {
        let (ack_tx, ack_rx) = oneshot::channel();
        if self
            .tx
            .send(WriterCmd::Close { ack: ack_tx })
            .await
            .is_err()
        {
            return Ok(());
        }
        ack_rx
            .await
            .map_err(|_| RdxError::Other("Writer actor dropped close ack".to_string()))?
    }
}

/// Compute SHA-256 of a file using constant-memory streaming reads (64 KB buffer).
pub async fn hash_file_streaming(path: &Path) -> Result<String, RdxError> {
    let mut file = tokio::fs::File::open(path).await?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];

    loop {
        let n = file.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }

    Ok(hex::encode(hasher.finalize()))
}

/// Finalize a completed temporary file by verifying length, optional SHA-256,
/// and atomically moving to `destination` without silently overwriting.
pub async fn finalize_file(
    temp_path: &Path,
    destination: &Path,
    expected_bytes: Option<u64>,
    expected_sha256: Option<&str>,
    allow_overwrite: bool,
) -> Result<(u64, String), RdxError> {
    let meta = tokio::fs::metadata(temp_path).await?;
    let actual_bytes = meta.len();

    if let Some(expected) = expected_bytes
        && actual_bytes != expected
    {
        return Err(RdxError::SizeMismatch {
            expected,
            actual: actual_bytes,
        });
    }

    let sha256 = hash_file_streaming(temp_path).await?;

    if let Some(expected_hash) = expected_sha256
        && !sha256.eq_ignore_ascii_case(expected_hash.trim())
    {
        return Err(RdxError::ChecksumMismatch {
            expected: expected_hash.to_lowercase(),
            actual: sha256,
        });
    }

    if destination.exists() && !allow_overwrite {
        return Err(RdxError::FileExists {
            path: destination.display().to_string(),
        });
    }

    if let Some(parent) = destination.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }

    // On Windows, tokio::fs::rename replaces an existing target only in some cases;
    // remove explicitly only when allow_overwrite is true.
    if destination.exists() && allow_overwrite {
        tokio::fs::remove_file(destination).await?;
    }

    tokio::fs::rename(temp_path, destination).await?;

    Ok((actual_bytes, sha256))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_positional_writer_bounds() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.part");
        let mut writer = PositionalWriter::create(&path, 100).await.unwrap();

        // Valid write
        assert!(writer.write_at(10, b"hello", 10, 19).await.is_ok());

        // Out of bounds (past range_end)
        assert!(writer.write_at(18, b"hello", 10, 19).await.is_err());

        // Out of bounds (before range_start)
        assert!(writer.write_at(5, b"hello", 10, 19).await.is_err());
    }

    #[tokio::test]
    async fn test_streaming_hash() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("hash.bin");
        tokio::fs::write(&path, b"hello world").await.unwrap();
        let h = hash_file_streaming(&path).await.unwrap();
        assert_eq!(
            h,
            "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9"
        );
    }
}
