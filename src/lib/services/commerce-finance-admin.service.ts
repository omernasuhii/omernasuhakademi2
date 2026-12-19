// FILE: src/lib/services/commerce-finance-admin.service.ts
import {
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  AUDIT_ACTION_TYPES,
  SYSTEM_SETTING_IDS,
} from '@/lib/types/constants';
import type {
  AbandonedCartDoc,
  CouponDoc,
  PayoutAccrualDoc,
  StoreOrderDoc,
  WalletTransactionDoc,
} from '@/lib/types/domains/commerce';
import type { CommunicationLogDoc } from '@/lib/types/domains/system';
import type {
  FirestoreTimestamp,
  PaginatedResult,
} from '@/lib/types/primitives';
import { buildCsvWithBom } from '@/lib/utils/commerce-calc';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { firestoreService, type WhereClause } from './firestore.service';
import {
  assertNoSecretKeysInConfig,
  DEFAULT_SETTINGS_CONFIG,
} from './system-settings.service';

export { buildCsvWithBom };

const FIRST_PARTY_PAYMENT_TYPE_SET = new Set([
  'wallet_topup',
  'b2b_subscription_invoice',
  'platform_online_course',
  'platform_event',
]);

export interface CommerceFinanceKpis {
  totalPlatformRevenue: number;
  paidSessionsCount: number;
  saasAndWalletRevenue: number;
  totalSystemWalletLiability: number;
  activeQuotaSubscriptionsCount: number;
  platformCoursesEventsRevenue: number;
  platformContentSessionsCount: number;
  activeCouponUsageTotal: number;
  activeCouponsCount: number;
}

export interface PaymentGatewayPolicyConfig {
  activeProvider: 'paytr' | 'iyzico' | 'emulator_mock';
  checkoutEnabled: boolean;
  minWalletTopUpAmount: number;
  merchantCodeDisplay: string;
}

export const DEFAULT_PAYMENT_GATEWAY_POLICY: PaymentGatewayPolicyConfig = {
  activeProvider: 'paytr',
  checkoutEnabled: true,
  minWalletTopUpAmount: 100,
  merchantCodeDisplay: '',
};

export interface UpsertCouponInput {
  id?: string;
  orgId: string | null;
  code: string;
  name: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  applicableTo: string;
  maxUsage: number | null;
  startsAtIso?: string | null;
  endsAtIso?: string | null;
  isActive: boolean;
}

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

class CommerceFinanceAdminService {
  async getCommerceFinanceKpis(): Promise<CommerceFinanceKpis> {
    const [sessionsPage, walletsPage, subsPage, couponsPage] = await Promise.all([
      firestoreService
        .getPaginated('communication_logs', {
          where: [{ field: 'channel', op: '==', value: 'payment' }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 100,
        })
        .catch(() => ({ items: [] as CommunicationLogDoc[] })),
      firestoreService
        .getPaginated('wallets', {
          limit: 100,
        })
        .catch(() => ({ items: [] })),
      firestoreService
        .getPaginated('subscriptions', {
          limit: 100,
        })
        .catch(() => ({ items: [] })),
      firestoreService
        .getPaginated('coupons', {
          limit: 100,
        })
        .catch(() => ({ items: [] as CouponDoc[] })),
    ]);

    let totalPlatformRevenue = 0;
    let paidSessionsCount = 0;
    let saasAndWalletRevenue = 0;
    let platformCoursesEventsRevenue = 0;
    let platformContentSessionsCount = 0;

    for (const s of sessionsPage.items) {
      if (s.deliveryStatus !== 'paid') continue;
      const summary = s.payloadSummary as Record<string, unknown>;
      const paymentType = String(summary.paymentType ?? '');
      if (!FIRST_PARTY_PAYMENT_TYPE_SET.has(paymentType)) continue;

      const amt = Number(summary.netChargedAmount ?? 0);
      const safeAmt = Number.isFinite(amt) ? amt : 0;
      paidSessionsCount += 1;
      totalPlatformRevenue += safeAmt;

      if (
        paymentType === 'wallet_topup' ||
        paymentType === 'b2b_subscription_invoice'
      ) {
        saasAndWalletRevenue += safeAmt;
      } else if (
        paymentType === 'platform_online_course' ||
        paymentType === 'platform_event'
      ) {
        platformCoursesEventsRevenue += safeAmt;
        platformContentSessionsCount += 1;
      }
    }

    let totalSystemWalletLiability = 0;
    for (const w of walletsPage.items) {
      totalSystemWalletLiability +=
        Number(w.cashBalance ?? 0) + Number(w.bonusBalance ?? 0);
    }

    const activeQuotaSubscriptionsCount = subsPage.items.filter(
      (sub) => sub.status === 'active' && sub.billingType !== 'sponsored_free'
    ).length;

    const activeCoupons = couponsPage.items.filter((c) => c.isActive);
    const activeCouponUsageTotal = activeCoupons.reduce(
      (acc, c) => acc + (Number(c.currentUsage) || 0),
      0
    );

    return {
      totalPlatformRevenue: roundMoney(totalPlatformRevenue),
      paidSessionsCount,
      saasAndWalletRevenue: roundMoney(saasAndWalletRevenue),
      totalSystemWalletLiability: roundMoney(totalSystemWalletLiability),
      activeQuotaSubscriptionsCount,
      platformCoursesEventsRevenue: roundMoney(platformCoursesEventsRevenue),
      platformContentSessionsCount,
      activeCouponUsageTotal,
      activeCouponsCount: activeCoupons.length,
    };
  }

  async listPaymentSessionsPaginated(options: {
    deliveryStatus?: string;
    paymentType?: string;
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<
    PaginatedResult<CommunicationLogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const where: WhereClause[] = [{ field: 'channel', op: '==', value: 'payment' }];
    if (options.deliveryStatus && options.deliveryStatus !== 'all') {
      where.push({
        field: 'deliveryStatus',
        op: '==',
        value: options.deliveryStatus,
      });
    }
    const page = await firestoreService.getPaginated('communication_logs', {
      where,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: options.limit ?? 25,
      cursor: options.cursor ?? null,
    });

    if (options.paymentType && options.paymentType !== 'all') {
      return {
        ...page,
        items: page.items.filter((s) => {
          const p = (s.payloadSummary ?? {}) as Record<string, unknown>;
          return String(p.paymentType ?? '') === options.paymentType;
        }),
      };
    }

    return page;
  }

  async listStoreOrdersAdminPaginated(options: {
    paymentStatus?: string;
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<PaginatedResult<StoreOrderDoc, QueryDocumentSnapshot<DocumentData>>> {
    const where: WhereClause[] = [];
    if (options.paymentStatus && options.paymentStatus !== 'all') {
      where.push({
        field: 'paymentStatus',
        op: '==',
        value: options.paymentStatus,
      });
    }
    return firestoreService.getPaginated('store_orders', {
      where,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: options.limit ?? 25,
      cursor: options.cursor ?? null,
    });
  }

  async listWalletTransactionsAdminPaginated(options: {
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<
    PaginatedResult<WalletTransactionDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    return firestoreService.getPaginated('wallet_transactions', {
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: options.limit ?? 25,
      cursor: options.cursor ?? null,
    });
  }

  async listPayoutAccrualsAdminPaginated(options: {
    payoutStatus?: string;
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<
    PaginatedResult<PayoutAccrualDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const where: WhereClause[] = [];
    if (options.payoutStatus && options.payoutStatus !== 'all') {
      where.push({
        field: 'payoutStatus',
        op: '==',
        value: options.payoutStatus,
      });
    }
    return firestoreService.getPaginated('payout_accruals', {
      where,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: options.limit ?? 25,
      cursor: options.cursor ?? null,
    });
  }

  async listCouponsAdminPaginated(options: {
    isActive?: 'all' | 'active' | 'inactive';
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<PaginatedResult<CouponDoc, QueryDocumentSnapshot<DocumentData>>> {
    const where: WhereClause[] = [];
    if (options.isActive === 'active') {
      where.push({ field: 'isActive', op: '==', value: true });
    } else if (options.isActive === 'inactive') {
      where.push({ field: 'isActive', op: '==', value: false });
    }
    return firestoreService.getPaginated('coupons', {
      where,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: options.limit ?? 30,
      cursor: options.cursor ?? null,
    });
  }

  async listAbandonedCartsAdminPaginated(options: {
    status?: string;
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<
    PaginatedResult<AbandonedCartDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const where: WhereClause[] = [];
    if (options.status && options.status !== 'all') {
      where.push({ field: 'status', op: '==', value: options.status });
    }
    return firestoreService.getPaginated('abandoned_carts', {
      where,
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit: options.limit ?? 25,
      cursor: options.cursor ?? null,
    });
  }

  async upsertCouponAdmin(input: UpsertCouponInput): Promise<string> {
    const cleanCode = input.code.trim().toUpperCase();
    const startsAt = input.startsAtIso
      ? (Timestamp.fromDate(new Date(input.startsAtIso)) as unknown as FirestoreTimestamp)
      : null;
    const endsAt = input.endsAtIso
      ? (Timestamp.fromDate(new Date(input.endsAtIso)) as unknown as FirestoreTimestamp)
      : null;

    if (input.id) {
      await firestoreService.update(
        'coupons',
        input.id,
        {
          orgId: input.orgId,
          code: cleanCode,
          name: input.name.trim(),
          discountType: input.discountType,
          discountValue: Math.max(0, Number(input.discountValue) || 0),
          applicableTo: input.applicableTo,
          maxUsage: input.maxUsage,
          startsAt,
          endsAt,
          isActive: input.isActive,
        },
        { audit: false }
      );
      await auditService.record({
        actionType: AUDIT_ACTION_TYPES.UPDATE,
        targetCollection: 'coupons',
        targetDocId: input.id,
        changesDiff: {
          code: { from: null, to: cleanCode, before: null, after: cleanCode },
          isActive: {
            from: null,
            to: input.isActive,
            before: null,
            after: input.isActive,
          },
        },
      });
      return input.id;
    }

    const createdId = await firestoreService.create(
      'coupons',
      {
        orgId: input.orgId,
        code: cleanCode,
        name: input.name.trim(),
        discountType: input.discountType,
        discountValue: Math.max(0, Number(input.discountValue) || 0),
        applicableTo: input.applicableTo,
        maxUsage: input.maxUsage,
        currentUsage: 0,
        startsAt,
        endsAt,
        isActive: input.isActive,
      },
      { audit: false }
    );
    await auditService.record({
      actionType: AUDIT_ACTION_TYPES.CREATE,
      targetCollection: 'coupons',
      targetDocId: createdId,
      changesDiff: {
        code: { from: null, to: cleanCode, before: null, after: cleanCode },
        discountValue: {
          from: null,
          to: input.discountValue,
          before: null,
          after: input.discountValue,
        },
      },
    });
    return createdId;
  }

  async toggleCouponActiveAdmin(
    coupon: CouponDoc,
    nextActive: boolean
  ): Promise<void> {
    await firestoreService.update(
      'coupons',
      coupon.id,
      {
        code: coupon.code,
        discountValue: coupon.discountValue,
        orgId: coupon.orgId,
        isActive: nextActive,
      },
      { audit: false }
    );
    await auditService.record({
      actionType: AUDIT_ACTION_TYPES.UPDATE,
      targetCollection: 'coupons',
      targetDocId: coupon.id,
      changesDiff: {
        isActive: {
          from: coupon.isActive,
          to: nextActive,
          before: coupon.isActive,
          after: nextActive,
        },
      },
    });
  }

  async getPaymentGatewayPolicyConfig(): Promise<PaymentGatewayPolicyConfig> {
    const doc = await firestoreService
      .getById('system_settings', SYSTEM_SETTING_IDS.FINANCIAL)
      .catch(() => null);
    const raw = (doc?.config ?? {}) as Record<string, unknown>;
    const provider =
      raw.activeProvider === 'iyzico'
        ? 'iyzico'
        : raw.activeProvider === 'emulator_mock'
          ? 'emulator_mock'
          : 'paytr';

    return {
      activeProvider: provider,
      checkoutEnabled:
        typeof raw.checkoutEnabled === 'boolean' ? raw.checkoutEnabled : true,
      minWalletTopUpAmount:
        typeof raw.minWalletTopUpAmount === 'number' && raw.minWalletTopUpAmount > 0
          ? raw.minWalletTopUpAmount
          : DEFAULT_PAYMENT_GATEWAY_POLICY.minWalletTopUpAmount,
      merchantCodeDisplay:
        typeof raw.merchantCodeDisplay === 'string' ? raw.merchantCodeDisplay : '',
    };
  }

  async savePaymentGatewayPolicyConfig(
    actorUid: string,
    policy: PaymentGatewayPolicyConfig
  ): Promise<void> {
    assertNoSecretKeysInConfig(policy);
    const existingDoc = await firestoreService
      .getById('system_settings', SYSTEM_SETTING_IDS.FINANCIAL)
      .catch(() => null);
    const baseConfig =
      (existingDoc?.config as Record<string, unknown> | undefined) ??
      (DEFAULT_SETTINGS_CONFIG.financial as unknown as Record<string, unknown>);

    const mergedConfig: Record<string, unknown> = {
      ...baseConfig,
      activeProvider: policy.activeProvider,
      checkoutEnabled: policy.checkoutEnabled,
      minWalletTopUpAmount: Math.max(
        50,
        Math.round(Number(policy.minWalletTopUpAmount) || 100)
      ),
      merchantCodeDisplay: policy.merchantCodeDisplay.trim().slice(0, 64),
      defaultCommissionRate: 0,
      libraryCommissionRate: 0,
      courseCommissionRate: 0,
      payoutHoldDays: 0,
    };

    assertNoSecretKeysInConfig(mergedConfig);

    await firestoreService.setWithId(
      'system_settings',
      SYSTEM_SETTING_IDS.FINANCIAL,
      {
        config: mergedConfig,
        updatedBy: actorUid,
      },
      { audit: false }
    );

    const diff = computeChangesDiff(baseConfig, mergedConfig);
    if (diff) {
      await auditService.record({
        actionType: AUDIT_ACTION_TYPES.SETTINGS_UPDATE,
        targetCollection: 'system_settings',
        targetDocId: SYSTEM_SETTING_IDS.FINANCIAL,
        performedBy: actorUid,
        changesDiff: diff,
      });
    }
  }
}

export const commerceFinanceAdminService = new CommerceFinanceAdminService();
