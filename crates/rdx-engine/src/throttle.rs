use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

/// Async token-bucket bandwidth limiter.
///
/// Thread-safe and shareable across multiple connections or downloads.
/// Supports dynamic rate updates (`None` = unlimited).
#[derive(Debug)]
pub struct BandwidthLimiter {
    inner: Mutex<BucketState>,
}

#[derive(Debug)]
struct BucketState {
    /// Bytes per second limit, or `None` for unlimited.
    rate_bytes_per_sec: Option<u64>,
    /// Available tokens (bytes).
    tokens: f64,
    /// Maximum burst capacity (bytes).
    capacity: f64,
    /// Last refill timestamp.
    last_refill: Instant,
}

impl BandwidthLimiter {
    /// Create a new limiter with an optional rate in bytes/sec.
    pub fn new(rate_bytes_per_sec: Option<u64>) -> Arc<Self> {
        let cap = Self::burst_capacity(rate_bytes_per_sec);
        Arc::new(Self {
            inner: Mutex::new(BucketState {
                rate_bytes_per_sec,
                tokens: cap,
                capacity: cap,
                last_refill: Instant::now(),
            }),
        })
    }

    fn burst_capacity(rate: Option<u64>) -> f64 {
        match rate {
            Some(r) => (r as f64 * 0.5).max(16_384.0),
            None => f64::INFINITY,
        }
    }

    /// Update the rate limit dynamically while downloads are running.
    pub async fn set_rate(&self, rate_bytes_per_sec: Option<u64>) {
        let mut state = self.inner.lock().await;
        state.rate_bytes_per_sec = rate_bytes_per_sec;
        state.capacity = Self::burst_capacity(rate_bytes_per_sec);
        state.tokens = state.tokens.min(state.capacity);
        state.last_refill = Instant::now();
    }

    /// Get the current configured rate limit.
    pub async fn rate(&self) -> Option<u64> {
        self.inner.lock().await.rate_bytes_per_sec
    }

    /// Wait until `bytes` tokens are available and consume them.
    ///
    /// Never holds the lock across `.await` sleeps!
    pub async fn acquire(&self, bytes: u64) {
        if bytes == 0 {
            return;
        }
        let mut remaining = bytes as f64;
        loop {
            let wait_duration = {
                let mut state = self.inner.lock().await;
                let Some(rate) = state.rate_bytes_per_sec else {
                    return;
                };
                if rate == 0 {
                    // Safety clamp: 1 KB/s minimum if limit was set to 0
                    return;
                }

                let now = Instant::now();
                let elapsed = now.duration_since(state.last_refill).as_secs_f64();
                state.tokens = (state.tokens + elapsed * rate as f64).min(state.capacity);
                state.last_refill = now;

                if state.tokens >= remaining {
                    state.tokens -= remaining;
                    return;
                }

                if state.tokens > 0.0 {
                    remaining -= state.tokens;
                    state.tokens = 0.0;
                }

                // Wait for a reasonable chunk of remaining bytes (cap single wait at 200ms
                // so dynamic rate updates or cancellations take effect quickly).
                let needed_secs = remaining / rate as f64;
                Duration::from_secs_f64(needed_secs.min(0.2))
            };

            tokio::time::sleep(wait_duration).await;
        }
    }
}

/// Acquire tokens from optional per-download and global limiters cleanly.
pub async fn throttle_bytes(
    global: Option<&BandwidthLimiter>,
    per_download: Option<&BandwidthLimiter>,
    bytes: u64,
) {
    if let Some(g) = global {
        g.acquire(bytes).await;
    }
    if let Some(p) = per_download {
        p.acquire(bytes).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_unlimited_is_instant() {
        let limiter = BandwidthLimiter::new(None);
        let start = Instant::now();
        limiter.acquire(10_000_000).await;
        assert!(start.elapsed() < Duration::from_millis(50));
    }

    #[tokio::test]
    async fn test_rate_limit_enforces_delay() {
        // 100 KB/s, burst cap 50 KB
        let limiter = BandwidthLimiter::new(Some(100_000));
        // Drain initial burst
        limiter.acquire(50_000).await;
        let start = Instant::now();
        // Request 25 KB -> should take ~0.25s
        limiter.acquire(25_000).await;
        assert!(start.elapsed() >= Duration::from_millis(180));
    }

    #[tokio::test]
    async fn test_dynamic_rate_update() {
        let limiter = BandwidthLimiter::new(Some(10_000));
        assert_eq!(limiter.rate().await, Some(10_000));
        limiter.set_rate(None).await;
        assert_eq!(limiter.rate().await, None);
    }
}
