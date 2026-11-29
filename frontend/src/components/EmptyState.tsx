import type { ReactNode } from 'react';
import { FolderDown, Plus } from 'lucide-react';
import { Button } from './ui';

interface EmptyStateProps {
  icon?: ReactNode;
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  shortcut?: string;
}

export function EmptyState({
  icon,
  title = 'No downloads yet',
  description = 'Add an HTTP or HTTPS URL to begin a verified multi-connection transfer, or capture downloads from your browser.',
  actionLabel,
  onAction,
  shortcut = 'Ctrl+N',
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full min-h-[240px] gap-4 p-8 text-center">
      <div
        className="flex items-center justify-center w-12 h-12 rounded-[var(--radius-xl)]"
        style={{
          background: 'var(--bg-raised)',
          border: '1px solid var(--border)',
          color: 'var(--text-tertiary)',
        }}
      >
        {icon ?? <FolderDown size={22} strokeWidth={1.6} />}
      </div>

      <div className="max-w-sm">
        <h3
          className="font-semibold mb-1"
          style={{ fontSize: '14px', color: 'var(--text-primary)' }}
        >
          {title}
        </h3>
        <p
          className="text-[12.5px] leading-relaxed"
          style={{ color: 'var(--text-tertiary)' }}
        >
          {description}
        </p>
      </div>

      <div className="flex items-center gap-2.5">
        {actionLabel && onAction && (
          <Button
            variant="primary"
            size="sm"
            icon={<Plus size={13} strokeWidth={2} />}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        )}

        {shortcut && (
          <div
            className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-[var(--radius-md)]"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
              color: 'var(--text-tertiary)',
            }}
          >
            <kbd className="font-mono text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
              {shortcut}
            </kbd>
            <span>New download</span>
          </div>
        )}
      </div>
    </div>
  );
}
