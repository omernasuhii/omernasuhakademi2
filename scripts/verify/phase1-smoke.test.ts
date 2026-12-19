// FILE: scripts/verify/phase1-smoke.test.ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { BLUEPRINT_PAGES } from '../../src/lib/config/blueprint';
import { hasImplementedPage, PAGE_COMPONENT_REGISTRY } from '../../src/lib/config/page-registry';
import { assertNoSecretKeysInConfig } from '../../src/lib/services/system-settings.service';
import { evaluateAssessment } from '../../src/lib/utils/assessment-scoring';
import { buildPhase1CurriculumSeedData } from '../seed/phase1-curriculum.seed';
import { buildPhase1EcosystemSeedData } from '../seed/phase1-ecosystem.seed';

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

async function checkFirestoreEmulatorReachable(host: string, port: number): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 600);
    const res = await fetch(`http://${host}:${port}/`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const text = (await res.text()).trim();
    return text === 'Ok' || text.toLowerCase().includes('firestore');
  } catch {
    return false;
  }
}

const EXPECTED_PHASE1_LIVE_ROUTES = [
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

async function runStaticPhase1Tests(): Promise<void> {
  // 1. 12 Faz 1 Canlı Sayfa Kaydı ve Blueprint Eşlemesi
  const blueprintRouteSet = new Set(BLUEPRINT_PAGES.map((p) => p.routePath));
  const missingRegistry = EXPECTED_PHASE1_LIVE_ROUTES.filter((r) => !hasImplementedPage(r));
  const missingBlueprint = Object.keys(PAGE_COMPONENT_REGISTRY).filter((r) => !blueprintRouteSet.has(r));

  assertCondition(
    'PAGE_COMPONENT_REGISTRY 12 Faz 1 canlı rotasını içeriyor ve tümü BLUEPRINT_PAGES ile eşleşiyor',
    missingRegistry.length === 0 && missingBlueprint.length === 0,
    `Eksik kayıt: [${missingRegistry.join(', ')}], Blueprint dışı: [${missingBlueprint.join(', ')}]`
  );

  // 2. Dinamik Test Puanlama Motoru (VARK dominant_dimension & likert_sum)
  const ecoBundle = buildPhase1EcosystemSeedData();
  const varkTpl = ecoBundle.assessmentTemplates.find((t) => t.id === 'tpl_vark_learning_style');
  const anxietyTpl = ecoBundle.assessmentTemplates.find((t) => t.id === 'tpl_exam_anxiety_scale');

  assertCondition(
    'Faz 1 envanter seed içinde VARK ve Sınav Kaygısı şablonları mevcut',
    Boolean(varkTpl && anxietyTpl)
  );

  if (varkTpl) {
    const varkEval = evaluateAssessment(
      varkTpl as never,
      { q1: 'v', q2: 'v' },
      { studentName: 'Test Öğrenci', locale: 'tr' }
    );
    assertCondition(
      'evaluateAssessment VARK dominant_dimension hesaplaması baskın boyutu "V" olarak belirliyor',
      varkEval.dominantDimension === 'V' &&
        varkEval.matchedRule?.dimensionKey === 'V',
      `dominantDimension=${varkEval.dominantDimension}`
    );
  }

  if (anxietyTpl) {
    const anxietyEval = evaluateAssessment(
      anxietyTpl as never,
      { ax1: 5, ax2: 4, ax3: 1 }, // ax3 reverseScored: 5+1-1 = 5 => toplam 14 (Yüksek)
      { studentName: 'Test Öğrenci', locale: 'tr' }
    );
    assertCondition(
      'evaluateAssessment likert_sum ters puanlama (reverseScored) dahil doğru toplam (14) üretiyor',
      anxietyEval.totalScore === 14 && anxietyEval.matchedRule?.id === 'high',
      `totalScore=${anxietyEval.totalScore}, rule=${anxietyEval.matchedRule?.id}`
    );
  }

  // 3. Gizli Anahtar Reddetme Kalkanı (Secret Guard)
  let secretRejected = false;
  try {
    assertNoSecretKeysInConfig({
      merchant_salt: 'forbidden_val',
      nested: { apiKey: 'AIzaSyFakeKey123456789012345' },
    });
  } catch {
    secretRejected = true;
  }

  let safeAccepted = true;
  try {
    assertNoSecretKeysInConfig({
      platformName: 'Eğitim Ekosistemi',
      defaultCurrency: 'TRY',
      whatsappWebhookMode: 'server_env_only',
    });
  } catch {
    safeAccepted = false;
  }

  assertCondition(
    'assertNoSecretKeysInConfig gizli anahtarları reddediyor ve temiz sistem ayarını onaylıyor',
    secretRejected && safeAccepted
  );

  // 4. Phase 1 Master Seed Veri Bütünlüğü ve Sıfır Base64 / Sıfır Secret Kontrolü
  const currBundle = buildPhase1CurriculumSeedData();
  const serializedAll = JSON.stringify({ currBundle, ecoBundle });
  const hasBase64 = /data:image\/[a-z]+;base64,/i.test(serializedAll);
  const hasSecret = /(merchant_key|merchant_salt|auth_token|AIzaSy)/i.test(
    serializedAll
  );

  assertCondition(
    'Phase 1 Master Seed beklenen kayıt sayılarını üretiyor (5 seviye, 6 ders, 12 konu, 3 katalog, 3 kurum, 2 kupon) ve Base64/secret içermiyor',
    currBundle.levels.length === 5 &&
      currBundle.subjects.length === 6 &&
      currBundle.topics.length === 12 &&
      currBundle.taskTypes.length === 5 &&
      currBundle.calendarEvents.length === 4 &&
      currBundle.resourcesCatalog.length === 3 &&
      ecoBundle.organizations.length === 3 &&
      ecoBundle.coupons.length === 2 &&
      ecoBundle.users.length === 3 &&
      !hasBase64 &&
      !hasSecret
  );

  // 5. Statik Güvenlik Kuralları ve Storage/Index Kapsam Doğrulaması
  const firestoreRulesText = readFileSync(
    resolve(process.cwd(), 'firestore.rules'),
    'utf-8'
  );
  const storageRulesText = readFileSync(
    resolve(process.cwd(), 'storage.rules'),
    'utf-8'
  );
  const indexesJson = JSON.parse(
    readFileSync(resolve(process.cwd(), 'firestore.indexes.json'), 'utf-8')
  ) as { indexes: Array<{ collectionGroup: string }> };

  const indexedCollections = new Set(
    indexesJson.indexes.map((i) => i.collectionGroup)
  );

  assertCondition(
    'firestore.rules, storage.rules ve firestore.indexes.json Faz 1.7 medya/pazarlama/kupon/CRM/çöp kutusu kurallarını içeriyor',
    firestoreRulesText.includes('match /marketing_assets/{assetId}') &&
      firestoreRulesText.includes('match /coupons/{couponId}') &&
      firestoreRulesText.includes('match /crm_leads/{leadId}') &&
      storageRulesText.includes('match /media/general/{fileName}') &&
      storageRulesText.includes('match /media/marketing/{fileName}') &&
      indexedCollections.has('marketing_assets') &&
      indexedCollections.has('media_assets') &&
      indexedCollections.has('coupons') &&
      indexedCollections.has('crm_leads')
  );
}

async function runEmulatorPhase1SecurityTests(): Promise<void> {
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
      `[BİLGİ] Firestore Emulator (${emulatorHostRaw}) şu anda aktif değil. Canlı @firebase/rules-unit-testing senaryoları için "firebase emulators:start --only firestore" başlatın.`
    );
    return;
  }

  const rules = readFileSync(
    resolve(process.cwd(), 'firestore.rules'),
    'utf-8'
  );

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: 'demo-phase1-smoke-test',
    firestore: {
      host: host || '127.0.0.1',
      port,
      rules,
    },
  });

  try {
    await testEnv.clearFirestore();

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await setDoc(doc(adminDb, 'users', 'demo_user_01'), {
        uid: 'demo_user_01',
        email: 'demo@test.local',
        firstName: 'Demo',
        lastName: 'User',
        isDemo: true,
        demoExpiresAt: Timestamp.fromMillis(Date.now() + 72 * 3_600_000),
        isDeleted: false,
      });
      await setDoc(doc(adminDb, 'error_logs', 'err_01'), {
        id: 'err_01',
        userId: 'demo_user_01',
        source: 'client_ui',
        severity: 'error',
        errorMessage: 'Sample error',
        status: 'open',
        createdAt: Timestamp.now(),
        expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
      });
      await setDoc(doc(adminDb, 'audit_logs', 'aud_01'), {
        id: 'aud_01',
        performedBy: 'super_admin_01',
        actionType: 'create',
        targetCollection: 'users',
        targetDocId: 'demo_user_01',
        createdAt: Timestamp.now(),
      });
    });

    const studentDb = testEnv
      .authenticatedContext('demo_user_01', {
        email: 'demo@test.local',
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

    // Senaryo 1: media_assets & marketing_assets yazma ve delete koruması
    await assertFails(
      setDoc(doc(studentDb, 'marketing_assets', 'mkt_unauth'), {
        id: 'mkt_unauth',
        title: 'Yetkisiz Taslak',
        assetType: 'instagram_post',
      })
    );
    await assertSucceeds(
      setDoc(doc(superAdminDb, 'marketing_assets', 'mkt_ok'), {
        id: 'mkt_ok',
        title: 'Onaylı Taslak',
        assetType: 'instagram_post',
      })
    );
    await assertFails(deleteDoc(doc(superAdminDb, 'marketing_assets', 'mkt_ok')));
    assertCondition(
      '[Emulator] Senaryo 1: marketing_assets öğrenci yazması ve SuperAdmin deleteDoc reddedildi',
      true
    );

    // Senaryo 2: error_logs yalnızca SuperAdmin tarafından status alanıyla güncellenebilir
    await assertFails(
      updateDoc(doc(studentDb, 'error_logs', 'err_01'), { status: 'resolved' })
    );
    await assertFails(
      updateDoc(doc(superAdminDb, 'error_logs', 'err_01'), {
        errorMessage: 'Changed message',
      })
    );
    await assertSucceeds(
      updateDoc(doc(superAdminDb, 'error_logs', 'err_01'), { status: 'resolved' })
    );
    assertCondition(
      '[Emulator] Senaryo 2: error_logs yalnızca SuperAdmin tarafından status alanıyla güncellendi',
      true
    );

    // Senaryo 3: audit_logs değiştirilemez (updateDoc/deleteDoc yasak)
    await assertFails(
      updateDoc(doc(superAdminDb, 'audit_logs', 'aud_01'), {
        actionType: 'update',
      })
    );
    await assertFails(deleteDoc(doc(superAdminDb, 'audit_logs', 'aud_01')));
    assertCondition(
      '[Emulator] Senaryo 3: audit_logs immutability SuperAdmin için bile korundu',
      true
    );

    // Senaryo 4: crm_leads demo_conversion self-create kısıtlaması
    await assertFails(
      setDoc(doc(studentDb, 'crm_leads', 'lead_bad'), {
        id: 'lead_bad',
        sourceChannel: 'manual_import',
        convertedUserId: 'other_user',
        status: 'won',
        isDeleted: false,
        firstName: 'Hatalı',
        leadType: 'student_coaching',
      })
    );
    await assertSucceeds(
      setDoc(doc(studentDb, 'crm_leads', 'lead_ok'), {
        id: 'lead_ok',
        sourceChannel: 'demo_conversion',
        convertedUserId: 'demo_user_01',
        status: 'new',
        isDeleted: false,
        firstName: 'Demo',
        leadType: 'student_coaching',
      })
    );
    assertCondition(
      '[Emulator] Senaryo 4: crm_leads demo_conversion kendi adına oluşturmaya izin verdi; yetkisiz alanı reddetti',
      true
    );

    // Senaryo 5: users üzerinde isDemo / demoExpiresAt kendi kendine değiştirilemez
    await assertFails(
      updateDoc(doc(studentDb, 'users', 'demo_user_01'), { isDemo: false })
    );
    assertCondition(
      '[Emulator] Senaryo 5: users.isDemo istemci müdahalesine karşı korundu',
      true
    );
  } finally {
    await testEnv.cleanup();
  }
}

async function main(): Promise<void> {
  console.log('==========================================================');
  console.log(' FAZ 1 KAPANIŞ DUMAN TESTİ (PHASE 1 SMOKE TEST)');
  console.log('==========================================================');

  await runStaticPhase1Tests();
  await runEmulatorPhase1SecurityTests();

  console.log('----------------------------------------------------------');
  for (const res of results) {
    console.log(` [PASS] ${res.name}`);
  }
  console.log('----------------------------------------------------------');
  console.log(
    `TOPLAM ${results.length}/${results.length} FAZ 1 DOĞRULAMA KONTROLÜ GEÇTİ.`
  );
  console.log('==========================================================');
}

main().catch((err: unknown) => {
  console.error('[FAZ 1 DUMAN TESTİ HATASI]', err);
  process.exit(1);
});
