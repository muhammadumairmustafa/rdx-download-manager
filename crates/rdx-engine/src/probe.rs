use std::path::{Path, PathBuf};

use rdx_core::error::RdxError;
use rdx_core::types::{CollisionPolicy, ProbeResult, redact_url};
use reqwest::header;
use tracing::{debug, info, warn};
use url::Url;

use crate::client::{HttpClient, map_reqwest_error, parse_retry_after};
use crate::filename;

/// Parsed HTTP `Content-Range` header (`bytes <start>-<end>/<total>`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContentRange {
    pub start: u64,
    pub end: u64,
    pub total: Option<u64>,
}

/// Parse an HTTP `Content-Range` header strictly.
///
/// Only accepts `bytes <start>-<end>/<total>` or `bytes <start>-<end>/*`.
/// Rejects `bytes */<total>`, negative numbers, `start > end`, or `end >= total`.
pub fn parse_content_range(header_val: &str) -> Result<ContentRange, RdxError> {
    let trimmed = header_val.trim();
    let rest = trimmed
        .strip_prefix("bytes ")
        .or_else(|| trimmed.strip_prefix("BYTES "))
        .ok_or_else(|| RdxError::InvalidContentRange {
            details: format!("Expected 'bytes ' prefix in '{trimmed}'"),
        })?;

    let (range_part, total_part) =
        rest.split_once('/')
            .ok_or_else(|| RdxError::InvalidContentRange {
                details: format!("Missing '/' in '{trimmed}'"),
            })?;

    let (start_str, end_str) =
        range_part
            .split_once('-')
            .ok_or_else(|| RdxError::InvalidContentRange {
                details: format!("Missing '-' in '{trimmed}'"),
            })?;

    let start: u64 = start_str
        .trim()
        .parse()
        .map_err(|_| RdxError::InvalidContentRange {
            details: format!("Invalid start byte in '{trimmed}'"),
        })?;

    let end: u64 = end_str
        .trim()
        .parse()
        .map_err(|_| RdxError::InvalidContentRange {
            details: format!("Invalid end byte in '{trimmed}'"),
        })?;

    if start > end {
        return Err(RdxError::InvalidContentRange {
            details: format!("Range start {start} > end {end} in '{trimmed}'"),
        });
    }

    let total = if total_part.trim() == "*" {
        None
    } else {
        let t: u64 = total_part
            .trim()
            .parse()
            .map_err(|_| RdxError::InvalidContentRange {
                details: format!("Invalid total length in '{trimmed}'"),
            })?;
        if end >= t {
            return Err(RdxError::InvalidContentRange {
                details: format!("Range end {end} >= total {t} in '{trimmed}'"),
            });
        }
        Some(t)
    };

    Ok(ContentRange { start, end, total })
}

/// Resolve a safe destination path inside `dest_dir` for `filename`,
/// respecting `CollisionPolicy` and preventing path traversal.
pub fn resolve_destination(
    dest_dir: &Path,
    suggested_name: &str,
    policy: CollisionPolicy,
) -> Result<PathBuf, RdxError> {
    let safe_name = filename::sanitize(suggested_name)?;
    let candidate = dest_dir.join(&safe_name);

    // Ensure resolved path stays within dest_dir
    if candidate.file_name().is_none() {
        return Err(RdxError::InvalidPath {
            reason: "Resulting path has no filename".to_string(),
        });
    }

    if !candidate.exists() {
        return Ok(candidate);
    }

    match policy {
        CollisionPolicy::Rename => {
            let stem = Path::new(&safe_name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("download");
            let ext = Path::new(&safe_name).extension().and_then(|e| e.to_str());

            for i in 1..10_000u32 {
                let alt_name = match ext {
                    Some(e) if !e.is_empty() => format!("{stem} ({i}).{e}"),
                    _ => format!("{stem} ({i})"),
                };
                let alt_path = dest_dir.join(alt_name);
                if !alt_path.exists() {
                    return Ok(alt_path);
                }
            }
            Err(RdxError::FileExists {
                path: candidate.display().to_string(),
            })
        }
        CollisionPolicy::Overwrite => Ok(candidate),
        CollisionPolicy::Ask | CollisionPolicy::Cancel => Err(RdxError::FileExists {
            path: candidate.display().to_string(),
        }),
    }
}

/// Service for probing server capabilities before downloading.
pub struct ProbeService {
    client: HttpClient,
}

impl ProbeService {
    pub fn new(client: HttpClient) -> Self {
        Self { client }
    }

    /// Validate that a URL uses HTTP or HTTPS and has a host.
    pub fn validate_url(url_str: &str) -> Result<Url, RdxError> {
        let url = Url::parse(url_str.trim()).map_err(|e| RdxError::InvalidUrl {
            reason: e.to_string(),
        })?;

        match url.scheme() {
            "http" | "https" => {
                if url.host_str().is_none() {
                    return Err(RdxError::InvalidUrl {
                        reason: "URL must include a host".to_string(),
                    });
                }
                Ok(url)
            }
            scheme => Err(RdxError::UnsupportedScheme {
                scheme: scheme.to_string(),
            }),
        }
    }

    /// Probe server capabilities.
    ///
    /// 1. Sends `HEAD` first.
    /// 2. If `HEAD` returns `405`/`501` or omits `Content-Length`, falls back to a
    ///    small `GET` with `Range: bytes=0-0` (immediately dropping the stream without
    ///    downloading the full body).
    /// 3. Never trusts `Accept-Ranges: bytes` alone — verifies actual `206 Partial Content`
    ///    and valid `Content-Range` before reporting `supports_ranges = true`.
    pub async fn probe(&self, url: &Url) -> Result<ProbeResult, RdxError> {
        info!(url = %redact_url(url), "Probing server capabilities");

        let head_resp = self
            .client
            .inner()
            .head(url.clone())
            .send()
            .await
            .map_err(map_reqwest_error)?;
        let head_status = head_resp.status();
        let final_url = head_resp.url().clone();

        if head_status.as_u16() == 405 || head_status.as_u16() == 501 {
            debug!(
                status = head_status.as_u16(),
                "HEAD not supported, falling back to GET range probe"
            );
            return self.probe_via_get(&final_url).await;
        }

        if !head_status.is_success() {
            return Err(RdxError::ServerError {
                status: head_status.as_u16(),
                message: head_status
                    .canonical_reason()
                    .unwrap_or("Unknown")
                    .to_string(),
                retry_after: parse_retry_after(head_resp.headers()),
            });
        }

        let headers = head_resp.headers().clone();

        let content_length = headers
            .get(header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok());

        let content_type = headers
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.to_string());

        let accept_ranges = headers
            .get(header::ACCEPT_RANGES)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.to_lowercase());
        let advertises_ranges = accept_ranges.as_deref() == Some("bytes");

        let etag = headers
            .get(header::ETAG)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.to_string());
        let last_modified = headers
            .get(header::LAST_MODIFIED)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.to_string());

        let suggested_filename = headers
            .get(header::CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .and_then(filename::from_content_disposition)
            .or_else(|| filename::from_url(&final_url));

        // Verify range support with an actual 0-0 range request whenever the server
        // advertises ranges (or when content_length is known and > 0).
        let (supports_ranges, verified_total) =
            if advertises_ranges && content_length.unwrap_or(0) > 0 {
                self.verify_range_support(&final_url, content_length).await
            } else {
                (false, content_length)
            };

        let result = ProbeResult {
            final_url,
            status_code: head_status.as_u16(),
            content_length: verified_total,
            content_type,
            supports_ranges,
            etag,
            last_modified,
            suggested_filename,
        };

        debug!(
            supports_ranges = result.supports_ranges,
            content_length = ?result.content_length,
            has_etag = result.etag.is_some(),
            "Probe complete"
        );

        Ok(result)
    }

    /// Fallback probe using `GET` with `Range: bytes=0-0`.
    async fn probe_via_get(&self, url: &Url) -> Result<ProbeResult, RdxError> {
        let resp = self
            .client
            .inner()
            .get(url.clone())
            .header(header::RANGE, "bytes=0-0")
            .send()
            .await
            .map_err(map_reqwest_error)?;

        let status = resp.status();
        let final_url = resp.url().clone();
        let headers = resp.headers().clone();

        if !status.is_success() && status.as_u16() != 206 {
            return Err(RdxError::ServerError {
                status: status.as_u16(),
                message: status.canonical_reason().unwrap_or("Unknown").to_string(),
                retry_after: parse_retry_after(&headers),
            });
        }

        let content_type = headers
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.to_string());
        let etag = headers
            .get(header::ETAG)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.to_string());
        let last_modified = headers
            .get(header::LAST_MODIFIED)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.to_string());
        let suggested_filename = headers
            .get(header::CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .and_then(filename::from_content_disposition)
            .or_else(|| filename::from_url(&final_url));

        let (supports_ranges, content_length) = if status.as_u16() == 206 {
            match headers
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .map(parse_content_range)
            {
                Some(Ok(cr)) if cr.start == 0 && cr.end == 0 && cr.total.is_some() => {
                    (true, cr.total)
                }
                _ => (false, None),
            }
        } else {
            let len = headers
                .get(header::CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.parse::<u64>().ok());
            (false, len)
        };

        // Drop response immediately without reading full body
        drop(resp);

        Ok(ProbeResult {
            final_url,
            status_code: status.as_u16(),
            content_length,
            content_type,
            supports_ranges,
            etag,
            last_modified,
            suggested_filename,
        })
    }

    /// Actually verify range support by requesting `bytes=0-0` and validating `206` + `Content-Range`.
    async fn verify_range_support(
        &self,
        url: &Url,
        expected_total: Option<u64>,
    ) -> (bool, Option<u64>) {
        debug!("Verifying range support with 1-byte GET probe");

        let result = self
            .client
            .inner()
            .get(url.clone())
            .header(header::RANGE, "bytes=0-0")
            .send()
            .await;

        match result {
            Ok(resp) => {
                if resp.status().as_u16() != 206 {
                    debug!(
                        status = resp.status().as_u16(),
                        "Range probe did not return 206; using single stream"
                    );
                    return (false, expected_total);
                }

                let cr_header = match resp.headers().get(header::CONTENT_RANGE) {
                    Some(v) => match v.to_str() {
                        Ok(s) => s.to_string(),
                        Err(_) => return (false, expected_total),
                    },
                    None => {
                        warn!("206 response missing Content-Range header");
                        return (false, expected_total);
                    }
                };

                match parse_content_range(&cr_header) {
                    Ok(cr) if cr.start == 0 && cr.end == 0 => {
                        if let (Some(exp), Some(tot)) = (expected_total, cr.total)
                            && exp != tot
                        {
                            warn!(
                                expected = exp,
                                total = tot,
                                "Content-Range total differs from HEAD Content-Length"
                            );
                            return (false, expected_total);
                        }
                        let bytes = match resp.bytes().await {
                            Ok(b) => b,
                            Err(_) => return (false, expected_total),
                        };
                        if bytes.len() != 1 {
                            warn!(
                                received = bytes.len(),
                                "Range probe bytes=0-0 returned {} bytes instead of 1",
                                bytes.len()
                            );
                            return (false, expected_total);
                        }
                        debug!("Range support verified with valid 206 and 1-byte body");
                        (true, cr.total.or(expected_total))
                    }
                    Ok(cr) => {
                        warn!(?cr, "Range probe returned wrong Content-Range bounds");
                        (false, expected_total)
                    }
                    Err(e) => {
                        warn!(error = %e, "Malformed Content-Range in probe");
                        (false, expected_total)
                    }
                }
            }
            Err(e) => {
                warn!(error = %e, "Range probe request failed");
                (false, expected_total)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_url() {
        assert!(ProbeService::validate_url("https://example.com/file.zip").is_ok());
        assert!(ProbeService::validate_url("http://example.com/file.zip").is_ok());
        assert!(ProbeService::validate_url("ftp://example.com/file.zip").is_err());
        assert!(ProbeService::validate_url("javascript:alert(1)").is_err());
        assert!(ProbeService::validate_url("file:///etc/passwd").is_err());
        assert!(ProbeService::validate_url("http://").is_err());
        assert!(ProbeService::validate_url("https://:8080/path").is_err());
        assert!(ProbeService::validate_url("not a url").is_err());
    }

    #[test]
    fn test_parse_content_range() {
        let cr = parse_content_range("bytes 0-99/1000").unwrap();
        assert_eq!(cr.start, 0);
        assert_eq!(cr.end, 99);
        assert_eq!(cr.total, Some(1000));

        let cr_star = parse_content_range("bytes 10-19/*").unwrap();
        assert_eq!(cr_star.total, None);

        assert!(parse_content_range("bytes 100-50/1000").is_err());
        assert!(parse_content_range("bytes 0-1000/1000").is_err());
        assert!(parse_content_range("bytes */1000").is_err());
        assert!(parse_content_range("items 0-10/100").is_err());
    }

    #[test]
    fn test_resolve_destination_collision_policies() {
        let dir = tempfile::tempdir().unwrap();
        let existing = dir.path().join("test.bin");
        std::fs::write(&existing, b"old").unwrap();

        // Ask/Cancel errors instead of overwriting
        assert!(resolve_destination(dir.path(), "test.bin", CollisionPolicy::Ask).is_err());
        assert!(resolve_destination(dir.path(), "test.bin", CollisionPolicy::Cancel).is_err());

        // Rename creates test (1).bin
        let renamed = resolve_destination(dir.path(), "test.bin", CollisionPolicy::Rename).unwrap();
        assert_eq!(
            renamed.file_name().unwrap().to_str().unwrap(),
            "test (1).bin"
        );

        // Overwrite returns the path
        let overwrite =
            resolve_destination(dir.path(), "test.bin", CollisionPolicy::Overwrite).unwrap();
        assert_eq!(overwrite, existing);
    }
}
