// FILE: src/pages/coach/student/CoachStudentWalletPage.tsx
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, ShieldAlert, Wallet } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  Modal,
  Select,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachFinanceService,
  computeCycleRemainingDays,
  type CoachStudentWalletBundle,
} from '@/lib/services/coach-finance.service';
import {
  callEndProviderLink,
  callRenewCoachingPeriod,
} from '@/lib/services/functions-client.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  LINK_ACCESS_STATUSES,
  PREPAID_TIER_CODES,
  type PrepaidTierCode,
} from '@/lib/types/constants';
import { PersonalLedgerTab } from '../wallet/PersonalLedgerTab';

export default function CoachStudentWalletPage({
  page,
  params,
  onNavigate,
}: PageComponentProps) {
  const { t, formatCurrency, formatDateTime, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const activeUid = firebaseUser?.uid ?? profile?.uid ?? 'demo-coach-01';
  const studentId = params.studentId?.trim() ?? '';

  const [bundle, setBundle] = useState<CoachStudentWalletBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [renewOpen, setRenewOpen] = useState(false);
  const [renewTier, setRenewTier] = useState<PrepaidTierCode>(
    PREPAID_TIER_CODES.BRONZE
  );
  const [endOpen, setEndOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadStudentWallet = useCallback(async () => {
    if (!studentId) {
      setBundle(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await coachFinanceService.getCoachStudentWalletBundle(
        activeUid,
        studentId
      );
      setBundle(res);
      if (
        res.primaryLink?.prepaidTierCode === 'silver' ||
        res.primaryLink?.prepaidTierCode === 'gold'
      ) {
        setRenewTier(res.primaryLink.prepaidTierCode);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [activeUid, studentId]);

  useEffect(() => {
    void loadStudentWallet();
  }, [loadStudentWallet]);

  const primaryLink = bundle?.primaryLink ?? null;
  const remainingDays = computeCycleRemainingDays(primaryLink?.currentPeriodEnd);
  const totalWalletBalance =
    (bundle?.wallet.cashBalance ?? 0) + (bundle?.wallet.bonusBalance ?? 0);
  const tierPrices = bundle?.financialConfig.prepaidTiers ?? {
    bronze: 250,
    silver: 450,
    gold: 750,
  };
  const renewalFee = tierPrices[renewTier] ?? 250;
  const insufficientForRenew = totalWalletBalance < renewalFee;

  const handleRenewConfirm = async () => {
    if (!primaryLink) return;
    setIsSubmitting(true);
    try {
      await callRenewCoachingPeriod({
        linkId: primaryLink.id,
        tierCode: renewTier,
      });
      toast.success(t('coachStudentWallet.renewSuccessToast'));
      setRenewOpen(false);
      await loadStudentWallet();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEndConfirm = async () => {
    if (!primaryLink) return;
    setIsSubmitting(true);
    try {
      await callEndProviderLink({ linkId: primaryLink.id });
      toast.success(t('coachStudentWallet.endSuccessToast'));
      setEndOpen(false);
      await loadStudentWallet();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const isAwaitingStudentSub =
    primaryLink?.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED &&
    Array.isArray(primaryLink.lockedFeatures) &&
    primaryLink.lockedFeatures.includes('awaiting_student_subscription');

  const canRenew =
    !isAwaitingStudentSub &&
    primaryLink?.billingModel === 'prepaid_28d_per_student' &&
    (primaryLink.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
      primaryLink.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
      primaryLink.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED);

  const canEnd =
    primaryLink != null &&
    (primaryLink.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL ||
      primaryLink.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
      primaryLink.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
      primaryLink.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Wallet className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{t(page.titleKey)}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {primaryLink?.studentSnapshot?.fullName || 'Öğrenci'}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => onNavigate('/koc/ogrencilerim')}
        >
          <ArrowLeft className="h-4 w-4 mr-1" aria-hidden="true" />
          {t('coachStudentWallet.backToStudentsCta')}
        </Button>
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!primaryLink}
        emptyTitle={t('coachStudentWallet.notFoundTitle')}
        emptyDescription={t('coachStudentWallet.notFoundDesc')}
        onRetry={() => void loadStudentWallet()}
      >
        {primaryLink && bundle && (
          <div className="space-y-6">
            <Card className="p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {t('coachStudentWallet.cycleStatusTitle')}
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <Badge
                      tone={
                        primaryLink.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
                          ? 'success'
                          : primaryLink.accessStatus ===
                                LINK_ACCESS_STATUSES.GRACE_PERIOD ||
                              isAwaitingStudentSub
                            ? 'warning'
                            : primaryLink.accessStatus ===
                                LINK_ACCESS_STATUSES.FROZEN_LOCKED
                              ? 'danger'
                              : 'neutral'
                      }
                    >
                      {isAwaitingStudentSub
                        ? t('coachPortfolio.status_awaiting_subscription')
                        : t(`coachPortfolio.status_${primaryLink.accessStatus}`)}
                    </Badge>
                    {!isAwaitingStudentSub && (
                      <span className="font-mono text-sm font-semibold tabular-nums">
                        {t('coachStudentWallet.remainingDaysBadge', {
                          days: formatNumber(remainingDays),
                        })}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {isAwaitingStudentSub && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onNavigate('/koc/cuzdan-kazanc')}
                    >
                      <Wallet className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      {t('coachStudentLock.loadStudentWalletCta')}
                    </Button>
                  )}
                  {canRenew && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setRenewOpen(true)}
                    >
                      <RefreshCw className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      {t('coachStudentWallet.renew28dCta')}
                    </Button>
                  )}
                  {canEnd && (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => setEndOpen(true)}
                    >
                      {t('coachStudentWallet.endLinkCta')}
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs pt-2 border-t border-[var(--border-subtle)]">
                <div>
                  <span className="text-[var(--text-muted)]">
                    {t('coachStudentWallet.periodStartLabel')}:{' '}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {formatDateTime(primaryLink.currentPeriodStart)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">
                    {t('coachStudentWallet.periodEndLabel')}:{' '}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {formatDateTime(primaryLink.currentPeriodEnd)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">
                    {t('coachStudentWallet.graceEndLabel')}:{' '}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {formatDateTime(primaryLink.gracePeriodEnd)}
                  </span>
                </div>
              </div>

              {isAwaitingStudentSub ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)]/50 px-3.5 py-2.5 text-xs flex items-center gap-2 text-[var(--text-primary)]">
                  <ShieldAlert className="h-4 w-4 text-[var(--status-warning)] shrink-0" />
                  <span>{t('coachStudentLock.awaitingDesc')}</span>
                </div>
              ) : primaryLink.lockedFeatures.length > 0 ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-[var(--status-danger)] shrink-0" />
                  <span>{t('coachStudentLock.expiredDesc')}</span>
                </div>
              ) : null}
            </Card>

            <section className="space-y-3">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t('coachStudentWallet.studentLedgerSectionTitle')}
              </h2>
              <PersonalLedgerTab
                providerId={activeUid}
                fixedStudentId={studentId}
              />
            </section>
          </div>
        )}
      </DataStateBoundary>

      <Modal
        open={renewOpen}
        onClose={() => {
          if (!isSubmitting) setRenewOpen(false);
        }}
        title={t('coachStudentWallet.renewModalTitle')}
        description={t('coachStudentWallet.renewModalDesc')}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSubmitting}
              onClick={() => setRenewOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            {insufficientForRenew ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setRenewOpen(false);
                  onNavigate('/koc/cuzdan-kazanc');
                }}
              >
                {t('coachStudentWallet.goTopUpCta')}
              </Button>
            ) : (
              <Button
                variant="primary"
                isSubmitting={isSubmitting}
                onClick={() => void handleRenewConfirm()}
              >
                {t('coachStudentWallet.confirmRenewCta')}
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <Select
            label={t('coachRequests.selectTierLabel')}
            value={renewTier}
            onChange={(e) => setRenewTier(e.target.value as PrepaidTierCode)}
            options={[
              { value: 'bronze', label: `Bronze — ${formatCurrency(tierPrices.bronze)}` },
              { value: 'silver', label: `Silver — ${formatCurrency(tierPrices.silver)}` },
              { value: 'gold', label: `Gold — ${formatCurrency(tierPrices.gold)}` },
            ]}
          />
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">
                {t('coachRequests.breakdownCurrent')}
              </span>
              <span className="font-mono font-semibold tabular-nums">
                {formatCurrency(totalWalletBalance)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">
                {t('coachRequests.breakdownDeduction')}
              </span>
              <span className="font-mono font-semibold tabular-nums text-[var(--status-danger)]">
                -{formatCurrency(renewalFee)}
              </span>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={endOpen}
        onClose={() => {
          if (!isSubmitting) setEndOpen(false);
        }}
        onConfirm={handleEndConfirm}
        title={t('coachStudentWallet.endConfirmTitle')}
        description={t('coachStudentWallet.endConfirmDesc')}
        tone="danger"
        isSubmitting={isSubmitting}
      />
    </div>
  );
}
