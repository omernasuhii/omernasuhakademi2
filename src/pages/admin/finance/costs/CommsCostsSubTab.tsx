// FILE: src/pages/admin/finance/costs/CommsCostsSubTab.tsx
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Mail,
  MessageSquare,
  Save,
  Smartphone,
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
  SUPPORTED_CURRENCIES,
  type CommsChannelKey,
  type CommsChannelPricingRule,
  type CommsCostSummary,
  type SupportedCurrency,
} from '@/lib/utils/hq-cost-pnl';

export interface CommsCostsSubTabProps {
  commsSummary: CommsCostSummary;
  commsChannels: CommsChannelPricingRule[];
  reportCurrency: SupportedCurrency;
  saving: boolean;
  onChangeCommsChannels: (next: CommsChannelPricingRule[]) => void;
  onSaveConfig: () => Promise<void>;
}

const CURRENCY_OPTIONS = SUPPORTED_CURRENCIES.map((c) => ({
  value: c,
  label: c,
}));

function renderChannelIcon(channel: CommsChannelKey) {
  if (channel === 'whatsapp') {
    return <MessageSquare className="h-4 w-4 text-[var(--status-success)]" />;
  }
  if (channel === 'sms') {
    return <Smartphone className="h-4 w-4 text-[var(--status-info)]" />;
  }
  if (channel === 'email') {
    return <Mail className="h-4 w-4 text-[var(--accent-primary)]" />;
  }
  return <Bell className="h-4 w-4 text-[var(--status-warning)]" />;
}

export function CommsCostsSubTab({
  commsSummary,
  commsChannels,
  reportCurrency,
  saving,
  onChangeCommsChannels,
  onSaveConfig,
}: CommsCostsSubTabProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();

  const updateChannel = (
    channel: CommsChannelKey,
    patch: Partial<CommsChannelPricingRule>
  ): void => {
    const next = commsChannels.map((item) =>
      item.channel === channel ? { ...item, ...patch } : item
    );
    onChangeCommsChannels(next);
  };

  return (
    <div className="space-y-5">
      {/* Comms KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.commsSummaryTotal')}
            </span>
            <MessageSquare className="h-4 w-4 text-[var(--status-info)]" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
            {formatNumber(commsSummary.totalMessages)}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
            {t('hqCostPnl.commsOutboundInboundSub', {
              outbound: formatNumber(commsSummary.totalOutboundMessages),
              inbound: formatNumber(commsSummary.totalInboundMessages),
            })}
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.commsSummaryBillable')}
            </span>
            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
            {formatNumber(commsSummary.totalBillableMessages)}
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.commsSummaryFailed')}
            </span>
            <AlertTriangle className="h-4 w-4 text-[var(--status-warning)]" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
            {formatNumber(commsSummary.totalFailedMessages)}
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
              {t('hqCostPnl.commsSummaryCost')}
            </span>
            <MessageSquare className="h-4 w-4 text-[var(--status-danger)]" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--status-danger)] mt-1.5">
            {formatCurrency(commsSummary.totalCostReport, reportCurrency)}
          </p>
        </Card>
      </section>

      {/* Multi-Currency Channel Pricing Editor */}
      <Card padding="md">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('hqCostPnl.commsPricingEditorTitle')}
            </h3>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5 max-w-2xl">
              {t('hqCostPnl.commsPricingEditorDesc')}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Save className="h-3.5 w-3.5" />}
            isSubmitting={saving}
            onClick={() => void onSaveConfig()}
          >
            {t('hqCostPnl.commsSavePricingCta')}
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mt-4">
          {commsChannels.map((rule) => (
            <div
              key={rule.channel}
              className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/40 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {renderChannelIcon(rule.channel)}
                  <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                    {rule.label}
                  </span>
                </div>
                <Switch
                  checked={rule.isActive}
                  onChange={(checked) =>
                    updateChannel(rule.channel, { isActive: checked })
                  }
                />
              </div>

              <div
                className={`grid grid-cols-1 gap-2.5 ${
                  rule.channel === 'whatsapp'
                    ? 'sm:grid-cols-3'
                    : 'sm:grid-cols-3'
                }`}
              >
                <div className={rule.channel === 'whatsapp' ? '' : 'sm:col-span-2'}>
                  <Input
                    label={t('hqCostPnl.commsUnitPriceLabel')}
                    type="number"
                    step="0.0001"
                    min="0"
                    value={String(rule.unitPrice)}
                    onChange={(e) =>
                      updateChannel(rule.channel, {
                        unitPrice: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </div>
                {rule.channel === 'whatsapp' && (
                  <div>
                    <Input
                      label={t('hqCostPnl.commsInboundPriceLabel')}
                      type="number"
                      step="0.0001"
                      min="0"
                      value={String(rule.inboundUnitPrice)}
                      onChange={(e) =>
                        updateChannel(rule.channel, {
                          inboundUnitPrice: Math.max(
                            0,
                            Number(e.target.value) || 0
                          ),
                        })
                      }
                    />
                  </div>
                )}
                <div>
                  <Select
                    label={t('hqCostPnl.aiCurrencyLabel')}
                    value={rule.currency}
                    onChange={(e) =>
                      updateChannel(rule.channel, {
                        currency: e.target.value as SupportedCurrency,
                      })
                    }
                    options={CURRENCY_OPTIONS}
                  />
                </div>
              </div>

              <Switch
                checked={rule.billOnlyDelivered}
                onChange={(checked) =>
                  updateChannel(rule.channel, { billOnlyDelivered: checked })
                }
                label={t('hqCostPnl.commsBillOnlyDeliveredLabel')}
              />
            </div>
          ))}
        </div>
      </Card>

      {/* Channel Cost Table */}
      <Card padding="md">
        <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] mb-3">
          {t('hqCostPnl.commsChannelTableTitle')}
        </h3>

        {commsSummary.totalMessages === 0 ? (
          <EmptyState
            icon={<MessageSquare className="h-6 w-6" />}
            title={t('hqCostPnl.commsNoLogsTitle')}
            description={t('hqCostPnl.commsNoLogsDesc')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                  <th className="py-2 pr-3">{t('hqCostPnl.colItem')}</th>
                  <th className="py-2 px-2 text-right">Toplam</th>
                  <th className="py-2 px-2 text-right">Giden / Gelen</th>
                  <th className="py-2 px-2 text-right">Faturalanan</th>
                  <th className="py-2 px-2 text-right">Hatalı</th>
                  <th className="py-2 px-2 text-right">Birim Fiyat</th>
                  <th className="py-2 px-2 text-right">Orijinal</th>
                  <th className="py-2 pl-2 text-right">
                    {t('hqCostPnl.colReportAmount', {
                      currency: reportCurrency,
                    })}
                  </th>
                </tr>
              </thead>
              <tbody className="text-[length:var(--text-sm)]">
                {commsSummary.byChannel.map((row) => (
                  <tr
                    key={row.channel}
                    className="border-b border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]/40"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                        {renderChannelIcon(row.channel)}
                        <span>{row.label}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      {formatNumber(row.totalCount)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--text-muted)] text-[length:var(--text-xs)]">
                      {formatNumber(row.outboundCount)} /{' '}
                      {formatNumber(row.inboundCount)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-medium text-[var(--status-success)]">
                      {formatNumber(row.billableCount)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--status-warning)]">
                      {formatNumber(row.failedCount)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--text-secondary)] text-[length:var(--text-xs)]">
                      {row.channel === 'whatsapp'
                        ? `${row.unitPrice} / ${row.inboundUnitPrice} ${row.pricingCurrency}`
                        : `${row.unitPrice} ${row.pricingCurrency}`}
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
    </div>
  );
}
