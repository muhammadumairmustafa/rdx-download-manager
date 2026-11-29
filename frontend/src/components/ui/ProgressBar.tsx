interface ProgressBarProps {
  ratio: number | null;
  indeterminate?: boolean;
  color?: string;
  height?: number;
  className?: string;
}

export function ProgressBar({
  ratio,
  indeterminate = false,
  color = 'var(--status-active)',
  height = 4,
  className = '',
}: ProgressBarProps) {
  const clamped = ratio === null ? 0 : Math.max(0, Math.min(1, ratio));

  return (
    <div
      className={`w-full rounded-full overflow-hidden ${className}`}
      style={{
        height: `${height}px`,
        background: 'var(--bg-surface-active)',
      }}
      role="progressbar"
      aria-valuenow={ratio !== null ? Math.round(clamped * 100) : undefined}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {ratio !== null ? (
        <div
          className="h-full rounded-full transition-[width] duration-150"
          style={{
            width: `${(clamped * 100).toFixed(1)}%`,
            background: color,
          }}
        />
      ) : indeterminate ? (
        <div
          className="h-full w-1/3 rounded-full animate-rdx-indeterminate"
          style={{ background: color }}
        />
      ) : null}
    </div>
  );
}
