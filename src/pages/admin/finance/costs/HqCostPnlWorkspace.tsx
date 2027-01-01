// FILE: src/pages/admin/finance/costs/HqCostPnlWorkspace.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Coins,
  Landmark,
  MessageSquare,
  PieChart,
  RefreshCw,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Select,
  SkeletonLoader,
  Tabs,
  toast,
  type TabItem,
} from '@/components/ui';
import {
  hqCostPnlService,
  type HqCostPnlDataset,
} from '@/lib/services/hq-cost-pnl.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  buildHqPnlSummary,
  DEFAULT_HQ_COST_MODEL_CONFIG,
  SUPPORTED_CURRENCIES,
  type HqCostModelConfig,
  type OtherExpenseItem,
  type PnlPeriodKey,
  type SiteRevenueBasis,
  type SupportedCurrency,
} from '@/lib/utils/hq-cost-pnl';
import { AiCostsSubTab } from './AiCostsSubTab';
import { CommsCostsSubTab } from './CommsCostsSubTab';
import { OtherExpensesSubTab } from './OtherExpensesSubTab';
import { PnlSummarySubTab } from './PnlSummarySubTab';
import { SiteRevenueSubTab } from './SiteRevenueSubTab';

type CostWorkspaceSubTab =
  | 'summary'
  | 'site_revenue'
  | 'ai_costs'
  | 'comms_costs'
  | 'other_expenses';

export interface HqCostPnlWorkspaceProps {
  onConfigSaved?: () => void;
}

export function HqCostPnlWorkspace({ onConfigSaved }: HqCostPnlWorkspaceProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const actorUid = firebaseUser?.uid ?? profile?.uid ?? null;

  const [subTab, setSubTab] = useState<CostWorkspaceSubTab>('summary');
  const [period, setPeriod] = useState<PnlPeriodKey>('30d');
  const [revenueBasis, setRevenueBasis] =
    useState<SiteRevenueBasis>('cash_collected');
  const [reportCurrency, setReportCurrency] =
    useState<SupportedCurrency>('TRY');

  const [dataset, setDataset] = useState<HqCostPnlDataset | null>(null);
  const [draftConfig, setDraftConfig] = useState<HqCostModelConfig>(
    DEFAULT_HQ_COST_MODEL_CONFIG
  );
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await hqCostPnlService.loadDataset({
        maxRecordsPerSource: 250,
      });
      setDataset(next);
      setDraftConfig(next.config);
      setReportCurrency(next.config.defaultReportCurrency);
      setHasUnsavedDraft(false);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const persistConfig = useCallback(
    async (
      nextConfig: HqCostModelConfig,
      toastKey = 'hqCostPnl.configSavedToast'
    ) => {
      if (!actorUid) return;
      setSaving(true);
      try {
        const saved = await hqCostPnlService.saveCostModelConfig(
          actorUid,
          nextConfig
        );
        setDraftConfig(saved);
        setDataset((prev) => (prev ? { ...prev, config: saved } : prev));
        setHasUnsavedDraft(false);
        toast.success(t(toastKey));
        onConfigSaved?.();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('common.error'));
      } finally {
        setSaving(false);
      }
    },
    [actorUid, onConfigSaved, t]
  );

  const handleSaveDraft = useCallback(async () => {
    await persistConfig(draftConfig, 'hqCostPnl.configSavedToast');
  }, [draftConfig, persistConfig]);

  const handlePersistExpenses = useCallback(
    async (nextExpenses: OtherExpenseItem[], successToastKey: string) => {
      const nextConfig: HqCostModelConfig = {
        ...draftConfig,
        otherExpenses: nextExpenses,
      };
      await persistConfig(nextConfig, successToastKey);
    },
    [draftConfig, persistConfig]
  );

  const summary = useMemo(
    () =>
      buildHqPnlSummary({
        paymentLogs: dataset?.paymentLogs ?? [],
        walletTransactions: dataset?.walletTransactions ?? [],
        aiLogs: dataset?.aiLogs ?? [],
        commLogs: dataset?.commLogs ?? [],
        config: draftConfig,
        period,
        revenueBasis,
        reportCurrency,
        resolveLabel: (key) => t(key),
      }),
    [dataset, draftConfig, period, reportCurrency, revenueBasis, t]
  );

  const periodOptions = useMemo(
    () => [
      { value: '7d', label: t('hqCostPnl.period7d') },
      { value: '30d', label: t('hqCostPnl.period30d') },
      { value: 'this_month', label: t('hqCostPnl.periodThisMonth') },
      { value: '90d', label: t('hqCostPnl.period90d') },
      { value: '365d', label: t('hqCostPnl.period365d') },
      { value: 'all', label: t('hqCostPnl.periodAll') },
    ],
    [t]
  );

  const currencyOptions = useMemo(
    () => SUPPORTED_CURRENCIES.map((c) => ({ value: c, label: c })),
    []
  );

  const subTabs: readonly TabItem<CostWorkspaceSubTab>[] = useMemo(
    () => [
      {
        key: 'summary',
        label: t('hqCostPnl.subTabSummary'),
        icon: <PieChart className="h-4 w-4" />,
      },
      {
        key: 'site_revenue',
        label: t('hqCostPnl.subTabSiteRevenue'),
        icon: <Landmark className="h-4 w-4" />,
      },
      {
        key: 'ai_costs',
        label: t('hqCostPnl.subTabAiCosts'),
        icon: <Bot className="h-4 w-4" />,
      },
      {
        key: 'comms_costs',
        label: t('hqCostPnl.subTabCommsCosts'),
        icon: <MessageSquare className="h-4 w-4" />,
      },
      {
        key: 'other_expenses',
        label: t('hqCostPnl.subTabOtherExpenses'),
        icon: <Coins className="h-4 w-4" />,
      },
    ],
    [t]
  );

  if (loading && !dataset) {
    return <SkeletonLoader variant="card" count={4} />;
  }

  if (error && !dataset) {
    return <ErrorState error={error} onRetry={() => void loadData()} />;
  }

  return (
    <div className="space-y-5">
      {/* Control Strip */}
      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('hqCostPnl.workspaceTitle')}
              </h2>
              {hasUnsavedDraft && (
                <Badge tone="warning">
                  {t('hqCostPnl.unsavedChangesBadge')}
                </Badge>
              )}
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('hqCostPnl.fxRatesChip', {
                usd: draftConfig.exchangeRates.USD.toFixed(2),
                eur: draftConfig.exchangeRates.EUR.toFixed(2),
              })}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-40">
              <Select
                aria-label={t('hqCostPnl.periodLabel')}
                value={period}
                onChange={(e) => setPeriod(e.target.value as PnlPeriodKey)}
                options={periodOptions}
              />
            </div>

            <div className="w-28">
              <Select
                aria-label={t('hqCostPnl.reportCurrencyLabel')}
                value={reportCurrency}
                onChange={(e) =>
                  setReportCurrency(e.target.value as SupportedCurrency)
                }
                options={currencyOptions}
              />
            </div>

            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              loading={loading}
              onClick={() => void loadData()}
            >
              {t('common.refresh')}
            </Button>
          </div>
        </div>
      </Card>

      {/* Inner Cost & Revenue Sub-Tabs */}
      <Tabs
        items={subTabs}
        activeKey={subTab}
        onChange={setSubTab}
        ariaLabel={t('hqCostPnl.workspaceTitle')}
      />

      {subTab === 'summary' && (
        <PnlSummarySubTab
          summary={summary}
          revenueBasis={revenueBasis}
          onChangeRevenueBasis={setRevenueBasis}
          onJumpToTab={setSubTab}
        />
      )}

      {subTab === 'site_revenue' && (
        <SiteRevenueSubTab
          revenue={summary.revenue}
          reportCurrency={reportCurrency}
          revenueBasis={revenueBasis}
          onChangeRevenueBasis={setRevenueBasis}
        />
      )}

      {subTab === 'ai_costs' && (
        <AiCostsSubTab
          aiSummary={summary.ai}
          aiModels={draftConfig.aiModels}
          reportCurrency={reportCurrency}
          saving={saving}
          onChangeAiModels={(nextModels) => {
            setDraftConfig((prev) => ({ ...prev, aiModels: nextModels }));
            setHasUnsavedDraft(true);
          }}
          onSaveConfig={handleSaveDraft}
        />
      )}

      {subTab === 'comms_costs' && (
        <CommsCostsSubTab
          commsSummary={summary.comms}
          commsChannels={draftConfig.commsChannels}
          reportCurrency={reportCurrency}
          saving={saving}
          onChangeCommsChannels={(nextChannels) => {
            setDraftConfig((prev) => ({
              ...prev,
              commsChannels: nextChannels,
            }));
            setHasUnsavedDraft(true);
          }}
          onSaveConfig={handleSaveDraft}
        />
      )}

      {subTab === 'other_expenses' && (
        <OtherExpensesSubTab
          otherSummary={summary.other}
          otherExpenses={draftConfig.otherExpenses}
          exchangeRates={draftConfig.exchangeRates}
          defaultReportCurrency={draftConfig.defaultReportCurrency}
          reportCurrency={reportCurrency}
          saving={saving}
          onChangeExchangeRates={(nextRates) => {
            setDraftConfig((prev) => ({ ...prev, exchangeRates: nextRates }));
            setHasUnsavedDraft(true);
          }}
          onChangeDefaultReportCurrency={(nextCur) => {
            setDraftConfig((prev) => ({
              ...prev,
              defaultReportCurrency: nextCur,
            }));
            setReportCurrency(nextCur);
            setHasUnsavedDraft(true);
          }}
          onSaveRates={handleSaveDraft}
          onPersistExpenses={handlePersistExpenses}
        />
      )}
    </div>
  );
}
