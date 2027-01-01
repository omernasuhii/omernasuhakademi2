// FILE: src/pages/admin/finance/costs/SiteRevenueSubTab.tsx
import { useMemo, useState } from 'react';
import { Info, Landmark, Search, ShieldCheck } from 'lucide-react';
import {
  Card,
  EmptyState,
  Input,
  Select,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  SiteRevenueBasis,
  SiteRevenueSummary,
  SupportedCurrency,
} from '@/lib/utils/hq-cost-pnl';

export interface SiteRevenueSubTabProps {
  revenue: SiteRevenueSummary;
  reportCurrency: SupportedCurrency;
  revenueBasis: SiteRevenueBasis;
  onChangeRevenueBasis: (next: SiteRevenueBasis) => void;
}

export function SiteRevenueSubTab({
  revenue,
  reportCurrency,
  revenueBasis,
  onChangeRevenueBasis,
}: SiteRevenueSubTabProps) {
  const { t, formatCurrency, formatDateTime } = useI18nStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [streamFilter, setStreamFilter] = useState<string>('all');

  const userIds = useMemo(
    () =>
      revenue.transactions
        .map((tx) => tx.userId)
        .filter((id) => Boolean(id) && id !== '—'),
    [revenue.transactions]
  );
  const userNamesMap = useUserNamesMap(userIds);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return revenue.transactions.filter((tx) => {
      if (streamFilter !== 'all' && tx.streamKey !== streamFilter) {
        return false;
      }
      if (!q) return true;
      const userName = (userNamesMap[tx.userId] ?? tx.userId).toLowerCase();
      return (
        tx.id.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.userId.toLowerCase().includes(q) ||
        userName.includes(q)
      );
    });
  }, [revenue.transactions, searchQuery, streamFilter, userNamesMap]);

  return (
    <div className="space-y-5">
      {/* Scope & Basis Switcher */}
      <Card padding="md">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 max-w-3xl">
            <ShieldCheck className="h-5 w-5 text-[var(--status-success)] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('hqCostPnl.cashVsAccruedCompareTitle')}
              </h3>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                {t('hqCostPnl.siteRevenueExclusionNotice')}
              </p>
            </div>
          </div>

          <div className="w-full sm:w-72">
            <Select
              label={t('hqCostPnl.revenueBasisLabel')}
              value={revenueBasis}
              onChange={(e) =>
                onChangeRevenueBasis(e.target.value as SiteRevenueBasis)
              }
              options={[
                {
                  value: 'cash_collected',
                  label: t('hqCostPnl.basisCashCollected'),
                },
                {
                  value: 'accrued_earned',
                  label: t('hqCostPnl.basisAccruedEarned'),
                },
              ]}
            />
          </div>
        </div>

        {/* Dual comparison strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-4 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => onChangeRevenueBasis('cash_collected')}
            className={`text-left p-3 rounded-[var(--radius-md)] border transition-colors cursor-pointer ${
              revenueBasis === 'cash_collected'
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/30'
                : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
            }`}
          >
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.basisCashCollected')}
            </span>
            <p className="text-[length:var(--text-xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1">
              {formatCurrency(revenue.cashCollectedTotalReport, reportCurrency)}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onChangeRevenueBasis('accrued_earned')}
            className={`text-left p-3 rounded-[var(--radius-md)] border transition-colors cursor-pointer ${
              revenueBasis === 'accrued_earned'
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/30'
                : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
            }`}
          >
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.basisAccruedEarned')}
            </span>
            <p className="text-[length:var(--text-xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1">
              {formatCurrency(revenue.accruedEarnedTotalReport, reportCurrency)}
            </p>
          </button>
        </div>
      </Card>

      {/* Revenue Stream Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {revenue.streams.map((stream) => (
          <Card key={stream.streamKey} padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t(stream.labelKey)}
              </span>
              <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                %{stream.sharePercent}
              </span>
            </div>
            <p className="text-[length:var(--text-xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
              {formatCurrency(stream.amountReport, reportCurrency)}
            </p>
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
              <span>{stream.count} işlem</span>
              {reportCurrency !== 'TRY' && (
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  {formatCurrency(stream.amountTry, 'TRY')}
                </span>
              )}
            </div>
          </Card>
        ))}
      </section>

      {/* Site Revenue Transactions Table */}
      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-[var(--status-success)]" />
            <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('hqCostPnl.siteRevenueTxTableTitle')}
            </h3>
            <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
              ({filteredTransactions.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="w-full sm:w-56">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('common.search')}
                leftAddon={<Search className="h-4 w-4" />}
              />
            </div>
            <div className="w-full sm:w-52">
              <Select
                aria-label={t('common.filter')}
                value={streamFilter}
                onChange={(e) => setStreamFilter(e.target.value)}
                options={[
                  { value: 'all', label: t('common.all') },
                  ...revenue.streams.map((s) => ({
                    value: s.streamKey,
                    label: t(s.labelKey),
                  })),
                ]}
              />
            </div>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="py-8">
            <EmptyState
              icon={<Info className="h-6 w-6" />}
              title={t('hqCostPnl.siteRevenueEmptyTitle')}
              description={t('hqCostPnl.siteRevenueEmptyDesc')}
            />
          </div>
        ) : (
          <div className="overflow-x-auto mt-3">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                  <th className="py-2.5 pr-4">{t('hqCostPnl.colItem')}</th>
                  <th className="py-2.5 px-3">
                    {t('adminCommerceFinance.colUser')}
                  </th>
                  <th className="py-2.5 px-3">{t('hqCostPnl.colDetail')}</th>
                  <th className="py-2.5 px-3 text-right">
                    {t('hqCostPnl.colReportAmount', { currency: reportCurrency })}
                  </th>
                  <th className="py-2.5 pl-3 text-right">
                    {t('adminCommerceFinance.colDate')}
                  </th>
                </tr>
              </thead>
              <tbody className="text-[length:var(--text-sm)]">
                {filteredTransactions.slice(0, 60).map((tx) => {
                  const streamObj = revenue.streams.find(
                    (s) => s.streamKey === tx.streamKey
                  );
                  return (
                    <tr
                      key={`${tx.source}_${tx.id}`}
                      className="border-b border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]/40 transition-colors"
                    >
                      <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                        {streamObj ? t(streamObj.labelKey) : tx.streamKey}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                        {tx.userId === '—'
                          ? '—'
                          : (userNamesMap[tx.userId] ?? tx.userId)}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-muted)] max-w-xs truncate">
                        {tx.description}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[var(--status-success)]">
                        +{formatCurrency(tx.amountReport, reportCurrency)}
                      </td>
                      <td className="py-2.5 pl-3 text-right text-[length:var(--text-xs)] text-[var(--text-muted)] whitespace-nowrap">
                        {formatDateTime(tx.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
