import { useEffect, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  primaryLabel: string;
  primaryDestructive?: boolean;
  secondaryActionLabel?: string;
  onPrimary: () => void;
  onSecondaryAction?: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  primaryLabel,
  primaryDestructive = false,
  secondaryActionLabel,
  onPrimary,
  onSecondaryAction,
  onClose,
}: ConfirmDialogProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    setTimeout(() => closeBtnRef.current?.focus(), 30);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0, 0, 0, 0.35)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full max-w-md rounded-[var(--radius-lg)] overflow-hidden"
        style={{
          background: 'var(--bg-overlay)',
          boxShadow: 'var(--shadow-lg)',
          border: '1px solid var(--border)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3 border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle
              size={16}
              strokeWidth={1.75}
              style={{
                color: primaryDestructive
                  ? 'var(--status-failed)'
                  : 'var(--status-paused)',
              }}
            />
            <h2
              className="font-semibold"
              style={{ fontSize: '14px', color: 'var(--text-primary)' }}
            >
              {title}
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            onClick={onClose}
            className="p-1 rounded-[var(--radius-sm)] cursor-pointer"
            style={{ color: 'var(--text-tertiary)' }}
            aria-label="Close confirmation dialog"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
            {description}
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-[var(--radius-md)] text-[12px] font-medium cursor-pointer"
              style={{
                background: 'var(--bg-sunken)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border)',
              }}
            >
              Back
            </button>

            {secondaryActionLabel && onSecondaryAction && (
              <button
                type="button"
                onClick={() => {
                  onSecondaryAction();
                  onClose();
                }}
                className="px-3 py-1.5 rounded-[var(--radius-md)] text-[12px] font-medium cursor-pointer"
                style={{
                  background: 'var(--bg-sunken)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-strong)',
                }}
              >
                {secondaryActionLabel}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onPrimary();
                onClose();
              }}
              className="px-3 py-1.5 rounded-[var(--radius-md)] text-[12px] font-medium cursor-pointer"
              style={{
                background: primaryDestructive
                  ? 'var(--status-failed)'
                  : 'var(--accent)',
                color: 'var(--text-inverse)',
              }}
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
