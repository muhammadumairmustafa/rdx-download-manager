import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  onClose: () => void;
  children: ReactNode;
  headerIcon?: ReactNode;
}

export function Modal({
  open,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  onClose,
  children,
  headerIcon,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'var(--bg-backdrop)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidthClass} rounded-[var(--radius-xl)] overflow-hidden`}
        style={{
          background: 'var(--bg-overlay)',
          border: '1px solid var(--border-strong)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-3.5 border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {headerIcon && <span className="shrink-0">{headerIcon}</span>}
            <div className="min-w-0">
              <h2
                className="font-semibold truncate"
                style={{ fontSize: '14px', color: 'var(--text-primary)' }}
              >
                {title}
              </h2>
              {subtitle && (
                <p
                  className="text-[11.5px] truncate"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[var(--radius-md)] transition-colors cursor-pointer hover:bg-[var(--bg-surface-hover)]"
            style={{ color: 'var(--text-tertiary)' }}
            aria-label={`Close ${title}`}
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
