// FILE: src/lib/utils/crm-pipeline.ts
import type { CrmLeadDoc, HrApplicationDoc } from '@/lib/types/domains/ai-crm-media';

export const CRM_STAGE_ORDER = [
  'new',
  'contacted',
  'demo_scheduled',
  'proposal_sent',
  'won',
  'lost',
] as const;

export type CrmStageKey = (typeof CRM_STAGE_ORDER)[number];

export const HR_STATUS_ORDER = [
  'submitted',
  'new',
  'reviewing',
  'interview',
  'approved',
  'rejected',
  'archived',
] as const;

export interface CrmFunnelStats {
  totalLeads: number;
  openLeadsCount: number;
  newCount: number;
  contactedCount: number;
  demoCount: number;
  proposalCount: number;
  wonCount: number;
  lostCount: number;
  conversionRatePercent: number;
  hotLeadsCount: number;
  byStage: Record<CrmStageKey, number>;
}

export interface HrPipelineStats {
  totalApplications: number;
  pendingReviewCount: number;
  interviewCount: number;
  approvedCount: number;
  rejectedCount: number;
  approvalRatePercent: number;
  byType: Record<string, number>;
}

export function normalizeCrmStage(
  stageId: string | null | undefined,
  status?: string | null
): CrmStageKey {
  if (status === 'won' || stageId === 'won') return 'won';
  if (status === 'lost' || stageId === 'lost') return 'lost';
  if (stageId === 'contacted') return 'contacted';
  if (stageId === 'demo_scheduled') return 'demo_scheduled';
  if (stageId === 'proposal_sent') return 'proposal_sent';
  return 'new';
}

export function computeCrmFunnelStats(
  leads: ReadonlyArray<Pick<CrmLeadDoc, 'stageId' | 'status' | 'leadScore' | 'isDeleted'>>
): CrmFunnelStats {
  const byStage: Record<CrmStageKey, number> = {
    new: 0,
    contacted: 0,
    demo_scheduled: 0,
    proposal_sent: 0,
    won: 0,
    lost: 0,
  };

  let totalLeads = 0;
  let hotLeadsCount = 0;

  for (const lead of leads) {
    if (lead.isDeleted) continue;
    totalLeads += 1;
    const stage = normalizeCrmStage(lead.stageId, lead.status);
    byStage[stage] += 1;
    if ((Number(lead.leadScore) || 0) >= 70 && stage !== 'lost' && stage !== 'won') {
      hotLeadsCount += 1;
    }
  }

  const openLeadsCount =
    byStage.new + byStage.contacted + byStage.demo_scheduled + byStage.proposal_sent;
  const closedCount = byStage.won + byStage.lost;
  const conversionRatePercent =
    closedCount > 0
      ? Math.round((byStage.won / closedCount) * 1000) / 10
      : totalLeads > 0
        ? Math.round((byStage.won / totalLeads) * 1000) / 10
        : 0;

  return {
    totalLeads,
    openLeadsCount,
    newCount: byStage.new,
    contactedCount: byStage.contacted,
    demoCount: byStage.demo_scheduled,
    proposalCount: byStage.proposal_sent,
    wonCount: byStage.won,
    lostCount: byStage.lost,
    conversionRatePercent,
    hotLeadsCount,
    byStage,
  };
}

export function computeHrPipelineStats(
  apps: ReadonlyArray<
    Pick<HrApplicationDoc, 'status' | 'applicationType' | 'isDeleted'>
  >
): HrPipelineStats {
  let totalApplications = 0;
  let pendingReviewCount = 0;
  let interviewCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  const byType: Record<string, number> = {};

  for (const app of apps) {
    if (app.isDeleted) continue;
    totalApplications += 1;
    const typeKey = app.applicationType || 'other';
    byType[typeKey] = (byType[typeKey] ?? 0) + 1;

    switch (app.status) {
      case 'submitted':
      case 'new':
      case 'reviewing':
        pendingReviewCount += 1;
        break;
      case 'interview':
        interviewCount += 1;
        break;
      case 'approved':
        approvedCount += 1;
        break;
      case 'rejected':
        rejectedCount += 1;
        break;
      default:
        break;
    }
  }

  const decided = approvedCount + rejectedCount;
  const approvalRatePercent =
    decided > 0 ? Math.round((approvedCount / decided) * 1000) / 10 : 0;

  return {
    totalApplications,
    pendingReviewCount,
    interviewCount,
    approvedCount,
    rejectedCount,
    approvalRatePercent,
    byType,
  };
}

function sanitizeCrmCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCrmExportCsv(
  leads: ReadonlyArray<CrmLeadDoc>
): string {
  const headers = [
    'ID',
    'Kurum / Bilgi',
    'Kurum Türü',
    'Yetkili Ad Soyad',
    'E-posta',
    'Telefon',
    'Şehir',
    'Aşama',
    'Durum',
    'Puan',
    'Kaynak',
    'Dönüşen Kurum ID',
  ];

  const rows = leads.map((lead) => {
    const custom = lead.customFields ?? {};
    const orgType =
      typeof custom.orgType === 'string' ? custom.orgType : lead.leadType;
    const convertedOrgId =
      lead.orgId ??
      (typeof custom.convertedOrgId === 'string' ? custom.convertedOrgId : '');
    const fullName = `${lead.firstName ?? ''} ${lead.lastName ?? ''}`.trim();
    return [
      lead.id,
      lead.gradeOrOrgInfo ?? '',
      orgType,
      fullName,
      lead.email ?? '',
      lead.phone ?? '',
      lead.city ?? '',
      normalizeCrmStage(lead.stageId, lead.status),
      lead.status,
      lead.leadScore ?? 0,
      lead.sourceChannel,
      convertedOrgId,
    ];
  });

  const lines = [
    headers.map((h) => sanitizeCrmCsvCell(h)).join(','),
    ...rows.map((r) => r.map((cell) => sanitizeCrmCsvCell(cell)).join(',')),
  ];

  return `\uFEFF${lines.join('\r\n')}`;
}
