import {
  Download,
  FolderDown,
  CheckCircle2,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import type { NavigationView } from '../types';

interface SidebarProps {
  activeView: NavigationView;
  onNavigate: (view: NavigationView) => void;
  counts: {
    all: number;
    queued: number;
    completed: number;
  };
}

interface NavItem {
  id: NavigationView;
  label: string;
  icon: LucideIcon;
  countKey?: 'all' | 'queued' | 'completed';
}

const navItems: NavItem[] = [
  { id: 'downloads', label: 'Downloads', icon: Download, countKey: 'all' },
  { id: 'queue', label: 'Queue', icon: FolderDown, countKey: 'queued' },
  { id: 'completed', label: 'Completed', icon: CheckCircle2, countKey: 'completed' },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ activeView, onNavigate, counts }: SidebarProps) {
  return (
    <nav
      className="flex flex-col w-[168px] border-r no-select shrink-0"
      style={{
        borderColor: 'var(--border)',
        background: 'var(--bg-raised)',
      }}
      role="navigation"
      aria-label="Main navigation"
    >
      <div className="flex flex-col gap-0.5 p-2 mt-1">
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          const Icon = item.icon;
          const count = item.countKey ? counts[item.countKey] : undefined;

          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-md)] text-left transition-colors cursor-pointer"
              style={{
                background: isActive ? 'var(--accent-light)' : 'transparent',
                color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                fontWeight: isActive ? 500 : 400,
                fontSize: '13px',
              }}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  size={16}
                  strokeWidth={isActive ? 2 : 1.5}
                  style={{ flexShrink: 0 }}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {count !== undefined && count > 0 && (
                <span
                  className="text-[11px] tabular-nums px-1.5 rounded-[var(--radius-sm)]"
                  style={{
                    background: isActive ? 'var(--bg-raised)' : 'var(--bg-sunken)',
                    color: isActive ? 'var(--accent)' : 'var(--text-tertiary)',
                  }}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
