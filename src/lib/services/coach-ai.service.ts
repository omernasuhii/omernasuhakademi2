// FILE: src/lib/services/coach-ai.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AUDIT_ACTION_TYPES,
  PROVIDER_ROLES,
} from '@/lib/types/constants';
import type { DailyProgramTask } from '@/lib/types/domains/academic';
import type {
  AiChatDoc,
  AiChatMessageDoc,
  QuestionVaultDoc,
} from '@/lib/types/domains/ai-crm-media';
import type { PaginatedResult } from '@/lib/types/primitives';
import { taxonomyStore } from '@/lib/stores/taxonomyStore';
import { buildDailyProgramId } from '@/lib/utils/ids';
import { resolveTaskTypeMeta } from '@/lib/utils/taxonomy-resolver';
import { auditService } from './audit.service';
import {
  getWeekDateKeys,
  saveCoachDraftDay,
} from './daily-program.service';
import {
  firestoreService,
  type WhereClause,
} from './firestore.service';
import type {
  CoachCopilotMode,
  CoachCopilotStructuredProposal,
  CopilotMetricType,
  ProposedDraftTaskItem,
} from './functions-client.service';
import type { VaultReviewStatus } from './student-ai-vault.service';

export interface CoachAiQuotaSnapshot {
  subscriptionId: string | null;
  planCode: string;
  aiQuestionQuota: number;
  aiQuestionUsed: number;
  remainingQuota: number;
}

export interface StudentVaultCoachFilters {
  subjectId?: string;
  reviewStatus?: VaultReviewStatus | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface StudentAiFrictionSummary {
  totalAiSessions: number;
  totalAiMessages: number;
  totalVaultItems: number;
  needsReviewCount: number;
  topStruggleSubjectId: string | null;
  topStruggleTopicId: string | null;
  topStruggleLabel: string;
}

function mapMetricTypeToTaskType(metricType: CopilotMetricType | string): {
  type: string;
  taskTypeCode: string;
  inputMode: 'numeric' | 'boolean';
  unitLabel: string;
} {
  const { taxonomy } = taxonomyStore.getState();
  const meta = resolveTaskTypeMeta(taxonomy.taskTypes, metricType);
  return {
    type: meta.label,
    taskTypeCode: meta.code,
    inputMode: meta.inputMode,
    unitLabel: meta.unitLabel,
  };
}

export function extractCopilotProposalFromMessage(
  msg: AiChatMessageDoc
): CoachCopilotStructuredProposal {
  const summaries = msg.toolCallsSummary ?? [];
  for (const item of summaries) {
    if (!item.name.startsWith('copilot_proposal:') || !item.summaryText) {
      continue;
    }
    try {
      const parsed = JSON.parse(item.summaryText) as Record<string, unknown>;
      if (
        parsed.kind === 'weekly_plan_draft' &&
        Array.isArray(parsed.proposedDraftTasks)
      ) {
        return parsed as unknown as CoachCopilotStructuredProposal;
      }
      if (
        parsed.kind === 'report_comment_draft' &&
        typeof parsed.proposedGeneralComment === 'string'
      ) {
        return parsed as unknown as CoachCopilotStructuredProposal;
      }
      if (
        parsed.kind === 'risk_intervention' &&
        typeof parsed.riskSummary === 'string'
      ) {
        return parsed as unknown as CoachCopilotStructuredProposal;
      }
    } catch {
      // Ignore malformed legacy tool summary
    }
  }
  return null;
}

export function extractCopilotModeFromMessage(
  msg: AiChatMessageDoc
): CoachCopilotMode | null {
  const summaries = msg.toolCallsSummary ?? [];
  for (const item of summaries) {
    if (item.name.startsWith('copilot_mode:')) {
      const mode = item.name.replace('copilot_mode:', '') as CoachCopilotMode;
      return mode;
    }
    if (item.name.startsWith('copilot_proposal:')) {
      const mode = item.name.replace('copilot_proposal:', '') as CoachCopilotMode;
      return mode;
    }
  }
  return null;
}

/**
 * Pure function that computes a student's AI friction / struggle highlights
 * from their read-only AI chat sessions and Question Vault items.
 */
export function summarizeStudentAiFriction(
  sessions: readonly AiChatDoc[],
  vaultItems: readonly QuestionVaultDoc[],
  subjectNameMap: Record<string, string> = {},
  topicNameMap: Record<string, string> = {}
): StudentAiFrictionSummary {
  const totalAiSessions = sessions.length;
  let totalAiMessages = 0;
  for (const s of sessions) {
    totalAiMessages += Math.max(0, s.messageCount || 0);
  }

  const activeVault = vaultItems.filter((item) => item.status !== 'archived');
  const totalVaultItems = activeVault.length;
  const needsReviewCount = activeVault.filter(
    (item) => item.status === 'needs_review'
  ).length;

  const subjectCounts = new Map<string, number>();
  const topicCounts = new Map<string, { count: number; subjectId: string | null }>();

  for (const item of activeVault) {
    const weight = item.status === 'needs_review' ? 2 : 1;
    if (item.subjectId) {
      subjectCounts.set(
        item.subjectId,
        (subjectCounts.get(item.subjectId) ?? 0) + weight
      );
    }
    if (item.topicId) {
      const prev = topicCounts.get(item.topicId);
      topicCounts.set(item.topicId, {
        count: (prev?.count ?? 0) + weight,
        subjectId: item.subjectId ?? prev?.subjectId ?? null,
      });
    }
  }

  let topStruggleTopicId: string | null = null;
  let topTopicEntry: { count: number; subjectId: string | null } | null = null;
  for (const [tid, entry] of topicCounts.entries()) {
    if (!topTopicEntry || entry.count > topTopicEntry.count) {
      topStruggleTopicId = tid;
      topTopicEntry = entry;
    }
  }

  let topStruggleSubjectId: string | null = topTopicEntry?.subjectId ?? null;
  if (!topStruggleSubjectId) {
    let maxSubjCount = 0;
    for (const [sid, count] of subjectCounts.entries()) {
      if (count > maxSubjCount) {
        maxSubjCount = count;
        topStruggleSubjectId = sid;
      }
    }
  }

  let topStruggleLabel = 'Veri Bekleniyor';
  if (topStruggleSubjectId || topStruggleTopicId) {
    const sName = topStruggleSubjectId
      ? (subjectNameMap[topStruggleSubjectId] ?? topStruggleSubjectId)
      : '';
    const tName = topStruggleTopicId
      ? (topicNameMap[topStruggleTopicId] ?? topStruggleTopicId)
      : '';
    topStruggleLabel = [sName, tName].filter(Boolean).join(' • ') || 'Genel Konu';
  }

  return {
    totalAiSessions,
    totalAiMessages,
    totalVaultItems,
    needsReviewCount,
    topStruggleSubjectId,
    topStruggleTopicId,
    topStruggleLabel,
  };
}

export const coachAiService = {
  async getCoachAiQuotaSnapshot(coachId: string): Promise<CoachAiQuotaSnapshot> {
    const page = await firestoreService
      .getPaginated('subscriptions', {
        where: [
          { field: 'userId', op: '==', value: coachId },
          { field: 'status', op: '==', value: 'active' },
        ],
        limit: 1,
      })
      .catch(() => ({ items: [] }));

    const sub = page.items[0] ?? null;
    if (!sub) {
      return {
        subscriptionId: null,
        planCode: 'tutor_25',
        aiQuestionQuota: 150,
        aiQuestionUsed: 0,
        remainingQuota: 150,
      };
    }

    const quota = Math.max(0, sub.aiQuestionQuota || 0);
    const used = Math.max(0, sub.aiQuestionUsed || 0);
    return {
      subscriptionId: sub.id,
      planCode: sub.planCode || 'tutor_25',
      aiQuestionQuota: quota,
      aiQuestionUsed: used,
      remainingQuota: Math.max(0, quota - used),
    };
  },

  async listCoachCopilotSessionsPaginated(
    coachId: string,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null,
    limit = 20
  ): Promise<PaginatedResult<AiChatDoc, QueryDocumentSnapshot<DocumentData>>> {
    const page = await firestoreService.getPaginated('ai_chats', {
      where: [{ field: 'userId', op: '==', value: coachId }],
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      cursor,
      limit: Math.min(30, Math.max(5, limit)),
    });

    return {
      ...page,
      items: page.items.filter(
        (chat) => chat.assistantType === 'coach_on_assistant'
      ),
    };
  },

  async listCopilotSessionMessages(
    sessionId: string,
    limit = 50
  ): Promise<AiChatMessageDoc[]> {
    const page = await firestoreService.getSubcollectionPaginated(
      'ai_chats__messages',
      sessionId,
      {
        orderBy: [{ field: 'createdAt', direction: 'asc' }],
        limit: Math.min(100, Math.max(10, limit)),
      }
    );
    return page.items;
  },

  /**
   * Human-in-the-Loop transfer: Appends coach-approved copilot tasks ONLY into
   * `daily_programs.draftTasks` via `saveCoachDraftDay`. Never touches live `tasks`.
   */
  async applyApprovedCopilotTasksToDrafts(params: {
    coachId: string;
    studentId: string;
    orgId: string | null;
    weekStartIso: string;
    selectedTasks: readonly ProposedDraftTaskItem[];
  }): Promise<{ updatedDaysCount: number; addedTasksCount: number }> {
    const { coachId, studentId, orgId, weekStartIso, selectedTasks } = params;
    if (selectedTasks.length === 0) {
      return { updatedDaysCount: 0, addedTasksCount: 0 };
    }

    const weekDateKeys = getWeekDateKeys(weekStartIso);
    const tasksByDayOffset = new Map<number, ProposedDraftTaskItem[]>();

    for (const item of selectedTasks) {
      const safeDay = Math.max(0, Math.min(6, Math.round(item.dayOffset)));
      const list = tasksByDayOffset.get(safeDay) ?? [];
      list.push(item);
      tasksByDayOffset.set(safeDay, list);
    }

    let updatedDaysCount = 0;
    let addedTasksCount = 0;

    for (const [dayOffset, dayItems] of tasksByDayOffset.entries()) {
      const dateKey = weekDateKeys[dayOffset];
      if (!dateKey) continue;

      const programId = buildDailyProgramId(studentId, dateKey);
      const existing = await firestoreService
        .getById('daily_programs', programId)
        .catch(() => null);
      const existingDrafts: DailyProgramTask[] = existing?.draftTasks ?? [];

      const newDraftTasks: DailyProgramTask[] = dayItems.map((item, idx) => {
        const mapped = mapMetricTypeToTaskType(item.metricType);
        return {
          id: `copilot_draft_${Date.now()}_${dayOffset}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          orgId: orgId ?? null,
          assignedById: coachId,
          assignedByRole: PROVIDER_ROLES.COACH,
          type: mapped.type,
          metricType: mapped.taskTypeCode,
          taskTypeCode: mapped.taskTypeCode,
          inputMode: mapped.inputMode,
          unitLabel: mapped.unitLabel,
          subjectId: item.subjectId ?? null,
          topicId: item.topicId ?? null,
          resourceId: null,
          targetCount:
            mapped.inputMode === 'boolean'
              ? 1
              : Math.max(1, Math.round(item.targetValue || 20)),
          completedCount: 0,
          isDone: false,
        };
      });

      const combinedNotes = dayItems
        .map((it) => `${it.title}${it.note ? ` (${it.note})` : ''}`)
        .join(' • ')
        .slice(0, 480);

      const previousCoachDraftNote =
        existing?.providerNotes?.[coachId]?.draftNote ?? '';
      const mergedDraftNote = previousCoachDraftNote
        ? `${previousCoachDraftNote}\n[Copilot Taslak]: ${combinedNotes}`.slice(
            0,
            600
          )
        : `[Copilot Taslak]: ${combinedNotes}`;

      await saveCoachDraftDay({
        studentId,
        coachId,
        orgId: orgId ?? null,
        dateKey,
        draftTasks: [...existingDrafts, ...newDraftTasks],
        coachDraftNote: mergedDraftNote,
      });

      updatedDaysCount += 1;
      addedTasksCount += newDraftTasks.length;

      await auditService.record({
        orgId: orgId ?? null,
        performedBy: coachId,
        actionType: AUDIT_ACTION_TYPES.UPDATE,
        targetCollection: 'daily_programs',
        targetDocId: programId,
        changesDiff: {
          copilotDraftTasksAppended: {
            from: existingDrafts.length,
            to: existingDrafts.length + newDraftTasks.length,
            before: existingDrafts.length,
            after: existingDrafts.length + newDraftTasks.length,
          },
        },
      });
    }

    return { updatedDaysCount, addedTasksCount };
  },

  async listStudentAiSessionsForCoachPaginated(
    studentId: string,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null,
    limit = 20
  ): Promise<PaginatedResult<AiChatDoc, QueryDocumentSnapshot<DocumentData>>> {
    const page = await firestoreService.getPaginated('ai_chats', {
      where: [{ field: 'targetStudentId', op: '==', value: studentId }],
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      cursor,
      limit: Math.min(30, Math.max(5, limit)),
    });

    return {
      ...page,
      items: page.items.filter(
        (chat) =>
          chat.userId === studentId &&
          chat.assistantType === 'student_assistant'
      ),
    };
  },

  async listStudentAiMessagesForCoach(
    sessionId: string,
    limit = 50
  ): Promise<AiChatMessageDoc[]> {
    const page = await firestoreService.getSubcollectionPaginated(
      'ai_chats__messages',
      sessionId,
      {
        orderBy: [{ field: 'createdAt', direction: 'asc' }],
        limit: Math.min(100, Math.max(10, limit)),
      }
    );
    return page.items;
  },

  async listStudentVaultForCoachPaginated(
    studentId: string,
    filters: StudentVaultCoachFilters = {}
  ): Promise<
    PaginatedResult<QuestionVaultDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [
      { field: 'studentId', op: '==', value: studentId },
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
      cursor: filters.cursor ?? null,
      limit: Math.min(30, Math.max(5, filters.limit ?? 20)),
    });

    return {
      ...page,
      items: page.items.filter((item) => item.status !== 'archived'),
    };
  },
};
