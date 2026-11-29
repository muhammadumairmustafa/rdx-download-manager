import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  hasError?: boolean;
  mono?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { leftIcon, rightSlot, hasError = false, mono = false, className = '', style, ...rest },
  ref
) {
  return (
    <div className="relative flex items-center w-full">
      {leftIcon && (
        <span
          className="absolute left-2.5 flex items-center pointer-events-none"
          style={{ color: 'var(--text-tertiary)' }}
        >
          {leftIcon}
        </span>
      )}
      <input
        ref={ref}
        className={`w-full h-8 rounded-[var(--radius-md)] text-[12.5px] outline-none transition-[border-color,background-color] duration-150 ${
          leftIcon ? 'pl-8' : 'pl-2.5'
        } ${rightSlot ? 'pr-8' : 'pr-2.5'} ${mono ? 'font-mono text-[12px]' : ''} ${className}`}
        style={{
          background: 'var(--bg-sunken)',
          border: `1px solid ${hasError ? 'var(--status-failed)' : 'var(--border)'}`,
          color: 'var(--text-primary)',
          ...style,
        }}
        {...rest}
      />
      {rightSlot && (
        <span className="absolute right-2 flex items-center">{rightSlot}</span>
      )}
    </div>
  );
});

interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  shortcutHint?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  className?: string;
}

export function SearchField({
  value,
  onChange,
  placeholder = 'Search…',
  ariaLabel = 'Search',
  shortcutHint,
  inputRef,
  className = '',
}: SearchFieldProps) {
  return (
    <div className={`relative flex items-center ${className}`}>
      <Search
        size={13}
        strokeWidth={1.75}
        className="absolute left-2.5 pointer-events-none"
        style={{ color: 'var(--text-tertiary)' }}
      />
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="w-full h-8 pl-8 pr-12 rounded-[var(--radius-md)] text-[12.5px] outline-none transition-[border-color,background-color] duration-150"
        style={{
          background: 'var(--bg-sunken)',
          border: '1px solid var(--border)',
          color: 'var(--text-primary)',
        }}
        spellCheck={false}
        autoComplete="off"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2 p-0.5 rounded-[var(--radius-sm)] cursor-pointer hover:brightness-125"
          style={{ color: 'var(--text-tertiary)' }}
        >
          <X size={12} strokeWidth={2} />
        </button>
      ) : (
        shortcutHint && (
          <kbd
            className="absolute right-2 px-1.5 py-0.5 text-[10px] font-mono rounded-[var(--radius-sm)] pointer-events-none"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
              color: 'var(--text-tertiary)',
            }}
          >
            {shortcutHint}
          </kbd>
        )
      )}
    </div>
  );
}
