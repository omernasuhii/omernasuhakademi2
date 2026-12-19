// FILE: src/components/ui/states/DataStateBoundary.tsx
import type { ReactNode } from 'react';
import type { AccessDecision } from '@/lib/services/rbac.service';
import type { AppError } from '@/lib/services/error.service';
import {
  SkeletonLoader,
  type SkeletonVariant,
} from '@/components/ui/states/SkeletonLoader';
import { EmptyState } from '@/components/ui/states/EmptyState';
import { ErrorState } from '@/components/ui/states/ErrorState';
import { LockedState } from '@/components/ui/states/LockedState';

export interface DataStateBoundaryProps {
  loading: boolean;
  error?: AppError | unknown | null;
  isEmpty?: boolean;
  accessDecision?: AccessDecision | null;
  skeletonVariant?: SkeletonVariant;
  skeletonCount?: number;
  emptyIcon?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  onRetry?: () => void;
  lockedActionLabel?: string;
  onLockedAction?: () => void;
  lockedSecondaryActionLabel?: string;
  onLockedSecondaryAction?: () => void;
  children: ReactNode;
}

export function DataStateBoundary({
  loading,
  error = null,
  isEmpty = false,
  accessDecision = null,
  skeletonVariant = 'card',
  skeletonCount = 3,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  onRetry,
  lockedActionLabel,
  onLockedAction,
  lockedSecondaryActionLabel,
  onLockedSecondaryAction,
  children,
}: DataStateBoundaryProps) {
  if (loading) {
    return (
      <SkeletonLoader variant={skeletonVariant} count={skeletonCount} />
    );
  }

  if (accessDecision && !accessDecision.allowed) {
    return (
      <LockedState
        decision={accessDecision}
        actionLabel={lockedActionLabel}
        onAction={onLockedAction}
        secondaryActionLabel={lockedSecondaryActionLabel}
        onSecondaryAction={onLockedSecondaryAction}
      />
    );
  }

  if (error) {
    return <ErrorState error={error} onRetry={onRetry} />;
  }

  if (isEmpty) {
    return (
      <EmptyState
        icon={emptyIcon}
        title={emptyTitle}
        description={emptyDescription}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
      />
    );
  }

  return <>{children}</>;
}
