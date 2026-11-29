import { AlertTriangle } from 'lucide-react';
import { Button, Modal } from './ui';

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
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      maxWidthClass="max-w-md"
      headerIcon={
        <AlertTriangle
          size={16}
          strokeWidth={1.75}
          style={{
            color: primaryDestructive
              ? 'var(--status-failed)'
              : 'var(--status-paused)',
          }}
        />
      }
    >
      <div className="p-5 flex flex-col gap-5">
        <p
          className="text-[13px] leading-relaxed"
          style={{ color: 'var(--text-secondary)' }}
        >
          {description}
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Keep Waiting
          </Button>
          {secondaryActionLabel && onSecondaryAction && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onSecondaryAction();
                onClose();
              }}
            >
              {secondaryActionLabel}
            </Button>
          )}
          <Button
            variant={primaryDestructive ? 'danger' : 'primary'}
            size="sm"
            onClick={() => {
              onPrimary();
              onClose();
            }}
          >
            {primaryLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
