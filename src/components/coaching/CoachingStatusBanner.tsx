// FILE: src/components/coaching/CoachingStatusBanner.tsx
import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Clock,
  Lock,
  ShieldCheck,
  UserMinus,
} from 'lucide-react';
import { Badge, Button, ConfirmModal, toast } from '@/components/ui';
import { callEndProviderLink } from '@/lib/services/functions-client.service';
import type { StudentCoachBannerState } from '@/lib/services/student-dashboard.service';
import { authStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CoachingStatusBannerProps {
  bannerState: StudentCoachBannerState;
  onNavigate: (routePath: string) => void;
  onLinkEnded?: () => void | Promise<void>;
}

const FEATURE_LABEL_KEYS: Record<string, string> = {
  coaching_workspace: 'coachingStatus.featureWorkspace',
  appointments: 'coachingStatus.featureAppointments',
  psychometrics: 'coachingStatus.featurePsychometrics',
  ai_coach_feedback: 'coachingStatus.featureAiFeedback',
};

export function CoachingStatusBanner({
  bannerState,
  onNavigate,
  onLinkEnded,
}: CoachingStatusBannerProps) {
  const { t } = useI18nStore();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isEnding, setIsEnding] = useState(false);

  const handleLeaveCoach = async (): Promise<void> => {
    const linkId = bannerState.activeLink?.id;
    if (!linkId) {
      return;
    }
    setIsEnding(true);
    try {
      await callEndProviderLink({ linkId });
      await authStore.refreshIdentity();
      toast.success(t('coachingStatus.leaveCoachSuccessToast'));
      setConfirmOpen(false);
      if (onLinkEnded) {
        await onLinkEnded();
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('coachingStatus.leaveCoachError');
      toast.error(msg);
    } finally {
      setIsEnding(false);
    }
  };

  if (bannerState.mode === 'none') {
    return (
      <section
        aria-label={t('coachingStatus.noCoachTitle')}
        className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-[var(--space-5)] py-[var(--space-4)] flex flex-col sm:flex-row sm:items-center justify-between gap-[var(--space-4)]"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('coachingStatus.noCoachTitle')}
            </h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('coachingStatus.noCoachDesc')}
            </p>
          </div>
        </div>
        <Button
          variant="primary"
          size="sm"
          className="whitespace-nowrap shrink-0"
          rightIcon={<ArrowRight className="h-4 w-4" />}
          onClick={() => onNavigate('/ogrenci/kesif')}
        >
          {t('coachingStatus.discoverCoachCta')}
        </Button>
      </section>
    );
  }

  if (bannerState.mode === 'pending_approval') {
    return (
      <section
        aria-label={t('coachingStatus.pendingTitle')}
        className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-[var(--space-5)] py-[var(--space-4)] flex flex-col sm:flex-row sm:items-center justify-between gap-[var(--space-4)]"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-info-soft)] text-[var(--status-info)] flex items-center justify-center shrink-0">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('coachingStatus.pendingTitle')}
              </h2>
              <Badge tone="info" size="sm">
                {t('common.pending')}
              </Badge>
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('coachingStatus.pendingDesc', {
                coachName:
                  bannerState.coachDisplayName ??
                  t('coachingStatus.coachFallbackName'),
              })}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="whitespace-nowrap shrink-0"
          onClick={() => onNavigate('/ogrenci/kesif')}
        >
          {t('coachingStatus.viewDiscoveryCta')}
        </Button>
      </section>
    );
  }

  if (bannerState.mode === 'active') {
    return (
      <section
        aria-label={t('coachingStatus.activeTitle')}
        className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-[var(--space-5)] py-[var(--space-4)] flex flex-col sm:flex-row sm:items-center justify-between gap-[var(--space-4)]"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] text-[var(--status-success)] flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {bannerState.coachDisplayName ??
                  t('coachingStatus.coachFallbackName')}
              </h2>
              <Badge tone="success" size="sm" dot>
                {t('common.active')}
              </Badge>
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] font-mono tabular-nums">
              {t('coachingStatus.activeDesc', {
                days: bannerState.remainingDays,
              })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            className="whitespace-nowrap shrink-0"
            onClick={() => onNavigate('/ogrenci/abonelikler')}
          >
            {t('coachingStatus.entitlementsCta')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="whitespace-nowrap shrink-0"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => onNavigate('/ogrenci/kocluk')}
          >
            {t('coachingStatus.openWorkspaceCta')}
          </Button>
        </div>
      </section>
    );
  }

  if (bannerState.mode === 'grace_period') {
    return (
      <section
        aria-label={t('coachingStatus.graceTitle')}
        className="rounded-[var(--radius-lg)] bg-[var(--status-warning-soft)]/35 border border-[var(--status-warning)]/40 px-[var(--space-5)] py-[var(--space-4)] flex flex-col sm:flex-row sm:items-center justify-between gap-[var(--space-4)]"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('coachingStatus.graceTitle')}
              </h2>
              <Badge tone="warning" size="sm" dot>
                {t('coachingStatus.graceBadge')}
              </Badge>
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('coachingStatus.graceDesc', {
                coachName:
                  bannerState.coachDisplayName ??
                  t('coachingStatus.coachFallbackName'),
                days: bannerState.graceRemainingDays,
              })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            className="whitespace-nowrap shrink-0"
            onClick={() => onNavigate('/ogrenci/abonelikler')}
          >
            {t('coachingStatus.entitlementsCta')}
          </Button>
        </div>
      </section>
    );
  }

  const isAwaitingSubscription = bannerState.lockedFeatures.includes(
    'awaiting_student_subscription'
  );
  const lockedLabels = bannerState.lockedFeatures
    .filter((key) => Boolean(FEATURE_LABEL_KEYS[key]))
    .map((key) => t(FEATURE_LABEL_KEYS[key]));

  return (
    <>
      <section
        aria-label={
          isAwaitingSubscription
            ? t('coachingStatus.awaitingSubTitle')
            : t('coachingStatus.frozenTitle')
        }
        className={`rounded-[var(--radius-lg)] px-[var(--space-5)] py-[var(--space-4)] flex flex-col lg:flex-row lg:items-center justify-between gap-[var(--space-4)] ${
          isAwaitingSubscription
            ? 'bg-[var(--status-warning-soft)]/35 border border-[var(--status-warning)]/40'
            : 'bg-[var(--status-danger-soft)]/35 border border-[var(--status-danger)]/40'
        }`}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={`h-10 w-10 rounded-[var(--radius-md)] flex items-center justify-center shrink-0 ${
              isAwaitingSubscription
                ? 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                : 'bg-[var(--status-danger-soft)] text-[var(--status-danger)]'
            }`}
          >
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {isAwaitingSubscription
                  ? t('coachingStatus.awaitingSubTitle')
                  : t('coachingStatus.frozenTitle')}
              </h2>
              <Badge tone={isAwaitingSubscription ? 'warning' : 'danger'} size="sm" dot>
                {isAwaitingSubscription
                  ? t('coachingStatus.awaitingSubBadge')
                  : t('coachingStatus.frozenBadge')}
              </Badge>
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {isAwaitingSubscription
                ? t('coachingStatus.awaitingSubDesc', {
                    coachName:
                      bannerState.coachDisplayName ??
                      t('coachingStatus.coachFallbackName'),
                  })
                : t('coachingStatus.frozenDesc', {
                    coachName:
                      bannerState.coachDisplayName ??
                      t('coachingStatus.coachFallbackName'),
                  })}
            </p>
            {!isAwaitingSubscription && lockedLabels.length > 0 && (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('coachingStatus.lockedModulesPrefix')}{' '}
                {lockedLabels.join(' · ')}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            variant={isAwaitingSubscription ? 'primary' : 'outline'}
            size="sm"
            className="whitespace-nowrap shrink-0"
            rightIcon={
              isAwaitingSubscription ? (
                <ArrowRight className="h-4 w-4" />
              ) : undefined
            }
            onClick={() => onNavigate('/ogrenci/abonelikler')}
          >
            {isAwaitingSubscription
              ? t('coachingStatus.startSubscriptionCta')
              : t('coachingStatus.entitlementsCta')}
          </Button>
          <Button
            variant={isAwaitingSubscription ? 'outline' : 'danger'}
            size="sm"
            className="whitespace-nowrap shrink-0"
            leftIcon={<UserMinus className="h-4 w-4" />}
            onClick={() => setConfirmOpen(true)}
          >
            {t('coachingStatus.leaveCoachCta')}
          </Button>
        </div>
      </section>

      <ConfirmModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleLeaveCoach}
        title={t('coachingStatus.leaveConfirmTitle')}
        description={t('coachingStatus.leaveConfirmDesc')}
        confirmLabel={t('coachingStatus.leaveCoachCta')}
        tone="danger"
        isSubmitting={isEnding}
      />
    </>
  );
}
