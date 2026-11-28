import { Activity } from 'lucide-react';
import { formatSpeed } from '../utils/format';

interface StatusBarProps {
  activeDownloads: number;
  totalSpeed: number;
  queuedCount: number;
}

export function StatusBar({ activeDownloads, totalSpeed, queuedCount }: StatusBarProps) {
  return (
    <footer
      className="flex items-center justify-between h-7 px-4 border-t no-select shrink-0"
      style={{
        background: 'var(--bg-raised)',
        borderColor: 'var(--border)',
        fontSize: '11px',
        color: 'var(--text-tertiary)',
      }}
    >
      <div className="flex items-center gap-4">
        <span className="flex items-center gap-1.5">
          <Activity size={12} strokeWidth={1.5} />
          {activeDownloads > 0
            ? `${activeDownloads} active`
            : 'No active downloads'}
        </span>
        {queuedCount > 0 && (
          <span>{queuedCount} queued</span>
        )}
      </div>

      <div className="flex items-center gap-4">
        {totalSpeed > 0 && (
          <span>↓ {formatSpeed(totalSpeed)}</span>
        )}
      </div>
    </footer>
  );
}
