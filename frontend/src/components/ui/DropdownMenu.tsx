import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

interface DropdownMenuProps<T extends string> {
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  prefix?: string;
  ariaLabel?: string;
  align?: 'left' | 'right';
}

export function DropdownMenu<T extends string>({
  value,
  options,
  onChange,
  prefix,
  ariaLabel = 'Select option',
  align = 'right',
}: DropdownMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const active = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[var(--radius-md)] text-[12px] font-medium cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
        style={{
          background: 'var(--bg-sunken)',
          border: '1px solid var(--border)',
          color: 'var(--text-secondary)',
        }}
      >
        {prefix && <span style={{ color: 'var(--text-tertiary)' }}>{prefix}</span>}
        <span style={{ color: 'var(--text-primary)' }}>{active?.label}</span>
        <ChevronDown size={13} strokeWidth={1.75} style={{ color: 'var(--text-tertiary)' }} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute z-40 mt-1 min-w-[176px] p-1 rounded-[var(--radius-lg)] ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
          style={{
            background: 'var(--bg-overlay)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className="w-full flex flex-col items-start text-left px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[12px] cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{
                  background: selected ? 'var(--accent-light)' : 'transparent',
                  color: selected ? 'var(--accent-ink)' : 'var(--text-primary)',
                }}
              >
                <span className="font-medium">{opt.label}</span>
                {opt.description && (
                  <span className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                    {opt.description}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  destructive?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}
