import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  PauseCircle,
  RotateCw,
  ShieldCheck,
  Slash,
  ArrowDown,
} from 'lucide-react';
import type { DownloadState } from '../../types';
import { stateBgColor, stateBorderColor, stateColor, stateLabel } from '../../utils/format';

interface StatusIndicatorProps {
  state: DownloadState;
  compact?: boolean;
}

export function StatusIndicator({ state, compact = false }: StatusIndicatorProps) {
  const color = stateColor(state);
  const bg = stateBgColor(state);
  const border = stateBorderColor(state);
  const label = stateLabel(state);

  const icon = (() => {
    const props = { size: 11, strokeWidth: 2 };
    switch (state) {
      case 'downloading':
        return <ArrowDown {...props} />;
      case 'probing':
        return <Loader2 {...props} className="animate-spin" />;
      case 'retrying':
        return <RotateCw {...props} className="animate-spin" />;
      case 'verifying':
        return <ShieldCheck {...props} />;
      case 'completed':
        return <CheckCircle2 {...props} />;
      case 'paused':
        return <PauseCircle {...props} />;
      case 'failed':
        return <AlertCircle {...props} />;
      case 'cancelled':
      case 'cancelling':
        return <Slash {...props} />;
      case 'queued':
      case 'created':
      default:
        return <Clock {...props} />;
    }
  })();

  if (compact) {
    return (
      <span
        className="inline-block w-2 h-2 rounded-full shrink-0"
        style={{ background: color }}
        title={label}
        aria-label={label}
      />
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--radius-sm)] text-[11px] font-medium leading-none shrink-0"
      style={{
        background: bg,
        color,
        border: `1px solid ${border}`,
      }}
    >
      {icon}
      <span>{label}</span>
    </span>
  );
}
