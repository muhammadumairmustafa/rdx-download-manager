use serde::{Deserialize, Serialize};

use crate::types::CollisionPolicy;

/// Application configuration.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    /// Default download directory.
    pub download_dir: String,
    /// Default number of connections per download (1-16).
    pub default_connection_count: u32,
    /// Maximum concurrent active downloads.
    pub max_active_downloads: u32,
    /// Global speed limit in bytes/sec. `None` = unlimited.
    pub global_speed_limit: Option<u64>,
    /// What to do when a file already exists.
    pub collision_policy: CollisionPolicy,
    /// Whether clipboard monitoring is enabled.
    pub clipboard_monitoring: bool,
    /// Theme preference.
    pub theme: ThemePreference,
    /// Whether to show desktop notifications.
    pub notifications_enabled: bool,
}

/// Theme preference.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemePreference {
    Light,
    Dark,
    System,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            download_dir: default_download_dir(),
            default_connection_count: 4,
            max_active_downloads: 3,
            global_speed_limit: None,
            collision_policy: CollisionPolicy::Ask,
            clipboard_monitoring: false,
            theme: ThemePreference::System,
            notifications_enabled: true,
        }
    }
}

impl AppConfig {
    /// Validate and clamp configuration values.
    pub fn validate(&mut self) {
        self.default_connection_count = self.default_connection_count.clamp(1, 16);
        self.max_active_downloads = self.max_active_downloads.clamp(1, 10);
        if let Some(limit) = self.global_speed_limit
            && limit < 1024
        {
            // Minimum 1 KB/s if a limit is set
            self.global_speed_limit = Some(1024);
        }
    }
}

fn default_download_dir() -> String {
    if let Some(dir) = dirs_next_download_dir() {
        return dir;
    }
    // Fallback for Windows
    if let Ok(profile) = std::env::var("USERPROFILE") {
        return format!("{profile}\\Downloads");
    }
    ".".to_string()
}

fn dirs_next_download_dir() -> Option<String> {
    // Use USERPROFILE/Downloads on Windows, HOME/Downloads on others
    #[cfg(target_os = "windows")]
    {
        std::env::var("USERPROFILE")
            .ok()
            .map(|p| format!("{p}\\Downloads"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var("HOME").ok().map(|p| format!("{p}/Downloads"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_default_config() {
        let config = AppConfig::default();
        assert_eq!(config.default_connection_count, 4);
        assert_eq!(config.max_active_downloads, 3);
        assert!(config.global_speed_limit.is_none());
    }

    #[test]
    fn test_config_validation() {
        let mut config = AppConfig {
            default_connection_count: 100,
            max_active_downloads: 0,
            global_speed_limit: Some(10), // Too low
            ..Default::default()
        };
        config.validate();
        assert_eq!(config.default_connection_count, 16);
        assert_eq!(config.max_active_downloads, 1);
        assert_eq!(config.global_speed_limit, Some(1024));
    }
}
