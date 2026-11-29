import {
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Download, ProgressSnapshot } from '../types';
import {
  categoryLabel,
  extractDomain,
  formatBytes,
  formatEta,
  formatProgress,
  formatSpeed,
  progressRatio,
  stateColor,
  stateLabel,
  truncateFilename,
} from '../utils/format';
import { FileTypeIcon, ProgressBar, StatusIndicator } from './ui';

interface DownloadRowProps {
  download: Download;
  liveProgress?: ProgressSnapshot;
  selected?: boolean;
  showReorder?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onSelect?: (id: string) => void;
  onContextMenu?: (e: React.MouseEvent, download: Download) => void;
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
  onCancel?: (id: string) => void;
  onRetry?: (id: string) => void;
  onRemove?: (id: string) => void;
  onOpenFolder?: (id: string) => void;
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
  onContextMenu,
  onPause,
  onResume,
  onCancel,
  onRetry,
  onRemove,
  onOpenFolder,
  onMoveUp,
  onMoveDown,
}: DownloadRowProps) {
  const state = liveProgress?.state ?? download.state;
  const downloadedBytes = liveProgress?.downloaded_bytes ?? download.downloaded_bytes;
  const totalBytes = liveProgress?.total_bytes ?? download.total_bytes;
  const speed = liveProgress?.speed_bytes_per_sec ?? 0;
  const eta = liveProgress?.eta_seconds ?? null;

  const ratio = progressRatio(downloadedBytes, totalBytes);
  const percentText = formatProgress(downloadedBytes, totalBytes);
  const domain = extractDomain(download.url);

  const isActive = ['downloading', 'probing', 'retrying', 'verifying'].includes(state);
  const isQueued = state === 'queued' || state === 'created';
  const isPaused = state === 'paused';
  const isFailed = state === 'failed';
  const isCompleted = state === 'completed';
  const isCancelled = state === 'cancelled' || state === 'cancelling';
  const isTerminal = ['completed', 'cancelled', 'failed'].includes(state);
  const color = stateColor(state);

  return (
    <div
      className="group flex items-center gap-3 px-4 py-2.5 border-b transition-colors duration-100 cursor-pointer hover:bg-[var(--bg-surface-hover)]"
      style={{
        borderColor: 'var(--border)',
        background: selected ? 'var(--bg-row-selected)' : 'transparent',
        opacity: isCancelled ? 0.72 : 1,
      }}
      onClick={() => onSelect?.(download.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu?.(e, download);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSelect?.(download.id);
        } else if (e.key === ' ') {
          e.preventDefault();
          if ((isActive || isQueued) && onPause) onPause(download.id);
          else if (isPaused && onResume) onResume(download.id);
          else onSelect?.(download.id);
        }
      }}
      tabIndex={0}
      role="row"
      aria-selected={selected}
      aria-label={`${download.display_name} — ${stateLabel(state)}`}
    >
      {/* File Type Icon + Quiet Status Dot */}
      <div
        className="relative flex items-center justify-center w-9 h-9 rounded-[var(--radius-md)] shrink-0"
        style={{
          background: selected ? 'var(--accent-light)' : 'var(--bg-sunken)',
          border: `1px solid ${selected ? 'var(--accent-border)' : 'var(--border)'}`,
        }}
      >
        <FileTypeIcon
          category={download.category}
          filename={download.display_name}
          size={17}
        />
        <span
          className="absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full border-2"
          style={{
            background: color,
            borderColor: 'var(--bg)',
          }}
          title={stateLabel(state)}
        />
      </div>

      {/* Primary File Details + Progress */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="font-medium truncate text-[13px]"
            style={{ color: 'var(--text-primary)' }}
            title={download.display_name}
          >
            {truncateFilename(download.display_name, 56)}
          </span>
          <StatusIndicator state={state} />
          {showReorder && (
            <span
              className="text-[10.5px] font-mono tabular-nums px-1.5 py-0.5 rounded-[var(--radius-sm)] shrink-0"
              style={{
                background: 'var(--bg-sunken)',
                color: 'var(--text-tertiary)',
                border: '1px solid var(--border)',
              }}
              title="Queue position"
            >
              #{download.queue_position + 1}
            </span>
          )}
        </div>

        <div
          className="flex items-center gap-2 mt-0.5 text-[11.5px] min-w-0"
          style={{ color: 'var(--text-tertiary)' }}
        >
          <span className="truncate font-mono text-[11px]" title={domain}>
            {domain}
          </span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{categoryLabel(download.category)}</span>
          {download.supports_ranges === true && state === 'downloading' && (
            <>
              <span aria-hidden="true" className="hidden md:inline">
                ·
              </span>
              <span className="hidden md:inline shrink-0 tabular-nums">
                {liveProgress?.active_connections ?? download.connection_count} conn
              </span>
            </>
          )}
          {percentText && state !== 'completed' && (
            <>
              <span aria-hidden="true">·</span>
              <span
                className="shrink-0 tabular-nums font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                {percentText}
              </span>
            </>
          )}
        </div>

        {/* Determinate / Indeterminate Progress Bar */}
        {!isCompleted && !isCancelled && !isFailed && (
          <div className="mt-1.5">
            <ProgressBar
              ratio={ratio}
              indeterminate={ratio === null && isActive}
              color={color}
              height={3}
            />
          </div>
        )}

        {/* Real failure error line */}
        {isFailed && download.error_message && (
          <p
            className="text-[11.5px] mt-1 truncate"
            style={{ color: 'var(--status-failed)' }}
            title={download.error_message}
          >
            {download.error_code ? `[${download.error_code}] ` : ''}
            {download.error_message}
          </p>
        )}
      </div>

      {/* Metrics Columns (Strict Tabular Numerals) */}
      <div
        className="flex items-center gap-3 lg:gap-4 shrink-0 text-right tabular-nums text-[12px]"
        style={{ color: 'var(--text-secondary)' }}
      >
        <div className="w-[104px] lg:w-[128px] text-right truncate">
          {totalBytes ? (
            <span>
              <span style={{ color: 'var(--text-primary)' }}>
                {formatBytes(downloadedBytes)}
              </span>
              <span style={{ color: 'var(--text-tertiary)' }}>
                {' '}
                / {formatBytes(totalBytes)}
              </span>
            </span>
          ) : downloadedBytes > 0 ? (
            <span style={{ color: 'var(--text-primary)' }}>
              {formatBytes(downloadedBytes)}
            </span>
          ) : (
            <span style={{ color: 'var(--text-tertiary)' }}>—</span>
          )}
        </div>

        <span
          className="hidden sm:inline-block w-[76px] lg:w-[82px] text-right font-mono text-[11.5px]"
          style={{
            color:
              state === 'downloading' && speed > 0
                ? 'var(--status-active)'
                : 'var(--text-tertiary)',
          }}
        >
          {state === 'downloading' ? formatSpeed(speed) : '—'}
        </span>

        <span
          className="hidden md:inline-block w-[52px] lg:w-[56px] text-right font-mono text-[11.5px]"
          style={{ color: 'var(--text-tertiary)' }}
        >
          {state === 'downloading' ? formatEta(eta) : '—'}
        </span>
      </div>

      {/* Row Quick Actions */}
      <div
        className="flex items-center justify-end gap-0.5 sm:gap-1 w-[72px] sm:w-[96px] shrink-0 opacity-85 group-hover:opacity-100 focus-within:opacity-100"
        onClick={(e) => e.stopPropagation()}
      >
        {showReorder && (
          <>
            <RowActionButton
              icon={ArrowUp}
              label="Move up in queue"
              disabled={!canMoveUp}
              onClick={() => onMoveUp?.(download.id)}
            />
            <RowActionButton
              icon={ArrowDown}
              label="Move down in queue"
              disabled={!canMoveDown}
              onClick={() => onMoveDown?.(download.id)}
            />
          </>
        )}

        {(isActive || isQueued) && onPause && (
          <RowActionButton
            icon={Pause}
            label="Pause download"
            onClick={() => onPause(download.id)}
          />
        )}

        {isPaused && onResume && (
          <RowActionButton
            icon={Play}
            label="Resume download"
            onClick={() => onResume(download.id)}
          />
        )}

        {(isFailed || state === 'cancelled') && onRetry && (
          <RowActionButton
            icon={RefreshCw}
            label="Retry download"
            onClick={() => onRetry(download.id)}
          />
        )}

        {isCompleted && onOpenFolder && (
          <RowActionButton
            icon={FolderOpen}
            label="Show in folder"
            onClick={() => onOpenFolder(download.id)}
          />
        )}

        {!isTerminal && state !== 'cancelling' && onCancel && (
          <RowActionButton
            icon={X}
            label="Cancel download"
            destructive
            onClick={() => onCancel(download.id)}
          />
        )}

        {isTerminal && onRemove && (
          <RowActionButton
            icon={Trash2}
            label="Remove record"
            destructive
            onClick={() => onRemove(download.id)}
          />
        )}
      </div>
    </div>
  );
}

function RowActionButton({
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
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="p-1.5 rounded-[var(--radius-sm)] transition-colors duration-100 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed hover:bg-[var(--bg-surface-active)]"
      style={{
        color: destructive ? 'var(--status-failed)' : 'var(--text-secondary)',
      }}
    >
      <Icon size={14} strokeWidth={1.75} />
    </button>
  );
}
