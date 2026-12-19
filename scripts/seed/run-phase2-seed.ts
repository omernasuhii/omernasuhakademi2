// FILE: scripts/seed/run-phase2-seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { encodeCoachEvaluationWithTargets } from '../../src/lib/services/periodic-reports.service';
import {
  BILLING_MODELS,
  CONTEXT_TYPES,
  EVENT_RSVP_STATUSES,
  FAMILY_LINK_STATUSES,
  FAMILY_RELATION_TYPES,
  LINK_ACCESS_STATUSES,
  LINK_REQUEST_SOURCES,
  PREPAID_TIER_CODES,
  PROVIDER_ROLES,
  ROLE_IDS,
  STUDY_TOOL_TYPES,
  WALLET_BALANCE_BUCKETS,
  WALLET_OWNER_TYPES,
  WALLET_REFERENCE_TYPES,
  WALLET_TRANSACTION_TYPES,
} from '../../src/lib/types/constants';
import {
  buildDailyProgramId,
  buildEventRegistrationId,
  buildFamilyLinkId,
  buildMembershipId,
  buildProviderScheduleId,
  buildStudentProviderLinkId,
  buildWalletId,
} from '../../src/lib/utils/ids';
import { generateEventTicketCode } from '../../src/lib/utils/schedule-slots';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
]);

export interface Phase2SeedCliOptions {
  target: 'emulator' | 'staging' | null;
  dryRun: boolean;
  projectId: string;
  databaseId: string;
}

export interface Phase2SeedBundle {
  users: Array<Record<string, unknown> & { uid: string }>;
  userPatches: Array<Record<string, unknown> & { uid: string }>;
  memberships: Array<Record<string, unknown> & { id: string }>;
  familyLinks: Array<Record<string, unknown> & { id: string }>;
  studentProviderLinks: Array<Record<string, unknown> & { id: string }>;
  wallets: Array<Record<string, unknown> & { id: string }>;
  walletTransactions: Array<Record<string, unknown> & { id: string }>;
  services: Array<Record<string, unknown> & { id: string }>;
  providerSchedules: Array<Record<string, unknown> & { id: string }>;
  dailyPrograms: Array<Record<string, unknown> & { id: string }>;
  studentBooks: Array<Record<string, unknown> & { id: string }>;
  monthlyGoals: Array<Record<string, unknown> & { id: string }>;
  examResults: Array<Record<string, unknown> & { id: string }>;
  examAnalyses: Array<Record<string, unknown> & { id: string }>;
  studySessions: Array<Record<string, unknown> & { id: string }>;
  appointments: Array<Record<string, unknown> & { id: string }>;
  academyEvents: Array<Record<string, unknown> & { id: string }>;
  eventRegistrations: Array<Record<string, unknown> & { id: string }>;
  periodicReports: Array<Record<string, unknown> & { id: string }>;
  communityPosts: Array<Record<string, unknown> & { id: string }>;
  communityComments: Array<Record<string, unknown> & { id: string; postId: string }>;
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

export function parsePhase2CliArgs(argv: string[]): Phase2SeedCliOptions {
  let target: 'emulator' | 'staging' | null = null;
  let dryRun = false;
  let projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-egitim-staging';
  let databaseId = process.env.FIRESTORE_DATABASE_ID ?? '(default)';

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--target=')) {
      const val = arg.split('=')[1]?.trim();
      if (val === 'emulator' || val === 'staging') {
        target = val;
      }
    } else if (arg.startsWith('--project=')) {
      projectId = arg.split('=')[1]?.trim() || projectId;
    } else if (arg.startsWith('--database=')) {
      databaseId = arg.split('=')[1]?.trim() || databaseId;
    }
  }

  return { target, dryRun, projectId, databaseId };
}

export function enforcePhase2ProductionGuard(options: Phase2SeedCliOptions): void {
  if (!options.target) {
    console.error(
      '[ÜRETİM KORUMA KİLİDİ] "--target=emulator" veya "--target=staging" parametresi zorunludur. İşlem durduruldu.'
    );
    process.exit(1);
  }

  if (
    options.target === 'staging' &&
    LIVE_PRODUCTION_PROJECT_IDS.has(options.projectId)
  ) {
    console.error(
      `[ÜRETİM KORUMA KİLİDİ] Hedef proje ("${options.projectId}") canlı üretim veritabanıdır! Canlı ortama seed yazılması kesinlikle yasaktır.`
    );
    process.exit(1);
  }

  if (options.target === 'emulator' && !options.dryRun) {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
  }
}

export function buildPhase2SeedBundle(baseDate = new Date()): Phase2SeedBundle {
  const nowTs = Timestamp.fromDate(baseDate);
  const futureDemoTs = Timestamp.fromMillis(baseDate.getTime() + 72 * 3_600_000);
  const periodStartTs = Timestamp.fromDate(addDays(baseDate, -10));
  const periodEndTs = Timestamp.fromDate(addDays(baseDate, 18));
  const graceEndTs = Timestamp.fromDate(addDays(baseDate, 25));

  const todayIso = toIsoDate(baseDate);
  const yesterdayIso = toIsoDate(addDays(baseDate, -1));
  const fourDaysAgoIso = toIsoDate(addDays(baseDate, -4));
  const sixDaysAgoIso = toIsoDate(addDays(baseDate, -6));
  const tomorrowIso = toIsoDate(addDays(baseDate, 1));
  const monthKey = todayIso.slice(0, 7);

  const studentId = 'demo-student-01';
  const coachId = 'demo-coach-01';
  const parentId = 'demo-parent-01';
  const orgId = 'org-demo-inst-01';

  const linkId = buildStudentProviderLinkId(
    studentId,
    coachId,
    PROVIDER_ROLES.COACH,
    CONTEXT_TYPES.INDEPENDENT
  );
  const familyLinkId = buildFamilyLinkId(parentId, studentId);
  const walletId = buildWalletId(coachId);
  const scheduleId = buildProviderScheduleId(null, coachId);
  const eventId = 'evt-aksaray-2026';
  const registrationId = buildEventRegistrationId(eventId, studentId);

  const users = [
    {
      uid: parentId,
      email: 'demo.veli@egitim.local',
      emailVerified: true,
      phone: null,
      phoneVerified: false,
      username: 'demo_veli',
      firstName: 'Zeynep',
      lastName: 'Demir (Demo Veli)',
      avatarUrl: null,
      city: 'Aksaray',
      district: 'Merkez',
      locale: 'tr',
      status: 'active',
      isDemo: true,
      demoExpiresAt: futureDemoTs,
      defaultOrgId: orgId,
      activeRoleContext: { panelKey: 'parent', orgId: null, roleId: ROLE_IDS.PARENT },
      activeCourseOrgId: null,
      activeCoachId: null,
      activeCoachOrgId: null,
      activeCoachLinkId: null,
      studentProfile: null,
      xp: 0,
      streakInfo: { count: 0, freezeRights: 0, lastActivityDate: null },
      completedTours: {},
      referralCode: 'ZEYNEPVELI01',
      referredByCode: null,
      isOnline: false,
      lastSeenAt: null,
      isDeleted: false,
    },
  ];

  const userPatches = [
    {
      uid: studentId,
      activeCoachId: coachId,
      activeCoachOrgId: null,
      activeCoachLinkId: linkId,
      xp: 485,
      streakInfo: {
        count: 6,
        freezeRights: 1,
        lastActivityDate: todayIso,
      },
    },
  ];

  const memberships = [
    {
      id: buildMembershipId(orgId, coachId),
      orgId,
      orgType: 'institution',
      userId: coachId,
      roleId: ROLE_IDS.COACH,
      secondaryRoleIds: [],
      branchId: null,
      classId: null,
      permissionOverrides: { grant: [], revoke: [] },
      status: 'active',
      isDemo: true,
      expiresAt: futureDemoTs,
      userSnapshot: {
        uid: coachId,
        firstName: 'Ahmet',
        lastName: 'Kaya (Demo Koç)',
        fullName: 'Ahmet Kaya (Demo Koç)',
      },
      orgSnapshot: {
        id: orgId,
        name: 'Aksaray Merkez Akademi Kursu',
        orgType: 'institution',
        city: 'Aksaray',
      },
      isDeleted: false,
    },
  ];

  const familyLinks = [
    {
      id: familyLinkId,
      parentUserId: parentId,
      studentUserId: studentId,
      orgId: null,
      relationType: FAMILY_RELATION_TYPES.MOTHER,
      status: FAMILY_LINK_STATUSES.ACTIVE,
      kvkkConsent: {
        accepted: true,
        acceptedAt: todayIso,
        policyVersion: '2026.1',
      },
      permissions: {
        canViewExams: true,
        canViewPrograms: true,
        canViewPsychologyReports: true,
        canViewTurnstileLogs: true,
        canManagePayments: true,
      },
      studentSnapshot: {
        uid: studentId,
        firstName: 'Elif',
        lastName: 'Demir (Demo)',
        fullName: 'Elif Demir (Demo)',
        city: 'Aksaray',
        gradeId: '12',
      },
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    },
  ];

  const studentProviderLinks = [
    {
      id: linkId,
      studentId,
      providerId: coachId,
      providerRole: PROVIDER_ROLES.COACH,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      orgId: null,
      subjectIds: ['tyt_mat', 'ayt_mat'],
      requestSource: LINK_REQUEST_SOURCES.STUDENT_DISCOVERY_CTA,
      requestMessage:
        'YKS Sayısal haftalık planlama ve deneme hata analizi için 28 günlük koçluk talep ediyorum.',
      billingModel: BILLING_MODELS.PREPAID_28D_PER_STUDENT,
      prepaidTierCode: PREPAID_TIER_CODES.SILVER,
      accessStatus: LINK_ACCESS_STATUSES.ACTIVE,
      currentPeriodStart: periodStartTs,
      currentPeriodEnd: periodEndTs,
      gracePeriodEnd: graceEndTs,
      lockedAt: null,
      lockedFeatures: [],
      lastPrepaidDeductionTxId: 'wtx-demo-coach-01-act',
      permissions: {
        canViewAllExams: true,
        canViewPsychometrics: true,
        canAssignTasks: true,
        canViewOtherTutorsTasks: true,
      },
      studentSnapshot: {
        uid: studentId,
        firstName: 'Elif',
        lastName: 'Demir (Demo)',
        fullName: 'Elif Demir (Demo)',
        city: 'Aksaray',
        gradeId: '12',
      },
      providerSnapshot: {
        uid: coachId,
        firstName: 'Ahmet',
        lastName: 'Kaya (Demo Koç)',
        fullName: 'Ahmet Kaya (Demo Koç)',
        headline: 'YKS Sayısal & Stratejik Koçluk Uzmanı',
        city: 'Aksaray',
        providerRole: PROVIDER_ROLES.COACH,
        orgId: null,
        orgName: null,
      },
      startedAt: periodStartTs,
      endedAt: null,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    },
  ];

  const wallets = [
    {
      id: walletId,
      ownerType: WALLET_OWNER_TYPES.USER,
      ownerUserId: coachId,
      ownerOrgId: null,
      cashBalance: 2450,
      bonusBalance: 150,
      currency: 'TRY',
    },
  ];

  const walletTransactions = [
    {
      id: 'wtx-demo-coach-01-dep',
      walletId,
      transactionType: WALLET_TRANSACTION_TYPES.DEPOSIT,
      balanceBucket: WALLET_BALANCE_BUCKETS.CASH,
      amount: 2900,
      balanceAfter: 2900,
      referenceType: null,
      referenceId: null,
      description: 'Ön ödemeli sistem cüzdanı başlangıç yüklemesi',
      createdAt: periodStartTs,
    },
    {
      id: 'wtx-demo-coach-01-act',
      walletId,
      transactionType: WALLET_TRANSACTION_TYPES.COACH_28D_ACTIVATION,
      balanceBucket: WALLET_BALANCE_BUCKETS.CASH,
      amount: -450,
      balanceAfter: 2450,
      referenceType: WALLET_REFERENCE_TYPES.STUDENT_PROVIDER_LINK,
      referenceId: linkId,
      description: 'Elif Demir (Demo) 28 günlük Silver koçluk aktivasyonu',
      createdAt: periodStartTs,
    },
  ];

  const services = [
    {
      id: 'svc-demo-coach-kocluk',
      orgId: null,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      ownerProviderId: coachId,
      title: 'Haftalık Stratejik Koçluk & Deneme Analizi',
      description:
        '45 dakikalık haftalık program değerlendirmesi, deneme hata analizi ve hedef revizyonu.',
      serviceType: 'coaching_session',
      providerRole: PROVIDER_ROLES.COACH,
      subjectId: null,
      durationMinutes: 45,
      bufferMinutes: 15,
      basePrice: 0,
      pricingVariations: [],
      isOnlineAvailable: true,
      assignedProviderIds: [coachId],
      maxParticipants: 1,
      cancellationPolicy: 'Seans saatinden en az 12 saat önce iptal edilebilir.',
      isActive: true,
    },
  ];

  const providerSchedules = [
    {
      id: scheduleId,
      orgId: null,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      providerId: coachId,
      providerRole: PROVIDER_ROLES.COACH,
      weeklyHours: {
        monday: [{ start: '14:00', end: '19:00' }],
        tuesday: [{ start: '14:00', end: '19:00' }],
        wednesday: [{ start: '14:00', end: '19:00' }],
        thursday: [{ start: '14:00', end: '19:00' }],
        friday: [{ start: '14:00', end: '19:00' }],
        saturday: [{ start: '10:00', end: '16:00' }],
        sunday: [],
      },
      blockedDates: [],
    },
  ];

  const dailyPrograms = Array.from({ length: 7 }, (_, offsetIdx) => {
    const dayOffset = offsetIdx - 6;
    const dateIso = toIsoDate(addDays(baseDate, dayOffset));
    const isPastDay = dayOffset < 0;
    return {
      id: buildDailyProgramId(studentId, dateIso),
      studentId,
      programDate: dateIso,
      participantProviderIds: [coachId],
      participantOrgIds: [],
      providerNotes: {
        [coachId]: {
          role: PROVIDER_ROLES.COACH,
          note:
            dayOffset === 0
              ? 'Bugün problem sorularını 25 dakikalık Pomodoro bloklarıyla tamamla.'
              : 'Günlük paragraf ve matematik rutinini aksatma.',
        },
      },
      studentNote: isPastDay ? 'Günlük hedeflerimi tamamladım.' : null,
      tasks: [
        {
          id: `tsk-${dateIso}-mat`,
          linkId,
          orgId: null,
          assignedById: coachId,
          assignedByRole: PROVIDER_ROLES.COACH,
          type: 'question_solve',
          subjectId: 'tyt_mat',
          topicId: 'tyt_mat_problemler',
          resourceId: 'res_tyt_mat_problemler_bank',
          targetCount: 40,
          completedCount: isPastDay ? 40 : 20,
          isDone: isPastDay,
        },
        {
          id: `tsk-${dateIso}-tur`,
          linkId,
          orgId: null,
          assignedById: coachId,
          assignedByRole: PROVIDER_ROLES.COACH,
          type: 'question_solve',
          subjectId: 'tyt_tur',
          topicId: 'tyt_tur_paragraf',
          resourceId: 'res_tyt_tur_paragraf_kamp',
          targetCount: 30,
          completedCount: isPastDay ? 30 : 30,
          isDone: true,
        },
      ],
      draftTasks: [],
      hasDraft: false,
      isPublished: true,
      publishedAt: periodStartTs,
    };
  });

  const studentBooks = [
    {
      id: `sbook_${studentId}_res_tyt_mat_problemler_bank`,
      orgId: null,
      studentId,
      assignedByProviderId: coachId,
      resourceId: 'res_tyt_mat_problemler_bank',
      completedTopicIds: ['tyt_mat_temel_kavramlar'],
      solvedCountsByTopic: {
        tyt_mat_temel_kavramlar: 180,
        tyt_mat_problemler: 210,
        tyt_mat_fonksiyonlar: 45,
      },
      watchedVideoIds: ['vid_1'],
      completionPercentage: 66,
      sortOrder: 1,
    },
    {
      id: `sbook_${studentId}_res_tyt_tur_paragraf_kamp`,
      orgId: null,
      studentId,
      assignedByProviderId: coachId,
      resourceId: 'res_tyt_tur_paragraf_kamp',
      completedTopicIds: ['tyt_tur_paragraf'],
      solvedCountsByTopic: {
        tyt_tur_paragraf: 390,
        tyt_tur_dil_bilgisi: 80,
      },
      watchedVideoIds: [],
      completionPercentage: 81,
      sortOrder: 2,
    },
  ];

  const monthlyGoals = [
    {
      id: `mgoal_${studentId}_${monthKey}`,
      orgId: null,
      studentId,
      createdByProviderId: coachId,
      monthKey,
      coachNote:
        'Bu ay TYT Problemler ve Paragraf hızını sabitleyerek 82+ net bandına yerleşiyoruz.',
      bookGoals: [
        {
          resourceId: 'res_tyt_mat_problemler_bank',
          title: 'TYT Matematik Problemler ve Sayılar Soru Bankası',
          targetCompletionPercent: 85,
          currentCompletionPercent: 66,
          isDone: false,
        },
        {
          resourceId: 'res_tyt_tur_paragraf_kamp',
          title: 'TYT Türkçe Paragraf Hız Kampı',
          targetCompletionPercent: 100,
          currentCompletionPercent: 81,
          isDone: false,
        },
      ],
      topicGoals: [
        {
          subjectId: 'tyt_mat',
          topicId: 'tyt_mat_problemler',
          topicName: 'Sayı ve Kesir Problemleri',
          targetQuestions: 350,
          solvedQuestions: 240,
          isDone: false,
        },
        {
          subjectId: 'tyt_tur',
          topicId: 'tyt_tur_paragraf',
          topicName: 'Paragrafta Anlam ve Yapı',
          targetQuestions: 450,
          solvedQuestions: 390,
          isDone: false,
        },
      ],
      questionTarget: 1800,
    },
  ];

  const examResults = [
    {
      id: 'exr-demo-tyt-01',
      orgId: null,
      studentId,
      resourceId: null,
      examName: 'Aksaray Akademi TYT Deneme #1',
      examType: 'tyt_genel',
      examDate: fourDaysAgoIso,
      scores: {
        tyt_tur: { correct: 32, wrong: 6, empty: 2, net: 30.5 },
        tyt_mat: { correct: 28, wrong: 4, empty: 8, net: 27 },
        ayt_fiz: { correct: 18, wrong: 4, empty: 18, net: 17 },
      },
      totalNet: 74.5,
      rankPosition: 14,
      percentile: 86,
      participantCount: 120,
      isAnalyzed: false,
    },
    {
      id: 'exr-demo-tyt-02',
      orgId: null,
      studentId,
      resourceId: null,
      examName: 'Akademi Türkiye Geneli TYT Deneme #2',
      examType: 'tyt_genel',
      examDate: yesterdayIso,
      scores: {
        tyt_tur: { correct: 34, wrong: 3, empty: 3, net: 33.25 },
        tyt_mat: { correct: 30, wrong: 4, empty: 6, net: 29 },
        ayt_fiz: { correct: 18, wrong: 4, empty: 18, net: 17 },
      },
      totalNet: 79.25,
      rankPosition: 9,
      percentile: 92,
      participantCount: 150,
      isAnalyzed: true,
    },
  ];

  const examAnalyses = [
    {
      id: 'analysis_exr-demo-tyt-02',
      examResultId: 'exr-demo-tyt-02',
      studentId,
      orgId: null,
      errorItems: {
        err_1: {
          questionNo: 14,
          subjectId: 'tyt_mat',
          topicId: 'tyt_mat_problemler',
          errorReason: 'islem_hatasi',
          questionVaultId: null,
          note: 'Yüzde denkleminde son adımda sadeleştirme hatası.',
        },
        err_2: {
          questionNo: 21,
          subjectId: 'tyt_mat',
          topicId: 'tyt_mat_fonksiyonlar',
          errorReason: 'bilgi_eksigi',
          questionVaultId: null,
          note: 'Ters fonksiyon grafik okuma tekrarı gerekiyor.',
        },
        err_3: {
          questionNo: 18,
          subjectId: 'tyt_tur',
          topicId: 'tyt_tur_paragraf',
          errorReason: 'dikkat_hatasi',
          questionVaultId: null,
          note: 'Olumsuz soru kökü hızlı okundu.',
        },
      },
      aiSummary: null,
    },
  ];

  const studySessions = [
    {
      id: 'ss-demo-pomodoro-01',
      orgId: null,
      studentId,
      subjectId: 'tyt_mat',
      topicId: 'tyt_mat_problemler',
      toolType: STUDY_TOOL_TYPES.POMODORO,
      sessionDate: yesterdayIso,
      durationSeconds: 1500,
      focusScore: 92,
      metadata: { plannedMinutes: 25, distractionCount: 1 },
      createdAt: Timestamp.fromDate(addDays(baseDate, -1)),
    },
    {
      id: 'ss-demo-metronome-01',
      orgId: null,
      studentId,
      subjectId: 'tyt_tur',
      topicId: 'tyt_tur_paragraf',
      toolType: STUDY_TOOL_TYPES.EXAM_METRONOME,
      sessionDate: todayIso,
      durationSeconds: 2400,
      focusScore: 88,
      metadata: { plannedMinutes: 40, distractionCount: 1, preset: 'tyt' },
      createdAt: nowTs,
    },
  ];

  const appointments = [
    {
      id: 'appt-demo-01',
      orgId: null,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      linkId,
      serviceId: 'svc-demo-coach-kocluk',
      studentId,
      providerId: coachId,
      providerRole: PROVIDER_ROLES.COACH,
      requesterId: studentId,
      appointmentDate: tomorrowIso,
      startTime: '16:00',
      endTime: '16:45',
      isOnline: true,
      meetingUrl: null,
      roomId: null,
      sessionNotes: 'Haftalık deneme analizi ve yeni hafta program planlaması.',
      status: 'confirmed',
      paymentStatus: 'included_in_28d_plan',
    },
  ];

  const eventStartTs = Timestamp.fromDate(addDays(baseDate, 5));
  const eventEndTs = Timestamp.fromMillis(
    addDays(baseDate, 5).getTime() + 90 * 60_000
  );

  const academyEvents = [
    {
      id: eventId,
      orgId,
      organizerId: coachId,
      city: 'Aksaray',
      title: 'Aksaray YKS Net Artırma & Sınav Stratejisi Semineri',
      description:
        'Turlama tekniği, 20 dakikalık blok odak ve son 60 gün deneme analizi stratejileri.',
      category: 'seminar',
      targetAudience: ['student', 'coach', 'parent'],
      isOnline: false,
      locationText: 'Aksaray Merkez Akademi Konferans Salonu',
      meetingUrl: null,
      bannerUrl: null,
      startsAt: eventStartTs,
      endsAt: eventEndTs,
      capacity: 60,
      registeredCount: 1,
      ticketPrice: 0,
      status: 'published',
    },
  ];

  const eventRegistrations = [
    {
      id: registrationId,
      eventId,
      userId: studentId,
      orgId,
      rsvpStatus: EVENT_RSVP_STATUSES.REGISTERED,
      ticketCode: generateEventTicketCode(eventId, studentId),
      checkedInAt: null,
      paidAmount: 0,
      registeredAt: nowTs,
    },
  ];

  const periodicReports = [
    {
      id: 'rep-demo-weekly-01',
      orgId: null,
      studentId,
      coachId,
      periodType: 'weekly',
      periodStart: sixDaysAgoIso,
      periodEnd: todayIso,
      metricsSnapshot: {
        completedTaskCount: 13,
        totalStudyMinutes: 65,
        solvedQuestionCount: 470,
        examCount: 2,
        averageNet: 76.88,
        attendanceRate: 100,
      },
      coachEvaluation: encodeCoachEvaluationWithTargets(
        'Elif bu hafta günlük paragraf ve problem rutinini büyük ölçüde korudu. TYT genel denemesinde +4.75 net artışı yakalandı.',
        [
          'TYT Matematik Fonksiyonlar özet videosu + 60 soru çözümü',
          'Paragraf denemelerinde olumsuz soru köklerinin altını çizme pratiği',
          'Haftada 3 blok 40 dk Sınav Metronomu uygulaması',
        ]
      ),
      aiAnalysisText: null,
      pdfStoragePath: null,
      pdfDownloadUrl: null,
      sentToParentAt: nowTs,
      createdAt: nowTs,
    },
  ];

  const communityPosts = [
    {
      id: 'post-demo-01',
      orgId: null,
      authorId: studentId,
      postType: 'exam_strategy',
      title: 'TYT Denemelerinde Turlama Tekniğiyle +6 Net Kazandım',
      body: 'İlk turda 45 saniyeyi geçen geometri ve uzun problem sorularını işaretleyip sona bıraktım. Son 25 dakikada geri dönünce dikkat hatalarım yarı yarıya düştü.',
      mediaUrls: [],
      tags: ['tyt', 'strateji', 'turlama'],
      likesCount: 4,
      commentsCount: 2,
      moderationStatus: 'approved',
      isDeleted: false,
    },
    {
      id: 'post-demo-02',
      orgId,
      authorId: studentId,
      postType: 'question_help',
      title: 'Karışım Problemlerinde Yüzde Payda Eşitleme Pratiği',
      body: 'İki farklı tuz-su çözeltisi karıştırılırken oran-orantı yöntemi mi yoksa toplam madde miktarı tablosu mu daha az işlem hatası yaptırıyor?',
      mediaUrls: [],
      tags: ['tyt-mat', 'problemler'],
      likesCount: 2,
      commentsCount: 0,
      moderationStatus: 'approved',
      isDeleted: false,
    },
  ];

  const communityComments = [
    {
      id: 'cmt-demo-01',
      postId: 'post-demo-01',
      authorId: coachId,
      body: 'Harika disiplin Elif! Özellikle 20 dakikalık blok odaklanma sonrası kısa nefes arası turlamayı çok destekler.',
      likesCount: 2,
      createdAt: nowTs,
      isDeleted: false,
    },
    {
      id: 'cmt-demo-02',
      postId: 'post-demo-01',
      authorId: 'demo-user-01',
      body: 'Ben de bu hafta sonu denememde ilk tur kuralını deneyeceğim, paylaşım için teşekkürler!',
      likesCount: 1,
      createdAt: nowTs,
      isDeleted: false,
    },
  ];

  return {
    users,
    userPatches,
    memberships,
    familyLinks,
    studentProviderLinks,
    wallets,
    walletTransactions,
    services,
    providerSchedules,
    dailyPrograms,
    studentBooks,
    monthlyGoals,
    examResults,
    examAnalyses,
    studySessions,
    appointments,
    academyEvents,
    eventRegistrations,
    periodicReports,
    communityPosts,
    communityComments,
  };
}

function summarizeBundleCounts(bundle: Phase2SeedBundle): Record<string, number> {
  return {
    users: bundle.users.length,
    user_patches: bundle.userPatches.length,
    memberships: bundle.memberships.length,
    family_links: bundle.familyLinks.length,
    student_provider_links: bundle.studentProviderLinks.length,
    wallets: bundle.wallets.length,
    wallet_transactions: bundle.walletTransactions.length,
    services: bundle.services.length,
    provider_schedules: bundle.providerSchedules.length,
    daily_programs: bundle.dailyPrograms.length,
    student_books: bundle.studentBooks.length,
    monthly_goals: bundle.monthlyGoals.length,
    exam_results: bundle.examResults.length,
    exam_analyses: bundle.examAnalyses.length,
    study_sessions: bundle.studySessions.length,
    appointments: bundle.appointments.length,
    academy_events: bundle.academyEvents.length,
    event_registrations: bundle.eventRegistrations.length,
    periodic_reports: bundle.periodicReports.length,
    community_posts: bundle.communityPosts.length,
    community_comments: bundle.communityComments.length,
  };
}

async function runPhase2Seed(): Promise<void> {
  const options = parsePhase2CliArgs(process.argv.slice(2));
  enforcePhase2ProductionGuard(options);

  const bundle = buildPhase2SeedBundle();
  const counts = summarizeBundleCounts(bundle);
  const totalDocs = Object.values(counts).reduce((sum, n) => sum + n, 0);

  if (options.dryRun) {
    console.log('==========================================================');
    console.log(' FAZ 2 KAPANIŞ MASTER SEED — DRY-RUN RAPORU (YAZMA YOK)');
    console.log('==========================================================');
    console.log(`Hedef Ortam : ${options.target}`);
    console.log(`Proje ID    : ${options.projectId}`);
    for (const [col, count] of Object.entries(counts)) {
      console.log(`  ${col.padEnd(24, ' ')}: ${count} doküman`);
    }
    console.log(`TOPLAM      : ${totalDocs} doküman`);
    console.log('==========================================================');
    return;
  }

  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: options.projectId });
  const db =
    options.databaseId && options.databaseId !== '(default)'
      ? getFirestore(app, options.databaseId)
      : getFirestore(app);

  const batch = db.batch();

  for (const usr of bundle.users) {
    batch.set(
      db.collection('users').doc(usr.uid),
      {
        ...usr,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const patch of bundle.userPatches) {
    const { uid, ...rest } = patch;
    batch.set(
      db.collection('users').doc(uid),
      {
        ...rest,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const mem of bundle.memberships) {
    batch.set(
      db.collection('memberships').doc(mem.id),
      {
        ...mem,
        joinedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const fam of bundle.familyLinks) {
    batch.set(
      db.collection('family_links').doc(fam.id),
      {
        ...fam,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const link of bundle.studentProviderLinks) {
    batch.set(
      db.collection('student_provider_links').doc(link.id),
      {
        ...link,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const wallet of bundle.wallets) {
    batch.set(
      db.collection('wallets').doc(wallet.id),
      {
        ...wallet,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const tx of bundle.walletTransactions) {
    batch.set(db.collection('wallet_transactions').doc(tx.id), tx, {
      merge: true,
    });
  }
  for (const svc of bundle.services) {
    batch.set(
      db.collection('services').doc(svc.id),
      {
        ...svc,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const sched of bundle.providerSchedules) {
    batch.set(
      db.collection('provider_schedules').doc(sched.id),
      {
        ...sched,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const prog of bundle.dailyPrograms) {
    batch.set(
      db.collection('daily_programs').doc(prog.id),
      {
        ...prog,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const book of bundle.studentBooks) {
    batch.set(
      db.collection('student_books').doc(book.id),
      {
        ...book,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const goal of bundle.monthlyGoals) {
    batch.set(
      db.collection('monthly_goals').doc(goal.id),
      {
        ...goal,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const exam of bundle.examResults) {
    batch.set(
      db.collection('exam_results').doc(exam.id),
      {
        ...exam,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const analysis of bundle.examAnalyses) {
    batch.set(
      db.collection('exam_analyses').doc(analysis.id),
      {
        ...analysis,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const session of bundle.studySessions) {
    batch.set(db.collection('study_sessions').doc(session.id), session, {
      merge: true,
    });
  }
  for (const appt of bundle.appointments) {
    batch.set(
      db.collection('appointments').doc(appt.id),
      {
        ...appt,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const evt of bundle.academyEvents) {
    batch.set(
      db.collection('academy_events').doc(evt.id),
      {
        ...evt,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const reg of bundle.eventRegistrations) {
    batch.set(db.collection('event_registrations').doc(reg.id), reg, {
      merge: true,
    });
  }
  for (const rep of bundle.periodicReports) {
    batch.set(db.collection('periodic_reports').doc(rep.id), rep, {
      merge: true,
    });
  }
  for (const post of bundle.communityPosts) {
    batch.set(
      db.collection('community_posts').doc(post.id),
      {
        ...post,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const comment of bundle.communityComments) {
    batch.set(
      db
        .collection('community_posts')
        .doc(comment.postId)
        .collection('comments')
        .doc(comment.id),
      comment,
      { merge: true }
    );
  }

  await batch.commit();

  console.log('==========================================================');
  console.log(' FAZ 2 KAPANIŞ MASTER SEED BAŞARIYLA TAMAMLANDI');
  console.log('==========================================================');
  console.log(`Hedef Ortam : ${options.target}`);
  console.log(`Proje ID    : ${options.projectId}`);
  for (const [col, count] of Object.entries(counts)) {
    console.log(`  ${col.padEnd(24, ' ')}: ${count} doküman`);
  }
  console.log(`TOPLAM      : ${totalDocs} doküman`);
  console.log('==========================================================');
}

const isDirectCliExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.replace(/\\/g, '/').endsWith('run-phase2-seed.ts');

if (isDirectCliExecution) {
  runPhase2Seed().catch((err: unknown) => {
    console.error('[run-phase2-seed HATA]', err);
    process.exit(1);
  });
}
