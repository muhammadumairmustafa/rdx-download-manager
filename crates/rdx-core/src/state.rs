use serde::{Deserialize, Serialize};
use std::fmt;

use crate::error::RdxError;

/// Download lifecycle states.
///
/// Transitions are validated — invalid transitions are rejected.
///
/// ```text
/// Created
///   -> Probing
///   -> Queued
///   -> Downloading
///   -> Verifying
///   -> Completed
///
/// Downloading <-> Paused
/// Downloading -> Retrying -> Downloading
/// Any active state -> Cancelling -> Cancelled
/// Any state may -> Failed (with typed, user-readable reason)
/// ```
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadState {
    Created,
    Probing,
    Queued,
    Downloading,
    Paused,
    Retrying,
    Verifying,
    Completed,
    Cancelling,
    Cancelled,
    Failed,
}

impl DownloadState {
    /// Stable lowercase database/API string representation.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Created => "created",
            Self::Probing => "probing",
            Self::Queued => "queued",
            Self::Downloading => "downloading",
            Self::Paused => "paused",
            Self::Retrying => "retrying",
            Self::Verifying => "verifying",
            Self::Completed => "completed",
            Self::Cancelling => "cancelling",
            Self::Cancelled => "cancelled",
            Self::Failed => "failed",
        }
    }

    /// Parse from database/API string representation.
    pub fn from_str_checked(s: &str) -> Result<Self, RdxError> {
        match s {
            "created" => Ok(Self::Created),
            "probing" => Ok(Self::Probing),
            "queued" => Ok(Self::Queued),
            "downloading" => Ok(Self::Downloading),
            "paused" => Ok(Self::Paused),
            "retrying" => Ok(Self::Retrying),
            "verifying" => Ok(Self::Verifying),
            "completed" => Ok(Self::Completed),
            "cancelling" => Ok(Self::Cancelling),
            "cancelled" => Ok(Self::Cancelled),
            "failed" => Ok(Self::Failed),
            other => Err(RdxError::Other(format!("Unknown download state: {other}"))),
        }
    }

    /// Whether this state represents an active/in-progress download.
    pub fn is_active(&self) -> bool {
        matches!(
            self,
            Self::Probing | Self::Downloading | Self::Retrying | Self::Verifying
        )
    }

    /// Whether this state is terminal (no further transitions expected without user retry).
    pub fn is_terminal(&self) -> bool {
        matches!(self, Self::Completed | Self::Cancelled | Self::Failed)
    }

    /// Whether the download can be paused from this state.
    pub fn can_pause(&self) -> bool {
        matches!(
            self,
            Self::Probing | Self::Downloading | Self::Queued | Self::Retrying
        )
    }

    /// Whether the download can be resumed from this state.
    pub fn can_resume(&self) -> bool {
        matches!(self, Self::Paused)
    }

    /// Whether the download can be cancelled from this state.
    pub fn can_cancel(&self) -> bool {
        !self.is_terminal() && *self != Self::Cancelling
    }

    /// Whether the download can be retried from this state.
    pub fn can_retry(&self) -> bool {
        matches!(self, Self::Failed | Self::Cancelled)
    }

    /// Validate a state transition. Returns an error if the transition is invalid.
    pub fn validate_transition(&self, next: DownloadState) -> Result<(), RdxError> {
        let valid = match (self, next) {
            // From Created
            (Self::Created, Self::Probing) => true,
            (Self::Created, Self::Queued) => true,
            (Self::Created, Self::Cancelling) => true,
            (Self::Created, Self::Failed) => true,

            // From Probing
            (Self::Probing, Self::Queued) => true,
            (Self::Probing, Self::Downloading) => true,
            (Self::Probing, Self::Paused) => true,
            (Self::Probing, Self::Failed) => true,
            (Self::Probing, Self::Cancelling) => true,

            // From Queued
            (Self::Queued, Self::Probing) => true,
            (Self::Queued, Self::Downloading) => true,
            (Self::Queued, Self::Paused) => true,
            (Self::Queued, Self::Cancelling) => true,
            (Self::Queued, Self::Failed) => true,

            // From Downloading
            (Self::Downloading, Self::Paused) => true,
            (Self::Downloading, Self::Retrying) => true,
            (Self::Downloading, Self::Verifying) => true,
            (Self::Downloading, Self::Completed) => true,
            (Self::Downloading, Self::Cancelling) => true,
            (Self::Downloading, Self::Failed) => true,

            // From Paused
            (Self::Paused, Self::Queued) => true,
            (Self::Paused, Self::Probing) => true,
            (Self::Paused, Self::Downloading) => true,
            (Self::Paused, Self::Cancelling) => true,
            (Self::Paused, Self::Failed) => true,

            // From Retrying
            (Self::Retrying, Self::Downloading) => true,
            (Self::Retrying, Self::Paused) => true,
            (Self::Retrying, Self::Failed) => true,
            (Self::Retrying, Self::Cancelling) => true,

            // From Verifying
            (Self::Verifying, Self::Completed) => true,
            (Self::Verifying, Self::Cancelling) => true,
            (Self::Verifying, Self::Failed) => true,

            // From Cancelling
            (Self::Cancelling, Self::Cancelled) => true,
            (Self::Cancelling, Self::Failed) => true,

            // From Failed — allow retry
            (Self::Failed, Self::Probing) => true,
            (Self::Failed, Self::Queued) => true,

            // From Cancelled — allow retry
            (Self::Cancelled, Self::Probing) => true,
            (Self::Cancelled, Self::Queued) => true,

            _ => false,
        };

        if valid {
            Ok(())
        } else {
            Err(RdxError::InvalidStateTransition {
                from: *self,
                to: next,
            })
        }
    }

    /// Transition to the next state, returning the new state or an error.
    pub fn transition(self, next: DownloadState) -> Result<DownloadState, RdxError> {
        self.validate_transition(next)?;
        Ok(next)
    }
}

impl fmt::Display for DownloadState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Created => write!(f, "Created"),
            Self::Probing => write!(f, "Probing"),
            Self::Queued => write!(f, "Queued"),
            Self::Downloading => write!(f, "Downloading"),
            Self::Paused => write!(f, "Paused"),
            Self::Retrying => write!(f, "Retrying"),
            Self::Verifying => write!(f, "Verifying"),
            Self::Completed => write!(f, "Completed"),
            Self::Cancelling => write!(f, "Cancelling"),
            Self::Cancelled => write!(f, "Cancelled"),
            Self::Failed => write!(f, "Failed"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_valid_transitions() {
        assert!(
            DownloadState::Created
                .validate_transition(DownloadState::Probing)
                .is_ok()
        );
        assert!(
            DownloadState::Downloading
                .validate_transition(DownloadState::Paused)
                .is_ok()
        );
        assert!(
            DownloadState::Paused
                .validate_transition(DownloadState::Downloading)
                .is_ok()
        );
        assert!(
            DownloadState::Downloading
                .validate_transition(DownloadState::Verifying)
                .is_ok()
        );
        assert!(
            DownloadState::Verifying
                .validate_transition(DownloadState::Cancelling)
                .is_ok()
        );
        assert!(
            DownloadState::Downloading
                .validate_transition(DownloadState::Completed)
                .is_ok()
        );
        assert!(
            DownloadState::Failed
                .validate_transition(DownloadState::Queued)
                .is_ok()
        );
    }

    #[test]
    fn test_invalid_transitions() {
        assert!(
            DownloadState::Completed
                .validate_transition(DownloadState::Downloading)
                .is_err()
        );
        assert!(
            DownloadState::Created
                .validate_transition(DownloadState::Completed)
                .is_err()
        );
        assert!(
            DownloadState::Paused
                .validate_transition(DownloadState::Completed)
                .is_err()
        );
        assert!(
            DownloadState::Cancelled
                .validate_transition(DownloadState::Downloading)
                .is_err()
        );
    }

    #[test]
    fn test_state_properties() {
        assert!(DownloadState::Downloading.is_active());
        assert!(!DownloadState::Paused.is_active());
        assert!(DownloadState::Completed.is_terminal());
        assert!(!DownloadState::Downloading.is_terminal());
        assert!(DownloadState::Downloading.can_pause());
        assert!(DownloadState::Paused.can_resume());
        assert!(DownloadState::Failed.can_retry());
    }

    #[test]
    fn test_roundtrip_str() {
        let all = [
            DownloadState::Created,
            DownloadState::Probing,
            DownloadState::Queued,
            DownloadState::Downloading,
            DownloadState::Paused,
            DownloadState::Retrying,
            DownloadState::Verifying,
            DownloadState::Completed,
            DownloadState::Cancelling,
            DownloadState::Cancelled,
            DownloadState::Failed,
        ];
        for s in all {
            assert_eq!(DownloadState::from_str_checked(s.as_str()).unwrap(), s);
        }
        assert!(DownloadState::from_str_checked("bogus").is_err());
    }
}
