// FILE: src/components/ui/states/LockedState.tsx
import { Lock, ArrowUpRight, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import type { AccessDecision } from '@/lib/services/rbac.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useContextStore } from '@/lib/stores/context.store';

export interface LockedStateProps {
  decision: AccessDecision;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  className?: string;
}

export function LockedState({
  decision,
  title,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  className = '',
}: LockedStateProps) {
  const { t } = useI18nStore();
  const { activeRoleId } = useContextStore();

  const resolvedTitle = title ?? t('states.lockedTitle');
  const reasonText = t(`lockReasons.${decision.reason}`, {
    roleId: activeRoleId ?? '-',
    featureKey: decision.lockedFeatureKey ?? '-',
  });

  const getDefaultPrimaryLabel = (): string => {
    if (actionLabel) return actionLabel;
    switch (decision.reason) {
      case 'demo_expired':
        return t('lockReasons.upgradeDemoCta');
      case 'subscription_frozen_locked':
        return t('lockReasons.renewCoachingCta');
      case 'kvkk_consent_required':
        return t('lockReasons.giveKvkkConsentCta');
      case 'unauthenticated':
        return t('lockReasons.signInCta');
      default:
        return t('states.lockedActionCta');
    }
  };

  const getDefaultSecondaryLabel = (): string | undefined => {
    if (secondaryActionLabel) return secondaryActionLabel;
    if (decision.reason === 'subscription_frozen_locked' && onSecondaryAction) {
      return t('lockReasons.leaveCoachCta');
    }
    return undefined;
  };

  const primaryCtaLabel = getDefaultPrimaryLabel();
  const secondaryCtaLabel = getDefaultSecondaryLabel();

  return (
    <section
      aria-label={resolvedTitle}
      className={`rounded-[var(--radius-lg)] glass-panel p-[var(--space-8)] flex flex-col items-center justify-center text-center gap-[var(--space-4)] ${className}`}
    >
      <div className="h-12 w-12 rounded-[var(--radius-lg)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
        {decision.reason === 'kvkk_consent_required' ? (
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        ) : (
          <Lock className="h-6 w-6" aria-hidden="true" />
        )}
      </div>

      {decision.lockedFeatureKey && (
        <Badge tone="warning" size="sm" dot>
          {decision.lockedFeatureKey}
        </Badge>
      )}

      <div className="max-w-lg flex flex-col gap-[var(--space-2)]">
        <h3 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
          {resolvedTitle}
        </h3>
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          {reasonText}
        </p>
      </div>

      {(onAction || onSecondaryAction) && (
        <div className="pt-2 flex flex-wrap items-center justify-center gap-[var(--space-3)]">
          {onAction && (
            <Button
              variant="primary"
              size="md"
              rightIcon={<ArrowUpRight className="h-4 w-4" />}
              onClick={onAction}
            >
              {primaryCtaLabel}
            </Button>
          )}
          {onSecondaryAction && secondaryCtaLabel && (
            <Button
              variant="secondary"
              size="md"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={onSecondaryAction}
            >
              {secondaryCtaLabel}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
