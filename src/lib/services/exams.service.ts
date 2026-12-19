// FILE: src/lib/services/exams.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { auditService } from '@/lib/services/audit.service';
import { curriculumService } from '@/lib/services/curriculum.service';
import {
  formatIsoDateKey,
  saveCoachDraftDay,
} from '@/lib/services/daily-program.service';
import { AppError, errorService } from '@/lib/services/error.service';
import { firestoreService, type WhereClause } from '@/lib/services/firestore.service';
import { listEnrichedStudentBooks } from '@/lib/services/student-books.service';
import { AUDIT_ACTION_TYPES, PROVIDER_ROLES } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
  DailyProgramTask,
  ExamAnalysisDoc,
  ExamErrorItem,
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import type { ISODateString, PaginatedResult } from '@/lib/types/primitives';
import {
  aggregateErrorReasons,
  computeExamTotals,
  computeTopicMasteryHeatmap,
  examTypeToLevelId,
  type ErrorAnalysisAggregateResult,
  type SubjectScoreInputRow,
  type TopicMasteryHeatmapResult,
} from '@/lib/utils/exam-analytics';
import { buildDailyProgramId } from '@/lib/utils/ids';
import { computeChangesDiff } from '@/lib/utils/service-guards';

export interface ListStudentExamsFilters {
  examType?: string | 'all';
  orgFilter?: 'all' | 'individual' | 'organization';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface SaveExamResultInput {
  studentId: string;
  orgId: string | null;
  resourceId?: string | null;
  examName: string;
  examType: string;
  examDate: ISODateString;
  rows: readonly SubjectScoreInputRow[];
  levelDoc?: CurriculumLevelDoc | null;
  rankPosition?: number | null;
  percentile?: number | null;
  participantCount?: number | null;
  actorId: string;
}

export interface UpsertExamAnalysisInput {
  studentId: string;
  orgId: string | null;
  errorItems: Record<string, ExamErrorItem>;
  aiSummary?: string | null;
  actorId: string;
  actorRole: 'student' | 'coach' | 'admin';
}

export interface ExamDetailWithAnalysis {
  exam: ExamResultDoc;
  analysis: ExamAnalysisDoc | null;
}

export interface DeepAcademicAnalysisBundle {
  levelId: string;
  exams: ExamResultDoc[];
  analyses: ExamAnalysisDoc[];
  subjects: CurriculumSubjectDoc[];
  topics: CurriculumTopicDoc[];
  heatmap: TopicMasteryHeatmapResult;
  errorAggregate: ErrorAnalysisAggregateResult;
}

export interface CreateDraftRemediationInput {
  subjectId: string;
  topicId: string;
  targetQuestions: number;
  programDate?: ISODateString;
  coachNote?: string;
}

export function buildDeterministicExamAnalysisId(examResultId: string): string {
  return `analysis_${examResultId}`;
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

function optInt(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : null;
}

function optPct(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;
}

function sanitizeErrorItems(
  raw: Record<string, ExamErrorItem>
): Record<string, ExamErrorItem> {
  const clean: Record<string, ExamErrorItem> = {};
  for (const [key, item] of Object.entries(raw)) {
    if (!item?.subjectId?.trim() || !item?.topicId?.trim()) continue;
    const next: ExamErrorItem = {
      subjectId: item.subjectId.trim(),
      topicId: item.topicId.trim(),
      errorReason: (item.errorReason || 'bilgi_eksigi').trim(),
      questionVaultId: item.questionVaultId ? item.questionVaultId.trim() : null,
    };
    if (typeof item.questionNo === 'number' && Number.isFinite(item.questionNo) && item.questionNo > 0) {
      next.questionNo = Math.round(item.questionNo);
    }
    const cleanNote = item.note?.trim();
    if (cleanNote) next.note = cleanNote.slice(0, 500);
    clean[key] = next;
  }
  return clean;
}

class ExamsService {
  async listStudentExamsPaginated(
    studentId: string,
    filters: ListStudentExamsFilters = {}
  ): Promise<PaginatedResult<ExamResultDoc, QueryDocumentSnapshot<DocumentData>>> {
    if (!studentId.trim()) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }
    const safeLimit = filters.limit ?? 25;
    const whereClauses: WhereClause[] = [
      { field: 'studentId', op: '==', value: studentId },
    ];
    if (filters.examType && filters.examType !== 'all') {
      whereClauses.push({ field: 'examType', op: '==', value: filters.examType });
    }

    let page: PaginatedResult<ExamResultDoc, QueryDocumentSnapshot<DocumentData>>;
    try {
      page = await firestoreService.getPaginated('exam_results', {
        where: whereClauses,
        orderBy: [{ field: 'examDate', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (err) {
      if (!isMissingIndexError(err)) throw err;
      const fallback = await firestoreService.getPaginated('exam_results', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        orderBy: [{ field: 'examDate', direction: 'desc' }],
        limit: Math.min(safeLimit * 2, 100),
        cursor: filters.cursor ?? null,
      });
      const filtered = fallback.items.filter((item) =>
        filters.examType && filters.examType !== 'all'
          ? item.examType === filters.examType
          : true
      );
      page = {
        items: filtered.slice(0, safeLimit),
        nextCursor: fallback.nextCursor,
        lastCursor: fallback.lastCursor,
        hasMore: fallback.hasMore,
      };
    }

    if (filters.orgFilter && filters.orgFilter !== 'all') {
      return {
        ...page,
        items: page.items.filter((item) =>
          filters.orgFilter === 'individual' ? item.orgId === null : item.orgId !== null
        ),
      };
    }
    return page;
  }

  async listStudentExamAnalyses(studentId: string, limit = 30): Promise<ExamAnalysisDoc[]> {
    if (!studentId.trim()) return [];
    try {
      const page = await firestoreService.getPaginated('exam_analyses', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit,
      });
      return page.items;
    } catch (err) {
      if (!isMissingIndexError(err)) throw err;
      const fallback = await firestoreService.getPaginated('exam_analyses', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit,
      });
      return fallback.items;
    }
  }

  async getExamDetailWithAnalysis(examResultId: string): Promise<ExamDetailWithAnalysis | null> {
    const exam = await firestoreService.getById('exam_results', examResultId);
    if (!exam) return null;
    const deterministicId = buildDeterministicExamAnalysisId(examResultId);
    let analysis = await firestoreService.getById('exam_analyses', deterministicId).catch(() => null);
    if (!analysis) {
      const queryMatch = await firestoreService
        .getPaginated('exam_analyses', {
          where: [
            { field: 'studentId', op: '==', value: exam.studentId },
            { field: 'examResultId', op: '==', value: examResultId },
          ],
          limit: 1,
        })
        .catch(() => ({ items: [] as ExamAnalysisDoc[] }));
      analysis = queryMatch.items[0] ?? null;
    }
    return { exam, analysis };
  }

  private async resolveLevelDocForExamType(
    examType: string,
    provided?: CurriculumLevelDoc | null
  ): Promise<CurriculumLevelDoc | null> {
    if (provided) return provided;
    const levelId = examTypeToLevelId(examType);
    if (!levelId) return null;
    return firestoreService
      .getById('curriculum_levels', levelId)
      .catch(() => null);
  }

  async createExamResult(input: SaveExamResultInput): Promise<ExamResultDoc> {
    const cleanName = input.examName.trim();
    if (!cleanName || !input.studentId.trim() || !input.examDate.trim()) {
      throw new AppError('INVALID_ARGUMENT', 'Deneme adı, tarih ve öğrenci bilgisi zorunludur.');
    }
    const resolvedLevelDoc = await this.resolveLevelDocForExamType(
      input.examType,
      input.levelDoc
    );
    const computed = computeExamTotals(
      input.examType,
      input.rows,
      resolvedLevelDoc
    );
    if (Object.keys(computed.scores).length === 0) {
      throw new AppError('INVALID_ARGUMENT', 'En az bir ders için doğru, yanlış veya boş sayısı girmelisiniz.');
    }
    const createdId = await firestoreService.create('exam_results', {
      orgId: input.orgId ?? null,
      studentId: input.studentId,
      resourceId: input.resourceId ?? null,
      examName: cleanName,
      examType: input.examType,
      examDate: input.examDate,
      scores: computed.scores,
      totalNet: computed.totalNet,
      rankPosition: optInt(input.rankPosition),
      percentile: optPct(input.percentile),
      participantCount: optInt(input.participantCount),
      isAnalyzed: false,
    });
    const created = await firestoreService.getById('exam_results', createdId);
    if (!created) throw new AppError('NOT_FOUND', 'Oluşturulan deneme kaydı okunamadı.');
    await auditService.record({
      orgId: input.orgId ?? null,
      performedBy: input.actorId,
      actionType: AUDIT_ACTION_TYPES.CREATE,
      targetCollection: 'exam_results',
      targetDocId: created.id,
      changesDiff: {
        examName: { from: null, to: created.examName, before: null, after: created.examName },
        examType: { from: null, to: created.examType, before: null, after: created.examType },
        totalNet: { from: null, to: created.totalNet, before: null, after: created.totalNet },
      },
    });
    return created;
  }

  async updateExamResult(examId: string, input: SaveExamResultInput): Promise<ExamResultDoc> {
    const existing = await firestoreService.getById('exam_results', examId);
    if (!existing) throw new AppError('NOT_FOUND', 'Güncellenecek deneme sınavı bulunamadı.');
    const cleanName = input.examName.trim();
    if (!cleanName || !input.examDate.trim()) {
      throw new AppError('INVALID_ARGUMENT', 'Deneme adı ve tarih alanı zorunludur.');
    }
    const resolvedLevelDoc = await this.resolveLevelDocForExamType(
      input.examType,
      input.levelDoc
    );
    const computed = computeExamTotals(
      input.examType,
      input.rows,
      resolvedLevelDoc
    );
    if (Object.keys(computed.scores).length === 0) {
      throw new AppError('INVALID_ARGUMENT', 'En az bir ders için doğru, yanlış veya boş sayısı girmelisiniz.');
    }
    const patch = {
      orgId: input.orgId ?? existing.orgId,
      resourceId: input.resourceId ?? existing.resourceId,
      examName: cleanName,
      examType: input.examType,
      examDate: input.examDate,
      scores: computed.scores,
      totalNet: computed.totalNet,
      rankPosition: optInt(input.rankPosition),
      percentile: optPct(input.percentile),
      participantCount: optInt(input.participantCount),
    };
    await firestoreService.update('exam_results', examId, patch);
    const diff = computeChangesDiff(existing as unknown as Record<string, unknown>, patch);
    if (diff) {
      await auditService.record({
        orgId: patch.orgId ?? null,
        performedBy: input.actorId,
        actionType: AUDIT_ACTION_TYPES.UPDATE,
        targetCollection: 'exam_results',
        targetDocId: examId,
        changesDiff: diff,
      });
    }
    const updated = await firestoreService.getById('exam_results', examId);
    if (!updated) throw new AppError('NOT_FOUND', 'Güncellenen deneme kaydı okunamadı.');
    return updated;
  }

  async upsertExamAnalysis(examResultId: string, input: UpsertExamAnalysisInput): Promise<ExamAnalysisDoc> {
    const exam = await firestoreService.getById('exam_results', examResultId);
    if (!exam) throw new AppError('NOT_FOUND', 'İlgili deneme sınavı bulunamadı.');
    const analysisId = buildDeterministicExamAnalysisId(examResultId);
    const existing = await firestoreService.getById('exam_analyses', analysisId).catch(() => null);
    const sanitizedItems = sanitizeErrorItems(input.errorItems);
    const payload = {
      examResultId,
      studentId: input.studentId,
      orgId: input.orgId ?? exam.orgId ?? null,
      errorItems: sanitizedItems,
      aiSummary: null,
    };
    if (!existing) {
      await firestoreService.setWithId('exam_analyses', analysisId, payload);
    } else {
      await firestoreService.update('exam_analyses', analysisId, {
        errorItems: sanitizedItems,
      });
    }
    const hasErrors = Object.keys(sanitizedItems).length > 0;
    if (exam.isAnalyzed !== hasErrors) {
      await firestoreService.update('exam_results', examResultId, { isAnalyzed: hasErrors });
    }
    await auditService.record({
      orgId: payload.orgId,
      performedBy: input.actorId,
      actionType: existing ? AUDIT_ACTION_TYPES.UPDATE : AUDIT_ACTION_TYPES.CREATE,
      targetCollection: 'exam_analyses',
      targetDocId: analysisId,
      changesDiff: {
        errorItemCount: {
          from: existing ? Object.keys(existing.errorItems ?? {}).length : 0,
          to: Object.keys(sanitizedItems).length,
          before: existing ? Object.keys(existing.errorItems ?? {}).length : 0,
          after: Object.keys(sanitizedItems).length,
        },
      },
    });
    const saved = await firestoreService.getById('exam_analyses', analysisId);
    if (!saved) throw new AppError('NOT_FOUND', 'Kaydedilen hata analizi okunamadı.');
    return saved;
  }

  async getDeepAcademicAnalysisBundle(studentId: string, levelId: string): Promise<DeepAcademicAnalysisBundle> {
    try {
      const [examsPage, allAnalyses, allSubjects, booksData, levelDoc] = await Promise.all([
        this.listStudentExamsPaginated(studentId, { limit: 30 }),
        this.listStudentExamAnalyses(studentId, 30),
        curriculumService.listSubjects({ levelId, activeOnly: true }),
        listEnrichedStudentBooks(studentId),
        firestoreService.getById('curriculum_levels', levelId).catch(() => null),
      ]);
      const levelExams = examsPage.items.filter((e) => examTypeToLevelId(e.examType) === levelId);
      const levelExamIds = new Set(levelExams.map((e) => e.id));
      const examTypesByResultId = new Map<string, string>(levelExams.map((e) => [e.id, e.examType]));
      const levelAnalyses = allAnalyses.filter((a) => levelExamIds.has(a.examResultId));
      const topicPages = await Promise.all(
        allSubjects.slice(0, 12).map((subject) =>
          curriculumService.listTopicsPaginated({ levelId, subjectId: subject.id, activeOnly: true, limit: 60 })
        )
      );
      const topics = topicPages.flatMap((page) => page.items);
      const levelsById = levelDoc
        ? new Map<string, CurriculumLevelDoc>([[levelId, levelDoc]])
        : undefined;
      return {
        levelId,
        exams: levelExams,
        analyses: levelAnalyses,
        subjects: allSubjects,
        topics,
        heatmap: computeTopicMasteryHeatmap({ levelId, subjects: allSubjects, topics, analyses: levelAnalyses, studentBooks: booksData.enrichedBooks }),
        errorAggregate: aggregateErrorReasons(levelAnalyses, examTypesByResultId, levelsById),
      };
    } catch (err) {
      await errorService.capture(err, {
        source: 'client',
        operation: 'examsService.getDeepAcademicAnalysisBundle',
        userId: studentId,
        metadata: { levelId },
      });
      throw err;
    }
  }

  async createDraftRemediationTaskFromTopic(
    studentId: string,
    coachId: string,
    orgId: string | null,
    input: CreateDraftRemediationInput
  ): Promise<void> {
    const programDate = input.programDate || formatIsoDateKey(new Date());
    const programId = buildDailyProgramId(studentId, programDate);
    const existingProgram = await firestoreService.getById('daily_programs', programId).catch(() => null);
    const existingDrafts: DailyProgramTask[] = existingProgram?.draftTasks ?? [];
    const newTask: DailyProgramTask = {
      id: `remediation_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      orgId: orgId ?? null,
      assignedById: coachId,
      assignedByRole: PROVIDER_ROLES.COACH,
      type: 'question_solve',
      subjectId: input.subjectId,
      topicId: input.topicId,
      resourceId: null,
      targetCount: Math.max(10, Math.round(input.targetQuestions)),
      completedCount: 0,
      isDone: false,
    };
    await saveCoachDraftDay({
      studentId,
      coachId,
      orgId,
      dateKey: programDate,
      draftTasks: [...existingDrafts, newTask],
      coachDraftNote: input.coachNote,
    });
    await auditService.record({
      orgId,
      performedBy: coachId,
      actionType: AUDIT_ACTION_TYPES.UPDATE,
      targetCollection: 'daily_programs',
      targetDocId: programId,
      changesDiff: {
        remediationTaskAdded: {
          from: null,
          to: input.topicId,
          before: null,
          after: { subjectId: input.subjectId, topicId: input.topicId, targetCount: newTask.targetCount },
        },
      },
    });
  }
}

export const examsService = new ExamsService();
