// FILE: src/lib/services/personality-assessments.service.ts
import {
  type DocumentData,
  type QueryDocumentSnapshot,
  Timestamp,
} from 'firebase/firestore';
import { getFocusonAssessmentMeta } from '@/lib/data/assessments/focuson-assessment-meta';
import {
  type AssessmentEntitlementInput,
  resolveAssessmentAccess,
} from '@/lib/utils/assessment-entitlement';
import { auditService } from '@/lib/services/audit.service';
import { AppError, errorService } from '@/lib/services/error.service';
import {
  firestoreService,
  type WhereClause,
} from '@/lib/services/firestore.service';
import { authStore } from '@/lib/stores/auth.store';
import { AUDIT_ACTION_TYPES, TTL_DAYS } from '@/lib/types/constants';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  type AssessmentEvaluationResult,
  evaluateAssessment,
  validateAssessmentAnswers,
} from '@/lib/utils/assessment-scoring';

export interface ListStudentResponsesFilters {
  templateId?: string | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface SubmitAssessmentResponseInput {
  studentId: string;
  orgId: string | null;
  template: AssessmentTemplateDoc;
  answers: Record<string, unknown>;
  studentName?: string;
  locale?: string;
  isDemo?: boolean;
}

export interface SubmitAssessmentResponseResult {
  responseId: string;
  evaluation: AssessmentEvaluationResult;
}

export interface SaveCoachEvaluationInput {
  responseId: string;
  studentId: string;
  coachId: string;
  orgId: string | null;
  coachEvaluation: string;
  coachDisplayName?: string;
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    const causeMsg =
      err.cause instanceof Error ? err.cause.message.toLowerCase() : '';
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index') ||
      causeMsg.includes('index')
    );
  }
  return err instanceof Error && err.message.toLowerCase().includes('index');
}

function getTimestampMillis(
  ts: AssessmentResponseDoc['completedAt'] | AssessmentTemplateDoc['updatedAt']
): number {
  if (ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return 0;
}

export interface StudentEntitlementContext {
  isDemo: boolean;
  activeCourseOrgId: string | null;
}

export const personalityAssessmentsService = {
  async resolveStudentEntitlement(
    studentId: string,
    ctx: StudentEntitlementContext
  ): Promise<AssessmentEntitlementInput> {
    const base: AssessmentEntitlementInput = {
      tier: 'none',
      hasInstitutionalAccess: Boolean(ctx.activeCourseOrgId),
      isDemo: ctx.isDemo,
    };
    if (!studentId.trim()) {
      return base;
    }
    const res = await firestoreService
      .getPaginated('student_provider_links', {
        where: [
          { field: 'studentId', op: '==', value: studentId },
          { field: 'accessStatus', op: '==', value: 'active' },
        ],
        limit: 20,
        silentOnPermissionDenied: true,
      })
      .catch(() => ({ items: [] as { contextType: string; prepaidTierCode: string | null }[] }));
    let tier: AssessmentEntitlementInput['tier'] = 'none';
    let institutional = base.hasInstitutionalAccess;
    for (const link of res.items) {
      if (link.contextType === 'organization') {
        institutional = true;
      }
      if (link.prepaidTierCode === 'gold') {
        tier = 'gold';
      } else if (link.prepaidTierCode === 'silver' && tier !== 'gold') {
        tier = 'silver';
      }
    }
    return { ...base, tier, hasInstitutionalAccess: institutional };
  },

  async listActiveAssessmentTemplates(
    category: string = 'all'
  ): Promise<AssessmentTemplateDoc[]> {
    const activeOrgId = firestoreService.getActiveActorContext()?.orgId ?? null;

    const [globalRes, orgRes] = await Promise.all([
      firestoreService.getPaginated('assessment_templates', {
        where: [
          { field: 'isActive', op: '==', value: true },
          { field: 'orgId', op: '==', value: null },
        ],
        limit: 100,
      }),
      activeOrgId
        ? firestoreService
            .getPaginated('assessment_templates', {
              where: [
                { field: 'isActive', op: '==', value: true },
                { field: 'orgId', op: '==', value: activeOrgId },
              ],
              limit: 25,
              silentOnPermissionDenied: true,
            })
            .catch(() => ({ items: [] as AssessmentTemplateDoc[] }))
        : Promise.resolve({ items: [] as AssessmentTemplateDoc[] }),
    ]);

    const mergedMap = new Map<string, AssessmentTemplateDoc>();
    for (const tpl of globalRes.items) {
      mergedMap.set(tpl.id, tpl);
    }
    for (const tpl of orgRes.items) {
      mergedMap.set(tpl.id, tpl);
    }

    const items = Array.from(mergedMap.values()).sort(
      (a, b) => {
        const orderA = getFocusonAssessmentMeta(a.code)?.sequenceOrder ?? 999;
        const orderB = getFocusonAssessmentMeta(b.code)?.sequenceOrder ?? 999;
        if (orderA !== orderB) {
          return orderA - orderB;
        }
        return (
          getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt)
        );
      }
    );

    if (category && category !== 'all') {
      return items.filter((tpl) => tpl.category === category);
    }
    return items;
  },

  async listStudentResponsesPaginated(
    studentId: string,
    filters: ListStudentResponsesFilters = {}
  ): Promise<
    PaginatedResult<AssessmentResponseDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    if (!studentId.trim()) {
      return {
        items: [],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      };
    }

    const safeLimit = Math.min(50, Math.max(1, filters.limit ?? 25));

    // İlk yüklemede tek alanlı studentId sorgusu + bellek içi completedAt DESC sıralaması kullanılır.
    // Böylece composite index eksikliği durumunda FAILED_PRECONDITION / error_logs gürültüsü oluşmaz.
    if (!filters.cursor) {
      const res = await firestoreService.getPaginated('assessment_responses', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit: 50,
      });

      const filtered = res.items
        .filter((item) =>
          filters.templateId && filters.templateId !== 'all'
            ? item.templateId === filters.templateId
            : true
        )
        .sort(
          (a, b) =>
            getTimestampMillis(b.completedAt) -
            getTimestampMillis(a.completedAt)
        )
        .slice(0, safeLimit);

      return {
        items: filtered,
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      };
    }

    const whereClauses: WhereClause[] = [
      { field: 'studentId', op: '==', value: studentId },
    ];
    if (filters.templateId && filters.templateId !== 'all') {
      whereClauses.push({
        field: 'templateId',
        op: '==',
        value: filters.templateId,
      });
    }

    try {
      return await firestoreService.getPaginated('assessment_responses', {
        where: whereClauses,
        orderBy: [{ field: 'completedAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor,
      });
    } catch (error) {
      if (!isMissingIndexError(error)) {
        throw error;
      }

      const fallback = await firestoreService.getPaginated(
        'assessment_responses',
        {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          limit: 50,
        }
      );

      const filtered = fallback.items
        .filter((item) =>
          filters.templateId && filters.templateId !== 'all'
            ? item.templateId === filters.templateId
            : true
        )
        .sort(
          (a, b) =>
            getTimestampMillis(b.completedAt) -
            getTimestampMillis(a.completedAt)
        )
        .slice(0, safeLimit);

      return {
        items: filtered,
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      };
    }
  },

  async resolveTemplatesForResponses(
    activeTemplates: readonly AssessmentTemplateDoc[],
    responses: readonly AssessmentResponseDoc[]
  ): Promise<Record<string, AssessmentTemplateDoc>> {
    const map: Record<string, AssessmentTemplateDoc> = {};
    for (const tpl of activeTemplates) {
      map[tpl.id] = tpl;
    }

    const missingIds = Array.from(
      new Set(
        responses
          .map((res) => res.templateId)
          .filter((id) => Boolean(id) && !map[id])
      )
    ).slice(0, 20);

    if (missingIds.length > 0) {
      const fetched = await Promise.all(
        missingIds.map((id) =>
          firestoreService
            .getById('assessment_templates', id, {
              silentOnPermissionDenied: true,
            })
            .catch(() => null)
        )
      );
      for (const tpl of fetched) {
        if (tpl) {
          map[tpl.id] = tpl;
        }
      }
    }

    return map;
  },

  async submitStudentAssessmentResponse(
    input: SubmitAssessmentResponseInput
  ): Promise<SubmitAssessmentResponseResult> {
    if (!input.studentId.trim()) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Envanteri göndermek için oturum açmanız gerekir.'
      );
    }

    const entitlement = await this.resolveStudentEntitlement(input.studentId, {
      isDemo: input.isDemo ?? false,
      activeCourseOrgId: input.orgId,
    });
    if (!resolveAssessmentAccess(input.template, entitlement).unlocked) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Bu envanter mevcut paketinizin kapsamında değil.'
      );
    }

    const validation = validateAssessmentAnswers(input.template, input.answers);
    if (!validation.valid) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Lütfen envanterdeki tüm soruları eksiksiz yanıtlayın.'
      );
    }

    const evaluation = evaluateAssessment(input.template, input.answers, {
      studentName: input.studentName,
      locale: input.locale,
    });

    const responseId = await firestoreService.create(
      'assessment_responses',
      {
        templateId: input.template.id,
        templateVersion: input.template.version,
        studentId: input.studentId,
        orgId: input.orgId ?? null,
        answers: input.answers,
        dimensionScores: evaluation.dimensionScores,
        totalScore: evaluation.totalScore,
        resultLabel: evaluation.resultLabel,
        aiInsight: null,
        coachEvaluation: null,
        completedAt: Timestamp.now(),
      },
      { audit: false }
    );

    if (
      input.template.category === 'learning_style' &&
      evaluation.resultLabel.trim()
    ) {
      const existingUser = await firestoreService
        .getById('users', input.studentId)
        .catch(() => null);
      if (existingUser) {
        await firestoreService.update(
          'users',
          input.studentId,
          {
            studentProfile: {
              ...(existingUser.studentProfile ?? {}),
              learningStyle: evaluation.resultLabel.trim(),
            },
          },
          { audit: false }
        );
        await authStore.refreshIdentity();
      }
    }

    await auditService.record({
      orgId: input.orgId ?? null,
      performedBy: input.studentId,
      actionType: AUDIT_ACTION_TYPES.CREATE,
      targetCollection: 'assessment_responses',
      targetDocId: responseId,
      changesDiff: {
        templateId: {
          from: null,
          to: input.template.id,
          before: null,
          after: input.template.id,
        },
        resultLabel: {
          from: null,
          to: evaluation.resultLabel,
          before: null,
          after: evaluation.resultLabel,
        },
      },
    });

    return { responseId, evaluation };
  },

  async saveCoachAssessmentEvaluation(
    input: SaveCoachEvaluationInput
  ): Promise<void> {
    if (!input.coachId.trim()) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Değerlendirme kaydetmek için oturum açmanız gerekir.'
      );
    }

    const cleanEvaluation = input.coachEvaluation.trim();
    if (!cleanEvaluation) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Koç değerlendirme metni boş bırakılamaz.'
      );
    }

    const existing = await firestoreService.getById(
      'assessment_responses',
      input.responseId
    );
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Envanter yanıt kaydı bulunamadı.');
    }
    if (existing.studentId !== input.studentId) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Bu envanter yanıtı seçili öğrenciye ait değil.'
      );
    }

    await firestoreService.update(
      'assessment_responses',
      input.responseId,
      { coachEvaluation: cleanEvaluation },
      { audit: false }
    );

    await auditService.record({
      orgId: input.orgId ?? null,
      performedBy: input.coachId,
      actionType: AUDIT_ACTION_TYPES.UPDATE,
      targetCollection: 'assessment_responses',
      targetDocId: input.responseId,
      changesDiff: {
        coachEvaluation: {
          from: existing.coachEvaluation ?? null,
          to: cleanEvaluation,
          before: existing.coachEvaluation ?? null,
          after: cleanEvaluation,
        },
      },
    });

    try {
      const now = Timestamp.now();
      const expiresAt = Timestamp.fromMillis(
        Date.now() + TTL_DAYS.notifications * 86_400_000
      );
      await firestoreService.create('notifications', {
        userId: input.studentId,
        orgId: input.orgId ?? null,
        notifType: 'assessment_evaluated',
        title: 'Kişilik Envanterin Değerlendirildi',
        message: `${input.coachDisplayName ? `${input.coachDisplayName} ` : 'Koçun '}çözdüğün envanter için PDR değerlendirme notunu ekledi.`,
        actionLink: '/ogrenci/kisilik-analizleri',
        isRead: false,
        createdAt: now,
        expiresAt,
      });
    } catch (error) {
      void errorService.capture(error, {
        userId: input.coachId,
        collection: 'notifications',
        operation: 'personalityAssessmentsService.saveCoachAssessmentEvaluation',
      });
    }
  },
};
