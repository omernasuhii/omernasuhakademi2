// FILE: src/lib/services/parent-reports-assessments.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { AppError } from '@/lib/services/error.service';
import {
  firestoreService,
  type WhereClause,
} from '@/lib/services/firestore.service';
import { FAMILY_LINK_STATUSES } from '@/lib/types/constants';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
  PeriodicReportDoc,
} from '@/lib/types/domains/academic';
import type {
  FamilyLinkDoc,
  FamilyPermissions,
} from '@/lib/types/domains/identity';
import type { FirestoreTimestamp } from '@/lib/types/primitives';

export type ParentAssessmentPermissionKey = keyof FamilyPermissions;

export interface ParentReportsSummaryStats {
  totalSharedReports: number;
  weeklyReportsCount: number;
  monthlyReportsCount: number;
  pdfReadyCount: number;
}

export interface ParentSharedReportsBundle {
  items: PeriodicReportDoc[];
  stats: ParentReportsSummaryStats;
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

/**
 * Veliye Sadeleştirilmiş PDR DTO:
 * Çocuğun ham tekil soru yanıtları (`answers`) baskı oluşturmaması için
 * kesinlikle bu DTO'ya dahil edilmez.
 */
export interface ParentAssessmentSummaryItem {
  id: string;
  templateId: string;
  templateTitle: string;
  category: string;
  completedAt: FirestoreTimestamp;
  resultLabel: string | null;
  totalScore: number | null;
  dimensionScores: Record<string, number>;
  coachEvaluation: string | null;
  aiInsight: string | null;
}

export interface ParentAssessmentsSummaryStats {
  completedCount: number;
  dominantLearningStyle: string | null;
  coachEvaluatedCount: number;
}

export interface ParentAssessmentsBundle {
  items: ParentAssessmentSummaryItem[];
  stats: ParentAssessmentsSummaryStats;
  templates: Array<{ id: string; title: string; category: string }>;
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

function assertVerifiedParentAccess(
  familyLink: FamilyLinkDoc | null | undefined,
  requiredPermission?: ParentAssessmentPermissionKey
): FamilyLinkDoc {
  if (
    !familyLink ||
    familyLink.isDeleted ||
    familyLink.status !== FAMILY_LINK_STATUSES.ACTIVE
  ) {
    throw new AppError(
      'PARENT_LINK_NOT_ACTIVE',
      'Bu verileri görüntülemek için onaylı bir veli bağlantısı gereklidir.',
      'warning'
    );
  }
  if (!familyLink.kvkkConsent?.accepted) {
    throw new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Öğrenci verilerine erişmek için KVKK açık rıza onayı zorunludur.',
      'warning'
    );
  }
  if (requiredPermission && !familyLink.permissions?.[requiredPermission]) {
    throw new AppError(
      'PARENT_PERMISSION_RESTRICTED',
      'Öğrenci bu modül için veli paylaşım iznini kapatmıştır.',
      'warning',
      { requiredPermission }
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

function getTimestampMillis(
  ts: FirestoreTimestamp | null | undefined
): number {
  if (ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return 0;
}

function pickDominantLearningStyle(
  items: ParentAssessmentSummaryItem[]
): string | null {
  const learningItem = items.find((item) => {
    const hay = `${item.category} ${item.templateTitle}`.toLocaleLowerCase(
      'tr-TR'
    );
    return (
      (hay.includes('öğrenme') ||
        hay.includes('learning') ||
        hay.includes('stil') ||
        hay.includes('vark')) &&
      Boolean(item.resultLabel?.trim())
    );
  });
  if (learningItem?.resultLabel?.trim()) {
    return learningItem.resultLabel.trim();
  }
  const firstWithLabel = items.find((item) => Boolean(item.resultLabel?.trim()));
  return firstWithLabel?.resultLabel?.trim() ?? null;
}

export const parentReportsAssessmentsService = {
  /**
   * Yalnızca koç tarafından veliyle paylaşılmış (`sentToParentAt != null`)
   * haftalık ve aylık değerlendirme raporlarını imleç tabanlı sayfalama ile getirir.
   */
  async listParentSharedReportsPaginated(
    familyLink: FamilyLinkDoc,
    filters: {
      periodType?: 'weekly' | 'monthly' | 'all';
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    } = {}
  ): Promise<ParentSharedReportsBundle> {
    const verified = assertVerifiedParentAccess(familyLink);
    const studentId = verified.studentUserId;
    const safeLimit = Math.min(50, Math.max(1, filters.limit ?? 25));

    let rawItems: PeriodicReportDoc[] = [];
    let nextCursor: QueryDocumentSnapshot<DocumentData> | null = null;
    let hasMore = false;

    try {
      const page = await firestoreService.getPaginated('periodic_reports', {
        where: [
          { field: 'studentId', op: '==', value: studentId },
          { field: 'sentToParentAt', op: '!=', value: null },
        ],
        orderBy: [{ field: 'sentToParentAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
      rawItems = page.items;
      nextCursor = page.lastCursor;
      hasMore = page.hasMore;
    } catch (err) {
      if (!isMissingIndexError(err)) {
        throw err;
      }
      const fallback = await firestoreService.getPaginated('periodic_reports', {
        where: [
          { field: 'studentId', op: '==', value: studentId },
          { field: 'sentToParentAt', op: '!=', value: null },
        ],
        limit: 50,
      });
      rawItems = [...fallback.items].sort(
        (a, b) =>
          getTimestampMillis(b.sentToParentAt ?? b.createdAt) -
          getTimestampMillis(a.sentToParentAt ?? a.createdAt)
      );
      nextCursor = null;
      hasMore = false;
    }

    // Kesin savunmacı kilit: paylaşılmamış taslak raporlar veliye asla dönmez
    const sharedOnly = rawItems.filter((report) => report.sentToParentAt !== null);

    const weeklyReportsCount = sharedOnly.filter(
      (r) => r.periodType === 'weekly'
    ).length;
    const monthlyReportsCount = sharedOnly.filter(
      (r) => r.periodType === 'monthly'
    ).length;
    const pdfReadyCount = sharedOnly.filter((r) =>
      Boolean(r.pdfDownloadUrl)
    ).length;

    const filtered =
      filters.periodType && filters.periodType !== 'all'
        ? sharedOnly.filter((r) => r.periodType === filters.periodType)
        : sharedOnly;

    return {
      items: filtered,
      stats: {
        totalSharedReports: sharedOnly.length,
        weeklyReportsCount,
        monthlyReportsCount,
        pdfReadyCount,
      },
      nextCursor,
      hasMore,
    };
  },

  /**
   * KVKK ve `canViewPsychologyReports` izni doğrulanmış veli için çocuğun
   * tamamlanmış kişilik/öğrenme analizlerini ham yanıtlar olmadan özet DTO olarak getirir.
   */
  async listParentAssessmentSummariesPaginated(
    familyLink: FamilyLinkDoc,
    filters: {
      templateId?: string | 'all';
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    } = {}
  ): Promise<ParentAssessmentsBundle> {
    const verified = assertVerifiedParentAccess(
      familyLink,
      'canViewPsychologyReports'
    );
    const studentId = verified.studentUserId;
    const safeLimit = Math.min(50, Math.max(1, filters.limit ?? 25));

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

    const fetchResponses = async (): Promise<{
      items: AssessmentResponseDoc[];
      lastCursor: QueryDocumentSnapshot<DocumentData> | null;
      hasMore: boolean;
    }> => {
      try {
        const page = await firestoreService.getPaginated('assessment_responses', {
          where: whereClauses,
          orderBy: [{ field: 'completedAt', direction: 'desc' }],
          limit: safeLimit,
          cursor: filters.cursor ?? null,
        });
        return {
          items: page.items,
          lastCursor: page.lastCursor,
          hasMore: page.hasMore,
        };
      } catch (err) {
        if (!isMissingIndexError(err)) {
          throw err;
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
        return { items: filtered, lastCursor: null, hasMore: false };
      }
    };

    const fetchTemplates = async (): Promise<AssessmentTemplateDoc[]> => {
      const res = await firestoreService
        .getPaginated('assessment_templates', {
          where: [
            { field: 'isActive', op: '==', value: true },
            { field: 'orgId', op: '==', value: null },
          ],
          limit: 50,
        })
        .catch(() => ({ items: [] as AssessmentTemplateDoc[] }));
      return res.items;
    };

    const [responsesPage, activeTemplates] = await Promise.all([
      fetchResponses(),
      fetchTemplates(),
    ]);

    const templateMap = new Map<string, AssessmentTemplateDoc>();
    for (const tpl of activeTemplates) {
      templateMap.set(tpl.id, tpl);
    }

    // Yalnızca özet alanlar — `answers` kesinlikle dışarıda bırakılır
    const summaryItems: ParentAssessmentSummaryItem[] = responsesPage.items.map(
      (resp) => {
        const tpl = templateMap.get(resp.templateId);
        return {
          id: resp.id,
          templateId: resp.templateId,
          templateTitle: tpl?.title ?? resp.templateId,
          category: tpl?.category ?? 'personality',
          completedAt: resp.completedAt,
          resultLabel: resp.resultLabel ?? null,
          totalScore:
            typeof resp.totalScore === 'number' ? resp.totalScore : null,
          dimensionScores:
            resp.dimensionScores && typeof resp.dimensionScores === 'object'
              ? { ...resp.dimensionScores }
              : {},
          coachEvaluation: resp.coachEvaluation ?? null,
          aiInsight: resp.aiInsight ?? null,
        };
      }
    );

    const coachEvaluatedCount = summaryItems.filter((item) =>
      Boolean(item.coachEvaluation?.trim())
    ).length;

    const templateOptionsMap = new Map<
      string,
      { id: string; title: string; category: string }
    >();
    for (const item of summaryItems) {
      if (!templateOptionsMap.has(item.templateId)) {
        templateOptionsMap.set(item.templateId, {
          id: item.templateId,
          title: item.templateTitle,
          category: item.category,
        });
      }
    }

    return {
      items: summaryItems,
      stats: {
        completedCount: summaryItems.length,
        dominantLearningStyle: pickDominantLearningStyle(summaryItems),
        coachEvaluatedCount,
      },
      templates: Array.from(templateOptionsMap.values()),
      nextCursor: responsesPage.lastCursor,
      hasMore: responsesPage.hasMore,
    };
  },
};
