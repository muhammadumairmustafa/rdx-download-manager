import {
  ArrowDown,
  ArrowUp,
  FileDown,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Download, ProgressSnapshot } from '../types';
import {
  formatBytes,
  formatEta,
  formatSpeed,
  progressRatio,
  stateBgColor,
  stateColor,
  stateLabel,
  truncateFilename,
} from '../utils/format';

interface DownloadRowProps {
  download: Download;
  liveProgress?: ProgressSnapshot;
  selected?: boolean;
  showReorder?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onSelect?: (id: string) => void;
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
  onCancel?: (id: string) => void;
  onRetry?: (id: string) => void;
  onRemove?: (id: string) => void;
  onMoveUp?: (id: string) => void;
  onMoveDown?: (id: string) => void;
}

export function DownloadRow({
  download,
  liveProgress,
  selected = false,
  showReorder = false,
  canMoveUp = false,
  canMoveDown = false,
  onSelect,
  onPause,
  onResume,
  onCancel,
  onRetry,
  onRemove,
  onMoveUp,
  onMoveDown,
}: DownloadRowProps) {
  const state = liveProgress?.state ?? download.state;
  const downloadedBytes = liveProgress?.downloaded_bytes ?? download.downloaded_bytes;
  const totalBytes = liveProgress?.total_bytes ?? download.total_bytes;
  const speed = liveProgress?.speed_bytes_per_sec ?? 0;
  const eta = liveProgress?.eta_seconds ?? null;

  const ratio = progressRatio(downloadedBytes, totalBytes);
  const isActive = ['downloading', 'probing', 'retrying', 'verifying'].includes(state);
  const isQueued = state === 'queued';
  const isPaused = state === 'paused';
  const isFailed = state === 'failed';
  const isTerminal = ['completed', 'cancelled', 'failed'].includes(state);
  const color = stateColor(state);

  return (
    <div
      className="group flex items-center gap-3 px-4 py-2 border-b transition-colors cursor-pointer"
      style={{
        borderColor: 'var(--border)',
        minHeight: '56px',
        background: selected ? 'var(--accent-light)' : 'transparent',
      }}
      onClick={() => onSelect?.(download.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect?.(download.id);
        }
      }}
      tabIndex={0}
      role="row"
      aria-selected={selected}
      aria-label={`${download.display_name} — ${stateLabel(state)}`}
    >
      {/* File icon + Status dot */}
      <div className="relative shrink-0">
        <FileDown size={20} strokeWidth={1.5} style={{ color: 'var(--text-tertiary)' }} />
        <div
          className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2"
          style={{
            background: color,
            borderColor: 'var(--bg-raised)',
          }}
          title={stateLabel(state)}
        />
      </div>

      {/* File info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span
            className="font-medium truncate"
            style={{ fontSize: '13px', color: 'var(--text-primary)' }}
            title={download.display_name}
          >
            {truncateFilename(download.display_name, 52)}
          </span>
          <span
            className="shrink-0 text-[11px] px-1.5 py-0.5 rounded-[var(--radius-sm)] font-medium"
            style={{
              background: stateBgColor(state),
              color,
            }}
          >
            {stateLabel(state)}
          </span>
        </div>

        {/* Progress bar (only when total is known and not completed) */}
        {ratio !== null && state !== 'completed' && (
          <div
            className="w-full h-[3px] rounded-full overflow-hidden mt-1"
            style={{ background: 'var(--border)' }}
          >
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${(ratio * 100).toFixed(1)}%`,
                background: color,
                transitionDuration: 'var(--duration-normal)',
              }}
            />
          </div>
        )}

        {/* Indeterminate bar when downloading with unknown Content-Length */}
        {ratio === null && isActive && (
          <div
            className="w-full h-[3px] rounded-full overflow-hidden mt-1"
            style={{ background: 'var(--border)' }}
          >
            <div
              className="h-full w-1/3 rounded-full animate-pulse"
              style={{ background: color }}
            />
          </div>
        )}

        {/* Error message */}
        {isFailed && download.error_message && (
          <p
            className="text-[11px] mt-0.5 truncate"
            style={{ color: 'var(--status-failed)' }}
            title={download.error_message}
          >
            {download.error_message}
          </p>
        )}
      </div>

      {/* Size + Speed + ETA (tabular-nums prevents jitter) */}
      <div
        className="flex items-center gap-3 shrink-0 text-right tabular-nums"
        style={{ fontSize: '12px', color: 'var(--text-secondary)' }}
      >
        <span className="w-[116px] text-right truncate">
          {totalBytes
            ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`
            : downloadedBytes > 0
              ? formatBytes(downloadedBytes)
              : '—'}
        </span>

        <span className="hidden sm:inline-block w-[76px] text-right">
          {state === 'downloading' ? formatSpeed(speed) : ''}
        </span>

        <span className="hidden md:inline-block w-[52px] text-right">
          {state === 'downloading' ? formatEta(eta) : ''}
        </span>
      </div>

      {/* Row Actions */}
      <div className="flex items-center gap-0.5 shrink-0 opacity-85 group-hover:opacity-100 focus-within:opacity-100">
        {showReorder && (
          <>
            <ActionButton
              icon={ArrowUp}
              label="Move up in queue"
              disabled={!canMoveUp}
              onClick={() => onMoveUp?.(download.id)}
            />
            <ActionButton
              icon={ArrowDown}
              label="Move down in queue"
              disabled={!canMoveDown}
              onClick={() => onMoveDown?.(download.id)}
            />
          </>
        )}
        {(isActive || isQueued) && onPause && (
          <ActionButton icon={Pause} label="Pause" onClick={() => onPause(download.id)} />
        )}
        {isPaused && onResume && (
          <ActionButton icon={Play} label="Resume" onClick={() => onResume(download.id)} />
        )}
        {(isFailed || state === 'cancelled') && onRetry && (
          <ActionButton icon={RefreshCw} label="Retry" onClick={() => onRetry(download.id)} />
        )}
        {!isTerminal && state !== 'cancelling' && onCancel && (
          <ActionButton
            icon={X}
            label="Cancel"
            onClick={() => onCancel(download.id)}
            destructive
          />
        )}
        {isTerminal && onRemove && (
          <ActionButton
            icon={Trash2}
            label="Remove from list"
            onClick={() => onRemove(download.id)}
          />
        )}
      </div>
    </div>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  destructive = false,
  disabled = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="p-1.5 rounded-[var(--radius-sm)] transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-default"
      style={{
        color: destructive ? 'var(--status-failed)' : 'var(--text-secondary)',
      }}
      onMouseEnter={(e) => {
        if (!disabled) {
          e.currentTarget.style.background = destructive
            ? 'var(--status-failed-bg)'
            : 'var(--bg-sunken)';
        }
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'transparent';
      }}
      title={label}
      aria-label={label}
    >
      <Icon size={14} strokeWidth={1.5} />
    </button>
  );
}
