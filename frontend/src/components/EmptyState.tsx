import { FolderDown } from 'lucide-react';

export function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-4 p-8">
      <div
        className="flex items-center justify-center w-16 h-16 rounded-full"
        style={{ background: 'var(--bg-sunken)' }}
      >
        <FolderDown
          size={28}
          strokeWidth={1.5}
          style={{ color: 'var(--text-tertiary)' }}
        />
      </div>

      <div className="text-center">
        <h2
          className="font-medium mb-1"
          style={{ fontSize: '14px', color: 'var(--text-primary)' }}
        >
          No downloads yet
        </h2>
        <p
          className="max-w-[280px]"
          style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}
        >
          Click <strong>Add URL</strong> to start your first download, or paste a URL from your clipboard.
        </p>
      </div>

      <div
        className="flex items-center gap-2 text-[11px] px-3 py-1.5 rounded-[var(--radius-md)]"
        style={{
          background: 'var(--bg-sunken)',
          color: 'var(--text-tertiary)',
        }}
      >
        <kbd className="px-1.5 py-0.5 rounded border text-[10px] font-mono"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--bg-raised)',
          }}
        >
          Ctrl+N
        </kbd>
        <span>Add a new download</span>
      </div>
    </div>
  );
}
