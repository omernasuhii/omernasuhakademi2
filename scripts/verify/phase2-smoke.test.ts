// FILE: scripts/verify/phase2-smoke.test.ts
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
import { BLUEPRINT_PAGES } from '../../src/lib/config/blueprint';
import {
  hasImplementedPage,
  PAGE_COMPONENT_REGISTRY,
} from '../../src/lib/config/page-registry';
import {
  encodeCoachEvaluationWithTargets,
  parseCoachEvaluationWithTargets,
} from '../../src/lib/services/periodic-reports.service';
import { STUDY_TOOL_TYPES } from '../../src/lib/types/constants';
import {
  buildNetTrendSeries,
  calculateSubjectNet,
  computeExamTotals,
} from '../../src/lib/utils/exam-analytics';
import {
  computeAvailableSlotsForDate,
  generateEventTicketCode,
} from '../../src/lib/utils/schedule-slots';
import {
  computeEarnedXp,
  computeFocusScore,
  computeNextStreakInfo,
} from '../../src/lib/utils/study-time';
import { buildPhase2SeedBundle } from '../seed/run-phase2-seed';

interface TestAssertionResult {
  name: string;
  passed: boolean;
  detail?: string;
}

const results: TestAssertionResult[] = [];

function assertCondition(name: string, condition: boolean, detail?: string): void {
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
    if (!res.ok) return false;
    const text = (await res.text()).trim();
    return text === 'Ok' || text.toLowerCase().includes('firestore');
  } catch {
    return false;
  }
}

const EXPECTED_PHASE1_ROUTES = [
  '/yonetici/ozet',
  '/yonetici/site-plani-notlar',
  '/yonetici/rbac-yetkiler',
  '/yonetici/sistem-ayarlari',
  '/yonetici/mufredat-katalog',
  '/yonetici/dinamik-test-motoru',
  '/yonetici/kullanicilar',
  '/genel-merkez/kurumlar',
  '/yonetici/medya-i18n-pazarlama',
  '/yonetici/denetim-hata-loglari',
  '/demo/baslat',
  '/demo/paket-gecis',
] as const;

const EXPECTED_PHASE2_ROUTES = [
  '/ogrenci/profilim',
  '/ogrenci/ayarlar',
  '/ogrenci/abonelikler',
  '/koc/profil-ayarlari',
  '/ogrenci/kesif',
  '/koc/talepler',
  '/koc/cuzdan-kazanc',
  '/koc/ogrenciler/:studentId/cuzdan',
  '/ogrenci/ozet',
  '/koc/ozet',
  '/koc/ogrencilerim',
  '/koc/ogrenciler/:studentId/ozet',
  '/koc/ogrenciler/:studentId/profil',
  '/ogrenci/kocluk',
  '/koc/ogrenciler/:studentId/haftalik-program',
  '/koc/ogrenciler/:studentId/kitap-takibi',
  '/koc/ogrenciler/:studentId/hedefler',
  '/ogrenci/denemeler',
  '/koc/ogrenciler/:studentId/sinav-sonuclari',
  '/koc/ogrenciler/:studentId/sinav-analizleri',
  '/koc/ogrenciler/:studentId/derin-analiz',
  '/ogrenci/zaman-yonetimi',
  '/ogrenci/kisilik-analizleri',
  '/koc/ogrenciler/:studentId/kisilik-analizi',
  '/ogrenci/randevular',
  '/koc/randevular',
  '/koc/ogrenciler/:studentId/randevular',
  '/ogrenci/etkinlikler',
  '/koc/etkinlikler',
  '/koc/genel-degerlendirme',
  '/ogrenci/topluluk',
] as const;

async function runStaticPhase2Tests(): Promise<void> {
  // 1. 43 Canlı Rota (12 Faz 1 + 31 Faz 2) & Blueprint Eşlemesi
  const allExpected = [...EXPECTED_PHASE1_ROUTES, ...EXPECTED_PHASE2_ROUTES];
  const blueprintRouteSet = new Set(BLUEPRINT_PAGES.map((p) => p.routePath));
  const missingRegistry = allExpected.filter((r) => !hasImplementedPage(r));
  const registryKeys = Object.keys(PAGE_COMPONENT_REGISTRY);
  const missingBlueprint = registryKeys.filter((r) => !blueprintRouteSet.has(r));

  assertCondition(
    'PAGE_COMPONENT_REGISTRY 43 canlı rotayı (12 Faz 1 + 31 Faz 2) içeriyor ve tümü BLUEPRINT_PAGES ile eşleşiyor',
    allExpected.length === 43 &&
      registryKeys.length === 43 &&
      missingRegistry.length === 0 &&
      missingBlueprint.length === 0,
    `toplam=${registryKeys.length}, eksik=[${missingRegistry.join(', ')}], blueprintDisi=[${missingBlueprint.join(', ')}]`
  );

  // 2. Deneme Net & Trend Hesaplama Motoru (3Y=1D LGS, 4Y=1D TYT)
  const lgsNet = calculateSubjectNet('lgs', 10, 3);
  const tytNet = calculateSubjectNet('tyt', 10, 4);
  const totals = computeExamTotals('tyt_genel', [
    { subjectId: 'tyt_tur', correct: 32, wrong: 4, empty: 4 },
    { subjectId: 'tyt_mat', correct: 30, wrong: 8, empty: 2 },
  ]);
  const trend = buildNetTrendSeries([
    {
      id: 'ex1',
      orgId: null,
      studentId: 's1',
      resourceId: null,
      examName: 'Deneme 1',
      examType: 'tyt_genel',
      examDate: '2026-04-01',
      scores: { tyt_mat: { correct: 25, wrong: 4, empty: 11, net: 24 } },
      totalNet: 65,
      rankPosition: null,
      percentile: null,
      participantCount: null,
      isAnalyzed: false,
      updatedAt: Timestamp.now(),
    },
    {
      id: 'ex2',
      orgId: null,
      studentId: 's1',
      resourceId: null,
      examName: 'Deneme 2',
      examType: 'tyt_genel',
      examDate: '2026-04-08',
      scores: { tyt_mat: { correct: 29, wrong: 4, empty: 7, net: 28 } },
      totalNet: 71.5,
      rankPosition: null,
      percentile: null,
      participantCount: null,
      isAnalyzed: true,
      updatedAt: Timestamp.now(),
    },
  ]);

  assertCondition(
    'exam-analytics LGS (3Y=1D), TYT (4Y=1D), toplam net ve trend farkı doğru hesaplanıyor',
    lgsNet === 9 &&
      tytNet === 9 &&
      totals.totalNet === 59 &&
      trend.length === 2 &&
      trend[1]?.deltaFromPrev === 6.5 &&
      trend[1]?.movingAvg3 === 68.25,
    `lgs=${lgsNet}, tyt=${tytNet}, total=${totals.totalNet}, delta=${trend[1]?.deltaFromPrev}`
  );

  // 3. Zaman Yönetimi: Odak Puanı, XP ve Seri (Streak)
  const focusScore = computeFocusScore({
    toolType: STUDY_TOOL_TYPES.POMODORO,
    plannedMinutes: 25,
    actualSeconds: 1500,
    distractionCount: 1,
  });
  const earnedXp = computeEarnedXp(1500, focusScore);
  const streak = computeNextStreakInfo(
    { count: 4, freezeRights: 1, lastActivityDate: '2026-04-10' },
    '2026-04-11'
  );

  assertCondition(
    'study-time odak puanı (92), XP (23) ve ardışık gün serisi (+1) doğru hesaplanıyor',
    focusScore === 92 && earnedXp === 23 && streak.count === 5,
    `focus=${focusScore}, xp=${earnedXp}, streak=${streak.count}`
  );

  // 4. Tek Takvim Slot Çakışma Motoru, Blocked Dates & Turnike Bilet Kodu
  const sampleSchedule = {
    id: 'independent_coach1',
    orgId: null,
    contextType: 'independent' as const,
    providerId: 'coach1',
    providerRole: 'coach',
    weeklyHours: {
      monday: [{ start: '14:00', end: '17:00' }],
    },
    blockedDates: ['2026-05-18'],
    updatedAt: Timestamp.now(),
  };

  const openSlots = computeAvailableSlotsForDate({
    date: '2026-05-11', // Pazartesi
    durationMinutes: 45,
    bufferMinutes: 15,
    schedules: [sampleSchedule],
    existingAppointments: [
      {
        appointmentDate: '2026-05-11',
        startTime: '14:00',
        endTime: '14:45',
        status: 'confirmed',
      },
    ],
    nowMs: new Date('2026-05-10T10:00:00').getTime(),
  });
  const blockedSlots = computeAvailableSlotsForDate({
    date: '2026-05-18',
    durationMinutes: 45,
    bufferMinutes: 15,
    schedules: [sampleSchedule],
    existingAppointments: [],
    nowMs: new Date('2026-05-10T10:00:00').getTime(),
  });
  const ticketCode = generateEventTicketCode('evt-aksaray-2026', 'demo-student-01');

  assertCondition(
    'schedule-slots çakışan randevuyu düşüyor, blockedDates için [] dönüyor ve EVT-XXXX-XXXX üretiyor',
    openSlots.map((s) => s.startTime).join(',') === '15:00,16:00' &&
      blockedSlots.length === 0 &&
      /^EVT-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(ticketCode),
    `open=[${openSlots.map((s) => s.startTime).join(',')}], ticket=${ticketCode}`
  );

  // 5. Periodic Reports Şema Uyumlu Hedef Kodlama / Ayrıştırma
  const encodedEval = encodeCoachEvaluationWithTargets('Genel değerlendirme notu.', [
    'TYT Matematik 150 soru',
    'Haftalık 2 genel deneme',
  ]);
  const parsedEval = parseCoachEvaluationWithTargets(encodedEval);

  assertCondition(
    'periodic-reports encodeCoachEvaluationWithTargets / parseCoachEvaluationWithTargets gidiş-dönüş uyumlu',
    parsedEval.comment === 'Genel değerlendirme notu.' &&
      parsedEval.targets.length === 2 &&
      parsedEval.targets[0] === 'TYT Matematik 150 soru'
  );

  // 6. Phase 2 Seed Veri Bütünlüğü ve Sıfır Base64 / Sıfır Secret Kontrolü
  const seedBundle = buildPhase2SeedBundle(new Date('2026-04-14T10:00:00Z'));
  const serialized = JSON.stringify(seedBundle);
  const hasBase64 = /data:image\/[a-z]+;base64,/i.test(serialized);
  const hasSecret = /(merchant_key|merchant_salt|auth_token|AIzaSy)/i.test(
    serialized
  );

  assertCondition(
    'Phase 2 Seed tüm domain koleksiyonlarını üretiyor (7 gün program, 2 kitap, 2 deneme, 1 rapor, 2 topluluk gönderisi) ve Base64/secret içermiyor',
    seedBundle.dailyPrograms.length === 7 &&
      seedBundle.studentBooks.length === 2 &&
      seedBundle.examResults.length === 2 &&
      seedBundle.examAnalyses.length === 1 &&
      seedBundle.studySessions.length === 2 &&
      seedBundle.periodicReports.length === 1 &&
      seedBundle.communityPosts.length === 2 &&
      seedBundle.communityComments.length === 2 &&
      !hasBase64 &&
      !hasSecret
  );

  // 7. Firestore Kuralları ve İndeks Kapsam Kontrolü
  const rulesText = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const indexesJson = JSON.parse(
    readFileSync(resolve(process.cwd(), 'firestore.indexes.json'), 'utf-8')
  ) as { indexes: Array<{ collectionGroup: string }> };
  const indexedCollections = new Set(
    indexesJson.indexes.map((idx) => idx.collectionGroup)
  );

  assertCondition(
    'firestore.rules ve firestore.indexes.json Faz 2.8 periodic_reports, community_posts, comments ve bildirim kurallarını içeriyor',
    rulesText.includes('match /periodic_reports/{reportId}') &&
      rulesText.includes('match /community_posts/{postId}') &&
      rulesText.includes('match /comments/{commentId}') &&
      rulesText.includes("'periodic_report_shared'") &&
      indexedCollections.has('periodic_reports') &&
      indexedCollections.has('community_posts') &&
      indexedCollections.has('comments')
  );
}

async function runEmulatorPhase2SecurityTests(): Promise<void> {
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
      `[BİLGİ] Firestore Emulator (${emulatorHostRaw}) aktif değil. Canlı @firebase/rules-unit-testing senaryoları için "firebase emulators:start --only firestore" başlatın.`
    );
    return;
  }

  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: 'demo-phase2-smoke-test',
    firestore: {
      host: host || '127.0.0.1',
      port,
      rules,
    },
  });

  try {
    await testEnv.clearFirestore();

    const linkId = 'stu-01_coach-01_coach_independent';
    const familyLinkId = 'parent-01_stu-01';

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'users', 'stu-01'), {
        uid: 'stu-01',
        email: 'stu@test.local',
        activeCoachId: 'coach-01',
        activeCoachOrgId: null,
        activeCoachLinkId: linkId,
        isDeleted: false,
      });
      await setDoc(doc(adminDb, 'student_provider_links', linkId), {
        id: linkId,
        studentId: 'stu-01',
        providerId: 'coach-01',
        providerRole: 'coach',
        contextType: 'independent',
        orgId: null,
        accessStatus: 'active',
        isDeleted: false,
      });
      await setDoc(doc(adminDb, 'family_links', familyLinkId), {
        id: familyLinkId,
        parentUserId: 'parent-01',
        studentUserId: 'stu-01',
        orgId: null,
        status: 'active',
        isDeleted: false,
      });
      await setDoc(doc(adminDb, 'wallets', 'coach-01'), {
        id: 'coach-01',
        ownerType: 'user',
        ownerUserId: 'coach-01',
        ownerOrgId: null,
        cashBalance: 1000,
        bonusBalance: 0,
        currency: 'TRY',
        updatedAt: Timestamp.now(),
      });
      await setDoc(doc(adminDb, 'exam_results', 'exr-01'), {
        id: 'exr-01',
        orgId: null,
        studentId: 'stu-01',
        resourceId: null,
        examName: 'Test Deneme 1',
        examType: 'tyt_genel',
        examDate: '2026-04-10',
        scores: { tyt_mat: { correct: 25, wrong: 4, empty: 11, net: 24 } },
        totalNet: 24,
        rankPosition: null,
        percentile: null,
        participantCount: null,
        isAnalyzed: false,
        updatedAt: Timestamp.now(),
      });
    });

    const studentDb = testEnv
      .authenticatedContext('stu-01', { email: 'stu@test.local', email_verified: true })
      .firestore();
    const otherStudentDb = testEnv
      .authenticatedContext('stu-02', { email: 'stu2@test.local', email_verified: true })
      .firestore();
    const coachDb = testEnv
      .authenticatedContext('coach-01', { email: 'coach@test.local', email_verified: true })
      .firestore();
    const parentDb = testEnv
      .authenticatedContext('parent-01', { email: 'parent@test.local', email_verified: true })
      .firestore();
    const outsiderDb = testEnv
      .authenticatedContext('outsider-01', { email: 'out@test.local', email_verified: true })
      .firestore();

    // Senaryo 1: periodic_reports — koç oluşturur, öğrenci okur, veli sentToParentAt sonrası okur, delete yasak
    const nowTs = Timestamp.now();
    await assertSucceeds(
      setDoc(doc(coachDb, 'periodic_reports', 'rep-01'), {
        id: 'rep-01',
        orgId: null,
        studentId: 'stu-01',
        coachId: 'coach-01',
        periodType: 'weekly',
        periodStart: '2026-04-07',
        periodEnd: '2026-04-14',
        metricsSnapshot: { completedTaskCount: 10, totalStudyMinutes: 240 },
        coachEvaluation: 'İstikrarlı ilerleme.',
        aiAnalysisText: null,
        pdfStoragePath: null,
        pdfDownloadUrl: null,
        sentToParentAt: null,
        createdAt: nowTs,
      })
    );
    await assertSucceeds(getDoc(doc(studentDb, 'periodic_reports', 'rep-01')));
    await assertFails(getDoc(doc(parentDb, 'periodic_reports', 'rep-01')));
    await assertFails(getDoc(doc(outsiderDb, 'periodic_reports', 'rep-01')));
    await assertSucceeds(
      updateDoc(doc(coachDb, 'periodic_reports', 'rep-01'), {
        sentToParentAt: nowTs,
      })
    );
    await assertSucceeds(getDoc(doc(parentDb, 'periodic_reports', 'rep-01')));
    await assertFails(deleteDoc(doc(coachDb, 'periodic_reports', 'rep-01')));
    assertCondition(
      '[Emulator] Senaryo 1: periodic_reports veli paylaşım kapısı (sentToParentAt) ve delete koruması doğrulandı',
      true
    );

    // Senaryo 2: community_posts & comments — like/flag/soft-delete ve deleteDoc kilidi
    await assertSucceeds(
      setDoc(doc(studentDb, 'community_posts', 'post-01'), {
        id: 'post-01',
        orgId: null,
        authorId: 'stu-01',
        postType: 'exam_strategy',
        title: 'TYT Stratejisi',
        body: 'İlk turda hızlı soruları bitirip zorlara dönmek net artırıyor.',
        mediaUrls: [],
        tags: ['tyt'],
        likesCount: 0,
        commentsCount: 0,
        moderationStatus: 'approved',
        createdAt: nowTs,
        updatedAt: nowTs,
        isDeleted: false,
      })
    );
    await assertSucceeds(
      updateDoc(doc(otherStudentDb, 'community_posts', 'post-01'), {
        likesCount: 1,
        updatedAt: nowTs,
      })
    );
    await assertFails(
      updateDoc(doc(otherStudentDb, 'community_posts', 'post-01'), {
        likesCount: 999,
        updatedAt: nowTs,
      })
    );
    await assertFails(
      updateDoc(doc(otherStudentDb, 'community_posts', 'post-01'), {
        body: 'Yetkisiz içerik değişikliği',
        updatedAt: nowTs,
      })
    );
    await assertSucceeds(
      setDoc(doc(studentDb, 'community_posts', 'post-01', 'comments', 'cmt-01'), {
        id: 'cmt-01',
        postId: 'post-01',
        authorId: 'stu-01',
        body: 'Katılıyorum, turlama çok etkili.',
        likesCount: 0,
        createdAt: nowTs,
        isDeleted: false,
      })
    );
    await assertSucceeds(
      updateDoc(
        doc(otherStudentDb, 'community_posts', 'post-01', 'comments', 'cmt-01'),
        { likesCount: 1 }
      )
    );
    await assertSucceeds(
      updateDoc(
        doc(studentDb, 'community_posts', 'post-01', 'comments', 'cmt-01'),
        { isDeleted: true }
      )
    );
    await assertFails(
      deleteDoc(doc(studentDb, 'community_posts', 'post-01', 'comments', 'cmt-01'))
    );
    await assertSucceeds(
      updateDoc(doc(otherStudentDb, 'community_posts', 'post-01'), {
        moderationStatus: 'flagged',
        updatedAt: nowTs,
      })
    );
    await assertSucceeds(
      updateDoc(doc(studentDb, 'community_posts', 'post-01'), {
        isDeleted: true,
        updatedAt: nowTs,
      })
    );
    await assertFails(deleteDoc(doc(studentDb, 'community_posts', 'post-01')));
    assertCondition(
      '[Emulator] Senaryo 2: community_posts & comments atomik beğeni/ihbar/soft-delete ve deleteDoc reddi doğrulandı',
      true
    );

    // Senaryo 3: Phase 2.5 aiSummary & Faz 2.2 wallets Zero-Trust kilidi
    await assertFails(
      setDoc(doc(studentDb, 'exam_analyses', 'analysis_exr-01'), {
        id: 'analysis_exr-01',
        examResultId: 'exr-01',
        studentId: 'stu-01',
        orgId: null,
        errorItems: {},
        aiSummary: 'Sahte istemci AI özeti',
        updatedAt: nowTs,
      })
    );
    await assertSucceeds(
      setDoc(doc(studentDb, 'exam_analyses', 'analysis_exr-01'), {
        id: 'analysis_exr-01',
        examResultId: 'exr-01',
        studentId: 'stu-01',
        orgId: null,
        errorItems: {},
        aiSummary: null,
        updatedAt: nowTs,
      })
    );
    await assertFails(
      updateDoc(doc(studentDb, 'exam_analyses', 'analysis_exr-01'), {
        aiSummary: 'Değiştirilmiş AI özeti',
      })
    );
    await assertFails(
      updateDoc(doc(coachDb, 'wallets', 'coach-01'), {
        cashBalance: 999999,
      })
    );
    assertCondition(
      '[Emulator] Senaryo 3: exam_analyses.aiSummary ve wallets istemci manipülasyonuna karşı Zero-Trust korundu',
      true
    );
  } finally {
    await testEnv.cleanup();
  }
}

async function main(): Promise<void> {
  console.log('==========================================================');
  console.log(' FAZ 2 KAPANIŞ DUMAN TESTİ (PHASE 2 SMOKE TEST)');
  console.log('==========================================================');

  await runStaticPhase2Tests();
  await runEmulatorPhase2SecurityTests();

  console.log('----------------------------------------------------------');
  for (const res of results) {
    console.log(` [PASS] ${res.name}`);
  }
  console.log('----------------------------------------------------------');
  console.log(
    `TOPLAM ${results.length}/${results.length} FAZ 2 DOĞRULAMA KONTROLÜ GEÇTİ.`
  );
  console.log('==========================================================');
}

main().catch((err: unknown) => {
  console.error('[FAZ 2 DUMAN TESTİ HATASI]', err);
  process.exit(1);
});
