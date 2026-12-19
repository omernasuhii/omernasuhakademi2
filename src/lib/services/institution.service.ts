// FILE: src/lib/services/institution.service.ts
import {
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auditService } from '@/lib/services/audit.service';
import { AppError } from '@/lib/services/error.service';
import {
  firestoreService,
  type WhereClause,
} from '@/lib/services/firestore.service';
import {
  AUDIT_ACTION_TYPES,
  ROLLUP_SCOPE_TYPES,
  type ExamType,
  type MembershipStatus,
} from '@/lib/types/constants';
import type {
  ExamResultDoc,
  PeriodicReportDoc,
} from '@/lib/types/domains/academic';
import type { AiKnowledgeIndexDoc } from '@/lib/types/domains/ai-crm-media';
import type { SubscriptionDoc } from '@/lib/types/domains/commerce';
import type {
  AcademicCalendarDoc,
  AcademyEventDoc,
  AnnouncementDoc,
  AppointmentDoc,
} from '@/lib/types/domains/engagement';
import type {
  MembershipDoc,
  OrgBranding,
  OrgContact,
  OrganizationDoc,
  ProviderProfileDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import type {
  BranchRoom,
  OrganizationBranchDoc,
  OrganizationClassDoc,
  OrganizationFeedbackDoc,
} from '@/lib/types/domains/institution-publisher';
import type {
  AnalyticsRollupDoc,
  RiskAlertDoc,
} from '@/lib/types/domains/system';
import type { ISODateString, PaginatedResult } from '@/lib/types/primitives';

export interface InstitutionOverviewBundle {
  organization: OrganizationDoc;
  latestRollup: AnalyticsRollupDoc | null;
  branchRollups: AnalyticsRollupDoc[];
  branches: OrganizationBranchDoc[];
  classes: OrganizationClassDoc[];
  activeStudentsCount: number;
  activeStaffCount: number;
  activeCoachLinksCount: number;
  openRiskAlerts: RiskAlertDoc[];
  recentMockExams: ExamResultDoc[];
}

export interface ListOrgMembersFilters {
  roleFilter?: 'students' | 'staff' | 'all';
  branchId?: string | 'all';
  classId?: string | 'all';
  status?: MembershipStatus | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface ListOrgCoachLinksFilters {
  coachId?: string | 'all';
  accessStatus?: string | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface ListOrgMockExamsFilters {
  examType?: ExamType | string | 'all';
  examName?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface UpsertOrgCalendarEventInput {
  id?: string;
  title: string;
  description?: string | null;
  category: string;
  targetAudience: string[];
  startDate: ISODateString;
  endDate: ISODateString;
}

export interface CreateOrgAnnouncementInput {
  title: string;
  summary?: string | null;
  content: string;
  category?: string | null;
  priority: string;
  targetAudience: string[];
  isPinned?: boolean;
  bannerUrl?: string | null;
  actionUrl?: string | null;
}

export interface UpsertOrgBranchInput {
  id?: string;
  name: string;
  city: string;
  district?: string | null;
  address?: string | null;
  phone?: string | null;
  rooms?: BranchRoom[];
  managerUserId?: string | null;
  isActive?: boolean;
}

export interface UpsertOrgClassInput {
  id?: string;
  branchId: string;
  name: string;
  gradeId?: string | null;
  branchCode?: string | null;
  advisorCoachId?: string | null;
  academicYear?: string;
  isActive?: boolean;
}

export interface UpsertOrgAcademyEventInput {
  id?: string;
  title: string;
  description?: string | null;
  category: string;
  targetAudience: string[];
  isOnline: boolean;
  locationText?: string | null;
  meetingUrl?: string | null;
  capacity?: number | null;
  startsAtIso: string;
  endsAtIso: string;
}

export interface UpdateInstitutionSafeProfileInput {
  branding?: Partial<OrgBranding>;
  contact?: Partial<OrgContact>;
  city?: string;
  district?: string | null;
  geoLat?: number | null;
  geoLng?: number | null;
  isDiscoverable?: boolean;
  antiPoachingEnabled?: boolean;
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

class InstitutionService {
  /**
   * 1. getInstitutionOverviewBundle
   * Kurum komuta merkezi: lisans koltuk doluluk, son analitik rollup, açık risk uyarıları ve son denemeler.
   */
  async getInstitutionOverviewBundle(
    orgId: string
  ): Promise<InstitutionOverviewBundle> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) {
      throw new AppError('INVALID_ORG_ID', 'Kurum kimliği geçersiz.', 'warning');
    }

    const [
      orgDoc,
      rollupsPage,
      branchesPage,
      classesPage,
      membersPage,
      coachLinksPage,
      riskAlertsPage,
      examsPage,
    ] = await Promise.all([
      firestoreService.getById('organizations', cleanOrgId),
      firestoreService
        .getPaginated('analytics_rollups', {
          where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
          limit: 30,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as AnalyticsRollupDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
      this.listOrgBranches(cleanOrgId),
      this.listOrgClasses(cleanOrgId),
      firestoreService
        .getPaginated('memberships', {
          where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as MembershipDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
      firestoreService
        .getPaginated('student_provider_links', {
          where: [
            { field: 'orgId', op: '==', value: cleanOrgId },
            { field: 'contextType', op: '==', value: 'organization' },
          ],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as StudentProviderLinkDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
      this.listOrgRiskAlerts(cleanOrgId, 'open'),
      this.listOrgMockExamsPaginated(cleanOrgId, { limit: 15 }),
    ]);

    if (!orgDoc) {
      throw new AppError(
        'ORG_NOT_FOUND',
        `Kurum kaydı (${cleanOrgId}) bulunamadı.`,
        'warning'
      );
    }

    const activeMembers = membersPage.items.filter(
      (m: MembershipDoc) => !m.isDeleted && m.status === 'active'
    );
    const activeStudentsCount = activeMembers.filter(
      (m: MembershipDoc) => m.roleId === 'student'
    ).length;
    const activeStaffCount = activeMembers.filter(
      (m: MembershipDoc) => m.roleId !== 'student' && m.roleId !== 'parent'
    ).length;

    const activeCoachLinksCount = coachLinksPage.items.filter(
      (l: StudentProviderLinkDoc) =>
        l.accessStatus === 'active' && l.providerRole === 'coach'
    ).length;

    const orgRollups = rollupsPage.items
      .filter(
        (r: AnalyticsRollupDoc) =>
          (r.scopeType === ROLLUP_SCOPE_TYPES.ORG ||
            (r.scopeType as string) === 'organization') &&
          r.scopeId === cleanOrgId
      )
      .sort((a: AnalyticsRollupDoc, b: AnalyticsRollupDoc) =>
        b.periodKey.localeCompare(a.periodKey)
      );

    const branchRollups = rollupsPage.items.filter(
      (r: AnalyticsRollupDoc) => r.scopeType === ROLLUP_SCOPE_TYPES.BRANCH
    );

    return {
      organization: orgDoc,
      latestRollup: orgRollups[0] ?? null,
      branchRollups,
      branches: branchesPage,
      classes: classesPage,
      activeStudentsCount,
      activeStaffCount,
      activeCoachLinksCount,
      openRiskAlerts: riskAlertsPage,
      recentMockExams: examsPage.items,
    };
  }

  /**
   * 2. listOrgMembersPaginated
   * Kurum öğrenci veya personel listesini imleç tabanlı sayfalı ve filtreli getirir.
   */
  async listOrgMembersPaginated(
    orgId: string,
    filters: ListOrgMembersFilters = {}
  ): Promise<
    PaginatedResult<MembershipDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }

    const safeLimit = filters.limit ?? 50;
    const whereClauses: WhereClause[] = [
      { field: 'orgId', op: '==', value: cleanOrgId },
    ];

    if (filters.roleFilter === 'students') {
      whereClauses.push({ field: 'roleId', op: '==', value: 'student' });
    }
    if (filters.branchId && filters.branchId !== 'all') {
      whereClauses.push({
        field: 'branchId',
        op: '==',
        value: filters.branchId,
      });
    }
    if (filters.classId && filters.classId !== 'all') {
      whereClauses.push({ field: 'classId', op: '==', value: filters.classId });
    }
    if (filters.status && filters.status !== 'all') {
      whereClauses.push({ field: 'status', op: '==', value: filters.status });
    }

    let page: PaginatedResult<
      MembershipDoc,
      QueryDocumentSnapshot<DocumentData>
    >;
    try {
      page = await firestoreService.getPaginated('memberships', {
        where: whereClauses,
        orderBy: [{ field: 'joinedAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
        enforceActiveOrg: false,
      });
    } catch (err) {
      if (!isMissingIndexError(err)) throw err;
      page = await firestoreService.getPaginated('memberships', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit: 100,
        enforceActiveOrg: false,
      });
    }

    const filteredItems = page.items.filter((m) => {
      if (m.isDeleted) return false;
      if (filters.roleFilter === 'students' && m.roleId !== 'student') {
        return false;
      }
      if (
        filters.roleFilter === 'staff' &&
        (m.roleId === 'student' || m.roleId === 'parent')
      ) {
        return false;
      }
      if (
        filters.branchId &&
        filters.branchId !== 'all' &&
        m.branchId !== filters.branchId
      ) {
        return false;
      }
      if (
        filters.classId &&
        filters.classId !== 'all' &&
        m.classId !== filters.classId
      ) {
        return false;
      }
      if (
        filters.status &&
        filters.status !== 'all' &&
        m.status !== filters.status
      ) {
        return false;
      }
      return true;
    });

    return {
      ...page,
      items: filteredItems,
    };
  }

  /**
   * 3. updateOrgMemberClassBranch
   * Mevcut bir kurum üyesinin yalnızca `branchId` ve `classId` alanlarını günceller.
   */
  async updateOrgMemberClassBranch(
    orgId: string,
    userId: string,
    payload: { branchId: string | null; classId: string | null },
    _actorId: string
  ): Promise<void> {
    const membershipId = `${orgId.trim()}_${userId.trim()}`;
    await firestoreService.update(
      'memberships',
      membershipId,
      {
        branchId: payload.branchId?.trim() || null,
        classId: payload.classId?.trim() || null,
      },
      { orgId: orgId.trim() }
    );
  }

  /**
   * 4. listOrgCoachLinksPaginated
   * Kurum içi öğrenci-koç eşleşmelerini (`contextType == 'organization'`) listeler.
   */
  async listOrgCoachLinksPaginated(
    orgId: string,
    filters: ListOrgCoachLinksFilters = {}
  ): Promise<
    PaginatedResult<
      StudentProviderLinkDoc,
      QueryDocumentSnapshot<DocumentData>
    >
  > {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }

    const whereClauses: WhereClause[] = [
      { field: 'orgId', op: '==', value: cleanOrgId },
      { field: 'contextType', op: '==', value: 'organization' },
    ];
    if (filters.coachId && filters.coachId !== 'all') {
      whereClauses.push({
        field: 'providerId',
        op: '==',
        value: filters.coachId,
      });
    }
    if (filters.accessStatus && filters.accessStatus !== 'all') {
      whereClauses.push({
        field: 'accessStatus',
        op: '==',
        value: filters.accessStatus,
      });
    }

    let page: PaginatedResult<
      StudentProviderLinkDoc,
      QueryDocumentSnapshot<DocumentData>
    >;
    try {
      page = await firestoreService.getPaginated('student_provider_links', {
        where: whereClauses,
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: filters.limit ?? 50,
        cursor: filters.cursor ?? null,
        enforceActiveOrg: false,
      });
    } catch (err) {
      if (!isMissingIndexError(err)) throw err;
      page = await firestoreService.getPaginated('student_provider_links', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit: 100,
        enforceActiveOrg: false,
      });
    }

    const items = page.items.filter((item) => {
      if (item.contextType !== 'organization') return false;
      if (
        filters.coachId &&
        filters.coachId !== 'all' &&
        item.providerId !== filters.coachId
      ) {
        return false;
      }
      if (
        filters.accessStatus &&
        filters.accessStatus !== 'all' &&
        item.accessStatus !== filters.accessStatus
      ) {
        return false;
      }
      return true;
    });

    return {
      ...page,
      items,
    };
  }

  /**
   * Eğitimci profillerini toplu çeker (`affiliatedOrgIds` rozetleri için).
   */
  async getProviderProfilesMap(
    userIds: readonly string[]
  ): Promise<Record<string, ProviderProfileDoc>> {
    const uniqueIds = Array.from(
      new Set(userIds.map((u) => u.trim()).filter(Boolean))
    ).slice(0, 50);
    if (uniqueIds.length === 0) return {};

    const results = await Promise.all(
      uniqueIds.map((uid) =>
        firestoreService.getById('provider_profiles', uid).catch(() => null)
      )
    );

    const map: Record<string, ProviderProfileDoc> = {};
    for (const docItem of results) {
      if (docItem) {
        map[docItem.id] = docItem;
      }
    }
    return map;
  }

  /**
   * 5. listOrgCalendarEvents & upsertOrgCalendarEvent
   * Kurum akademik takvimini (`academic_calendar`) yönetir.
   */
  async listOrgCalendarEvents(orgId: string): Promise<AcademicCalendarDoc[]> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) return [];

    try {
      const page = await firestoreService.getPaginated('academic_calendar', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        orderBy: [{ field: 'startDate', direction: 'asc' }],
        limit: 100,
        enforceActiveOrg: false,
      });
      return page.items;
    } catch {
      const fallback = await firestoreService.getPaginated(
        'academic_calendar',
        {
          where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
          limit: 100,
          enforceActiveOrg: false,
        }
      );
      return [...fallback.items].sort((a, b) =>
        a.startDate.localeCompare(b.startDate)
      );
    }
  }

  async upsertOrgCalendarEvent(
    orgId: string,
    payload: UpsertOrgCalendarEventInput,
    _actorId: string
  ): Promise<string> {
    const cleanOrgId = orgId.trim();
    const docId =
      payload.id?.trim() ||
      `cal_${cleanOrgId}_${payload.startDate}_${Date.now().toString(36)}`;

    await firestoreService.setWithId(
      'academic_calendar',
      docId,
      {
        orgId: cleanOrgId,
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        category: payload.category.trim() || 'mock_exam',
        targetAudience:
          payload.targetAudience.length > 0
            ? payload.targetAudience
            : ['student', 'coach', 'parent'],
        startDate: payload.startDate,
        endDate: payload.endDate || payload.startDate,
      },
      { orgId: cleanOrgId }
    );

    return docId;
  }

  /**
   * 6. listOrgAnnouncementsPaginated & createOrgAnnouncement & archiveOrgAnnouncement
   * Kurum duyurularını (`announcements`) yönetir.
   */
  async listOrgAnnouncementsPaginated(
    orgId: string,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null,
    limit = 30
  ): Promise<
    PaginatedResult<AnnouncementDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }

    try {
      return await firestoreService.getPaginated('announcements', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit,
        cursor,
        enforceActiveOrg: false,
      });
    } catch {
      return firestoreService.getPaginated('announcements', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit,
        enforceActiveOrg: false,
      });
    }
  }

  async createOrgAnnouncement(
    orgId: string,
    payload: CreateOrgAnnouncementInput,
    actorId: string
  ): Promise<string> {
    const cleanOrgId = orgId.trim();
    return firestoreService.create(
      'announcements',
      {
        orgId: cleanOrgId,
        authorId: actorId,
        title: payload.title.trim(),
        summary: payload.summary?.trim() || null,
        content: payload.content.trim(),
        category: payload.category?.trim() || 'general',
        priority: String(payload.priority || 'normal'),
        targetAudience:
          payload.targetAudience.length > 0
            ? payload.targetAudience
            : ['student', 'coach', 'parent'],
        isPinned: Boolean(payload.isPinned),
        bannerUrl: payload.bannerUrl?.trim() || null,
        actionUrl: payload.actionUrl?.trim() || null,
        status: 'published',
        viewsCount: 0,
      },
      { orgId: cleanOrgId }
    );
  }

  async archiveOrgAnnouncement(
    orgId: string,
    announcementId: string,
    _actorId: string
  ): Promise<void> {
    await firestoreService.update(
      'announcements',
      announcementId,
      {
        status: 'archived',
        isPinned: false,
      },
      { orgId: orgId.trim() }
    );
  }

  /**
   * 7. listOrgMockExamsPaginated
   * Kurum deneme sonuçlarını (`exam_results` where `orgId == orgId`) listeler.
   */
  async listOrgMockExamsPaginated(
    orgId: string,
    filters: ListOrgMockExamsFilters = {}
  ): Promise<
    PaginatedResult<ExamResultDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }

    const whereClauses: WhereClause[] = [
      { field: 'orgId', op: '==', value: cleanOrgId },
    ];
    if (filters.examType && filters.examType !== 'all') {
      whereClauses.push({
        field: 'examType',
        op: '==',
        value: filters.examType,
      });
    }

    let page: PaginatedResult<
      ExamResultDoc,
      QueryDocumentSnapshot<DocumentData>
    >;
    try {
      page = await firestoreService.getPaginated('exam_results', {
        where: whereClauses,
        orderBy: [{ field: 'examDate', direction: 'desc' }],
        limit: filters.limit ?? 50,
        cursor: filters.cursor ?? null,
        enforceActiveOrg: false,
      });
    } catch (err) {
      if (!isMissingIndexError(err)) throw err;
      page = await firestoreService.getPaginated('exam_results', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit: 100,
        enforceActiveOrg: false,
      });
    }

    const searchExamName = filters.examName?.trim().toLowerCase() ?? '';
    const filteredItems = page.items
      .filter((item) => {
        if (
          filters.examType &&
          filters.examType !== 'all' &&
          item.examType !== filters.examType
        ) {
          return false;
        }
        if (
          searchExamName &&
          !item.examName.toLowerCase().includes(searchExamName)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.examDate.localeCompare(a.examDate));

    return {
      ...page,
      items: filteredItems,
    };
  }

  /**
   * 8. updateInstitutionSafeProfile
   * `organizations/{orgId}` üzerinde YALNIZCA güvenli alanları günceller.
   * (`license`, `enabledModules`, `status`, `orgType`, `ownerUserId`, `financialConfig` ASLA değiştirilemez).
   */
  async updateInstitutionSafeProfile(
    orgId: string,
    payload: UpdateInstitutionSafeProfileInput,
    actorId: string
  ): Promise<OrganizationDoc> {
    const cleanOrgId = orgId.trim();
    const existingOrg = await firestoreService.getById(
      'organizations',
      cleanOrgId
    );
    if (!existingOrg) {
      throw new AppError(
        'ORG_NOT_FOUND',
        'Kurum kaydı bulunamadı.',
        'warning'
      );
    }

    const nextBranding: OrgBranding = {
      logoUrl:
        payload.branding?.logoUrl !== undefined
          ? payload.branding.logoUrl
          : existingOrg.branding?.logoUrl ?? null,
      ...(payload.branding?.primaryColor !== undefined
        ? { primaryColor: payload.branding.primaryColor }
        : existingOrg.branding?.primaryColor !== undefined
          ? { primaryColor: existingOrg.branding.primaryColor }
          : {}),
      ...(payload.branding?.accentColor !== undefined
        ? { accentColor: payload.branding.accentColor }
        : existingOrg.branding?.accentColor !== undefined
          ? { accentColor: existingOrg.branding.accentColor }
          : {}),
    };

    const resolvedPhone =
      payload.contact?.phone !== undefined
        ? payload.contact.phone
        : existingOrg.contact?.phone;
    const resolvedEmail =
      payload.contact?.email !== undefined
        ? payload.contact.email
        : existingOrg.contact?.email;
    const resolvedAddress =
      payload.contact?.address !== undefined
        ? payload.contact.address
        : existingOrg.contact?.address;

    const nextContact: OrgContact = {
      ...existingOrg.contact,
      ...(resolvedPhone !== undefined ? { phone: resolvedPhone } : {}),
      ...(resolvedEmail !== undefined ? { email: resolvedEmail } : {}),
      ...(resolvedAddress !== undefined ? { address: resolvedAddress } : {}),
    };

    const safeUpdate = {
      branding: nextBranding,
      contact: nextContact,
      city:
        payload.city !== undefined
          ? payload.city.trim() || existingOrg.city
          : existingOrg.city,
      district:
        payload.district !== undefined
          ? payload.district?.trim() || null
          : existingOrg.district,
      geoLat:
        payload.geoLat !== undefined ? payload.geoLat : existingOrg.geoLat,
      geoLng:
        payload.geoLng !== undefined ? payload.geoLng : existingOrg.geoLng,
      isDiscoverable:
        payload.isDiscoverable !== undefined
          ? Boolean(payload.isDiscoverable)
          : existingOrg.isDiscoverable,
      antiPoachingEnabled:
        payload.antiPoachingEnabled !== undefined
          ? Boolean(payload.antiPoachingEnabled)
          : existingOrg.antiPoachingEnabled,
    };

    await firestoreService.update('organizations', cleanOrgId, safeUpdate, {
      orgId: cleanOrgId,
      audit: true,
    });

    await auditService.record({
      orgId: cleanOrgId,
      performedBy: actorId,
      actionType: AUDIT_ACTION_TYPES.UPDATE,
      targetCollection: 'organizations',
      targetDocId: cleanOrgId,
      changesDiff: {
        city: {
          from: existingOrg.city,
          to: safeUpdate.city,
        },
        isDiscoverable: {
          from: existingOrg.isDiscoverable,
          to: safeUpdate.isDiscoverable,
        },
        antiPoachingEnabled: {
          from: existingOrg.antiPoachingEnabled,
          to: safeUpdate.antiPoachingEnabled,
        },
      },
    });

    const refreshed = await firestoreService.getById(
      'organizations',
      cleanOrgId
    );
    return refreshed ?? { ...existingOrg, ...safeUpdate };
  }

  /**
   * 9. Şubeler (`organization_branches`) ve Sınıflar (`organization_classes`)
   */
  async listOrgBranches(orgId: string): Promise<OrganizationBranchDoc[]> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) return [];

    const page = await firestoreService
      .getPaginated('organization_branches', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit: 50,
        enforceActiveOrg: false,
      })
      .catch(() => ({
        items: [] as OrganizationBranchDoc[],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      }));
    return page.items;
  }

  async upsertOrgBranch(
    orgId: string,
    payload: UpsertOrgBranchInput,
    _actorId: string
  ): Promise<string> {
    const cleanOrgId = orgId.trim();
    const docId =
      payload.id?.trim() ||
      `branch_${cleanOrgId}_${Date.now().toString(36)}`;

    await firestoreService.setWithId(
      'organization_branches',
      docId,
      {
        orgId: cleanOrgId,
        name: payload.name.trim(),
        city: payload.city.trim(),
        district: payload.district?.trim() || null,
        address: payload.address?.trim() || null,
        phone: payload.phone?.trim() || null,
        rooms: payload.rooms ?? [],
        managerUserId: payload.managerUserId?.trim() || null,
        isActive: payload.isActive !== false,
      },
      { orgId: cleanOrgId }
    );

    return docId;
  }

  async listOrgClasses(
    orgId: string,
    branchId?: string
  ): Promise<OrganizationClassDoc[]> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) return [];

    const page = await firestoreService
      .getPaginated('organization_classes', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit: 100,
        enforceActiveOrg: false,
      })
      .catch(() => ({
        items: [] as OrganizationClassDoc[],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      }));

    return page.items.filter((cls) => {
      if (cls.isDeleted) return false;
      if (branchId && branchId !== 'all' && cls.branchId !== branchId) {
        return false;
      }
      return true;
    });
  }

  async upsertOrgClass(
    orgId: string,
    payload: UpsertOrgClassInput,
    _actorId: string
  ): Promise<string> {
    const cleanOrgId = orgId.trim();
    const docId =
      payload.id?.trim() ||
      `class_${cleanOrgId}_${Date.now().toString(36)}`;

    const existing = payload.id
      ? await firestoreService.getById('organization_classes', docId)
      : null;

    await firestoreService.setWithId(
      'organization_classes',
      docId,
      {
        orgId: cleanOrgId,
        branchId: payload.branchId.trim(),
        name: payload.name.trim(),
        gradeId: payload.gradeId?.trim() || null,
        branchCode: payload.branchCode?.trim() || null,
        advisorCoachId: payload.advisorCoachId?.trim() || null,
        studentCount: existing?.studentCount ?? 0,
        academicYear: payload.academicYear?.trim() || '2026-2027',
        isActive: payload.isActive !== false,
        isDeleted: false,
      },
      { orgId: cleanOrgId }
    );

    return docId;
  }

  /**
   * 10. Kurumsal Etkinlikler (`academy_events`), Risk Havuzu (`risk_alerts`), Seanslar & Memnuniyet
   */
  async listOrgAcademyEvents(orgId: string): Promise<AcademyEventDoc[]> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) return [];

    const page = await firestoreService
      .getPaginated('academy_events', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit: 50,
        enforceActiveOrg: false,
      })
      .catch(() => ({
        items: [] as AcademyEventDoc[],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      }));
    return page.items;
  }

  async upsertOrgAcademyEvent(
    orgId: string,
    payload: UpsertOrgAcademyEventInput,
    actorId: string
  ): Promise<string> {
    const cleanOrgId = orgId.trim();
    const docId =
      payload.id?.trim() || `evt_${cleanOrgId}_${Date.now().toString(36)}`;

    const startsAtDate = new Date(payload.startsAtIso);
    const endsAtDate = new Date(payload.endsAtIso);

    await firestoreService.setWithId(
      'academy_events',
      docId,
      {
        orgId: cleanOrgId,
        organizerId: actorId,
        city: null,
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        category: payload.category.trim() || 'seminar',
        targetAudience:
          payload.targetAudience.length > 0
            ? payload.targetAudience
            : ['student', 'parent'],
        isOnline: payload.isOnline,
        locationText: payload.locationText?.trim() || null,
        meetingUrl: payload.meetingUrl?.trim() || null,
        bannerUrl: null,
        startsAt: Number.isNaN(startsAtDate.getTime())
          ? Timestamp.now()
          : Timestamp.fromDate(startsAtDate),
        endsAt: Number.isNaN(endsAtDate.getTime())
          ? Timestamp.now()
          : Timestamp.fromDate(endsAtDate),
        capacity: payload.capacity ?? 100,
        registeredCount: 0,
        ticketPrice: 0,
        status: 'published',
      },
      { orgId: cleanOrgId }
    );

    return docId;
  }

  async listOrgRiskAlerts(
    orgId: string,
    statusFilter?: string
  ): Promise<RiskAlertDoc[]> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) return [];

    const page = await firestoreService
      .getPaginated('risk_alerts', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit: 100,
        enforceActiveOrg: false,
      })
      .catch(() => ({
        items: [] as RiskAlertDoc[],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      }));

    return page.items.filter((alert) => {
      if (
        statusFilter &&
        statusFilter !== 'all' &&
        alert.status !== statusFilter
      ) {
        return false;
      }
      return true;
    });
  }

  async resolveOrgRiskAlert(
    orgId: string,
    alertId: string,
    resolutionNote: string,
    actorId: string
  ): Promise<void> {
    await firestoreService.update(
      'risk_alerts',
      alertId,
      {
        status: 'resolved',
        handledBy: actorId,
        resolutionNote:
          resolutionNote.trim() ||
          'Kurum rehberlik birimi tarafından incelendi.',
      },
      { orgId: orgId.trim() }
    );
  }

  async listOrgGuidanceSessionsBundle(orgId: string): Promise<{
    appointments: AppointmentDoc[];
    periodicReports: PeriodicReportDoc[];
  }> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) return { appointments: [], periodicReports: [] };

    const [appointmentsPage, reportsPage] = await Promise.all([
      firestoreService
        .getPaginated('appointments', {
          where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as AppointmentDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
      firestoreService
        .getPaginated('periodic_reports', {
          where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as PeriodicReportDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
    ]);

    return {
      appointments: appointmentsPage.items,
      periodicReports: reportsPage.items,
    };
  }

  async listOrgFeedbacks(orgId: string): Promise<OrganizationFeedbackDoc[]> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) return [];

    const page = await firestoreService
      .getPaginated('organization_feedbacks', {
        where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
        limit: 100,
        enforceActiveOrg: false,
      })
      .catch(() => ({
        items: [] as OrganizationFeedbackDoc[],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      }));
    return page.items;
  }

  async updateOrgFeedbackStatus(
    orgId: string,
    feedbackId: string,
    status: string,
    _actorId: string
  ): Promise<void> {
    await firestoreService.update(
      'organization_feedbacks',
      feedbackId,
      { status },
      { orgId: orgId.trim() }
    );
  }

  async getOrgLicenseAndAiPredictionsBundle(orgId: string): Promise<{
    subscriptions: SubscriptionDoc[];
    aiIndexDocs: AiKnowledgeIndexDoc[];
  }> {
    const cleanOrgId = orgId.trim();
    if (!cleanOrgId) return { subscriptions: [], aiIndexDocs: [] };

    const [subsPage, aiPage] = await Promise.all([
      firestoreService
        .getPaginated('subscriptions', {
          where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
          limit: 25,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as SubscriptionDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
      firestoreService
        .getPaginated('ai_knowledge_index', {
          where: [{ field: 'orgId', op: '==', value: cleanOrgId }],
          limit: 50,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as AiKnowledgeIndexDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
    ]);

    return {
      subscriptions: subsPage.items,
      aiIndexDocs: aiPage.items,
    };
  }
}

export const institutionService = new InstitutionService();
