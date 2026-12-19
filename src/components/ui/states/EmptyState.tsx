// FILE: src/components/ui/states/EmptyState.tsx
import type { ReactNode } from 'react';
import { Inbox, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface EmptyStateProps {
  icon?: ReactNode;
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  className = '',
}: EmptyStateProps) {
  const { t } = useI18nStore();
  const resolvedTitle = title ?? t('states.emptyTitle');
  const resolvedDescription = description ?? t('states.emptyDescription');
  const resolvedActionLabel = actionLabel ?? t('states.emptyCta');

  return (
    <section
      aria-label={resolvedTitle}
      className={`rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-dashed border-[var(--border-strong)] p-[var(--space-8)] flex flex-col items-center justify-center text-center gap-[var(--space-4)] ${className}`}
    >
      <div className="h-12 w-12 rounded-[var(--radius-lg)] bg-[var(--accent-primary-soft)] border border-[var(--border-subtle)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
        {icon ?? <Inbox className="h-6 w-6" aria-hidden="true" />}
      </div>

      <div className="max-w-md flex flex-col gap-[var(--space-1)]">
        <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
          {resolvedTitle}
        </h3>
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          {resolvedDescription}
        </p>
      </div>

      {onAction && (
        <div className="pt-1">
          <Button
            variant="primary"
            size="md"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={onAction}
          >
            {resolvedActionLabel}
          </Button>
        </div>
      )}
    </section>
  );
}
