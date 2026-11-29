import { useEffect, useRef } from 'react';
import type { ContextMenuItem } from './DropdownMenu';

interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export function ContextMenu({ open, x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || items.length === 0) return null;

  const estimatedWidth = 212;
  const estimatedHeight = items.length * 32 + 12;
  const safeLeft =
    typeof window !== 'undefined'
      ? Math.min(x, Math.max(8, window.innerWidth - estimatedWidth - 8))
      : x;
  const safeTop =
    typeof window !== 'undefined'
      ? Math.min(y, Math.max(8, window.innerHeight - estimatedHeight - 8))
      : y;

  return (
    <div
      ref={menuRef}
      role="menu"
      className="fixed z-50 w-[212px] p-1 rounded-[var(--radius-lg)]"
      style={{
        left: `${safeLeft}px`,
        top: `${safeTop}px`,
        background: 'var(--bg-overlay)',
        border: '1px solid var(--border-strong)',
        boxShadow: 'var(--shadow-lg)',
      }}
    >
      {items.map((item) => (
        <div key={item.id}>
          {item.separatorBefore && (
            <div
              className="my-1 border-t"
              style={{ borderColor: 'var(--border)' }}
            />
          )}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              item.onSelect();
              onClose();
            }}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] text-left cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              color: item.destructive ? 'var(--status-failed)' : 'var(--text-primary)',
            }}
          >
            <span className="flex items-center gap-2 min-w-0">
              {item.icon && (
                <span
                  className="shrink-0"
                  style={{
                    color: item.destructive
                      ? 'var(--status-failed)'
                      : 'var(--text-tertiary)',
                  }}
                >
                  {item.icon}
                </span>
              )}
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut && (
              <kbd
                className="text-[10px] font-mono shrink-0"
                style={{ color: 'var(--text-tertiary)' }}
              >
                {item.shortcut}
              </kbd>
            )}
          </button>
        </div>
      ))}
    </div>
  );
}
