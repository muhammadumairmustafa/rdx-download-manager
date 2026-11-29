/**
 * RDX Type Definitions
 *
 * Typed interfaces for all Tauri command/event payloads.
 * Mirrors the Rust types in rdx-core.
 */

export type DownloadId = string;

export type DownloadState =
  | 'created'
  | 'probing'
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'retrying'
  | 'verifying'
  | 'completed'
  | 'cancelling'
  | 'cancelled'
  | 'failed';

export type CollisionPolicy = 'ask' | 'rename' | 'overwrite' | 'cancel';

export type DownloadCategory =
  | 'documents'
  | 'archives'
  | 'video'
  | 'audio'
  | 'software'
  | 'images'
  | 'other';

export type ThemePreference = 'light' | 'dark' | 'system';

export type ChunkStatus = 'pending' | 'downloading' | 'completed' | 'failed' | 'paused';

export interface ChunkInfo {
  chunk_index: number;
  range_start: number;
  range_end: number;
  committed_bytes: number;
  status: ChunkStatus;
  retry_count: number;
  updated_at: string;
}

export interface ProgressSnapshot {
  download_id: DownloadId;
  downloaded_bytes: number;
  total_bytes: number | null;
  speed_bytes_per_sec: number;
  eta_seconds: number | null;
  state: DownloadState;
  active_connections: number;
}

export interface Download {
  id: DownloadId;
  url: string;
  display_name: string;
  destination_path: string;
  temporary_path: string;
  state: DownloadState;
  total_bytes: number | null;
  downloaded_bytes: number;
  content_type: string | null;
  etag: string | null;
  last_modified: string | null;
  supports_ranges: boolean | null;
  connection_count: number;
  speed_limit_bytes_per_sec: number | null;
  category: DownloadCategory;
  queue_position: number;
  expected_sha256: string | null;
  computed_sha256: string | null;
  retry_count: number;
  fallback_reason: string | null;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
  chunks: ChunkInfo[];
}

export interface CreateDownloadRequest {
  url: string;
  destination_dir?: string;
  filename?: string;
  connection_count?: number;
  speed_limit_bytes_per_sec?: number;
  expected_sha256?: string;
  collision_policy?: CollisionPolicy;
}

export interface AppConfig {
  download_dir: string;
  default_connection_count: number;
  max_active_downloads: number;
  global_speed_limit: number | null;
  collision_policy: CollisionPolicy;
  clipboard_monitoring: boolean;
  theme: ThemePreference;
  notifications_enabled: boolean;
  trusted_origins: string[];
  auto_start_trusted_handoffs: boolean;
  launch_at_startup: boolean;
  start_minimized: boolean;
  minimize_to_tray_on_close: boolean;
}

export interface CommandResponse<T> {
  success: boolean;
  data: T | null;
  error: string | null;
}

export interface DownloadCreatedEvent {
  type: 'download_created';
  download_id: DownloadId;
  url: string;
  display_name: string;
}

export interface DownloadStateChangedEvent {
  type: 'download_state_changed';
  download_id: DownloadId;
  previous_state: DownloadState;
  new_state: DownloadState;
}

export interface DownloadProgressEvent {
  type: 'download_progress';
  snapshot: ProgressSnapshot;
}

export interface DownloadCompletedEvent {
  type: 'download_completed';
  download_id: DownloadId;
  destination: string;
  total_bytes: number;
}

export interface DownloadFailedEvent {
  type: 'download_failed';
  download_id: DownloadId;
  error_code: string;
  error_message: string;
  is_transient: boolean;
}

export interface QueueChangedEvent {
  type: 'queue_changed';
  active_count: number;
  queued_count: number;
  completed_count: number;
}

export interface BrowserHandoffEvent {
  type: 'browser_handoff';
  url: string;
  suggested_filename: string | null;
  origin: string | null;
  auto_started: boolean;
}

export interface RecordedHandoff {
  url: string;
  suggested_filename: string | null;
  origin: string | null;
  auto_started: boolean;
  received_at_ms: number;
  outcome: string;
}

export interface BrowserRegistryStatus {
  browser: string;
  registry_key: string;
  registered: boolean;
  points_to_manifest: boolean;
}

export interface BrowserBridgeStatus {
  ipc_listening: boolean;
  ipc_port: number | null;
  bridge_binary_path: string | null;
  bridge_binary_exists: boolean;
  manifest_path: string;
  manifest_exists: boolean;
  extension_id: string;
  registered_browsers: BrowserRegistryStatus[];
  last_ping_at_ms: number | null;
  recent_handoffs: RecordedHandoff[];
}

export type NavigationView =
  | 'overview'
  | 'downloads'
  | 'queue'
  | 'completed'
  | 'browser'
  | 'categories'
  | 'settings';

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  description?: string;
}
