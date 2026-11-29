import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Download, ProgressSnapshot } from '../types';
import {
  categoryLabel,
  extractDomain,
  formatBytes,
  formatEta,
  formatProgress,
  formatSpeed,
  formatTimestamp,
  progressRatio,
  redactUrl,
  stateColor,
} from '../utils/format';
import { Button, FileTypeIcon, Input, ProgressBar, StatusIndicator } from './ui';

interface DownloadDetailsPanelProps {
  download: Download;
  liveProgress?: ProgressSnapshot;
  onClose: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onOpenFolder: (id: string) => void;
  onSetSpeedLimit: (id: string, limitBytesPerSec: number | null) => Promise<void>;
}

export function DownloadDetailsPanel({
  download,
  liveProgress,
  onClose,
  onPause,
  onResume,
  onRetry,
  onOpenFolder,
  onSetSpeedLimit,
}: DownloadDetailsPanelProps) {
  const [speedInput, setSpeedInput] = useState<string>('');
  const [savingLimit, setSavingLimit] = useState(false);
  const [revealUrl, setRevealUrl] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    setSpeedInput(
      download.speed_limit_bytes_per_sec
        ? String(Math.round(download.speed_limit_bytes_per_sec / 1024))
        : ''
    );
    setRevealUrl(false);
  }, [download.id, download.speed_limit_bytes_per_sec]);

  const downloadedBytes = liveProgress?.downloaded_bytes ?? download.downloaded_bytes;
  const totalBytes = liveProgress?.total_bytes ?? download.total_bytes;
  const speed = liveProgress?.speed_bytes_per_sec ?? 0;
  const eta = liveProgress?.eta_seconds ?? null;
  const state = liveProgress?.state ?? download.state;
  const activeConns = liveProgress?.active_connections ?? 0;

  const ratio = progressRatio(downloadedBytes, totalBytes);
  const percentText = formatProgress(downloadedBytes, totalBytes);
  const isActive = ['downloading', 'probing', 'retrying', 'verifying'].includes(state);
  const isPaused = state === 'paused';
  const isFailed = state === 'failed';
  const isCompleted = state === 'completed';

  const copyText = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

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

  // Derive honest integrity status without guessing
  const integrityStatus = (() => {
    if (download.expected_sha256 && download.computed_sha256) {
      const match =
        download.expected_sha256.toLowerCase() ===
        download.computed_sha256.toLowerCase();
      return match
        ? {
            label: 'Verified Match',
            tone: 'var(--status-completed)',
            icon: ShieldCheck,
            detail: 'Computed SHA-256 matches expected digest.',
          }
        : {
            label: 'Digest Mismatch',
            tone: 'var(--status-failed)',
            icon: ShieldAlert,
            detail: 'Computed SHA-256 does not match expected digest.',
          };
    }
    if (download.computed_sha256) {
      return {
        label: 'SHA-256 Computed',
        tone: 'var(--status-completed)',
        icon: ShieldCheck,
        detail: 'Hash computed on completion (no expected digest supplied).',
      };
    }
    if (download.expected_sha256) {
      return {
        label: 'Awaiting Completion',
        tone: 'var(--status-active)',
        icon: ShieldCheck,
        detail: 'Expected digest will be verified once transfer completes.',
      };
    }
    return {
      label: 'Not Available',
      tone: 'var(--text-tertiary)',
      icon: ShieldCheck,
      detail: 'No SHA-256 hash recorded yet.',
    };
  })();

  const IntegrityIcon = integrityStatus.icon;

  return (
    <aside
      className="fixed right-0 top-11 bottom-7 z-30 w-[310px] sm:w-[340px] lg:static lg:z-auto border-l flex flex-col lg:h-full shrink-0 overflow-hidden"
      style={{
        background: 'var(--bg-sidebar)',
        borderColor: 'var(--border)',
        boxShadow: 'var(--shadow-lg)',
      }}
      aria-label="Download inspector"
    >
      {/* Inspector Header */}
      <div
        className="flex items-center justify-between px-4 py-2.5 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <span
          className="text-[12px] font-semibold tracking-tight"
          style={{ color: 'var(--text-secondary)' }}
        >
          Inspector
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-[var(--radius-sm)] cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
          style={{ color: 'var(--text-tertiary)' }}
          aria-label="Close inspector"
        >
          <X size={15} strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        {/* Identity Summary */}
        <div
          className="p-3 rounded-[var(--radius-lg)] flex flex-col gap-2.5"
          style={{
            background: 'var(--bg-raised)',
            border: '1px solid var(--border)',
          }}
        >
          <div className="flex items-start gap-2.5">
            <div
              className="flex items-center justify-center w-9 h-9 rounded-[var(--radius-md)] shrink-0 mt-0.5"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
              }}
            >
              <FileTypeIcon
                category={download.category}
                filename={download.display_name}
                size={18}
              />
            </div>
            <div className="min-w-0 flex-1">
              <h3
                className="font-semibold text-[13px] break-all leading-snug"
                style={{ color: 'var(--text-primary)' }}
              >
                {download.display_name}
              </h3>
              <p
                className="text-[11.5px] font-mono truncate mt-0.5"
                style={{ color: 'var(--text-tertiary)' }}
              >
                {extractDomain(download.url)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <StatusIndicator state={state} />
            <span
              className="text-[11px] px-1.5 py-0.5 rounded-[var(--radius-sm)]"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {download.supports_ranges === true
                ? `Ranged · ${download.connection_count} conn`
                : download.supports_ranges === false
                  ? 'Single-stream'
                  : 'Pending probe'}
            </span>
            <span
              className="text-[11px] px-1.5 py-0.5 rounded-[var(--radius-sm)]"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-tertiary)',
              }}
            >
              {categoryLabel(download.category)}
            </span>
          </div>

          {/* Progress summary */}
          <div className="pt-1 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11.5px] tabular-nums">
              <span style={{ color: 'var(--text-secondary)' }}>
                {totalBytes
                  ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`
                  : `${formatBytes(downloadedBytes)} transferred`}
              </span>
              <span
                className="font-mono font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                {percentText ?? (totalBytes === null ? 'Unknown total' : '—')}
              </span>
            </div>
            <ProgressBar
              ratio={isCompleted ? 1 : ratio}
              indeterminate={ratio === null && isActive}
              color={stateColor(state)}
              height={4}
            />
          </div>

          {/* Contextual Controls */}
          <div className="flex items-center gap-2 pt-1">
            {(isActive || state === 'queued') && (
              <Button
                variant="secondary"
                size="xs"
                icon={<Pause size={12} />}
                onClick={() => onPause(download.id)}
              >
                Pause
              </Button>
            )}
            {isPaused && (
              <Button
                variant="primary"
                size="xs"
                icon={<Play size={12} />}
                onClick={() => onResume(download.id)}
              >
                Resume
              </Button>
            )}
            {(isFailed || state === 'cancelled') && (
              <Button
                variant="primary"
                size="xs"
                icon={<RefreshCw size={12} />}
                onClick={() => onRetry(download.id)}
              >
                Retry
              </Button>
            )}
            {isCompleted && (
              <Button
                variant="primary"
                size="xs"
                icon={<FolderOpen size={12} />}
                onClick={() => onOpenFolder(download.id)}
              >
                Show in Folder
              </Button>
            )}
          </div>
        </div>

        {/* Fallback or Error Banners */}
        {download.fallback_reason && (
          <div
            className="p-2.5 rounded-[var(--radius-md)] text-[11.5px] flex items-start gap-2"
            style={{
              background: 'var(--status-paused-bg)',
              border: '1px solid var(--status-paused-border)',
              color: 'var(--text-primary)',
            }}
          >
            <AlertTriangle
              size={14}
              className="shrink-0 mt-0.5"
              style={{ color: 'var(--status-paused)' }}
            />
            <span>{download.fallback_reason}</span>
          </div>
        )}

        {isFailed && download.error_message && (
          <div
            className="p-3 rounded-[var(--radius-md)] flex flex-col gap-1.5"
            style={{
              background: 'var(--status-failed-bg)',
              border: '1px solid var(--status-failed-border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11.5px] font-semibold"
                style={{ color: 'var(--status-failed)' }}
              >
                Transfer Error
              </span>
              {download.error_code && (
                <span
                  className="text-[10.5px] font-mono"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  {download.error_code}
                </span>
              )}
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-primary)' }}>
              {download.error_message}
            </p>
            {download.retry_count > 0 && (
              <span className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                Transient retries attempted: {download.retry_count}
              </span>
            )}
          </div>
        )}

        {/* Real Transfer Metrics */}
        <SectionBlock title="Transfer Metrics">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[12px]">
            <DetailItem
              label="Live Speed"
              value={state === 'downloading' ? formatSpeed(speed) : '—'}
              mono
            />
            <DetailItem
              label="Estimated ETA"
              value={state === 'downloading' ? formatEta(eta) : '—'}
              mono
            />
            <DetailItem
              label="Connections"
              value={
                state === 'downloading'
                  ? `${activeConns} active / ${download.connection_count} max`
                  : `${download.connection_count} configured`
              }
              mono
            />
            <DetailItem
              label="Content-Type"
              value={download.content_type || 'Unavailable'}
            />
            <DetailItem label="Created" value={formatTimestamp(download.created_at)} />
            <DetailItem
              label="Completed"
              value={download.completed_at ? formatTimestamp(download.completed_at) : '—'}
            />
          </dl>
        </SectionBlock>

        {/* Per-Connection / Chunk Progress */}
        <SectionBlock
          title={`Connections / Chunks (${download.chunks.length})`}
        >
          {download.chunks.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {/* Visual strip */}
              <div className="flex gap-1 h-2">
                {download.chunks.map((c) => {
                  const expected = c.range_end - c.range_start + 1;
                  const pct =
                    expected > 0
                      ? Math.min(100, (c.committed_bytes / expected) * 100)
                      : 0;
                  return (
                    <div
                      key={c.chunk_index}
                      className="flex-1 rounded-[2px] overflow-hidden"
                      style={{ background: 'var(--bg-surface-active)' }}
                      title={`Chunk ${c.chunk_index + 1}: ${pct.toFixed(1)}%`}
                    >
                      <div
                        className="h-full"
                        style={{
                          width: `${pct}%`,
                          background:
                            pct >= 100
                              ? 'var(--status-completed)'
                              : c.status === 'failed'
                                ? 'var(--status-failed)'
                                : 'var(--status-active)',
                        }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Per-chunk numerical rows */}
              <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto pr-1">
                {download.chunks.map((c) => {
                  const expected = c.range_end - c.range_start + 1;
                  const ratioChunk = expected > 0 ? c.committed_bytes / expected : 0;
                  return (
                    <div
                      key={c.chunk_index}
                      className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                    >
                      <span style={{ color: 'var(--text-tertiary)' }}>
                        #{c.chunk_index + 1}
                      </span>
                      <span
                        className="truncate flex-1"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {formatBytes(c.committed_bytes)} / {formatBytes(expected)}
                      </span>
                      <span
                        style={{
                          color:
                            ratioChunk >= 1
                              ? 'var(--status-completed)'
                              : 'var(--text-primary)',
                        }}
                      >
                        {(Math.min(1, ratioChunk) * 100).toFixed(0)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
              {download.supports_ranges === false
                ? 'Unavailable — server did not verify HTTP 206 byte ranges (using single stream).'
                : 'No chunk segments recorded yet.'}
            </p>
          )}
        </SectionBlock>

        {/* Per-download Speed Cap */}
        {!isCompleted && state !== 'cancelled' && (
          <SectionBlock title="Bandwidth Limit">
            <form onSubmit={handleApplySpeedLimit} className="flex items-center gap-2">
              <Input
                id="dl-speed-limit"
                type="number"
                min={0}
                mono
                value={speedInput}
                onChange={(e) => setSpeedInput(e.target.value)}
                placeholder="Unlimited (KB/s)"
                aria-label="Download speed limit in KB per second"
              />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                loading={savingLimit}
              >
                {savingLimit ? 'Saving' : 'Apply'}
              </Button>
            </form>
          </SectionBlock>
        )}

        {/* Integrity Verification */}
        <SectionBlock title="Integrity Verification (SHA-256)">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 text-[12px] font-medium">
              <IntegrityIcon size={14} style={{ color: integrityStatus.tone }} />
              <span style={{ color: integrityStatus.tone }}>
                {integrityStatus.label}
              </span>
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
              {integrityStatus.detail}
            </p>
            {download.computed_sha256 && (
              <div
                className="flex items-center justify-between gap-2 p-2 rounded-[var(--radius-sm)] font-mono text-[10.5px]"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span className="break-all select-all">
                  {download.computed_sha256}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('sha', download.computed_sha256!)}
                  className="p-1 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--bg-surface-hover)] shrink-0"
                  aria-label="Copy SHA-256 digest"
                >
                  {copiedField === 'sha' ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
            )}
          </div>
        </SectionBlock>

        {/* Source & Destination Paths */}
        <SectionBlock title="Locations">
          <div className="flex flex-col gap-3 text-[11.5px]">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span style={{ color: 'var(--text-tertiary)' }}>Source URL</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setRevealUrl((v) => !v)}
                    className="p-1 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                    style={{ color: 'var(--text-tertiary)' }}
                    title={revealUrl ? 'Hide query string' : 'Reveal full URL'}
                    aria-label={revealUrl ? 'Hide query string' : 'Reveal full URL'}
                  >
                    {revealUrl ? <EyeOff size={12} /> : <Eye size={12} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText('url', download.url)}
                    className="p-1 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                    style={{ color: 'var(--text-tertiary)' }}
                    title="Copy source URL"
                    aria-label="Copy source URL"
                  >
                    {copiedField === 'url' ? <Check size={12} /> : <Copy size={12} />}
                  </button>
                </div>
              </div>
              <p
                className="font-mono text-[10.5px] break-all p-2 rounded-[var(--radius-sm)]"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                {revealUrl ? download.url : redactUrl(download.url)}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span style={{ color: 'var(--text-tertiary)' }}>Destination Path</span>
                <button
                  type="button"
                  onClick={() => void copyText('dest', download.destination_path)}
                  className="p-1 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                  style={{ color: 'var(--text-tertiary)' }}
                  title="Copy destination path"
                  aria-label="Copy destination path"
                >
                  {copiedField === 'dest' ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
              <p
                className="font-mono text-[10.5px] break-all p-2 rounded-[var(--radius-sm)]"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                {download.destination_path}
              </p>
            </div>
          </div>
        </SectionBlock>
      </div>
    </aside>
  );
}

function SectionBlock({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="p-3 rounded-[var(--radius-lg)] flex flex-col gap-2.5"
      style={{
        background: 'var(--bg-raised)',
        border: '1px solid var(--border)',
      }}
    >
      <h4
        className="text-[11px] font-semibold uppercase tracking-[0.05em]"
        style={{ color: 'var(--text-tertiary)' }}
      >
        {title}
      </h4>
      {children}
    </section>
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
    <div className="flex flex-col min-w-0">
      <dt className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
        {label}
      </dt>
      <dd
        className={`truncate mt-0.5 ${mono ? 'font-mono tabular-nums text-[11.5px]' : 'text-[12px]'}`}
        style={{ color: 'var(--text-primary)' }}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}
