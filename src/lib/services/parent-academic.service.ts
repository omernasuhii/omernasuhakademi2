// FILE: src/lib/services/parent-academic.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  computeDayProgressSummary,
  extractCoachNoteFromProgram,
  formatIsoDateKey,
  getWeekDateKeys,
} from '@/lib/services/daily-program.service';
import { AppError } from '@/lib/services/error.service';
import { firestoreService, type WhereClause } from '@/lib/services/firestore.service';
import {
  buildMonthlyGoalId,
  computeMonthlyGoalSummary,
  getCurrentMonthKey,
} from '@/lib/services/monthly-goals.service';
import {
  isFamilyLinkKvkkApproved,
  type FamilyPermissionKey,
} from '@/lib/services/parent-family.service';
import {
  enrichStudentBook,
  type EnrichedStudentBook,
} from '@/lib/services/student-books.service';
import { STUDY_TOOL_TYPES, type StudyToolType } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  DailyProgramDoc,
  ExamAnalysisDoc,
  ExamResultDoc,
  MonthlyGoalDoc,
  StudySessionDoc,
} from '@/lib/types/domains/academic';
import type {
  FamilyLinkDoc,
  StreakInfo,
  StudentProfile,
} from '@/lib/types/domains/identity';
import type {
  ResourceCatalogDoc,
  StudentBookDoc,
} from '@/lib/types/domains/library';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  aggregateErrorReasons,
  buildNetTrendSeries,
  examTypeToLevelId,
  summarizeExamScores,
  type ErrorAnalysisAggregateResult,
  type NetTrendPoint,
} from '@/lib/utils/exam-analytics';
import { buildDailyProgramId } from '@/lib/utils/ids';
import {
  aggregateStudyStats,
  type StudyStatsAggregate,
} from '@/lib/utils/study-time';

export interface ParentSanitizedTask {
  id: string;
  type: string;
  subjectId: string | null;
  subjectName: string | null;
  topicId: string | null;
  resourceId: string | null;
  targetCount: number;
  completedCount: number;
  isDone: boolean;
}

export interface ParentDayProgramView {
  programDate: string;
  isPublished: boolean;
  publishedCoachNote: string;
  tasks: ParentSanitizedTask[];
  totalCount: number;
  doneCount: number;
  completionPct: number;
  totalTargetCount: number;
  totalCompletedCount: number;
}

export interface ParentWeekProgramView {
  mondayDateKey: string;
  weekDateKeys: string[];
  daysByDateKey: Record<string, ParentDayProgramView>;
  dayTaskCounts: Record<string, { total: number; done: number }>;
  weeklyTotalTasks: number;
  weeklyCompletedTasks: number;
  weeklyCompletionPct: number;
  weeklySolvedCount: number;
  weeklyTargetCount: number;
}

export interface ParentBooksSummaryStats {
  activeCount: number;
  completedCount: number;
  avgProgressPercent: number;
  totalSolvedQuestions: number;
}

export interface ParentBooksPaginatedBundle {
  items: EnrichedStudentBook[];
  stats: ParentBooksSummaryStats;
  subjects: CurriculumSubjectDoc[];
  levels: CurriculumLevelDoc[];
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export interface ParentMonthlyGoalsView {
  monthKey: string;
  goal: MonthlyGoalDoc | null;
  summary: {
    totalItems: number;
    completedItems: number;
    totalSolvedQuestions: number;
    totalTargetQuestions: number;
    averageProgressPct: number;
  };
  studentProfile: StudentProfile | null;
  subjectsById: Record<string, string>;
}

export interface ParentExamsBundle {
  exams: ExamResultDoc[];
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  analysesByResultId: Record<string, ExamAnalysisDoc>;
  errorSummary: ErrorAnalysisAggregateResult;
  netTrend: NetTrendPoint[];
  subjects: CurriculumSubjectDoc[];
  averageNet: number;
  latestNet: number | null;
}

export interface ParentExamDetailView {
  exam: ExamResultDoc;
  analysis: ExamAnalysisDoc | null;
  totals: {
    totalCorrect: number;
    totalWrong: number;
    totalEmpty: number;
    totalNet: number;
  };
  subjectsById: Record<string, string>;
}

export interface ParentStudyDisciplineBundle {
  streakInfo: StreakInfo;
  stats: StudyStatsAggregate;
  sessionsPage: PaginatedResult<
    StudySessionDoc,
    QueryDocumentSnapshot<DocumentData>
  >;
  subjectsById: Record<string, string>;
}

function assertVerifiedParentAccess(
  familyLink: FamilyLinkDoc | null | undefined,
  requiredPermission?: FamilyPermissionKey
): FamilyLinkDoc {
  if (!familyLink || !isFamilyLinkKvkkApproved(familyLink)) {
    throw new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Bu veriyi görüntülemek için aktif veli bağı ve KVKK açık rıza onayı gereklidir.'
    );
  }
  if (
    requiredPermission &&
    familyLink.permissions?.[requiredPermission] !== true
  ) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu modülün görünürlüğü mevcut veli izin ayarlarında kapalıdır.'
    );
  }
  return familyLink;
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  return err instanceof Error && err.message.toLowerCase().includes('index');
}

function getTimestampMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

async function fetchActiveCurriculumRefs(): Promise<{
  subjects: CurriculumSubjectDoc[];
  levels: CurriculumLevelDoc[];
  subjectsById: Record<string, string>;
}> {
  const [subjectsRes, levelsRes] = await Promise.all([
    firestoreService
      .getPaginated('curriculum_subjects', {
        where: [{ field: 'isActive', op: '==', value: true }],
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 50,
      })
      .catch(() => ({ items: [] as CurriculumSubjectDoc[] })),
    firestoreService
      .getPaginated('curriculum_levels', {
        where: [{ field: 'isActive', op: '==', value: true }],
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 25,
      })
      .catch(() => ({ items: [] as CurriculumLevelDoc[] })),
  ]);

  const subjectsById: Record<string, string> = {};
  for (const s of subjectsRes.items) {
    subjectsById[s.id] = s.name;
  }

  return {
    subjects: subjectsRes.items,
    levels: levelsRes.items,
    subjectsById,
  };
}

/**
 * DTO Sanitization: `draftTasks` ve `draftNote` alanları asla veliye aktarılmaz.
 * Yalnızca yayınlanmış (`isPublished === true`) görevler ve yayınlanmış koç notu döndürülür.
 */
function sanitizeProgramDocForParent(
  dateKey: string,
  doc: DailyProgramDoc | null,
  subjectsById: Record<string, string>
): ParentDayProgramView {
  const publishedTasks: ParentSanitizedTask[] =
    doc && doc.isPublished === true
      ? (doc.tasks ?? []).map((task) => ({
          id: task.id,
          type: task.type,
          subjectId: task.subjectId ?? null,
          subjectName: task.subjectId
            ? (subjectsById[task.subjectId] ?? task.subjectId)
            : null,
          topicId: task.topicId ?? null,
          resourceId: task.resourceId ?? null,
          targetCount:
            typeof task.targetCount === 'number' && Number.isFinite(task.targetCount)
              ? Math.max(0, Math.round(task.targetCount))
              : 0,
          completedCount:
            typeof task.completedCount === 'number' &&
            Number.isFinite(task.completedCount)
              ? Math.max(0, Math.round(task.completedCount))
              : 0,
          isDone: task.isDone === true,
        }))
      : [];

  const summary = computeDayProgressSummary(
    doc && doc.isPublished === true ? (doc.tasks ?? []) : []
  );

  return {
    programDate: dateKey,
    isPublished: doc?.isPublished === true,
    publishedCoachNote:
      doc && doc.isPublished === true
        ? extractCoachNoteFromProgram(doc, false)
        : '',
    tasks: publishedTasks,
    totalCount: summary.totalCount,
    doneCount: summary.doneCount,
    completionPct: summary.completionPct,
    totalTargetCount: summary.totalTargetCount,
    totalCompletedCount: summary.totalCompletedCount,
  };
}

export const parentAcademicService = {
  async getParentWeekProgramView(
    familyLink: FamilyLinkDoc,
    weekStartIso: string
  ): Promise<ParentWeekProgramView> {
    const verified = assertVerifiedParentAccess(familyLink, 'canViewPrograms');
    const studentId = verified.studentUserId;
    const weekDateKeys = getWeekDateKeys(weekStartIso);

    const [{ subjectsById }, rawDays] = await Promise.all([
      fetchActiveCurriculumRefs(),
      Promise.all(
        weekDateKeys.map(async (dateKey) => {
          const programId = buildDailyProgramId(studentId, dateKey);
          const doc = await firestoreService
            .getById('daily_programs', programId)
            .catch(() => null);
          return [dateKey, doc] as const;
        })
      ),
    ]);

    const daysByDateKey: Record<string, ParentDayProgramView> = {};
    const dayTaskCounts: Record<string, { total: number; done: number }> = {};

    let weeklyTotalTasks = 0;
    let weeklyCompletedTasks = 0;
    let weeklySolvedCount = 0;
    let weeklyTargetCount = 0;

    for (const [dateKey, rawDoc] of rawDays) {
      const sanitized = sanitizeProgramDocForParent(
        dateKey,
        rawDoc,
        subjectsById
      );
      daysByDateKey[dateKey] = sanitized;
      dayTaskCounts[dateKey] = {
        total: sanitized.totalCount,
        done: sanitized.doneCount,
      };
      weeklyTotalTasks += sanitized.totalCount;
      weeklyCompletedTasks += sanitized.doneCount;
      weeklySolvedCount += sanitized.totalCompletedCount;
      weeklyTargetCount += sanitized.totalTargetCount;
    }

    const weeklyCompletionPct =
      weeklyTotalTasks > 0
        ? Math.round((weeklyCompletedTasks / weeklyTotalTasks) * 100)
        : 0;

    return {
      mondayDateKey: weekStartIso,
      weekDateKeys,
      daysByDateKey,
      dayTaskCounts,
      weeklyTotalTasks,
      weeklyCompletedTasks,
      weeklyCompletionPct,
      weeklySolvedCount,
      weeklyTargetCount,
    };
  },

  async listParentStudentBooksPaginated(
    familyLink: FamilyLinkDoc,
    filters: {
      status?: 'all' | 'active' | 'completed';
      subjectId?: string;
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    } = {}
  ): Promise<ParentBooksPaginatedBundle> {
    const verified = assertVerifiedParentAccess(familyLink, 'canViewPrograms');
    const studentId = verified.studentUserId;
    const safeLimit = Math.min(50, Math.max(1, filters.limit ?? 25));

    const fetchBooksPage = async (): Promise<
      PaginatedResult<StudentBookDoc, QueryDocumentSnapshot<DocumentData>>
    > => {
      try {
        return await firestoreService.getPaginated('student_books', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          orderBy: [{ field: 'updatedAt', direction: 'desc' }],
          limit: safeLimit,
          cursor: filters.cursor ?? null,
        });
      } catch (err) {
        if (!isMissingIndexError(err)) throw err;
        const fallback = await firestoreService.getPaginated('student_books', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          limit: 50,
        });
        const sorted = [...fallback.items].sort(
          (a, b) =>
            getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt)
        );
        return {
          items: sorted.slice(0, safeLimit),
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        };
      }
    };

    const [booksPage, curriculumRefs, catalogPage] = await Promise.all([
      fetchBooksPage(),
      fetchActiveCurriculumRefs(),
      firestoreService
        .getPaginated('resources_catalog', {
          where: [
            { field: 'isDeleted', op: '==', value: false },
            { field: 'verificationStatus', op: '==', value: 'verified' },
          ],
          limit: 100,
        })
        .catch(() => ({ items: [] as ResourceCatalogDoc[] })),
    ]);

    const catalogById = new Map<string, ResourceCatalogDoc>();
    for (const r of catalogPage.items) {
      catalogById.set(r.id, r);
    }

    const enrichedAll = booksPage.items.map((book) =>
      enrichStudentBook(book, catalogById)
    );

    const activeCount = enrichedAll.filter((b) => !b.isCompleted).length;
    const completedCount = enrichedAll.filter((b) => b.isCompleted).length;
    const avgProgressPercent =
      enrichedAll.length > 0
        ? Math.round(
            enrichedAll.reduce((acc, b) => acc + b.completionPercentage, 0) /
              enrichedAll.length
          )
        : 0;
    const totalSolvedQuestions = enrichedAll.reduce(
      (acc, b) => acc + b.solvedQuestions,
      0
    );

    const filtered = enrichedAll.filter((item) => {
      if (filters.status === 'active' && item.isCompleted) return false;
      if (filters.status === 'completed' && !item.isCompleted) return false;
      if (
        filters.subjectId &&
        filters.subjectId !== 'all' &&
        item.subjectId !== filters.subjectId
      ) {
        return false;
      }
      return true;
    });

    return {
      items: filtered,
      stats: {
        activeCount,
        completedCount,
        avgProgressPercent,
        totalSolvedQuestions,
      },
      subjects: curriculumRefs.subjects,
      levels: curriculumRefs.levels,
      nextCursor: booksPage.lastCursor,
      hasMore: booksPage.hasMore,
    };
  },

  async getParentMonthlyGoalsView(
    familyLink: FamilyLinkDoc,
    monthKey: string = getCurrentMonthKey()
  ): Promise<ParentMonthlyGoalsView> {
    const verified = assertVerifiedParentAccess(familyLink, 'canViewPrograms');
    const studentId = verified.studentUserId;
    const goalId = buildMonthlyGoalId(studentId, monthKey);

    const [goalDoc, studentDoc, curriculumRefs] = await Promise.all([
      firestoreService.getById('monthly_goals', goalId).catch(() => null),
      firestoreService.getById('users', studentId).catch(() => null),
      fetchActiveCurriculumRefs(),
    ]);

    const summary = computeMonthlyGoalSummary({
      bookGoals: goalDoc?.bookGoals ?? [],
      topicGoals: goalDoc?.topicGoals ?? [],
      questionTarget: goalDoc?.questionTarget ?? null,
    });

    return {
      monthKey,
      goal: goalDoc,
      summary,
      studentProfile: studentDoc?.studentProfile ?? null,
      subjectsById: curriculumRefs.subjectsById,
    };
  },

  async listParentExamsBundle(
    familyLink: FamilyLinkDoc,
    filters: {
      levelId?: string;
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    } = {}
  ): Promise<ParentExamsBundle> {
    const verified = assertVerifiedParentAccess(familyLink, 'canViewExams');
    const studentId = verified.studentUserId;
    const safeLimit = Math.min(50, Math.max(1, filters.limit ?? 25));

    const fetchExamsPage = async (): Promise<
      PaginatedResult<ExamResultDoc, QueryDocumentSnapshot<DocumentData>>
    > => {
      try {
        return await firestoreService.getPaginated('exam_results', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          orderBy: [{ field: 'examDate', direction: 'desc' }],
          limit: safeLimit,
          cursor: filters.cursor ?? null,
        });
      } catch (err) {
        if (!isMissingIndexError(err)) throw err;
        const fallback = await firestoreService.getPaginated('exam_results', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          limit: 50,
        });
        const sorted = [...fallback.items].sort((a, b) =>
          b.examDate.localeCompare(a.examDate)
        );
        return {
          items: sorted.slice(0, safeLimit),
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        };
      }
    };

    const fetchAnalyses = async (): Promise<ExamAnalysisDoc[]> => {
      try {
        const res = await firestoreService.getPaginated('exam_analyses', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          orderBy: [{ field: 'updatedAt', direction: 'desc' }],
          limit: 15,
        });
        return res.items;
      } catch {
        const fallback = await firestoreService
          .getPaginated('exam_analyses', {
            where: [{ field: 'studentId', op: '==', value: studentId }],
            limit: 15,
          })
          .catch(() => ({ items: [] as ExamAnalysisDoc[] }));
        return fallback.items;
      }
    };

    const [examsPage, analysesList, curriculumRefs] = await Promise.all([
      fetchExamsPage(),
      fetchAnalyses(),
      fetchActiveCurriculumRefs(),
    ]);

    const filteredExams =
      filters.levelId && filters.levelId !== 'all'
        ? examsPage.items.filter(
            (e) => examTypeToLevelId(e.examType) === filters.levelId
          )
        : examsPage.items;

    const analysesByResultId: Record<string, ExamAnalysisDoc> = {};
    for (const analysis of analysesList) {
      analysesByResultId[analysis.examResultId] = analysis;
    }

    const filteredIds = new Set(filteredExams.map((e) => e.id));
    const relevantAnalyses = analysesList.filter((a) =>
      filteredIds.has(a.examResultId)
    );
    const examTypesMap = new Map<string, string>(
      filteredExams.map((e) => [e.id, e.examType])
    );

    const errorSummary = aggregateErrorReasons(relevantAnalyses, examTypesMap);
    const netTrend = buildNetTrendSeries(filteredExams);
    const averageNet =
      filteredExams.length > 0
        ? Math.round(
            (filteredExams.reduce((sum, e) => sum + (e.totalNet || 0), 0) /
              filteredExams.length) *
              100
          ) / 100
        : 0;
    const latestNet = filteredExams[0]?.totalNet ?? null;

    return {
      exams: filteredExams,
      nextCursor: examsPage.lastCursor,
      hasMore: examsPage.hasMore,
      analysesByResultId,
      errorSummary,
      netTrend,
      subjects: curriculumRefs.subjects,
      averageNet,
      latestNet,
    };
  },

  async getParentExamDetailReadOnly(
    familyLink: FamilyLinkDoc,
    examResultId: string
  ): Promise<ParentExamDetailView | null> {
    const verified = assertVerifiedParentAccess(familyLink, 'canViewExams');
    const cleanExamId = examResultId.trim();
    if (!cleanExamId) return null;

    const [examDoc, analysisDoc, curriculumRefs] = await Promise.all([
      firestoreService.getById('exam_results', cleanExamId),
      firestoreService
        .getById('exam_analyses', `analysis_${cleanExamId}`)
        .catch(() => null),
      fetchActiveCurriculumRefs(),
    ]);

    if (!examDoc || examDoc.studentId !== verified.studentUserId) {
      return null;
    }

    return {
      exam: examDoc,
      analysis:
        analysisDoc && analysisDoc.studentId === verified.studentUserId
          ? analysisDoc
          : null,
      totals: summarizeExamScores(examDoc.scores),
      subjectsById: curriculumRefs.subjectsById,
    };
  },

  async getParentStudyDisciplineBundle(
    familyLink: FamilyLinkDoc,
    filters: {
      mode?: StudyToolType | 'all';
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    } = {}
  ): Promise<ParentStudyDisciplineBundle> {
    const verified = assertVerifiedParentAccess(familyLink, 'canViewPrograms');
    const studentId = verified.studentUserId;
    const safeLimit = Math.min(50, Math.max(1, filters.limit ?? 20));
    const todayIso = formatIsoDateKey(new Date());

    const fetchSessionsPage = async (): Promise<
      PaginatedResult<StudySessionDoc, QueryDocumentSnapshot<DocumentData>>
    > => {
      const whereClauses: WhereClause[] = [
        { field: 'studentId', op: '==', value: studentId },
      ];
      if (
        filters.mode &&
        filters.mode !== 'all' &&
        Object.values(STUDY_TOOL_TYPES).includes(filters.mode)
      ) {
        whereClauses.push({
          field: 'toolType',
          op: '==',
          value: filters.mode,
        });
      }

      try {
        return await firestoreService.getPaginated('study_sessions', {
          where: whereClauses,
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: safeLimit,
          cursor: filters.cursor ?? null,
        });
      } catch (err) {
        if (!isMissingIndexError(err)) throw err;
        const fallback = await firestoreService.getPaginated('study_sessions', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          limit: 50,
        });
        const filtered = fallback.items
          .filter((item) =>
            filters.mode && filters.mode !== 'all'
              ? item.toolType === filters.mode
              : true
          )
          .sort(
            (a, b) =>
              getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
          )
          .slice(0, safeLimit);
        return {
          items: filtered,
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        };
      }
    };

    const fetchRecent50 = async (): Promise<StudySessionDoc[]> => {
      try {
        const res = await firestoreService.getPaginated('study_sessions', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 50,
        });
        return res.items;
      } catch {
        const fallback = await firestoreService
          .getPaginated('study_sessions', {
            where: [{ field: 'studentId', op: '==', value: studentId }],
            limit: 50,
          })
          .catch(() => ({ items: [] as StudySessionDoc[] }));
        return fallback.items;
      }
    };

    const [studentDoc, recentSessions, sessionsPage, curriculumRefs] =
      await Promise.all([
        firestoreService.getById('users', studentId).catch(() => null),
        fetchRecent50(),
        fetchSessionsPage(),
        fetchActiveCurriculumRefs(),
      ]);

    return {
      streakInfo: studentDoc?.streakInfo ?? { count: 0 },
      stats: aggregateStudyStats(recentSessions, todayIso),
      sessionsPage,
      subjectsById: curriculumRefs.subjectsById,
    };
  },
};
