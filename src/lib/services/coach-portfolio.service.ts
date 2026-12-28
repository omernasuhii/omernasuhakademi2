// FILE: src/lib/services/coach-portfolio.service.ts
import {
  collection,
  getCountFromServer,
  query,
  serverTimestamp,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import {
  CONTEXT_TYPES,
  LINK_ACCESS_STATUSES,
  PROVIDER_ROLES,
  type LinkAccessStatus,
} from '@/lib/types/constants';
import type {
  DailyProgramDoc,
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import type { WalletDoc } from '@/lib/types/domains/commerce';
import type {
  AnnouncementDoc,
  AppointmentDoc,
} from '@/lib/types/domains/engagement';
import type {
  FamilyLinkDoc,
  MembershipScope,
  OrganizationDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import type { RiskAlertDoc } from '@/lib/types/domains/system';
import type {
  FirestoreTimestamp,
  ISODateString,
  PaginatedResult,
} from '@/lib/types/primitives';
import { toIsoDateKey } from '@/lib/utils/date';
import { buildDailyProgramId } from '@/lib/utils/ids';
import { firestoreService, type WhereClause } from './firestore.service';

export type CoachPortfolioContextFilter = 'all' | 'independent' | 'organization';

export interface CoachOverviewBundle {
  activeStudentsCount: number;
  pendingApprovalCount: number;
  expiringSoonCount: number;
  openRiskAlertsCount: number;
  wallet: WalletDoc | null;
  openRiskAlerts: RiskAlertDoc[];
  upcomingAppointments: AppointmentDoc[];
  announcements: AnnouncementDoc[];
  studentNameMap: Record<string, string>;
  contextOrgs: Array<{ id: string; name: string }>;
}

export interface CoachPortfolioItem {
  link: StudentProviderLinkDoc;
  studentName: string;
  studentCity: string | null;
  studentGradeId: string | null;
  avatarUrl: string | null;
  remainingDays: number;
  graceRemainingDays: number;
  isExpiringSoon: boolean;
  awaitingSubscription: boolean;
  openRiskCount: number;
  membershipScope: MembershipScope | null;
}

export interface ListCoachPortfolioFilters {
  coachId: string;
  contextFilter?: CoachPortfolioContextFilter;
  orgId?: string | null;
  statusFilter?: LinkAccessStatus | 'all';
  searchText?: string;
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface CoachStudentAccessResult {
  allowed: boolean;
  primaryLink: StudentProviderLinkDoc | null;
  allLinks: StudentProviderLinkDoc[];
  isFrozen: boolean;
  awaitingSubscription: boolean;
  isGracePeriod: boolean;
  isSuperAdminBypass: boolean;
}

export interface DailyPulseDay {
  dateKey: ISODateString;
  totalTasks: number;
  completedTasks: number;
  completionRate: number;
  isPublished: boolean;
}

export interface CoachStudent360Bundle {
  access: CoachStudentAccessResult;
  student: UserDoc | null;
  weeklyComplianceScore: number;
  dailyPulse: DailyPulseDay[];
  recentExams: ExamResultDoc[];
  monthlyNetDelta: number | null;
  upcomingAppointments: AppointmentDoc[];
  openRiskAlerts: RiskAlertDoc[];
}

export interface CoachStudentProfileBundle {
  access: CoachStudentAccessResult;
  student: UserDoc | null;
  activeCourseOrg: OrganizationDoc | null;
  familyLinks: FamilyLinkDoc[];
}

function computeRemainingDays(
  ts: FirestoreTimestamp | null | undefined,
  nowMs = Date.now()
): number {
  if (!ts || typeof ts.toMillis !== 'function') {
    return 0;
  }
  const diff = ts.toMillis() - nowMs;
  return diff > 0 ? Math.ceil(diff / 86_400_000) : 0;
}

function resolveLinkStudentName(link: StudentProviderLinkDoc): string {
  return (
    link.studentSnapshot?.fullName ||
    [link.studentSnapshot?.firstName, link.studentSnapshot?.lastName]
      .filter(Boolean)
      .join(' ') ||
    'Öğrenci'
  );
}

function hasActiveIndependentSubscription(
  student: UserDoc | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!student) return false;
  if (student.activeCoachOrgId && student.activeCoachOrgId.trim().length > 0) {
    return true;
  }
  const status = student.subscriptionStatus;
  if (status !== 'active' && status !== 'trial') {
    return false;
  }
  const endTs = student.subscriptionEndDate;
  if (!endTs || typeof endTs.toMillis !== 'function') {
    return false;
  }
  return endTs.toMillis() > nowMs;
}

export function isLinkAwaitingStudentSubscription(
  link: StudentProviderLinkDoc,
  student?: UserDoc | null
): boolean {
  if (
    link.providerRole !== PROVIDER_ROLES.COACH ||
    link.contextType === CONTEXT_TYPES.ORGANIZATION ||
    link.billingModel === 'org_seat_license'
  ) {
    return false;
  }
  if (student?.activeCoachOrgId && student.activeCoachOrgId.trim().length > 0) {
    return false;
  }
  if (
    link.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED &&
    Array.isArray(link.lockedFeatures) &&
    link.lockedFeatures.includes('awaiting_student_subscription')
  ) {
    return true;
  }
  if (student) {
    return !hasActiveIndependentSubscription(student);
  }
  return false;
}

function getLast7DateKeys(today = new Date()): ISODateString[] {
  const keys: ISODateString[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    keys.push(toIsoDateKey(d));
  }
  return keys;
}

function matchesContextFilter(
  item: { contextType?: string | null; orgId?: string | null },
  contextFilter: CoachPortfolioContextFilter,
  orgIdFilter: string | null
): boolean {
  if (contextFilter === 'independent') {
    return item.contextType === CONTEXT_TYPES.INDEPENDENT || !item.orgId;
  }
  if (contextFilter === 'organization') {
    if (orgIdFilter) {
      return item.orgId === orgIdFilter;
    }
    return item.contextType === CONTEXT_TYPES.ORGANIZATION || Boolean(item.orgId);
  }
  return true;
}

class CoachPortfolioService {
  async getCoachOverviewBundle(
    coachId: string,
    contextFilter: CoachPortfolioContextFilter = 'all',
    orgIdFilter: string | null = null
  ): Promise<CoachOverviewBundle> {
    const todayIso = toIsoDateKey();

    const activeCountWhere = [
      where('providerId', '==', coachId),
      where('providerRole', '==', PROVIDER_ROLES.COACH),
      where('isDeleted', '==', false),
      where('accessStatus', 'in', [
        LINK_ACCESS_STATUSES.ACTIVE,
        LINK_ACCESS_STATUSES.GRACE_PERIOD,
      ]),
    ];
    if (contextFilter === 'independent') {
      activeCountWhere.push(
        where('contextType', '==', CONTEXT_TYPES.INDEPENDENT)
      );
    } else if (contextFilter === 'organization') {
      activeCountWhere.push(
        where('contextType', '==', CONTEXT_TYPES.ORGANIZATION)
      );
      if (orgIdFilter) {
        activeCountWhere.push(where('orgId', '==', orgIdFilter));
      }
    }

    const [
      activeCountSnap,
      pendingCountSnap,
      openRiskCountSnap,
      linksPage,
      wallet,
      riskAlerts,
      upcomingAppointments,
      announcementsPage,
    ] = await Promise.all([
      getCountFromServer(
        query(collection(db, 'student_provider_links'), ...activeCountWhere)
      ).catch(() => null),
      getCountFromServer(
        query(
          collection(db, 'student_provider_links'),
          where('providerId', '==', coachId),
          where('providerRole', '==', PROVIDER_ROLES.COACH),
          where('isDeleted', '==', false),
          where('accessStatus', '==', LINK_ACCESS_STATUSES.PENDING_APPROVAL)
        )
      ).catch(() => null),
      getCountFromServer(
        query(
          collection(db, 'risk_alerts'),
          where('assignedCoachId', '==', coachId),
          where('isDeleted', '==', false),
          where('status', '==', 'open')
        )
      ).catch(() => null),
      firestoreService
        .getPaginated('student_provider_links', {
          where: [
            { field: 'providerId', op: '==', value: coachId },
            { field: 'providerRole', op: '==', value: PROVIDER_ROLES.COACH },
          ],
          limit: 50,
        })
        .catch(() => ({ items: [] as StudentProviderLinkDoc[] })),
      firestoreService.getById('wallets', coachId).catch(() => null),
      this.fetchOpenRiskAlertsForCoach(coachId),
      this.fetchUpcomingAppointmentsForCoach(coachId, todayIso),
      firestoreService
        .getPaginated('announcements', {
          where: [{ field: 'status', op: '==', value: 'published' }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 4,
        })
        .catch(() => ({ items: [] as AnnouncementDoc[] })),
    ]);

    const filteredLinks = linksPage.items.filter((l) =>
      matchesContextFilter(l, contextFilter, orgIdFilter)
    );

    const activeLinksFallback = filteredLinks.filter(
      (l) =>
        l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
        l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
    );
    const pendingLinksFallback = filteredLinks.filter(
      (l) => l.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
    );

    const nowMs = Date.now();
    const expiringSoonCount = activeLinksFallback.filter((l) => {
      if (l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD) {
        return true;
      }
      const rem = computeRemainingDays(l.currentPeriodEnd, nowMs);
      return rem > 0 && rem <= 3;
    }).length;

    const studentNameMap: Record<string, string> = {};
    const orgMap = new Map<string, string>();
    for (const link of linksPage.items) {
      studentNameMap[link.studentId] = resolveLinkStudentName(link);
      if (link.orgId) {
        orgMap.set(
          link.orgId,
          link.providerSnapshot?.orgName ?? link.orgId
        );
      }
    }

    const filteredRisks = riskAlerts.filter((r) => {
      if (contextFilter === 'independent') {
        return !r.orgId;
      }
      if (contextFilter === 'organization') {
        return orgIdFilter ? r.orgId === orgIdFilter : Boolean(r.orgId);
      }
      return true;
    });

    const filteredAppointments = upcomingAppointments
      .filter((a) => matchesContextFilter(a, contextFilter, orgIdFilter))
      .slice(0, 5);

    return {
      activeStudentsCount: activeCountSnap
        ? activeCountSnap.data().count
        : activeLinksFallback.length,
      pendingApprovalCount: pendingCountSnap
        ? pendingCountSnap.data().count
        : pendingLinksFallback.length,
      expiringSoonCount,
      openRiskAlertsCount: openRiskCountSnap
        ? openRiskCountSnap.data().count
        : filteredRisks.length,
      wallet,
      openRiskAlerts: filteredRisks.slice(0, 8),
      upcomingAppointments: filteredAppointments,
      announcements: announcementsPage.items,
      studentNameMap,
      contextOrgs: Array.from(orgMap.entries()).map(([id, name]) => ({
        id,
        name,
      })),
    };
  }

  async listCoachPortfolioPaginated(
    filters: ListCoachPortfolioFilters
  ): Promise<
    PaginatedResult<CoachPortfolioItem, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 12;
    const whereClauses: WhereClause[] = [
      { field: 'providerId', op: '==', value: filters.coachId },
      { field: 'providerRole', op: '==', value: PROVIDER_ROLES.COACH },
    ];
    if (filters.contextFilter === 'independent') {
      whereClauses.push({
        field: 'contextType',
        op: '==',
        value: CONTEXT_TYPES.INDEPENDENT,
      });
    } else if (filters.contextFilter === 'organization') {
      whereClauses.push({
        field: 'contextType',
        op: '==',
        value: CONTEXT_TYPES.ORGANIZATION,
      });
    }
    if (filters.statusFilter && filters.statusFilter !== 'all') {
      whereClauses.push({
        field: 'accessStatus',
        op: '==',
        value: filters.statusFilter,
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
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch {
      page = await firestoreService.getPaginated('student_provider_links', {
        where: [
          { field: 'providerId', op: '==', value: filters.coachId },
          { field: 'providerRole', op: '==', value: PROVIDER_ROLES.COACH },
        ],
        limit: Math.min(safeLimit * 2, 40),
        cursor: filters.cursor ?? null,
      });
    }

    const openRisks = await this.fetchOpenRiskAlertsForCoach(filters.coachId);
    const riskCountByStudent = new Map<string, number>();
    for (const alert of openRisks) {
      riskCountByStudent.set(
        alert.targetId,
        (riskCountByStudent.get(alert.targetId) ?? 0) + 1
      );
    }

    const orgLinks = page.items.filter(
      (link) => link.contextType === CONTEXT_TYPES.ORGANIZATION && Boolean(link.orgId)
    );
    const scopeByLinkId = new Map<string, MembershipScope>();
    await Promise.all(
      orgLinks.map(async (link) => {
        if (!link.orgId) return;
        const mem = await firestoreService
          .getById('memberships', `${link.orgId}_${link.studentId}`, {
            silentOnPermissionDenied: true,
          })
          .catch(() => null);
        scopeByLinkId.set(
          link.id,
          mem?.membershipScope === 'coaching_only' ? 'coaching_only' : 'full_course'
        );
      })
    );

    const searchNorm = (filters.searchText ?? '').trim().toLocaleLowerCase('tr-TR');
    const nowMs = Date.now();
    const items: CoachPortfolioItem[] = [];

    for (const link of page.items) {
      if (
        filters.contextFilter &&
        !matchesContextFilter(link, filters.contextFilter, filters.orgId ?? null)
      ) {
        continue;
      }
      if (
        filters.statusFilter &&
        filters.statusFilter !== 'all' &&
        link.accessStatus !== filters.statusFilter
      ) {
        continue;
      }

      const studentName = resolveLinkStudentName(link);
      const studentCity = link.studentSnapshot?.city ?? null;
      const orgName = link.providerSnapshot?.orgName ?? '';

      if (searchNorm) {
        const hay = `${studentName} ${studentCity ?? ''} ${orgName} ${link.studentId}`.toLocaleLowerCase(
          'tr-TR'
        );
        if (!hay.includes(searchNorm)) {
          continue;
        }
      }

      const remainingDays = computeRemainingDays(link.currentPeriodEnd, nowMs);
      const graceRemainingDays = computeRemainingDays(
        link.gracePeriodEnd ?? link.currentPeriodEnd,
        nowMs
      );
      const isExpiringSoon =
        link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
        (link.accessStatus === LINK_ACCESS_STATUSES.ACTIVE &&
          remainingDays > 0 &&
          remainingDays <= 3);

      items.push({
        link,
        studentName,
        studentCity,
        studentGradeId: link.studentSnapshot?.gradeId ?? null,
        avatarUrl: link.studentSnapshot?.avatarUrl ?? null,
        remainingDays,
        graceRemainingDays,
        isExpiringSoon,
        awaitingSubscription: isLinkAwaitingStudentSubscription(link),
        openRiskCount: riskCountByStudent.get(link.studentId) ?? 0,
        membershipScope:
          link.contextType === CONTEXT_TYPES.ORGANIZATION
            ? (scopeByLinkId.get(link.id) ?? 'full_course')
            : null,
      });
    }

    return {
      items,
      nextCursor: page.nextCursor,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  }

  async verifyCoachStudentAccess(
    coachId: string,
    studentId: string,
    isSuperAdmin = false
  ): Promise<CoachStudentAccessResult> {
    if (!studentId.trim()) {
      return {
        allowed: false,
        primaryLink: null,
        allLinks: [],
        isFrozen: false,
        awaitingSubscription: false,
        isGracePeriod: false,
        isSuperAdminBypass: false,
      };
    }

    const linksRes = await firestoreService
      .getPaginated('student_provider_links', {
        where: [
          { field: 'providerId', op: '==', value: coachId },
          { field: 'studentId', op: '==', value: studentId },
        ],
        limit: 10,
      })
      .catch(() => ({ items: [] as StudentProviderLinkDoc[] }));

    const allowedStatuses = new Set<string>([
      LINK_ACCESS_STATUSES.ACTIVE,
      LINK_ACCESS_STATUSES.GRACE_PERIOD,
      LINK_ACCESS_STATUSES.FROZEN_LOCKED,
    ]);

    const sortedLinks = [...linksRes.items].sort((a, b) => {
      const aScore = a.providerRole === PROVIDER_ROLES.COACH ? 10 : 0;
      const bScore = b.providerRole === PROVIDER_ROLES.COACH ? 10 : 0;
      return bScore - aScore;
    });

    const primaryLink =
      sortedLinks.find((l) => allowedStatuses.has(l.accessStatus)) ??
      sortedLinks[0] ??
      null;

    if (primaryLink && allowedStatuses.has(primaryLink.accessStatus)) {
      const isIndependentCoachLink =
        primaryLink.providerRole === PROVIDER_ROLES.COACH &&
        primaryLink.contextType !== CONTEXT_TYPES.ORGANIZATION &&
        primaryLink.billingModel !== 'org_seat_license';

      let studentDoc: UserDoc | null = null;
      if (isIndependentCoachLink) {
        studentDoc = await firestoreService
          .getById('users', studentId)
          .catch(() => null);
      }

      const awaitingSubscription = isLinkAwaitingStudentSubscription(
        primaryLink,
        studentDoc
      );
      const isFrozen =
        primaryLink.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED ||
        awaitingSubscription;

      return {
        allowed: true,
        primaryLink,
        allLinks: sortedLinks,
        isFrozen,
        awaitingSubscription,
        isGracePeriod:
          !isFrozen &&
          primaryLink.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD,
        isSuperAdminBypass: false,
      };
    }

    if (isSuperAdmin) {
      return {
        allowed: true,
        primaryLink,
        allLinks: sortedLinks,
        isFrozen: false,
        awaitingSubscription: false,
        isGracePeriod: false,
        isSuperAdminBypass: true,
      };
    }

    return {
      allowed: false,
      primaryLink: null,
      allLinks: sortedLinks,
      isFrozen: false,
      awaitingSubscription: false,
      isGracePeriod: false,
      isSuperAdminBypass: false,
    };
  }

  async getCoachStudent360Summary(
    coachId: string,
    studentId: string,
    isSuperAdmin = false
  ): Promise<CoachStudent360Bundle> {
    const access = await this.verifyCoachStudentAccess(
      coachId,
      studentId,
      isSuperAdmin
    );
    if (!access.allowed) {
      return {
        access,
        student: null,
        weeklyComplianceScore: 0,
        dailyPulse: [],
        recentExams: [],
        monthlyNetDelta: null,
        upcomingAppointments: [],
        openRiskAlerts: [],
      };
    }

    const todayIso = toIsoDateKey();
    const last7Keys = getLast7DateKeys();

    const [
      student,
      programDocs,
      recentExams,
      upcomingAppointments,
      openRiskAlerts,
    ] = await Promise.all([
      firestoreService.getById('users', studentId).catch(() => null),
      Promise.all(
        last7Keys.map((dateKey) =>
          firestoreService
            .getById('daily_programs', buildDailyProgramId(studentId, dateKey))
            .catch(() => null)
        )
      ),
      this.fetchStudentRecentExamsSafe(studentId),
      this.fetchStudentUpcomingAppointmentsSafe(studentId, todayIso),
      this.fetchStudentOpenRisksSafe(coachId, studentId, isSuperAdmin),
    ]);

    const dailyPulse: DailyPulseDay[] = last7Keys.map((dateKey, idx) => {
      const prog: DailyProgramDoc | null = programDocs[idx] ?? null;
      const tasks = Array.isArray(prog?.tasks) ? prog.tasks : [];
      const totalTasks = prog?.isPublished ? tasks.length : 0;
      const completedTasks = prog?.isPublished
        ? tasks.filter((t) => t.isDone).length
        : 0;
      const completionRate =
        totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
      return {
        dateKey,
        totalTasks,
        completedTasks,
        completionRate,
        isPublished: Boolean(prog?.isPublished),
      };
    });

    const total7Tasks = dailyPulse.reduce((sum, d) => sum + d.totalTasks, 0);
    const completed7Tasks = dailyPulse.reduce(
      (sum, d) => sum + d.completedTasks,
      0
    );
    const weeklyComplianceScore =
      total7Tasks > 0 ? Math.round((completed7Tasks / total7Tasks) * 100) : 0;

    const monthlyNetDelta =
      recentExams.length >= 2 &&
      typeof recentExams[0]?.totalNet === 'number' &&
      typeof recentExams[1]?.totalNet === 'number'
        ? Number((recentExams[0].totalNet - recentExams[1].totalNet).toFixed(2))
        : null;

    return {
      access,
      student,
      weeklyComplianceScore,
      dailyPulse,
      recentExams,
      monthlyNetDelta,
      upcomingAppointments,
      openRiskAlerts,
    };
  }

  async getCoachStudentProfileBundle(
    coachId: string,
    studentId: string,
    isSuperAdmin = false
  ): Promise<CoachStudentProfileBundle> {
    const access = await this.verifyCoachStudentAccess(
      coachId,
      studentId,
      isSuperAdmin
    );
    if (!access.allowed) {
      return {
        access,
        student: null,
        activeCourseOrg: null,
        familyLinks: [],
      };
    }

    const [student, familyRes] = await Promise.all([
      firestoreService.getById('users', studentId).catch(() => null),
      firestoreService
        .getPaginated('family_links', {
          where: [{ field: 'studentUserId', op: '==', value: studentId }],
          limit: 10,
        })
        .catch(() => ({ items: [] as FamilyLinkDoc[] })),
    ]);

    const activeCourseOrg = student?.activeCourseOrgId
      ? await firestoreService
          .getById('organizations', student.activeCourseOrgId)
          .catch(() => null)
      : null;

    return {
      access,
      student,
      activeCourseOrg,
      familyLinks: familyRes.items,
    };
  }

  async updateRiskAlertIntervention(
    alertId: string,
    patch: {
      status: 'in_progress' | 'resolved';
      resolutionNote: string;
      actorUid: string;
    }
  ): Promise<void> {
    await firestoreService.update('risk_alerts', alertId, {
      status: patch.status,
      handledBy: patch.actorUid,
      resolutionNote: patch.resolutionNote.trim() || null,
      resolvedAt:
        patch.status === 'resolved'
          ? (serverTimestamp() as unknown as FirestoreTimestamp)
          : null,
    });
  }

  private async fetchOpenRiskAlertsForCoach(
    coachId: string
  ): Promise<RiskAlertDoc[]> {
    try {
      const res = await firestoreService.getPaginated('risk_alerts', {
        where: [
          { field: 'assignedCoachId', op: '==', value: coachId },
          { field: 'status', op: '==', value: 'open' },
        ],
        orderBy: [{ field: 'detectedAt', direction: 'desc' }],
        limit: 20,
      });
      return res.items;
    } catch {
      const fallback = await firestoreService
        .getPaginated('risk_alerts', {
          where: [{ field: 'assignedCoachId', op: '==', value: coachId }],
          limit: 30,
        })
        .catch(() => ({ items: [] as RiskAlertDoc[] }));
      return fallback.items.filter((r) => r.status === 'open');
    }
  }

  private async fetchStudentOpenRisksSafe(
    coachId: string,
    studentId: string,
    isSuperAdmin: boolean
  ): Promise<RiskAlertDoc[]> {
    try {
      const whereClauses: WhereClause[] = isSuperAdmin
        ? [
            { field: 'targetId', op: '==', value: studentId },
            { field: 'status', op: '==', value: 'open' },
          ]
        : [
            { field: 'assignedCoachId', op: '==', value: coachId },
            { field: 'targetId', op: '==', value: studentId },
            { field: 'status', op: '==', value: 'open' },
          ];
      const res = await firestoreService.getPaginated('risk_alerts', {
        where: whereClauses,
        orderBy: [{ field: 'detectedAt', direction: 'desc' }],
        limit: 10,
      });
      return res.items;
    } catch {
      const allCoachRisks = await this.fetchOpenRiskAlertsForCoach(coachId);
      return allCoachRisks.filter((r) => r.targetId === studentId);
    }
  }

  private async fetchUpcomingAppointmentsForCoach(
    coachId: string,
    todayIso: string
  ): Promise<AppointmentDoc[]> {
    try {
      const res = await firestoreService.getPaginated('appointments', {
        where: [
          { field: 'providerId', op: '==', value: coachId },
          { field: 'appointmentDate', op: '>=', value: todayIso },
        ],
        orderBy: [
          { field: 'appointmentDate', direction: 'asc' },
          { field: 'startTime', direction: 'asc' },
        ],
        limit: 12,
      });
      return res.items.filter((a) => a.status !== 'cancelled');
    } catch {
      const fallback = await firestoreService
        .getPaginated('appointments', {
          where: [{ field: 'providerId', op: '==', value: coachId }],
          limit: 25,
        })
        .catch(() => ({ items: [] as AppointmentDoc[] }));
      return fallback.items
        .filter(
          (a) => a.status !== 'cancelled' && a.appointmentDate >= todayIso
        )
        .sort((a, b) => {
          const d = a.appointmentDate.localeCompare(b.appointmentDate);
          return d !== 0 ? d : a.startTime.localeCompare(b.startTime);
        });
    }
  }

  private async fetchStudentRecentExamsSafe(
    studentId: string
  ): Promise<ExamResultDoc[]> {
    try {
      const res = await firestoreService.getPaginated('exam_results', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        orderBy: [{ field: 'examDate', direction: 'desc' }],
        limit: 3,
      });
      return res.items;
    } catch {
      const fallback = await firestoreService
        .getPaginated('exam_results', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          limit: 15,
        })
        .catch(() => ({ items: [] as ExamResultDoc[] }));
      return [...fallback.items]
        .sort((a, b) => b.examDate.localeCompare(a.examDate))
        .slice(0, 3);
    }
  }

  private async fetchStudentUpcomingAppointmentsSafe(
    studentId: string,
    todayIso: string
  ): Promise<AppointmentDoc[]> {
    try {
      const res = await firestoreService.getPaginated('appointments', {
        where: [
          { field: 'studentId', op: '==', value: studentId },
          { field: 'appointmentDate', op: '>=', value: todayIso },
        ],
        orderBy: [
          { field: 'appointmentDate', direction: 'asc' },
          { field: 'startTime', direction: 'asc' },
        ],
        limit: 8,
      });
      return res.items
        .filter((a) => a.status !== 'cancelled')
        .slice(0, 3);
    } catch {
      const fallback = await firestoreService
        .getPaginated('appointments', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          limit: 20,
        })
        .catch(() => ({ items: [] as AppointmentDoc[] }));
      return fallback.items
        .filter(
          (a) => a.status !== 'cancelled' && a.appointmentDate >= todayIso
        )
        .sort((a, b) => {
          const d = a.appointmentDate.localeCompare(b.appointmentDate);
          return d !== 0 ? d : a.startTime.localeCompare(b.startTime);
        })
        .slice(0, 3);
    }
  }
}

export const coachPortfolioService = new CoachPortfolioService();
