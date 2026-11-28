import { useState } from 'react';
import { FolderOpen, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { Download, ProgressSnapshot } from '../types';
import {
  formatBytes,
  formatEta,
  formatSpeed,
  stateBgColor,
  stateColor,
  stateLabel,
} from '../utils/format';

interface DownloadDetailsPanelProps {
  download: Download;
  liveProgress?: ProgressSnapshot;
  onClose: () => void;
  onRetry: (id: string) => void;
  onOpenFolder: (id: string) => void;
  onSetSpeedLimit: (id: string, limitBytesPerSec: number | null) => Promise<void>;
}

/**
 * Redact query parameters from URLs displayed in secondary UI diagnostics
 * unless the user explicitly chooses to reveal.
 */
function redactUrlForDisplay(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.username || u.password) {
      u.username = 'REDACTED';
      u.password = '';
    }
    if (u.search) {
      u.search = '?REDACTED';
    }
    return u.toString();
  } catch {
    return raw;
  }
}

export function DownloadDetailsPanel({
  download,
  liveProgress,
  onClose,
  onRetry,
  onOpenFolder,
  onSetSpeedLimit,
}: DownloadDetailsPanelProps) {
  const [speedInput, setSpeedInput] = useState<string>(
    download.speed_limit_bytes_per_sec
      ? String(Math.round(download.speed_limit_bytes_per_sec / 1024))
      : ''
  );
  const [savingLimit, setSavingLimit] = useState(false);

  const downloadedBytes = liveProgress?.downloaded_bytes ?? download.downloaded_bytes;
  const totalBytes = liveProgress?.total_bytes ?? download.total_bytes;
  const speed = liveProgress?.speed_bytes_per_sec ?? 0;
  const eta = liveProgress?.eta_seconds ?? null;
  const state = liveProgress?.state ?? download.state;
  const activeConns = liveProgress?.active_connections ?? 0;

  const handleApplySpeedLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLimit(true);
    try {
      const kb = parseInt(speedInput.trim(), 10);
      const limit = !isNaN(kb) && kb > 0 ? kb * 1024 : null;
      await onSetSpeedLimit(download.id, limit);
    } finally {
      setSavingLimit(false);
    }
  };

  return (
    <aside
      className="w-[320px] border-l flex flex-col h-full shrink-0 overflow-hidden"
      style={{
        background: 'var(--bg-raised)',
        borderColor: 'var(--border)',
      }}
      aria-label="Download details"
    >
      <div
        className="flex items-center justify-between px-4 py-2.5 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <h3
          className="font-semibold truncate"
          style={{ fontSize: '13px', color: 'var(--text-primary)' }}
          title={download.display_name}
        >
          Details
        </h3>
        <button
          onClick={onClose}
          className="p-1 rounded-[var(--radius-sm)] cursor-pointer"
          style={{ color: 'var(--text-tertiary)' }}
          aria-label="Close details panel"
        >
          <X size={15} strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {/* Title & Status */}
        <div className="flex flex-col gap-1.5">
          <p
            className="font-medium break-all"
            style={{ fontSize: '13px', color: 'var(--text-primary)' }}
          >
            {download.display_name}
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="text-[11px] px-1.5 py-0.5 rounded-[var(--radius-sm)] font-medium"
              style={{
                background: stateBgColor(state),
                color: stateColor(state),
              }}
            >
              {stateLabel(state)}
            </span>
            <span
              className="text-[11px] px-1.5 py-0.5 rounded-[var(--radius-sm)]"
              style={{
                background: 'var(--bg-sunken)',
                color: 'var(--text-secondary)',
              }}
            >
              {download.supports_ranges
                ? `Ranged (${download.connection_count} conn)`
                : download.supports_ranges === false
                  ? 'Single-stream'
                  : 'Pending probe'}
            </span>
          </div>
        </div>

        {/* Fallback notice if ranged fell back */}
        {download.fallback_reason && (
          <div
            className="p-2.5 rounded-[var(--radius-md)] border text-[11px]"
            style={{
              background: 'var(--status-paused-bg)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            {download.fallback_reason}
          </div>
        )}

        {/* Error banner */}
        {state === 'failed' && download.error_message && (
          <div
            className="p-2.5 rounded-[var(--radius-md)] border flex flex-col gap-2"
            style={{
              background: 'var(--status-failed-bg)',
              borderColor: 'var(--border)',
            }}
          >
            <p className="text-[12px]" style={{ color: 'var(--status-failed)' }}>
              {download.error_message}
            </p>
            {download.error_code && (
              <span
                className="text-[10px] font-mono"
                style={{ color: 'var(--text-tertiary)' }}
              >
                Code: {download.error_code}
              </span>
            )}
            <button
              onClick={() => onRetry(download.id)}
              className="self-start flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer"
              style={{
                background: 'var(--bg-raised)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border)',
              }}
            >
              <RefreshCw size={12} strokeWidth={1.75} />
              Retry Download
            </button>
          </div>
        )}

        {/* Transfer metrics */}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
          <DetailItem
            label="Transferred"
            value={
              totalBytes
                ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`
                : formatBytes(downloadedBytes)
            }
            mono
          />
          <DetailItem
            label="Speed"
            value={state === 'downloading' ? formatSpeed(speed) : '—'}
            mono
          />
          <DetailItem
            label="ETA"
            value={state === 'downloading' ? formatEta(eta) : '—'}
            mono
          />
          <DetailItem
            label="Active Connections"
            value={state === 'downloading' ? String(activeConns) : '0'}
            mono
          />
          <DetailItem label="Category" value={download.category} />
          <DetailItem
            label="Content Type"
            value={download.content_type || 'Unknown'}
          />
        </dl>

        {/* Chunk map for ranged downloads */}
        {download.chunks.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span
              className="text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Chunks ({download.chunks.length})
            </span>
            <div className="flex gap-1 h-2">
              {download.chunks.map((c) => {
                const expected = c.range_end - c.range_start + 1;
                const pct = expected > 0 ? Math.min(100, (c.committed_bytes / expected) * 100) : 0;
                return (
                  <div
                    key={c.chunk_index}
                    className="flex-1 rounded-[2px] overflow-hidden"
                    style={{ background: 'var(--border)' }}
                    title={`Chunk ${c.chunk_index + 1}: ${pct.toFixed(0)}% (${formatBytes(c.committed_bytes)} / ${formatBytes(expected)})`}
                  >
                    <div
                      className="h-full"
                      style={{
                        width: `${pct}%`,
                        background:
                          pct >= 100
                            ? 'var(--status-completed)'
                            : 'var(--status-active)',
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Per-download speed limit */}
        {state !== 'completed' && state !== 'cancelled' && (
          <form onSubmit={handleApplySpeedLimit} className="flex flex-col gap-1.5">
            <label
              htmlFor="dl-speed-limit"
              className="text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Speed Limit (KB/s)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="dl-speed-limit"
                type="number"
                min={0}
                value={speedInput}
                onChange={(e) => setSpeedInput(e.target.value)}
                placeholder="Unlimited"
                className="flex-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] outline-none"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                disabled={savingLimit}
                className="px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                {savingLimit ? 'Applying…' : 'Apply'}
              </button>
            </div>
          </form>
        )}

        {/* Integrity / SHA-256 */}
        {(download.computed_sha256 || download.expected_sha256) && (
          <div className="flex flex-col gap-1">
            <span
              className="flex items-center gap-1 text-[11px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              <ShieldCheck size={13} strokeWidth={1.75} />
              SHA-256 Verification
            </span>
            {download.computed_sha256 && (
              <p
                className="text-[10px] font-mono break-all p-1.5 rounded-[var(--radius-sm)]"
                style={{
                  background: 'var(--bg-sunken)',
                  color: 'var(--text-secondary)',
                }}
              >
                {download.computed_sha256}
              </p>
            )}
          </div>
        )}

        {/* Source & Destination */}
        <div className="flex flex-col gap-2 text-[11px]">
          <div>
            <span style={{ color: 'var(--text-tertiary)' }}>Source URL</span>
            <p
              className="break-all font-mono text-[10px] mt-0.5"
              style={{ color: 'var(--text-secondary)' }}
            >
              {redactUrlForDisplay(download.url)}
            </p>
          </div>
          <div>
            <span style={{ color: 'var(--text-tertiary)' }}>Destination</span>
            <p
              className="break-all font-mono text-[10px] mt-0.5"
              style={{ color: 'var(--text-secondary)' }}
            >
              {download.destination_path}
            </p>
          </div>
        </div>

        {/* Open containing folder (never executes file) */}
        {state === 'completed' && (
          <button
            onClick={() => onOpenFolder(download.id)}
            className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] text-[12px] font-medium cursor-pointer"
            style={{
              background: 'var(--bg-sunken)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <FolderOpen size={14} strokeWidth={1.5} />
            Show in Folder
          </button>
        )}
      </div>
    </aside>
  );
}

function DetailItem({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col">
      <dt className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
        {label}
      </dt>
      <dd
        className={`truncate ${mono ? 'font-mono tabular-nums' : ''}`}
        style={{ color: 'var(--text-primary)' }}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}
