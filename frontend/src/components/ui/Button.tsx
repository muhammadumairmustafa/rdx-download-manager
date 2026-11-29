import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
}

const sizeClasses: Record<ButtonSize, string> = {
  xs: 'h-6 px-2 text-[11px] gap-1 rounded-[var(--radius-sm)]',
  sm: 'h-7 px-2.5 text-[12px] gap-1.5 rounded-[var(--radius-md)]',
  md: 'h-8 px-3 text-[12.5px] gap-1.5 rounded-[var(--radius-md)]',
  lg: 'h-9 px-4 text-[13px] gap-2 rounded-[var(--radius-md)]',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  const variantStyle = (() => {
    switch (variant) {
      case 'primary':
        return {
          background: 'var(--accent)',
          color: 'var(--text-inverse)',
          border: '1px solid transparent',
        };
      case 'danger':
        return {
          background: 'var(--status-failed)',
          color: 'var(--text-inverse)',
          border: '1px solid transparent',
        };
      case 'ghost':
        return {
          background: 'transparent',
          color: 'var(--text-secondary)',
          border: '1px solid transparent',
        };
      case 'secondary':
      default:
        return {
          background: 'var(--bg-sunken)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-strong)',
        };
    }
  })();

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center font-medium whitespace-nowrap transition-[background-color,border-color,color,opacity] duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed hover:brightness-110 active:brightness-95 ${sizeClasses[size]} ${className}`}
      style={variantStyle}
      {...rest}
    >
      {icon && <span className="inline-flex items-center shrink-0">{icon}</span>}
      {children}
    </button>
  );
}
