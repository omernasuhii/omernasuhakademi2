// FILE: src/lib/services/parent-family.service.ts
import {
  FAMILY_LINK_STATUSES,
  LINK_ACCESS_STATUSES,
  PROVIDER_ROLES,
  type LinkAccessStatus,
  type ProviderRole,
} from '@/lib/types/constants';
import type {
  DailyProgramTask,
  ExamResultDoc,
  PeriodicReportDoc,
} from '@/lib/types/domains/academic';
import type {
  AnnouncementDoc,
  AppointmentDoc,
} from '@/lib/types/domains/engagement';
import type {
  FamilyLinkDoc,
  FamilyPermissions,
  StreakInfo,
  StudentProfile,
  UserDoc,
} from '@/lib/types/domains/identity';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import { toIsoDateKey } from '@/lib/utils/date';
import { buildDailyProgramId } from '@/lib/utils/ids';
import { firestoreService } from './firestore.service';

export type FamilyPermissionKey = keyof FamilyPermissions;

export interface UpdateParentPersonalProfilePatch {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  city?: string;
  district?: string | null;
  avatarUrl?: string | null;
  locale?: string;
}

export interface ParentChildSummary {
  uid: string;
  firstName: string;
  lastName: string;
  fullName: string;
  avatarUrl: string | null;
  city: string;
  studentProfile: StudentProfile | null;
  streakInfo: StreakInfo;
  activeCourseOrgId: string | null;
  activeCourseOrgName: string | null;
  activeCoachId: string | null;
}

export interface ParentChildCoachingSummary {
  linkId: string;
  providerId: string;
  providerRole: ProviderRole;
  providerName: string;
  orgName: string | null;
  accessStatus: LinkAccessStatus;
  currentPeriodEnd: FirestoreTimestamp | null;
  gracePeriodEnd: FirestoreTimestamp | null;
}

export interface ParentPublishedTaskItem {
  id: string;
  type: string;
  subjectId: string | null;
  topicId: string | null;
  targetCount: number;
  completedCount: number;
  isDone: boolean;
}

export interface ParentTodayTasksSummary {
  programDate: string;
  totalTasks: number;
  completedTasks: number;
  completionPercent: number;
  tasks: ParentPublishedTaskItem[];
}

export interface ParentChildOverviewBundle {
  requiresKvkkConsent: boolean;
  isPendingApproval: boolean;
  familyLink: FamilyLinkDoc;
  childSummary: ParentChildSummary | null;
  activeCoachSummary: ParentChildCoachingSummary | null;
  todayTasks: ParentTodayTasksSummary | null;
  recentExams: ExamResultDoc[];
  upcomingAppointments: AppointmentDoc[];
  sharedReports: PeriodicReportDoc[];
  announcements: AnnouncementDoc[];
}

export function isFamilyLinkKvkkApproved(
  link: FamilyLinkDoc | null | undefined
): boolean {
  return Boolean(
    link &&
      link.isDeleted === false &&
      link.status === FAMILY_LINK_STATUSES.ACTIVE &&
      link.kvkkConsent?.accepted === true
  );
}

export function canParentViewPermission(
  link: FamilyLinkDoc | null | undefined,
  permissionKey: FamilyPermissionKey
): boolean {
  if (!isFamilyLinkKvkkApproved(link) || !link) {
    return false;
  }
  return link.permissions?.[permissionKey] === true;
}

function getTimestampMillis(ts: FirestoreTimestamp | null | undefined): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return 0;
}

function mapPublishedTasksOnly(tasks: DailyProgramTask[]): ParentPublishedTaskItem[] {
  return tasks.map((task) => ({
    id: task.id,
    type: task.type,
    subjectId: task.subjectId ?? null,
    topicId: task.topicId ?? null,
    targetCount: typeof task.targetCount === 'number' ? task.targetCount : 0,
    completedCount:
      typeof task.completedCount === 'number' ? task.completedCount : 0,
    isDone: task.isDone === true,
  }));
}

export const parentFamilyService = {
  async listParentFamilyLinks(parentUid: string): Promise<FamilyLinkDoc[]> {
    const cleanUid = parentUid.trim();
    if (!cleanUid) return [];

    try {
      const page = await firestoreService.getPaginated('family_links', {
        where: [
          { field: 'parentUserId', op: '==', value: cleanUid },
          { field: 'isDeleted', op: '==', value: false },
        ],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: 25,
      });
      return page.items.filter(
        (item) =>
          item.status === FAMILY_LINK_STATUSES.ACTIVE ||
          item.status === FAMILY_LINK_STATUSES.PENDING
      );
    } catch {
      const fallback = await firestoreService.getPaginated('family_links', {
        where: [
          { field: 'parentUserId', op: '==', value: cleanUid },
          { field: 'isDeleted', op: '==', value: false },
        ],
        limit: 25,
      });
      return fallback.items
        .filter(
          (item) =>
            item.status === FAMILY_LINK_STATUSES.ACTIVE ||
            item.status === FAMILY_LINK_STATUSES.PENDING
        )
        .sort(
          (a, b) =>
            getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
        );
    }
  },

  async listFamilyLinksForSuperAdminPreview(): Promise<FamilyLinkDoc[]> {
    try {
      const page = await firestoreService.getPaginated('family_links', {
        where: [{ field: 'isDeleted', op: '==', value: false }],
        limit: 20,
        enforceActiveOrg: false,
      });
      return page.items.sort(
        (a, b) =>
          getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
      );
    } catch {
      return [];
    }
  },

  async listStudentIncomingFamilyLinks(
    studentUid: string
  ): Promise<FamilyLinkDoc[]> {
    const cleanUid = studentUid.trim();
    if (!cleanUid) return [];

    try {
      const page = await firestoreService.getPaginated('family_links', {
        where: [
          { field: 'studentUserId', op: '==', value: cleanUid },
          { field: 'isDeleted', op: '==', value: false },
        ],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: 25,
      });
      return page.items.filter(
        (item) =>
          item.status === FAMILY_LINK_STATUSES.PENDING ||
          item.status === FAMILY_LINK_STATUSES.ACTIVE
      );
    } catch {
      const fallback = await firestoreService.getPaginated('family_links', {
        where: [
          { field: 'studentUserId', op: '==', value: cleanUid },
          { field: 'isDeleted', op: '==', value: false },
        ],
        limit: 25,
      });
      return fallback.items
        .filter(
          (item) =>
            item.status === FAMILY_LINK_STATUSES.PENDING ||
            item.status === FAMILY_LINK_STATUSES.ACTIVE
        )
        .sort(
          (a, b) =>
            getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
        );
    }
  },

  async updateParentPersonalProfile(
    parentUid: string,
    patch: UpdateParentPersonalProfilePatch
  ): Promise<UserDoc | null> {
    const cleanPatch: Partial<UserDoc> = {};
    if (patch.firstName !== undefined) {
      cleanPatch.firstName = patch.firstName.trim().slice(0, 80);
    }
    if (patch.lastName !== undefined) {
      cleanPatch.lastName = patch.lastName.trim().slice(0, 80);
    }
    if (patch.phone !== undefined) {
      cleanPatch.phone = patch.phone ? patch.phone.trim().slice(0, 32) : null;
    }
    if (patch.city !== undefined) {
      cleanPatch.city = patch.city.trim().slice(0, 64);
    }
    if (patch.district !== undefined) {
      cleanPatch.district = patch.district
        ? patch.district.trim().slice(0, 64)
        : null;
    }
    if (patch.avatarUrl !== undefined) {
      cleanPatch.avatarUrl = patch.avatarUrl ? patch.avatarUrl.trim() : null;
    }
    if (patch.locale !== undefined) {
      cleanPatch.locale = patch.locale.trim().slice(0, 10) || 'tr';
    }

    await firestoreService.update('users', parentUid, cleanPatch);
    return firestoreService.getById('users', parentUid);
  },

  async getParentChildOverviewBundle(
    _parentUid: string,
    familyLink: FamilyLinkDoc
  ): Promise<ParentChildOverviewBundle> {
    if (familyLink.status !== FAMILY_LINK_STATUSES.ACTIVE) {
      return {
        requiresKvkkConsent: false,
        isPendingApproval: true,
        familyLink,
        childSummary: null,
        activeCoachSummary: null,
        todayTasks: null,
        recentExams: [],
        upcomingAppointments: [],
        sharedReports: [],
        announcements: [],
      };
    }

    // KVKK Ön Kontrolü: Açık rıza onaylı değilse hiçbir akademik sorgu çalıştırılmaz
    if (!isFamilyLinkKvkkApproved(familyLink)) {
      return {
        requiresKvkkConsent: true,
        isPendingApproval: false,
        familyLink,
        childSummary: null,
        activeCoachSummary: null,
        todayTasks: null,
        recentExams: [],
        upcomingAppointments: [],
        sharedReports: [],
        announcements: [],
      };
    }

    const studentId = familyLink.studentUserId;
    const todayIso = toIsoDateKey();
    const todayProgramId = buildDailyProgramId(studentId, todayIso);
    const canViewPrograms = familyLink.permissions?.canViewPrograms === true;
    const canViewExams = familyLink.permissions?.canViewExams === true;

    const [
      studentDoc,
      providerLinksRes,
      todayProgramDoc,
      examsRes,
      appointmentsRes,
      reportsRes,
      announcementsRes,
    ] = await Promise.all([
      firestoreService.getById('users', studentId).catch(() => null),
      firestoreService
        .getPaginated('student_provider_links', {
          where: [
            { field: 'studentId', op: '==', value: studentId },
            { field: 'isDeleted', op: '==', value: false },
          ],
          limit: 10,
        })
        .catch(() => ({ items: [] })),
      canViewPrograms
        ? firestoreService
            .getById('daily_programs', todayProgramId)
            .catch(() => null)
        : Promise.resolve(null),
      canViewExams
        ? firestoreService
            .getPaginated('exam_results', {
              where: [{ field: 'studentId', op: '==', value: studentId }],
              orderBy: [{ field: 'examDate', direction: 'desc' }],
              limit: 3,
            })
            .catch(() => ({ items: [] as ExamResultDoc[] }))
        : Promise.resolve({ items: [] as ExamResultDoc[] }),
      firestoreService
        .getPaginated('appointments', {
          where: [
            { field: 'studentId', op: '==', value: studentId },
            { field: 'appointmentDate', op: '>=', value: todayIso },
          ],
          orderBy: [
            { field: 'appointmentDate', direction: 'asc' },
            { field: 'startTime', direction: 'asc' },
          ],
          limit: 6,
        })
        .catch(() => ({ items: [] as AppointmentDoc[] })),
      firestoreService
        .getPaginated('periodic_reports', {
          where: [
            { field: 'studentId', op: '==', value: studentId },
            { field: 'sentToParentAt', op: '!=', value: null },
          ],
          orderBy: [{ field: 'sentToParentAt', direction: 'desc' }],
          limit: 3,
        })
        .catch(async () => {
          const fallbackReports = await firestoreService
            .getPaginated('periodic_reports', {
              where: [
                { field: 'studentId', op: '==', value: studentId },
                { field: 'sentToParentAt', op: '!=', value: null },
              ],
              limit: 10,
            })
            .catch(() => ({ items: [] as PeriodicReportDoc[] }));
          return {
            items: [...fallbackReports.items]
              .sort(
                (a, b) =>
                  getTimestampMillis(b.sentToParentAt) -
                  getTimestampMillis(a.sentToParentAt)
              )
              .slice(0, 3),
          };
        }),
      firestoreService
        .getPaginated('announcements', {
          where: [{ field: 'status', op: '==', value: 'published' }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 3,
        })
        .catch(() => ({ items: [] as AnnouncementDoc[] })),
    ]);

    let activeCourseOrgName: string | null = null;
    if (studentDoc?.activeCourseOrgId) {
      const orgDoc = await firestoreService
        .getById('organizations', studentDoc.activeCourseOrgId)
        .catch(() => null);
      activeCourseOrgName = orgDoc?.name ?? null;
    }

    const snap = familyLink.studentSnapshot ?? {};
    const firstName = studentDoc?.firstName ?? snap.firstName ?? '';
    const lastName = studentDoc?.lastName ?? snap.lastName ?? '';
    const fullName =
      `${firstName} ${lastName}`.trim() || snap.fullName || 'Öğrenci';

    const childSummary: ParentChildSummary = {
      uid: studentId,
      firstName,
      lastName,
      fullName,
      avatarUrl: studentDoc?.avatarUrl ?? snap.avatarUrl ?? null,
      city: studentDoc?.city ?? snap.city ?? '',
      studentProfile: studentDoc?.studentProfile ?? null,
      streakInfo: studentDoc?.streakInfo ?? { count: 0 },
      activeCourseOrgId: studentDoc?.activeCourseOrgId ?? null,
      activeCourseOrgName,
      activeCoachId: studentDoc?.activeCoachId ?? null,
    };

    // Finansal detaylar (prepaidTierCode, lastPrepaidDeductionTxId vb.) hariç yalnızca durum/dönem özeti
    const coachLink =
      providerLinksRes.items.find(
        (l) =>
          l.providerRole === PROVIDER_ROLES.COACH &&
          (l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
            l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
            l.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED)
      ) ?? null;

    const activeCoachSummary: ParentChildCoachingSummary | null = coachLink
      ? {
          linkId: coachLink.id,
          providerId: coachLink.providerId,
          providerRole: coachLink.providerRole,
          providerName:
            coachLink.providerSnapshot?.fullName ||
            coachLink.providerSnapshot?.headline ||
            'Koç',
          orgName: coachLink.providerSnapshot?.orgName ?? null,
          accessStatus: coachLink.accessStatus,
          currentPeriodEnd: coachLink.currentPeriodEnd,
          gracePeriodEnd: coachLink.gracePeriodEnd,
        }
      : null;

    // Yalnızca yayınlanmış tasks döndürülür; draftTasks asla okunup expose edilmez
    let todayTasks: ParentTodayTasksSummary | null = null;
    if (canViewPrograms) {
      const publishedTasks =
        todayProgramDoc && todayProgramDoc.isPublished
          ? mapPublishedTasksOnly(todayProgramDoc.tasks ?? [])
          : [];
      const completedTasks = publishedTasks.filter((item) => item.isDone).length;
      const totalTasks = publishedTasks.length;
      const completionPercent =
        totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

      todayTasks = {
        programDate: todayIso,
        totalTasks,
        completedTasks,
        completionPercent,
        tasks: publishedTasks,
      };
    }

    const upcomingAppointments = appointmentsRes.items
      .filter((a) => a.status !== 'cancelled' && a.status !== 'no_show')
      .slice(0, 3);

    return {
      requiresKvkkConsent: false,
      isPendingApproval: false,
      familyLink,
      childSummary,
      activeCoachSummary,
      todayTasks,
      recentExams: examsRes.items.slice(0, 3),
      upcomingAppointments,
      sharedReports: reportsRes.items
        .filter((r) => r.sentToParentAt !== null)
        .slice(0, 3),
      announcements: announcementsRes.items.slice(0, 3),
    };
  },
};
