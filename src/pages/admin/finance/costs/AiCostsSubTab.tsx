// FILE: src/pages/admin/finance/costs/AiCostsSubTab.tsx
import { useState } from 'react';
import {
  Bot,
  Cpu,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  Switch,
} from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  DEFAULT_HQ_COST_MODEL_CONFIG,
  SUPPORTED_CURRENCIES,
  type AiCostSummary,
  type AiModelPricingRule,
  type SupportedCurrency,
} from '@/lib/utils/hq-cost-pnl';

export interface AiCostsSubTabProps {
  aiSummary: AiCostSummary;
  aiModels: AiModelPricingRule[];
  reportCurrency: SupportedCurrency;
  saving: boolean;
  onChangeAiModels: (next: AiModelPricingRule[]) => void;
  onSaveConfig: () => Promise<void>;
}

const CURRENCY_OPTIONS = SUPPORTED_CURRENCIES.map((c) => ({
  value: c,
  label: c,
}));

export function AiCostsSubTab({
  aiSummary,
  aiModels,
  reportCurrency,
  saving,
  onChangeAiModels,
  onSaveConfig,
}: AiCostsSubTabProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();
  const [newModelKey, setNewModelKey] = useState('');
  const [newModelLabel, setNewModelLabel] = useState('');

  const updateRule = (
    index: number,
    patch: Partial<AiModelPricingRule>
  ): void => {
    const next = aiModels.map((item, idx) =>
      idx === index ? { ...item, ...patch } : item
    );
    onChangeAiModels(next);
  };

  const handleAddModel = (): void => {
    const cleanKey = newModelKey.trim();
    if (!cleanKey) return;
    if (
      aiModels.some(
        (m) => m.modelKey.toLowerCase() === cleanKey.toLowerCase()
      )
    ) {
      return;
    }
    const nextRule: AiModelPricingRule = {
      id: `ai_${Date.now()}`,
      modelKey: cleanKey,
      label: newModelLabel.trim() || cleanKey,
      inputPricePer1M: 0.15,
      outputPricePer1M: 0.6,
      currency: 'USD',
      isActive: true,
    };
    onChangeAiModels([...aiModels, nextRule]);
    setNewModelKey('');
    setNewModelLabel('');
  };

  const handleRemoveModel = (index: number): void => {
    if (aiModels.length <= 1) return;
    onChangeAiModels(aiModels.filter((_, idx) => idx !== index));
  };

  const handleResetDefaults = (): void => {
    onChangeAiModels(
      DEFAULT_HQ_COST_MODEL_CONFIG.aiModels.map((m) => ({ ...m }))
    );
  };

  return (
    <div className="space-y-5">
      {/* AI KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.aiSummaryCalls')}
            </span>
            <Bot className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
            {formatNumber(aiSummary.totalCalls)}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
            {aiSummary.successCalls} başarılı · {aiSummary.errorCalls} hatalı
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.aiSummaryTokens')}
            </span>
            <Cpu className="h-4 w-4 text-[var(--status-info)]" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
            {formatNumber(aiSummary.totalTokens)}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
            {t('hqCostPnl.aiSummaryPromptCompletion', {
              prompt: formatNumber(aiSummary.promptTokens),
              completion: formatNumber(aiSummary.completionTokens),
            })}
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.aiSummaryCost')}
            </span>
            <Sparkles className="h-4 w-4 text-[var(--status-warning)]" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--status-danger)] mt-1.5">
            {formatCurrency(aiSummary.totalCostReport, reportCurrency)}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
            {aiSummary.byModel.length} model · {reportCurrency}
          </p>
        </Card>
      </section>

      {/* Multi-Currency AI Pricing Editor */}
      <Card padding="md">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('hqCostPnl.aiPricingEditorTitle')}
            </h3>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5 max-w-2xl">
              {t('hqCostPnl.aiPricingEditorDesc')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              disabled={saving}
              onClick={handleResetDefaults}
            >
              {t('hqCostPnl.aiResetDefaultsCta')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Save className="h-3.5 w-3.5" />}
              isSubmitting={saving}
              onClick={() => void onSaveConfig()}
            >
              {t('hqCostPnl.aiSavePricingCta')}
            </Button>
          </div>
        </div>

        <div className="space-y-3 mt-4">
          {aiModels.map((rule, idx) => (
            <div
              key={rule.id}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/40"
            >
              <div className="md:col-span-3">
                <Input
                  label={t('hqCostPnl.aiModelKeyLabel')}
                  value={rule.modelKey}
                  onChange={(e) =>
                    updateRule(idx, { modelKey: e.target.value })
                  }
                />
              </div>
              <div className="md:col-span-3">
                <Input
                  label={t('hqCostPnl.aiModelLabel')}
                  value={rule.label}
                  onChange={(e) => updateRule(idx, { label: e.target.value })}
                />
              </div>
              <div className="md:col-span-2">
                <Input
                  label={t('hqCostPnl.aiInputPriceLabel')}
                  type="number"
                  step="0.01"
                  min="0"
                  value={String(rule.inputPricePer1M)}
                  onChange={(e) =>
                    updateRule(idx, {
                      inputPricePer1M: Math.max(
                        0,
                        Number(e.target.value) || 0
                      ),
                    })
                  }
                />
              </div>
              <div className="md:col-span-2">
                <Input
                  label={t('hqCostPnl.aiOutputPriceLabel')}
                  type="number"
                  step="0.01"
                  min="0"
                  value={String(rule.outputPricePer1M)}
                  onChange={(e) =>
                    updateRule(idx, {
                      outputPricePer1M: Math.max(
                        0,
                        Number(e.target.value) || 0
                      ),
                    })
                  }
                />
              </div>
              <div className="md:col-span-1">
                <Select
                  label={t('hqCostPnl.aiCurrencyLabel')}
                  value={rule.currency}
                  onChange={(e) =>
                    updateRule(idx, {
                      currency: e.target.value as SupportedCurrency,
                    })
                  }
                  options={CURRENCY_OPTIONS}
                />
              </div>
              <div className="md:col-span-1 flex items-center justify-between md:justify-end gap-2 pb-1.5">
                <Switch
                  checked={rule.isActive}
                  onChange={(checked) => updateRule(idx, { isActive: checked })}
                />
                {aiModels.length > 1 && (
                  <button
                    type="button"
                    aria-label={t('common.delete')}
                    onClick={() => handleRemoveModel(idx)}
                    className="p-2 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add Custom Model Row */}
        <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-end gap-2.5">
          <div className="w-full sm:w-56">
            <Input
              label={t('hqCostPnl.aiModelKeyLabel')}
              placeholder="Örn: gemini-2.5-flash-lite"
              value={newModelKey}
              onChange={(e) => setNewModelKey(e.target.value)}
            />
          </div>
          <div className="w-full sm:w-64">
            <Input
              label={t('hqCostPnl.aiModelLabel')}
              placeholder="Örn: Gemini Lite Modeli"
              value={newModelLabel}
              onChange={(e) => setNewModelLabel(e.target.value)}
            />
          </div>
          <Button
            variant="secondary"
            leftIcon={<Plus className="h-4 w-4" />}
            disabled={!newModelKey.trim()}
            onClick={handleAddModel}
          >
            {t('hqCostPnl.aiAddModelCta')}
          </Button>
        </div>
      </Card>

      {/* Model & Feature Usage Breakdown */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card padding="md" className="xl:col-span-2">
          <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] mb-3">
            {t('hqCostPnl.aiModelBreakdownTitle')}
          </h3>

          {aiSummary.totalCalls === 0 ? (
            <EmptyState
              icon={<Bot className="h-6 w-6" />}
              title={t('hqCostPnl.aiNoUsageTitle')}
              description={t('hqCostPnl.aiNoUsageDesc')}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[580px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    <th className="py-2 pr-3">{t('hqCostPnl.aiModelKeyLabel')}</th>
                    <th className="py-2 px-2 text-right">Çağrı</th>
                    <th className="py-2 px-2 text-right">Girdi Token</th>
                    <th className="py-2 px-2 text-right">Çıktı Token</th>
                    <th className="py-2 px-2 text-right">Orijinal</th>
                    <th className="py-2 pl-2 text-right">
                      {t('hqCostPnl.colReportAmount', {
                        currency: reportCurrency,
                      })}
                    </th>
                  </tr>
                </thead>
                <tbody className="text-[length:var(--text-sm)]">
                  {aiSummary.byModel.map((row) => (
                    <tr
                      key={row.modelKey}
                      className="border-b border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]/40"
                    >
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-[var(--text-primary)]">
                          {row.modelKey}
                        </p>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                          {row.label}
                        </p>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        {formatNumber(row.calls)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        <div>{formatNumber(row.promptTokens)}</div>
                        <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                          {formatCurrency(row.inputCostReport, reportCurrency)}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        <div>{formatNumber(row.completionTokens)}</div>
                        <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                          {formatCurrency(row.outputCostReport, reportCurrency)}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--text-muted)] text-[length:var(--text-xs)]">
                        {row.nativeCost.toFixed(4)} {row.pricingCurrency}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums font-semibold text-[var(--status-danger)]">
                        {formatCurrency(row.costReport, reportCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card padding="md">
          <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] mb-3">
            {t('hqCostPnl.aiFeatureBreakdownTitle')}
          </h3>
          {aiSummary.byFeature.length === 0 ? (
            <p className="text-[length:var(--text-sm)] text-[var(--text-muted)] py-6 text-center">
              {t('common.noResults')}
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {aiSummary.byFeature.slice(0, 10).map((feat) => (
                <div
                  key={feat.featureKey}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                      {feat.featureKey}
                    </p>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono tabular-nums">
                      {formatNumber(feat.calls)} çağrı ·{' '}
                      {formatNumber(feat.totalTokens)} token
                    </p>
                  </div>
                  <span className="font-mono tabular-nums text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] shrink-0">
                    {formatCurrency(feat.costReport, reportCurrency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
