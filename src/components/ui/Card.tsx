// FILE: src/components/ui/Card.tsx
import type { HTMLAttributes, ReactNode } from 'react';

export type CardVariant = 'default' | 'glass' | 'elevated' | 'interactive';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
  header?: ReactNode;
  footer?: ReactNode;
}

const VARIANT_CLASSES: Record<CardVariant, string> = {
  default:
    'bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-sm)]',
  glass: 'glass-panel',
  elevated:
    'bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] shadow-[var(--shadow-md)]',
  interactive:
    'bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-sm)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-elevated)] transition-colors duration-150 cursor-pointer',
};

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: 'p-0',
  sm: 'p-[var(--space-3)]',
  md: 'p-[var(--space-5)]',
  lg: 'p-[var(--space-6)]',
};

export function Card({
  variant = 'default',
  padding = 'md',
  header,
  footer,
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={`rounded-[var(--radius-lg)] overflow-hidden ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {header && (
        <div className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)]">
          {header}
        </div>
      )}
      <div className={PADDING_CLASSES[padding]}>{children}</div>
      {footer && (
        <div className="px-[var(--space-5)] py-[var(--space-3)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
          {footer}
        </div>
      )}
    </div>
  );
}
