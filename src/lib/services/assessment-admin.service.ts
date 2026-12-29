// FILE: src/lib/services/assessment-admin.service.ts
import {
  collection,
  type DocumentData,
  getCountFromServer,
  query,
  type QueryDocumentSnapshot,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type {
  AssessmentQuestion,
  AssessmentResponseDoc,
  AssessmentResultRule,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  type AssessmentCategory,
  type AssessmentScoringMode,
  validateAssessmentTemplate,
} from '@/lib/utils/assessment-scoring';
import { loadFocusonAssessmentTemplates } from '@/lib/data/assessments/load-focuson-assessments';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';

export interface ListAssessmentTemplatesFilters {
  category?: AssessmentCategory | 'all';
  scoringMode?: AssessmentScoringMode | 'all';
  activeOnly?: boolean;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface CreateAssessmentTemplateInput {
  code: string;
  title: string;
  description?: string | null;
  category: AssessmentCategory | string;
  scoringMode: AssessmentScoringMode | string;
  questions: AssessmentQuestion[];
  resultRules: AssessmentResultRule[];
  aiPromptTemplate?: string | null;
  isActive: boolean;
}

export type UpdateAssessmentTemplatePatch = Partial<CreateAssessmentTemplateInput>;

export interface TemplateUpdateResult {
  version: number;
  versionIncremented: boolean;
}

function normalizeCode(code: string): string {
  return code.trim().toLowerCase();
}

function normalizeQuestions(
  questions: AssessmentQuestion[]
): AssessmentQuestion[] {
  return [...questions]
    .sort((a, b) => a.order - b.order)
    .map((q, index) => ({
      id: q.id.trim(),
      order: index + 1,
      text: q.text.trim(),
      questionType: q.questionType,
      ...(q.dimensionKey?.trim() ? { dimensionKey: q.dimensionKey.trim() } : {}),
      ...(q.reverseScored ? { reverseScored: true } : {}),
      ...(q.options && q.options.length > 0
        ? {
            options: q.options.map((opt) => ({
              value: opt.value,
              label: opt.label.trim(),
              ...(typeof opt.scoreWeight === 'number' &&
              Number.isFinite(opt.scoreWeight)
                ? { scoreWeight: opt.scoreWeight }
                : {}),
              ...(opt.dimensionKey?.trim()
                ? { dimensionKey: opt.dimensionKey.trim() }
                : {}),
            })),
          }
        : {}),
    }));
}

function normalizeResultRules(
  rules: AssessmentResultRule[]
): AssessmentResultRule[] {
  return rules.map((r) => ({
    id: r.id.trim(),
    ...(r.dimensionKey?.trim() ? { dimensionKey: r.dimensionKey.trim() } : {}),
    minScore: Number(r.minScore),
    maxScore: Number(r.maxScore),
    label: r.label.trim(),
    interpretation: r.interpretation.trim(),
    ...(r.recommendedAction?.trim()
      ? { recommendedAction: r.recommendedAction.trim() }
      : {}),
  }));
}

function hasStructuralChange(
  existing: AssessmentTemplateDoc,
  nextQuestions: AssessmentQuestion[],
  nextScoringMode: string,
  nextResultRules: AssessmentResultRule[]
): boolean {
  if (existing.scoringMode !== nextScoringMode) {
    return true;
  }
  const prevQ = JSON.stringify(normalizeQuestions(existing.questions ?? []));
  const currQ = JSON.stringify(normalizeQuestions(nextQuestions));
  if (prevQ !== currQ) {
    return true;
  }
  const prevR = JSON.stringify(normalizeResultRules(existing.resultRules ?? []));
  const currR = JSON.stringify(normalizeResultRules(nextResultRules));
  return prevR !== currR;
}

export interface FocusonSyncSummary {
  created: number;
  skipped: number;
  total: number;
}

export const assessmentAdminService = {
  /**
   * 45 FocusON envanter şablonunu deterministik ID (`tpl_<code>`) ile
   * idempotent biçimde yükler; mevcut olanları tekrar yazmaz.
   */
  async syncFocusonMasterTemplates(): Promise<FocusonSyncSummary> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Envanter senkronizasyonu için oturum açmanız gerekir.'
      );
    }
    const templates = await loadFocusonAssessmentTemplates();
    let created = 0;
    let skipped = 0;
    for (const tpl of templates) {
      const existing = await firestoreService.getById(
        'assessment_templates',
        tpl.id
      );
      if (existing) {
        skipped += 1;
        continue;
      }
      await firestoreService.setWithId('assessment_templates', tpl.id, {
        orgId: null,
        code: tpl.code,
        title: tpl.title,
        description: tpl.description,
        category: tpl.category,
        version: tpl.version,
        scoringMode: tpl.scoringMode,
        questions: tpl.questions,
        resultRules: tpl.resultRules,
        aiPromptTemplate: tpl.aiPromptTemplate,
        isActive: tpl.isActive,
        createdBy: actor.uid,
      });
      created += 1;
    }
    return { created, skipped, total: templates.length };
  },

  async listTemplatesPaginated(
    filters: ListAssessmentTemplatesFilters = {}
  ): Promise<
    PaginatedResult<AssessmentTemplateDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [];

    // Send at most 1 equality filter alongside (isDeleted, updatedAt DESC)
    // to match firestore.indexes.json cleanly without combinatorial index bloat.
    if (filters.category && filters.category !== 'all') {
      whereClauses.push({
        field: 'category',
        op: '==',
        value: filters.category,
      });
    } else if (filters.scoringMode && filters.scoringMode !== 'all') {
      whereClauses.push({
        field: 'scoringMode',
        op: '==',
        value: filters.scoringMode,
      });
    } else if (filters.activeOnly) {
      whereClauses.push({
        field: 'isActive',
        op: '==',
        value: true,
      });
    }

    const res = await firestoreService.getPaginated('assessment_templates', {
      where: whereClauses,
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      cursor: filters.cursor ?? null,
      limit: filters.limit ?? 25,
    });

    const searchTerm = filters.search?.trim().toLowerCase() ?? '';
    const filteredItems = res.items.filter((item) => {
      if (
        filters.category &&
        filters.category !== 'all' &&
        item.category !== filters.category
      ) {
        return false;
      }
      if (
        filters.scoringMode &&
        filters.scoringMode !== 'all' &&
        item.scoringMode !== filters.scoringMode
      ) {
        return false;
      }
      if (filters.activeOnly && !item.isActive) {
        return false;
      }
      if (searchTerm) {
        const haystack =
          `${item.code} ${item.title} ${item.description ?? ''}`.toLowerCase();
        if (!haystack.includes(searchTerm)) {
          return false;
        }
      }
      return true;
    });

    return {
      ...res,
      items: filteredItems,
    };
  },

  async getResponseCountsByTemplates(
    templateIds: readonly string[]
  ): Promise<Record<string, number>> {
    const uniqueIds = Array.from(
      new Set(templateIds.map((id) => id.trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0) {
      return {};
    }

    const counts: Record<string, number> = {};
    const chunkSize = 10;

    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const slice = uniqueIds.slice(i, i + chunkSize);
      const settled = await Promise.all(
        slice.map(async (templateId) => {
          try {
            const q = query(
              collection(db, 'assessment_responses'),
              where('templateId', '==', templateId)
            );
            const snap = await getCountFromServer(q);
            return [templateId, snap.data().count] as const;
          } catch {
            return [templateId, 0] as const;
          }
        })
      );
      for (const [id, count] of settled) {
        counts[id] = count;
      }
    }

    return counts;
  },

  async checkTemplateCodeUnique(
    code: string,
    excludeId?: string
  ): Promise<{
    available: boolean;
    conflictingTemplate: AssessmentTemplateDoc | null;
  }> {
    const cleanCode = normalizeCode(code);
    if (!cleanCode) {
      return { available: false, conflictingTemplate: null };
    }

    const res = await firestoreService.getPaginated('assessment_templates', {
      where: [{ field: 'code', op: '==', value: cleanCode }],
      limit: 5,
    });

    const conflict =
      res.items.find((item) => item.id !== excludeId) ?? null;

    return {
      available: conflict === null,
      conflictingTemplate: conflict,
    };
  },

  async createTemplate(
    input: CreateAssessmentTemplateInput
  ): Promise<string> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Şablon oluşturmak için oturum açmanız gerekir.'
      );
    }

    const cleanCode = normalizeCode(input.code);
    const normalizedQuestions = normalizeQuestions(input.questions);
    const normalizedRules = normalizeResultRules(input.resultRules);

    const validation = validateAssessmentTemplate({
      code: cleanCode,
      title: input.title,
      description: input.description ?? null,
      category: input.category,
      scoringMode: input.scoringMode,
      questions: normalizedQuestions,
      resultRules: normalizedRules,
      aiPromptTemplate: input.aiPromptTemplate ?? null,
    });

    if (!validation.valid) {
      throw new AppError(
        'INVALID_ARGUMENT',
        validation.issues[0]?.message ?? 'Şablon doğrulama hatası.'
      );
    }

    const uniqueness = await this.checkTemplateCodeUnique(cleanCode);
    if (!uniqueness.available) {
      throw new AppError(
        'ALREADY_EXISTS',
        `Bu şablon kodu (${cleanCode}) başka bir aktif envanterde kullanılıyor.`
      );
    }

    return firestoreService.create('assessment_templates', {
      orgId: null,
      code: cleanCode,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      category: input.category,
      version: 1,
      scoringMode: input.scoringMode,
      questions: normalizedQuestions,
      resultRules: normalizedRules,
      aiPromptTemplate: input.aiPromptTemplate?.trim() || null,
      isActive: Boolean(input.isActive),
      createdBy: actor.uid,
    });
  },

  async updateTemplate(
    id: string,
    patch: UpdateAssessmentTemplatePatch
  ): Promise<TemplateUpdateResult> {
    const existing = await firestoreService.getById('assessment_templates', id);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Güncellenecek test şablonu bulunamadı.');
    }

    const nextCode =
      patch.code !== undefined ? normalizeCode(patch.code) : existing.code;
    const nextTitle =
      patch.title !== undefined ? patch.title : existing.title;
    const nextDescription =
      patch.description !== undefined
        ? patch.description?.trim() || null
        : existing.description;
    const nextCategory =
      patch.category !== undefined ? patch.category : existing.category;
    const nextScoringMode =
      patch.scoringMode !== undefined
        ? patch.scoringMode
        : existing.scoringMode;
    const nextQuestions =
      patch.questions !== undefined
        ? normalizeQuestions(patch.questions)
        : existing.questions;
    const nextResultRules =
      patch.resultRules !== undefined
        ? normalizeResultRules(patch.resultRules)
        : existing.resultRules;
    const nextAiPrompt =
      patch.aiPromptTemplate !== undefined
        ? patch.aiPromptTemplate?.trim() || null
        : existing.aiPromptTemplate;

    const validation = validateAssessmentTemplate({
      code: nextCode,
      title: nextTitle,
      description: nextDescription,
      category: nextCategory,
      scoringMode: nextScoringMode,
      questions: nextQuestions,
      resultRules: nextResultRules,
      aiPromptTemplate: nextAiPrompt,
    });

    if (!validation.valid) {
      throw new AppError(
        'INVALID_ARGUMENT',
        validation.issues[0]?.message ?? 'Şablon doğrulama hatası.'
      );
    }

    if (nextCode !== existing.code) {
      const uniqueness = await this.checkTemplateCodeUnique(nextCode, id);
      if (!uniqueness.available) {
        throw new AppError(
          'ALREADY_EXISTS',
          `Bu şablon kodu (${nextCode}) başka bir aktif envanterde kullanılıyor.`
        );
      }
    }

    const versionIncremented = hasStructuralChange(
      existing,
      nextQuestions,
      nextScoringMode,
      nextResultRules
    );
    const nextVersion = versionIncremented
      ? existing.version + 1
      : existing.version;

    await firestoreService.update('assessment_templates', id, {
      code: nextCode,
      title: nextTitle.trim(),
      description: nextDescription,
      category: nextCategory,
      scoringMode: nextScoringMode,
      questions: nextQuestions,
      resultRules: nextResultRules,
      aiPromptTemplate: nextAiPrompt,
      version: nextVersion,
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
    });

    return {
      version: nextVersion,
      versionIncremented,
    };
  },

  async duplicateTemplate(
    sourceId: string,
    newCode: string,
    newTitle: string
  ): Promise<string> {
    const source = await firestoreService.getById(
      'assessment_templates',
      sourceId
    );
    if (!source) {
      throw new AppError('NOT_FOUND', 'Kopyalanacak kaynak şablon bulunamadı.');
    }

    return this.createTemplate({
      code: newCode,
      title: newTitle,
      description: source.description,
      category: source.category,
      scoringMode: source.scoringMode,
      questions: source.questions,
      resultRules: source.resultRules,
      aiPromptTemplate: source.aiPromptTemplate,
      isActive: false,
    });
  },

  async toggleTemplateActive(id: string, isActive: boolean): Promise<void> {
    await firestoreService.update('assessment_templates', id, { isActive });
  },

  async softDeleteTemplate(id: string): Promise<void> {
    await firestoreService.softDelete('assessment_templates', id);
  },

  async listTemplateResponsesPaginated(
    templateId: string,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null,
    limit = 25
  ): Promise<
    PaginatedResult<AssessmentResponseDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    return firestoreService.getPaginated('assessment_responses', {
      where: [{ field: 'templateId', op: '==', value: templateId }],
      orderBy: [{ field: 'completedAt', direction: 'desc' }],
      cursor,
      limit,
    });
  },
};
