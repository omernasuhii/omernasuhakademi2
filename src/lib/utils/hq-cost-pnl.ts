// FILE: src/lib/utils/hq-cost-pnl.ts
import type { AiUsageLogRow } from '@/lib/services/ai-rag-admin.service';
import type { WalletTransactionDoc } from '@/lib/types/domains/commerce';
import type { CommunicationLogDoc } from '@/lib/types/domains/system';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import { buildCsvWithBom } from './commerce-calc';

export type SupportedCurrency = 'TRY' | 'USD' | 'EUR';

export const SUPPORTED_CURRENCIES: readonly SupportedCurrency[] = [
  'TRY',
  'USD',
  'EUR',
] as const;

export type PnlPeriodKey =
  | '7d'
  | '30d'
  | 'this_month'
  | '90d'
  | '365d'
  | 'all';

export type SiteRevenueBasis = 'cash_collected' | 'accrued_earned';

export type CommsChannelKey = 'whatsapp' | 'sms' | 'email' | 'push';

export type OtherExpenseCategory =
  | 'hosting'
  | 'database'
  | 'payment_gateway'
  | 'software'
  | 'marketing'
  | 'personnel'
  | 'other';

export type ExpenseBillingCycle = 'monthly' | 'yearly' | 'one_time';

export interface CurrencyExchangeRates {
  USD: number;
  EUR: number;
  updatedAtIso: string | null;
}

export interface AiModelPricingRule {
  id: string;
  modelKey: string;
  label: string;
  inputPricePer1M: number;
  outputPricePer1M: number;
  currency: SupportedCurrency;
  isActive: boolean;
}

export interface CommsChannelPricingRule {
  channel: CommsChannelKey;
  label: string;
  unitPrice: number;
  inboundUnitPrice: number;
  currency: SupportedCurrency;
  billOnlyDelivered: boolean;
  isActive: boolean;
}

export interface OtherExpenseItem {
  id: string;
  name: string;
  category: OtherExpenseCategory;
  amount: number;
  currency: SupportedCurrency;
  billingCycle: ExpenseBillingCycle;
  effectiveDate: string | null;
  notes: string;
  isActive: boolean;
}

export interface HqCostModelConfig {
  exchangeRates: CurrencyExchangeRates;
  aiModels: AiModelPricingRule[];
  commsChannels: CommsChannelPricingRule[];
  otherExpenses: OtherExpenseItem[];
  defaultReportCurrency: SupportedCurrency;
  updatedAtIso: string | null;
}

export interface PeriodWindow {
  startMs: number | null;
  endMs: number;
  periodDays: number;
  monthlyMultiplier: number;
  yearlyMultiplier: number;
}

export interface SiteRevenueStreamRow {
  streamKey:
    | 'wallet_topup'
    | 'b2b_subscription_invoice'
    | 'platform_online_course'
    | 'platform_event'
    | 'coach_28d_activation'
    | 'quota_plan_payment';
  labelKey: string;
  count: number;
  amountTry: number;
  amountReport: number;
  sharePercent: number;
}

export interface SiteRevenueTxRow {
  id: string;
  source: 'payment_session' | 'wallet_deduction';
  streamKey: SiteRevenueStreamRow['streamKey'];
  userId: string;
  description: string;
  amountTry: number;
  amountReport: number;
  createdAtMs: number;
  createdAt: FirestoreTimestamp | null;
}

export interface SiteRevenueSummary {
  basis: SiteRevenueBasis;
  totalTry: number;
  totalReport: number;
  transactionCount: number;
  streams: SiteRevenueStreamRow[];
  transactions: SiteRevenueTxRow[];
  cashCollectedTotalReport: number;
  accruedEarnedTotalReport: number;
}

export interface AiModelCostRow {
  modelKey: string;
  label: string;
  calls: number;
  successCalls: number;
  errorCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  pricingCurrency: SupportedCurrency;
  inputPricePer1M: number;
  outputPricePer1M: number;
  inputNativeCost: number;
  outputNativeCost: number;
  inputCostReport: number;
  outputCostReport: number;
  nativeCost: number;
  costReport: number;
  sharePercent: number;
}

export interface AiFeatureCostRow {
  featureKey: string;
  calls: number;
  totalTokens: number;
  costReport: number;
}

export interface AiCostSummary {
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  totalCostReport: number;
  byModel: AiModelCostRow[];
  byFeature: AiFeatureCostRow[];
}

export interface CommsChannelCostRow {
  channel: CommsChannelKey;
  label: string;
  totalCount: number;
  billableCount: number;
  outboundBillableCount: number;
  inboundBillableCount: number;
  failedCount: number;
  inboundCount: number;
  outboundCount: number;
  unitPrice: number;
  inboundUnitPrice: number;
  pricingCurrency: SupportedCurrency;
  billOnlyDelivered: boolean;
  nativeCost: number;
  costReport: number;
  sharePercent: number;
}

export interface CommsCostSummary {
  totalMessages: number;
  totalOutboundMessages: number;
  totalInboundMessages: number;
  totalBillableMessages: number;
  totalFailedMessages: number;
  totalCostReport: number;
  byChannel: CommsChannelCostRow[];
}

export interface OtherExpenseEvaluatedRow {
  item: OtherExpenseItem;
  includedInPeriod: boolean;
  periodFactor: number;
  nativePeriodCost: number;
  costReport: number;
  sharePercent: number;
}

export interface OtherExpenseCategoryRow {
  category: OtherExpenseCategory;
  activeCount: number;
  costReport: number;
  sharePercent: number;
}

export interface OtherExpenseSummary {
  activeItemsCount: number;
  totalItemsCount: number;
  totalCostReport: number;
  rows: OtherExpenseEvaluatedRow[];
  byCategory: OtherExpenseCategoryRow[];
}

export interface PnlStatementRow {
  id: string;
  section: 'revenue' | 'expense';
  group: 'site_revenue' | 'ai' | 'comms' | 'other_expense';
  label: string;
  detail: string;
  nativeSummary: string;
  amountReport: number;
  sharePercent: number;
}

export interface HqPnlSummary {
  period: PnlPeriodKey;
  reportCurrency: SupportedCurrency;
  revenueBasis: SiteRevenueBasis;
  totalSiteRevenue: number;
  totalAiCost: number;
  totalCommsCost: number;
  totalOtherCost: number;
  totalCost: number;
  netProfit: number;
  profitMarginPercent: number;
  costToRevenuePercent: number;
  revenue: SiteRevenueSummary;
  ai: AiCostSummary;
  comms: CommsCostSummary;
  other: OtherExpenseSummary;
  statementRows: PnlStatementRow[];
}

const FIRST_PARTY_CASH_TYPES = new Set([
  'wallet_topup',
  'b2b_subscription_invoice',
  'platform_online_course',
  'platform_event',
]);

const FIRST_PARTY_DIRECT_EARNED_TYPES = new Set([
  'b2b_subscription_invoice',
  'platform_online_course',
  'platform_event',
]);

const SITE_EARNED_WALLET_TX_TYPES = new Set([
  'coach_28d_activation',
  'quota_plan_payment',
]);

const BILLABLE_DELIVERY_STATUSES = new Set([
  'sent',
  'delivered',
  'read',
  'received',
  'queued',
  'queued_firebase_mail',
  'accepted',
  'completed',
]);

const FAILED_DELIVERY_STATUSES = new Set([
  'failed',
  'undelivered',
  'rejected',
  'error',
  'bounced',
]);

export const DEFAULT_HQ_COST_MODEL_CONFIG: HqCostModelConfig = {
  exchangeRates: {
    USD: 38.5,
    EUR: 41.8,
    updatedAtIso: null,
  },
  aiModels: [
    {
      id: 'gemini-2.5-flash',
      modelKey: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash (Hızlı / Genel)',
      inputPricePer1M: 0.15,
      outputPricePer1M: 0.6,
      currency: 'USD',
      isActive: true,
    },
    {
      id: 'gemini-2.5-pro',
      modelKey: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro (Derin Analiz)',
      inputPricePer1M: 1.25,
      outputPricePer1M: 10.0,
      currency: 'USD',
      isActive: true,
    },
    {
      id: 'gemini-helium',
      modelKey: 'gemini-helium',
      label: 'Gemini Helium (Hızlı / Program & Sohbet)',
      inputPricePer1M: 0.15,
      outputPricePer1M: 0.6,
      currency: 'USD',
      isActive: true,
    },
    {
      id: 'gemini-3.5-flash-lite',
      modelKey: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash Lite (Ekonomik)',
      inputPricePer1M: 0.08,
      outputPricePer1M: 0.3,
      currency: 'USD',
      isActive: true,
    },
  ],
  commsChannels: [
    {
      channel: 'whatsapp',
      label: 'WhatsApp Business (Twilio / Meta)',
      unitPrice: 0.015,
      inboundUnitPrice: 0.005,
      currency: 'USD',
      billOnlyDelivered: true,
      isActive: true,
    },
    {
      channel: 'sms',
      label: 'SMS Bildirimleri',
      unitPrice: 0.35,
      inboundUnitPrice: 0,
      currency: 'TRY',
      billOnlyDelivered: true,
      isActive: true,
    },
    {
      channel: 'email',
      label: 'E-posta (SMTP / Transactional)',
      unitPrice: 0.001,
      inboundUnitPrice: 0,
      currency: 'USD',
      billOnlyDelivered: true,
      isActive: true,
    },
    {
      channel: 'push',
      label: 'Uygulama İçi / Push Bildirim',
      unitPrice: 0,
      inboundUnitPrice: 0,
      currency: 'TRY',
      billOnlyDelivered: true,
      isActive: true,
    },
  ],
  otherExpenses: [],
  defaultReportCurrency: 'TRY',
  updatedAtIso: null,
};

export function roundMoney(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function isSupportedCurrency(value: unknown): value is SupportedCurrency {
  return value === 'TRY' || value === 'USD' || value === 'EUR';
}

export function parseCurrency(
  value: unknown,
  fallback: SupportedCurrency = 'TRY'
): SupportedCurrency {
  return isSupportedCurrency(value) ? value : fallback;
}

export function parsePositiveNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

export function toTimestampMs(
  ts: FirestoreTimestamp | Date | string | number | null | undefined
): number {
  if (ts === null || ts === undefined) return 0;
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
  if (ts instanceof Date) return Number.isNaN(ts.getTime()) ? 0 : ts.getTime();
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object') {
    if ('toMillis' in ts && typeof ts.toMillis === 'function') {
      return ts.toMillis();
    }
    if ('toDate' in ts && typeof ts.toDate === 'function') {
      const d = ts.toDate();
      return Number.isNaN(d.getTime()) ? 0 : d.getTime();
    }
    if (
      'seconds' in ts &&
      typeof (ts as { seconds?: unknown }).seconds === 'number'
    ) {
      return (ts as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

export function normalizeHqCostModelConfig(raw: unknown): HqCostModelConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      exchangeRates: { ...DEFAULT_HQ_COST_MODEL_CONFIG.exchangeRates },
      aiModels: DEFAULT_HQ_COST_MODEL_CONFIG.aiModels.map((m) => ({ ...m })),
      commsChannels: DEFAULT_HQ_COST_MODEL_CONFIG.commsChannels.map((c) => ({
        ...c,
      })),
      otherExpenses: [],
      defaultReportCurrency: DEFAULT_HQ_COST_MODEL_CONFIG.defaultReportCurrency,
      updatedAtIso: null,
    };
  }

  const obj = raw as Record<string, unknown>;
  const rawRates =
    obj.exchangeRates && typeof obj.exchangeRates === 'object'
      ? (obj.exchangeRates as Record<string, unknown>)
      : {};

  const usdRate = parsePositiveNumber(
    rawRates.USD,
    DEFAULT_HQ_COST_MODEL_CONFIG.exchangeRates.USD
  );
  const eurRate = parsePositiveNumber(
    rawRates.EUR,
    DEFAULT_HQ_COST_MODEL_CONFIG.exchangeRates.EUR
  );

  const exchangeRates: CurrencyExchangeRates = {
    USD: usdRate > 0 ? roundMoney(usdRate, 4) : 38.5,
    EUR: eurRate > 0 ? roundMoney(eurRate, 4) : 41.8,
    updatedAtIso:
      typeof rawRates.updatedAtIso === 'string' ? rawRates.updatedAtIso : null,
  };

  const aiModels: AiModelPricingRule[] = [];
  if (Array.isArray(obj.aiModels) && obj.aiModels.length > 0) {
    for (const item of obj.aiModels) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const modelKey = String(r.modelKey ?? '').trim();
      if (!modelKey) continue;
      aiModels.push({
        id: String(r.id ?? modelKey).trim() || modelKey,
        modelKey,
        label: String(r.label ?? modelKey).trim() || modelKey,
        inputPricePer1M: roundMoney(parsePositiveNumber(r.inputPricePer1M, 0), 6),
        outputPricePer1M: roundMoney(parsePositiveNumber(r.outputPricePer1M, 0), 6),
        currency: parseCurrency(r.currency, 'USD'),
        isActive: typeof r.isActive === 'boolean' ? r.isActive : true,
      });
    }
  }
  const normalizedAiModels =
    aiModels.length > 0
      ? aiModels
      : DEFAULT_HQ_COST_MODEL_CONFIG.aiModels.map((m) => ({ ...m }));

  const rawChannelsMap = new Map<CommsChannelKey, CommsChannelPricingRule>();
  for (const def of DEFAULT_HQ_COST_MODEL_CONFIG.commsChannels) {
    rawChannelsMap.set(def.channel, { ...def });
  }
  if (Array.isArray(obj.commsChannels)) {
    for (const item of obj.commsChannels) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const ch = String(r.channel ?? '').toLowerCase() as CommsChannelKey;
      if (!rawChannelsMap.has(ch)) continue;
      const base = rawChannelsMap.get(ch)!;
      rawChannelsMap.set(ch, {
        channel: ch,
        label: String(r.label ?? base.label).trim() || base.label,
        unitPrice: roundMoney(parsePositiveNumber(r.unitPrice, base.unitPrice), 6),
        inboundUnitPrice: roundMoney(
          parsePositiveNumber(r.inboundUnitPrice, base.inboundUnitPrice),
          6
        ),
        currency: parseCurrency(r.currency, base.currency),
        billOnlyDelivered:
          typeof r.billOnlyDelivered === 'boolean'
            ? r.billOnlyDelivered
            : base.billOnlyDelivered,
        isActive: typeof r.isActive === 'boolean' ? r.isActive : true,
      });
    }
  }

  const validCategories = new Set<OtherExpenseCategory>([
    'hosting',
    'database',
    'payment_gateway',
    'software',
    'marketing',
    'personnel',
    'other',
  ]);
  const validCycles = new Set<ExpenseBillingCycle>([
    'monthly',
    'yearly',
    'one_time',
  ]);

  const otherExpenses: OtherExpenseItem[] = [];
  if (Array.isArray(obj.otherExpenses)) {
    for (const item of obj.otherExpenses) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const name = String(r.name ?? '').trim();
      if (!name) continue;
      const rawCat = String(r.category ?? 'other') as OtherExpenseCategory;
      const rawCycle = String(r.billingCycle ?? 'monthly') as ExpenseBillingCycle;
      otherExpenses.push({
        id:
          String(r.id ?? '').trim() ||
          `exp_${otherExpenses.length + 1}_${name.slice(0, 8)}`,
        name: name.slice(0, 120),
        category: validCategories.has(rawCat) ? rawCat : 'other',
        amount: roundMoney(parsePositiveNumber(r.amount, 0), 4),
        currency: parseCurrency(r.currency, 'TRY'),
        billingCycle: validCycles.has(rawCycle) ? rawCycle : 'monthly',
        effectiveDate:
          typeof r.effectiveDate === 'string' && r.effectiveDate.trim()
            ? r.effectiveDate.trim().slice(0, 10)
            : null,
        notes: typeof r.notes === 'string' ? r.notes.trim().slice(0, 300) : '',
        isActive: typeof r.isActive === 'boolean' ? r.isActive : true,
      });
    }
  }

  return {
    exchangeRates,
    aiModels: normalizedAiModels,
    commsChannels: Array.from(rawChannelsMap.values()),
    otherExpenses,
    defaultReportCurrency: parseCurrency(obj.defaultReportCurrency, 'TRY'),
    updatedAtIso:
      typeof obj.updatedAtIso === 'string' ? obj.updatedAtIso : null,
  };
}

export function convertCurrency(
  amount: number,
  from: SupportedCurrency,
  to: SupportedCurrency,
  rates: CurrencyExchangeRates
): number {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (from === to) return safe;

  const usdTry = rates.USD > 0 ? rates.USD : 38.5;
  const eurTry = rates.EUR > 0 ? rates.EUR : 41.8;

  let amountInTry = safe;
  if (from === 'USD') amountInTry = safe * usdTry;
  else if (from === 'EUR') amountInTry = safe * eurTry;

  if (to === 'TRY') return amountInTry;
  if (to === 'USD') return amountInTry / usdTry;
  return amountInTry / eurTry;
}

export function getPeriodWindow(
  period: PnlPeriodKey,
  now: Date = new Date()
): PeriodWindow {
  const endMs = now.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  if (period === '7d') {
    return {
      startMs: endMs - 7 * dayMs,
      endMs,
      periodDays: 7,
      monthlyMultiplier: 7 / 30,
      yearlyMultiplier: 7 / 365,
    };
  }
  if (period === '30d') {
    return {
      startMs: endMs - 30 * dayMs,
      endMs,
      periodDays: 30,
      monthlyMultiplier: 1,
      yearlyMultiplier: 30 / 365,
    };
  }
  if (period === 'this_month') {
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const daysElapsed = Math.max(
      1,
      Math.ceil((endMs - startOfMonth.getTime()) / dayMs)
    );
    return {
      startMs: startOfMonth.getTime(),
      endMs,
      periodDays: daysElapsed,
      monthlyMultiplier: 1,
      yearlyMultiplier: 1 / 12,
    };
  }
  if (period === '90d') {
    return {
      startMs: endMs - 90 * dayMs,
      endMs,
      periodDays: 90,
      monthlyMultiplier: 3,
      yearlyMultiplier: 90 / 365,
    };
  }
  if (period === '365d') {
    return {
      startMs: endMs - 365 * dayMs,
      endMs,
      periodDays: 365,
      monthlyMultiplier: 12,
      yearlyMultiplier: 1,
    };
  }
  return {
    startMs: null,
    endMs,
    periodDays: 30,
    monthlyMultiplier: 1,
    yearlyMultiplier: 1 / 12,
  };
}

const CLOCK_SKEW_BUFFER_MS = 5 * 60 * 1000;

function isInPeriod(timestampMs: number, window: PeriodWindow): boolean {
  if (window.startMs === null) return true;
  if (timestampMs <= 0) return false;
  return (
    timestampMs >= window.startMs &&
    timestampMs <= window.endMs + CLOCK_SKEW_BUFFER_MS
  );
}

export function aggregateSiteRevenue(params: {
  paymentLogs: readonly CommunicationLogDoc[];
  walletTransactions: readonly WalletTransactionDoc[];
  period: PnlPeriodKey;
  basis: SiteRevenueBasis;
  reportCurrency: SupportedCurrency;
  rates: CurrencyExchangeRates;
  now?: Date;
}): SiteRevenueSummary {
  const window = getPeriodWindow(params.period, params.now);

  const cashMap = new Map<
    SiteRevenueStreamRow['streamKey'],
    { count: number; amountTry: number }
  >();
  const accruedMap = new Map<
    SiteRevenueStreamRow['streamKey'],
    { count: number; amountTry: number }
  >();

  const cashTxs: SiteRevenueTxRow[] = [];
  const accruedTxs: SiteRevenueTxRow[] = [];

  for (const log of params.paymentLogs) {
    if (log.channel !== 'payment' || log.deliveryStatus !== 'paid') continue;
    const tsMs = toTimestampMs(log.createdAt);
    if (!isInPeriod(tsMs, window)) continue;

    const summary = (log.payloadSummary ?? {}) as Record<string, unknown>;
    const paymentType = String(summary.paymentType ?? '');
    if (!FIRST_PARTY_CASH_TYPES.has(paymentType)) continue;

    const rawAmt = Number(summary.netChargedAmount ?? 0);
    const amountTry = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : 0;
    if (amountTry <= 0) continue;

    const streamKey = paymentType as SiteRevenueStreamRow['streamKey'];
    const amountReport = roundMoney(
      convertCurrency(amountTry, 'TRY', params.reportCurrency, params.rates)
    );

    const prevCash = cashMap.get(streamKey) ?? { count: 0, amountTry: 0 };
    cashMap.set(streamKey, {
      count: prevCash.count + 1,
      amountTry: prevCash.amountTry + amountTry,
    });

    const txRow: SiteRevenueTxRow = {
      id: log.id,
      source: 'payment_session',
      streamKey,
      userId: log.userId ?? '—',
      description: String(summary.itemTitle ?? summary.provider ?? paymentType),
      amountTry: roundMoney(amountTry),
      amountReport,
      createdAtMs: tsMs,
      createdAt: log.createdAt,
    };
    cashTxs.push(txRow);

    if (FIRST_PARTY_DIRECT_EARNED_TYPES.has(paymentType)) {
      const prevAcc = accruedMap.get(streamKey) ?? { count: 0, amountTry: 0 };
      accruedMap.set(streamKey, {
        count: prevAcc.count + 1,
        amountTry: prevAcc.amountTry + amountTry,
      });
      accruedTxs.push(txRow);
    }
  }

  for (const tx of params.walletTransactions) {
    const txType = String(tx.transactionType ?? '');
    if (!SITE_EARNED_WALLET_TX_TYPES.has(txType)) continue;
    // Bonus bakiye (hediye) gerçek nakit site kazancı değildir; yalnızca nakit kasa kesintileri sayılır.
    if (tx.balanceBucket === 'bonus') continue;

    const tsMs = toTimestampMs(tx.createdAt);
    if (!isInPeriod(tsMs, window)) continue;

    const absAmt = Math.abs(Number(tx.amount ?? 0));
    if (!Number.isFinite(absAmt) || absAmt <= 0) continue;

    const streamKey = txType as SiteRevenueStreamRow['streamKey'];
    const amountReport = roundMoney(
      convertCurrency(absAmt, 'TRY', params.reportCurrency, params.rates)
    );

    const prevAcc = accruedMap.get(streamKey) ?? { count: 0, amountTry: 0 };
    accruedMap.set(streamKey, {
      count: prevAcc.count + 1,
      amountTry: prevAcc.amountTry + absAmt,
    });

    accruedTxs.push({
      id: tx.id,
      source: 'wallet_deduction',
      streamKey,
      userId: tx.walletId,
      description: tx.description ?? txType,
      amountTry: roundMoney(absAmt),
      amountReport,
      createdAtMs: tsMs,
      createdAt: tx.createdAt,
    });
  }

  const labelKeyMap: Record<SiteRevenueStreamRow['streamKey'], string> = {
    wallet_topup: 'hqCostPnl.streamWalletTopup',
    b2b_subscription_invoice: 'hqCostPnl.streamB2bSubscription',
    platform_online_course: 'hqCostPnl.streamPlatformCourse',
    platform_event: 'hqCostPnl.streamPlatformEvent',
    coach_28d_activation: 'hqCostPnl.streamCoach28dDeduction',
    quota_plan_payment: 'hqCostPnl.streamQuotaPlanDeduction',
  };

  const sumMapTry = (
    m: Map<SiteRevenueStreamRow['streamKey'], { count: number; amountTry: number }>
  ): number => {
    let total = 0;
    for (const v of m.values()) total += v.amountTry;
    return roundMoney(total);
  };

  const cashTotalTry = sumMapTry(cashMap);
  const accruedTotalTry = sumMapTry(accruedMap);

  const activeMap = params.basis === 'cash_collected' ? cashMap : accruedMap;
  const activeTxs = (
    params.basis === 'cash_collected' ? cashTxs : accruedTxs
  ).sort((a, b) => b.createdAtMs - a.createdAtMs);
  const activeTotalTry =
    params.basis === 'cash_collected' ? cashTotalTry : accruedTotalTry;
  const activeTotalReport = roundMoney(
    convertCurrency(activeTotalTry, 'TRY', params.reportCurrency, params.rates)
  );

  const orderedKeys: SiteRevenueStreamRow['streamKey'][] =
    params.basis === 'cash_collected'
      ? [
          'wallet_topup',
          'b2b_subscription_invoice',
          'platform_online_course',
          'platform_event',
        ]
      : [
          'coach_28d_activation',
          'quota_plan_payment',
          'b2b_subscription_invoice',
          'platform_online_course',
          'platform_event',
        ];

  const streams: SiteRevenueStreamRow[] = orderedKeys.map((streamKey) => {
    const entry = activeMap.get(streamKey) ?? { count: 0, amountTry: 0 };
    const amountReport = roundMoney(
      convertCurrency(
        entry.amountTry,
        'TRY',
        params.reportCurrency,
        params.rates
      )
    );
    return {
      streamKey,
      labelKey: labelKeyMap[streamKey],
      count: entry.count,
      amountTry: roundMoney(entry.amountTry),
      amountReport,
      sharePercent:
        activeTotalTry > 0
          ? roundMoney((entry.amountTry / activeTotalTry) * 100, 1)
          : 0,
    };
  });

  return {
    basis: params.basis,
    totalTry: activeTotalTry,
    totalReport: activeTotalReport,
    transactionCount: activeTxs.length,
    streams,
    transactions: activeTxs,
    cashCollectedTotalReport: roundMoney(
      convertCurrency(cashTotalTry, 'TRY', params.reportCurrency, params.rates)
    ),
    accruedEarnedTotalReport: roundMoney(
      convertCurrency(accruedTotalTry, 'TRY', params.reportCurrency, params.rates)
    ),
  };
}

function matchAiPricingRule(
  modelUsed: string,
  rules: readonly AiModelPricingRule[]
): AiModelPricingRule {
  const clean = modelUsed.trim().toLowerCase();
  const exact = rules.find(
    (r) => r.isActive && r.modelKey.trim().toLowerCase() === clean
  );
  if (exact) return exact;

  const prefix = rules.find(
    (r) =>
      r.isActive &&
      (clean.startsWith(r.modelKey.trim().toLowerCase()) ||
        r.modelKey.trim().toLowerCase().startsWith(clean))
  );
  if (prefix) return prefix;

  const fallback =
    rules.find((r) => r.isActive) ?? DEFAULT_HQ_COST_MODEL_CONFIG.aiModels[0];
  return fallback;
}

export function aggregateAiCosts(params: {
  aiLogs: readonly AiUsageLogRow[];
  config: HqCostModelConfig;
  period: PnlPeriodKey;
  reportCurrency: SupportedCurrency;
  now?: Date;
}): AiCostSummary {
  const window = getPeriodWindow(params.period, params.now);
  const modelMap = new Map<
    string,
    {
      rule: AiModelPricingRule;
      calls: number;
      successCalls: number;
      errorCalls: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      inputNativeCost: number;
      outputNativeCost: number;
      inputCostReport: number;
      outputCostReport: number;
      nativeCost: number;
      costReport: number;
    }
  >();
  const featureMap = new Map<
    string,
    { calls: number; totalTokens: number; costReport: number }
  >();

  let totalCalls = 0;
  let successCalls = 0;
  let errorCalls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let totalCostReport = 0;

  for (const row of params.aiLogs) {
    const tsMs = toTimestampMs(row.createdAt);
    if (!isInPeriod(tsMs, window)) continue;

    const modelKey = row.modelUsed || 'gemini-2.5-flash';
    const rule = matchAiPricingRule(modelKey, params.config.aiModels);

    const pTokens = Math.max(0, row.promptTokens || 0);
    const cTokens = Math.max(0, row.completionTokens || 0);
    const tTokens = Math.max(pTokens + cTokens, row.totalTokens || 0);
    // Gemini thinking modelleri (ör. 2.5 Pro) düşünme tokenlarını totalTokens içine dahil eder ve çıkış tarifesinden ücretlendirir.
    const billableOutputTokens = Math.max(cTokens, tTokens - pTokens);

    const inputNativeCost = (pTokens / 1_000_000) * rule.inputPricePer1M;
    const outputNativeCost =
      (billableOutputTokens / 1_000_000) * rule.outputPricePer1M;
    const nativeCost = inputNativeCost + outputNativeCost;
    const inputCostReport = convertCurrency(
      inputNativeCost,
      rule.currency,
      params.reportCurrency,
      params.config.exchangeRates
    );
    const outputCostReport = convertCurrency(
      outputNativeCost,
      rule.currency,
      params.reportCurrency,
      params.config.exchangeRates
    );
    const costReport = inputCostReport + outputCostReport;

    totalCalls += 1;
    if (row.status === 'error') errorCalls += 1;
    else successCalls += 1;
    promptTokens += pTokens;
    completionTokens += cTokens;
    totalTokens += tTokens;
    totalCostReport += costReport;

    const mExisting = modelMap.get(modelKey) ?? {
      rule,
      calls: 0,
      successCalls: 0,
      errorCalls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      inputNativeCost: 0,
      outputNativeCost: 0,
      inputCostReport: 0,
      outputCostReport: 0,
      nativeCost: 0,
      costReport: 0,
    };
    mExisting.calls += 1;
    if (row.status === 'error') mExisting.errorCalls += 1;
    else mExisting.successCalls += 1;
    mExisting.promptTokens += pTokens;
    mExisting.completionTokens += cTokens;
    mExisting.totalTokens += tTokens;
    mExisting.inputNativeCost += inputNativeCost;
    mExisting.outputNativeCost += outputNativeCost;
    mExisting.inputCostReport += inputCostReport;
    mExisting.outputCostReport += outputCostReport;
    mExisting.nativeCost += nativeCost;
    mExisting.costReport += costReport;
    modelMap.set(modelKey, mExisting);

    const featKey = row.featureKey || 'ai_call';
    const fExisting = featureMap.get(featKey) ?? {
      calls: 0,
      totalTokens: 0,
      costReport: 0,
    };
    fExisting.calls += 1;
    fExisting.totalTokens += tTokens;
    fExisting.costReport += costReport;
    featureMap.set(featKey, fExisting);
  }

  // Ensure configured active models also appear cleanly even if 0 calls
  for (const rule of params.config.aiModels) {
    if (!rule.isActive || modelMap.has(rule.modelKey)) continue;
    modelMap.set(rule.modelKey, {
      rule,
      calls: 0,
      successCalls: 0,
      errorCalls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      inputNativeCost: 0,
      outputNativeCost: 0,
      inputCostReport: 0,
      outputCostReport: 0,
      nativeCost: 0,
      costReport: 0,
    });
  }

  const roundedTotal = roundMoney(totalCostReport, 4);
  const byModel: AiModelCostRow[] = Array.from(modelMap.entries())
    .map(([modelKey, v]) => ({
      modelKey,
      label: v.rule.label,
      calls: v.calls,
      successCalls: v.successCalls,
      errorCalls: v.errorCalls,
      promptTokens: v.promptTokens,
      completionTokens: v.completionTokens,
      totalTokens: v.totalTokens,
      pricingCurrency: v.rule.currency,
      inputPricePer1M: v.rule.inputPricePer1M,
      outputPricePer1M: v.rule.outputPricePer1M,
      inputNativeCost: roundMoney(v.inputNativeCost, 4),
      outputNativeCost: roundMoney(v.outputNativeCost, 4),
      inputCostReport: roundMoney(v.inputCostReport, 4),
      outputCostReport: roundMoney(v.outputCostReport, 4),
      nativeCost: roundMoney(v.nativeCost, 4),
      costReport: roundMoney(v.costReport, 4),
      sharePercent:
        roundedTotal > 0 ? roundMoney((v.costReport / roundedTotal) * 100, 1) : 0,
    }))
    .sort((a, b) => b.costReport - a.costReport || b.calls - a.calls);

  const byFeature: AiFeatureCostRow[] = Array.from(featureMap.entries())
    .map(([featureKey, v]) => ({
      featureKey,
      calls: v.calls,
      totalTokens: v.totalTokens,
      costReport: roundMoney(v.costReport, 4),
    }))
    .sort((a, b) => b.costReport - a.costReport || b.calls - a.calls);

  return {
    totalCalls,
    successCalls,
    errorCalls,
    promptTokens,
    completionTokens,
    totalTokens,
    totalCostReport: roundMoney(totalCostReport, 2),
    byModel,
    byFeature,
  };
}

function normalizeCommsChannel(rawChannel: string): CommsChannelKey | null {
  const c = rawChannel.trim().toLowerCase();
  if (c === 'whatsapp') return 'whatsapp';
  if (c === 'sms') return 'sms';
  if (c === 'email' || c === 'mail') return 'email';
  if (c === 'push' || c === 'fcm' || c === 'in_app') return 'push';
  return null;
}

export function aggregateCommsCosts(params: {
  commLogs: readonly CommunicationLogDoc[];
  config: HqCostModelConfig;
  period: PnlPeriodKey;
  reportCurrency: SupportedCurrency;
  now?: Date;
}): CommsCostSummary {
  const window = getPeriodWindow(params.period, params.now);

  const statsMap = new Map<
    CommsChannelKey,
    {
      rule: CommsChannelPricingRule;
      totalCount: number;
      billableCount: number;
      outboundBillableCount: number;
      inboundBillableCount: number;
      failedCount: number;
      inboundCount: number;
      outboundCount: number;
    }
  >();

  for (const rule of params.config.commsChannels) {
    statsMap.set(rule.channel, {
      rule,
      totalCount: 0,
      billableCount: 0,
      outboundBillableCount: 0,
      inboundBillableCount: 0,
      failedCount: 0,
      inboundCount: 0,
      outboundCount: 0,
    });
  }

  for (const log of params.commLogs) {
    if (log.channel === 'payment') continue;
    const ch = normalizeCommsChannel(log.channel);
    if (!ch) continue;
    const tsMs = toTimestampMs(log.createdAt);
    if (!isInPeriod(tsMs, window)) continue;

    const bucket = statsMap.get(ch);
    if (!bucket) continue;

    const status = String(log.deliveryStatus ?? '').trim().toLowerCase();
    const isFailed = FAILED_DELIVERY_STATUSES.has(status);
    const isDelivered = BILLABLE_DELIVERY_STATUSES.has(status);
    const isInbound = String(log.direction ?? '').toLowerCase() === 'inbound';

    bucket.totalCount += 1;
    if (isFailed) bucket.failedCount += 1;

    if (isInbound) {
      bucket.inboundCount += 1;
    } else {
      bucket.outboundCount += 1;
    }

    const countsAsBillable =
      bucket.rule.isActive && (!bucket.rule.billOnlyDelivered || isDelivered);
    if (countsAsBillable) {
      bucket.billableCount += 1;
      if (isInbound) bucket.inboundBillableCount += 1;
      else bucket.outboundBillableCount += 1;
    }
  }

  let totalMessages = 0;
  let totalOutboundMessages = 0;
  let totalInboundMessages = 0;
  let totalBillableMessages = 0;
  let totalFailedMessages = 0;
  let totalCostReport = 0;

  const rawRows = Array.from(statsMap.values()).map((b) => {
    const nativeCost = b.rule.isActive
      ? b.outboundBillableCount * b.rule.unitPrice +
        b.inboundBillableCount * b.rule.inboundUnitPrice
      : 0;
    const costReport = convertCurrency(
      nativeCost,
      b.rule.currency,
      params.reportCurrency,
      params.config.exchangeRates
    );

    totalMessages += b.totalCount;
    totalOutboundMessages += b.outboundCount;
    totalInboundMessages += b.inboundCount;
    totalBillableMessages += b.billableCount;
    totalFailedMessages += b.failedCount;
    totalCostReport += costReport;

    return {
      channel: b.rule.channel,
      label: b.rule.label,
      totalCount: b.totalCount,
      billableCount: b.billableCount,
      outboundBillableCount: b.outboundBillableCount,
      inboundBillableCount: b.inboundBillableCount,
      failedCount: b.failedCount,
      inboundCount: b.inboundCount,
      outboundCount: b.outboundCount,
      unitPrice: b.rule.unitPrice,
      inboundUnitPrice: b.rule.inboundUnitPrice,
      pricingCurrency: b.rule.currency,
      billOnlyDelivered: b.rule.billOnlyDelivered,
      nativeCost: roundMoney(nativeCost, 4),
      costReport: roundMoney(costReport, 4),
      sharePercent: 0,
    };
  });

  const byChannel: CommsChannelCostRow[] = rawRows.map((row) => ({
    ...row,
    sharePercent:
      totalCostReport > 0
        ? roundMoney((row.costReport / totalCostReport) * 100, 1)
        : 0,
  }));

  return {
    totalMessages,
    totalOutboundMessages,
    totalInboundMessages,
    totalBillableMessages,
    totalFailedMessages,
    totalCostReport: roundMoney(totalCostReport, 2),
    byChannel,
  };
}

export function aggregateOtherExpenses(params: {
  otherExpenses: readonly OtherExpenseItem[];
  rates: CurrencyExchangeRates;
  period: PnlPeriodKey;
  reportCurrency: SupportedCurrency;
  now?: Date;
}): OtherExpenseSummary {
  const window = getPeriodWindow(params.period, params.now);

  let totalCostReport = 0;
  let activeItemsCount = 0;
  const catMap = new Map<
    OtherExpenseCategory,
    { activeCount: number; costReport: number }
  >();

  const evaluated: OtherExpenseEvaluatedRow[] = params.otherExpenses.map(
    (item) => {
      if (!item.isActive) {
        return {
          item,
          includedInPeriod: false,
          periodFactor: 0,
          nativePeriodCost: 0,
          costReport: 0,
          sharePercent: 0,
        };
      }

      activeItemsCount += 1;
      let includedInPeriod = true;
      let periodFactor = 1;

      if (item.billingCycle === 'monthly') {
        periodFactor = window.monthlyMultiplier;
      } else if (item.billingCycle === 'yearly') {
        periodFactor = window.yearlyMultiplier;
      } else {
        // one_time
        if (item.effectiveDate && window.startMs !== null) {
          const effMs = Date.parse(`${item.effectiveDate}T12:00:00Z`);
          includedInPeriod =
            !Number.isNaN(effMs) &&
            effMs >= window.startMs &&
            effMs <= window.endMs;
        }
        periodFactor = includedInPeriod ? 1 : 0;
      }

      const nativePeriodCost = includedInPeriod ? item.amount * periodFactor : 0;
      const costReport = convertCurrency(
        nativePeriodCost,
        item.currency,
        params.reportCurrency,
        params.rates
      );
      totalCostReport += costReport;

      const prevCat = catMap.get(item.category) ?? {
        activeCount: 0,
        costReport: 0,
      };
      catMap.set(item.category, {
        activeCount: prevCat.activeCount + 1,
        costReport: prevCat.costReport + costReport,
      });

      return {
        item,
        includedInPeriod,
        periodFactor: roundMoney(periodFactor, 4),
        nativePeriodCost: roundMoney(nativePeriodCost, 2),
        costReport: roundMoney(costReport, 2),
        sharePercent: 0,
      };
    }
  );

  const rows: OtherExpenseEvaluatedRow[] = evaluated.map((row) => ({
    ...row,
    sharePercent:
      totalCostReport > 0
        ? roundMoney((row.costReport / totalCostReport) * 100, 1)
        : 0,
  }));

  const byCategory: OtherExpenseCategoryRow[] = Array.from(catMap.entries())
    .map(([category, v]) => ({
      category,
      activeCount: v.activeCount,
      costReport: roundMoney(v.costReport, 2),
      sharePercent:
        totalCostReport > 0
          ? roundMoney((v.costReport / totalCostReport) * 100, 1)
          : 0,
    }))
    .sort((a, b) => b.costReport - a.costReport);

  return {
    activeItemsCount,
    totalItemsCount: params.otherExpenses.length,
    totalCostReport: roundMoney(totalCostReport, 2),
    rows,
    byCategory,
  };
}

export function buildHqPnlSummary(params: {
  paymentLogs: readonly CommunicationLogDoc[];
  walletTransactions: readonly WalletTransactionDoc[];
  aiLogs: readonly AiUsageLogRow[];
  commLogs: readonly CommunicationLogDoc[];
  config: HqCostModelConfig;
  period: PnlPeriodKey;
  revenueBasis: SiteRevenueBasis;
  reportCurrency: SupportedCurrency;
  resolveLabel: (key: string) => string;
  now?: Date;
}): HqPnlSummary {
  const revenue = aggregateSiteRevenue({
    paymentLogs: params.paymentLogs,
    walletTransactions: params.walletTransactions,
    period: params.period,
    basis: params.revenueBasis,
    reportCurrency: params.reportCurrency,
    rates: params.config.exchangeRates,
    now: params.now,
  });

  const ai = aggregateAiCosts({
    aiLogs: params.aiLogs,
    config: params.config,
    period: params.period,
    reportCurrency: params.reportCurrency,
    now: params.now,
  });

  const comms = aggregateCommsCosts({
    commLogs: params.commLogs,
    config: params.config,
    period: params.period,
    reportCurrency: params.reportCurrency,
    now: params.now,
  });

  const other = aggregateOtherExpenses({
    otherExpenses: params.config.otherExpenses,
    rates: params.config.exchangeRates,
    period: params.period,
    reportCurrency: params.reportCurrency,
    now: params.now,
  });

  const totalSiteRevenue = roundMoney(revenue.totalReport, 2);
  const totalAiCost = roundMoney(ai.totalCostReport, 2);
  const totalCommsCost = roundMoney(comms.totalCostReport, 2);
  const totalOtherCost = roundMoney(other.totalCostReport, 2);
  const totalCost = roundMoney(
    totalAiCost + totalCommsCost + totalOtherCost,
    2
  );
  const netProfit = roundMoney(totalSiteRevenue - totalCost, 2);
  const profitMarginPercent =
    totalSiteRevenue > 0
      ? roundMoney((netProfit / totalSiteRevenue) * 100, 1)
      : totalCost > 0
        ? -100
        : 0;
  const costToRevenuePercent =
    totalSiteRevenue > 0
      ? roundMoney((totalCost / totalSiteRevenue) * 100, 1)
      : totalCost > 0
        ? 100
        : 0;

  const statementRows: PnlStatementRow[] = [];

  for (const stream of revenue.streams) {
    statementRows.push({
      id: `rev_${stream.streamKey}`,
      section: 'revenue',
      group: 'site_revenue',
      label: params.resolveLabel(stream.labelKey),
      detail: `${stream.count} işlem`,
      nativeSummary: `${stream.amountTry.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TRY`,
      amountReport: stream.amountReport,
      sharePercent: stream.sharePercent,
    });
  }

  statementRows.push({
    id: 'exp_ai_total',
    section: 'expense',
    group: 'ai',
    label: params.resolveLabel('hqCostPnl.pnlRowAi'),
    detail: `${ai.totalCalls} çağrı · ${ai.totalTokens.toLocaleString('tr-TR')} token`,
    nativeSummary:
      ai.byModel
        .filter((m) => m.nativeCost > 0)
        .map((m) => `${m.nativeCost.toFixed(4)} ${m.pricingCurrency}`)
        .join(' + ') || '0',
    amountReport: totalAiCost,
    sharePercent:
      totalCost > 0 ? roundMoney((totalAiCost / totalCost) * 100, 1) : 0,
  });

  for (const ch of comms.byChannel) {
    if (ch.totalCount === 0 && ch.costReport === 0 && ch.channel !== 'whatsapp') {
      continue;
    }
    statementRows.push({
      id: `exp_comms_${ch.channel}`,
      section: 'expense',
      group: 'comms',
      label: ch.label,
      detail: `${ch.billableCount} faturalanan / ${ch.totalCount} toplam`,
      nativeSummary: `${ch.nativeCost.toFixed(4)} ${ch.pricingCurrency}`,
      amountReport: roundMoney(ch.costReport, 2),
      sharePercent:
        totalCost > 0 ? roundMoney((ch.costReport / totalCost) * 100, 1) : 0,
    });
  }

  for (const cat of other.byCategory) {
    statementRows.push({
      id: `exp_other_${cat.category}`,
      section: 'expense',
      group: 'other_expense',
      label: params.resolveLabel(`hqCostPnl.cat_${cat.category}`),
      detail: `${cat.activeCount} kalem`,
      nativeSummary: params.resolveLabel('hqCostPnl.multiCurrencyProrated'),
      amountReport: cat.costReport,
      sharePercent:
        totalCost > 0 ? roundMoney((cat.costReport / totalCost) * 100, 1) : 0,
    });
  }

  return {
    period: params.period,
    reportCurrency: params.reportCurrency,
    revenueBasis: params.revenueBasis,
    totalSiteRevenue,
    totalAiCost,
    totalCommsCost,
    totalOtherCost,
    totalCost,
    netProfit,
    profitMarginPercent,
    costToRevenuePercent,
    revenue,
    ai,
    comms,
    other,
    statementRows,
  };
}

export function exportPnlSummaryCsv(summary: HqPnlSummary): string {
  const headers = [
    'Bolum',
    'Grup',
    'Kalem',
    'Detay',
    'Orijinal_Tutar',
    `Tutar_${summary.reportCurrency}`,
    'Pay_%',
  ];

  const rows: (string | number)[][] = summary.statementRows.map((row) => [
    row.section === 'revenue' ? 'GELIR' : 'GIDER',
    row.group,
    row.label,
    row.detail,
    row.nativeSummary,
    row.amountReport,
    row.sharePercent,
  ]);

  rows.push([
    'OZET',
    'TOPLAM_GELIR',
    'Toplam Sadece Site Kazanci',
    summary.revenueBasis,
    '',
    summary.totalSiteRevenue,
    100,
  ]);
  rows.push([
    'OZET',
    'TOPLAM_GIDER',
    'Toplam Platform Maliyeti',
    summary.period,
    '',
    summary.totalCost,
    summary.costToRevenuePercent,
  ]);
  rows.push([
    'OZET',
    'NET_KAR_ZARAR',
    'Net Sonuc',
    `Marj %${summary.profitMarginPercent}`,
    '',
    summary.netProfit,
    summary.profitMarginPercent,
  ]);

  return buildCsvWithBom(headers, rows);
}
