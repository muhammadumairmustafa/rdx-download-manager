import { Activity, ArrowDown, Gauge, Plug } from 'lucide-react';
import type { BrowserBridgeStatus } from '../types';
import { formatSpeed } from '../utils/format';

interface StatusBarProps {
  activeDownloads: number;
  totalSpeed: number;
  queuedCount: number;
  globalSpeedLimit: number | null;
  bridgeStatus: BrowserBridgeStatus | null;
}

export function StatusBar({
  activeDownloads,
  totalSpeed,
  queuedCount,
  globalSpeedLimit,
  bridgeStatus,
}: StatusBarProps) {
  return (
    <footer
      className="flex items-center justify-between h-7 px-3.5 border-t no-select shrink-0"
      style={{
        background: 'var(--bg-sidebar)',
        borderColor: 'var(--border)',
        fontSize: '11px',
        color: 'var(--text-tertiary)',
      }}
    >
      <div className="flex items-center gap-4 tabular-nums min-w-0">
        <span className="flex items-center gap-1.5">
          <Activity
            size={12}
            strokeWidth={1.75}
            style={{
              color:
                activeDownloads > 0 ? 'var(--status-active)' : 'var(--text-tertiary)',
            }}
          />
          <span>
            {activeDownloads > 0
              ? `${activeDownloads} active`
              : 'Idle'}
          </span>
        </span>

        {queuedCount > 0 && <span>{queuedCount} queued</span>}

        {globalSpeedLimit && (
          <span className="hidden sm:inline-flex items-center gap-1">
            <Gauge size={11} strokeWidth={1.75} />
            Cap {formatSpeed(globalSpeedLimit)}
          </span>
        )}
      </div>

      <div className="flex items-center gap-4 tabular-nums shrink-0">
        <span className="hidden md:inline-flex items-center gap-1.5">
          <Plug size={11} strokeWidth={1.75} />
          {bridgeStatus?.ipc_listening && bridgeStatus.ipc_port
            ? `IPC 127.0.0.1:${bridgeStatus.ipc_port}`
            : 'Bridge inactive'}
        </span>

        <span
          className="inline-flex items-center gap-1 font-mono"
          style={{
            color: totalSpeed > 0 ? 'var(--status-active)' : 'var(--text-tertiary)',
          }}
        >
          <ArrowDown size={11} strokeWidth={1.75} />
          {totalSpeed > 0 ? formatSpeed(totalSpeed) : '0 B/s'}
        </span>
      </div>
    </footer>
  );
}
