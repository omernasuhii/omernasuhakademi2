// FILE: src/lib/services/curriculum.service.ts
import {
  collection,
  doc,
  type DocumentData,
  getCountFromServer,
  query,
  type QueryDocumentSnapshot,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import {
  CURRICULUM_METRIC_TYPES,
  type CurriculumMetricType,
} from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumLevelExamRules,
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type { AcademicCalendarDoc } from '@/lib/types/domains/engagement';
import type { ISODateString, PaginatedResult } from '@/lib/types/primitives';
import {
  buildSyncedSubjectQuestionLimits,
  computeAutoRhythmSeconds,
  computeLevelQuestionSummary,
  sanitizeSubjectBlueprints,
} from '@/lib/utils/exam-blueprint';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';

export interface CurriculumOverviewMetrics {
  totalLevelsCount: number;
  totalSubjectsCount: number;
  totalTopicsCount: number;
  pendingCatalogVerificationCount: number;
}

export interface UpsertLevelInput {
  id?: string;
  name: string;
  shortName: string;
  description?: string | null;
  color?: string | null;
  sortOrder: number;
  isActive: boolean;
  examRules?: Partial<CurriculumLevelExamRules> | null;
  applicableGradeIds?: string[];
  applicableTrackIds?: string[];
  curriculumVersion?: string;
}

export interface UpsertSubjectInput {
  id?: string;
  name: string;
  color?: string | null;
  sortOrder: number;
  levelIds: string[];
  taskTypeIds: string[];
  branchCodesByLevel: Record<string, string[]>;
  applicableGradeIds?: string[];
  applicableTrackIds?: string[];
  curriculumVersion?: string;
  isActive: boolean;
}

export interface ListTopicsFilters {
  levelId: string;
  subjectId: string;
  activeOnly?: boolean;
  curriculumVersion?: string | 'all';
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface UpsertTopicInput {
  id?: string;
  levelId: string;
  subjectId: string;
  name: string;
  subtopics: string[];
  outcomes: string[];
  yearlyQuestionDistribution: Record<string, number>;
  importanceWeight: number | null;
  examWeight?: number | null;
  learningOutcomeCode?: string | null;
  applicableGradeIds?: string[];
  applicableTrackIds?: string[];
  curriculumVersion?: string;
  sortOrder: number;
  isActive: boolean;
}

export interface CloneTopicsToVersionInput {
  levelId: string;
  subjectId: string;
  sourceVersion: string;
  targetVersion: string;
}

export interface UpsertTaskTypeInput {
  id?: string;
  code: string;
  name: string;
  description?: string | null;
  metricType: CurriculumMetricType;
  color?: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface ListCalendarEventsFilters {
  orgId?: string | null;
  category?: string | 'all';
  fromDate?: ISODateString;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface CreateCalendarEventInput {
  orgId?: string | null;
  title: string;
  description?: string | null;
  category: string;
  targetAudience: string[];
  startDate: ISODateString;
  endDate: ISODateString;
}

export interface UpdateCalendarEventPatch {
  title?: string;
  description?: string | null;
  category?: string;
  targetAudience?: string[];
  startDate?: ISODateString;
  endDate?: ISODateString;
}

const VALID_METRIC_TYPES = new Set<string>(
  Object.values(CURRICULUM_METRIC_TYPES)
);

const TURKISH_CHAR_MAP: Record<string, string> = {
  ç: 'c',
  Ç: 'c',
  ğ: 'g',
  Ğ: 'g',
  ı: 'i',
  İ: 'i',
  ö: 'o',
  Ö: 'o',
  ş: 's',
  Ş: 's',
  ü: 'u',
  Ü: 'u',
};

export function slugifyCurriculumId(raw: string): string {
  const mapped = raw
    .trim()
    .split('')
    .map((ch) => TURKISH_CHAR_MAP[ch] ?? ch)
    .join('');

  return mapped
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  if (err instanceof Error) {
    return err.message.toLowerCase().includes('index');
  }
  return false;
}

function sanitizeStringList(list: readonly string[]): string[] {
  return Array.from(
    new Set(list.map((item) => item.trim()).filter((item) => item.length > 0))
  );
}

function sanitizeYearlyDistribution(
  dist: Record<string, number>
): Record<string, number> {
  const clean: Record<string, number> = {};
  for (const [year, val] of Object.entries(dist)) {
    const cleanYear = year.trim();
    if (!cleanYear) continue;
    const numeric = Number(val);
    if (Number.isFinite(numeric) && numeric >= 0) {
      clean[cleanYear] = Math.round(numeric);
    }
  }
  return clean;
}

function validateCalendarDateRange(startDate: string, endDate: string): void {
  const isoRegex = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  if (!isoRegex.test(startDate) || !isoRegex.test(endDate)) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Başlangıç ve bitiş tarihleri YYYY-MM-DD biçiminde olmalıdır.'
    );
  }
  if (startDate > endDate) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Başlangıç tarihi bitiş tarihinden sonra olamaz.'
    );
  }
}

class CurriculumService {
  /**
   * 4 KPI sayacını tüm dokümanları indirmeden sunucu taraflı `getCountFromServer` ile getirir.
   */
  async getCurriculumOverviewMetrics(): Promise<CurriculumOverviewMetrics> {
    const safeCount = async (q: ReturnType<typeof query>): Promise<number> => {
      try {
        const snap = await getCountFromServer(q);
        return snap.data().count;
      } catch {
        return 0;
      }
    };

    const [
      totalLevelsCount,
      totalSubjectsCount,
      totalTopicsCount,
      pendingCatalogVerificationCount,
    ] = await Promise.all([
      safeCount(query(collection(db, 'curriculum_levels'))),
      safeCount(query(collection(db, 'curriculum_subjects'))),
      safeCount(query(collection(db, 'curriculum_topics'))),
      safeCount(
        query(
          collection(db, 'resources_catalog'),
          where('verificationStatus', '==', 'pending'),
          where('isDeleted', '==', false)
        )
      ),
    ]);

    return {
      totalLevelsCount,
      totalSubjectsCount,
      totalTopicsCount,
      pendingCatalogVerificationCount,
    };
  }

  // =========================================================================
  // 1. SEVİYELER (curriculum_levels)
  // =========================================================================

  async listLevels(options?: {
    activeOnly?: boolean;
  }): Promise<CurriculumLevelDoc[]> {
    const whereClauses: WhereClause[] = [];
    if (options?.activeOnly) {
      whereClauses.push({ field: 'isActive', op: '==', value: true });
    }

    try {
      const res = await firestoreService.getPaginated('curriculum_levels', {
        where: whereClauses,
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 100,
      });
      return res.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'curriculum_levels',
          {
            orderBy: [{ field: 'sortOrder', direction: 'asc' }],
            limit: 100,
          }
        );
        return options?.activeOnly
          ? fallback.items.filter((item) => item.isActive)
          : fallback.items;
      }
      throw error;
    }
  }

  async upsertLevel(input: UpsertLevelInput): Promise<CurriculumLevelDoc> {
    const actor = getActiveActorContext();
    const cleanName = input.name.trim();
    const cleanShort = input.shortName.trim();
    if (!cleanName || !cleanShort) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Seviye adı ve kısa adı zorunludur.'
      );
    }

    const resolvedId = input.id?.trim()
      ? slugifyCurriculumId(input.id)
      : slugifyCurriculumId(cleanShort || cleanName);
    if (!resolvedId) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçerli bir seviye kimliği (slug) üretilemedi.'
      );
    }

    const existing = await firestoreService.getById(
      'curriculum_levels',
      resolvedId
    );
    const sanitizedExamRules: CurriculumLevelExamRules | undefined = (() => {
      if (!input.examRules) return undefined;

      const defaultDurationMinutes =
        typeof input.examRules.defaultDurationMinutes === 'number' &&
        Number.isFinite(input.examRules.defaultDurationMinutes) &&
        input.examRules.defaultDurationMinutes > 0
          ? Math.round(input.examRules.defaultDurationMinutes)
          : 120;

      const bufferMinutes =
        typeof input.examRules.bufferMinutes === 'number' &&
        Number.isFinite(input.examRules.bufferMinutes) &&
        input.examRules.bufferMinutes > 0
          ? Math.min(
              Math.round(input.examRules.bufferMinutes),
              Math.max(0, defaultDurationMinutes - 1)
            )
          : 0;

      const rhythmMode =
        input.examRules.rhythmMode === 'manual' ? 'manual' : 'auto';

      const subjectBlueprints = sanitizeSubjectBlueprints(
        input.examRules.subjectBlueprints
      );
      const summary = computeLevelQuestionSummary(subjectBlueprints);

      const syncedLimits =
        subjectBlueprints.length > 0
          ? buildSyncedSubjectQuestionLimits(subjectBlueprints)
          : input.examRules.subjectQuestionLimits ?? {};

      const trackQuestionTotals =
        Object.keys(summary.trackQuestionTotals).length > 0
          ? summary.trackQuestionTotals
          : input.examRules.trackQuestionTotals ?? {};

      const totalQuestionCount =
        summary.catalogTotalQuestions > 0
          ? summary.catalogTotalQuestions
          : typeof input.examRules.totalQuestionCount === 'number' &&
              Number.isFinite(input.examRules.totalQuestionCount) &&
              input.examRules.totalQuestionCount > 0
            ? Math.round(input.examRules.totalQuestionCount)
            : Object.values(syncedLimits).reduce((acc, n) => acc + n, 0);

      const effectiveQuestionsPerStudent =
        summary.effectiveQuestionsPerStudent > 0
          ? summary.effectiveQuestionsPerStudent
          : typeof input.examRules.effectiveQuestionsPerStudent === 'number' &&
              Number.isFinite(input.examRules.effectiveQuestionsPerStudent) &&
              input.examRules.effectiveQuestionsPerStudent > 0
            ? Math.round(input.examRules.effectiveQuestionsPerStudent)
            : totalQuestionCount;

      const manualRhythm =
        typeof input.examRules.rhythmTickSeconds === 'number' &&
        Number.isFinite(input.examRules.rhythmTickSeconds) &&
        input.examRules.rhythmTickSeconds >= 10
          ? Math.round(input.examRules.rhythmTickSeconds)
          : 75;

      const rhythmTickSeconds =
        rhythmMode === 'auto' && effectiveQuestionsPerStudent > 0
          ? computeAutoRhythmSeconds({
              durationMinutes: defaultDurationMinutes,
              effectiveQuestionCount: effectiveQuestionsPerStudent,
              bufferMinutes,
            }).effectivePaceSeconds
          : manualRhythm;

      return {
        wrongToCorrectDivisor:
          typeof input.examRules.wrongToCorrectDivisor === 'number' &&
          Number.isFinite(input.examRules.wrongToCorrectDivisor) &&
          input.examRules.wrongToCorrectDivisor >= 0
            ? Number(input.examRules.wrongToCorrectDivisor)
            : 4,
        defaultDurationMinutes,
        blockAlertMinutes: Array.isArray(input.examRules.blockAlertMinutes)
          ? input.examRules.blockAlertMinutes
              .map((v) => Math.round(Number(v)))
              .filter((v) => Number.isFinite(v) && v > 0)
          : [30, 15, 5],
        rhythmTickSeconds,
        startTimeHint: input.examRules.startTimeHint?.trim() || undefined,
        subjectQuestionLimits: syncedLimits,
        subjectBlueprints,
        totalQuestionCount,
        effectiveQuestionsPerStudent,
        trackQuestionTotals,
        bufferMinutes,
        rhythmMode,
      };
    })();

    const payload = {
      name: cleanName,
      shortName: cleanShort,
      description: input.description?.trim() || null,
      color: input.color?.trim() || null,
      sortOrder: Number.isFinite(input.sortOrder)
        ? Math.max(0, Math.round(input.sortOrder))
        : 0,
      isActive: Boolean(input.isActive),
      ...(sanitizedExamRules ? { examRules: sanitizedExamRules } : {}),
      ...(input.applicableGradeIds
        ? { applicableGradeIds: sanitizeStringList(input.applicableGradeIds) }
        : {}),
      ...(input.applicableTrackIds
        ? { applicableTrackIds: sanitizeStringList(input.applicableTrackIds) }
        : {}),
      ...(input.curriculumVersion?.trim()
        ? { curriculumVersion: input.curriculumVersion.trim() }
        : {}),
    };

    if (existing) {
      await firestoreService.update('curriculum_levels', resolvedId, payload, {
        audit: false,
      });
    } else {
      await firestoreService.setWithId(
        'curriculum_levels',
        resolvedId,
        payload,
        { audit: false }
      );
    }

    const diff = computeChangesDiff(
      existing ? (existing as unknown as Record<string, unknown>) : null,
      payload
    );
    if (diff) {
      await auditService.record({
        orgId: null,
        performedBy: actor?.uid ?? null,
        actionType: existing ? 'update' : 'create',
        targetCollection: 'curriculum_levels',
        targetDocId: resolvedId,
        changesDiff: diff,
      });
    }

    const saved = await firestoreService.getById(
      'curriculum_levels',
      resolvedId
    );
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen seviye doğrulanamadı.');
    }
    return saved;
  }

  async toggleLevelActive(
    id: string,
    isActive: boolean
  ): Promise<CurriculumLevelDoc> {
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById('curriculum_levels', id);
    if (!existing) {
      throw new AppError('NOT_FOUND', `Seviye bulunamadı: ${id}`);
    }

    await firestoreService.update(
      'curriculum_levels',
      id,
      { isActive: Boolean(isActive) },
      { audit: false }
    );

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'curriculum_levels',
      targetDocId: id,
      changesDiff: {
        isActive: {
          from: existing.isActive,
          to: Boolean(isActive),
          before: existing.isActive,
          after: Boolean(isActive),
        },
      },
    });

    const updated = await firestoreService.getById('curriculum_levels', id);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen seviye bulunamadı.');
    }
    return updated;
  }

  async reorderLevels(orderedIds: readonly string[]): Promise<void> {
    if (orderedIds.length === 0) return;
    const actor = getActiveActorContext();
    const { batch, commit } = firestoreService.createWriteBatch();

    orderedIds.forEach((levelId, index) => {
      const ref = doc(db, 'curriculum_levels', levelId);
      batch.update(ref, {
        sortOrder: (index + 1) * 10,
        updatedAt: serverTimestamp(),
      });
    });

    await commit('curriculumService.reorderLevels');
    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'curriculum_levels',
      targetDocId: 'reorder_levels',
      changesDiff: {
        orderedIds: {
          from: null,
          to: [...orderedIds],
          before: null,
          after: [...orderedIds],
        },
      },
    });
  }

  // =========================================================================
  // 2. DERSLER (curriculum_subjects)
  // =========================================================================

  async listSubjects(options?: {
    levelId?: string;
    activeOnly?: boolean;
  }): Promise<CurriculumSubjectDoc[]> {
    const whereClauses: WhereClause[] = [];
    if (options?.activeOnly) {
      whereClauses.push({ field: 'isActive', op: '==', value: true });
    }
    if (options?.levelId && options.levelId !== 'all') {
      whereClauses.push({
        field: 'levelIds',
        op: 'array-contains',
        value: options.levelId,
      });
    }

    try {
      const res = await firestoreService.getPaginated('curriculum_subjects', {
        where: whereClauses,
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 100,
      });
      return res.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'curriculum_subjects',
          {
            orderBy: [{ field: 'sortOrder', direction: 'asc' }],
            limit: 100,
          }
        );
        return fallback.items.filter((item) => {
          if (options?.activeOnly && !item.isActive) return false;
          if (
            options?.levelId &&
            options.levelId !== 'all' &&
            !item.levelIds.includes(options.levelId)
          ) {
            return false;
          }
          return true;
        });
      }
      throw error;
    }
  }

  async upsertSubject(
    input: UpsertSubjectInput
  ): Promise<CurriculumSubjectDoc> {
    const actor = getActiveActorContext();
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new AppError('INVALID_ARGUMENT', 'Ders adı zorunludur.');
    }

    const cleanLevelIds = sanitizeStringList(input.levelIds);
    if (cleanLevelIds.length === 0) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Ders en az bir eğitim seviyesine bağlanmalıdır.'
      );
    }

    const resolvedId = input.id?.trim()
      ? slugifyCurriculumId(input.id)
      : slugifyCurriculumId(cleanName);
    if (!resolvedId) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçerli bir ders kimliği (slug) üretilemedi.'
      );
    }

    const cleanBranches: Record<string, string[]> = {};
    for (const levelId of cleanLevelIds) {
      const rawCodes = input.branchCodesByLevel[levelId] ?? [];
      const sanitized = sanitizeStringList(rawCodes);
      if (sanitized.length > 0) {
        cleanBranches[levelId] = sanitized;
      }
    }

    const existing = await firestoreService.getById(
      'curriculum_subjects',
      resolvedId
    );
    const payload = {
      name: cleanName,
      color: input.color?.trim() || null,
      sortOrder: Number.isFinite(input.sortOrder)
        ? Math.max(0, Math.round(input.sortOrder))
        : 0,
      levelIds: cleanLevelIds,
      taskTypeIds: sanitizeStringList(input.taskTypeIds),
      branchCodesByLevel: cleanBranches,
      ...(input.applicableGradeIds
        ? { applicableGradeIds: sanitizeStringList(input.applicableGradeIds) }
        : {}),
      ...(input.applicableTrackIds
        ? { applicableTrackIds: sanitizeStringList(input.applicableTrackIds) }
        : {}),
      ...(input.curriculumVersion?.trim()
        ? { curriculumVersion: input.curriculumVersion.trim() }
        : {}),
      isActive: Boolean(input.isActive),
    };

    if (existing) {
      await firestoreService.update(
        'curriculum_subjects',
        resolvedId,
        payload,
        { audit: false }
      );
    } else {
      await firestoreService.setWithId(
        'curriculum_subjects',
        resolvedId,
        payload,
        { audit: false }
      );
    }

    const diff = computeChangesDiff(
      existing ? (existing as unknown as Record<string, unknown>) : null,
      payload
    );
    if (diff) {
      await auditService.record({
        orgId: null,
        performedBy: actor?.uid ?? null,
        actionType: existing ? 'update' : 'create',
        targetCollection: 'curriculum_subjects',
        targetDocId: resolvedId,
        changesDiff: diff,
      });
    }

    const saved = await firestoreService.getById(
      'curriculum_subjects',
      resolvedId
    );
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen ders doğrulanamadı.');
    }
    return saved;
  }

  async toggleSubjectActive(
    id: string,
    isActive: boolean
  ): Promise<CurriculumSubjectDoc> {
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById('curriculum_subjects', id);
    if (!existing) {
      throw new AppError('NOT_FOUND', `Ders bulunamadı: ${id}`);
    }

    await firestoreService.update(
      'curriculum_subjects',
      id,
      { isActive: Boolean(isActive) },
      { audit: false }
    );

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'curriculum_subjects',
      targetDocId: id,
      changesDiff: {
        isActive: {
          from: existing.isActive,
          to: Boolean(isActive),
          before: existing.isActive,
          after: Boolean(isActive),
        },
      },
    });

    const updated = await firestoreService.getById('curriculum_subjects', id);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen ders bulunamadı.');
    }
    return updated;
  }

  // =========================================================================
  // 3. KONULAR (curriculum_topics)
  // =========================================================================

  async listTopicsPaginated(
    filters: ListTopicsFilters
  ): Promise<
    PaginatedResult<CurriculumTopicDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    if (!filters.levelId.trim() || !filters.subjectId.trim()) {
      return {
        items: [],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      };
    }

    const safeLimit = filters.limit ?? 25;
    const whereClauses: WhereClause[] = [
      { field: 'levelId', op: '==', value: filters.levelId },
      { field: 'subjectId', op: '==', value: filters.subjectId },
    ];
    if (filters.activeOnly) {
      whereClauses.push({ field: 'isActive', op: '==', value: true });
    }

    let pageResult: PaginatedResult<
      CurriculumTopicDoc,
      QueryDocumentSnapshot<DocumentData>
    >;

    try {
      pageResult = await firestoreService.getPaginated('curriculum_topics', {
        where: whereClauses,
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'curriculum_topics',
          {
            where: [
              { field: 'levelId', op: '==', value: filters.levelId },
              { field: 'subjectId', op: '==', value: filters.subjectId },
            ],
            limit: Math.min(safeLimit * 2, 100),
            cursor: filters.cursor ?? null,
          }
        );
        const filteredFallback = fallback.items
          .filter((item) => (filters.activeOnly ? item.isActive : true))
          .sort((a, b) => a.sortOrder - b.sortOrder);
        pageResult = {
          items: filteredFallback.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      } else {
        throw error;
      }
    }

    const cleanSearch = filters.search?.trim().toLowerCase() ?? '';
    const versionFilter =
      filters.curriculumVersion && filters.curriculumVersion !== 'all'
        ? filters.curriculumVersion.trim()
        : '';

    const filteredItems = pageResult.items.filter((topic) => {
      if (versionFilter) {
        const topicVersion = topic.curriculumVersion?.trim() || '2018_classic';
        if (topicVersion !== versionFilter) {
          return false;
        }
      }
      if (!cleanSearch) return true;
      return (
        topic.name.toLowerCase().includes(cleanSearch) ||
        topic.id.toLowerCase().includes(cleanSearch) ||
        (topic.learningOutcomeCode?.toLowerCase().includes(cleanSearch) ?? false) ||
        topic.subtopics.some((s) => s.toLowerCase().includes(cleanSearch))
      );
    });

    return {
      ...pageResult,
      items: filteredItems,
    };
  }

  /**
   * Dry-Run önizlemesi için mevcut konu kimliklerini (bounded limitli sayfalarla) toplar.
   */
  async listExistingTopicIds(maxScan = 500): Promise<Set<string>> {
    const ids = new Set<string>();
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    let keepGoing = true;

    while (keepGoing && ids.size < maxScan) {
      const page: PaginatedResult<
        CurriculumTopicDoc,
        QueryDocumentSnapshot<DocumentData>
      > = await firestoreService.getPaginated('curriculum_topics', {
        limit: 100,
        cursor,
      });
      for (const item of page.items) {
        ids.add(item.id);
      }
      if (page.hasMore && page.lastCursor) {
        cursor = page.lastCursor;
      } else {
        keepGoing = false;
      }
    }
    return ids;
  }

  async upsertTopic(input: UpsertTopicInput): Promise<CurriculumTopicDoc> {
    const actor = getActiveActorContext();
    const cleanName = input.name.trim();
    const cleanLevelId = input.levelId.trim();
    const cleanSubjectId = input.subjectId.trim();

    if (!cleanName || !cleanLevelId || !cleanSubjectId) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Konu adı, seviye ve ders seçimi zorunludur.'
      );
    }

    if (input.importanceWeight !== null) {
      const weight = Number(input.importanceWeight);
      if (!Number.isInteger(weight) || weight < 1 || weight > 5) {
        throw new AppError(
          'INVALID_ARGUMENT',
          'Önem derecesi (importanceWeight) 1 ile 5 arasında bir tam sayı olmalıdır.'
        );
      }
    }

    const resolvedId = input.id?.trim()
      ? slugifyCurriculumId(input.id)
      : slugifyCurriculumId(`${cleanLevelId}_${cleanSubjectId}_${cleanName}`);
    if (!resolvedId) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçerli bir konu kimliği (slug) üretilemedi.'
      );
    }

    const existing = await firestoreService.getById(
      'curriculum_topics',
      resolvedId
    );
    const payload = {
      levelId: cleanLevelId,
      subjectId: cleanSubjectId,
      name: cleanName,
      subtopics: sanitizeStringList(input.subtopics),
      outcomes: sanitizeStringList(input.outcomes),
      yearlyQuestionDistribution: sanitizeYearlyDistribution(
        input.yearlyQuestionDistribution
      ),
      importanceWeight:
        input.importanceWeight === null
          ? null
          : Math.round(input.importanceWeight),
      ...(input.examWeight !== undefined
        ? {
            examWeight:
              input.examWeight === null
                ? null
                : Math.max(0, Math.round(input.examWeight * 100) / 100),
          }
        : {}),
      ...(input.learningOutcomeCode !== undefined
        ? { learningOutcomeCode: input.learningOutcomeCode?.trim() || null }
        : {}),
      ...(input.applicableGradeIds
        ? { applicableGradeIds: sanitizeStringList(input.applicableGradeIds) }
        : {}),
      ...(input.applicableTrackIds
        ? { applicableTrackIds: sanitizeStringList(input.applicableTrackIds) }
        : {}),
      ...(input.curriculumVersion?.trim()
        ? { curriculumVersion: input.curriculumVersion.trim() }
        : {}),
      sortOrder: Number.isFinite(input.sortOrder)
        ? Math.max(0, Math.round(input.sortOrder))
        : 0,
      isActive: Boolean(input.isActive),
    };

    if (existing) {
      await firestoreService.update('curriculum_topics', resolvedId, payload, {
        audit: false,
      });
    } else {
      await firestoreService.setWithId(
        'curriculum_topics',
        resolvedId,
        payload,
        { audit: false }
      );
    }

    const diff = computeChangesDiff(
      existing ? (existing as unknown as Record<string, unknown>) : null,
      payload
    );
    if (diff) {
      await auditService.record({
        orgId: null,
        performedBy: actor?.uid ?? null,
        actionType: existing ? 'update' : 'create',
        targetCollection: 'curriculum_topics',
        targetDocId: resolvedId,
        changesDiff: diff,
      });
    }

    const saved = await firestoreService.getById(
      'curriculum_topics',
      resolvedId
    );
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen konu doğrulanamadı.');
    }
    return saved;
  }

  async toggleTopicActive(
    id: string,
    isActive: boolean
  ): Promise<CurriculumTopicDoc> {
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById('curriculum_topics', id);
    if (!existing) {
      throw new AppError('NOT_FOUND', `Konu bulunamadı: ${id}`);
    }

    await firestoreService.update(
      'curriculum_topics',
      id,
      { isActive: Boolean(isActive) },
      { audit: false }
    );

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'curriculum_topics',
      targetDocId: id,
      changesDiff: {
        isActive: {
          from: existing.isActive,
          to: Boolean(isActive),
          before: existing.isActive,
          after: Boolean(isActive),
        },
      },
    });

    const updated = await firestoreService.getById('curriculum_topics', id);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen konu bulunamadı.');
    }
    return updated;
  }

  async reorderTopics(orderedIds: readonly string[]): Promise<void> {
    if (orderedIds.length === 0) return;
    const actor = getActiveActorContext();
    const { batch, commit } = firestoreService.createWriteBatch();

    orderedIds.forEach((topicId, index) => {
      const ref = doc(db, 'curriculum_topics', topicId);
      batch.update(ref, {
        sortOrder: (index + 1) * 10,
        updatedAt: serverTimestamp(),
      });
    });

    await commit('curriculumService.reorderTopics');
    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'curriculum_topics',
      targetDocId: 'reorder_topics',
      changesDiff: {
        orderedIds: {
          from: null,
          to: [...orderedIds],
          before: null,
          after: [...orderedIds],
        },
      },
    });
  }

  /**
   * Paralel Müfredat Versiyonu Klonlayıcı:
   * Kaynak versiyondaki konuları (eski konulara ve öğrenci geçmişine dokunmadan)
   * hedef versiyon koduyla yeni deterministik dokümanlar olarak kopyalar.
   */
  async cloneTopicsToCurriculumVersion(
    input: CloneTopicsToVersionInput
  ): Promise<{ clonedCount: number; skippedCount: number }> {
    const actor = getActiveActorContext();
    const levelId = input.levelId.trim();
    const subjectId = input.subjectId.trim();
    const sourceVersion = input.sourceVersion.trim();
    const targetVersion = input.targetVersion.trim();

    if (!levelId || !subjectId || !sourceVersion || !targetVersion) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Klonlama için seviye, ders, kaynak versiyon ve hedef versiyon zorunludur.'
      );
    }
    if (sourceVersion === targetVersion) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kaynak ve hedef müfredat versiyonu aynı olamaz.'
      );
    }

    const page = await this.listTopicsPaginated({
      levelId,
      subjectId,
      curriculumVersion: sourceVersion,
      limit: 100,
    });

    if (page.items.length === 0) {
      return { clonedCount: 0, skippedCount: 0 };
    }

    let clonedCount = 0;
    let skippedCount = 0;

    const { batch, commit } = firestoreService.createWriteBatch();

    for (const topic of page.items) {
      const targetId = slugifyCurriculumId(
        `${levelId}_${subjectId}_${targetVersion}_${topic.name}`
      );
      if (!targetId) {
        skippedCount += 1;
        continue;
      }

      const existingTarget = await firestoreService
        .getById('curriculum_topics', targetId)
        .catch(() => null);
      if (existingTarget) {
        skippedCount += 1;
        continue;
      }

      const ref = doc(db, 'curriculum_topics', targetId);
      batch.set(ref, {
        levelId: topic.levelId,
        subjectId: topic.subjectId,
        name: topic.name,
        subtopics: [...topic.subtopics],
        outcomes: [...topic.outcomes],
        yearlyQuestionDistribution: { ...topic.yearlyQuestionDistribution },
        importanceWeight: topic.importanceWeight ?? null,
        examWeight: topic.examWeight ?? null,
        learningOutcomeCode: topic.learningOutcomeCode ?? null,
        applicableGradeIds: topic.applicableGradeIds ?? [],
        applicableTrackIds: topic.applicableTrackIds ?? [],
        curriculumVersion: targetVersion,
        sortOrder: topic.sortOrder,
        isActive: topic.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      clonedCount += 1;
    }

    if (clonedCount > 0) {
      await commit('curriculumService.cloneTopicsToCurriculumVersion');
      await auditService.record({
        orgId: null,
        performedBy: actor?.uid ?? null,
        actionType: 'create',
        targetCollection: 'curriculum_topics',
        targetDocId: `clone_${levelId}_${subjectId}_${targetVersion}`,
        changesDiff: {
          cloneTopics: {
            from: sourceVersion,
            to: targetVersion,
            before: sourceVersion,
            after: { targetVersion, clonedCount, skippedCount },
          },
        },
      });
    }

    return { clonedCount, skippedCount };
  }

  // =========================================================================
  // 4. GÖREV TÜRLERİ (curriculum_task_types)
  // =========================================================================

  async listTaskTypes(options?: {
    activeOnly?: boolean;
  }): Promise<CurriculumTaskTypeDoc[]> {
    const whereClauses: WhereClause[] = [];
    if (options?.activeOnly) {
      whereClauses.push({ field: 'isActive', op: '==', value: true });
    }

    try {
      const res = await firestoreService.getPaginated('curriculum_task_types', {
        where: whereClauses,
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 100,
      });
      return res.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'curriculum_task_types',
          {
            orderBy: [{ field: 'sortOrder', direction: 'asc' }],
            limit: 100,
          }
        );
        return options?.activeOnly
          ? fallback.items.filter((item) => item.isActive)
          : fallback.items;
      }
      throw error;
    }
  }

  async upsertTaskType(
    input: UpsertTaskTypeInput
  ): Promise<CurriculumTaskTypeDoc> {
    const actor = getActiveActorContext();
    const cleanCode = slugifyCurriculumId(input.code);
    const cleanName = input.name.trim();

    if (!cleanCode || !cleanName) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Görev türü kodu (code) ve adı zorunludur.'
      );
    }

    if (!VALID_METRIC_TYPES.has(input.metricType)) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçersiz ölçüm birimi (metricType).'
      );
    }

    const resolvedId = input.id?.trim()
      ? slugifyCurriculumId(input.id)
      : cleanCode;
    if (!resolvedId) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçerli bir görev türü kimliği üretilemedi.'
      );
    }

    // code benzersizlik kontrolü
    const allTaskTypes = await this.listTaskTypes();
    const duplicate = allTaskTypes.find(
      (tt) => tt.code.toLowerCase() === cleanCode && tt.id !== resolvedId
    );
    if (duplicate) {
      throw new AppError(
        'ALREADY_EXISTS',
        `"${cleanCode}" koduna sahip başka bir görev türü zaten mevcut (${duplicate.name}).`
      );
    }

    const existing = await firestoreService.getById(
      'curriculum_task_types',
      resolvedId
    );
    const payload = {
      code: cleanCode,
      name: cleanName,
      description: input.description?.trim() || null,
      metricType: input.metricType,
      color: input.color?.trim() || null,
      sortOrder: Number.isFinite(input.sortOrder)
        ? Math.max(0, Math.round(input.sortOrder))
        : 0,
      isActive: Boolean(input.isActive),
    };

    if (existing) {
      await firestoreService.update(
        'curriculum_task_types',
        resolvedId,
        payload,
        { audit: false }
      );
    } else {
      await firestoreService.setWithId(
        'curriculum_task_types',
        resolvedId,
        payload,
        { audit: false }
      );
    }

    const diff = computeChangesDiff(
      existing ? (existing as unknown as Record<string, unknown>) : null,
      payload
    );
    if (diff) {
      await auditService.record({
        orgId: null,
        performedBy: actor?.uid ?? null,
        actionType: existing ? 'update' : 'create',
        targetCollection: 'curriculum_task_types',
        targetDocId: resolvedId,
        changesDiff: diff,
      });
    }

    const saved = await firestoreService.getById(
      'curriculum_task_types',
      resolvedId
    );
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen görev türü doğrulanamadı.');
    }
    return saved;
  }

  async toggleTaskTypeActive(
    id: string,
    isActive: boolean
  ): Promise<CurriculumTaskTypeDoc> {
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById(
      'curriculum_task_types',
      id
    );
    if (!existing) {
      throw new AppError('NOT_FOUND', `Görev türü bulunamadı: ${id}`);
    }

    await firestoreService.update(
      'curriculum_task_types',
      id,
      { isActive: Boolean(isActive) },
      { audit: false }
    );

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'curriculum_task_types',
      targetDocId: id,
      changesDiff: {
        isActive: {
          from: existing.isActive,
          to: Boolean(isActive),
          before: existing.isActive,
          after: Boolean(isActive),
        },
      },
    });

    const updated = await firestoreService.getById(
      'curriculum_task_types',
      id
    );
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen görev türü bulunamadı.');
    }
    return updated;
  }

  // =========================================================================
  // 5. AKADEMİK TAKVİM (academic_calendar — yalnızca create/update, updatedAt/isDeleted yok)
  // =========================================================================

  async listCalendarEvents(
    filters: ListCalendarEventsFilters = {}
  ): Promise<
    PaginatedResult<AcademicCalendarDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 30;
    const whereClauses: WhereClause[] = [];

    if (filters.orgId !== undefined) {
      whereClauses.push({ field: 'orgId', op: '==', value: filters.orgId });
    }
    if (filters.category && filters.category !== 'all') {
      whereClauses.push({
        field: 'category',
        op: '==',
        value: filters.category,
      });
    }
    if (filters.fromDate && filters.fromDate.trim()) {
      whereClauses.push({
        field: 'startDate',
        op: '>=',
        value: filters.fromDate.trim(),
      });
    }

    try {
      return await firestoreService.getPaginated('academic_calendar', {
        where: whereClauses,
        orderBy: [{ field: 'startDate', direction: 'asc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'academic_calendar',
          {
            orderBy: [{ field: 'startDate', direction: 'asc' }],
            limit: Math.min(safeLimit * 3, 90),
            cursor: filters.cursor ?? null,
          }
        );
        const filtered = fallback.items.filter((ev) => {
          if (filters.orgId !== undefined && ev.orgId !== filters.orgId) {
            return false;
          }
          if (
            filters.category &&
            filters.category !== 'all' &&
            ev.category !== filters.category
          ) {
            return false;
          }
          if (
            filters.fromDate &&
            filters.fromDate.trim() &&
            ev.startDate < filters.fromDate.trim()
          ) {
            return false;
          }
          return true;
        });
        return {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw error;
    }
  }

  async createCalendarEvent(
    input: CreateCalendarEventInput
  ): Promise<AcademicCalendarDoc> {
    const actor = getActiveActorContext();
    const cleanTitle = input.title.trim();
    const cleanCategory = input.category.trim();
    const cleanStart = input.startDate.trim();
    const cleanEnd = input.endDate.trim();

    if (!cleanTitle || !cleanCategory) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Takvim başlığı ve kategorisi zorunludur.'
      );
    }
    validateCalendarDateRange(cleanStart, cleanEnd);

    const payload = {
      orgId: input.orgId ?? null,
      title: cleanTitle,
      description: input.description?.trim() || null,
      category: cleanCategory,
      targetAudience:
        input.targetAudience.length > 0
          ? sanitizeStringList(input.targetAudience)
          : ['student'],
      startDate: cleanStart,
      endDate: cleanEnd,
    };

    const docId = await firestoreService.create('academic_calendar', payload, {
      audit: false,
    });

    await auditService.record({
      orgId: payload.orgId,
      performedBy: actor?.uid ?? null,
      actionType: 'create',
      targetCollection: 'academic_calendar',
      targetDocId: docId,
      changesDiff: computeChangesDiff(null, payload),
    });

    const created = await firestoreService.getById('academic_calendar', docId);
    if (!created) {
      throw new AppError(
        'NOT_FOUND',
        'Oluşturulan takvim kaydı doğrulanamadı.'
      );
    }
    return created;
  }

  async updateCalendarEvent(
    id: string,
    patch: UpdateCalendarEventPatch
  ): Promise<AcademicCalendarDoc> {
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById('academic_calendar', id);
    if (!existing) {
      throw new AppError('NOT_FOUND', `Takvim kaydı bulunamadı: ${id}`);
    }

    const nextStart = patch.startDate?.trim() ?? existing.startDate;
    const nextEnd = patch.endDate?.trim() ?? existing.endDate;
    validateCalendarDateRange(nextStart, nextEnd);

    const cleanPatch: UpdateCalendarEventPatch = {
      ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
      ...(patch.description !== undefined
        ? { description: patch.description?.trim() || null }
        : {}),
      ...(patch.category !== undefined
        ? { category: patch.category.trim() }
        : {}),
      ...(patch.targetAudience !== undefined
        ? { targetAudience: sanitizeStringList(patch.targetAudience) }
        : {}),
      startDate: nextStart,
      endDate: nextEnd,
    };

    if (cleanPatch.title !== undefined && !cleanPatch.title) {
      throw new AppError('INVALID_ARGUMENT', 'Takvim başlığı boş olamaz.');
    }

    await firestoreService.update('academic_calendar', id, cleanPatch, {
      audit: false,
    });

    const diff = computeChangesDiff(
      existing as unknown as Record<string, unknown>,
      cleanPatch as unknown as Record<string, unknown>
    );
    if (diff) {
      await auditService.record({
        orgId: existing.orgId,
        performedBy: actor?.uid ?? null,
        actionType: 'update',
        targetCollection: 'academic_calendar',
        targetDocId: id,
        changesDiff: diff,
      });
    }

    const updated = await firestoreService.getById('academic_calendar', id);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen takvim kaydı bulunamadı.');
    }
    return updated;
  }
}

export const curriculumService = new CurriculumService();
