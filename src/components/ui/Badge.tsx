// FILE: src/components/ui/Badge.tsx
import type { HTMLAttributes, ReactNode } from 'react';

export type BadgeTone =
  | 'neutral'
  | 'accent'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger';

export type BadgeSize = 'sm' | 'md';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: BadgeSize;
  dot?: boolean;
  icon?: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral:
    'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]',
  accent:
    'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary)]/30',
  info: 'bg-[var(--status-info-soft)] text-[var(--status-info)] border border-[var(--status-info)]/30',
  success:
    'bg-[var(--status-success-soft)] text-[var(--status-success)] border border-[var(--status-success)]/30',
  warning:
    'bg-[var(--status-warning-soft)] text-[var(--status-warning)] border border-[var(--status-warning)]/30',
  danger:
    'bg-[var(--status-danger-soft)] text-[var(--status-danger)] border border-[var(--status-danger)]/30',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--text-muted)]',
  accent: 'bg-[var(--accent-primary)]',
  info: 'bg-[var(--status-info)]',
  success: 'bg-[var(--status-success)]',
  warning: 'bg-[var(--status-warning)]',
  danger: 'bg-[var(--status-danger)]',
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-[length:var(--text-xs)] gap-1',
  md: 'px-2.5 py-1 text-[length:var(--text-xs)] gap-1.5',
};

export function Badge({
  tone = 'neutral',
  size = 'md',
  dot = false,
  icon,
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center font-medium rounded-[var(--radius-sm)] whitespace-nowrap ${TONE_CLASSES[tone]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {dot && (
        <span
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${DOT_CLASSES[tone]}`}
          aria-hidden="true"
        />
      )}
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
    </span>
  );
}
