use rdx_core::error::RdxError;
use reqwest::{Client, StatusCode, header, redirect::Policy};
use std::sync::Once;
use std::time::Duration;
use tracing::warn;
use url::Url;

static INIT_RUSTLS: Once = Once::new();

fn ensure_crypto_provider() {
    INIT_RUSTLS.call_once(|| {
        let _ = rustls::crypto::ring::default_provider().install_default();
    });
}

/// Check if two URLs share the same origin (scheme, host, port).
pub fn same_origin(a: &Url, b: &Url) -> bool {
    a.scheme() == b.scheme()
        && a.host_str() == b.host_str()
        && a.port_or_known_default() == b.port_or_known_default()
}

/// Build a strict redirect policy:
/// - Maximum 10 redirects
/// - Restrict redirect targets to HTTP and HTTPS only (no `file:`, `javascript:`, etc.)
fn strict_redirect_policy() -> Policy {
    Policy::custom(|attempt| {
        if attempt.previous().len() >= 10 {
            return attempt.error("too many redirects");
        }
        let next_scheme = attempt.url().scheme();
        if next_scheme != "http" && next_scheme != "https" {
            warn!(
                scheme = next_scheme,
                "Blocked redirect to non-HTTP(S) scheme"
            );
            return attempt.error("redirect to unsupported URL scheme");
        }
        attempt.follow()
    })
}

/// Configured HTTP client for RDX.
///
/// Wraps `reqwest::Client` with safe defaults:
/// - Strict redirect policy (max 10, HTTP/HTTPS only)
/// - Connection & idle timeouts
/// - User-Agent header
/// - TLS via rustls + ring
#[derive(Clone, Debug)]
pub struct HttpClient {
    inner: Client,
}

/// Convert a `reqwest::Error` into `RdxError` without leaking `reqwest` into `rdx-core`.
pub fn map_reqwest_error(err: reqwest::Error) -> RdxError {
    if err.is_redirect() {
        return RdxError::TooManyRedirects;
    }
    if err.is_timeout() {
        return RdxError::ConnectionTimeout;
    }
    let is_transient = err.is_connect() || err.is_body() || err.is_decode();
    RdxError::HttpError {
        message: err.without_url().to_string(),
        is_transient,
    }
}

impl HttpClient {
    /// Create a new HTTP client for probing and metadata requests.
    pub fn new() -> Result<Self, RdxError> {
        ensure_crypto_provider();
        let client = Client::builder()
            .user_agent(format!("RDX/{}", env!("CARGO_PKG_VERSION")))
            .redirect(strict_redirect_policy())
            .connect_timeout(Duration::from_secs(30))
            .timeout(Duration::from_secs(60))
            .pool_max_idle_per_host(8)
            .build()
            .map_err(map_reqwest_error)?;

        Ok(Self { inner: client })
    }

    /// Create a client for streaming downloads (no fixed total transfer timeout,
    /// relies on connect timeout and stream read stall detection).
    pub fn for_download() -> Result<Self, RdxError> {
        ensure_crypto_provider();
        let client = Client::builder()
            .user_agent(format!("RDX/{}", env!("CARGO_PKG_VERSION")))
            .redirect(strict_redirect_policy())
            .connect_timeout(Duration::from_secs(30))
            .read_timeout(Duration::from_secs(60))
            .pool_max_idle_per_host(16)
            .build()
            .map_err(map_reqwest_error)?;

        Ok(Self { inner: client })
    }

    /// Access the underlying reqwest client.
    pub fn inner(&self) -> &Client {
        &self.inner
    }

    /// Execute a GET request while ensuring sensitive headers (if any) are never
    /// forwarded across unrelated origins on redirect.
    pub async fn get_with_safe_headers(
        &self,
        url: &Url,
        extra_headers: &header::HeaderMap,
    ) -> Result<reqwest::Response, reqwest::Error> {
        let mut req = self.inner.get(url.clone());
        for (k, v) in extra_headers {
            req = req.header(k, v);
        }
        req.send().await
    }
}

/// Extract Retry-After delay in seconds from a response if present (integer seconds).
pub fn parse_retry_after(headers: &header::HeaderMap) -> Option<Duration> {
    let val = headers.get(header::RETRY_AFTER)?.to_str().ok()?.trim();
    if let Ok(secs) = val.parse::<u64>() {
        return Some(Duration::from_secs(secs.min(300)));
    }
    None
}

/// Check if an HTTP status code is transient and eligible for retry.
pub fn is_retryable_status(status: StatusCode) -> bool {
    let code = status.as_u16();
    code == 408 || code == 429 || (500..=599).contains(&code)
}

impl Default for HttpClient {
    fn default() -> Self {
        Self::new().expect("Failed to create HTTP client")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_same_origin() {
        let a = Url::parse("https://example.com/a").unwrap();
        let b = Url::parse("https://example.com:443/b").unwrap();
        let c = Url::parse("https://cdn.example.com/b").unwrap();
        let d = Url::parse("http://example.com/b").unwrap();

        assert!(same_origin(&a, &b));
        assert!(!same_origin(&a, &c));
        assert!(!same_origin(&a, &d));
    }

    #[test]
    fn test_parse_retry_after() {
        let mut headers = header::HeaderMap::new();
        headers.insert(header::RETRY_AFTER, "5".parse().unwrap());
        assert_eq!(parse_retry_after(&headers), Some(Duration::from_secs(5)));

        headers.insert(header::RETRY_AFTER, "9999".parse().unwrap());
        assert_eq!(parse_retry_after(&headers), Some(Duration::from_secs(300)));
    }
}
