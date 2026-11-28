use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rdx_core::error::RdxError;

/// Bounded exponential backoff retry policy with jitter.
#[derive(Debug, Clone)]
pub struct RetryPolicy {
    pub max_retries: u32,
    pub base_delay: Duration,
    pub max_delay: Duration,
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            max_retries: 4,
            base_delay: Duration::from_millis(500),
            max_delay: Duration::from_secs(30),
        }
    }
}

impl RetryPolicy {
    pub fn new(max_retries: u32, base_delay: Duration, max_delay: Duration) -> Self {
        Self {
            max_retries,
            base_delay,
            max_delay,
        }
    }

    /// Determine whether `err` should be retried on `attempt` (0-indexed).
    /// Returns `Some(delay)` if a retry should happen, or `None` to give up.
    pub fn next_delay(&self, attempt: u32, err: &RdxError) -> Option<Duration> {
        if attempt >= self.max_retries {
            return None;
        }
        if !err.is_transient() {
            return None;
        }

        // Respect Retry-After header when present, capped at max_delay * 2 (or 300s).
        if let Some(retry_after) = err.retry_after() {
            return Some(retry_after.min(Duration::from_secs(300)));
        }

        let shift = attempt.min(16);
        let exp = self.base_delay.saturating_mul(1u32 << shift);
        let capped = exp.min(self.max_delay);

        // Deterministic-free lightweight jitter: 75% to 125% of capped delay
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or(0);
        let jitter_factor = 0.75 + ((nanos % 500) as f64 / 1000.0);
        let jittered_secs = capped.as_secs_f64() * jitter_factor;

        Some(Duration::from_secs_f64(jittered_secs))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_does_not_retry_permanent_errors() {
        let policy = RetryPolicy::default();
        assert!(
            policy
                .next_delay(0, &RdxError::server(404, "Not Found"))
                .is_none()
        );
        assert!(
            policy
                .next_delay(
                    0,
                    &RdxError::UnsupportedScheme {
                        scheme: "ftp".into()
                    }
                )
                .is_none()
        );
        assert!(
            policy
                .next_delay(
                    0,
                    &RdxError::ChecksumMismatch {
                        expected: "a".into(),
                        actual: "b".into()
                    }
                )
                .is_none()
        );
    }

    #[test]
    fn test_retries_transient_with_bound() {
        let policy = RetryPolicy::new(3, Duration::from_millis(100), Duration::from_secs(2));
        let err = RdxError::server(503, "Unavailable");

        assert!(policy.next_delay(0, &err).is_some());
        assert!(policy.next_delay(1, &err).is_some());
        assert!(policy.next_delay(2, &err).is_some());
        assert!(policy.next_delay(3, &err).is_none());
    }

    #[test]
    fn test_respects_retry_after() {
        let policy = RetryPolicy::default();
        let err = RdxError::ServerError {
            status: 429,
            message: "Too Many Requests".into(),
            retry_after: Some(Duration::from_secs(7)),
        };
        assert_eq!(policy.next_delay(0, &err), Some(Duration::from_secs(7)));
    }
}
