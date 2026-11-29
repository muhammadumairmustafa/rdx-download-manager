import { Plus, Plug } from 'lucide-react';
import type { BrowserBridgeStatus, NavigationView } from '../types';
import { Button } from './ui';

interface TitleBarProps {
  activeView: NavigationView;
  bridgeStatus: BrowserBridgeStatus | null;
  onNavigate: (view: NavigationView) => void;
  onAddDownload: () => void;
}

const viewTitles: Record<NavigationView, string> = {
  overview: 'Overview',
  downloads: 'Downloads',
  queue: 'Queue',
  completed: 'Completed',
  categories: 'Categories',
  browser: 'Browser Integration',
  settings: 'Settings',
};

export function TitleBar({
  activeView,
  bridgeStatus,
  onNavigate,
  onAddDownload,
}: TitleBarProps) {
  const bridgeReady = Boolean(
    bridgeStatus?.ipc_listening &&
      bridgeStatus.manifest_exists &&
      bridgeStatus.bridge_binary_exists
  );

  return (
    <header
      className="flex items-center justify-between h-11 px-3.5 border-b no-select titlebar-drag shrink-0"
      style={{
        background: 'var(--bg-sidebar)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Left identity & current workspace breadcrumb */}
      <div className="flex items-center gap-3 titlebar-no-drag min-w-0">
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="flex items-center gap-2 px-1.5 py-1 rounded-[var(--radius-md)] cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
          title="Go to Overview"
        >
          {/* Minimal crisp geometric vector emblem */}
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="1"
              y="1"
              width="16"
              height="16"
              rx="4"
              fill="var(--accent-light)"
              stroke="var(--accent-border)"
              strokeWidth="1.2"
            />
            <path
              d="M9 4.5V11.2M9 11.2L6.2 8.4M9 11.2L11.8 8.4M5.5 13.5H12.5"
              stroke="var(--accent-ink)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span
            className="font-semibold tracking-tight text-[13.5px]"
            style={{ color: 'var(--text-primary)', letterSpacing: '-0.02em' }}
          >
            RDX
          </span>
        </button>

        <span style={{ color: 'var(--border-strong)' }} aria-hidden="true">
          /
        </span>

        <span
          className="text-[12.5px] font-medium truncate"
          style={{ color: 'var(--text-secondary)' }}
        >
          {viewTitles[activeView]}
        </span>
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-2 titlebar-no-drag shrink-0">
        <button
          type="button"
          onClick={() => onNavigate('browser')}
          className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-md)] text-[11.5px] font-medium cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
          style={{
            background: 'var(--bg-sunken)',
            border: '1px solid var(--border)',
            color: bridgeReady ? 'var(--text-secondary)' : 'var(--text-tertiary)',
          }}
          title="Open Browser Integration Center"
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{
              background: bridgeReady
                ? 'var(--status-completed)'
                : bridgeStatus?.ipc_listening
                  ? 'var(--status-paused)'
                  : 'var(--text-tertiary)',
            }}
          />
          <Plug size={12} strokeWidth={1.75} />
          <span>{bridgeReady ? 'Extension Bridge Ready' : 'Browser Bridge'}</span>
        </button>

        <Button
          variant="primary"
          size="sm"
          icon={<Plus size={14} strokeWidth={2} />}
          onClick={onAddDownload}
          title="Add new download (Ctrl+N)"
        >
          Add Download
        </Button>
      </div>
    </header>
  );
}
