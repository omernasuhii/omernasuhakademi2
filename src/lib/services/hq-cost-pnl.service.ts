// FILE: src/lib/services/hq-cost-pnl.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { AUDIT_ACTION_TYPES, SYSTEM_SETTING_IDS } from '@/lib/types/constants';
import type { WalletTransactionDoc } from '@/lib/types/domains/commerce';
import type { CommunicationLogDoc } from '@/lib/types/domains/system';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  normalizeHqCostModelConfig,
  type HqCostModelConfig,
} from '@/lib/utils/hq-cost-pnl';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import {
  aiRagAdminService,
  type AiUsageLogRow,
} from './ai-rag-admin.service';
import { auditService } from './audit.service';
import { errorService } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  MAX_PAGE_LIMIT,
} from './firestore.service';
import {
  assertNoSecretKeysInConfig,
  DEFAULT_SETTINGS_CONFIG,
} from './system-settings.service';

export interface HqCostPnlDataset {
  config: HqCostModelConfig;
  paymentLogs: CommunicationLogDoc[];
  commLogs: CommunicationLogDoc[];
  walletTransactions: WalletTransactionDoc[];
  aiLogs: AiUsageLogRow[];
  loadedAtIso: string;
}

class HqCostPnlService {
  /**
   * Lightweight single-document read for `system_settings/financial.config.costModel`
   * (used by AI prompt management and AI policy selectors to stay in sync with HQ Finance model codes).
   */
  async loadCostModelConfig(): Promise<{ config: HqCostModelConfig }> {
    try {
      const financialDoc = await firestoreService
        .getById('system_settings', SYSTEM_SETTING_IDS.FINANCIAL)
        .catch(() => null);
      const rawFinConfig = (financialDoc?.config ?? {}) as Record<
        string,
        unknown
      >;
      return {
        config: normalizeHqCostModelConfig(rawFinConfig.costModel),
      };
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? '/yonetici/yapay-zeka',
        operation: 'hqCostPnlService.loadCostModelConfig',
      });
    }
  }

  /**
   * Loads `system_settings/financial.config.costModel` (locked schema)
   * together with bounded recent financial, communication, and AI usage records.
   */
  async loadDataset(options?: {
    maxRecordsPerSource?: number;
  }): Promise<HqCostPnlDataset> {
    const cap = Math.min(400, Math.max(50, options?.maxRecordsPerSource ?? 250));

    const fetchPaginatedUpTo = async <T>(
      fetchPage: (params: {
        limit: number;
        cursor: QueryDocumentSnapshot<DocumentData> | null;
      }) => Promise<PaginatedResult<T, QueryDocumentSnapshot<DocumentData>>>,
      maxItems: number
    ): Promise<T[]> => {
      const collected: T[] = [];
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
      let guard = 0;

      while (collected.length < maxItems && guard < 10) {
        guard += 1;
        const pageLimit = Math.min(MAX_PAGE_LIMIT, maxItems - collected.length);
        const page = await fetchPage({ limit: pageLimit, cursor });
        if (page.items.length === 0) break;
        collected.push(...page.items);
        if (!page.hasMore || !page.lastCursor) break;
        cursor = page.lastCursor;
      }

      return collected;
    };

    const fetchCommChannel = async (
      channel: string
    ): Promise<CommunicationLogDoc[]> => {
      try {
        return await fetchPaginatedUpTo(
          ({ limit, cursor }) =>
            firestoreService.getPaginated('communication_logs', {
              where: [{ field: 'channel', op: '==', value: channel }],
              orderBy: [{ field: 'createdAt', direction: 'desc' }],
              limit,
              cursor,
            }),
          cap
        );
      } catch {
        // Composite index fallback: query without orderBy
        try {
          return await fetchPaginatedUpTo(
            ({ limit, cursor }) =>
              firestoreService.getPaginated('communication_logs', {
                where: [{ field: 'channel', op: '==', value: channel }],
                limit,
                cursor,
              }),
            cap
          );
        } catch (fallbackErr) {
          const actor = getActiveActorContext();
          await errorService
            .capture(fallbackErr, {
              userId: actor?.uid ?? null,
              routePath: actor?.routePath ?? '/genel-merkez/finans-merkezi',
              operation: `hqCostPnlService.fetchCommChannel.${channel}`,
            })
            .catch(() => undefined);
          return [];
        }
      }
    };

    const fetchWalletTransactions = async (): Promise<
      WalletTransactionDoc[]
    > => {
      try {
        return await fetchPaginatedUpTo(
          ({ limit, cursor }) =>
            firestoreService.getPaginated('wallet_transactions', {
              orderBy: [{ field: 'createdAt', direction: 'desc' }],
              limit,
              cursor,
            }),
          cap
        );
      } catch (err) {
        const actor = getActiveActorContext();
        await errorService
          .capture(err, {
            userId: actor?.uid ?? null,
            routePath: actor?.routePath ?? '/genel-merkez/finans-merkezi',
            operation: 'hqCostPnlService.fetchWalletTransactions',
          })
          .catch(() => undefined);
        return [];
      }
    };

    const fetchAiUsageLogs = async (): Promise<AiUsageLogRow[]> => {
      try {
        return await fetchPaginatedUpTo(
          ({ limit, cursor }) =>
            aiRagAdminService.listAiUsageLogsPaginated({
              limit,
              cursor,
            }),
          cap
        );
      } catch (err) {
        const actor = getActiveActorContext();
        await errorService
          .capture(err, {
            userId: actor?.uid ?? null,
            routePath: actor?.routePath ?? '/genel-merkez/finans-merkezi',
            operation: 'hqCostPnlService.fetchAiUsageLogs',
          })
          .catch(() => undefined);
        return [];
      }
    };

    try {
      const [
        financialDoc,
        paymentItems,
        whatsappItems,
        smsItems,
        emailItems,
        pushItems,
        walletItems,
        aiItems,
      ] = await Promise.all([
        firestoreService
          .getById('system_settings', SYSTEM_SETTING_IDS.FINANCIAL)
          .catch(() => null),
        fetchCommChannel('payment'),
        fetchCommChannel('whatsapp'),
        fetchCommChannel('sms'),
        fetchCommChannel('email'),
        fetchCommChannel('push'),
        fetchWalletTransactions(),
        fetchAiUsageLogs(),
      ]);

      const rawFinConfig = (financialDoc?.config ?? {}) as Record<
        string,
        unknown
      >;
      const config = normalizeHqCostModelConfig(rawFinConfig.costModel);

      const commDedup = new Map<string, CommunicationLogDoc>();
      for (const item of [
        ...whatsappItems,
        ...smsItems,
        ...emailItems,
        ...pushItems,
      ]) {
        commDedup.set(item.id, item);
      }

      return {
        config,
        paymentLogs: paymentItems,
        commLogs: Array.from(commDedup.values()),
        walletTransactions: walletItems,
        aiLogs: aiItems,
        loadedAtIso: new Date().toISOString(),
      };
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? '/genel-merkez/finans-merkezi',
        operation: 'hqCostPnlService.loadDataset',
      });
    }
  }

  /**
   * Persists `costModel` inside locked `system_settings/financial.config`
   * without overwriting other financial settings (gateway, feature pricing, auto discounts).
   */
  async saveCostModelConfig(
    actorUid: string,
    nextCostModel: HqCostModelConfig
  ): Promise<HqCostModelConfig> {
    try {
      const normalized = normalizeHqCostModelConfig({
        ...nextCostModel,
        updatedAtIso: new Date().toISOString(),
      });
      assertNoSecretKeysInConfig(
        normalized,
        'system_settings.financial.config.costModel'
      );

      const existingDoc = await firestoreService
        .getById('system_settings', SYSTEM_SETTING_IDS.FINANCIAL)
        .catch(() => null);

      const baseConfig: Record<string, unknown> =
        (existingDoc?.config as Record<string, unknown> | undefined) ??
        (DEFAULT_SETTINGS_CONFIG.financial as unknown as Record<string, unknown>);

      const mergedConfig: Record<string, unknown> = {
        ...baseConfig,
        costModel: normalized,
      };

      assertNoSecretKeysInConfig(
        mergedConfig,
        'system_settings.financial.config'
      );

      await firestoreService.setWithId(
        'system_settings',
        SYSTEM_SETTING_IDS.FINANCIAL,
        {
          config: mergedConfig,
          updatedBy: actorUid,
        },
        { audit: false }
      );

      const diff = computeChangesDiff(
        { costModel: baseConfig.costModel ?? null },
        { costModel: normalized }
      );
      if (diff) {
        await auditService.record({
          actionType: AUDIT_ACTION_TYPES.SETTINGS_UPDATE,
          targetCollection: 'system_settings',
          targetDocId: SYSTEM_SETTING_IDS.FINANCIAL,
          performedBy: actorUid,
          changesDiff: diff,
        });
      }

      return normalized;
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actorUid || actor?.uid || null,
        routePath: actor?.routePath ?? '/genel-merkez/finans-merkezi',
        operation: 'hqCostPnlService.saveCostModelConfig',
      });
    }
  }
}

export const hqCostPnlService = new HqCostPnlService();
