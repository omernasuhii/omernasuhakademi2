// FILE: src/components/ui/states/SkeletonLoader.tsx
import { useI18nStore } from '@/lib/stores/i18n.store';

export type SkeletonVariant = 'card' | 'table' | 'kpi' | 'list' | 'profile';

export interface SkeletonLoaderProps {
  variant?: SkeletonVariant;
  count?: number;
  className?: string;
}

export function SkeletonLoader({
  variant = 'card',
  count = 3,
  className = '',
}: SkeletonLoaderProps) {
  const { t } = useI18nStore();
  const safeCount = Math.max(1, Math.min(20, count));
  const items = Array.from({ length: safeCount }, (_, index) => index);

  if (variant === 'kpi') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={t('states.loadingTitle')}
        className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[var(--space-4)] ${className}`}
      >
        {items.map((idx) => (
          <div
            key={idx}
            className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-5)] flex flex-col gap-[var(--space-3)]"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
              <div className="h-8 w-8 rounded-[var(--radius-md)] ui-skeleton-shimmer" />
            </div>
            <div className="h-7 w-20 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
            <div className="h-3 w-32 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={t('states.loadingTitle')}
        className={`rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden ${className}`}
      >
        <div className="px-[var(--space-5)] py-[var(--space-4)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-[var(--space-4)]">
          <div className="h-4 w-40 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
          <div className="h-8 w-28 rounded-[var(--radius-md)] ui-skeleton-shimmer" />
        </div>
        <div className="divide-y divide-[var(--border-subtle)]">
          {items.map((idx) => (
            <div
              key={idx}
              className="px-[var(--space-5)] py-[var(--space-4)] grid grid-cols-4 gap-[var(--space-4)] items-center"
            >
              <div className="h-4 w-3/4 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
              <div className="h-4 w-2/3 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
              <div className="h-4 w-1/2 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
              <div className="h-6 w-20 justify-self-end rounded-[var(--radius-full)] ui-skeleton-shimmer" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'profile') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={t('states.loadingTitle')}
        className={`rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-6)] flex flex-col sm:flex-row items-start sm:items-center gap-[var(--space-5)] ${className}`}
      >
        <div className="h-16 w-16 rounded-[var(--radius-full)] ui-skeleton-shimmer shrink-0" />
        <div className="flex-1 w-full flex flex-col gap-[var(--space-2)]">
          <div className="h-5 w-48 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
          <div className="h-3.5 w-64 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
          <div className="flex items-center gap-[var(--space-2)] pt-1">
            <div className="h-5 w-20 rounded-[var(--radius-full)] ui-skeleton-shimmer" />
            <div className="h-5 w-24 rounded-[var(--radius-full)] ui-skeleton-shimmer" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'list') {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={t('states.loadingTitle')}
        className={`flex flex-col gap-[var(--space-3)] ${className}`}
      >
        {items.map((idx) => (
          <div
            key={idx}
            className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] flex items-center justify-between gap-[var(--space-4)]"
          >
            <div className="flex items-center gap-[var(--space-3)] flex-1">
              <div className="h-9 w-9 rounded-[var(--radius-md)] ui-skeleton-shimmer shrink-0" />
              <div className="flex flex-col gap-2 flex-1">
                <div className="h-4 w-44 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
                <div className="h-3 w-64 max-w-full rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
              </div>
            </div>
            <div className="h-7 w-20 rounded-[var(--radius-md)] ui-skeleton-shimmer shrink-0" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('states.loadingTitle')}
      className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[var(--space-4)] ${className}`}
    >
      {items.map((idx) => (
        <div
          key={idx}
          className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-5)] flex flex-col gap-[var(--space-4)]"
        >
          <div className="flex items-center justify-between gap-[var(--space-3)]">
            <div className="h-5 w-36 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
            <div className="h-5 w-16 rounded-[var(--radius-full)] ui-skeleton-shimmer" />
          </div>
          <div className="flex flex-col gap-2">
            <div className="h-3.5 w-full rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
            <div className="h-3.5 w-4/5 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
          </div>
          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between">
            <div className="h-3 w-24 rounded-[var(--radius-sm)] ui-skeleton-shimmer" />
            <div className="h-8 w-24 rounded-[var(--radius-md)] ui-skeleton-shimmer" />
          </div>
        </div>
      ))}
    </div>
  );
}
