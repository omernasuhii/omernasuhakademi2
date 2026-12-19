// FILE: functions/src/ai/ai-quota.service.ts
import { HttpsError } from 'firebase-functions/v2/https';
import {
  FieldValue,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import type { GeminiModelName, GeminiProviderMode } from './gemini-client.js';
import { sanitizeForRagAndPrompt } from './pii-rag-sanitizer.js';

export const AI_USAGE_LEDGER_CHAT_ID = 'ai_usage_ledger_global';

export type AiQuotaPoolType =
  | 'organization_sponsored'
  | 'coach_sponsored'
  | 'student_free_core'
  | 'coach_own';

export interface AiQuotaPoolSummaryItem {
  subscriptionDocId: string;
  poolType: AiQuotaPoolType;
  priorityOrder: number;
  orgId: string | null;
  planCode: string;
  quota: number;
  used: number;
  remaining: number;
  isActivePriority: boolean;
}

export interface CheckedQuotaPoolDiagnostic {
  subscriptionDocId: string;
  poolType: AiQuotaPoolType;
  orgId: string | null;
  used: number;
  quota: number;
  remaining: number;
}

export interface ReserveAiQuotaInput {
  userId: string;
  orgId?: string | null;
  featureKey: string;
  units?: number;
  allowSuperAdminBypass?: boolean;
}

export interface AiQuotaReservation {
  subscriptionId: string | null;
  subscriptionDocId: string | null;
  poolType: AiQuotaPoolType | null;
  orgId: string | null;
  unitsReserved: number;
  units: number;
  remainingQuota: number | null;
  remainingAfter: number | null;
  bypassed: boolean;
  checkedPools?: CheckedQuotaPoolDiagnostic[];
}

export interface RecordAiUsageLogInput {
  userId: string;
  orgId?: string | null;
  poolType?: AiQuotaPoolType | null;
  subscriptionDocId?: string | null;
  featureKey: string;
  modelUsed: GeminiModelName;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  status: 'success' | 'error';
  providerMode: GeminiProviderMode;
  summaryText?: string | null;
  errorCode?: string | null;
}

interface InternalCandidatePool extends AiQuotaPoolSummaryItem {
  ref: DocumentReference;
}

export function isSubscriptionExpired(rawEndsAt: unknown): boolean {
  if (rawEndsAt instanceof Timestamp) {
    return rawEndsAt.toMillis() < Date.now();
  }
  return false;
}

/**
 * Pure waterfall selection engine: picks the first candidate pool in priority order
 * that has `used + units <= quota`. Used both by Firestore transactions and unit tests.
 */
export function selectWaterfallQuotaPool<
  T extends {
    subscriptionDocId: string;
    poolType: AiQuotaPoolType;
    priorityOrder: number;
    orgId: string | null;
    quota: number;
    used: number;
  },
>(
  candidates: readonly T[],
  units: number
): {
  winner: T | null;
  checkedPools: CheckedQuotaPoolDiagnostic[];
} {
  const safeUnits = Math.max(1, Math.round(units));
  const sorted = [...candidates].sort(
    (a, b) => a.priorityOrder - b.priorityOrder
  );

  const checkedPools: CheckedQuotaPoolDiagnostic[] = [];
  let winner: T | null = null;

  for (const pool of sorted) {
    const quota = Math.max(0, pool.quota);
    const used = Math.max(0, pool.used);
    const remaining = Math.max(0, quota - used);
    checkedPools.push({
      subscriptionDocId: pool.subscriptionDocId,
      poolType: pool.poolType,
      orgId: pool.orgId,
      used,
      quota,
      remaining,
    });

    if (!winner && used + safeUnits <= quota) {
      winner = pool;
    }
  }

  return { winner, checkedPools };
}

async function getDocInContext(
  ref: DocumentReference,
  tx?: Transaction
): Promise<DocumentSnapshot> {
  return tx ? tx.get(ref) : ref.get();
}

async function findActiveOrgSubscription(
  db: Firestore,
  orgId: string,
  tx?: Transaction
): Promise<{
  docSnap: DocumentSnapshot;
  quota: number;
  used: number;
  planCode: string;
} | null> {
  const cleanOrgId = orgId.trim();
  if (!cleanOrgId) return null;

  const orgRef = db.collection('organizations').doc(cleanOrgId);
  const orgSnap = await getDocInContext(orgRef, tx);
  if (orgSnap.exists) {
    const orgData = orgSnap.data() ?? {};
    if (orgData.isDeleted === true || orgData.status === 'suspended') {
      return null;
    }
    const enabledModules = orgData.enabledModules as
      | Record<string, unknown>
      | undefined;
    if (enabledModules && enabledModules.aiSolver === false) {
      return null;
    }
  }

  const q = db
    .collection('subscriptions')
    .where('orgId', '==', cleanOrgId)
    .where('status', '==', 'active')
    .limit(5);

  const snap = tx ? await tx.get(q) : await q.get();
  for (const docSnap of snap.docs) {
    const d = docSnap.data();
    if (isSubscriptionExpired(d.endsAt)) continue;
    const quota =
      typeof d.aiQuestionQuota === 'number' && d.aiQuestionQuota >= 0
        ? d.aiQuestionQuota
        : 0;
    const used =
      typeof d.aiQuestionUsed === 'number' && d.aiQuestionUsed >= 0
        ? d.aiQuestionUsed
        : 0;
    if (quota > 0) {
      return {
        docSnap,
        quota,
        used,
        planCode: typeof d.planCode === 'string' ? d.planCode : 'institution',
      };
    }
  }
  return null;
}

async function findActiveUserSubscription(
  db: Firestore,
  userId: string,
  preferredSubscriberType: string | null,
  tx?: Transaction
): Promise<{
  docSnap: DocumentSnapshot;
  quota: number;
  used: number;
  planCode: string;
} | null> {
  const cleanUserId = userId.trim();
  if (!cleanUserId) return null;

  const q = db
    .collection('subscriptions')
    .where('userId', '==', cleanUserId)
    .where('status', '==', 'active')
    .limit(5);

  const snap = tx ? await tx.get(q) : await q.get();
  const validDocs = snap.docs.filter(
    (docSnap) => !isSubscriptionExpired(docSnap.data().endsAt)
  );
  if (validDocs.length === 0) return null;

  const chosen =
    (preferredSubscriberType
      ? validDocs.find(
          (d) => d.data().subscriberType === preferredSubscriberType
        )
      : null) ?? validDocs[0];

  if (!chosen) return null;
  const data = chosen.data();
  const quota =
    typeof data.aiQuestionQuota === 'number' && data.aiQuestionQuota >= 0
      ? data.aiQuestionQuota
      : 0;
  const used =
    typeof data.aiQuestionUsed === 'number' && data.aiQuestionUsed >= 0
      ? data.aiQuestionUsed
      : 0;

  return {
    docSnap: chosen,
    quota,
    used,
    planCode:
      typeof data.planCode === 'string' ? data.planCode : 'free_student',
  };
}

/**
 * Resolves the ordered waterfall of AI quota pools for a student or coach.
 * Priority for Students:
 *   1. Active Course / Institution Sponsored Pool (`organization_sponsored`)
 *   2. Active Coach Sponsored Pool (`coach_sponsored` — org or independent coach)
 *   3. Student's Own Free Core Entitlement (`student_free_core`)
 * Priority for Coaches:
 *   1. Active Organization Pool (`organization_sponsored`) when in institutional context
 *   2. Coach's Own Subscription Pool (`coach_own`)
 */
export async function resolveCandidateQuotaPools(
  db: Firestore,
  params: {
    userId: string;
    orgId?: string | null;
    featureKey?: string;
    tx?: Transaction;
  }
): Promise<InternalCandidatePool[]> {
  const cleanUserId = params.userId.trim();
  if (!cleanUserId) return [];

  const userRef = db.collection('users').doc(cleanUserId);
  const userSnap = await getDocInContext(userRef, params.tx);
  const userData = userSnap.exists ? (userSnap.data() ?? {}) : {};

  const activeRoleContext = userData.activeRoleContext as
    | { roleId?: string; panelKey?: string; orgId?: string | null }
    | undefined;

  const isCoachCall =
    params.featureKey === 'coach_copilot' ||
    activeRoleContext?.roleId === 'coach' ||
    activeRoleContext?.panelKey === 'coach';

  const candidates: InternalCandidatePool[] = [];
  const seenDocIds = new Set<string>();

  const pushCandidate = (
    docSnap: DocumentSnapshot,
    poolType: AiQuotaPoolType,
    orgId: string | null,
    planCode: string,
    quota: number,
    used: number
  ) => {
    if (seenDocIds.has(docSnap.id)) return;
    seenDocIds.add(docSnap.id);
    const remaining = Math.max(0, quota - used);
    candidates.push({
      subscriptionDocId: docSnap.id,
      poolType,
      priorityOrder: candidates.length + 1,
      orgId,
      planCode,
      quota,
      used,
      remaining,
      isActivePriority: false,
      ref: docSnap.ref,
    });
  };

  if (isCoachCall) {
    const targetOrgId =
      (typeof params.orgId === 'string' && params.orgId.trim()) ||
      (typeof activeRoleContext?.orgId === 'string' &&
        activeRoleContext.orgId.trim()) ||
      null;

    if (targetOrgId) {
      const orgPool = await findActiveOrgSubscription(
        db,
        targetOrgId,
        params.tx
      );
      if (orgPool) {
        pushCandidate(
          orgPool.docSnap,
          'organization_sponsored',
          targetOrgId,
          orgPool.planCode,
          orgPool.quota,
          orgPool.used
        );
      }
    }

    const coachOwnPool = await findActiveUserSubscription(
      db,
      cleanUserId,
      null,
      params.tx
    );
    if (coachOwnPool) {
      pushCandidate(
        coachOwnPool.docSnap,
        'coach_own',
        null,
        coachOwnPool.planCode,
        coachOwnPool.quota,
        coachOwnPool.used
      );
    }
  } else {
    // STUDENT CALL WATERFALL:
    // 1. Priority: Active Course / Institution Sponsored Pool
    const courseOrgId =
      (typeof userData.activeCourseOrgId === 'string' &&
        userData.activeCourseOrgId.trim()) ||
      (typeof params.orgId === 'string' && params.orgId.trim()) ||
      (typeof userData.defaultOrgId === 'string' &&
        userData.defaultOrgId.trim()) ||
      null;

    if (courseOrgId) {
      const orgPool = await findActiveOrgSubscription(
        db,
        courseOrgId,
        params.tx
      );
      if (orgPool) {
        pushCandidate(
          orgPool.docSnap,
          'organization_sponsored',
          courseOrgId,
          orgPool.planCode,
          orgPool.quota,
          orgPool.used
        );
      }
    }

    // 2. Priority: Active Coach Sponsored Pool
    let activeCoachId =
      typeof userData.activeCoachId === 'string'
        ? userData.activeCoachId.trim()
        : '';
    let activeCoachOrgId =
      typeof userData.activeCoachOrgId === 'string'
        ? userData.activeCoachOrgId.trim()
        : '';
    const activeCoachLinkId =
      typeof userData.activeCoachLinkId === 'string'
        ? userData.activeCoachLinkId.trim()
        : '';

    if (activeCoachLinkId) {
      const linkRef = db
        .collection('student_provider_links')
        .doc(activeCoachLinkId);
      const linkSnap = await getDocInContext(linkRef, params.tx);
      if (linkSnap.exists) {
        const linkData = linkSnap.data() ?? {};
        if (linkData.accessStatus === 'active') {
          if (typeof linkData.providerId === 'string') {
            activeCoachId = linkData.providerId.trim();
          }
          if (typeof linkData.orgId === 'string') {
            activeCoachOrgId = linkData.orgId.trim();
          }
        } else {
          activeCoachId = '';
          activeCoachOrgId = '';
        }
      }
    }

    if (activeCoachOrgId && activeCoachOrgId !== courseOrgId) {
      const coachOrgPool = await findActiveOrgSubscription(
        db,
        activeCoachOrgId,
        params.tx
      );
      if (coachOrgPool) {
        pushCandidate(
          coachOrgPool.docSnap,
          'coach_sponsored',
          activeCoachOrgId,
          coachOrgPool.planCode,
          coachOrgPool.quota,
          coachOrgPool.used
        );
      }
    } else if (activeCoachId) {
      const coachPool = await findActiveUserSubscription(
        db,
        activeCoachId,
        null,
        params.tx
      );
      if (coachPool && coachPool.quota > 0) {
        pushCandidate(
          coachPool.docSnap,
          'coach_sponsored',
          null,
          coachPool.planCode,
          coachPool.quota,
          coachPool.used
        );
      }
    }

    // 3. Priority: Student's Own Free Core AI Quota
    const studentFreePool = await findActiveUserSubscription(
      db,
      cleanUserId,
      'student_entitlement',
      params.tx
    );
    if (studentFreePool) {
      pushCandidate(
        studentFreePool.docSnap,
        'student_free_core',
        null,
        studentFreePool.planCode,
        studentFreePool.quota,
        studentFreePool.used
      );
    }
  }

  let markedActive = false;
  for (const item of candidates) {
    if (!markedActive && item.remaining > 0) {
      item.isActivePriority = true;
      markedActive = true;
    }
  }

  return candidates;
}

/**
 * Public read-only helper returning the caller's accessible AI quota pools
 * in waterfall priority order without leaking any other user's personal records.
 */
export async function listUserAiQuotaPoolsSummary(
  db: Firestore,
  userId: string,
  orgId?: string | null
): Promise<AiQuotaPoolSummaryItem[]> {
  const raw = await resolveCandidateQuotaPools(db, {
    userId,
    orgId,
  });

  return raw.map((item) => ({
    subscriptionDocId: item.subscriptionDocId,
    poolType: item.poolType,
    priorityOrder: item.priorityOrder,
    orgId: item.orgId,
    planCode: item.planCode,
    quota: item.quota,
    used: item.used,
    remaining: item.remaining,
    isActivePriority: item.isActivePriority,
  }));
}

/**
 * Atomically resolves candidate quota pools in waterfall order and increments
 * `subscriptions.aiQuestionUsed` on the first pool with sufficient remaining quota.
 */
export async function reserveAndConsumeAiQuota(
  db: Firestore,
  input: ReserveAiQuotaInput
): Promise<AiQuotaReservation> {
  const units = Math.max(1, Math.min(25, Math.round(input.units ?? 1)));
  const cleanUserId = input.userId.trim();

  if (!cleanUserId) {
    throw new HttpsError(
      'unauthenticated',
      'Kota kontrolü için geçerli bir kullanıcı oturumu zorunludur.'
    );
  }

  return db.runTransaction(async (tx) => {
    const candidates = await resolveCandidateQuotaPools(db, {
      userId: cleanUserId,
      orgId: input.orgId,
      featureKey: input.featureKey,
      tx,
    });

    if (candidates.length === 0) {
      if (input.allowSuperAdminBypass) {
        return {
          subscriptionId: null,
          subscriptionDocId: null,
          poolType: null,
          orgId: input.orgId ?? null,
          unitsReserved: 0,
          units: 0,
          remainingQuota: null,
          remainingAfter: null,
          bypassed: true,
          checkedPools: [],
        };
      }
      throw new HttpsError(
        'resource-exhausted',
        'AI_QUOTA_EXCEEDED: Aktif bir yapay zeka abonelik kotanız bulunmamaktadır.',
        { checkedPools: [] }
      );
    }

    const { winner, checkedPools } = selectWaterfallQuotaPool(
      candidates,
      units
    );

    if (!winner) {
      if (input.allowSuperAdminBypass) {
        return {
          subscriptionId: null,
          subscriptionDocId: null,
          poolType: null,
          orgId: input.orgId ?? null,
          unitsReserved: 0,
          units: 0,
          remainingQuota: null,
          remainingAfter: null,
          bypassed: true,
          checkedPools,
        };
      }

      const summary = checkedPools
        .map((p) => `${p.poolType}:${p.used}/${p.quota}`)
        .join(', ');
      throw new HttpsError(
        'resource-exhausted',
        `AI_QUOTA_EXCEEDED: Yapay zeka soru/analiz kotanız dolmuştur (${summary}).`,
        { checkedPools }
      );
    }

    tx.update(winner.ref, {
      aiQuestionUsed: FieldValue.increment(units),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const remainingAfter = Math.max(0, winner.quota - (winner.used + units));

    return {
      subscriptionId: winner.subscriptionDocId,
      subscriptionDocId: winner.subscriptionDocId,
      poolType: winner.poolType,
      orgId: winner.orgId ?? input.orgId ?? null,
      unitsReserved: units,
      units,
      remainingQuota: remainingAfter,
      remainingAfter,
      bypassed: false,
      checkedPools,
    };
  });
}

/**
 * Refunds previously reserved AI quota atomically to the exact `subscriptionDocId`
 * pool if the downstream Gemini invocation fails.
 */
export async function refundAiQuotaOnFailure(
  db: Firestore,
  reservation: AiQuotaReservation | null | undefined
): Promise<void> {
  const targetSubId =
    reservation?.subscriptionDocId ?? reservation?.subscriptionId ?? null;
  const unitsToRefund =
    reservation?.units ?? reservation?.unitsReserved ?? 0;

  if (!reservation || reservation.bypassed || !targetSubId) {
    return;
  }
  if (unitsToRefund <= 0) {
    return;
  }

  const subRef = db.collection('subscriptions').doc(targetSubId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(subRef);
    if (!snap.exists) {
      return;
    }
    const used =
      typeof snap.data()?.aiQuestionUsed === 'number'
        ? snap.data()?.aiQuestionUsed
        : 0;
    const nextUsed = Math.max(0, used - unitsToRefund);
    tx.update(subRef, {
      aiQuestionUsed: nextUsed,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/**
 * Persists AI call telemetry strictly inside locked schema collections:
 * `ai_chats/ai_usage_ledger_global` + `ai_chats/ai_usage_ledger_global/messages`.
 * Zero invented collections or schema fields.
 */
export async function recordAiUsageLog(
  db: Firestore,
  entry: RecordAiUsageLogInput
): Promise<string> {
  const chatRef = db.collection('ai_chats').doc(AI_USAGE_LEDGER_CHAT_ID);
  const messageRef = chatRef.collection('messages').doc();

  const metaJson = JSON.stringify({
    latencyMs: Math.max(0, Math.round(entry.latencyMs)),
    providerMode: entry.providerMode,
    userId: entry.userId,
    orgId: entry.orgId ?? null,
    poolType: entry.poolType ?? null,
    subscriptionDocId: entry.subscriptionDocId ?? null,
    errorCode: entry.errorCode ?? null,
  });

  const cleanContent = entry.summaryText
    ? sanitizeForRagAndPrompt(entry.summaryText).slice(0, 320)
    : `${entry.featureKey} (${entry.modelUsed}) — ${entry.status}`;

  const batch = db.batch();
  batch.set(
    chatRef,
    {
      id: AI_USAGE_LEDGER_CHAT_ID,
      orgId: null,
      userId: 'system_ai_ledger',
      userRoleId: 'super_admin',
      targetStudentId: null,
      assistantType: 'admin_assistant',
      title: 'Sistem AI Kullanım & Token Defteri',
      messageCount: FieldValue.increment(1),
      lastCoachViewedCount: 0,
      lastMessageAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  batch.set(messageRef, {
    id: messageRef.id,
    chatId: AI_USAGE_LEDGER_CHAT_ID,
    senderRole: 'assistant',
    content: cleanContent,
    retrievedChunkIds: [],
    toolCallsSummary: [
      {
        name: entry.featureKey,
        status: entry.status,
        summaryText: metaJson,
      },
    ],
    tokenUsage: {
      promptTokens: Math.max(0, Math.round(entry.promptTokens)),
      completionTokens: Math.max(0, Math.round(entry.completionTokens)),
      totalTokens: Math.max(0, Math.round(entry.totalTokens)),
      model: entry.modelUsed,
    },
    isError: entry.status === 'error',
    createdAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();
  return messageRef.id;
}
