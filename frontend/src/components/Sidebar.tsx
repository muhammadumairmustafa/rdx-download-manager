import {
  CheckCircle2,
  Compass,
  Download,
  FolderKanban,
  Gauge,
  LayoutGrid,
  ListOrdered,
  Plug,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import type { AppConfig, NavigationView } from '../types';
import { formatSpeed } from '../utils/format';

interface SidebarProps {
  activeView: NavigationView;
  onNavigate: (view: NavigationView) => void;
  counts: {
    all: number;
    active: number;
    queued: number;
    completed: number;
  };
  bridgeReady: boolean;
  config: AppConfig | null;
}

interface NavItem {
  id: NavigationView;
  label: string;
  icon: LucideIcon;
  badge?: number;
  badgeActive?: boolean;
  dotColor?: string;
}

export function Sidebar({
  activeView,
  onNavigate,
  counts,
  bridgeReady,
  config,
}: SidebarProps) {
  const workspaceItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    {
      id: 'downloads',
      label: 'Downloads',
      icon: Download,
      badge: counts.all > 0 ? counts.all : undefined,
      badgeActive: counts.active > 0,
    },
    {
      id: 'queue',
      label: 'Queue',
      icon: ListOrdered,
      badge: counts.queued > 0 ? counts.queued : undefined,
    },
    {
      id: 'completed',
      label: 'Completed',
      icon: CheckCircle2,
      badge: counts.completed > 0 ? counts.completed : undefined,
    },
  ];

  const organizeItems: NavItem[] = [
    { id: 'categories', label: 'Categories', icon: FolderKanban },
  ];

  const systemItems: NavItem[] = [
    {
      id: 'browser',
      label: 'Browser Integration',
      icon: Plug,
      dotColor: bridgeReady ? 'var(--status-completed)' : 'var(--status-paused)',
    },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const renderGroup = (title: string, items: NavItem[]) => (
    <div className="flex flex-col gap-0.5">
      <div
        className="px-2.5 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em]"
        style={{ color: 'var(--text-muted)' }}
      >
        {title}
      </div>
      {items.map((item) => {
        const isActive = activeView === item.id;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            aria-current={isActive ? 'page' : undefined}
            className="flex items-center justify-between gap-2 px-2.5 h-8 rounded-[var(--radius-md)] text-left transition-colors duration-150 cursor-pointer hover:bg-[var(--bg-surface-hover)]"
            style={{
              background: isActive ? 'var(--accent-light)' : 'transparent',
              border: isActive
                ? '1px solid var(--accent-border)'
                : '1px solid transparent',
              color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontWeight: isActive ? 500 : 400,
              fontSize: '12.5px',
            }}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon
                size={15}
                strokeWidth={isActive ? 2 : 1.65}
                style={{
                  color: isActive ? 'var(--accent-ink)' : 'var(--text-tertiary)',
                  flexShrink: 0,
                }}
              />
              <span className="truncate">{item.label}</span>
            </span>

            {item.badge !== undefined ? (
              <span
                className="text-[11px] tabular-nums px-1.5 py-0.5 leading-none rounded-[var(--radius-sm)] shrink-0"
                style={{
                  background: item.badgeActive
                    ? 'var(--status-active-bg)'
                    : 'var(--bg-sunken)',
                  color: item.badgeActive
                    ? 'var(--status-active)'
                    : 'var(--text-tertiary)',
                }}
              >
                {item.badge}
              </span>
            ) : item.dotColor ? (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: item.dotColor }}
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );

  return (
    <aside
      className="flex flex-col justify-between w-[180px] lg:w-[204px] border-r no-select shrink-0"
      style={{
        borderColor: 'var(--border)',
        background: 'var(--bg-sidebar)',
      }}
      role="navigation"
      aria-label="Primary navigation"
    >
      <div className="flex flex-col gap-3 p-2.5 overflow-y-auto">
        {renderGroup('Workspace', workspaceItems)}
        {renderGroup('Library', organizeItems)}
        {renderGroup('System', systemItems)}
      </div>

      {/* Real engine configuration readout */}
      <div
        className="p-2.5 border-t flex flex-col gap-1.5"
        style={{ borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--radius-md)] text-left cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
          style={{
            background: 'var(--bg-sunken)',
            border: '1px solid var(--border)',
          }}
          title="Adjust concurrency and bandwidth settings"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Gauge
              size={14}
              strokeWidth={1.65}
              style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}
            />
            <div className="min-w-0">
              <div
                className="text-[11px] font-medium truncate"
                style={{ color: 'var(--text-secondary)' }}
              >
                Speed Cap
              </div>
              <div
                className="text-[11px] tabular-nums truncate"
                style={{ color: 'var(--text-tertiary)' }}
              >
                {config?.global_speed_limit
                  ? formatSpeed(config.global_speed_limit)
                  : 'Unlimited'}
              </div>
            </div>
          </div>
          <span
            className="text-[10.5px] font-mono tabular-nums px-1.5 py-0.5 rounded-[var(--radius-sm)] shrink-0"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
              color: 'var(--text-secondary)',
            }}
            title="Max simultaneous downloads"
          >
            {config?.max_active_downloads ?? 3}x
          </span>
        </button>

        <div
          className="flex items-center justify-between px-1 text-[10.5px]"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="flex items-center gap-1">
            <Compass size={11} />
            RDX Graphite
          </span>
          <span className="font-mono">v0.3.0</span>
        </div>
      </div>
    </aside>
  );
}
