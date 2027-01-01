// FILE: src/pages/admin/finance/costs/PnlSummarySubTab.tsx
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Landmark,
  Percent,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Button, Card, Select } from '@/components/ui';
import { triggerCsvDownload } from '@/lib/services/commerce-finance-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  exportPnlSummaryCsv,
  type HqPnlSummary,
  type SiteRevenueBasis,
} from '@/lib/utils/hq-cost-pnl';

export interface PnlSummarySubTabProps {
  summary: HqPnlSummary;
  revenueBasis: SiteRevenueBasis;
  onChangeRevenueBasis: (next: SiteRevenueBasis) => void;
  onJumpToTab: (
    tab: 'site_revenue' | 'ai_costs' | 'comms_costs' | 'other_expenses'
  ) => void;
}

export function PnlSummarySubTab({
  summary,
  revenueBasis,
  onChangeRevenueBasis,
  onJumpToTab,
}: PnlSummarySubTabProps) {
  const { t, formatCurrency } = useI18nStore();
  const cur = summary.reportCurrency;
  const isProfitable = summary.netProfit >= 0;

  const revenueRows = summary.statementRows.filter(
    (r) => r.section === 'revenue'
  );
  const expenseRows = summary.statementRows.filter(
    (r) => r.section === 'expense'
  );

  const maxBar = Math.max(summary.totalSiteRevenue, summary.totalCost, 1);
  const revenueBarPct = Math.min(
    100,
    Math.round((summary.totalSiteRevenue / maxBar) * 100)
  );
  const costBarPct = Math.min(
    100,
    Math.round((summary.totalCost / maxBar) * 100)
  );

  const aiShare =
    summary.totalCost > 0
      ? Math.round((summary.totalAiCost / summary.totalCost) * 100)
      : 0;
  const commsShare =
    summary.totalCost > 0
      ? Math.round((summary.totalCommsCost / summary.totalCost) * 100)
      : 0;
  const otherShare =
    summary.totalCost > 0 ? Math.max(0, 100 - aiShare - commsShare) : 0;

  const handleExportCsv = () => {
    const csv = exportPnlSummaryCsv(summary);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`gelir-gider-ozeti-${summary.period}-${stamp}.csv`, csv);
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card padding="sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.kpiSiteRevenueTitle')}
            </span>
            <Landmark className="h-4 w-4 text-[var(--status-success)] shrink-0" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
            {formatCurrency(summary.totalSiteRevenue, cur)}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
            {t('hqCostPnl.kpiSiteRevenueSub', {
              count: summary.revenue.transactionCount,
            })}
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.kpiTotalCostTitle')}
            </span>
            <ArrowDownRight className="h-4 w-4 text-[var(--status-danger)] shrink-0" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
            {formatCurrency(summary.totalCost, cur)}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1 truncate">
            {t('hqCostPnl.kpiTotalCostSub', {
              ai: formatCurrency(summary.totalAiCost, cur),
              comms: formatCurrency(summary.totalCommsCost, cur),
              other: formatCurrency(summary.totalOtherCost, cur),
            })}
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.kpiNetProfitTitle')}
            </span>
            {isProfitable ? (
              <TrendingUp className="h-4 w-4 text-[var(--status-success)] shrink-0" />
            ) : (
              <TrendingDown className="h-4 w-4 text-[var(--status-danger)] shrink-0" />
            )}
          </div>
          <p
            className={`text-[length:var(--text-2xl)] font-bold font-mono tabular-nums mt-1.5 ${
              isProfitable
                ? 'text-[var(--status-success)]'
                : 'text-[var(--status-danger)]'
            }`}
          >
            {summary.netProfit > 0 ? '+' : ''}
            {formatCurrency(summary.netProfit, cur)}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
            {t('hqCostPnl.kpiNetMarginSub', {
              margin: summary.profitMarginPercent,
            })}
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.kpiCostRatioTitle')}
            </span>
            <Percent className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
            %{summary.costToRevenuePercent}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
            {t('hqCostPnl.kpiCostRatioSub')}
          </p>
        </Card>
      </section>

      {/* Proportional Visual Comparison & Expense Mix */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card padding="md">
          <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] mb-4">
            {t('hqCostPnl.visualComparisonTitle')}
          </h3>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[length:var(--text-xs)]">
                <button
                  type="button"
                  onClick={() => onJumpToTab('site_revenue')}
                  className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--status-success)]" />
                  {t('hqCostPnl.kpiSiteRevenueTitle')}
                </button>
                <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                  {formatCurrency(summary.totalSiteRevenue, cur)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--status-success)] transition-all duration-300"
                  style={{ width: `${revenueBarPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[length:var(--text-xs)]">
                <span className="font-medium text-[var(--text-primary)] inline-flex items-center gap-1">
                  <ArrowDownRight className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                  {t('hqCostPnl.kpiTotalCostTitle')}
                </span>
                <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                  {formatCurrency(summary.totalCost, cur)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--status-danger)] transition-all duration-300"
                  style={{ width: `${costBarPct}%` }}
                />
              </div>
            </div>
          </div>
        </Card>

        <Card padding="md">
          <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] mb-4">
            {t('hqCostPnl.visualExpenseMixTitle')}
          </h3>
          <div className="space-y-3">
            <div className="h-3 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden flex">
              {aiShare > 0 && (
                <div
                  className="h-full bg-[var(--accent-primary)] transition-all duration-300"
                  style={{ width: `${aiShare}%` }}
                />
              )}
              {commsShare > 0 && (
                <div
                  className="h-full bg-[var(--status-info)] transition-all duration-300"
                  style={{ width: `${commsShare}%` }}
                />
              )}
              {otherShare > 0 && (
                <div
                  className="h-full bg-[var(--status-warning)] transition-all duration-300"
                  style={{ width: `${otherShare}%` }}
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onJumpToTab('ai_costs')}
                className="text-left p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--accent-primary)] shrink-0" />
                  <span>{t('hqCostPnl.subTabAiCosts')}</span>
                </div>
                <p className="font-mono tabular-nums font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)] mt-1">
                  {formatCurrency(summary.totalAiCost, cur)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono tabular-nums">
                  %{aiShare}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onJumpToTab('comms_costs')}
                className="text-left p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--status-info)] shrink-0" />
                  <span>{t('hqCostPnl.subTabCommsCosts')}</span>
                </div>
                <p className="font-mono tabular-nums font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)] mt-1">
                  {formatCurrency(summary.totalCommsCost, cur)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono tabular-nums">
                  %{commsShare}
                </p>
              </button>

              <button
                type="button"
                onClick={() => onJumpToTab('other_expenses')}
                className="text-left p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--status-warning)] shrink-0" />
                  <span>{t('hqCostPnl.subTabOtherExpenses')}</span>
                </div>
                <p className="font-mono tabular-nums font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)] mt-1">
                  {formatCurrency(summary.totalOtherCost, cur)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono tabular-nums">
                  %{otherShare}
                </p>
              </button>
            </div>
          </div>
        </Card>
      </section>

      {/* Formal Income Statement (Gelir–Gider Tablosu) */}
      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('hqCostPnl.pnlTableTitle')}
            </h3>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] mt-0.5">
              {t('hqCostPnl.siteRevenueExclusionNotice')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-64">
              <Select
                aria-label={t('hqCostPnl.revenueBasisLabel')}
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
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={handleExportCsv}
            >
              {t('hqCostPnl.exportPnlCsvCta')}
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto mt-3">
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                <th className="py-2.5 pr-4">{t('hqCostPnl.colItem')}</th>
                <th className="py-2.5 px-3">{t('hqCostPnl.colDetail')}</th>
                <th className="py-2.5 px-3 text-right">
                  {t('hqCostPnl.colNativeAmount')}
                </th>
                <th className="py-2.5 px-3 text-right">
                  {t('hqCostPnl.colReportAmount', { currency: cur })}
                </th>
                <th className="py-2.5 pl-3 text-right">
                  {t('hqCostPnl.colShare')}
                </th>
              </tr>
            </thead>
            <tbody className="text-[length:var(--text-sm)]">
              {/* Revenue Section Header */}
              <tr className="bg-[var(--bg-surface-elevated)]">
                <td
                  colSpan={5}
                  className="py-2 px-3 text-[length:var(--text-xs)] font-semibold tracking-wide text-[var(--status-success)]"
                >
                  {t('hqCostPnl.pnlSectionRevenues')}
                </td>
              </tr>
              {revenueRows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]/40 transition-colors"
                >
                  <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                    {row.label}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                    {row.detail}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-muted)] text-[length:var(--text-xs)]">
                    {row.nativeSummary}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-[var(--status-success)]">
                    +{formatCurrency(row.amountReport, cur)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[var(--text-muted)]">
                    %{row.sharePercent}
                  </td>
                </tr>
              ))}
              <tr className="border-b-2 border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]/60 font-semibold">
                <td colSpan={3} className="py-2.5 pr-4 text-[var(--text-primary)]">
                  {t('hqCostPnl.pnlTotalRevenueRow')}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--status-success)]">
                  +{formatCurrency(summary.totalSiteRevenue, cur)}
                </td>
                <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                  %100
                </td>
              </tr>

              {/* Expense Section Header */}
              <tr className="bg-[var(--bg-surface-elevated)]">
                <td
                  colSpan={5}
                  className="py-2 px-3 text-[length:var(--text-xs)] font-semibold tracking-wide text-[var(--status-danger)]"
                >
                  {t('hqCostPnl.pnlSectionExpenses')}
                </td>
              </tr>
              {expenseRows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]/40 transition-colors"
                >
                  <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                    {row.label}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                    {row.detail}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-muted)] text-[length:var(--text-xs)]">
                    {row.nativeSummary}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-[var(--status-danger)]">
                    -{formatCurrency(row.amountReport, cur)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[var(--text-muted)]">
                    %{row.sharePercent}
                  </td>
                </tr>
              ))}
              <tr className="border-b-2 border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]/60 font-semibold">
                <td colSpan={3} className="py-2.5 pr-4 text-[var(--text-primary)]">
                  {t('hqCostPnl.pnlTotalExpenseRow')}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--status-danger)]">
                  -{formatCurrency(summary.totalCost, cur)}
                </td>
                <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                  %100
                </td>
              </tr>

              {/* Net Result Footer Row */}
              <tr className="bg-[var(--bg-surface-elevated)] font-bold">
                <td
                  colSpan={3}
                  className="py-3.5 px-3 text-[length:var(--text-base)] text-[var(--text-primary)]"
                >
                  {t('hqCostPnl.pnlNetResultRow')}
                </td>
                <td
                  className={`py-3.5 px-3 text-right font-mono tabular-nums text-[length:var(--text-base)] ${
                    isProfitable
                      ? 'text-[var(--status-success)]'
                      : 'text-[var(--status-danger)]'
                  }`}
                >
                  {summary.netProfit > 0 ? '+' : ''}
                  {formatCurrency(summary.netProfit, cur)}
                </td>
                <td className="py-3.5 pl-3 text-right font-mono tabular-nums text-[var(--text-primary)]">
                  %{summary.profitMarginPercent}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
