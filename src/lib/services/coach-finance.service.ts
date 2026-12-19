// FILE: src/lib/services/coach-finance.service.ts
import {
  serverTimestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  BUSINESS_DEFAULTS,
  LEDGER_STATUSES,
  SYSTEM_SETTING_IDS,
  type LedgerPaymentMethod,
  type LedgerStatus,
} from '@/lib/types/constants';
import type {
  PayoutAccrualDoc,
  ProviderClientLedgerDoc,
  WalletDoc,
  WalletTransactionDoc,
} from '@/lib/types/domains/commerce';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';
import type {
  FirestoreTimestamp,
  ISODateString,
  PaginatedResult,
} from '@/lib/types/primitives';
import { firestoreService, type WhereClause } from './firestore.service';
import {
  DEFAULT_SETTINGS_CONFIG,
  type FinancialConfigPayload,
} from './system-settings.service';

export interface PersonalLedgerSummary {
  totalAgreedAmount: number;
  totalCollectedAmount: number;
  totalRemainingReceivable: number;
  overdueCount: number;
  overdueAmount: number;
}

export interface CoachSystemWalletBundle {
  wallet: WalletDoc;
  isPersistedWallet: boolean;
  financialConfig: FinancialConfigPayload;
  transactions: WalletTransactionDoc[];
  transactionsNextCursor: QueryDocumentSnapshot<DocumentData> | null;
  transactionsHasMore: boolean;
  payoutAccruals: PayoutAccrualDoc[];
}

export interface ListCoachLedgerFilters {
  providerId: string;
  studentId?: string;
  status?: LedgerStatus | 'all';
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface CreateLedgerEntryInput {
  providerId: string;
  studentId: string;
  linkId: string;
  orgId: string | null;
  title: string;
  billingCycleDays: number;
  agreedAmount: number;
  paidAmount: number;
  currency?: string;
  dueDate: ISODateString;
  paymentMethod?: LedgerPaymentMethod | null;
  notes?: string | null;
}

export interface UpdateLedgerEntryPatch {
  title?: string;
  billingCycleDays?: number;
  agreedAmount?: number;
  paidAmount?: number;
  dueDate?: ISODateString;
  paymentMethod?: LedgerPaymentMethod | null;
  status?: LedgerStatus;
  notes?: string | null;
}

export interface CoachStudentWalletBundle {
  links: StudentProviderLinkDoc[];
  primaryLink: StudentProviderLinkDoc | null;
  wallet: WalletDoc;
  financialConfig: FinancialConfigPayload;
}

function isMissingIndexError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes('index') || msg.includes('failed_precondition');
}

function getTodayIsoDate(): ISODateString {
  return new Date().toISOString().slice(0, 10);
}

export function resolveLedgerStatus(
  agreedAmount: number,
  paidAmount: number,
  dueDate: ISODateString
): LedgerStatus {
  if (paidAmount >= agreedAmount && agreedAmount > 0) {
    return LEDGER_STATUSES.PAID;
  }
  if (dueDate < getTodayIsoDate()) {
    return LEDGER_STATUSES.OVERDUE;
  }
  if (paidAmount > 0) {
    return LEDGER_STATUSES.PARTIAL;
  }
  return LEDGER_STATUSES.UPCOMING;
}

export function computePersonalLedgerSummary(
  entries: readonly ProviderClientLedgerDoc[]
): PersonalLedgerSummary {
  const todayIso = getTodayIsoDate();
  let totalAgreedAmount = 0;
  let totalCollectedAmount = 0;
  let totalRemainingReceivable = 0;
  let overdueCount = 0;
  let overdueAmount = 0;

  for (const item of entries) {
    if (item.isDeleted || item.status === LEDGER_STATUSES.CANCELLED) {
      continue;
    }
    const agreed = Math.max(0, Number(item.agreedAmount) || 0);
    const paid = Math.max(0, Number(item.paidAmount) || 0);
    const remaining = Math.max(0, agreed - paid);

    totalAgreedAmount += agreed;
    totalCollectedAmount += paid;
    totalRemainingReceivable += remaining;

    const isOverdue =
      item.status === LEDGER_STATUSES.OVERDUE ||
      (remaining > 0 && item.dueDate < todayIso && item.status !== LEDGER_STATUSES.PAID);
    if (isOverdue && remaining > 0) {
      overdueCount += 1;
      overdueAmount += remaining;
    }
  }

  return {
    totalAgreedAmount,
    totalCollectedAmount,
    totalRemainingReceivable,
    overdueCount,
    overdueAmount,
  };
}

export function computeCycleRemainingDays(
  periodEnd: FirestoreTimestamp | null | undefined,
  nowMs = Date.now()
): number {
  if (!periodEnd || typeof periodEnd.toMillis !== 'function') {
    return 0;
  }
  const diffMs = periodEnd.toMillis() - nowMs;
  if (diffMs <= 0) {
    return 0;
  }
  return Math.ceil(diffMs / 86_400_000);
}

function buildDefaultWallet(ownerUserId: string): WalletDoc {
  return {
    id: ownerUserId,
    ownerType: 'user',
    ownerUserId,
    ownerOrgId: null,
    cashBalance: 0,
    bonusBalance: 0,
    currency: 'TRY',
    updatedAt: null as unknown as FirestoreTimestamp,
  };
}

class CoachFinanceService {
  async getFinancialSettings(): Promise<FinancialConfigPayload> {
    const doc = await firestoreService
      .getById('system_settings', SYSTEM_SETTING_IDS.FINANCIAL)
      .catch(() => null);
    const defaults = DEFAULT_SETTINGS_CONFIG.financial;
    if (!doc?.config) {
      return structuredClone(defaults);
    }
    const raw = doc.config as Record<string, unknown>;
    return {
      ...defaults,
      ...(raw as Partial<FinancialConfigPayload>),
      gracePeriodDays:
        typeof raw.gracePeriodDays === 'number'
          ? raw.gracePeriodDays
          : BUSINESS_DEFAULTS.GRACE_PERIOD_DAYS,
      prepaidTiers: {
        ...defaults.prepaidTiers,
        ...((raw.prepaidTiers as Partial<FinancialConfigPayload['prepaidTiers']>) ?? {}),
      },
      quotaPackages: {
        ...defaults.quotaPackages,
        ...((raw.quotaPackages as Partial<FinancialConfigPayload['quotaPackages']>) ?? {}),
      },
    };
  }

  async getCoachSystemWalletSummary(
    coachUid: string
  ): Promise<CoachSystemWalletBundle> {
    const [walletDoc, financialConfig, txPage, accrualsPage] = await Promise.all([
      firestoreService.getById('wallets', coachUid).catch(() => null),
      this.getFinancialSettings(),
      firestoreService
        .getPaginated('wallet_transactions', {
          where: [{ field: 'walletId', op: '==', value: coachUid }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 25,
        })
        .catch(() => ({
          items: [] as WalletTransactionDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
      firestoreService
        .getPaginated('payout_accruals', {
          where: [{ field: 'payeeUserId', op: '==', value: coachUid }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 20,
        })
        .catch(() => ({
          items: [] as PayoutAccrualDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
    ]);

    return {
      wallet: walletDoc ?? buildDefaultWallet(coachUid),
      isPersistedWallet: Boolean(walletDoc),
      financialConfig,
      transactions: txPage.items,
      transactionsNextCursor: txPage.lastCursor,
      transactionsHasMore: txPage.hasMore,
      payoutAccruals: accrualsPage.items,
    };
  }

  async loadMoreWalletTransactions(
    coachUid: string,
    cursor: QueryDocumentSnapshot<DocumentData>
  ): Promise<
    PaginatedResult<WalletTransactionDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    return firestoreService.getPaginated('wallet_transactions', {
      where: [{ field: 'walletId', op: '==', value: coachUid }],
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 25,
      cursor,
    });
  }

  async listCoachLedgerPaginated(
    filters: ListCoachLedgerFilters
  ): Promise<
    PaginatedResult<ProviderClientLedgerDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 25;
    const whereClauses: WhereClause[] = [
      { field: 'providerId', op: '==', value: filters.providerId },
    ];
    if (filters.studentId && filters.studentId.trim()) {
      whereClauses.push({
        field: 'studentId',
        op: '==',
        value: filters.studentId.trim(),
      });
    }
    if (filters.status && filters.status !== 'all') {
      whereClauses.push({ field: 'status', op: '==', value: filters.status });
    }

    try {
      return await firestoreService.getPaginated('provider_client_ledgers', {
        where: whereClauses,
        orderBy: [{ field: 'dueDate', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        const fallback = await firestoreService.getPaginated(
          'provider_client_ledgers',
          {
            where: [{ field: 'providerId', op: '==', value: filters.providerId }],
            limit: Math.min(safeLimit * 3, 75),
            cursor: filters.cursor ?? null,
          }
        );
        const filtered = fallback.items.filter((row) => {
          if (filters.studentId && row.studentId !== filters.studentId) {
            return false;
          }
          if (filters.status && filters.status !== 'all' && row.status !== filters.status) {
            return false;
          }
          return true;
        });
        filtered.sort((a, b) => b.dueDate.localeCompare(a.dueDate));
        return {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw err;
    }
  }

  async createLedgerEntry(input: CreateLedgerEntryInput): Promise<string> {
    const agreed = Math.max(0, Number(input.agreedAmount) || 0);
    const paid = Math.max(0, Math.min(agreed, Number(input.paidAmount) || 0));
    const status = resolveLedgerStatus(agreed, paid, input.dueDate);

    return firestoreService.create('provider_client_ledgers', {
      providerId: input.providerId,
      studentId: input.studentId.trim(),
      linkId: input.linkId.trim(),
      orgId: input.orgId ?? null,
      title: input.title.trim(),
      billingCycleDays: Math.max(1, Math.round(input.billingCycleDays || 28)),
      agreedAmount: agreed,
      paidAmount: paid,
      currency: input.currency ?? 'TRY',
      dueDate: input.dueDate,
      paidAt:
        status === LEDGER_STATUSES.PAID
          ? (serverTimestamp() as unknown as FirestoreTimestamp)
          : null,
      paymentMethod: input.paymentMethod ?? null,
      status,
      reminderSentAt: null,
      notes: input.notes?.trim() || null,
      isDeleted: false,
    });
  }

  async updateLedgerEntry(
    entryId: string,
    patch: UpdateLedgerEntryPatch
  ): Promise<void> {
    await firestoreService.update('provider_client_ledgers', entryId, patch);
  }

  async markLedgerEntryPaid(
    entry: ProviderClientLedgerDoc,
    paymentMethod: LedgerPaymentMethod
  ): Promise<void> {
    await firestoreService.update('provider_client_ledgers', entry.id, {
      paidAmount: entry.agreedAmount,
      paymentMethod,
      status: LEDGER_STATUSES.PAID,
      paidAt: serverTimestamp() as unknown as FirestoreTimestamp,
    });
  }

  async softDeleteLedgerEntry(entryId: string): Promise<void> {
    await firestoreService.softDelete('provider_client_ledgers', entryId);
  }

  async getCoachStudentWalletBundle(
    coachUid: string,
    studentId: string
  ): Promise<CoachStudentWalletBundle> {
    const [linksRes, walletDoc, financialConfig] = await Promise.all([
      firestoreService.getPaginated('student_provider_links', {
        where: [
          { field: 'providerId', op: '==', value: coachUid },
          { field: 'studentId', op: '==', value: studentId },
        ],
        limit: 10,
      }),
      firestoreService.getById('wallets', coachUid).catch(() => null),
      this.getFinancialSettings(),
    ]);

    const sorted = [...linksRes.items].sort((a, b) => {
      const rank = (s: string) =>
        s === 'active'
          ? 0
          : s === 'grace_period'
            ? 1
            : s === 'frozen_locked'
              ? 2
              : s === 'pending_approval'
                ? 3
                : 4;
      return rank(a.accessStatus) - rank(b.accessStatus);
    });

    return {
      links: sorted,
      primaryLink: sorted[0] ?? null,
      wallet: walletDoc ?? buildDefaultWallet(coachUid),
      financialConfig,
    };
  }
}

export const coachFinanceService = new CoachFinanceService();
