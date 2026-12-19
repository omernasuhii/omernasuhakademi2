// FILE: scripts/verify/phase3-smoke.test.ts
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
import { computeTurnstileAttendanceSummary } from '../../src/lib/utils/attendance-stats';
import { buildPhase3SeedBundle } from '../seed/run-phase3-seed';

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
    if (!res.ok) return false;
    const text = (await res.text()).trim();
    return text === 'Ok' || text.toLowerCase().includes('firestore');
  } catch {
    return false;
  }
}

async function runStaticPhase3Tests(): Promise<void> {
  // 1. Veli Paneli (panelKey === 'parent') %100 Canlı Rota Kapsamı (0 Placeholder)
  const parentBlueprintRoutes = BLUEPRINT_PAGES.filter(
    (p) => p.panelKey === 'parent'
  ).map((p) => p.routePath);
  const missingParentRoutes = parentBlueprintRoutes.filter(
    (route) => !hasImplementedPage(route)
  );
  const allBlueprintRoutes = new Set(BLUEPRINT_PAGES.map((p) => p.routePath));
  const registryRoutes = Object.keys(PAGE_COMPONENT_REGISTRY);
  const unauthorizedRoutes = registryRoutes.filter(
    (r) => !allBlueprintRoutes.has(r)
  );

  assertCondition(
    `Veli Paneli (parent) tüm ${parentBlueprintRoutes.length}/${parentBlueprintRoutes.length} rotası PAGE_COMPONENT_REGISTRY içinde canlı bağlı (0 placeholder)`,
    parentBlueprintRoutes.length >= 13 &&
      missingParentRoutes.length === 0 &&
      unauthorizedRoutes.length === 0,
    `eksik=[${missingParentRoutes.join(', ')}], yetkisiz=[${unauthorizedRoutes.join(', ')}]`
  );

  // 2. Saf Turnike Devam İstatistik Motoru (135 dk eşleşme + içeride durumu + >14 saat taşma koruması)
  const baseMs = new Date('2026-05-10T12:00:00Z').getTime();
  const in1 = Timestamp.fromMillis(baseMs - 180 * 60_000);
  const out1 = Timestamp.fromMillis(baseMs - 45 * 60_000); // 135 dakika
  const summaryPaired = computeTurnstileAttendanceSummary(
    [
      {
        direction: 'in',
        occurredAt: in1,
        orgId: 'org-demo-inst-01',
        isLate: true,
      },
      {
        direction: 'out',
        occurredAt: out1,
        orgId: 'org-demo-inst-01',
        isLate: false,
      },
    ],
    baseMs
  );

  const summaryInside = computeTurnstileAttendanceSummary(
    [
      {
        direction: 'in',
        occurredAt: Timestamp.fromMillis(baseMs - 30 * 60_000),
        orgId: 'org-demo-inst-01',
        isLate: false,
      },
    ],
    baseMs
  );

  const summaryCapped = computeTurnstileAttendanceSummary(
    [
      {
        direction: 'in',
        occurredAt: Timestamp.fromMillis(baseMs - 20 * 3_600_000),
        orgId: 'org-demo-inst-01',
        isLate: false,
      },
      {
        direction: 'out',
        occurredAt: Timestamp.fromMillis(baseMs - 1 * 3_600_000),
        orgId: 'org-demo-inst-01',
        isLate: false,
      },
    ],
    baseMs
  );

  assertCondition(
    'attendance-stats.ts 135 dk eşleşmiş süreyi, geç girişi, içeride durumunu ve 14 saat taşma sınırını doğru hesaplıyor',
    summaryPaired.totalMinutesLast7Days === 135 &&
      summaryPaired.averageStayMinutes === 135 &&
      summaryPaired.lateEntryCount === 1 &&
      summaryPaired.currentlyInside === false &&
      summaryInside.currentlyInside === true &&
      summaryCapped.totalMinutesLast7Days === 0,
    `paired=${summaryPaired.totalMinutesLast7Days}, inside=${summaryInside.currentlyInside}, capped=${summaryCapped.totalMinutesLast7Days}`
  );

  // 3. Kaynak Kod Seviyesi Gizlilik & Finansal İzolasyon Denetimi
  const obsServiceSource = readFileSync(
    resolve(process.cwd(), 'src/lib/services/parent-academic.service.ts'),
    'utf-8'
  );
  const subsOrdersSource = readFileSync(
    resolve(
      process.cwd(),
      'src/lib/services/parent-subscriptions-orders.service.ts'
    ),
    'utf-8'
  );

  assertCondition(
    'Veli gözlem servisi taslakları (draftTasks) sızdırmıyor ve finansal servis wallets/provider_client_ledgers sorgusu yapmıyor',
    !obsServiceSource.includes('.draftTasks') &&
      !subsOrdersSource.includes("'wallets'") &&
      !subsOrdersSource.includes("'provider_client_ledgers'"),
    'Veli servis izolasyon ihlali tespit edildi'
  );

  // 4. Phase 3 Seed Veri Bütünlüğü (1 KVKK onaylı + 1 onaysız çocuk, 135 dk turnike çifti, 0 Base64/secret)
  const seedBundle = buildPhase3SeedBundle(new Date('2026-05-10T10:00:00Z'));
  const serialized = JSON.stringify(seedBundle);
  const hasBase64 = /data:image\/[a-z]+;base64,/i.test(serialized);
  const hasSecret = /(merchant_key|merchant_salt|auth_token|AIzaSy)/i.test(
    serialized
  );
  const seedTurnstileSummary = computeTurnstileAttendanceSummary(
    seedBundle.turnstileLogs as Array<{
      direction: 'in' | 'out';
      occurredAt: Timestamp;
      orgId: string | null;
      isLate: boolean;
    }>,
    new Date('2026-05-10T13:00:00Z').getTime()
  );

  assertCondition(
    'Phase 3 Seed 2 family_links (1 KVKK onaylı, 1 onaysız), 135 dk turnike çifti, 1 sohbet+2 mesaj, 1 randevu, 2 TTL bildirim üretiyor',
    seedBundle.familyLinks.length === 2 &&
      seedBundle.turnstileLogs.length === 2 &&
      seedTurnstileSummary.totalMinutesLast7Days === 135 &&
      seedBundle.conversations.length === 1 &&
      seedBundle.conversationMessages.length === 2 &&
      seedBundle.appointments.length === 1 &&
      seedBundle.notifications.length === 2 &&
      !hasBase64 &&
      !hasSecret,
    `turnstileMin=${seedTurnstileSummary.totalMinutesLast7Days}`
  );

  // 5. Firestore Rules & Indexes Faz 3.4 Kapsamı
  const rulesText = readFileSync(
    resolve(process.cwd(), 'firestore.rules'),
    'utf-8'
  );
  const indexesJson = JSON.parse(
    readFileSync(resolve(process.cwd(), 'firestore.indexes.json'), 'utf-8')
  ) as { indexes: Array<{ collectionGroup: string }> };
  const indexedCollections = new Set(
    indexesJson.indexes.map((idx) => idx.collectionGroup)
  );

  assertCondition(
    'firestore.rules ve firestore.indexes.json isVerifiedParentOf, turnstile_logs, store_orders ve event_registrations kurallarını içeriyor',
    rulesText.includes('function isVerifiedParentOf(') &&
      rulesText.includes('match /turnstile_logs/{logId}') &&
      rulesText.includes('match /store_orders/{orderId}') &&
      rulesText.includes('isVerifiedParentOf(existing().userId)') &&
      indexedCollections.has('turnstile_logs') &&
      indexedCollections.has('store_orders')
  );
}

async function runEmulatorPhase3SecurityTests(): Promise<void> {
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
      `[BİLGİ] Firestore Emulator (${emulatorHostRaw}) aktif değil. Canlı KVKK & Salt-Okunur kurallar testi için "firebase emulators:start --only firestore" başlatın.`
    );
    return;
  }

  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: 'demo-phase3-smoke-test',
    firestore: {
      host: host || '127.0.0.1',
      port,
      rules,
    },
  });

  try {
    await testEnv.clearFirestore();

    const nowTs = Timestamp.now();
    const futureTs = Timestamp.fromMillis(Date.now() + 86_400_000 * 30);

    const parentUid = 'parent-p3';
    const stuApproved = 'stu-approved';
    const stuUnapproved = 'stu-unapproved';
    const stuUnrelated = 'stu-unrelated';
    const coachUid = 'coach-p3';

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();

      // 1. KVKK Onaylı Veli Bağı
      await setDoc(doc(db, 'family_links', `${parentUid}_${stuApproved}`), {
        id: `${parentUid}_${stuApproved}`,
        parentUserId: parentUid,
        studentUserId: stuApproved,
        orgId: null,
        relationType: 'mother',
        status: 'active',
        kvkkConsent: {
          accepted: true,
          acceptedAt: '2026-05-01',
          policyVersion: 'kvkk_parent_v1',
        },
        permissions: {
          canViewExams: true,
          canViewPrograms: true,
          canViewPsychologyReports: true,
          canViewTurnstileLogs: true,
          canManagePayments: true,
        },
        isDeleted: false,
      });

      // 2. KVKK ONAYSIZ Veli Bağı
      await setDoc(doc(db, 'family_links', `${parentUid}_${stuUnapproved}`), {
        id: `${parentUid}_${stuUnapproved}`,
        parentUserId: parentUid,
        studentUserId: stuUnapproved,
        orgId: null,
        relationType: 'mother',
        status: 'active',
        kvkkConsent: {
          accepted: false,
          acceptedAt: null,
          policyVersion: null,
        },
        permissions: {
          canViewExams: true,
          canViewPrograms: true,
          canViewPsychologyReports: true,
          canViewTurnstileLogs: true,
          canManagePayments: true,
        },
        isDeleted: false,
      });

      // Her iki çocuk + ilgisiz öğrenci için gözlem kayıtları
      for (const stu of [stuApproved, stuUnapproved, stuUnrelated]) {
        await setDoc(doc(db, 'daily_programs', `${stu}_2026-05-10`), {
          id: `${stu}_2026-05-10`,
          studentId: stu,
          programDate: '2026-05-10',
          tasks: [],
          draftTasks: [],
          isPublished: true,
          updatedAt: nowTs,
        });
        await setDoc(doc(db, 'student_books', `book_${stu}`), {
          id: `book_${stu}`,
          studentId: stu,
          resourceId: 'res_1',
          completionPercentage: 50,
          updatedAt: nowTs,
        });
        await setDoc(doc(db, 'monthly_goals', `goal_${stu}_2026-05`), {
          id: `goal_${stu}_2026-05`,
          studentId: stu,
          monthKey: '2026-05',
          updatedAt: nowTs,
        });
        await setDoc(doc(db, 'exam_results', `exam_${stu}`), {
          id: `exam_${stu}`,
          studentId: stu,
          examName: 'TYT Deneme',
          examDate: '2026-05-09',
          totalNet: 80,
          updatedAt: nowTs,
        });
        await setDoc(doc(db, 'exam_analyses', `analysis_${stu}`), {
          id: `analysis_${stu}`,
          examResultId: `exam_${stu}`,
          studentId: stu,
          errorItems: {},
          aiSummary: null,
          updatedAt: nowTs,
        });
        await setDoc(doc(db, 'study_sessions', `session_${stu}`), {
          id: `session_${stu}`,
          studentId: stu,
          toolType: 'pomodoro',
          durationSeconds: 1500,
          createdAt: nowTs,
        });
        await setDoc(doc(db, 'assessment_responses', `resp_${stu}`), {
          id: `resp_${stu}`,
          templateId: 'tpl_1',
          studentId: stu,
          completedAt: nowTs,
        });
        await setDoc(doc(db, 'turnstile_logs', `tlog_${stu}`), {
          id: `tlog_${stu}`,
          orgId: 'org-1',
          gateId: 'gate-1',
          userId: stu,
          direction: 'in',
          accessMethod: 'qr',
          isLate: false,
          occurredAt: nowTs,
          expiresAt: futureTs,
        });
        await setDoc(doc(db, 'event_registrations', `evt1_${stu}`), {
          id: `evt1_${stu}`,
          eventId: 'evt1',
          userId: stu,
          orgId: null,
          rsvpStatus: 'registered',
          ticketCode: 'EVT-TEST-0001',
          paidAmount: 0,
          registeredAt: nowTs,
        });
        await setDoc(doc(db, 'periodic_reports', `rep_shared_${stu}`), {
          id: `rep_shared_${stu}`,
          studentId: stu,
          coachId: coachUid,
          sentToParentAt: nowTs,
          createdAt: nowTs,
        });
        await setDoc(doc(db, 'periodic_reports', `rep_hidden_${stu}`), {
          id: `rep_hidden_${stu}`,
          studentId: stu,
          coachId: coachUid,
          sentToParentAt: null,
          createdAt: nowTs,
        });
      }

      // Koç Cüzdanı & Cari Defter (Veli için KESİN YASAK)
      await setDoc(doc(db, 'wallets', coachUid), {
        id: coachUid,
        ownerType: 'user',
        ownerUserId: coachUid,
        ownerOrgId: null,
        cashBalance: 5000,
        bonusBalance: 0,
        currency: 'TRY',
        updatedAt: nowTs,
      });
      await setDoc(doc(db, 'provider_client_ledgers', 'ledger-p3-01'), {
        id: 'ledger-p3-01',
        providerId: coachUid,
        studentId: stuApproved,
        amount: 2500,
        status: 'pending',
        isDeleted: false,
        updatedAt: nowTs,
      });

      // Velinin kendi bildirimi ve cihazı
      await setDoc(doc(db, 'notifications', 'notif-p3-own'), {
        id: 'notif-p3-own',
        userId: parentUid,
        orgId: null,
        notifType: 'periodic_report_shared',
        title: 'Rapor Hazır',
        message: 'Haftalık rapor paylaşıldı.',
        actionLink: '/veli/ogrenci-raporlari',
        isRead: false,
        createdAt: nowTs,
        expiresAt: futureTs,
      });
      await setDoc(doc(db, 'user_devices', 'dev-p3-own'), {
        id: 'dev-p3-own',
        userId: parentUid,
        fcmToken: 'web_token_p3_test',
        platform: 'web',
        deviceName: 'Chrome',
        isActive: true,
        updatedAt: nowTs,
      });
    });

    const parentDb = testEnv
      .authenticatedContext(parentUid, {
        email: 'parent.p3@test.local',
        email_verified: true,
      })
      .firestore();

    // SENARYO 1: KVKK Onaysız Çocuk → Tüm gözlem koleksiyonlarında DENY
    await assertFails(
      getDoc(doc(parentDb, 'daily_programs', `${stuUnapproved}_2026-05-10`))
    );
    await assertFails(
      getDoc(doc(parentDb, 'exam_results', `exam_${stuUnapproved}`))
    );
    await assertFails(
      getDoc(doc(parentDb, 'turnstile_logs', `tlog_${stuUnapproved}`))
    );
    await assertFails(
      getDoc(doc(parentDb, 'event_registrations', `evt1_${stuUnapproved}`))
    );
    await assertFails(
      getDoc(doc(parentDb, 'periodic_reports', `rep_shared_${stuUnapproved}`))
    );
    await assertFails(
      getDoc(doc(parentDb, 'assessment_responses', `resp_${stuUnapproved}`))
    );
    assertCondition(
      '[Emulator] Senaryo 1: KVKK onaysız çocuk için tüm gözlem koleksiyonları (program, deneme, turnike, etkinlik, rapor, PDR) REDDEDİLDİ',
      true
    );

    // SENARYO 2: KVKK Onaylı Çocuk → Salt Okunur Erişim ALLOW
    await assertSucceeds(
      getDoc(doc(parentDb, 'daily_programs', `${stuApproved}_2026-05-10`))
    );
    await assertSucceeds(
      getDoc(doc(parentDb, 'exam_results', `exam_${stuApproved}`))
    );
    await assertSucceeds(
      getDoc(doc(parentDb, 'turnstile_logs', `tlog_${stuApproved}`))
    );
    await assertSucceeds(
      getDoc(doc(parentDb, 'event_registrations', `evt1_${stuApproved}`))
    );
    await assertSucceeds(
      getDoc(doc(parentDb, 'periodic_reports', `rep_shared_${stuApproved}`))
    );
    await assertSucceeds(
      getDoc(doc(parentDb, 'assessment_responses', `resp_${stuApproved}`))
    );
    assertCondition(
      '[Emulator] Senaryo 2: KVKK onaylı çocuk için tüm gözlem koleksiyonları okuma izni DOĞRULANDI',
      true
    );

    // SENARYO 3: Paylaşılmamış Rapor + Koç Cüzdanı + Koç Cari + İlgisiz Öğrenci → KESİN DENY
    await assertFails(
      getDoc(doc(parentDb, 'periodic_reports', `rep_hidden_${stuApproved}`))
    );
    await assertFails(getDoc(doc(parentDb, 'wallets', coachUid)));
    await assertFails(
      getDoc(doc(parentDb, 'provider_client_ledgers', 'ledger-p3-01'))
    );
    await assertFails(
      getDoc(doc(parentDb, 'exam_results', `exam_${stuUnrelated}`))
    );
    assertCondition(
      '[Emulator] Senaryo 3: Paylaşılmamış rapor (sentToParentAt==null), koç cüzdanı, cari defter ve ilgisiz öğrenci REDDEDİLDİ',
      true
    );

    // SENARYO 4: %100 Salt-Okunur Yazma Kilidi (11 Koleksiyonun Tamamında Write DENY)
    const writeLocks = [
      updateDoc(doc(parentDb, 'daily_programs', `${stuApproved}_2026-05-10`), {
        studentNote: 'Veli müdahalesi',
      }),
      updateDoc(doc(parentDb, 'student_books', `book_${stuApproved}`), {
        completionPercentage: 100,
      }),
      updateDoc(doc(parentDb, 'monthly_goals', `goal_${stuApproved}_2026-05`), {
        coachNote: 'Veli müdahalesi',
      }),
      updateDoc(doc(parentDb, 'exam_results', `exam_${stuApproved}`), {
        totalNet: 120,
      }),
      updateDoc(doc(parentDb, 'exam_analyses', `analysis_${stuApproved}`), {
        aiSummary: 'Veli müdahalesi',
      }),
      setDoc(doc(parentDb, 'study_sessions', 'ss_parent_hack'), {
        id: 'ss_parent_hack',
        studentId: stuApproved,
        durationSeconds: 300,
      }),
      updateDoc(doc(parentDb, 'periodic_reports', `rep_shared_${stuApproved}`), {
        coachEvaluation: 'Veli müdahalesi',
      }),
      updateDoc(doc(parentDb, 'assessment_responses', `resp_${stuApproved}`), {
        coachEvaluation: 'Veli müdahalesi',
      }),
      setDoc(doc(parentDb, 'turnstile_logs', 'tlog_parent_hack'), {
        id: 'tlog_parent_hack',
        userId: stuApproved,
        direction: 'in',
        occurredAt: nowTs,
      }),
      updateDoc(doc(parentDb, 'event_registrations', `evt1_${stuApproved}`), {
        rsvpStatus: 'cancelled',
      }),
      updateDoc(doc(parentDb, 'family_links', `${parentUid}_${stuUnapproved}`), {
        kvkkConsent: { accepted: true, policyVersion: 'bypass' },
      }),
    ];

    for (const attempt of writeLocks) {
      await assertFails(attempt);
    }
    assertCondition(
      '[Emulator] Senaryo 4: Veli hesabının 11 gözlem ve bağlantı koleksiyonunun tamamında yazma/düzenleme girişimleri REDDEDİLDİ',
      true
    );

    // SENARYO 5: Velinin Kendi Bildirim & Cihaz Ayarları (Update ALLOW, Delete DENY)
    await assertSucceeds(
      updateDoc(doc(parentDb, 'notifications', 'notif-p3-own'), {
        isRead: true,
      })
    );
    await assertFails(deleteDoc(doc(parentDb, 'notifications', 'notif-p3-own')));
    await assertSucceeds(
      updateDoc(doc(parentDb, 'user_devices', 'dev-p3-own'), {
        userId: parentUid,
        fcmToken: 'web_token_p3_test',
        isActive: false,
      })
    );
    await assertFails(deleteDoc(doc(parentDb, 'user_devices', 'dev-p3-own')));
    assertCondition(
      '[Emulator] Senaryo 5: Veli kendi bildirimini okundu yapabildi, cihazını pasife alabildi; fiziksel deleteDoc REDDEDİLDİ',
      true
    );
  } finally {
    await testEnv.cleanup();
  }
}

async function main(): Promise<void> {
  console.log('==========================================================');
  console.log(' FAZ 3 KAPANIŞ KVKK & GÜVENLİK DUMAN TESTİ (PHASE 3 SMOKE)');
  console.log('==========================================================');

  await runStaticPhase3Tests();
  await runEmulatorPhase3SecurityTests();

  console.log('----------------------------------------------------------');
  for (const res of results) {
    console.log(` [PASS] ${res.name}`);
  }
  console.log('----------------------------------------------------------');
  console.log(
    `TOPLAM ${results.length}/${results.length} FAZ 3 DOĞRULAMA KONTROLÜ GEÇTİ.`
  );
  console.log('==========================================================');
}

main().catch((err: unknown) => {
  console.error('[FAZ 3 DUMAN TESTİ HATASI]', err);
  process.exit(1);
});
