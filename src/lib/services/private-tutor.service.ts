// FILE: src/lib/services/private-tutor.service.ts
import {
  serverTimestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  AUDIT_ACTION_TYPES,
  CONTEXT_TYPES,
  DELIVERY_MODES,
  LINK_ACCESS_STATUSES,
  PROVIDER_ROLES,
  SUBSCRIBER_TYPES,
  TTL_DAYS,
  type DeliveryMode,
  type LinkAccessStatus,
} from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
  DailyProgramDoc,
  DailyProgramTask,
  ExamAnalysisDoc,
  ExamResultDoc,
  ProviderDayNote,
} from '@/lib/types/domains/academic';
import type { QuestionVaultDoc } from '@/lib/types/domains/ai-crm-media';
import type {
  ProviderClientLedgerDoc,
  SubscriptionDoc,
} from '@/lib/types/domains/commerce';
import type {
  AppointmentDoc,
  ConversationDoc,
  ConversationMessageDoc,
  PricingVariation,
  ProviderScheduleDoc,
  ServiceDoc,
  WeeklyHoursMap,
} from '@/lib/types/domains/engagement';
import type {
  FamilyLinkDoc,
  MembershipDoc,
  ProviderProfileDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import {
  listEnrichedStudentBooks,
  type EnrichedStudentBook,
} from './student-books.service';
import type {
  FirestoreTimestamp,
  ISODateString,
  PaginatedResult,
} from '@/lib/types/primitives';
import { buildDailyProgramId, buildProviderScheduleId } from '@/lib/utils/ids';
import {
  computeChangesDiff,
  computeExpiresAt,
} from '@/lib/utils/service-guards';
import { appointmentsService } from './appointments.service';
import { auditService } from './audit.service';
import {
  computePersonalLedgerSummary,
  type PersonalLedgerSummary,
} from './coach-finance.service';
import {
  WEEKDAY_KEYS,
  validateWeeklyHours,
  type SaveCoachScheduleInput,
} from './coach-profile.service';
import { discoveryService } from './discovery.service';
import { AppError } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';

export interface TutorOverviewBundle {
  activeStudentsCount: number;
  pendingRequestsCount: number;
  studentQuotaLimit: number;
  remainingQuotaSlots: number;
  quotaSubscription: SubscriptionDoc | null;
  todayLessons: AppointmentDoc[];
  upcomingLessons: AppointmentDoc[];
  openQuestions: QuestionVaultDoc[];
  ledgerSummary: PersonalLedgerSummary;
  publishedCoursesCount: number;
  studentNameMap: Record<string, string>;
}

export interface TutorStudentPortfolioRow {
  link: StudentProviderLinkDoc;
  studentName: string;
  openQuestionsCount: number;
}

export interface TutorQuestionVaultFilters {
  studentId?: string;
  status?: string;
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface TutorHomeworkWeekBundle {
  programsByDate: Record<string, DailyProgramDoc | null>;
  studentBooks: EnrichedStudentBook[];
  subjects: CurriculumSubjectDoc[];
  topics: CurriculumTopicDoc[];
  activeLink: StudentProviderLinkDoc | null;
}

export interface AddTutorHomeworkTaskInput {
  tutorUid: string;
  studentId: string;
  link: StudentProviderLinkDoc;
  dateKey: ISODateString;
  taskType: string;
  subjectId: string | null;
  topicId: string | null;
  resourceId: string | null;
  targetCount: number;
  tutorNote?: string;
}

export interface TutorStudentExamsBundle {
  exams: ExamResultDoc[];
  analysesByExamId: Record<string, ExamAnalysisDoc>;
  subjects: CurriculumSubjectDoc[];
  topics: CurriculumTopicDoc[];
}

export interface TutorParentLinkCandidate {
  studentId: string;
  studentName: string;
  familyLink: FamilyLinkDoc;
  parentDisplayName: string;
  existingConversationId: string | null;
}

export interface TutorParentChatBundle {
  activeLinks: StudentProviderLinkDoc[];
  candidates: TutorParentLinkCandidate[];
  conversations: ConversationDoc[];
}

export interface TutorProfileShowcaseInput {
  city: string;
  district: string | null;
  deliveryModes: DeliveryMode[];
  subjectIds: string[];
  levelIds: string[];
  headline: string | null;
  bio: string | null;
  experienceYears: number;
  displayHourlyRate: number | null;
  isDiscoverable: boolean;
  acceptingNewStudents: boolean;
  maxStudentCapacity: number;
}

export interface UpsertTutorServiceInput {
  id?: string;
  title: string;
  description: string | null;
  serviceType: string;
  subjectId: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  basePrice: number;
  pricingVariations?: PricingVariation[];
  isOnlineAvailable: boolean;
  maxParticipants: number;
  cancellationPolicy: string | null;
  isActive: boolean;
}

export interface TutorProfileBundle {
  user: UserDoc | null;
  providerProfile: ProviderProfileDoc;
  isPersistedProfile: boolean;
  tutorServices: ServiceDoc[];
  schedules: ProviderScheduleDoc[];
  affiliatedMemberships: MembershipDoc[];
  curriculumLevels: CurriculumLevelDoc[];
  curriculumSubjects: CurriculumSubjectDoc[];
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  return (
    err instanceof Error &&
    (err.message.toLowerCase().includes('index') ||
      err.message.toLowerCase().includes('failed_precondition'))
  );
}

function getTodayIso(): ISODateString {
  return new Date().toISOString().slice(0, 10);
}

function parseMinutesFromHHMM(hhmm: string): number {
  const parts = hhmm.split(':');
  return Number(parts[0] ?? 0) * 60 + Number(parts[1] ?? 0);
}

function buildDefaultTutorProfile(
  uid: string,
  userDoc: UserDoc | null
): ProviderProfileDoc {
  return {
    id: uid,
    userId: uid,
    providerRoles: [PROVIDER_ROLES.PRIVATE_TUTOR],
    city: userDoc?.city || 'Aksaray',
    district: userDoc?.district || 'Merkez',
    deliveryModes: [DELIVERY_MODES.ONLINE, DELIVERY_MODES.IN_PERSON],
    subjectIds: [],
    levelIds: [],
    headline: '',
    bio: '',
    experienceYears: 1,
    displayHourlyRate: 750,
    displayMonthlyCoachingFee: null,
    affiliatedOrgIds: [],
    isVerified: false,
    isDiscoverable: false,
    acceptingNewStudents: true,
    maxStudentCapacity: 15,
    activeStudentCount: 0,
    avgRating: 0,
    reviewCount: 0,
    isDeleted: false,
    createdAt: userDoc?.createdAt ?? ({ toMillis: () => Date.now() } as never),
    updatedAt: userDoc?.updatedAt ?? ({ toMillis: () => Date.now() } as never),
  };
}

class PrivateTutorService {
  async listTutorSubscriptions(tutorUid: string): Promise<SubscriptionDoc[]> {
    const cleanUid = tutorUid.trim();
    if (!cleanUid) return [];
    const res = await firestoreService
      .getPaginated('subscriptions', {
        where: [
          { field: 'userId', op: '==', value: cleanUid },
          {
            field: 'subscriberType',
            op: '==',
            value: SUBSCRIBER_TYPES.PRIVATE_TUTOR,
          },
        ],
        limit: 10,
      })
      .catch(async () => {
        const fb = await firestoreService
          .getPaginated('subscriptions', {
            where: [{ field: 'userId', op: '==', value: cleanUid }],
            limit: 15,
          })
          .catch(() => ({ items: [] as SubscriptionDoc[] }));
        return {
          items: fb.items.filter(
            (s) => s.subscriberType === SUBSCRIBER_TYPES.PRIVATE_TUTOR
          ),
        };
      });

    return res.items.sort((a, b) => {
      const aActive = a.status === 'active' ? 0 : 1;
      const bActive = b.status === 'active' ? 0 : 1;
      return aActive - bActive;
    });
  }

  async listTutorLinks(
    tutorUid: string,
    statusFilter: LinkAccessStatus | 'all' = 'all',
    limitCount = 50,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null
  ): Promise<
    PaginatedResult<StudentProviderLinkDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanUid = tutorUid.trim();
    if (!cleanUid) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }

    const whereClauses: WhereClause[] = [
      { field: 'providerId', op: '==', value: cleanUid },
      { field: 'providerRole', op: '==', value: PROVIDER_ROLES.PRIVATE_TUTOR },
    ];
    if (statusFilter !== 'all') {
      whereClauses.push({ field: 'accessStatus', op: '==', value: statusFilter });
    }

    try {
      return await firestoreService.getPaginated('student_provider_links', {
        where: whereClauses,
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: limitCount,
        cursor,
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        const fallback = await firestoreService.getPaginated(
          'student_provider_links',
          {
            where: [{ field: 'providerId', op: '==', value: cleanUid }],
            limit: Math.min(limitCount * 2, 80),
            cursor,
          }
        );
        const filtered = fallback.items.filter((item) => {
          if (item.providerRole !== PROVIDER_ROLES.PRIVATE_TUTOR) return false;
          if (statusFilter !== 'all' && item.accessStatus !== statusFilter) {
            return false;
          }
          return true;
        });
        return {
          items: filtered.slice(0, limitCount),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw err;
    }
  }

  async getTutorOverviewBundle(tutorUid: string): Promise<TutorOverviewBundle> {
    const cleanUid = tutorUid.trim();
    const todayIso = getTodayIso();

    const [
      linksPage,
      subs,
      apptsPage,
      questionsPage,
      ledgerPage,
      coursesPage,
      profileDoc,
    ] = await Promise.all([
      this.listTutorLinks(cleanUid, 'all', 60),
      this.listTutorSubscriptions(cleanUid),
      appointmentsService
        .listAppointmentsPaginated({
          providerId: cleanUid,
          fromDate: todayIso,
          limit: 40,
        })
        .catch(() => ({ items: [] as AppointmentDoc[] })),
      this.listTutorQuestionVaultPaginated(cleanUid, {
        status: 'needs_review',
        limit: 20,
      }).catch(() => ({ items: [] as QuestionVaultDoc[] })),
      firestoreService
        .getPaginated('provider_client_ledgers', {
          where: [{ field: 'providerId', op: '==', value: cleanUid }],
          limit: 50,
        })
        .catch(() => ({ items: [] as ProviderClientLedgerDoc[] })),
      firestoreService
        .getPaginated('courses', {
          where: [{ field: 'instructorId', op: '==', value: cleanUid }],
          limit: 30,
        })
        .catch(() => ({ items: [] })),
      firestoreService.getById('provider_profiles', cleanUid).catch(() => null),
    ]);

    const activeLinks = linksPage.items.filter(
      (l) =>
        l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
        l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
    );
    const pendingLinks = linksPage.items.filter(
      (l) => l.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
    );

    const activeSub = subs.find((s) => s.status === 'active') ?? subs[0] ?? null;
    const studentQuotaLimit =
      activeSub?.activeStudentQuota ?? profileDoc?.maxStudentCapacity ?? 10;
    const remainingQuotaSlots = Math.max(
      0,
      studentQuotaLimit - activeLinks.length
    );

    const studentNameMap: Record<string, string> = {};
    for (const l of linksPage.items) {
      studentNameMap[l.studentId] = l.studentSnapshot?.fullName || 'Öğrenci';
    }

    const todayLessons = apptsPage.items
      .filter(
        (a) => a.appointmentDate === todayIso && a.status !== 'cancelled'
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    const upcomingLessons = apptsPage.items
      .filter(
        (a) => a.appointmentDate >= todayIso && a.status !== 'cancelled'
      )
      .sort((a, b) => {
        if (a.appointmentDate !== b.appointmentDate) {
          return a.appointmentDate.localeCompare(b.appointmentDate);
        }
        return a.startTime.localeCompare(b.startTime);
      });

    const publishedCoursesCount = coursesPage.items.filter(
      (c) => (c as { status?: string }).status === 'published'
    ).length;

    return {
      activeStudentsCount: activeLinks.length,
      pendingRequestsCount: pendingLinks.length,
      studentQuotaLimit,
      remainingQuotaSlots,
      quotaSubscription: activeSub,
      todayLessons,
      upcomingLessons,
      openQuestions: questionsPage.items,
      ledgerSummary: computePersonalLedgerSummary(ledgerPage.items),
      publishedCoursesCount,
      studentNameMap,
    };
  }

  async listTutorStudentsWithQuestionCounts(
    tutorUid: string,
    statusFilter: LinkAccessStatus | 'all' = 'all',
    limitCount = 25,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null
  ): Promise<{
    rows: TutorStudentPortfolioRow[];
    nextCursor: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
    quotaLimit: number;
    activeCount: number;
  }> {
    const [linksPage, openQuestions, subs, profileDoc] = await Promise.all([
      this.listTutorLinks(tutorUid, statusFilter, limitCount, cursor),
      this.listTutorQuestionVaultPaginated(tutorUid, {
        status: 'needs_review',
        limit: 80,
      }).catch(() => ({ items: [] as QuestionVaultDoc[] })),
      this.listTutorSubscriptions(tutorUid),
      firestoreService.getById('provider_profiles', tutorUid).catch(() => null),
    ]);

    const qCountByStudent = new Map<string, number>();
    for (const q of openQuestions.items) {
      qCountByStudent.set(
        q.studentId,
        (qCountByStudent.get(q.studentId) ?? 0) + 1
      );
    }

    const activeCount = linksPage.items.filter(
      (l) =>
        l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
        l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
    ).length;

    const activeSub = subs.find((s) => s.status === 'active') ?? subs[0] ?? null;
    const quotaLimit =
      activeSub?.activeStudentQuota ?? profileDoc?.maxStudentCapacity ?? 10;

    return {
      rows: linksPage.items.map((link) => ({
        link,
        studentName: link.studentSnapshot?.fullName || 'Öğrenci',
        openQuestionsCount: qCountByStudent.get(link.studentId) ?? 0,
      })),
      nextCursor: linksPage.lastCursor,
      hasMore: linksPage.hasMore,
      quotaLimit,
      activeCount,
    };
  }

  async listTutorQuestionVaultPaginated(
    tutorUid: string,
    filters: TutorQuestionVaultFilters = {}
  ): Promise<
    PaginatedResult<QuestionVaultDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanUid = tutorUid.trim();
    const safeLimit = filters.limit ?? 25;
    if (!cleanUid) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }

    const whereClauses: WhereClause[] = [
      { field: 'assignedTutorId', op: '==', value: cleanUid },
    ];
    if (filters.status && filters.status !== 'all') {
      whereClauses.push({ field: 'status', op: '==', value: filters.status });
    }

    let rawPage: PaginatedResult<
      QuestionVaultDoc,
      QueryDocumentSnapshot<DocumentData>
    >;
    try {
      rawPage = await firestoreService.getPaginated('question_vault', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        rawPage = await firestoreService.getPaginated('question_vault', {
          where: [{ field: 'assignedTutorId', op: '==', value: cleanUid }],
          limit: Math.min(safeLimit * 2, 80),
          cursor: filters.cursor ?? null,
        });
      } else {
        throw err;
      }
    }

    const filtered = rawPage.items.filter((item) => {
      if (filters.studentId && filters.studentId !== 'all') {
        if (item.studentId !== filters.studentId) return false;
      }
      if (filters.status && filters.status !== 'all') {
        if (item.status !== filters.status) return false;
      }
      return true;
    });

    return {
      items: filtered,
      nextCursor: rawPage.nextCursor,
      lastCursor: rawPage.lastCursor,
      hasMore: rawPage.hasMore,
    };
  }

  async saveTutorQuestionAnswer(params: {
    question: QuestionVaultDoc;
    tutorUid: string;
    tutorNotes: string;
    nextStatus: 'tutor_answered' | 'practiced' | 'mastered';
  }): Promise<void> {
    const cleanNote = params.tutorNotes.trim();
    if (cleanNote.length < 3) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Lütfen öğrenci için açıklayıcı bir çözüm notu yazınız.'
      );
    }

    await firestoreService.update(
      'question_vault',
      params.question.id,
      {
        tutorNotes: cleanNote.slice(0, 3000),
        status: params.nextStatus,
      },
      { orgId: params.question.orgId ?? null }
    );

    try {
      await firestoreService.create(
        'notifications',
        {
          userId: params.question.studentId,
          orgId: params.question.orgId ?? null,
          notifType: 'tutor_question_answered',
          title: 'Öğretmeniniz Sorunuzu Yanıtladı',
          message: cleanNote.slice(0, 220),
          actionLink: '/ogrenci/yapay-zeka-asistan',
          isRead: false,
          expiresAt: computeExpiresAt(TTL_DAYS.notifications),
        },
        { audit: false, orgId: params.question.orgId ?? null }
      );
    } catch {
      // İkincil bildirim hatası ana yanıtı bozmaz
    }
  }

  async listTutorHomeworkWeek(
    tutorUid: string,
    studentId: string,
    weekDateKeys: readonly string[]
  ): Promise<TutorHomeworkWeekBundle> {
    const [linksPage, enrichedBooksRes, subjectsPage, topicsPage, programDocs] =
      await Promise.all([
        this.listTutorLinks(tutorUid, 'all', 30),
        listEnrichedStudentBooks(studentId).catch(() => ({
          enrichedBooks: [] as EnrichedStudentBook[],
        })),
        firestoreService
          .getPaginated('curriculum_subjects', {
            where: [{ field: 'isActive', op: '==', value: true }],
            orderBy: [{ field: 'sortOrder', direction: 'asc' }],
            limit: 60,
          })
          .catch(() => ({ items: [] as CurriculumSubjectDoc[] })),
        firestoreService
          .getPaginated('curriculum_topics', {
            where: [{ field: 'isActive', op: '==', value: true }],
            limit: 100,
          })
          .catch(() => ({ items: [] as CurriculumTopicDoc[] })),
        Promise.all(
          weekDateKeys.map((dk) =>
            firestoreService
              .getById('daily_programs', buildDailyProgramId(studentId, dk))
              .catch(() => null)
          )
        ),
      ]);

    const activeLink =
      linksPage.items.find(
        (l) =>
          l.studentId === studentId &&
          (l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
            l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD)
      ) ?? null;

    const programsByDate: Record<string, DailyProgramDoc | null> = {};
    weekDateKeys.forEach((dk, idx) => {
      programsByDate[dk] = programDocs[idx] ?? null;
    });

    return {
      programsByDate,
      studentBooks: enrichedBooksRes.enrichedBooks,
      subjects: subjectsPage.items,
      topics: topicsPage.items,
      activeLink,
    };
  }

  async addTutorHomeworkTask(
    input: AddTutorHomeworkTaskInput
  ): Promise<DailyProgramDoc> {
    const cleanTutor = input.tutorUid.trim();
    const cleanStudent = input.studentId.trim();
    const cleanDate = input.dateKey.trim();
    if (!cleanTutor || !cleanStudent || !cleanDate) {
      throw new AppError('INVALID_ARGUMENT', 'Öğretmen, öğrenci veya tarih eksik.');
    }

    const docId = buildDailyProgramId(cleanStudent, cleanDate);
    const existing = await firestoreService
      .getById('daily_programs', docId)
      .catch(() => null);

    const newTask: DailyProgramTask = {
      id: `tutor_task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      linkId: input.link.id,
      orgId: input.link.orgId ?? null,
      assignedById: cleanTutor,
      assignedByRole: PROVIDER_ROLES.PRIVATE_TUTOR,
      type: input.taskType.trim() || 'soru_cozumu',
      subjectId: input.subjectId?.trim() || null,
      topicId: input.topicId?.trim() || null,
      resourceId: input.resourceId?.trim() || null,
      targetCount: Math.max(1, Math.min(5000, Math.round(input.targetCount || 20))),
      completedCount: 0,
      isDone: false,
    };

    const existingProviders = existing?.participantProviderIds ?? [];
    const nextProviders = Array.from(
      new Set([...existingProviders, cleanTutor])
    );

    const existingOrgs = existing?.participantOrgIds ?? [];
    const nextOrgs = input.link.orgId
      ? Array.from(new Set([...existingOrgs, input.link.orgId]))
      : existingOrgs;

    const nextNotes: Record<string, ProviderDayNote> = {
      ...(existing?.providerNotes ?? {}),
    };
    const trimmedNote = input.tutorNote?.trim() ?? '';
    if (trimmedNote) {
      nextNotes[cleanTutor] = {
        role: PROVIDER_ROLES.PRIVATE_TUTOR,
        note: trimmedNote.slice(0, 600),
      };
    }

    const nextTasks = [...(existing?.tasks ?? []), newTask];
    const nextDraftTasks = [...(existing?.draftTasks ?? []), newTask];

    if (existing) {
      await firestoreService.update('daily_programs', docId, {
        participantProviderIds: nextProviders,
        participantOrgIds: nextOrgs,
        providerNotes: nextNotes,
        tasks: nextTasks,
        draftTasks: nextDraftTasks,
        isPublished: true,
        publishedAt:
          existing.publishedAt ??
          (serverTimestamp() as unknown as FirestoreTimestamp),
      });
    } else {
      await firestoreService.setWithId('daily_programs', docId, {
        studentId: cleanStudent,
        programDate: cleanDate,
        participantProviderIds: nextProviders,
        participantOrgIds: nextOrgs,
        providerNotes: nextNotes,
        studentNote: null,
        tasks: nextTasks,
        draftTasks: nextDraftTasks,
        hasDraft: false,
        isPublished: true,
        publishedAt: serverTimestamp() as unknown as FirestoreTimestamp,
      });
    }

    const saved = await firestoreService.getById('daily_programs', docId);
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Güncellenen program doğrulanamadı.');
    }
    return saved;
  }

  async listTutorStudentExamsBundle(
    studentId: string
  ): Promise<TutorStudentExamsBundle> {
    const [examsPage, analysesPage, subjectsPage, topicsPage] =
      await Promise.all([
        firestoreService
          .getPaginated('exam_results', {
            where: [{ field: 'studentId', op: '==', value: studentId }],
            orderBy: [{ field: 'examDate', direction: 'desc' }],
            limit: 30,
          })
          .catch(() => ({ items: [] as ExamResultDoc[] })),
        firestoreService
          .getPaginated('exam_analyses', {
            where: [{ field: 'studentId', op: '==', value: studentId }],
            limit: 30,
          })
          .catch(() => ({ items: [] as ExamAnalysisDoc[] })),
        firestoreService
          .getPaginated('curriculum_subjects', {
            where: [{ field: 'isActive', op: '==', value: true }],
            orderBy: [{ field: 'sortOrder', direction: 'asc' }],
            limit: 60,
          })
          .catch(() => ({ items: [] as CurriculumSubjectDoc[] })),
        firestoreService
          .getPaginated('curriculum_topics', {
            where: [{ field: 'isActive', op: '==', value: true }],
            limit: 100,
          })
          .catch(() => ({ items: [] as CurriculumTopicDoc[] })),
      ]);

    const analysesByExamId: Record<string, ExamAnalysisDoc> = {};
    for (const analysis of analysesPage.items) {
      analysesByExamId[analysis.examResultId] = analysis;
    }

    return {
      exams: [...examsPage.items].sort((a, b) =>
        b.examDate.localeCompare(a.examDate)
      ),
      analysesByExamId,
      subjects: subjectsPage.items,
      topics: topicsPage.items,
    };
  }

  async listTutorParentChatBundle(
    tutorUid: string
  ): Promise<TutorParentChatBundle> {
    const cleanUid = tutorUid.trim();
    const [linksPage, convsPage] = await Promise.all([
      this.listTutorLinks(cleanUid, 'all', 40),
      firestoreService
        .getPaginated('conversations', {
          where: [
            { field: 'participantIds', op: 'array-contains', value: cleanUid },
          ],
          limit: 50,
        })
        .catch(() => ({ items: [] as ConversationDoc[] })),
    ]);

    const activeLinks = linksPage.items.filter(
      (l) =>
        l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
        l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
    );

    const parentConversations = convsPage.items
      .filter((c) => c.conversationType === 'parent_teacher')
      .sort((a, b) => {
        const aMs = a.lastMessageAt?.toMillis?.() ?? 0;
        const bMs = b.lastMessageAt?.toMillis?.() ?? 0;
        return bMs - aMs;
      });

    const familyResults = await Promise.all(
      activeLinks.slice(0, 20).map((link) =>
        firestoreService
          .getPaginated('family_links', {
            where: [
              { field: 'studentUserId', op: '==', value: link.studentId },
              { field: 'status', op: '==', value: 'active' },
            ],
            limit: 5,
          })
          .catch(() => ({ items: [] as FamilyLinkDoc[] }))
      )
    );

    const candidates: TutorParentLinkCandidate[] = [];
    activeLinks.slice(0, 20).forEach((link, idx) => {
      const fLinks = familyResults[idx]?.items ?? [];
      for (const fl of fLinks) {
        if (!fl.kvkkConsent?.accepted) continue;
        const expectedConvId = `parent_tutor_${fl.parentUserId}_${cleanUid}_${link.studentId}`;
        const existingConv = parentConversations.find(
          (c) =>
            c.id === expectedConvId ||
            (c.participantIds.includes(fl.parentUserId) &&
              c.participantIds.includes(cleanUid))
        );
        candidates.push({
          studentId: link.studentId,
          studentName: link.studentSnapshot?.fullName || 'Öğrenci',
          familyLink: fl,
          parentDisplayName:
            existingConv?.participantMeta?.[fl.parentUserId]?.fullName ||
            `${link.studentSnapshot?.fullName || 'Öğrenci'} Velisi`,
          existingConversationId: existingConv?.id ?? null,
        });
      }
    });

    return {
      activeLinks,
      candidates,
      conversations: parentConversations,
    };
  }

  subscribeTutorParentMessages(
    conversationId: string,
    onMessages: (messages: ConversationMessageDoc[]) => void,
    onError: (err: Error) => void
  ): Unsubscribe {
    return discoveryService.subscribeConversationMessages(
      conversationId,
      onMessages,
      onError
    );
  }

  async sendTutorParentMessage(params: {
    conversation: ConversationDoc;
    tutorUid: string;
    messageText: string;
  }): Promise<void> {
    const cleanText = params.messageText.trim();
    if (!cleanText) return;

    await firestoreService.createInSubcollection(
      'conversations__messages',
      params.conversation.id,
      {
        conversationId: params.conversation.id,
        senderId: params.tutorUid,
        messageText: cleanText.slice(0, 2000),
        attachmentUrl: null,
        attachmentType: null,
        readBy: [params.tutorUid],
      }
    );

    const nextUnread: Record<string, number> = {
      ...(params.conversation.unreadCounts ?? {}),
    };
    for (const pid of params.conversation.participantIds) {
      nextUnread[pid] = pid === params.tutorUid ? 0 : (nextUnread[pid] ?? 0) + 1;
    }

    await firestoreService.update(
      'conversations',
      params.conversation.id,
      {
        unreadCounts: nextUnread,
        lastMessageText: cleanText.slice(0, 200),
        lastMessageAt: serverTimestamp() as unknown as FirestoreTimestamp,
      },
      { audit: false }
    );
  }

  async getTutorProfileBundle(tutorUid: string): Promise<TutorProfileBundle> {
    const cleanUid = tutorUid.trim();
    const [
      user,
      persistedProfile,
      servicesRes,
      membershipsPage,
      levelsPage,
      subjectsPage,
    ] = await Promise.all([
      firestoreService.getById('users', cleanUid).catch(() => null),
      firestoreService.getById('provider_profiles', cleanUid).catch(() => null),
      firestoreService
        .getPaginated('services', {
          where: [{ field: 'ownerProviderId', op: '==', value: cleanUid }],
          limit: 30,
        })
        .catch(() => ({ items: [] as ServiceDoc[] })),
      firestoreService
        .getPaginated('memberships', {
          where: [
            { field: 'userId', op: '==', value: cleanUid },
            { field: 'status', op: '==', value: 'active' },
          ],
          limit: 20,
        })
        .catch(() => ({ items: [] as MembershipDoc[] })),
      firestoreService
        .getPaginated('curriculum_levels', {
          where: [{ field: 'isActive', op: '==', value: true }],
          orderBy: [{ field: 'sortOrder', direction: 'asc' }],
          limit: 25,
        })
        .catch(() => ({ items: [] as CurriculumLevelDoc[] })),
      firestoreService
        .getPaginated('curriculum_subjects', {
          where: [{ field: 'isActive', op: '==', value: true }],
          orderBy: [{ field: 'sortOrder', direction: 'asc' }],
          limit: 60,
        })
        .catch(() => ({ items: [] as CurriculumSubjectDoc[] })),
    ]);

    const scheduleIds = new Set<string>([
      buildProviderScheduleId(null, cleanUid),
    ]);
    for (const mem of membershipsPage.items) {
      if (mem.orgId && !mem.orgId.includes('_')) {
        scheduleIds.add(buildProviderScheduleId(mem.orgId, cleanUid));
      }
    }
    const loadedSchedules = await Promise.all(
      Array.from(scheduleIds).map((id) =>
        firestoreService.getById('provider_schedules', id).catch(() => null)
      )
    );

    const tutorServices = servicesRes.items.filter(
      (s) => s.providerRole === PROVIDER_ROLES.PRIVATE_TUTOR
    );

    return {
      user,
      providerProfile:
        persistedProfile ?? buildDefaultTutorProfile(cleanUid, user),
      isPersistedProfile: Boolean(persistedProfile),
      tutorServices,
      schedules: loadedSchedules.filter(
        (s): s is ProviderScheduleDoc => s !== null
      ),
      affiliatedMemberships: membershipsPage.items,
      curriculumLevels: levelsPage.items,
      curriculumSubjects: subjectsPage.items,
    };
  }

  async saveTutorShowcaseProfile(
    uid: string,
    input: TutorProfileShowcaseInput
  ): Promise<ProviderProfileDoc> {
    const cleanUid = uid.trim();
    const cleanCity = input.city.trim();
    if (cleanCity.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Şehir alanı en az 2 karakter olmalıdır.'
      );
    }
    const validDeliveryModes = input.deliveryModes.filter(
      (m): m is DeliveryMode =>
        m === DELIVERY_MODES.IN_PERSON || m === DELIVERY_MODES.ONLINE
    );
    if (validDeliveryModes.length === 0) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'En az bir ders verme şekli (Online veya Yüz Yüze) seçilmelidir.'
      );
    }

    const safeRate =
      input.displayHourlyRate !== null &&
      Number.isFinite(Number(input.displayHourlyRate)) &&
      Number(input.displayHourlyRate) >= 0
        ? Math.round(Number(input.displayHourlyRate))
        : null;

    const [existing, ownerUser] = await Promise.all([
      firestoreService.getById('provider_profiles', cleanUid),
      firestoreService.getById('users', cleanUid).catch(() => null),
    ]);
    const ownerDisplayName =
      [ownerUser?.firstName, ownerUser?.lastName]
        .filter((v): v is string => Boolean(v && v.trim()))
        .join(' ')
        .trim()
        .slice(0, 120) || null;
    const ownerAvatarUrl =
      ownerUser?.avatarUrl && ownerUser.avatarUrl.length <= 512
        ? ownerUser.avatarUrl
        : null;

    if (!existing) {
      await firestoreService.setWithId('provider_profiles', cleanUid, {
        userId: cleanUid,
        displayName: ownerDisplayName,
        avatarUrl: ownerAvatarUrl,
        providerRoles: [PROVIDER_ROLES.PRIVATE_TUTOR],
        city: cleanCity,
        district: input.district?.trim() || null,
        deliveryModes: validDeliveryModes,
        subjectIds: input.subjectIds.slice(0, 50),
        levelIds: input.levelIds.slice(0, 25),
        headline: input.headline?.trim().slice(0, 180) || null,
        bio: input.bio?.trim().slice(0, 2000) || null,
        experienceYears: Math.max(
          0,
          Math.min(60, Math.round(input.experienceYears || 0))
        ),
        displayHourlyRate: safeRate,
        displayMonthlyCoachingFee: null,
        affiliatedOrgIds: [],
        isVerified: false,
        isDiscoverable: Boolean(input.isDiscoverable),
        acceptingNewStudents: Boolean(input.acceptingNewStudents),
        maxStudentCapacity: Math.max(
          1,
          Math.min(500, Math.round(input.maxStudentCapacity || 15))
        ),
        activeStudentCount: 0,
        avgRating: 0,
        reviewCount: 0,
        isDeleted: false,
      });
    } else {
      const nextRoles = Array.from(
        new Set([...(existing.providerRoles ?? []), PROVIDER_ROLES.PRIVATE_TUTOR])
      ).slice(0, 5);
      await firestoreService.update('provider_profiles', cleanUid, {
        ...(ownerDisplayName ? { displayName: ownerDisplayName } : {}),
        ...(ownerAvatarUrl ? { avatarUrl: ownerAvatarUrl } : {}),
        providerRoles: nextRoles,
        city: cleanCity,
        district: input.district?.trim() || null,
        deliveryModes: validDeliveryModes,
        subjectIds: input.subjectIds.slice(0, 50),
        levelIds: input.levelIds.slice(0, 25),
        headline: input.headline?.trim().slice(0, 180) || null,
        bio: input.bio?.trim().slice(0, 2000) || null,
        experienceYears: Math.max(
          0,
          Math.min(60, Math.round(input.experienceYears || 0))
        ),
        displayHourlyRate: safeRate,
        isDiscoverable: Boolean(input.isDiscoverable),
        acceptingNewStudents: Boolean(input.acceptingNewStudents),
        maxStudentCapacity: Math.max(
          1,
          Math.min(500, Math.round(input.maxStudentCapacity || 15))
        ),
      });
    }

    const saved = await firestoreService.getById('provider_profiles', cleanUid);
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen profil okunamadı.');
    }
    return saved;
  }

  async upsertTutorService(
    uid: string,
    input: UpsertTutorServiceInput
  ): Promise<ServiceDoc> {
    const cleanUid = uid.trim();
    const cleanTitle = input.title.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 160) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Ders paketi başlığı 2 ile 160 karakter arasında olmalıdır.'
      );
    }

    const payload = {
      orgId: null,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      ownerProviderId: cleanUid,
      title: cleanTitle,
      description: input.description?.trim().slice(0, 1000) || null,
      serviceType: input.serviceType.trim() || 'private_lesson',
      providerRole: PROVIDER_ROLES.PRIVATE_TUTOR,
      subjectId: input.subjectId?.trim() || null,
      durationMinutes: Math.max(
        15,
        Math.min(240, Math.round(Number(input.durationMinutes) || 60))
      ),
      bufferMinutes: Math.max(
        0,
        Math.min(120, Math.round(Number(input.bufferMinutes) || 10))
      ),
      basePrice: Math.max(0, Math.round(Number(input.basePrice) || 0)),
      pricingVariations: Array.isArray(input.pricingVariations)
        ? input.pricingVariations.slice(0, 10)
        : [],
      isOnlineAvailable: Boolean(input.isOnlineAvailable),
      assignedProviderIds: [cleanUid],
      maxParticipants: Math.max(
        1,
        Math.min(30, Math.round(Number(input.maxParticipants) || 1))
      ),
      cancellationPolicy: input.cancellationPolicy?.trim().slice(0, 500) || null,
      isActive: Boolean(input.isActive),
    };

    let targetId = input.id?.trim() ?? '';
    if (targetId) {
      const existing = await firestoreService.getById('services', targetId);
      if (!existing || existing.ownerProviderId !== cleanUid) {
        throw new AppError(
          'PERMISSION_DENIED',
          'Bu dersi düzenleme yetkiniz yok.'
        );
      }
      await firestoreService.update('services', targetId, payload);
    } else {
      targetId = await firestoreService.create('services', payload);
    }

    const saved = await firestoreService.getById('services', targetId);
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen ders paketi doğrulanamadı.');
    }
    return saved;
  }

  async saveTutorWeeklySchedule(
    uid: string,
    orgIdOrNull: string | null,
    input: SaveCoachScheduleInput
  ): Promise<ProviderScheduleDoc> {
    const cleanUid = uid.trim();
    const validation = validateWeeklyHours(input.weeklyHours);
    if (!validation.valid) {
      throw new AppError(
        'INVALID_ARGUMENT',
        validation.errorMessage ?? 'Haftalık çalışma saatleri geçersiz.'
      );
    }

    const cleanWeeklyHours: WeeklyHoursMap = {};
    for (const dayKey of WEEKDAY_KEYS) {
      const ranges = input.weeklyHours[dayKey] ?? [];
      cleanWeeklyHours[dayKey] = ranges
        .map((r) => ({ start: r.start.trim(), end: r.end.trim() }))
        .sort(
          (a, b) =>
            parseMinutesFromHHMM(a.start) - parseMinutesFromHHMM(b.start)
        );
    }

    const cleanOrgId = orgIdOrNull?.trim() || null;
    const scheduleId = buildProviderScheduleId(cleanOrgId, cleanUid);
    const contextType = cleanOrgId
      ? CONTEXT_TYPES.ORGANIZATION
      : CONTEXT_TYPES.INDEPENDENT;

    const existing = await firestoreService
      .getById('provider_schedules', scheduleId)
      .catch(() => null);

    const safeChangeWindowHours =
      typeof input.changeWindowHours === 'number' &&
      Number.isFinite(input.changeWindowHours)
        ? Math.max(0, Math.min(168, Math.round(input.changeWindowHours)))
        : 24;

    await firestoreService.setWithId(
      'provider_schedules',
      scheduleId,
      {
        orgId: cleanOrgId,
        contextType,
        providerId: cleanUid,
        providerRole: PROVIDER_ROLES.PRIVATE_TUTOR,
        weeklyHours: cleanWeeklyHours,
        blockedDates: (input.blockedDates ?? []).slice(0, 120),
        changeWindowHours: safeChangeWindowHours,
      },
      { audit: false, orgId: cleanOrgId }
    );

    await auditService.record({
      orgId: cleanOrgId,
      performedBy: cleanUid,
      actionType: existing
        ? AUDIT_ACTION_TYPES.UPDATE
        : AUDIT_ACTION_TYPES.CREATE,
      targetCollection: 'provider_schedules',
      targetDocId: scheduleId,
      changesDiff: computeChangesDiff(
        existing ? { blockedDatesCount: existing.blockedDates.length } : null,
        { blockedDatesCount: (input.blockedDates ?? []).length, contextType }
      ),
    });

    const saved = await firestoreService.getById(
      'provider_schedules',
      scheduleId
    );
    if (!saved) {
      throw new AppError(
        'NOT_FOUND',
        'Kaydedilen müsaitlik takvimi doğrulanamadı.'
      );
    }
    return saved;
  }
}

export const privateTutorService = new PrivateTutorService();
