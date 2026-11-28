/**
 * Formatting utilities for the RDX UI.
 *
 * All display values are derived from real data — no fabrication.
 */

/**
 * Format bytes into a human-readable string.
 * Uses binary units (KiB, MiB, GiB) for precision.
 */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 0) return '—';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1024;
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const value = bytes / Math.pow(k, i);

  if (i === 0) return `${bytes} B`;
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[i]}`;
}

/**
 * Format speed in bytes/sec to human-readable.
 */
export function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec <= 0) return '—';
  return `${formatBytes(bytesPerSec)}/s`;
}

/**
 * Format ETA seconds into a readable duration.
 * Returns null/dash when ETA is not meaningful.
 */
export function formatEta(seconds: number | null): string {
  if (seconds === null || seconds <= 0 || !isFinite(seconds)) return '—';

  if (seconds < 60) {
    return `${Math.round(seconds)}s`;
  }
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds % 60);
    return `${m}m ${s}s`;
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}

/**
 * Format a progress percentage.
 * Returns null when total is unknown.
 */
export function formatProgress(downloaded: number, total: number | null): string | null {
  if (total === null || total <= 0) return null;
  const percent = Math.min(100, (downloaded / total) * 100);
  return `${percent.toFixed(1)}%`;
}

/**
 * Calculate progress ratio (0 to 1).
 * Returns null when total is unknown.
 */
export function progressRatio(downloaded: number, total: number | null): number | null {
  if (total === null || total <= 0) return null;
  return Math.min(1, downloaded / total);
}

/**
 * Truncate a filename for display, keeping extension visible.
 */
export function truncateFilename(name: string, maxLength: number = 40): string {
  if (name.length <= maxLength) return name;

  const extIndex = name.lastIndexOf('.');
  if (extIndex === -1 || extIndex === 0) {
    return name.substring(0, maxLength - 1) + '…';
  }

  const ext = name.substring(extIndex);
  const stem = name.substring(0, extIndex);
  const availableForStem = maxLength - ext.length - 1;

  if (availableForStem < 5) {
    return name.substring(0, maxLength - 1) + '…';
  }

  return stem.substring(0, availableForStem) + '…' + ext;
}

/**
 * Get the display label for a download state.
 */
export function stateLabel(state: string): string {
  const labels: Record<string, string> = {
    created: 'Created',
    probing: 'Probing…',
    queued: 'Queued',
    downloading: 'Downloading',
    paused: 'Paused',
    retrying: 'Retrying…',
    verifying: 'Verifying…',
    completed: 'Completed',
    cancelling: 'Cancelling…',
    cancelled: 'Cancelled',
    failed: 'Failed',
  };
  return labels[state] || state;
}

/**
 * Get the semantic CSS color variable name for a state.
 */
export function stateColor(state: string): string {
  switch (state) {
    case 'downloading':
    case 'probing':
    case 'retrying':
    case 'verifying':
      return 'var(--status-active)';
    case 'completed':
      return 'var(--status-completed)';
    case 'paused':
      return 'var(--status-paused)';
    case 'failed':
      return 'var(--status-failed)';
    case 'queued':
    case 'created':
    case 'cancelled':
    case 'cancelling':
    default:
      return 'var(--status-queued)';
  }
}

/**
 * Get the semantic background CSS for a state indicator.
 */
export function stateBgColor(state: string): string {
  switch (state) {
    case 'downloading':
    case 'probing':
    case 'retrying':
    case 'verifying':
      return 'var(--status-active-bg)';
    case 'completed':
      return 'var(--status-completed-bg)';
    case 'paused':
      return 'var(--status-paused-bg)';
    case 'failed':
      return 'var(--status-failed-bg)';
    default:
      return 'var(--status-queued-bg)';
  }
}
