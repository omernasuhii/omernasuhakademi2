// FILE: src/components/ui/Button.tsx
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isSubmitting?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent-primary)] text-[var(--text-on-accent)] border border-transparent hover:bg-[var(--accent-primary-hover)] shadow-[var(--shadow-sm)]',
  secondary:
    'bg-[var(--accent-secondary)] text-[var(--text-on-danger)] border border-transparent hover:bg-[var(--accent-secondary-hover)] shadow-[var(--shadow-sm)]',
  outline:
    'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] hover:border-[var(--border-strong)]',
  ghost:
    'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]',
  danger:
    'bg-[var(--status-danger)] text-[var(--text-on-danger)] border border-transparent hover:bg-[var(--status-danger-hover)] shadow-[var(--shadow-sm)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 py-1.5 text-[length:var(--text-xs)] rounded-[var(--radius-sm)] gap-1.5',
  md: 'min-h-[42px] px-4 py-2 text-[length:var(--text-sm)] rounded-[var(--radius-md)] gap-2',
  lg: 'min-h-[48px] px-5 py-2.5 text-[length:var(--text-base)] rounded-[var(--radius-lg)] gap-2.5',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'primary',
      size = 'md',
      isSubmitting = false,
      loading = false,
      fullWidth = false,
      leftIcon,
      rightIcon,
      disabled,
      className = '',
      type = 'button',
      children,
      ...rest
    },
    ref
  ) {
    const busy = Boolean(isSubmitting || loading);
    const isDisabled = Boolean(disabled || busy);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={busy || undefined}
        aria-disabled={isDisabled || undefined}
        className={`inline-flex items-center justify-center font-medium whitespace-nowrap transition-all duration-150 select-none ${
          VARIANT_CLASSES[variant]
        } ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${
          isDisabled
            ? 'opacity-60 cursor-not-allowed pointer-events-none'
            : 'cursor-pointer active:scale-[0.99]'
        } ${className}`}
        {...rest}
      >
        {busy ? (
          <Loader2
            className="h-4 w-4 shrink-0 animate-spin"
            aria-hidden="true"
          />
        ) : (
          leftIcon && <span className="shrink-0">{leftIcon}</span>
        )}
        <span>{children}</span>
        {!busy && rightIcon && <span className="shrink-0">{rightIcon}</span>}
      </button>
    );
  }
);
