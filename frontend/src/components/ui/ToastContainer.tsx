import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import type { ToastMessage } from '../../types';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-9 right-4 z-50 flex flex-col gap-2 w-[320px] pointer-events-none"
      aria-live="polite"
      aria-label="Notifications"
    >
      {toasts.map((toast) => {
        const iconColor = (() => {
          switch (toast.tone) {
            case 'success':
              return 'var(--status-completed)';
            case 'warning':
              return 'var(--status-paused)';
            case 'error':
              return 'var(--status-failed)';
            default:
              return 'var(--status-active)';
          }
        })();

        const Icon = (() => {
          switch (toast.tone) {
            case 'success':
              return CheckCircle2;
            case 'warning':
              return AlertTriangle;
            case 'error':
              return AlertCircle;
            default:
              return Info;
          }
        })();

        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-start gap-2.5 p-3 rounded-[var(--radius-lg)]"
            style={{
              background: 'var(--bg-overlay)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            <Icon
              size={15}
              strokeWidth={1.75}
              className="mt-0.5 shrink-0"
              style={{ color: iconColor }}
            />
            <div className="flex-1 min-w-0">
              <p
                className="text-[12.5px] font-medium truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {toast.title}
              </p>
              {toast.description && (
                <p
                  className="text-[11.5px] mt-0.5 line-clamp-2 break-words"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="p-0.5 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--bg-surface-hover)] shrink-0"
              style={{ color: 'var(--text-tertiary)' }}
            >
              <X size={13} strokeWidth={1.75} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
