// FILE: src/pages/student/StudentEntitlementsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Sparkles, UserCheck, Wallet } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Switch,
  toast,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  dualWalletBillingService,
  type StudentDualWalletViewBundle,
} from '@/lib/services/dual-wallet-billing.service';
import {
  callCheckAndRenewStudentSubscription,
  callStartStudentFreeTrial,
  callToggleStudentAutoRenew,
} from '@/lib/services/functions-client.service';
import {
  studentAiVaultService,
  type StudentAiQuotaSnapshot,
} from '@/lib/services/student-ai-vault.service';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { WalletTransactionDoc } from '@/lib/types/domains/commerce';
import { resolveStudentUiPolicy } from '@/lib/utils/access-gate-rules';
import { formatWalletTransactionTypeLabel } from '@/lib/utils/display-labels';
import {
  isSubscriptionActive,
  type SubscriptionPackageDefinition,
} from '@/lib/utils/dual-wallet-pricing';
import { StudentCheckoutModal } from './subscriptions/StudentCheckoutModal';
import { StudentPackagesGrid } from './subscriptions/StudentPackagesGrid';

export default function StudentEntitlementsPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t, formatCurrency, formatDateTime, formatNumber } = useI18nStore();
  const { firebaseUser, profile, memberships } = useAuthStore();
  const activeUid = firebaseUser?.uid ?? profile?.uid ?? 'demo-student-01';
  const isAuthenticatedUser = Boolean(firebaseUser?.uid);

  const [bundle, setBundle] = useState<StudentDualWalletViewBundle | null>(null);
  const [aiPoolSnapshot, setAiPoolSnapshot] =
    useState<StudentAiQuotaSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const effectiveProfile = bundle?.studentProfile ?? profile;
  const studentUiPolicy = useMemo(
    () => resolveStudentUiPolicy(effectiveProfile, memberships),
    [effectiveProfile, memberships]
  );

  const sponsorOrgName =
    bundle?.activeCoachOrgName ||
    studentUiPolicy.coachingSponsorOrgName ||
    t('relationModel.defaultCoachOrgLabel');

  const [selectedPkg, setSelectedPkg] =
    useState<SubscriptionPackageDefinition | null>(null);
  const [isStartingTrialId, setIsStartingTrialId] = useState<string | null>(null);
  const [isTogglingAutoRenew, setIsTogglingAutoRenew] = useState<boolean>(false);

  const loadData = useCallback(
    async (runAutoRenewCheck = false) => {
      setLoading(true);
      setError(null);
      try {
        if (
          runAutoRenewCheck &&
          isAuthenticatedUser &&
          !studentUiPolicy.hideBillingAndPricing
        ) {
          const checkRes = await callCheckAndRenewStudentSubscription().catch(
            () => null
          );
          if (checkRes?.status === 'renewed') {
            toast.success(t('dualWallet.autoRenewedOnLoginToast'));
          }
        }

        const [dualBundle, quotaSnap] = await Promise.all([
          dualWalletBillingService.getStudentDualWalletBundle(activeUid),
          studentAiVaultService
            .getStudentAiQuotaSnapshot(activeUid)
            .catch(() => null),
        ]);
        setBundle(dualBundle);
        setAiPoolSnapshot(quotaSnap);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    },
    [activeUid, isAuthenticatedUser, studentUiPolicy.hideBillingAndPricing, t]
  );

  useEffect(() => {
    void loadData(true);
  }, [loadData]);

  const handleStartTrial = async (
    pkg: SubscriptionPackageDefinition
  ): Promise<void> => {
    if (isStartingTrialId) return;
    setIsStartingTrialId(pkg.id);
    try {
      const res = await callStartStudentFreeTrial({ packageId: pkg.id });
      toast.success(
        t('dualWallet.trialStartedToast', {
          packageName: res.packageName,
          days: 7,
        })
      );
      await authStore.refreshIdentity();
      await loadData(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('dualWallet.trialStartErrorFallback');
      toast.error(msg);
    } finally {
      setIsStartingTrialId(null);
    }
  };

  const handleToggleAutoRenew = async (nextVal: boolean): Promise<void> => {
    if (isTogglingAutoRenew) return;
    setIsTogglingAutoRenew(true);
    try {
      await callToggleStudentAutoRenew({ autoRenew: nextVal });
      toast.success(
        nextVal
          ? t('dualWallet.autoRenewEnabledToast')
          : t('dualWallet.autoRenewDisabledToast')
      );
      await authStore.refreshIdentity();
      await loadData(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('dualWallet.autoRenewToggleError');
      toast.error(msg);
    } finally {
      setIsTogglingAutoRenew(false);
    }
  };

  const handlePurchased = async (): Promise<void> => {
    await authStore.refreshIdentity();
    await loadData(false);
  };

  const activeSub = useMemo(
    () =>
      bundle
        ? isSubscriptionActive({
            subscriptionStatus: bundle.subscriptionStatus,
            subscriptionEndDate: bundle.subscriptionEndDateMs,
          })
        : false,
    [bundle]
  );

  const aiQuotaMax =
    bundle?.entitlementSnapshot?.quotas.aiQuestionQuota ??
    aiPoolSnapshot?.aiQuestionQuota ??
    0;
  const aiQuotaUsed =
    bundle?.entitlementSnapshot
      ? bundle.askedAiQuestionsCount
      : aiPoolSnapshot?.aiQuestionUsed ?? 0;
  const aiUsagePct =
    aiQuotaMax > 0 ? Math.min(100, Math.round((aiQuotaUsed / aiQuotaMax) * 100)) : 0;

  const txColumns: ColumnDef<WalletTransactionDoc>[] = [
    {
      key: 'description',
      label: t('studentEntitlements.colTxType'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.description ||
              row.packageName ||
              formatWalletTransactionTypeLabel(row.transactionType)}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.type === 'DEPOSIT'
              ? t('dualWallet.txTypeStudentDeposit')
              : row.type === 'WITHDRAWAL'
                ? t('dualWallet.txTypeSubscriptionSpend')
                : formatWalletTransactionTypeLabel(row.transactionType)}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      label: t('studentEntitlements.colAmount'),
      align: 'right',
      render: (row) => {
        const isWithdrawal = row.type === 'WITHDRAWAL' || row.amount < 0;
        const absAmount = Math.abs(row.amount);
        return (
          <span
            className={`font-mono text-sm font-semibold tabular-nums ${
              isWithdrawal
                ? 'text-[var(--status-danger)]'
                : 'text-[var(--status-success)]'
            }`}
          >
            {isWithdrawal ? '-' : '+'}
            {formatCurrency(absAmount)}
          </span>
        );
      },
    },
    {
      key: 'balanceAfter',
      label: t('studentEntitlements.colBalanceAfter'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {formatCurrency(row.balanceAfter)}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: t('studentEntitlements.colCreatedAt'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
  ];

  const activePlanTitle =
    bundle?.entitlementSnapshot?.packageName ||
    (bundle?.subscriptionPlan === 'gold'
      ? 'Sınırsız Zirve VIP (Altın)'
      : bundle?.subscriptionPlan === 'silver'
        ? 'Akademik Momentum (Gümüş)'
        : bundle?.subscriptionPlan === 'bronze'
          ? 'Akademik Kıvılcım (Bronz)'
          : t('dualWallet.noActivePlanLabel'));

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
            {t(page.titleKey)}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {studentUiPolicy.hideBillingAndPricing
              ? t('studentEntitlements.institutionManagedBannerDesc')
              : t('dualWallet.studentPageSubtitle')}
          </p>
        </div>
        {!studentUiPolicy.hideBillingAndPricing && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('/ogrenci/kesif')}
          >
            {t('studentEntitlements.discoverCoachesCta')}
          </Button>
        )}
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!bundle}
        onRetry={() => void loadData(false)}
      >
        {bundle && (
          <>
            {studentUiPolicy.hideBillingAndPricing ? (
              /* Kurumsal koçluk sponsorlu görünüm (Senaryo 2, 4, 5): bireysel cüzdan & paket fiyatları gizli */
              <div className="space-y-4">
                <Card className="p-6 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      {t('relationModel.coachingSponsoredByOrgBadge', {
                        orgName: sponsorOrgName,
                      })}
                    </h2>
                    <Badge tone="info">
                      {t('studentEntitlements.institutionManagedBadge')}
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] max-w-3xl">
                    {t('studentEntitlements.institutionManagedBannerDesc')}
                  </p>
                </Card>

                <Card className="p-5 space-y-2">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    {t('studentEntitlements.aiQuotaTitle')}
                  </span>
                  <div className="font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                    {formatNumber(aiPoolSnapshot?.aiQuestionUsed ?? 0)} /{' '}
                    {formatNumber(aiPoolSnapshot?.aiQuestionQuota ?? 0)}
                  </div>
                  <progress
                    value={aiPoolSnapshot?.usagePercent ?? 0}
                    max={100}
                    className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)] accent-[var(--accent-primary)]"
                  />
                </Card>
              </div>
            ) : (
              /* Bireysel öğrenci: Çift Katmanlı Cüzdan ve 28 Günlük Paket Yönetimi */
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {/* Katman 2: Öğrenci TL Cüzdanı */}
                  <Card className="flex flex-col justify-between p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-muted)]">
                        {t('dualWallet.studentWalletCardTitle')}
                      </span>
                      <Wallet
                        className="h-4 w-4 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--status-success)]">
                      {formatCurrency(bundle.walletBalance)}
                    </div>
                    <p className="mt-2 text-xs text-[var(--text-muted)]">
                      {t('dualWallet.studentWalletCardHint')}
                    </p>
                  </Card>

                  {/* Aktif Paket & Oto-Yenileme */}
                  <Card className="flex flex-col justify-between p-5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--text-muted)]">
                          {t('dualWallet.activeSubscriptionCardTitle')}
                        </span>
                        <Badge
                          tone={
                            activeSub
                              ? bundle.isTrial
                                ? 'info'
                                : 'success'
                              : 'neutral'
                          }
                          size="sm"
                        >
                          {activeSub
                            ? bundle.isTrial
                              ? t('dualWallet.activeTrialBadge')
                              : t('dualWallet.activePlanBadge')
                            : t('dualWallet.inactivePlanBadge')}
                        </Badge>
                      </div>
                      <div className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                        {activePlanTitle}
                      </div>
                      {bundle.subscriptionEndDateMs && (
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {t('dualWallet.endsAtLabel', {
                              date: formatDateTime(bundle.subscriptionEndDateMs),
                            })}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--text-secondary)]">
                        {t('dualWallet.autoRenewToggleLabel')}
                      </span>
                      <Switch
                        checked={bundle.autoRenew}
                        disabled={isTogglingAutoRenew}
                        onChange={(checked) =>
                          void handleToggleAutoRenew(checked)
                        }
                      />
                    </div>
                  </Card>

                  {/* Yapay Zeka Soru Kotası */}
                  <Card className="flex flex-col justify-between p-5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--text-muted)]">
                          {t('studentEntitlements.aiQuotaTitle')}
                        </span>
                        <Sparkles
                          className="h-4 w-4 text-[var(--accent-primary)]"
                          aria-hidden="true"
                        />
                      </div>
                      <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                        {formatNumber(aiQuotaUsed)} / {formatNumber(aiQuotaMax)}
                      </div>
                      <progress
                        value={aiUsagePct}
                        max={100}
                        className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)] accent-[var(--accent-primary)]"
                      />
                    </div>
                    <p className="mt-2 text-xs text-[var(--text-muted)]">
                      {aiQuotaMax > 0
                        ? t('studentEntitlements.aiQuotaUsageHint', {
                            percent: aiUsagePct,
                          })
                        : t('dualWallet.aiQuotaNotInPlanHint')}
                    </p>
                  </Card>

                  {/* Bağlı Eğitim Koçu */}
                  <Card className="flex flex-col justify-between p-5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--text-muted)]">
                          {t('dualWallet.linkedCoachCardTitle')}
                        </span>
                        <UserCheck
                          className="h-4 w-4 text-[var(--status-success)]"
                          aria-hidden="true"
                        />
                      </div>
                      <div className="mt-2 text-base font-semibold text-[var(--text-primary)]">
                        {bundle.activeCoachName || t('studentEntitlements.noActiveCoachBadge')}
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {bundle.activeCoachId
                          ? t('dualWallet.linkedCoachWalletHint')
                          : t('studentEntitlements.noActiveCoachDesc')}
                      </p>
                    </div>
                  </Card>
                </div>

                {/* Koç Paketleri & 7 Günlük Deneme */}
                <StudentPackagesGrid
                  packages={bundle.packages}
                  specialDiscounts={bundle.specialDiscounts}
                  activePackageId={bundle.subscriptionPackageId ?? bundle.subscriptionPlan}
                  isActiveSubscription={activeSub}
                  isTrial={bundle.isTrial}
                  hasUsedTrial={bundle.hasUsedTrial}
                  activeCoachId={bundle.activeCoachId}
                  globalPolicy={bundle.globalPolicy}
                  coachOverrides={bundle.coachOverrides}
                  isStartingTrialId={isStartingTrialId}
                  onStartTrial={handleStartTrial}
                  onSelectPackage={(pkg) => setSelectedPkg(pkg)}
                  onDiscoverCoaches={() => onNavigate('/ogrenci/kesif')}
                />

                {/* Abonelik Geçmişi */}
                {bundle.subscriptionHistory.length > 0 && (
                  <Card className="p-5 space-y-3">
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      {t('dualWallet.subscriptionHistoryTitle')}
                    </h2>
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {bundle.subscriptionHistory.slice(0, 10).map((item, idx) => (
                        <div
                          key={`${item.dateIso}_${item.packageId}_${idx}`}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5">
                            <p className="font-medium text-[var(--text-primary)]">
                              {item.packageName || item.packageId}
                            </p>
                            <p className="text-[var(--text-muted)]">
                              {formatDateTime(item.dateIso)}
                              {item.couponCode
                                ? ` · ${t('dualWallet.couponAppliedTag', {
                                    code: item.couponCode,
                                  })}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge tone="neutral" size="sm">
                              {t(`dualWallet.historyAction_${item.action}`)}
                            </Badge>
                            {typeof item.amountPaid === 'number' && item.amountPaid > 0 && (
                              <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                                {formatCurrency(item.amountPaid)}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                {/* Cüzdan Hareketleri */}
                <Card className="space-y-4 p-5">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      {t('dualWallet.studentTransactionsTitle')}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      {t('dualWallet.studentTransactionsSubtitle')}
                    </p>
                  </div>

                  {bundle.transactions.length === 0 ? (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-6 text-center text-xs text-[var(--text-muted)]">
                      {t('dualWallet.studentEmptyTransactionsDesc')}
                    </div>
                  ) : (
                    <DataTable
                      columns={txColumns}
                      data={bundle.transactions}
                      getRowKey={(r) => r.id}
                    />
                  )}
                </Card>

                {/* Tekli Cüzdan Ödeme Modalı */}
                <StudentCheckoutModal
                  open={selectedPkg !== null}
                  onClose={() => setSelectedPkg(null)}
                  pkg={selectedPkg}
                  walletBalance={bundle.walletBalance}
                  activeCoachName={bundle.activeCoachName}
                  specialDiscountPercent={
                    selectedPkg
                      ? Number(bundle.specialDiscounts[selectedPkg.id] ?? 0) || 0
                      : 0
                  }
                  globalPolicy={bundle.globalPolicy}
                  coachOverrides={bundle.coachOverrides}
                  isUpgrade={activeSub}
                  onPurchased={handlePurchased}
                />
              </>
            )}
          </>
        )}
      </DataStateBoundary>
    </div>
  );
}
