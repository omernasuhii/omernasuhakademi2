// FILE: src/lib/services/periodic-reports.service.ts
import {
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auditService } from '@/lib/services/audit.service';
import { formatIsoDateKey } from '@/lib/services/daily-program.service';
import { errorService } from '@/lib/services/error.service';
import {
  firestoreService,
  type WhereClause,
} from '@/lib/services/firestore.service';
import { callGeneratePeriodicReportPdf } from '@/lib/services/functions-client.service';
import { AUDIT_ACTION_TYPES, TTL_DAYS } from '@/lib/types/constants';
import type {
  DailyProgramDoc,
  ExamResultDoc,
  PeriodicReportDoc,
  PeriodicReportMetricsSnapshot,
  StudySessionDoc,
} from '@/lib/types/domains/academic';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import type { UserDoc } from '@/lib/types/domains/identity';
import type { ISODateString, PaginatedResult } from '@/lib/types/primitives';
import { buildDailyProgramId } from '@/lib/utils/ids';

export type ReportPeriodType = 'weekly' | 'monthly';

export interface ComputedPeriodMetricsBundle {
  metricsSnapshot: PeriodicReportMetricsSnapshot;
  totalTaskCount: number;
  taskCompletionRate: number;
  avgFocusScore: number;
  plannedAppointmentCount: number;
  attendedAppointmentCount: number;
}

export interface ListCoachReportsFilters {
  studentId?: string | 'all';
  periodType?: string | 'all';
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface CreatePeriodicReportInput {
  orgId: string | null;
  studentId: string;
  coachId: string;
  periodType: ReportPeriodType;
  periodStart: ISODateString;
  periodEnd: ISODateString;
  metricsSnapshot: PeriodicReportMetricsSnapshot;
  coachEvaluationText: string;
  nextPeriodTargets: readonly string[];
  shareWithParent: boolean;
  autoGeneratePdf: boolean;
}

export interface CreatePeriodicReportResult {
  reportId: string;
  pdfStoragePath: string | null;
  pdfDownloadUrl: string | null;
  pdfError: string | null;
}

const TARGETS_MARKER = '[Gelecek Dönem Hedefleri]';

export function encodeCoachEvaluationWithTargets(
  comment: string | null | undefined,
  targets: readonly string[]
): string | null {
  const cleanComment = (comment ?? '').trim();
  const cleanTargets = targets
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 10);

  if (!cleanComment && cleanTargets.length === 0) {
    return null;
  }

  if (cleanTargets.length === 0) {
    return cleanComment;
  }

  const targetLines = cleanTargets.map((item) => `- ${item}`).join('\n');
  if (!cleanComment) {
    return `${TARGETS_MARKER}\n${targetLines}`;
  }
  return `${cleanComment}\n\n${TARGETS_MARKER}\n${targetLines}`;
}

export function parseCoachEvaluationWithTargets(
  rawEvaluation: string | null | undefined
): { comment: string; targets: string[] } {
  if (!rawEvaluation || !rawEvaluation.trim()) {
    return { comment: '', targets: [] };
  }
  const idx = rawEvaluation.indexOf(TARGETS_MARKER);
  if (idx === -1) {
    return { comment: rawEvaluation.trim(), targets: [] };
  }
  const comment = rawEvaluation.slice(0, idx).trim();
  const targetBlock = rawEvaluation.slice(idx + TARGETS_MARKER.length).trim();
  const targets = targetBlock
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((line) => line.length > 0);

  return { comment, targets };
}

function enumerateIsoDatesInRange(
  startIso: ISODateString,
  endIso: ISODateString,
  maxDays = 31
): ISODateString[] {
  const start = new Date(`${startIso}T12:00:00`);
  const end = new Date(`${endIso}T12:00:00`);
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start > end
  ) {
    return [];
  }

  const keys: ISODateString[] = [];
  const cursor = new Date(start.getTime());
  while (cursor <= end && keys.length < maxDays) {
    keys.push(formatIsoDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

function buildUserFullName(user: UserDoc | null, fallbackId: string): string {
  if (!user) return fallbackId;
  const full = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
  return full || user.username || fallbackId;
}

function getCreatedAtMillis(docItem: PeriodicReportDoc): number {
  const ts = docItem.createdAt;
  if (ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return 0;
}

async function notifyReportSharedBestEffort(params: {
  studentId: string;
  orgId: string | null;
  reportId: string;
  periodStart: string;
  periodEnd: string;
}): Promise<void> {
  try {
    const expiresAt = Timestamp.fromMillis(
      Date.now() + TTL_DAYS.notifications * 86_400_000
    );
    const nowTs = Timestamp.now();

    await firestoreService
      .create(
        'notifications',
        {
          userId: params.studentId,
          orgId: params.orgId,
          notifType: 'periodic_report_shared',
          title: 'Dönemsel Gelişim Raporu Paylaşıldı',
          message: `${params.periodStart} – ${params.periodEnd} dönemine ait koçluk gelişim raporu ve PDF özeti paylaşıldı.`,
          actionLink: '/ogrenci/ozet',
          isRead: false,
          expiresAt,
          createdAt: nowTs,
        },
        { audit: false }
      )
      .catch(() => null);
  } catch {
    // Bildirim hatası rapor oluşturma / paylaşım işlemini kesmez
  }
}

export const periodicReportsService = {
  async computeStudentPeriodMetrics(
    studentId: string,
    periodStart: ISODateString,
    periodEnd: ISODateString
  ): Promise<ComputedPeriodMetricsBundle> {
    const dateKeys = enumerateIsoDatesInRange(periodStart, periodEnd, 31);

    const [programSnaps, sessionsPage, examsPage, appointmentsPage] =
      await Promise.all([
        Promise.all(
          dateKeys.map((dateKey) =>
            firestoreService
              .getById('daily_programs', buildDailyProgramId(studentId, dateKey))
              .catch(() => null)
          )
        ),
        firestoreService
          .getPaginated('study_sessions', {
            where: [{ field: 'studentId', op: '==', value: studentId }],
            limit: 100,
          })
          .catch(() => ({ items: [] as StudySessionDoc[] })),
        firestoreService
          .getPaginated('exam_results', {
            where: [{ field: 'studentId', op: '==', value: studentId }],
            limit: 50,
          })
          .catch(() => ({ items: [] as ExamResultDoc[] })),
        firestoreService
          .getPaginated('appointments', {
            where: [{ field: 'studentId', op: '==', value: studentId }],
            limit: 50,
          })
          .catch(() => ({ items: [] as AppointmentDoc[] })),
      ]);

    let totalTaskCount = 0;
    let completedTaskCount = 0;
    let solvedQuestionCount = 0;

    for (const prog of programSnaps as Array<DailyProgramDoc | null>) {
      if (!prog || !prog.isPublished) continue;
      const tasks = Array.isArray(prog.tasks) ? prog.tasks : [];
      for (const task of tasks) {
        totalTaskCount += 1;
        if (task.isDone) {
          completedTaskCount += 1;
        }
        const completed = Math.max(0, Number(task.completedCount ?? 0));
        if (task.type === 'question_solve' || completed > 0) {
          if (task.type === 'question_solve') {
            solvedQuestionCount += completed;
          }
        }
      }
    }

    const periodSessions = sessionsPage.items.filter(
      (s) => s.sessionDate >= periodStart && s.sessionDate <= periodEnd
    );
    let totalSeconds = 0;
    let focusSum = 0;
    let focusCount = 0;
    for (const s of periodSessions) {
      totalSeconds += Math.max(0, Number(s.durationSeconds ?? 0));
      if (typeof s.focusScore === 'number' && Number.isFinite(s.focusScore)) {
        focusSum += s.focusScore;
        focusCount += 1;
      }
    }
    const totalStudyMinutes = Math.round(totalSeconds / 60);
    const avgFocusScore = focusCount > 0 ? Math.round(focusSum / focusCount) : 0;

    const periodExams = examsPage.items.filter(
      (e) => e.examDate >= periodStart && e.examDate <= periodEnd
    );
    const examCount = periodExams.length;
    const averageNet =
      examCount > 0
        ? Math.round(
            (periodExams.reduce((sum, ex) => sum + (ex.totalNet ?? 0), 0) /
              examCount) *
              100
          ) / 100
        : 0;

    const periodAppointments = appointmentsPage.items.filter(
      (a) =>
        a.appointmentDate >= periodStart &&
        a.appointmentDate <= periodEnd &&
        a.status !== 'cancelled'
    );
    const plannedAppointmentCount = periodAppointments.length;
    const attendedAppointmentCount = periodAppointments.filter(
      (a) => a.status === 'completed' || a.status === 'confirmed'
    ).length;

    const taskCompletionRate =
      totalTaskCount > 0
        ? Math.round((completedTaskCount / totalTaskCount) * 100)
        : 0;

    const attendanceRate =
      plannedAppointmentCount > 0
        ? Math.round((attendedAppointmentCount / plannedAppointmentCount) * 100)
        : taskCompletionRate;

    return {
      metricsSnapshot: {
        completedTaskCount,
        totalStudyMinutes,
        solvedQuestionCount,
        examCount,
        averageNet,
        attendanceRate,
      },
      totalTaskCount,
      taskCompletionRate,
      avgFocusScore,
      plannedAppointmentCount,
      attendedAppointmentCount,
    };
  },

  async listCoachReportsPaginated(
    coachId: string,
    filters: ListCoachReportsFilters = {}
  ): Promise<
    PaginatedResult<PeriodicReportDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 20;
    const whereClauses: WhereClause[] = [
      { field: 'coachId', op: '==', value: coachId },
    ];
    if (filters.studentId && filters.studentId !== 'all') {
      whereClauses.push({
        field: 'studentId',
        op: '==',
        value: filters.studentId,
      });
    }
    if (filters.periodType && filters.periodType !== 'all') {
      whereClauses.push({
        field: 'periodType',
        op: '==',
        value: filters.periodType,
      });
    }

    try {
      return await firestoreService.getPaginated('periodic_reports', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch {
      const fallback = await firestoreService.getPaginated('periodic_reports', {
        where: [{ field: 'coachId', op: '==', value: coachId }],
        limit: Math.min(safeLimit * 2, 50),
        cursor: filters.cursor ?? null,
      });
      const filtered = fallback.items
        .filter((item) => {
          if (
            filters.studentId &&
            filters.studentId !== 'all' &&
            item.studentId !== filters.studentId
          ) {
            return false;
          }
          if (
            filters.periodType &&
            filters.periodType !== 'all' &&
            item.periodType !== filters.periodType
          ) {
            return false;
          }
          return true;
        })
        .sort((a, b) => getCreatedAtMillis(b) - getCreatedAtMillis(a));
      return {
        items: filtered,
        nextCursor: fallback.nextCursor,
        lastCursor: fallback.lastCursor,
        hasMore: fallback.hasMore,
      };
    }
  },

  async listSharedStudentReports(
    studentId: string,
    viewerRole: 'student' | 'parent',
    limit = 20
  ): Promise<PeriodicReportDoc[]> {
    try {
      const page = await firestoreService.getPaginated('periodic_reports', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit,
      });
      if (viewerRole === 'parent') {
        return page.items.filter((item) => item.sentToParentAt !== null);
      }
      return page.items;
    } catch {
      const fallback = await firestoreService.getPaginated('periodic_reports', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit: Math.min(limit * 2, 40),
      });
      const sorted = [...fallback.items].sort(
        (a, b) => getCreatedAtMillis(b) - getCreatedAtMillis(a)
      );
      if (viewerRole === 'parent') {
        return sorted.filter((item) => item.sentToParentAt !== null);
      }
      return sorted;
    }
  },

  async createPeriodicReportWithPdf(
    input: CreatePeriodicReportInput
  ): Promise<CreatePeriodicReportResult> {
    const encodedEvaluation = encodeCoachEvaluationWithTargets(
      input.coachEvaluationText,
      input.nextPeriodTargets
    );

    const reportId = await firestoreService.create(
      'periodic_reports',
      {
        orgId: input.orgId,
        studentId: input.studentId,
        coachId: input.coachId,
        periodType: input.periodType,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        metricsSnapshot: input.metricsSnapshot,
        coachEvaluation: encodedEvaluation,
        aiAnalysisText: null,
        pdfStoragePath: null,
        pdfDownloadUrl: null,
        sentToParentAt: input.shareWithParent ? Timestamp.now() : null,
      },
      { orgId: input.orgId }
    );

    let pdfStoragePath: string | null = null;
    let pdfDownloadUrl: string | null = null;
    let pdfError: string | null = null;

    if (input.autoGeneratePdf) {
      try {
        const pdfRes = await callGeneratePeriodicReportPdf(reportId);
        pdfStoragePath = pdfRes.pdfStoragePath;
        pdfDownloadUrl = pdfRes.pdfDownloadUrl;
      } catch (err) {
        pdfError =
          err instanceof Error
            ? err.message
            : 'PDF arka plan üretimi tamamlanamadı.';
        void errorService.capture(err, {
          userId: input.coachId,
          collection: 'periodic_reports',
          docId: reportId,
          operation: 'generatePeriodicReportPdf',
          severity: 'warning',
        });
      }
    }

    if (input.shareWithParent) {
      await notifyReportSharedBestEffort({
        studentId: input.studentId,
        orgId: input.orgId,
        reportId,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      });
    }

    return {
      reportId,
      pdfStoragePath,
      pdfDownloadUrl,
      pdfError,
    };
  },

  async regenerateReportPdf(
    reportId: string
  ): Promise<{ pdfStoragePath: string; pdfDownloadUrl: string }> {
    return callGeneratePeriodicReportPdf(reportId);
  },

  async updateReportShareSettings(
    report: PeriodicReportDoc,
    shareWithParent: boolean,
    actorId: string
  ): Promise<void> {
    const nextSentAt = shareWithParent ? Timestamp.now() : null;
    await firestoreService.update(
      'periodic_reports',
      report.id,
      { sentToParentAt: nextSentAt },
      { orgId: report.orgId, audit: false }
    );

    await auditService.record({
      orgId: report.orgId,
      performedBy: actorId,
      actionType: AUDIT_ACTION_TYPES.UPDATE,
      targetCollection: 'periodic_reports',
      targetDocId: report.id,
      changesDiff: {
        sentToParentAt: {
          from: Boolean(report.sentToParentAt),
          to: shareWithParent,
          before: Boolean(report.sentToParentAt),
          after: shareWithParent,
        },
      },
    });

    if (shareWithParent) {
      await notifyReportSharedBestEffort({
        studentId: report.studentId,
        orgId: report.orgId,
        reportId: report.id,
        periodStart: report.periodStart,
        periodEnd: report.periodEnd,
      });
    }
  },

  async resolveStudentDisplayNames(
    studentIds: readonly string[]
  ): Promise<Record<string, string>> {
    const unique = Array.from(new Set(studentIds.filter((id) => id.trim())));
    if (unique.length === 0) return {};
    const users = await Promise.all(
      unique.slice(0, 30).map((uid) =>
        firestoreService.getById('users', uid).catch(() => null)
      )
    );
    const map: Record<string, string> = {};
    unique.slice(0, 30).forEach((uid, idx) => {
      map[uid] = buildUserFullName(users[idx] ?? null, uid);
    });
    return map;
  },
};
