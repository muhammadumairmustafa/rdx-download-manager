import { Plus } from 'lucide-react';

interface TitleBarProps {
  onAddDownload: () => void;
}

export function TitleBar({ onAddDownload }: TitleBarProps) {
  return (
    <header
      className="flex items-center justify-between h-12 px-4 border-b no-select titlebar-drag shrink-0"
      style={{
        background: 'var(--bg-raised)',
        borderColor: 'var(--border)',
      }}
    >
      {/* App identity */}
      <div className="flex items-center gap-3 titlebar-no-drag">
        <h1
          className="font-semibold tracking-tight"
          style={{ fontSize: '15px', color: 'var(--text-primary)' }}
        >
          RDX
        </h1>
        <span
          className="text-[11px] px-1.5 py-0.5 rounded"
          style={{
            background: 'var(--bg-sunken)',
            color: 'var(--text-tertiary)',
          }}
        >
          v0.1.0
        </span>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 titlebar-no-drag">
        <button
          onClick={onAddDownload}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] text-[13px] font-medium transition-colors cursor-pointer"
          style={{
            background: 'var(--accent)',
            color: 'var(--text-inverse)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'var(--accent-hover)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'var(--accent)';
          }}
          title="Add new download (Ctrl+N)"
        >
          <Plus size={14} strokeWidth={2} />
          <span>Add URL</span>
        </button>
      </div>
    </header>
  );
}
