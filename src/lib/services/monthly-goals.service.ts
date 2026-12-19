// FILE: src/lib/services/monthly-goals.service.ts
import { Timestamp } from 'firebase/firestore';
import { firestoreService } from '@/lib/services/firestore.service';
import { auditService } from '@/lib/services/audit.service';
import { errorService } from '@/lib/services/error.service';
import type {
  BookGoal,
  MonthlyGoalDoc,
  TopicGoal,
} from '@/lib/types/domains/academic';

export interface SaveMonthlyGoalInput {
  studentId: string;
  createdByProviderId: string | null;
  orgId: string | null;
  monthKey: string;
  coachNote?: string | null;
  bookGoals: BookGoal[];
  topicGoals: TopicGoal[];
  questionTarget?: number | null;
  actorId: string;
}

export function buildMonthlyGoalId(
  studentId: string,
  monthKey: string
): string {
  return `mgoal_${studentId}_${monthKey}`;
}

export function getCurrentMonthKey(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const monthIndex = (Number(mStr) || 1) - 1;
  const date = new Date(year, monthIndex + deltaMonths, 1);
  return getCurrentMonthKey(date);
}

export function normalizeBookGoals(items: readonly BookGoal[]): BookGoal[] {
  return items.map((item) => {
    const targetPct = Math.min(
      100,
      Math.max(1, Math.round(item.targetCompletionPercent || 100))
    );
    const currentPct = Math.min(
      100,
      Math.max(0, Math.round(item.currentCompletionPercent || 0))
    );
    return {
      resourceId: item.resourceId,
      title: item.title,
      targetCompletionPercent: targetPct,
      currentCompletionPercent: currentPct,
      isDone: currentPct >= targetPct ? true : Boolean(item.isDone),
    };
  });
}

export function normalizeTopicGoals(items: readonly TopicGoal[]): TopicGoal[] {
  return items.map((item) => {
    const targetQ = Math.max(1, Math.round(item.targetQuestions || 100));
    const solvedQ = Math.max(0, Math.round(item.solvedQuestions || 0));
    return {
      subjectId: item.subjectId,
      topicId: item.topicId,
      topicName: item.topicName,
      targetQuestions: targetQ,
      solvedQuestions: solvedQ,
      isDone: solvedQ >= targetQ ? true : Boolean(item.isDone),
    };
  });
}

export function computeMonthlyGoalSummary(doc: {
  bookGoals: readonly BookGoal[];
  topicGoals: readonly TopicGoal[];
  questionTarget?: number | null;
}): {
  totalItems: number;
  completedItems: number;
  totalSolvedQuestions: number;
  totalTargetQuestions: number;
  averageProgressPct: number;
} {
  const bookGoals = doc.bookGoals ?? [];
  const topicGoals = doc.topicGoals ?? [];
  const totalItems = bookGoals.length + topicGoals.length;

  let completedItems = 0;
  let sumPct = 0;
  let totalSolvedQuestions = 0;
  let topicTargetSum = 0;

  for (const bg of bookGoals) {
    if (bg.isDone) completedItems += 1;
    const pct =
      bg.targetCompletionPercent > 0
        ? Math.min(
            100,
            Math.round(
              (bg.currentCompletionPercent / bg.targetCompletionPercent) * 100
            )
          )
        : 0;
    sumPct += bg.isDone ? 100 : pct;
  }

  for (const tg of topicGoals) {
    if (tg.isDone) completedItems += 1;
    totalSolvedQuestions += Math.max(0, tg.solvedQuestions || 0);
    topicTargetSum += Math.max(0, tg.targetQuestions || 0);
    const pct =
      tg.targetQuestions > 0
        ? Math.min(
            100,
            Math.round((tg.solvedQuestions / tg.targetQuestions) * 100)
          )
        : 0;
    sumPct += tg.isDone ? 100 : pct;
  }

  const totalTargetQuestions =
    typeof doc.questionTarget === 'number' && doc.questionTarget > 0
      ? doc.questionTarget
      : topicTargetSum;

  const averageProgressPct =
    totalItems > 0 ? Math.round(sumPct / totalItems) : 0;

  return {
    totalItems,
    completedItems,
    totalSolvedQuestions,
    totalTargetQuestions,
    averageProgressPct,
  };
}

export async function getStudentMonthlyGoal(
  studentId: string,
  monthKey: string
): Promise<MonthlyGoalDoc | null> {
  const docId = buildMonthlyGoalId(studentId, monthKey);
  const direct = await firestoreService
    .getById('monthly_goals', docId)
    .catch(() => null);
  if (direct) return direct;

  try {
    const queryResult = await firestoreService.getPaginated('monthly_goals', {
      where: [
        { field: 'studentId', op: '==', value: studentId },
        { field: 'monthKey', op: '==', value: monthKey },
      ],
      limit: 1,
    });
    return queryResult.items[0] ?? null;
  } catch (error) {
    void errorService.capture(error, {
      source: 'client',
      operation: 'getStudentMonthlyGoal',
    });
    return null;
  }
}

export async function listStudentMonthlyGoalsHistory(
  studentId: string,
  limitCount = 12
): Promise<MonthlyGoalDoc[]> {
  try {
    const page = await firestoreService.getPaginated('monthly_goals', {
      where: [{ field: 'studentId', op: '==', value: studentId }],
      orderBy: [{ field: 'monthKey', direction: 'desc' }],
      limit: limitCount,
    });
    return page.items;
  } catch {
    const fallback = await firestoreService
      .getPaginated('monthly_goals', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit: limitCount,
      })
      .catch(() => ({ items: [] as MonthlyGoalDoc[] }));
    return [...fallback.items].sort((a, b) =>
      b.monthKey.localeCompare(a.monthKey)
    );
  }
}

export async function saveStudentMonthlyGoal(
  input: SaveMonthlyGoalInput
): Promise<MonthlyGoalDoc> {
  const docId = buildMonthlyGoalId(input.studentId, input.monthKey);
  const existing = await firestoreService
    .getById('monthly_goals', docId)
    .catch(() => null);
  const now = Timestamp.now();
  const normalizedBooks = normalizeBookGoals(input.bookGoals);
  const normalizedTopics = normalizeTopicGoals(input.topicGoals);

  if (!existing) {
    await firestoreService.setWithId('monthly_goals', docId, {
      orgId: input.orgId,
      studentId: input.studentId,
      createdByProviderId: input.createdByProviderId,
      monthKey: input.monthKey,
      coachNote: input.coachNote ?? null,
      bookGoals: normalizedBooks,
      topicGoals: normalizedTopics,
      questionTarget: input.questionTarget ?? null,
      updatedAt: now,
    });
  } else {
    await firestoreService.update('monthly_goals', docId, {
      orgId: input.orgId ?? existing.orgId ?? null,
      createdByProviderId:
        input.createdByProviderId ?? existing.createdByProviderId ?? null,
      coachNote:
        input.coachNote !== undefined ? input.coachNote : existing.coachNote,
      bookGoals: normalizedBooks,
      topicGoals: normalizedTopics,
      questionTarget:
        input.questionTarget !== undefined
          ? input.questionTarget
          : existing.questionTarget,
      updatedAt: now,
    });
  }

  await auditService.record({
    orgId: input.orgId,
    performedBy: input.actorId,
    actionType: existing ? 'update' : 'create',
    targetCollection: 'monthly_goals',
    targetDocId: docId,
    changesDiff: {
      topicGoalsCount: {
        from: existing?.topicGoals.length ?? 0,
        to: normalizedTopics.length,
        before: existing?.topicGoals.length ?? 0,
        after: normalizedTopics.length,
      },
    },
  });

  const saved = await firestoreService.getById('monthly_goals', docId);
  if (!saved) throw new Error('Aylık hedef kaydedilemedi.');
  return saved;
}
