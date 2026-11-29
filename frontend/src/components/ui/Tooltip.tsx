import type { ReactNode } from 'react';

interface TooltipProps {
  label: string;
  shortcut?: string;
  children: ReactNode;
}

export function Tooltip({ label, shortcut, children }: TooltipProps) {
  return (
    <span className="relative inline-flex group/tip">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 rounded-[var(--radius-sm)] text-[11px] whitespace-nowrap z-40 flex items-center gap-1.5"
        style={{
          background: 'var(--bg-overlay)',
          border: '1px solid var(--border-strong)',
          color: 'var(--text-primary)',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <span>{label}</span>
        {shortcut && (
          <kbd
            className="text-[10px] font-mono px-1 rounded-[3px]"
            style={{
              background: 'var(--bg-sunken)',
              color: 'var(--text-tertiary)',
            }}
          >
            {shortcut}
          </kbd>
        )}
      </span>
    </span>
  );
}
