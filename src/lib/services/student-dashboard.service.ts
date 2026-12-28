// FILE: src/lib/services/student-dashboard.service.ts
import {
  collection,
  getCountFromServer,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { LINK_ACCESS_STATUSES, PROVIDER_ROLES } from '@/lib/types/constants';
import type {
  DailyProgramDoc,
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import type {
  AnnouncementDoc,
  AppointmentDoc,
} from '@/lib/types/domains/engagement';
import type {
  OrganizationDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import { toIsoDateKey } from '@/lib/utils/date';
import { buildDailyProgramId } from '@/lib/utils/ids';
import {
  enrichLinksWithRealProviderNames,
  isGenericProviderLabel,
} from '@/lib/utils/provider-display-name';
import { firestoreService } from './firestore.service';

export interface DailyTasksProgress {
  isPublished: boolean;
  totalTasks: number;
  completedTasks: number;
  completionRate: number;
  totalTargetCount: number;
  totalCompletedCount: number;
}

export type StudentCoachBannerMode =
  | 'none'
  | 'pending_approval'
  | 'active'
  | 'grace_period'
  | 'frozen_locked';

export interface StudentCoachBannerState {
  mode: StudentCoachBannerMode;
  activeLink: StudentProviderLinkDoc | null;
  coachDisplayName: string | null;
  coachAvatarUrl: string | null;
  remainingDays: number;
  graceRemainingDays: number;
  lockedFeatures: string[];
}

export interface StudentOverviewBundle {
  student: UserDoc | null;
  activeCoachLink: StudentProviderLinkDoc | null;
  pendingCoachLink: StudentProviderLinkDoc | null;
  coachBanner: StudentCoachBannerState;
  activeCourseOrg: OrganizationDoc | null;
  todayProgram: DailyProgramDoc | null;
  todayProgress: DailyTasksProgress;
  recentExams: ExamResultDoc[];
  lastExamNet: number | null;
  upcomingAppointments: AppointmentDoc[];
  announcements: AnnouncementDoc[];
  unreadNotificationsCount: number;
}

function computeRemainingDaysFromTs(
  ts: FirestoreTimestamp | null | undefined,
  nowMs = Date.now()
): number {
  if (!ts || typeof ts.toMillis !== 'function') {
    return 0;
  }
  const diff = ts.toMillis() - nowMs;
  if (diff <= 0) {
    return 0;
  }
  return Math.ceil(diff / 86_400_000);
}

/**
 * Saf Fonksiyon: Öğrencinin bugünkü yayınlanmış görevlerinin tamamlanma oranını hesaplar.
 */
export function calculateDailyTasksProgress(
  program: DailyProgramDoc | null | undefined
): DailyTasksProgress {
  if (!program || !program.isPublished) {
    return {
      isPublished: false,
      totalTasks: 0,
      completedTasks: 0,
      completionRate: 0,
      totalTargetCount: 0,
      totalCompletedCount: 0,
    };
  }

  const tasks = Array.isArray(program.tasks) ? program.tasks : [];
  const totalTasks = tasks.length;
  let completedTasks = 0;
  let totalTargetCount = 0;
  let totalCompletedCount = 0;

  for (const task of tasks) {
    if (task.isDone) {
      completedTasks += 1;
    }
    totalTargetCount += Math.max(0, Number(task.targetCount) || 0);
    totalCompletedCount += Math.max(0, Number(task.completedCount) || 0);
  }

  const completionRate =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return {
    isPublished: true,
    totalTasks,
    completedTasks,
    completionRate,
    totalTargetCount,
    totalCompletedCount,
  };
}

/**
 * Saf Fonksiyon: Öğrencinin koçluk bağ durumuna göre banner ve kilitleme özetini hesaplar.
 */
export function computeStudentCoachBannerState(
  link: StudentProviderLinkDoc | null | undefined,
  nowMs = Date.now()
): StudentCoachBannerState {
  if (!link) {
    return {
      mode: 'none',
      activeLink: null,
      coachDisplayName: null,
      coachAvatarUrl: null,
      remainingDays: 0,
      graceRemainingDays: 0,
      lockedFeatures: [],
    };
  }

  const rawSnapFull = link.providerSnapshot?.fullName?.trim() ?? '';
  const rawSnapCombined = [
    link.providerSnapshot?.firstName?.trim() ?? '',
    link.providerSnapshot?.lastName?.trim() ?? '',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();
  const coachDisplayName =
    (rawSnapFull && !isGenericProviderLabel(rawSnapFull) ? rawSnapFull : null) ||
    (rawSnapCombined && !isGenericProviderLabel(rawSnapCombined)
      ? rawSnapCombined
      : null) ||
    null;

  const base = {
    activeLink: link,
    coachDisplayName,
    coachAvatarUrl: link.providerSnapshot?.avatarUrl ?? null,
    remainingDays: computeRemainingDaysFromTs(link.currentPeriodEnd, nowMs),
    graceRemainingDays: computeRemainingDaysFromTs(
      link.gracePeriodEnd ?? link.currentPeriodEnd,
      nowMs
    ),
    lockedFeatures: Array.isArray(link.lockedFeatures)
      ? [...link.lockedFeatures]
      : [],
  };

  if (link.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED) {
    return { ...base, mode: 'frozen_locked' };
  }
  if (link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD) {
    return { ...base, mode: 'grace_period' };
  }
  if (link.accessStatus === LINK_ACCESS_STATUSES.ACTIVE) {
    return { ...base, mode: 'active' };
  }
  if (link.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL) {
    return { ...base, mode: 'pending_approval' };
  }

  return {
    mode: 'none',
    activeLink: null,
    coachDisplayName: null,
    coachAvatarUrl: null,
    remainingDays: 0,
    graceRemainingDays: 0,
    lockedFeatures: [],
  };
}

class StudentDashboardService {
  async getStudentOverviewBundle(uid: string): Promise<StudentOverviewBundle> {
    const todayIso = toIsoDateKey();
    const todayProgramId = buildDailyProgramId(uid, todayIso);

    const [
      student,
      linksResult,
      todayProgram,
      examsResult,
      appointmentsResult,
      announcementsResult,
      unreadCountSnap,
    ] = await Promise.all([
      firestoreService.getById('users', uid).catch(() => null),
      firestoreService
        .getPaginated('student_provider_links', {
          where: [{ field: 'studentId', op: '==', value: uid }],
          limit: 20,
        })
        .catch(() => ({
          items: [] as StudentProviderLinkDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
      firestoreService
        .getById('daily_programs', todayProgramId)
        .catch(() => null),
      this.fetchRecentExamsSafe(uid),
      this.fetchUpcomingAppointmentsSafe(uid, todayIso),
      firestoreService
        .getPaginated('announcements', {
          where: [{ field: 'status', op: '==', value: 'published' }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 4,
        })
        .catch(() => ({
          items: [] as AnnouncementDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        })),
      getCountFromServer(
        query(
          collection(db, 'notifications'),
          where('userId', '==', uid),
          where('isRead', '==', false)
        )
      ).catch(() => null),
    ]);

    const enrichedLinks = await enrichLinksWithRealProviderNames(
      linksResult.items
    );
    const coachLinks = enrichedLinks.filter(
      (l) => l.providerRole === PROVIDER_ROLES.COACH
    );

    const activeCoachLink =
      coachLinks.find(
        (l) =>
          (student?.activeCoachLinkId && l.id === student.activeCoachLinkId) ||
          l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
          l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
          l.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED
      ) ?? null;

    const pendingCoachLink =
      coachLinks.find(
        (l) => l.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
      ) ?? null;

    const coachBanner = computeStudentCoachBannerState(
      activeCoachLink ?? pendingCoachLink
    );

    const orgIdToLoad =
      student?.activeCourseOrgId ?? activeCoachLink?.orgId ?? null;
    const activeCourseOrg = orgIdToLoad
      ? await firestoreService
          .getById('organizations', orgIdToLoad)
          .catch(() => null)
      : null;

    const todayProgress = calculateDailyTasksProgress(todayProgram);
    const lastExamNet =
      examsResult.length > 0 && typeof examsResult[0]?.totalNet === 'number'
        ? examsResult[0].totalNet
        : null;

    const unreadNotificationsCount = unreadCountSnap
      ? unreadCountSnap.data().count
      : 0;

    return {
      student,
      activeCoachLink,
      pendingCoachLink,
      coachBanner,
      activeCourseOrg,
      todayProgram,
      todayProgress,
      recentExams: examsResult,
      lastExamNet,
      upcomingAppointments: appointmentsResult,
      announcements: announcementsResult.items,
      unreadNotificationsCount,
    };
  }

  private async fetchRecentExamsSafe(uid: string): Promise<ExamResultDoc[]> {
    try {
      const res = await firestoreService.getPaginated('exam_results', {
        where: [{ field: 'studentId', op: '==', value: uid }],
        orderBy: [{ field: 'examDate', direction: 'desc' }],
        limit: 3,
      });
      return res.items;
    } catch {
      const fallback = await firestoreService
        .getPaginated('exam_results', {
          where: [{ field: 'studentId', op: '==', value: uid }],
          limit: 15,
        })
        .catch(() => ({ items: [] as ExamResultDoc[] }));
      return [...fallback.items]
        .sort((a, b) => b.examDate.localeCompare(a.examDate))
        .slice(0, 3);
    }
  }

  private async fetchUpcomingAppointmentsSafe(
    uid: string,
    todayIso: string
  ): Promise<AppointmentDoc[]> {
    try {
      const res = await firestoreService.getPaginated('appointments', {
        where: [
          { field: 'studentId', op: '==', value: uid },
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
          where: [{ field: 'studentId', op: '==', value: uid }],
          limit: 20,
        })
        .catch(() => ({ items: [] as AppointmentDoc[] }));
      return fallback.items
        .filter(
          (a) => a.status !== 'cancelled' && a.appointmentDate >= todayIso
        )
        .sort((a, b) => {
          const dateDiff = a.appointmentDate.localeCompare(b.appointmentDate);
          return dateDiff !== 0
            ? dateDiff
            : a.startTime.localeCompare(b.startTime);
        })
        .slice(0, 3);
    }
  }
}

export const studentDashboardService = new StudentDashboardService();
