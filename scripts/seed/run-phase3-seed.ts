// FILE: scripts/seed/run-phase3-seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  CONTEXT_TYPES,
  CONVERSATION_TYPES,
  FAMILY_LINK_STATUSES,
  FAMILY_RELATION_TYPES,
  PROVIDER_ROLES,
  ROLE_IDS,
  TURNSTILE_ACCESS_METHODS,
  TURNSTILE_DIRECTIONS,
  TURNSTILE_ENTRY_CATEGORIES,
  TURNSTILE_REFERENCE_TYPES,
} from '../../src/lib/types/constants';
import {
  buildFamilyLinkId,
  buildStudentProviderLinkId,
} from '../../src/lib/utils/ids';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
]);

export interface Phase3SeedCliOptions {
  target: 'emulator' | 'staging' | null;
  dryRun: boolean;
  projectId: string;
  databaseId: string;
}

export interface Phase3SeedBundle {
  users: Array<Record<string, unknown> & { uid: string }>;
  familyLinks: Array<Record<string, unknown> & { id: string }>;
  turnstileLogs: Array<Record<string, unknown> & { id: string }>;
  conversations: Array<Record<string, unknown> & { id: string }>;
  conversationMessages: Array<
    Record<string, unknown> & { id: string; conversationId: string }
  >;
  appointments: Array<Record<string, unknown> & { id: string }>;
  notifications: Array<Record<string, unknown> & { id: string }>;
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

export function parsePhase3CliArgs(argv: string[]): Phase3SeedCliOptions {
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

export function enforcePhase3ProductionGuard(
  options: Phase3SeedCliOptions
): void {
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
      `[ÜRETİM KORUMA KİLİDİ] Hedef proje ("${options.projectId}") canlı üretim veritabanıdır! Canlı ortama Faz 3 seed yazılması kesinlikle yasaktır.`
    );
    process.exit(1);
  }

  if (options.target === 'emulator' && !options.dryRun) {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
  }
}

export function buildPhase3SeedBundle(
  baseDate = new Date()
): Phase3SeedBundle {
  const nowTs = Timestamp.fromDate(baseDate);
  const futureDemoTs = Timestamp.fromMillis(
    baseDate.getTime() + 72 * 3_600_000
  );
  const ttl90DaysTs = Timestamp.fromDate(addDays(baseDate, 90));
  const todayIso = toIsoDate(baseDate);
  const threeDaysLaterIso = toIsoDate(addDays(baseDate, 3));

  // Faz 2 mevcut demo referansları + Faz 3 çoklu çocuk test aktörleri
  // Not: Deterministik `{parent}_{student}` ayırıcısı (_) nedeniyle UID'lerde tire (-) kullanılır.
  const parentUid = 'demo-parent-aksaray';
  const student1Uid = 'demo-student-01';
  const student2Uid = 'demo-student-2-aksaray';
  const coachUid = 'demo-coach-01';
  const orgId = 'org-demo-inst-01';

  const coachLinkId = buildStudentProviderLinkId(
    student1Uid,
    coachUid,
    PROVIDER_ROLES.COACH,
    CONTEXT_TYPES.INDEPENDENT
  );

  const familyLinkApprovedId = buildFamilyLinkId(parentUid, student1Uid);
  const familyLinkUnapprovedId = buildFamilyLinkId(parentUid, student2Uid);
  const conversationId = `parent_coach_${parentUid}_${coachUid}_${student1Uid}`;

  // 135 dakikalık eşleştirilmiş giriş (09:00) -> çıkış (11:15) turnike çifti
  const entryDate = new Date(baseDate.getTime());
  entryDate.setHours(9, 0, 0, 0);
  const exitDate = new Date(entryDate.getTime() + 135 * 60_000);
  const entryTs = Timestamp.fromDate(entryDate);
  const exitTs = Timestamp.fromDate(exitDate);

  const users = [
    {
      uid: parentUid,
      email: 'veli.aksaray@egitim.local',
      emailVerified: true,
      phone: '+905551112233',
      phoneVerified: false,
      username: 'demo_parent_aksaray',
      firstName: 'Ayşe',
      lastName: 'Yılmaz (Demo Veli)',
      avatarUrl: null,
      city: 'Aksaray',
      district: 'Merkez',
      locale: 'tr',
      status: 'active',
      isDemo: true,
      demoExpiresAt: futureDemoTs,
      defaultOrgId: orgId,
      activeRoleContext: {
        panelKey: 'parent',
        orgId: null,
        roleId: ROLE_IDS.PARENT,
      },
      activeCourseOrgId: null,
      activeCoachId: null,
      activeCoachOrgId: null,
      activeCoachLinkId: null,
      studentProfile: null,
      xp: 0,
      streakInfo: { count: 0, freezeRights: 0, lastActivityDate: null },
      completedTours: {},
      referralCode: 'AYSEVELI34',
      referredByCode: null,
      isOnline: false,
      lastSeenAt: null,
      isDeleted: false,
    },
    {
      uid: student2Uid,
      email: 'ogrenci2.aksaray@egitim.local',
      emailVerified: true,
      phone: null,
      phoneVerified: false,
      username: 'demo_student_2_aksaray',
      firstName: 'Kerem',
      lastName: 'Yılmaz (Demo 2. Çocuk)',
      avatarUrl: null,
      city: 'Aksaray',
      district: 'Merkez',
      locale: 'tr',
      status: 'active',
      isDemo: true,
      demoExpiresAt: futureDemoTs,
      defaultOrgId: orgId,
      activeRoleContext: {
        panelKey: 'student',
        orgId: null,
        roleId: ROLE_IDS.STUDENT,
      },
      activeCourseOrgId: null,
      activeCoachId: null,
      activeCoachOrgId: null,
      activeCoachLinkId: null,
      studentProfile: {
        gradeId: '11',
        branchCode: 'SAY',
        ydtLanguage: null,
        targetUniversity: 'ODTÜ',
        targetDepartment: 'Bilgisayar Mühendisliği',
        targetTyt: 95,
        targetAyt: 68,
      },
      xp: 120,
      streakInfo: { count: 2, freezeRights: 1, lastActivityDate: todayIso },
      completedTours: {},
      referralCode: 'KEREMOGR34',
      referredByCode: null,
      isOnline: false,
      lastSeenAt: null,
      isDeleted: false,
    },
  ];

  const familyLinks = [
    {
      id: familyLinkApprovedId,
      parentUserId: parentUid,
      studentUserId: student1Uid,
      orgId: null,
      relationType: FAMILY_RELATION_TYPES.MOTHER,
      status: FAMILY_LINK_STATUSES.ACTIVE,
      kvkkConsent: {
        accepted: true,
        acceptedAt: todayIso,
        policyVersion: 'kvkk_parent_v1',
      },
      permissions: {
        canViewExams: true,
        canViewPrograms: true,
        canViewPsychologyReports: true,
        canViewTurnstileLogs: true,
        canManagePayments: true,
      },
      studentSnapshot: {
        uid: student1Uid,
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
    {
      id: familyLinkUnapprovedId,
      parentUserId: parentUid,
      studentUserId: student2Uid,
      orgId: null,
      relationType: FAMILY_RELATION_TYPES.MOTHER,
      status: FAMILY_LINK_STATUSES.ACTIVE,
      kvkkConsent: {
        accepted: false,
        acceptedAt: null,
        policyVersion: null,
      },
      permissions: {
        canViewExams: true,
        canViewPrograms: true,
        canViewPsychologyReports: false,
        canViewTurnstileLogs: true,
        canManagePayments: false,
      },
      studentSnapshot: {
        uid: student2Uid,
        firstName: 'Kerem',
        lastName: 'Yılmaz (Demo 2. Çocuk)',
        fullName: 'Kerem Yılmaz (Demo 2. Çocuk)',
        city: 'Aksaray',
        gradeId: '11',
      },
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    },
  ];

  const turnstileLogs = [
    {
      id: 'tlog-phase3-demo-in-01',
      orgId,
      branchId: 'branch-aksaray-merkez',
      gateId: 'gate-ana-giris-01',
      entryCategory: TURNSTILE_ENTRY_CATEGORIES.INSTITUTION_ATTENDANCE,
      referenceType: TURNSTILE_REFERENCE_TYPES.NONE,
      referenceId: null,
      qrTokenUsed: null,
      userId: student1Uid,
      visitorName: null,
      direction: TURNSTILE_DIRECTIONS.IN,
      accessMethod: TURNSTILE_ACCESS_METHODS.QR,
      scannedByUserId: null,
      isLate: false,
      parentNotified: true,
      occurredAt: entryTs,
      expiresAt: ttl90DaysTs,
    },
    {
      id: 'tlog-phase3-demo-out-01',
      orgId,
      branchId: 'branch-aksaray-merkez',
      gateId: 'gate-ana-giris-01',
      entryCategory: TURNSTILE_ENTRY_CATEGORIES.INSTITUTION_ATTENDANCE,
      referenceType: TURNSTILE_REFERENCE_TYPES.NONE,
      referenceId: null,
      qrTokenUsed: null,
      userId: student1Uid,
      visitorName: null,
      direction: TURNSTILE_DIRECTIONS.OUT,
      accessMethod: TURNSTILE_ACCESS_METHODS.QR,
      scannedByUserId: null,
      isLate: false,
      parentNotified: true,
      occurredAt: exitTs,
      expiresAt: ttl90DaysTs,
    },
  ];

  const conversations = [
    {
      id: conversationId,
      orgId: null,
      conversationType: CONVERSATION_TYPES.PARENT_COACH,
      participantIds: [parentUid, coachUid],
      participantMeta: {
        [parentUid]: {
          uid: parentUid,
          fullName: 'Ayşe Yılmaz (Demo Veli)',
          roleId: ROLE_IDS.PARENT,
          avatarUrl: null,
        },
        [coachUid]: {
          uid: coachUid,
          fullName: 'Ahmet Kaya (Demo Koç)',
          roleId: ROLE_IDS.COACH,
          avatarUrl: null,
        },
      },
      unreadCounts: {
        [parentUid]: 0,
        [coachUid]: 0,
      },
      contactMaskingEnabled: false,
      lastMessageText:
        'Teşekkürler Ayşe Hanım, haftalık değerlendirme görüşmemizde TYT Matematik hedeflerini birlikte gözden geçireceğiz.',
      lastMessageAt: nowTs,
    },
  ];

  const conversationMessages = [
    {
      id: 'msg-phase3-01',
      conversationId,
      senderId: parentUid,
      messageText:
        'Merhaba Ahmet Bey, Elif’in bu haftaki haftalık programını ve TYT deneme artışını gördüm. Evde destekleyebileceğimiz ek bir rutin var mı?',
      attachmentUrl: null,
      attachmentType: null,
      readBy: [parentUid, coachUid],
      createdAt: Timestamp.fromMillis(baseDate.getTime() - 15 * 60_000),
    },
    {
      id: 'msg-phase3-02',
      conversationId,
      senderId: coachUid,
      messageText:
        'Teşekkürler Ayşe Hanım, haftalık değerlendirme görüşmemizde TYT Matematik hedeflerini birlikte gözden geçireceğiz.',
      attachmentUrl: null,
      attachmentType: null,
      readBy: [coachUid, parentUid],
      createdAt: nowTs,
    },
  ];

  const appointments = [
    {
      id: 'appt-phase3-parent-01',
      orgId: null,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      linkId: coachLinkId,
      serviceId: 'svc-demo-coach-kocluk',
      studentId: student1Uid,
      providerId: coachUid,
      providerRole: PROVIDER_ROLES.COACH,
      requesterId: parentUid,
      appointmentDate: threeDaysLaterIso,
      startTime: '17:00',
      endTime: '17:45',
      isOnline: true,
      meetingUrl: null,
      roomId: null,
      sessionNotes:
        'Veli değerlendirme görüşmesi: Aylık hedef ilerlemesi ve deneme stratejisi.',
      status: 'confirmed',
      paymentStatus: 'included_in_28d_plan',
    },
  ];

  const notifications = [
    {
      id: 'notif-phase3-parent-01',
      userId: parentUid,
      orgId: null,
      notifType: 'periodic_report_shared',
      title: 'Yeni Haftalık Performans Raporu Paylaşıldı',
      message:
        'Ahmet Kaya (Demo Koç), Elif Demir (Demo) için haftalık PDF performans raporunu veli paylaşımına açtı.',
      actionLink: '/veli/ogrenci-raporlari',
      isRead: false,
      createdAt: nowTs,
      expiresAt: ttl90DaysTs,
    },
    {
      id: 'notif-phase3-parent-02',
      userId: parentUid,
      orgId: null,
      notifType: 'appointment_confirmed',
      title: 'Veli Görüşmesi Onaylandı',
      message: `${threeDaysLaterIso} 17:00 tarihli online veli değerlendirme görüşmeniz onaylandı.`,
      actionLink: '/veli/randevular',
      isRead: true,
      createdAt: Timestamp.fromMillis(baseDate.getTime() - 3_600_000),
      expiresAt: ttl90DaysTs,
    },
  ];

  return {
    users,
    familyLinks,
    turnstileLogs,
    conversations,
    conversationMessages,
    appointments,
    notifications,
  };
}

function summarizeBundleCounts(
  bundle: Phase3SeedBundle
): Record<string, number> {
  return {
    users: bundle.users.length,
    family_links: bundle.familyLinks.length,
    turnstile_logs: bundle.turnstileLogs.length,
    conversations: bundle.conversations.length,
    conversation_messages: bundle.conversationMessages.length,
    appointments: bundle.appointments.length,
    notifications: bundle.notifications.length,
  };
}

async function runPhase3Seed(): Promise<void> {
  const options = parsePhase3CliArgs(process.argv.slice(2));
  enforcePhase3ProductionGuard(options);

  const bundle = buildPhase3SeedBundle();
  const counts = summarizeBundleCounts(bundle);
  const totalDocs = Object.values(counts).reduce((sum, n) => sum + n, 0);

  if (options.dryRun) {
    console.log('==========================================================');
    console.log(' FAZ 3 KAPANIŞ VELİ SEED — DRY-RUN RAPORU (YAZMA YOK)');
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
  for (const tlog of bundle.turnstileLogs) {
    batch.set(db.collection('turnstile_logs').doc(tlog.id), tlog, {
      merge: true,
    });
  }
  for (const conv of bundle.conversations) {
    batch.set(
      db.collection('conversations').doc(conv.id),
      {
        ...conv,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const msg of bundle.conversationMessages) {
    batch.set(
      db
        .collection('conversations')
        .doc(msg.conversationId)
        .collection('messages')
        .doc(msg.id),
      msg,
      { merge: true }
    );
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
  for (const notif of bundle.notifications) {
    batch.set(db.collection('notifications').doc(notif.id), notif, {
      merge: true,
    });
  }

  await batch.commit();

  console.log('==========================================================');
  console.log(' FAZ 3 KAPANIŞ VELİ SEED BAŞARIYLA TAMAMLANDI');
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
  process.argv[1]?.replace(/\\/g, '/').endsWith('run-phase3-seed.ts');

if (isDirectCliExecution) {
  runPhase3Seed().catch((err: unknown) => {
    console.error('[run-phase3-seed HATA]', err);
    process.exit(1);
  });
}
