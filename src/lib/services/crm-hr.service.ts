// FILE: src/lib/services/crm-hr.service.ts
import {
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { storage } from '@/lib/infra/firebase';
import type {
  CrmLeadDoc,
  HrApplicationDoc,
} from '@/lib/types/domains/ai-crm-media';
import type { ReferralDoc } from '@/lib/types/domains/commerce';
import type { PaginatedResult } from '@/lib/types/primitives';
import { buildCrmExportCsv, type CrmStageKey } from '@/lib/utils/crm-pipeline';
import { AppError } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';

export interface ListCrmLeadsParams {
  stageId?: CrmStageKey | 'all';
  sourceChannel?: string;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface ListCareerApplicationsParams {
  applicationType?: string;
  status?: string;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface ListReferralsParams {
  status?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface UpdateCrmLeadDetailsInput {
  stageId: CrmStageKey;
  nextFollowUpIso?: string | null;
  internalNotes?: string | null;
  leadScore?: number;
  lostReason?: string | null;
}

function matchesLeadSearch(lead: CrmLeadDoc, search: string): boolean {
  if (!search) return true;
  const q = search.toLowerCase();
  const custom = lead.customFields ?? {};
  const orgName =
    typeof custom.organizationName === 'string' ? custom.organizationName : '';
  const refCode =
    typeof custom.referenceCode === 'string' ? custom.referenceCode : '';
  const hay = [
    lead.firstName,
    lead.lastName,
    lead.email,
    lead.phone,
    lead.city,
    lead.gradeOrOrgInfo,
    orgName,
    refCode,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

function matchesHrSearch(app: HrApplicationDoc, search: string): boolean {
  if (!search) return true;
  const q = search.toLowerCase();
  const hay = [
    app.firstName,
    app.lastName,
    app.email,
    app.phone,
    app.city,
    app.university,
    app.department,
    ...(app.subjects ?? []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

export const crmHrService = {
  async listCrmLeadsPaginated(
    params: ListCrmLeadsParams = {}
  ): Promise<PaginatedResult<CrmLeadDoc, QueryDocumentSnapshot<DocumentData>>> {
    const wheres: WhereClause[] = [];
    if (params.sourceChannel && params.sourceChannel !== 'all') {
      wheres.push({
        field: 'sourceChannel',
        op: '==',
        value: params.sourceChannel,
      });
    }

    const res = await firestoreService.getPaginated('crm_leads', {
      where: wheres,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: params.limit ?? 50,
      cursor: params.cursor ?? null,
    });

    const cleanSearch = params.search?.trim() ?? '';
    const filtered = res.items.filter((item) => {
      if (params.stageId && params.stageId !== 'all') {
        const effectiveStage = item.stageId ?? 'new';
        if (effectiveStage !== params.stageId && item.status !== params.stageId) {
          return false;
        }
      }
      return matchesLeadSearch(item, cleanSearch);
    });

    return {
      items: filtered,
      nextCursor: res.nextCursor,
      lastCursor: (res.lastCursor as QueryDocumentSnapshot<DocumentData> | null) ?? null,
      hasMore: res.hasMore,
    };
  },

  async updateCrmLeadDetails(
    leadId: string,
    input: UpdateCrmLeadDetailsInput
  ): Promise<void> {
    const existing = await firestoreService.getById('crm_leads', leadId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'CRM aday kaydı bulunamadı.');
    }

    const existingCustom =
      existing.customFields && typeof existing.customFields === 'object'
        ? existing.customFields
        : {};

    const nextStatus =
      input.stageId === 'won'
        ? 'won'
        : input.stageId === 'lost'
          ? 'lost'
          : 'open';

    const nextCustomFields: Record<string, unknown> = {
      ...existingCustom,
      convertedOrgId:
        typeof existingCustom.convertedOrgId === 'string'
          ? existingCustom.convertedOrgId
          : null,
    };
    if (input.internalNotes !== undefined) {
      nextCustomFields.internalNotes = input.internalNotes?.trim() || null;
    }

    const nextScore =
      typeof input.leadScore === 'number' && Number.isFinite(input.leadScore)
        ? Math.max(0, Math.min(100, Math.round(input.leadScore)))
        : existing.leadScore;

    await firestoreService.update(
      'crm_leads',
      leadId,
      {
        orgId: existing.orgId ?? null,
        stageId: input.stageId,
        status: nextStatus,
        leadScore: nextScore,
        lostReason:
          input.stageId === 'lost' ? input.lostReason?.trim() || null : null,
        nextFollowUpAt: input.nextFollowUpIso
          ? Timestamp.fromDate(new Date(input.nextFollowUpIso))
          : null,
        customFields: nextCustomFields,
      },
      { audit: true }
    );
  },

  async softDeleteCrmLead(leadId: string): Promise<void> {
    const existing = await firestoreService.getById('crm_leads', leadId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Silinecek CRM adayı bulunamadı.');
    }
    await firestoreService.softDelete('crm_leads', leadId, { audit: true });
  },

  exportLeadsCsv(leads: ReadonlyArray<CrmLeadDoc>): void {
    const csv = buildCrmExportCsv(leads);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `crm_leads_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  },

  async listCareerApplicationsPaginated(
    params: ListCareerApplicationsParams = {}
  ): Promise<
    PaginatedResult<HrApplicationDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const res = await firestoreService.getPaginated('hr_applications', {
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit: params.limit ?? 50,
      cursor: params.cursor ?? null,
    });

    const cleanSearch = params.search?.trim() ?? '';
    const filtered = res.items.filter((item) => {
      if (
        params.applicationType &&
        params.applicationType !== 'all' &&
        item.applicationType !== params.applicationType
      ) {
        return false;
      }
      if (params.status && params.status !== 'all') {
        if (params.status === 'new' || params.status === 'submitted') {
          if (item.status !== 'new' && item.status !== 'submitted') return false;
        } else if (item.status !== params.status) {
          return false;
        }
      }
      return matchesHrSearch(item, cleanSearch);
    });

    return {
      items: filtered,
      nextCursor: res.nextCursor,
      lastCursor: (res.lastCursor as QueryDocumentSnapshot<DocumentData> | null) ?? null,
      hasMore: res.hasMore,
    };
  },

  async getCareerCvDownloadUrl(storagePath: string): Promise<string> {
    const clean = storagePath.trim();
    if (
      !clean.startsWith('careers/incoming/') ||
      !clean.toLowerCase().endsWith('.pdf') ||
      clean.includes('..')
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Geçersiz CV dosya yolu nedeniyle indirme bağlantısı açılamadı.'
      );
    }
    const fileRef = ref(storage, clean);
    return getDownloadURL(fileRef);
  },

  async listReferralsPaginated(
    params: ListReferralsParams = {}
  ): Promise<PaginatedResult<ReferralDoc, QueryDocumentSnapshot<DocumentData>>> {
    const wheres: WhereClause[] = [];
    if (params.status && params.status !== 'all') {
      wheres.push({ field: 'status', op: '==', value: params.status });
    }
    const res = await firestoreService.getPaginated('referrals', {
      where: wheres,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: params.limit ?? 25,
      cursor: params.cursor ?? null,
    });
    return {
      items: res.items,
      nextCursor: res.nextCursor,
      lastCursor: (res.lastCursor as QueryDocumentSnapshot<DocumentData> | null) ?? null,
      hasMore: res.hasMore,
    };
  },
};
