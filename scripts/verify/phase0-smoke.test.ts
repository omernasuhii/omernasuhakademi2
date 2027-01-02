// FILE: scripts/verify/phase0-smoke.test.ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  BLUEPRINT_PAGES,
  PANEL_DEFINITIONS,
} from '../../src/lib/config/blueprint';
import { extractRouteParams } from '../../src/lib/routing/route-guard';
import {
  ROOT_COLLECTIONS,
  SUBCOLLECTIONS,
} from '../../src/lib/types/schema';
import {
  buildAnalyticsRollupId,
  buildCourseEnrollmentId,
  buildDailyProgramId,
  buildEventRegistrationId,
  buildFamilyLinkId,
  buildMembershipId,
  buildProviderScheduleId,
  buildStudentProviderLinkId,
  buildTranslationId,
  buildWalletId,
  parseAnalyticsRollupId,
  parseCourseEnrollmentId,
  parseDailyProgramId,
  parseEventRegistrationId,
  parseFamilyLinkId,
  parseMembershipId,
  parseProviderScheduleId,
  parseStudentProviderLinkId,
  parseTranslationId,
  subcollectionPaths,
} from '../../src/lib/utils/ids';
import {
  buildI18nTranslationsSeedData,
  buildSiteBlueprintSeedData,
} from '../seed/i18n-blueprint.seed';
import { buildRbacRolesSeedData } from '../seed/rbac-roles.seed';
import { buildSystemSettingsSeedData } from '../seed/system-settings.seed';

interface TestAssertionResult {
  name: string;
  passed: boolean;
  detail?: string;
}

const results: TestAssertionResult[] = [];

function assertCondition(
  name: string,
  condition: boolean,
  detail?: string
): void {
  results.push({ name, passed: condition, detail });
  if (!condition) {
    throw new Error(`[FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function checkFirestoreEmulatorReachable(
  host: string,
  port: number
): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 600);
    const res = await fetch(`http://${host}:${port}/`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return false;
    }
    const text = (await res.text()).trim();
    return text === 'Ok' || text.toLowerCase().includes('firestore');
  } catch {
    return false;
  }
}

async function runStaticContractTests(): Promise<void> {
  // 1. Panel ve Sayfa Sayısı Kilidi (12 Panel, 130 Sayfa)
  assertCondition(
    'PANEL_DEFINITIONS.length === 12',
    PANEL_DEFINITIONS.length === 12,
    `Bulunan: ${PANEL_DEFINITIONS.length}`
  );
  assertCondition(
    'BLUEPRINT_PAGES.length === 130',
    BLUEPRINT_PAGES.length === 130,
    `Bulunan: ${BLUEPRINT_PAGES.length}`
  );
  assertCondition(
    'ROOT_COLLECTIONS.length === 75 ve SUBCOLLECTIONS.length === 5 (Toplam 80 Tablo)',
    ROOT_COLLECTIONS.length === 75 && SUBCOLLECTIONS.length === 5,
    `Kök: ${ROOT_COLLECTIONS.length}, Alt: ${SUBCOLLECTIONS.length}`
  );

  // 2. Benzersiz Rota Kontrolü ve connectedCollections Beyaz Liste Doğrulaması
  const routeSet = new Set<string>();
  const duplicateRoutes: string[] = [];
  const allowedCollections = new Set<string>([
    ...ROOT_COLLECTIONS,
    ...SUBCOLLECTIONS,
  ]);
  const unknownCollections: string[] = [];

  for (const page of BLUEPRINT_PAGES) {
    if (routeSet.has(page.routePath)) {
      duplicateRoutes.push(page.routePath);
    }
    routeSet.add(page.routePath);

    for (const col of page.connectedCollections) {
      if (!allowedCollections.has(col)) {
        unknownCollections.push(`${page.routePath} -> ${col}`);
      }
    }
  }

  assertCondition(
    '130 sayfa içinde yinelenen (duplicate) routePath bulunmuyor',
    duplicateRoutes.length === 0,
    duplicateRoutes.join(', ')
  );

  assertCondition(
    'Tüm connectedCollections değerleri ROOT_COLLECTIONS veya SUBCOLLECTIONS beyaz listesinde',
    unknownCollections.length === 0,
    unknownCollections.join(', ')
  );

  // 3. 12 Sistem Rolünün Rotalarının BLUEPRINT_PAGES ile Birebir Eşleşmesi
  const rbacSeedRoles = buildRbacRolesSeedData();
  assertCondition(
    'rbac-roles.seed.ts 12 sistem rolünün tamamını üretiyor',
    rbacSeedRoles.length === 12,
    `Rol sayısı: ${rbacSeedRoles.length}`
  );

  const unmatchedRoleRoutes: string[] = [];
  for (const role of rbacSeedRoles) {
    for (const allowedRoute of role.allowedRoutes) {
      if (!routeSet.has(allowedRoute)) {
        unmatchedRoleRoutes.push(`${role.id}: ${allowedRoute}`);
      }
    }
  }

  assertCondition(
    '12 rolün rbac-roles.seed.ts içindeki tüm allowedRoutes değerleri BLUEPRINT_PAGES ile eşleşiyor',
    unmatchedRoleRoutes.length === 0,
    unmatchedRoleRoutes.join(', ')
  );

  // 4. Deterministik ID Üreticileri ve Ayrıştırıcıları (src/lib/utils/ids.ts)
  const membershipId = buildMembershipId('org42', 'usr99');
  const parsedMembership = parseMembershipId(membershipId);
  assertCondition(
    'Deterministik ID: memberships ({orgId}_{userId})',
    membershipId === 'org42_usr99' &&
      parsedMembership.orgId === 'org42' &&
      parsedMembership.userId === 'usr99'
  );

  const linkId = buildStudentProviderLinkId(
    'stu10',
    'prv20',
    'private_tutor',
    'independent'
  );
  const parsedLink = parseStudentProviderLinkId(linkId);
  assertCondition(
    'Deterministik ID: student_provider_links ({studentId}_{providerId}_{providerRole}_{contextKey})',
    linkId === 'stu10_prv20_private_tutor_independent' &&
      parsedLink.studentId === 'stu10' &&
      parsedLink.providerId === 'prv20' &&
      parsedLink.providerRole === 'private_tutor' &&
      parsedLink.contextKey === 'independent'
  );

  const familyId = buildFamilyLinkId('par01', 'stu10');
  const parsedFamily = parseFamilyLinkId(familyId);
  assertCondition(
    'Deterministik ID: family_links ({parentUserId}_{studentUserId})',
    familyId === 'par01_stu10' &&
      parsedFamily.parentUserId === 'par01' &&
      parsedFamily.studentUserId === 'stu10'
  );

  const dailyProgId = buildDailyProgramId('stu10', '2026-05-14');
  const parsedDailyProg = parseDailyProgramId(dailyProgId);
  assertCondition(
    'Deterministik ID: daily_programs ({studentId}_{YYYY-MM-DD})',
    dailyProgId === 'stu10_2026-05-14' &&
      parsedDailyProg.studentId === 'stu10' &&
      parsedDailyProg.programDate === '2026-05-14'
  );

  const enrollmentId = buildCourseEnrollmentId('crs77', 'stu10');
  const parsedEnrollment = parseCourseEnrollmentId(enrollmentId);
  assertCondition(
    'Deterministik ID: course_enrollments ({courseId}_{studentId})',
    enrollmentId === 'crs77_stu10' &&
      parsedEnrollment.courseId === 'crs77' &&
      parsedEnrollment.studentId === 'stu10'
  );

  const scheduleId = buildProviderScheduleId(null, 'prv20');
  const parsedSchedule = parseProviderScheduleId(scheduleId);
  assertCondition(
    'Deterministik ID: provider_schedules ({orgId||independent}_{providerId})',
    scheduleId === 'independent_prv20' &&
      parsedSchedule.orgId === null &&
      parsedSchedule.providerId === 'prv20'
  );

  const eventRegId = buildEventRegistrationId('evt55', 'stu10');
  const parsedEventReg = parseEventRegistrationId(eventRegId);
  assertCondition(
    'Deterministik ID: event_registrations ({eventId}_{userId})',
    eventRegId === 'evt55_stu10' &&
      parsedEventReg.eventId === 'evt55' &&
      parsedEventReg.userId === 'stu10'
  );

  const walletId = buildWalletId('stu10');
  assertCondition(
    'Deterministik ID: wallets ({ownerId})',
    walletId === 'stu10'
  );

  const trId = buildTranslationId('tr', 'lockReasons');
  const parsedTr = parseTranslationId(trId);
  assertCondition(
    'Deterministik ID: i18n_translations ({locale}_{namespace})',
    trId === 'tr_lockReasons' &&
      parsedTr.locale === 'tr' &&
      parsedTr.namespace === 'lockReasons'
  );

  const rollupId = buildAnalyticsRollupId('org', 'org42', '2026-W19');
  const parsedRollup = parseAnalyticsRollupId(rollupId);
  assertCondition(
    'Deterministik ID: analytics_rollups ({scopeType}_{scopeId}_{periodKey})',
    rollupId === 'org_org42_2026-W19' &&
      parsedRollup.scopeType === 'org' &&
      parsedRollup.scopeId === 'org42' &&
      parsedRollup.periodKey === '2026-W19'
  );

  assertCondition(
    '5 Alt Koleksiyon Yol Üreticisi (subcollectionPaths) doğrulaması',
    subcollectionPaths.courseLessons('c1') === 'courses/c1/lessons' &&
      subcollectionPaths.conversationMessages('m1') ===
        'conversations/m1/messages' &&
      subcollectionPaths.communityPostComments('p1') ===
        'community_posts/p1/comments' &&
      subcollectionPaths.aiChatMessages('a1') === 'ai_chats/a1/messages' &&
      subcollectionPaths.crmFormSubmissions('f1') ===
        'crm_forms/f1/submissions'
  );

  // 5. Parametrik Rota Ayrıştırıcı (extractRouteParams) ve Seed Veri Kontrolleri
  const extracted = extractRouteParams(
    '/koc/ogrenciler/:studentId/haftalik-program',
    '/koc/ogrenciler/u_42/haftalik-program'
  );
  assertCondition(
    'extractRouteParams parametrik öğrenci rotasını doğru ayrıştırıyor',
    extracted !== null && extracted.studentId === 'u_42'
  );

  const settingsSeed = buildSystemSettingsSeedData();
  const serializedSettings = JSON.stringify(settingsSeed);
  const forbiddenSecretRegex =
    /(merchant_key|merchant_salt|auth_token|api_secret|private_key|AIzaSy)/i;
  assertCondition(
    'system-settings.seed.ts 6 doküman içeriyor ve hiçbir gizli anahtar barındırmıyor',
    settingsSeed.length === 6 && !forbiddenSecretRegex.test(serializedSettings)
  );

  const i18nSeed = buildI18nTranslationsSeedData();
  const blueprintSeed = buildSiteBlueprintSeedData();
  assertCondition(
    'i18n-blueprint.seed.ts çeviri paketlerini ve 130 sayfalık blueprint verisini eksiksiz üretiyor',
    i18nSeed.length >= 10 && blueprintSeed.length === 130
  );

  // 6. Statik Güvenlik Kuralları ve İndeks/TTL Yapılandırma Doğrulaması
  const firestoreRulesText = readFileSync(
    resolve(process.cwd(), 'firestore.rules'),
    'utf-8'
  );
  const indexesJson = JSON.parse(
    readFileSync(resolve(process.cwd(), 'firestore.indexes.json'), 'utf-8')
  ) as {
    indexes: unknown[];
    fieldOverrides: Array<{ collectionGroup: string; ttl?: boolean }>;
  };

  assertCondition(
    'firestore.rules varsayılan reddetme (Default Deny-All) ve fiziksel silme yasağı içeriyor',
    firestoreRulesText.includes('allow read, write: if false;') &&
      firestoreRulesText.includes('allow delete: if false;') &&
      firestoreRulesText.includes('hasForbiddenUserSelfFields')
  );

  const ttlCollections = indexesJson.fieldOverrides
    .filter((f) => f.ttl === true)
    .map((f) => f.collectionGroup);
  assertCondition(
    'firestore.indexes.json en az 15 bileşik indeks ve 9 TTL koleksiyon politikası içeriyor',
    indexesJson.indexes.length >= 15 && ttlCollections.length >= 9,
    `İndeks: ${indexesJson.indexes.length}, TTL: ${ttlCollections.length}`
  );
}

async function runEmulatorSecurityRulesTests(): Promise<void> {
  const emulatorHostRaw =
    process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
  const [host, portStr] = emulatorHostRaw.split(':');
  const port = Number(portStr || 8080);

  const isEmulatorRunning = await checkFirestoreEmulatorReachable(
    host || '127.0.0.1',
    port
  );

  if (!isEmulatorRunning) {
    console.log(
      `[BİLGİ] Firestore Emulator (${emulatorHostRaw}) şu anda aktif değil. Canlı @firebase/rules-unit-testing senaryolarını çalıştırmak için "firebase emulators:start --only firestore" başlatın.`
    );
    return;
  }

  const rules = readFileSync(
    resolve(process.cwd(), 'firestore.rules'),
    'utf-8'
  );

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: 'demo-phase0-smoke-test',
    firestore: {
      host: host || '127.0.0.1',
      port,
      rules,
    },
  });

  try {
    await testEnv.clearFirestore();

    // Ön hazırlık: Güvenlik kuralları devre dışıyken test kullanıcısı ve üyelik kaydı oluştur
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'users', 'student_01'), {
        uid: 'student_01',
        email: 'student01@test.local',
        emailVerified: true,
        firstName: 'Ali',
        lastName: 'Yılmaz',
        username: 'aliyilmaz',
        city: 'Ankara',
        locale: 'tr',
        status: 'active',
        isDemo: false,
        demoExpiresAt: null,
        activeCoachId: null,
        xp: 120,
        isDeleted: false,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

      await setDoc(doc(adminDb, 'memberships', 'org01_student01'), {
        id: 'org01_student01',
        orgId: 'org01',
        orgType: 'institution',
        userId: 'student_01',
        roleId: 'student',
        secondaryRoleIds: [],
        status: 'active',
        isDemo: false,
        isDeleted: false,
      });
    });

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const studentDb = testEnv
      .authenticatedContext('student_01', {
        email: 'student01@test.local',
        email_verified: true,
      })
      .firestore();
    const superAdminDb = testEnv
      .authenticatedContext('super_admin_01', {
        email: 'admin@test.local',
        email_verified: true,
        isSuperAdmin: true,
        isHqAdmin: true,
      })
      .firestore();

    // Senaryo 1: Oturumsuz okuma tüm koleksiyonlarda reddediliyor
    await assertFails(getDoc(doc(unauthDb, 'users', 'student_01')));
    await assertFails(getDoc(doc(unauthDb, 'rbac_roles', 'student')));
    await assertFails(getDoc(doc(unauthDb, 'system_settings', 'system')));
    await assertFails(getDoc(doc(unauthDb, 'admin_dev_notes', 'note_01')));
    assertCondition(
      '[Emulator] Senaryo 1: Oturumsuz okuma tüm koleksiyonlarda reddedildi',
      true
    );

    // Senaryo 2: Öğrenci kendi xp, isDemo veya activeCoachId alanını güncelleyemiyor; yalnızca firstName/locale güncelleyebiliyor
    await assertFails(
      updateDoc(doc(studentDb, 'users', 'student_01'), {
        xp: 999999,
      })
    );
    await assertFails(
      updateDoc(doc(studentDb, 'users', 'student_01'), {
        isDemo: false,
        activeCoachId: 'coach_99',
      })
    );
    await assertSucceeds(
      updateDoc(doc(studentDb, 'users', 'student_01'), {
        firstName: 'Ali Can',
        locale: 'tr',
      })
    );
    assertCondition(
      '[Emulator] Senaryo 2: Öğrenci xp/isDemo/activeCoachId güncelleyemedi; firstName/locale güncelleyebildi',
      true
    );

    // Senaryo 3: Hiçbir rol users veya memberships üzerinde fiziksel delete çalıştıramıyor
    await assertFails(deleteDoc(doc(studentDb, 'users', 'student_01')));
    await assertFails(deleteDoc(doc(superAdminDb, 'users', 'student_01')));
    await assertFails(
      deleteDoc(doc(superAdminDb, 'memberships', 'org01_student01'))
    );
    assertCondition(
      '[Emulator] Senaryo 3: Fiziksel delete (users & memberships) SuperAdmin dahil tüm rollerde reddedildi',
      true
    );

    // Senaryo 4: analytics_rollups ve wallets istemciden yazılamıyor
    await assertFails(
      setDoc(doc(studentDb, 'wallets', 'student_01'), {
        id: 'student_01',
        cashBalance: 50000,
      })
    );
    await assertFails(
      setDoc(doc(superAdminDb, 'analytics_rollups', 'global_all_2026-05'), {
        id: 'global_all_2026-05',
      })
    );
    assertCondition(
      '[Emulator] Senaryo 4: analytics_rollups ve wallets istemci yazmaları reddedildi',
      true
    );

    // Senaryo 5: admin_dev_notes yalnızca isSuperAdmin == true token'ıyla okunup yazılabiliyor
    await assertFails(
      setDoc(doc(studentDb, 'admin_dev_notes', 'note_01'), {
        id: 'note_01',
        authorId: 'student_01',
        routePath: '/ogrenci/ozet',
        title: 'Yetkisiz Not',
        noteBody: 'Deneme',
        priority: 'normal',
        status: 'open',
      })
    );
    await assertSucceeds(
      setDoc(doc(superAdminDb, 'admin_dev_notes', 'note_01'), {
        id: 'note_01',
        authorId: 'super_admin_01',
        routePath: '/ogrenci/ozet',
        title: 'Süper Admin Notu',
        noteBody: 'Faz 0 doğrulandı',
        priority: 'high',
        status: 'open',
      })
    );
    await assertFails(getDoc(doc(studentDb, 'admin_dev_notes', 'note_01')));
    await assertSucceeds(
      getDoc(doc(superAdminDb, 'admin_dev_notes', 'note_01'))
    );
    assertCondition(
      '[Emulator] Senaryo 5: admin_dev_notes yalnızca isSuperAdmin == true ile okunup yazılabildi',
      true
    );
  } finally {
    await testEnv.cleanup();
  }
}

async function main(): Promise<void> {
  console.log('==========================================================');
  console.log(' FAZ 0 BİTİŞ DUMAN TESTİ (PHASE 0 SMOKE TEST) BAŞLATILIYOR');
  console.log('==========================================================');

  await runStaticContractTests();
  await runEmulatorSecurityRulesTests();

  console.log('----------------------------------------------------------');
  for (const res of results) {
    console.log(` [PASS] ${res.name}`);
  }
  console.log('----------------------------------------------------------');
  console.log(
    `TOPLAM ${results.length}/${results.length} DOĞRULAMA KONTROLÜ BAŞARIYLA GEÇTİ.`
  );
  console.log('==========================================================');
}

main().catch((err: unknown) => {
  console.error('[FAZ 0 DUMAN TESTİ HATASI]', err);
  process.exit(1);
});
