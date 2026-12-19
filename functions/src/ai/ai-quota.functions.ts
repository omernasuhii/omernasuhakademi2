// FILE: functions/src/ai/ai-quota.functions.ts
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db } from '../infra/firebase-admin.js';
import {
  listUserAiQuotaPoolsSummary,
  type AiQuotaPoolSummaryItem,
  type AiQuotaPoolType,
} from './ai-quota.service.js';

const REGION = 'europe-west1';

export interface GetMyAiQuotaPoolsResponse {
  pools: AiQuotaPoolSummaryItem[];
  activePoolType: AiQuotaPoolType | null;
  totalQuota: number;
  totalUsed: number;
  totalRemaining: number;
}

/**
 * Callable (`europe-west1`) returning the authenticated user's accessible AI quota pools
 * in waterfall priority order (e.g. 1. Organization Sponsored -> 2. Coach Sponsored -> 3. Free Core).
 * Never exposes other users' records.
 */
export const getMyAiQuotaPools = onCall(
  { region: REGION },
  async (request): Promise<GetMyAiQuotaPoolsResponse> => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError(
        'unauthenticated',
        'AI kota havuzu bilgilerini görüntülemek için oturum açmalısınız.'
      );
    }

    const rawData = (request.data ?? {}) as Record<string, unknown>;
    const requestedOrgId =
      typeof rawData.orgId === 'string' && rawData.orgId.trim()
        ? rawData.orgId.trim()
        : null;

    const pools = await listUserAiQuotaPoolsSummary(db, uid, requestedOrgId);
    const activePool = pools.find((p) => p.isActivePriority) ?? pools[0] ?? null;

    let totalQuota = 0;
    let totalUsed = 0;
    let totalRemaining = 0;

    for (const pool of pools) {
      totalQuota += pool.quota;
      totalUsed += pool.used;
      totalRemaining += pool.remaining;
    }

    return {
      pools,
      activePoolType: activePool?.poolType ?? null,
      totalQuota,
      totalUsed,
      totalRemaining,
    };
  }
);
