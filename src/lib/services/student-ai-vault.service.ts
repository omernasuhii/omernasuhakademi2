// FILE: src/lib/services/student-ai-vault.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import type {
  AiChatDoc,
  AiChatMessageDoc,
  QuestionVaultDoc,
} from '@/lib/types/domains/ai-crm-media';
import type {
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type { PaginatedResult } from '@/lib/types/primitives';
import { firestoreService, type WhereClause } from './firestore.service';
import {
  callGetMyAiQuotaPools,
  type AiQuotaPoolType,
  type RagSourceReference,
  type StructuredPhotoSolution,
} from './functions-client.service';
import {
  QUESTION_VAULT_ALLOWED_MIMES,
  QUESTION_VAULT_MAX_BYTES,
  uploadMediaAsset,
  type UploadMediaAssetResult,
} from './media-upload.service';

export type VaultReviewStatus = 'needs_review' | 'practiced' | 'mastered';

export interface StudentAiQuotaPoolLine {
  poolType: AiQuotaPoolType;
  labelKey: string;
  priorityOrder: number;
  used: number;
  quota: number;
  remaining: number;
  isActivePriority: boolean;
}

export interface StudentAiQuotaSnapshot {
  aiQuestionUsed: number;
  aiQuestionQuota: number;
  remaining: number;
  usagePercent: number;
  isExhausted: boolean;
  planCode: string;
  hasActiveSubscription: boolean;
  activePoolType: AiQuotaPoolType | null;
  pools: StudentAiQuotaPoolLine[];
}

export interface ExamFlaggedVaultCandidate {
  examAnalysisId: string;
  examResultId: string;
  itemKey: string;
  questionNo: number | null;
  subjectId: string;
  topicId: string;
  errorReason: string;
  note: string;
}

export interface ParsedVaultSolution extends StructuredPhotoSolution {
  storagePath: string | null;
}

export interface StudentVaultListFilters {
  subjectId?: string;
  topicId?: string;
  reviewStatus?: 'all' | VaultReviewStatus;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface StudentCurriculumOptions {
  subjects: CurriculumSubjectDoc[];
  topics: CurriculumTopicDoc[];
  subjectNameMap: Record<string, string>;
  topicNameMap: Record<string, string>;
}

export function parseVaultSolution(
  aiSolutionText: string | null
): ParsedVaultSolution {
  const fallback: ParsedVaultSolution = {
    summary: '',
    detectedSubjectTopic: '',
    hint: '',
    stepByStepSolution: aiSolutionText ?? '',
    keyConcept: '',
    commonMistakeWarning: '',
    finalAnswer: '',
    storagePath: null,
  };

  if (!aiSolutionText || !aiSolutionText.trim()) {
    return fallback;
  }

  try {
    const parsed = JSON.parse(aiSolutionText) as Record<string, unknown>;
    const str = (key: string): string =>
      typeof parsed[key] === 'string' ? String(parsed[key]).trim() : '';

    return {
      summary: str('summary'),
      detectedSubjectTopic: str('detectedSubjectTopic'),
      hint: str('hint'),
      stepByStepSolution: str('stepByStepSolution') || aiSolutionText,
      keyConcept: str('keyConcept'),
      commonMistakeWarning: str('commonMistakeWarning'),
      finalAnswer: str('finalAnswer'),
      storagePath:
        typeof parsed.storagePath === 'string' ? parsed.storagePath : null,
    };
  } catch {
    return fallback;
  }
}

export function extractMessageRagSources(
  message: AiChatMessageDoc
): { providerMode: 'live' | 'emulator_stub'; ragSources: RagSourceReference[] } {
  const firstTool = message.toolCallsSummary?.[0];
  if (!firstTool?.summaryText) {
    return { providerMode: 'live', ragSources: [] };
  }
  try {
    const parsed = JSON.parse(firstTool.summaryText) as Record<string, unknown>;
    const providerMode =
      parsed.providerMode === 'emulator_stub' ? 'emulator_stub' : 'live';
    const rawSources = Array.isArray(parsed.ragSources)
      ? (parsed.ragSources as RagSourceReference[])
      : [];
    return { providerMode, ragSources: rawSources };
  } catch {
    return { providerMode: 'live', ragSources: [] };
  }
}

function poolTypeToLabelKey(poolType: AiQuotaPoolType): string {
  switch (poolType) {
    case 'organization_sponsored':
      return 'aiQuotaPools.pool_organization_sponsored';
    case 'coach_sponsored':
      return 'aiQuotaPools.pool_coach_sponsored';
    case 'coach_own':
      return 'aiQuotaPools.pool_coach_own';
    case 'student_free_core':
    default:
      return 'aiQuotaPools.pool_student_free_core';
  }
}

export const studentAiVaultService = {
  async getStudentAiQuotaSnapshot(
    uid: string
  ): Promise<StudentAiQuotaSnapshot> {
    // 1. Try server-authoritative callable (`getMyAiQuotaPools`) first
    try {
      const serverPools = await callGetMyAiQuotaPools();
      if (serverPools.pools.length > 0) {
        const mappedPools: StudentAiQuotaPoolLine[] = serverPools.pools.map(
          (p) => ({
            poolType: p.poolType,
            labelKey: poolTypeToLabelKey(p.poolType),
            priorityOrder: p.priorityOrder,
            used: p.used,
            quota: p.quota,
            remaining: p.remaining,
            isActivePriority: p.isActivePriority,
          })
        );
        const activePool =
          serverPools.pools.find((p) => p.isActivePriority) ??
          serverPools.pools[0];
        const totalQuota = serverPools.totalQuota;
        const totalUsed = serverPools.totalUsed;
        const totalRemaining = serverPools.totalRemaining;
        const usagePercent =
          totalQuota > 0
            ? Math.min(100, Math.round((totalUsed / totalQuota) * 100))
            : 100;

        return {
          aiQuestionUsed: totalUsed,
          aiQuestionQuota: totalQuota,
          remaining: totalRemaining,
          usagePercent,
          isExhausted: totalRemaining <= 0,
          planCode: String(activePool?.planCode ?? 'free_student'),
          hasActiveSubscription: true,
          activePoolType: serverPools.activePoolType,
          pools: mappedPools,
        };
      }
    } catch {
      // Safe fallback to client-side subscriptions waterfall when offline or emulator callable unavailable
    }

    // 2. Client-side waterfall fallback (1. Course Org -> 2. Coach Org -> 3. Student Free Entitlement)
    const [userDoc, userSubsPage] = await Promise.all([
      firestoreService.getById('users', uid).catch(() => null),
      firestoreService
        .getPaginated('subscriptions', {
          where: [
            { field: 'userId', op: '==', value: uid },
            { field: 'status', op: '==', value: 'active' },
          ],
          limit: 5,
        })
        .catch(() => ({ items: [] })),
    ]);

    const rawPools: Array<{
      poolType: AiQuotaPoolType;
      used: number;
      quota: number;
      planCode: string;
    }> = [];

    const orgIdCandidate =
      userDoc?.activeCourseOrgId || userDoc?.defaultOrgId || null;
    if (orgIdCandidate) {
      const orgSubs = await firestoreService
        .getPaginated('subscriptions', {
          where: [
            { field: 'orgId', op: '==', value: orgIdCandidate },
            { field: 'status', op: '==', value: 'active' },
          ],
          limit: 3,
        })
        .catch(() => ({ items: [] }));
      const orgSub = orgSubs.items[0] ?? null;
      if (orgSub && (orgSub.aiQuestionQuota ?? 0) > 0) {
        rawPools.push({
          poolType: 'organization_sponsored',
          used: Math.max(0, orgSub.aiQuestionUsed ?? 0),
          quota: Math.max(0, orgSub.aiQuestionQuota ?? 0),
          planCode: String(orgSub.planCode ?? 'institution'),
        });
      }
    }

    if (
      userDoc?.activeCoachOrgId &&
      userDoc.activeCoachOrgId !== orgIdCandidate
    ) {
      const coachOrgSubs = await firestoreService
        .getPaginated('subscriptions', {
          where: [
            { field: 'orgId', op: '==', value: userDoc.activeCoachOrgId },
            { field: 'status', op: '==', value: 'active' },
          ],
          limit: 3,
        })
        .catch(() => ({ items: [] }));
      const coachOrgSub = coachOrgSubs.items[0] ?? null;
      if (coachOrgSub && (coachOrgSub.aiQuestionQuota ?? 0) > 0) {
        rawPools.push({
          poolType: 'coach_sponsored',
          used: Math.max(0, coachOrgSub.aiQuestionUsed ?? 0),
          quota: Math.max(0, coachOrgSub.aiQuestionQuota ?? 0),
          planCode: String(coachOrgSub.planCode ?? 'tutor_25'),
        });
      }
    }

    const activeSub = userSubsPage.items[0] ?? null;
    if (activeSub) {
      rawPools.push({
        poolType: 'student_free_core',
        used: Math.max(0, activeSub.aiQuestionUsed ?? 0),
        quota: Math.max(0, activeSub.aiQuestionQuota ?? 0),
        planCode: String(activeSub.planCode ?? 'free_student'),
      });
    }

    if (rawPools.length === 0) {
      return {
        aiQuestionUsed: 0,
        aiQuestionQuota: 0,
        remaining: 0,
        usagePercent: 100,
        isExhausted: true,
        planCode: 'none',
        hasActiveSubscription: false,
        activePoolType: null,
        pools: [],
      };
    }

    let markedActive = false;
    let totalQuota = 0;
    let totalUsed = 0;
    let totalRemaining = 0;
    let activePoolType: AiQuotaPoolType | null = null;
    let activePlanCode = rawPools[0]?.planCode ?? 'free_student';

    const pools: StudentAiQuotaPoolLine[] = rawPools.map((rp, idx) => {
      const remaining = Math.max(0, rp.quota - rp.used);
      const isActivePriority = !markedActive && remaining > 0;
      if (isActivePriority) {
        markedActive = true;
        activePoolType = rp.poolType;
        activePlanCode = rp.planCode;
      }
      totalQuota += rp.quota;
      totalUsed += rp.used;
      totalRemaining += remaining;

      return {
        poolType: rp.poolType,
        labelKey: poolTypeToLabelKey(rp.poolType),
        priorityOrder: idx + 1,
        used: rp.used,
        quota: rp.quota,
        remaining,
        isActivePriority,
      };
    });

    const usagePercent =
      totalQuota > 0
        ? Math.min(100, Math.round((totalUsed / totalQuota) * 100))
        : 100;

    return {
      aiQuestionUsed: totalUsed,
      aiQuestionQuota: totalQuota,
      remaining: totalRemaining,
      usagePercent,
      isExhausted: totalRemaining <= 0,
      planCode: activePlanCode,
      hasActiveSubscription: true,
      activePoolType,
      pools,
    };
  },

  async listStudentAiSessionsPaginated(
    uid: string,
    cursor?: QueryDocumentSnapshot<DocumentData> | null,
    limit = 20
  ): Promise<PaginatedResult<AiChatDoc, QueryDocumentSnapshot<DocumentData>>> {
    return firestoreService.getPaginated('ai_chats', {
      where: [{ field: 'userId', op: '==', value: uid }],
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit,
      cursor: cursor ?? null,
    });
  },

  async listAiSessionMessages(
    sessionId: string,
    limit = 50
  ): Promise<AiChatMessageDoc[]> {
    const page = await firestoreService.getSubcollectionPaginated(
      'ai_chats__messages',
      sessionId,
      {
        orderBy: [{ field: 'createdAt', direction: 'asc' }],
        limit,
      }
    );
    return page.items;
  },

  async uploadQuestionPhotoForVault(
    uid: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<UploadMediaAssetResult> {
    return uploadMediaAsset({
      file,
      folder: 'question_vault',
      storagePrefix: `question_vault/${uid}`,
      allowedMimeTypes: QUESTION_VAULT_ALLOWED_MIMES,
      maxSizeBytes: QUESTION_VAULT_MAX_BYTES,
      orgId: null,
      onProgress,
    });
  },

  async listQuestionVaultPaginated(
    uid: string,
    filters: StudentVaultListFilters = {}
  ): Promise<
    PaginatedResult<QuestionVaultDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [
      { field: 'studentId', op: '==', value: uid },
    ];

    if (filters.subjectId && filters.subjectId !== 'all') {
      whereClauses.push({
        field: 'subjectId',
        op: '==',
        value: filters.subjectId,
      });
    }

    if (filters.reviewStatus && filters.reviewStatus !== 'all') {
      whereClauses.push({
        field: 'status',
        op: '==',
        value: filters.reviewStatus,
      });
    }

    const page = await firestoreService.getPaginated('question_vault', {
      where: whereClauses,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: filters.limit ?? 20,
      cursor: filters.cursor ?? null,
    });

    const queryText = (filters.search ?? '').trim().toLocaleLowerCase('tr-TR');
    const filteredItems = page.items.filter((item) => {
      if (item.status === 'archived') {
        return false;
      }
      if (
        filters.topicId &&
        filters.topicId !== 'all' &&
        item.topicId !== filters.topicId
      ) {
        return false;
      }
      if (queryText) {
        const haystack = `${item.questionText ?? ''} ${item.aiSolutionText ?? ''}`.toLocaleLowerCase(
          'tr-TR'
        );
        return haystack.includes(queryText);
      }
      return true;
    });

    return {
      ...page,
      items: filteredItems,
    };
  },

  async listExamFlaggedVaultCandidates(
    uid: string,
    limit = 20
  ): Promise<ExamFlaggedVaultCandidate[]> {
    const page = await firestoreService.getPaginated('exam_analyses', {
      where: [{ field: 'studentId', op: '==', value: uid }],
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit: Math.min(20, limit),
    });

    const candidates: ExamFlaggedVaultCandidate[] = [];
    for (const analysis of page.items) {
      const errorItems = analysis.errorItems ?? {};
      for (const [itemKey, item] of Object.entries(errorItems)) {
        const rawRecord = item as unknown as Record<string, unknown>;
        const isFlagged =
          Boolean(item.questionVaultId) ||
          rawRecord.addedToQuestionVault === true;
        if (!isFlagged) continue;

        candidates.push({
          examAnalysisId: analysis.id,
          examResultId: analysis.examResultId,
          itemKey,
          questionNo: typeof item.questionNo === 'number' ? item.questionNo : null,
          subjectId: item.subjectId,
          topicId: item.topicId,
          errorReason: item.errorReason,
          note: item.note ?? '',
        });
        if (candidates.length >= limit) {
          return candidates;
        }
      }
    }
    return candidates;
  },

  async listActiveSubjectsAndTopics(): Promise<StudentCurriculumOptions> {
    const [subjectsPage, topicsPage] = await Promise.all([
      firestoreService.getPaginated('curriculum_subjects', {
        where: [{ field: 'isActive', op: '==', value: true }],
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 50,
      }),
      firestoreService.getPaginated('curriculum_topics', {
        where: [{ field: 'isActive', op: '==', value: true }],
        limit: 100,
      }),
    ]);

    const subjectNameMap: Record<string, string> = {};
    for (const subject of subjectsPage.items) {
      subjectNameMap[subject.id] = subject.name;
    }

    const topicNameMap: Record<string, string> = {};
    for (const topic of topicsPage.items) {
      topicNameMap[topic.id] = topic.name;
    }

    return {
      subjects: subjectsPage.items,
      topics: topicsPage.items,
      subjectNameMap,
      topicNameMap,
    };
  },

  async updateVaultItemReview(
    itemId: string,
    patch: {
      reviewStatus: VaultReviewStatus;
      studentNote?: string;
    }
  ): Promise<void> {
    const updatePayload: { status: string; questionText?: string } = {
      status: patch.reviewStatus,
    };
    if (patch.studentNote !== undefined) {
      updatePayload.questionText = patch.studentNote.trim().slice(0, 600);
    }

    await firestoreService.update('question_vault', itemId, updatePayload, {
      audit: true,
    });
  },

  async removeVaultItemSafe(itemId: string): Promise<void> {
    // `question_vault` şemada `isDeleted` içermediği için fiziksel delete yerine güvenli arşiv (`archived`) uygulanır.
    await firestoreService.update(
      'question_vault',
      itemId,
      { status: 'archived' },
      { audit: true }
    );
  },
};
