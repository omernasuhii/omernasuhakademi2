"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getMyAiQuotaPools = void 0;
// FILE: functions/src/ai/ai-quota.functions.ts
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const ai_quota_service_js_1 = require("./ai-quota.service.js");
const REGION = 'europe-west1';
/**
 * Callable (`europe-west1`) returning the authenticated user's accessible AI quota pools
 * in waterfall priority order (e.g. 1. Organization Sponsored -> 2. Coach Sponsored -> 3. Free Core).
 * Never exposes other users' records.
 */
exports.getMyAiQuotaPools = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'AI kota havuzu bilgilerini görüntülemek için oturum açmalısınız.');
    }
    const rawData = (request.data ?? {});
    const requestedOrgId = typeof rawData.orgId === 'string' && rawData.orgId.trim()
        ? rawData.orgId.trim()
        : null;
    const pools = await (0, ai_quota_service_js_1.listUserAiQuotaPoolsSummary)(firebase_admin_js_1.db, uid, requestedOrgId);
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
});
//# sourceMappingURL=ai-quota.functions.js.map