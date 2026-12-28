// FILE: src/lib/utils/super-admin-preview.ts
import { Timestamp } from 'firebase/firestore';
import {
  FAMILY_LINK_STATUSES,
  FAMILY_RELATION_TYPES,
  ORG_STATUSES,
  ORG_TYPES,
  type OrgType,
} from '@/lib/types/constants';
import type {
  FamilyLinkDoc,
  OrganizationDoc,
} from '@/lib/types/domains/identity';

const PREVIEW_ORG_ID_PREFIX = 'super_admin_preview_';

const PREVIEW_ORG_LABELS: Record<OrgType, string> = {
  [ORG_TYPES.INSTITUTION]: 'Süper Admin Önizleme Kurumu',
  [ORG_TYPES.COACHING_OFFICE]: 'Süper Admin Önizleme Koçluk Ofisi',
  [ORG_TYPES.LIBRARY]: 'Süper Admin Önizleme Kütüphanesi',
  [ORG_TYPES.PUBLISHER]: 'Süper Admin Önizleme Yayınevi',
  [ORG_TYPES.BOOKSTORE]: 'Süper Admin Önizleme Mağazası',
  [ORG_TYPES.HQ]: 'FocusON Genel Merkez',
};

export function isSuperAdminPreviewOrgId(orgId: string | null | undefined): boolean {
  return Boolean(orgId && orgId.startsWith(PREVIEW_ORG_ID_PREFIX));
}

export function createSuperAdminPreviewOrg(
  orgType: OrgType,
  ownerUserId: string
): OrganizationDoc {
  const now = Timestamp.now();
  const id = `${PREVIEW_ORG_ID_PREFIX}${orgType}`;
  return {
    id,
    slug: `preview-${orgType}`,
    name: PREVIEW_ORG_LABELS[orgType] ?? 'Süper Admin Önizleme Bağlamı',
    orgType,
    status: ORG_STATUSES.ACTIVE,
    ownerUserId: ownerUserId || 'super_admin',
    parentOrgId: null,
    city: 'İstanbul',
    district: 'Merkez',
    geoLat: null,
    geoLng: null,
    isDiscoverable: true,
    shipsNationwide: true,
    antiPoachingEnabled: false,
    allowExternalCoachingSales: true,
    branding: {
      logoUrl: null,
    },
    contact: {},
    enabledModules: {
      coaching: true,
      turnstile: true,
      library: true,
      bookstore: true,
      publisher: true,
      exams: true,
      ai: true,
      events: true,
      courses: true,
      finance: true,
    },
    license: {
      planId: 'SUPER_ADMIN',
      maxStudents: 500,
      activeStudentCount: 0,
      maxProducts: 500,
      maxSeats: 200,
      maxStaff: 100,
      aiMonthlyQuota: 10000,
      expiresAt: null,
    },
    financialConfig: {
      billingModel: 'enterprise',
      monthlyFee: 0,
      commissionRate: 0,
      isVerified: true,
    },
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function createSuperAdminPreviewFamilyLink(
  superAdminUid: string,
  studentUid?: string,
  studentFullName?: string
): FamilyLinkDoc {
  const now = Timestamp.now();
  const targetStudentId = studentUid?.trim() || superAdminUid || 'super_admin_preview_student';
  const resolvedName = studentFullName?.trim() || 'Süper Admin Önizleme Öğrencisi';
  return {
    id: `${superAdminUid}_${targetStudentId}`,
    parentUserId: superAdminUid,
    studentUserId: targetStudentId,
    orgId: null,
    relationType: FAMILY_RELATION_TYPES.GUARDIAN,
    status: FAMILY_LINK_STATUSES.ACTIVE,
    kvkkConsent: {
      accepted: true,
      acceptedAt: new Date().toISOString().slice(0, 10),
      policyVersion: 'super_admin_bypass',
    },
    permissions: {
      canViewExams: true,
      canViewPrograms: true,
      canViewPsychologyReports: true,
      canViewTurnstileLogs: true,
      canManagePayments: true,
    },
    studentSnapshot: {
      uid: targetStudentId,
      fullName: resolvedName,
      firstName: resolvedName,
      lastName: '',
    },
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: now,
    updatedAt: now,
  };
}
