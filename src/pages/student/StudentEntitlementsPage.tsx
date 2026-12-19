// FILE: src/pages/student/StudentEntitlementsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  studentAccountService,
  type StudentEntitlementsBundle,
} from '@/lib/services/student-account.service';
import {
  studentAiVaultService,
  type StudentAiQuotaSnapshot,
} from '@/lib/services/student-ai-vault.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import type { WalletTransactionDoc } from '@/lib/types/domains/commerce';
import { resolveStudentUiPolicy } from '@/lib/utils/access-gate-rules';

export default function StudentEntitlementsPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t, formatCurrency, formatDateTime, formatNumber } = useI18nStore();
  const { firebaseUser, profile, memberships } = useAuthStore();
  const activeUid = firebaseUser?.uid ?? profile?.uid ?? 'demo-student-01';
  const studentUiPolicy = useMemo(
    () => resolveStudentUiPolicy(profile, memberships),
    [profile, memberships]
  );

  const [bundle, setBundle] = useState<StudentEntitlementsBundle | null>(null);
  const [aiPoolSnapshot, setAiPoolSnapshot] =
    useState<StudentAiQuotaSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const loadEntitlements = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, quotaSnap] = await Promise.all([
        studentAccountService.getStudentEntitlements(activeUid),
        studentAiVaultService
          .getStudentAiQuotaSnapshot(activeUid)
          .catch(() => null),
      ]);
      setBundle(data);
      setAiPoolSnapshot(quotaSnap);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [activeUid]);

  useEffect(() => {
    void loadEntitlements();
  }, [loadEntitlements]);

  const txColumns: ColumnDef<WalletTransactionDoc>[] = [
    {
      key: 'transactionType',
      label: t('studentEntitlements.colTxType'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.description || row.transactionType}
          </div>
          <div className="font-mono text-xs text-[var(--text-muted)]">
            {row.transactionType} · {row.balanceBucket}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      label: t('studentEntitlements.colAmount'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-sm font-semibold tabular-nums text-[var(--status-success)]">
          +{formatCurrency(row.amount)}
        </span>
      ),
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

  const sub = bundle?.subscription;
  const coachLink = bundle?.activeCoachLink;
  const bonusBalance = bundle?.wallet?.bonusBalance ?? 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
            {t(page.titleKey)}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('studentEntitlements.pageSubtitle')}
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
        onRetry={() => void loadEntitlements()}
      >
        {bundle && sub && (
          <>
            {/* 1. Üst Bilgi Kartı: Kurum Yönetimli veya Temel Akademik Araçlar %100 Ücretsiz */}
            <Card className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {studentUiPolicy.hideBillingAndPricing
                      ? t('studentEntitlements.institutionManagedBannerTitle')
                      : t('studentEntitlements.freeCoreBannerTitle')}
                  </h2>
                  <Badge tone={studentUiPolicy.hideBillingAndPricing ? 'info' : 'success'}>
                    {studentUiPolicy.hideBillingAndPricing
                      ? t('studentEntitlements.institutionManagedBadge')
                      : t('studentEntitlements.freeForeverBadge')}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--text-muted)] max-w-3xl">
                  {studentUiPolicy.hideBillingAndPricing
                    ? t('studentEntitlements.institutionManagedBannerDesc')
                    : t('studentEntitlements.freeCoreBannerDesc')}
                </p>
              </div>
              {!studentUiPolicy.hideBillingAndPricing && (
                <div className="font-mono text-xs text-[var(--text-muted)] shrink-0">
                  {sub.planCode} · {sub.billingType}
                </div>
              )}
            </Card>

            {/* 2. Hak & Dönem Özeti */}
            <div
              className={`grid grid-cols-1 gap-4 ${
                studentUiPolicy.hideBillingAndPricing ? 'lg:grid-cols-2' : 'lg:grid-cols-3'
              }`}
            >
              {/* Sponsorlu AI Soru Kotası */}
              <Card className="flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      {t('studentEntitlements.aiQuotaTitle')}
                    </span>
                    <Badge tone="info">
                      {aiPoolSnapshot?.activePoolType ===
                        'organization_sponsored' ||
                      aiPoolSnapshot?.activePoolType === 'coach_sponsored'
                        ? t('studentEntitlements.sourceSponsored')
                        : bundle.isDefaultFreeEntitlement
                          ? t('studentEntitlements.sourceBasicFree')
                          : t('studentEntitlements.sourceSponsored')}
                    </Badge>
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                    {formatNumber(
                      aiPoolSnapshot?.aiQuestionUsed ?? sub.aiQuestionUsed
                    )}{' '}
                    /{' '}
                    {formatNumber(
                      aiPoolSnapshot?.aiQuestionQuota ?? sub.aiQuestionQuota
                    )}
                  </div>
                  <progress
                    value={
                      aiPoolSnapshot?.usagePercent ?? bundle.aiQuotaUsagePercent
                    }
                    max={100}
                    className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)] accent-[var(--accent-primary)]"
                  />

                  {aiPoolSnapshot && aiPoolSnapshot.pools.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        {t('aiQuotaPools.priorityHeading')}
                      </p>
                      <div className="space-y-1">
                        {aiPoolSnapshot.pools.map((pool) => (
                          <div
                            key={`${pool.priorityOrder}_${pool.poolType}`}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span
                              className={
                                pool.isActivePriority
                                  ? 'font-semibold text-[var(--text-primary)]'
                                  : 'text-[var(--text-secondary)]'
                              }
                            >
                              {pool.priorityOrder}. {t('aiQuotaPools.priorityUnit')}:{' '}
                              {t(pool.labelKey)}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
                              [{formatNumber(pool.used)}/{formatNumber(pool.quota)}]
                              {pool.isActivePriority
                                ? ` · ${t('aiQuotaPools.activeBadge')}`
                                : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <p className="mt-3 text-xs text-[var(--text-muted)]">
                  {t('studentEntitlements.aiQuotaUsageHint', {
                    percent:
                      aiPoolSnapshot?.usagePercent ??
                      bundle.aiQuotaUsagePercent,
                  })}
                </p>
              </Card>

              {/* Aktif 28 Günlük Koçluk Dönemi */}
              <Card className="flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      {t('studentEntitlements.coachCycleTitle')}
                    </span>
                    <Badge
                      tone={
                        coachLink?.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
                          ? 'success'
                          : coachLink?.accessStatus ===
                            LINK_ACCESS_STATUSES.GRACE_PERIOD
                          ? 'warning'
                          : coachLink?.accessStatus ===
                            LINK_ACCESS_STATUSES.FROZEN_LOCKED
                          ? 'danger'
                          : 'neutral'
                      }
                    >
                      {coachLink
                        ? coachLink.accessStatus
                        : t('studentEntitlements.noActiveCoachBadge')}
                    </Badge>
                  </div>
                  {coachLink ? (
                    <>
                      <div className="mt-2 text-base font-semibold text-[var(--text-primary)]">
                        {coachLink.providerSnapshot?.fullName ||
                          coachLink.providerId}
                      </div>
                      <div className="mt-1 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                        {bundle.remainingCoachPeriodDays !== null
                          ? t('studentEntitlements.remainingDaysLabel', {
                              days: bundle.remainingCoachPeriodDays,
                            })
                          : t('studentEntitlements.periodManagedByCoach')}
                      </div>
                      {coachLink.lockedFeatures.length > 0 && (
                        <div className="mt-2 rounded border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 p-2 text-xs text-[var(--status-danger)]">
                          {t('studentEntitlements.lockedFeaturesNotice', {
                            features: coachLink.lockedFeatures.join(', '),
                          })}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="mt-2 text-xs text-[var(--text-muted)]">
                      {t('studentEntitlements.noActiveCoachDesc')}
                    </p>
                  )}
                </div>
                {!studentUiPolicy.hideBillingAndPricing && (
                  <div className="mt-3">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onNavigate('/ogrenci/kesif')}
                    >
                      {t('studentEntitlements.discoverCoachesCta')}
                    </Button>
                  </div>
                )}
              </Card>

              {/* Ödül & Bonus Bakiyesi (Salt Okunur — Bireysel Öğrenciler İçin) */}
              {!studentUiPolicy.hideBillingAndPricing && (
                <Card className="flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-muted)]">
                        {t('studentEntitlements.bonusWalletTitle')}
                      </span>
                      <Badge tone="neutral">
                        {t('studentEntitlements.readOnlyBadge')}
                      </Badge>
                    </div>
                    <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--status-success)]">
                      {formatCurrency(bonusBalance)}
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[var(--text-muted)]">
                    {t('studentEntitlements.bonusWalletHint')}
                  </p>
                </Card>
              )}
            </div>

            {/* 3. Ödül & Bonus Hareket Geçmişi */}
            {!studentUiPolicy.hideBillingAndPricing && (
              <Card className="space-y-4 p-5">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {t('studentEntitlements.transactionsTableTitle')}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {t('studentEntitlements.transactionsTableSubtitle')}
                  </p>
                </div>

                {bundle.bonusTransactions.length === 0 ? (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-6 text-center text-xs text-[var(--text-muted)]">
                    {t('studentEntitlements.emptyTransactionsDesc')}
                  </div>
                ) : (
                  <DataTable
                    columns={txColumns}
                    data={bundle.bonusTransactions}
                    getRowKey={(r) => r.id}
                  />
                )}
              </Card>
            )}
          </>
        )}
      </DataStateBoundary>
    </div>
  );
}
