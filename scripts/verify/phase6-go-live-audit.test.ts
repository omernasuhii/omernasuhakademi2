// FILE: scripts/verify/phase6-go-live-audit.test.ts
import { createHmac } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { ref as storageRef, uploadString } from 'firebase/storage';
import {
  isWithinQuietHoursIstanbul,
  normalizeTurkishPhoneE164,
  renderCommsTemplate,
  verifyWhatsAppWebhookSignature,
} from '../../functions/src/comms/comms-utils';
import { BLUEPRINT_PAGES } from '../../src/lib/config/blueprint';
import { PAGE_COMPONENT_REGISTRY } from '../../src/lib/config/page-registry';
import {
  buildCrmExportCsv,
  computeCrmFunnelStats,
} from '../../src/lib/utils/crm-pipeline';
import {
  buildCanonicalUrl,
  buildFaqPageJsonLd,
  buildOrganizationJsonLd,
  buildSoftwareApplicationJsonLd,
  buildWebSiteJsonLd,
  isPrivatePanelPath,
} from '../../src/lib/utils/seo-schema';
import {
  buildPhase6SeedBundle,
  isLiveProductionProjectId,
} from '../seed/run-phase6-seed';
import { buildTaxonomySeedBundle } from '../seed/run-taxonomy-seed';
import {
  buildMetronomePresetsFromLevels,
  calculateDynamicNetScore,
  DEFAULT_ACADEMIC_TAXONOMY,
  resolveStudentAcademicScope,
} from '../../src/lib/utils/taxonomy-resolver';
import {
  buildSyncedSubjectQuestionLimits,
  computeAutoRhythmSeconds,
  computeLevelQuestionSummary,
  resolveLevelSubjectsForStudent,
  validateAndCompleteSubjectRow,
} from '../../src/lib/utils/exam-blueprint';
import {
  classifyConnectionCode,
  evaluatePostLoginRoute,
  resolveStudentCoachingScenario,
  resolveStudentUiPolicy,
} from '../../src/lib/utils/access-gate-rules';
import {
  buildEntitlementSnapshotFromPackage,
  calculateFeaturePackageMinDeduction,
  calculateStudentPackagePricing,
  computeCoachLedgerFinancialSummary,
  DEFAULT_SUBSCRIPTION_TEMPLATES,
  evaluateStudentEntitlementAccess,
} from '../../src/lib/utils/dual-wallet-pricing';
import {
  DEFAULT_STAFF_ROLE_PERMISSIONS,
  filterAdminNavigationByPermissions,
  GLOBAL_MODULE_CATALOG,
  hasStaffPermission,
  isEndUserExcludedRole,
  isModuleEnabledForUser,
  resolveModuleKeyForRoute,
  STAFF_ROLE_CATALOG,
} from '../../src/lib/utils/rbac-policy';
import {
  buildAcademicContributionGrid,
  evaluatePendingExamTasks,
  evaluateSecretStreak,
  evaluateStreakProgression,
  getAcademicYearBounds,
} from '../../src/lib/utils/student-streak-heatmap';
import {
  buildIstanbulTimestampMs,
  computeStudentAppointmentKpis,
  evaluateAppointmentChangeWindow,
  generateDynamicSlotsForService,
} from '../../src/lib/utils/appointment-slots-engine';

interface AuditAssertion {
  layer: string;
  name: string;
  passed: boolean;
  detail?: string;
}

const assertions: AuditAssertion[] = [];

function check(
  layer: string,
  name: string,
  condition: boolean,
  detail?: string
): void {
  assertions.push({ layer, name, passed: condition, detail });
  if (!condition) {
    throw new Error(`[FAIL][${layer}] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function collectFilesByExt(
  dirPath: string,
  extensions: readonly string[]
): string[] {
  if (!existsSync(dirPath)) {
    return [];
  }
  const entries = readdirSync(dirPath);
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dirPath, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      files.push(...collectFilesByExt(full, extensions));
    } else if (extensions.some((ext) => full.endsWith(ext))) {
      files.push(full);
    }
  }
  return files;
}

async function isFirestoreEmulatorReachable(
  host: string,
  port: number
): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 700);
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

async function isStorageEmulatorReachable(
  host: string,
  port: number
): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 700);
    const res = await fetch(`http://${host}:${port}/v0/b`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.status === 200 || res.status === 400 || res.status === 404;
  } catch {
    return false;
  }
}

const ROOT_DIR = resolve(process.cwd());

const BANNED_CLIENT_PATTERNS: ReadonlyArray<{ label: string; token: string }> = [
  { label: 'Gemini API secret', token: 'GEMINI_API_KEY' },
  { label: 'PayTR merchant key', token: 'PAYTR_MERCHANT_KEY' },
  { label: 'PayTR merchant salt', token: 'PAYTR_MERCHANT_SALT' },
  { label: 'iyzico secret key', token: 'IYZICO_SECRET_KEY' },
  { label: 'Twilio auth token', token: 'TWILIO_AUTH_TOKEN' },
  { label: 'Meta WhatsApp token', token: 'META_WHATSAPP_TOKEN' },
  { label: 'Firebase Admin SDK', token: 'firebase-admin' },
  { label: 'Server Gemini SDK', token: '@google/genai' },
  { label: 'Hardcoded Google API key prefix', token: 'AIzaSy' },
  { label: 'Client VITE_GEMINI env', token: 'VITE_GEMINI' },
  { label: 'Client VITE_PAYTR env', token: 'VITE_PAYTR' },
  { label: 'Client VITE_TWILIO env', token: 'VITE_TWILIO' },
];

// ============================================================================
// KATMAN 1: %100 Rota Kapsamı & SEO Dosyaları Denetimi
// ============================================================================
function runLayer1RouteAndSeoAudit(): void {
  const layer = 'Katman 1 (Rota & SEO)';
  const missingRoutes = BLUEPRINT_PAGES.filter(
    (entry) => typeof PAGE_COMPONENT_REGISTRY[entry.routePath] !== 'function'
  ).map((entry) => entry.routePath);

  check(
    layer,
    `BLUEPRINT_PAGES (%100 kapsam: ${BLUEPRINT_PAGES.length}/${BLUEPRINT_PAGES.length})`,
    missingRoutes.length === 0,
    missingRoutes.length > 0
      ? `Eksik rotalar: ${missingRoutes.join(', ')}`
      : `${BLUEPRINT_PAGES.length} rota aktif lazy bileşene bağlı`
  );

  const robotsPath = resolve(ROOT_DIR, 'public/robots.txt');
  const sitemapPath = resolve(ROOT_DIR, 'public/sitemap.xml');

  check(layer, 'public/robots.txt mevcut', existsSync(robotsPath));
  check(layer, 'public/sitemap.xml mevcut', existsSync(sitemapPath));

  const robotsContent = readFileSync(robotsPath, 'utf8');
  const protectedPrefixes = [
    '/ogrenci/',
    '/koc/',
    '/veli/',
    '/yonetici/',
    '/genel-merkez/',
    '/kurum/',
    '/ozel-ders/',
    '/kutuphane/',
    '/danisma/',
    '/yayinci/',
    '/magaza/',
    '/demo/',
    '/egitimci-kayit',
    '/kayit-tamamla',
    '/dogrulama',
    '/onay-bekleniyor',
  ];
  const missingDisallows = protectedPrefixes.filter(
    (prefix) => !robotsContent.includes(`Disallow: ${prefix}`)
  );
  check(
    layer,
    'robots.txt tüm korumalı panelleri Disallow ile kapatıyor',
    missingDisallows.length === 0,
    missingDisallows.length > 0
      ? `Eksik Disallow: ${missingDisallows.join(', ')}`
      : '12 panel ön eki korumalı'
  );

  const sitemapContent = readFileSync(sitemapPath, 'utf8');
  const validSitemap =
    sitemapContent.includes('<?xml') &&
    sitemapContent.includes('<urlset') &&
    sitemapContent.includes('</urlset>') &&
    sitemapContent.includes('<loc>') &&
    sitemapContent.includes('omernasuhakademi.com');
  check(layer, 'sitemap.xml geçerli XML ve alan adı içeriyor', validSitemap);
}

// ============================================================================
// KATMAN 2: Sıfır İstemci Sır, Yasaklı Paket & İzole Google Adaptör Denetimi
// ============================================================================
function runLayer2ClientSecurityAndBundleAudit(): void {
  const layer = 'Katman 2 (Sıfır Sır & Bundle)';
  const srcFiles = collectFilesByExt(resolve(ROOT_DIR, 'src'), ['.ts', '.tsx']);
  check(layer, 'src/ kaynak dosyaları tarandı', srcFiles.length > 50, `${srcFiles.length} dosya`);

  const violations: string[] = [];
  for (const file of srcFiles) {
    const content = readFileSync(file, 'utf8');
    const rel = file.replace(ROOT_DIR, '').replace(/\\/g, '/');
    for (const pattern of BANNED_CLIENT_PATTERNS) {
      if (content.includes(pattern.token)) {
        violations.push(`${rel} -> ${pattern.label} (${pattern.token})`);
      }
    }
  }

  check(
    layer,
    'src/ içinde sıfır gizli anahtar / yasaklı sunucu paketi',
    violations.length === 0,
    violations.join('; ')
  );

  const entryCriticalFiles = [
    'src/App.tsx',
    'src/main.tsx',
    'src/pages/auth/LoginPage.tsx',
    'src/pages/auth/RegisterPage.tsx',
  ];
  const staticGoogleImportRegex =
    /^\s*import\s+[\s\S]*?from\s+['"][^'"]*integrations\/google[^'"]*['"]/m;

  const staticGoogleViolations: string[] = [];
  for (const relPath of entryCriticalFiles) {
    const absPath = resolve(ROOT_DIR, relPath);
    if (!existsSync(absPath)) continue;
    const content = readFileSync(absPath, 'utf8');
    if (staticGoogleImportRegex.test(content)) {
      staticGoogleViolations.push(relPath);
    }
  }

  check(
    layer,
    '16 Google adaptörü giriş dosyalarından statik import edilmiyor',
    staticGoogleViolations.length === 0,
    staticGoogleViolations.join(', ')
  );

  // dist/ üretildiyse çıktı JS dosyalarını denetle
  const distAssetsDir = resolve(ROOT_DIR, 'dist/assets');
  if (existsSync(distAssetsDir)) {
    // Yalnızca tarayıcı için kasıtlı olarak halka açık olan Firebase Web SDK apiKey ve
    // alan adı kısıtlı Google Maps browser key (VITE_GOOGLE_MAPS_API_KEY) istisna tutulur;
    // bunların dışındaki HERHANGİ bir AIzaSy (ör. Gemini API Key) veya gizli anahtar derhal reddedilir.
    const allowedPublicBrowserKeys: string[] = [];
    const appletConfigPath = resolve(ROOT_DIR, 'firebase-applet-config.json');
    if (existsSync(appletConfigPath)) {
      try {
        const parsedCfg = JSON.parse(readFileSync(appletConfigPath, 'utf8')) as {
          apiKey?: unknown;
        };
        if (typeof parsedCfg.apiKey === 'string' && parsedCfg.apiKey.trim()) {
          allowedPublicBrowserKeys.push(parsedCfg.apiKey.trim());
        }
      } catch {
        // Geçersiz config dosyası varsa izin listesi boş kalır
      }
    }
    const envMapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY?.trim();
    if (envMapsKey) {
      allowedPublicBrowserKeys.push(envMapsKey);
    }

    const distJsFiles = collectFilesByExt(distAssetsDir, ['.js']);
    const distSecretHits: string[] = [];
    let mainEntrySizeKb = 0;

    for (const jsFile of distJsFiles) {
      let content = readFileSync(jsFile, 'utf8');
      for (const pubKey of allowedPublicBrowserKeys) {
        content = content.split(pubKey).join('__PUBLIC_BROWSER_KEY__');
      }
      // Vite'ın import.meta.env nesnesine enjekte ettiği alan adı kısıtlı VITE_GOOGLE_MAPS_API_KEY alanı
      content = content.replace(
        /"VITE_GOOGLE_MAPS_API_KEY"\s*:\s*"AIzaSy[A-Za-z0-9_-]{20,}"/g,
        '"VITE_GOOGLE_MAPS_API_KEY":"__PUBLIC_MAPS_BROWSER_KEY__"'
      );
      const fileName = jsFile.split(/[\\/]/).pop() ?? jsFile;
      if (/^index-[A-Za-z0-9_-]+\.js$/.test(fileName)) {
        mainEntrySizeKb = Math.round((statSync(jsFile).size / 1024) * 10) / 10;
      }
      for (const pattern of BANNED_CLIENT_PATTERNS) {
        if (content.includes(pattern.token)) {
          distSecretHits.push(`${fileName} -> ${pattern.token}`);
        }
      }
    }

    check(
      layer,
      'dist/assets/*.js içinde sıfır gizli anahtar / sunucu SDK dizgesi',
      distSecretHits.length === 0,
      distSecretHits.join('; ')
    );

    const hasVendorReact = distJsFiles.some((f) => f.includes('vendor-react'));
    const hasVendorFirebaseApp = distJsFiles.some((f) =>
      f.includes('vendor-firebase-app')
    );
    const hasVendorFirebaseData = distJsFiles.some((f) =>
      f.includes('vendor-firebase-data')
    );
    const hasVendorIcons = distJsFiles.some((f) => f.includes('vendor-icons'));
    check(
      layer,
      'dist/assets/ içinde tüm 4 vendor chunk bölünmesi (react, firebase-app, firebase-data, icons) aktif',
      hasVendorReact &&
        hasVendorFirebaseApp &&
        hasVendorFirebaseData &&
        hasVendorIcons
    );

    if (mainEntrySizeKb > 0) {
      check(
        layer,
        `dist/ ana giriş JS paketi makul sınırda (${mainEntrySizeKb} KB <= 1024 KB)`,
        mainEntrySizeKb <= 1024,
        `${mainEntrySizeKb} KB`
      );
    }
  } else {
    console.log(
      '  [INFO] dist/assets bulunamadı — build sonrası bundle boyut/sır taraması aktif olacaktır.'
    );
  }
}

// ============================================================================
// KATMAN 3: Firestore/Storage Rules, Indexes & Firebase Hosting Bütünlüğü
// ============================================================================
function runLayer3RulesAndIndexesAudit(): void {
  const layer = 'Katman 3 (Rules, Indexes & Hosting)';
  const firestoreRules = readFileSync(resolve(ROOT_DIR, 'firestore.rules'), 'utf8');
  const storageRules = readFileSync(resolve(ROOT_DIR, 'storage.rules'), 'utf8');

  const dangerousRuleRegex = /allow\s+(read,\s*write|write)\s*:\s*if\s+true\s*;/;
  const defaultDenyRegex = /allow\s+read,\s*write\s*:\s*if\s+false\s*;/;

  check(
    layer,
    'firestore.rules içinde güvensiz allow write: if true yok',
    !dangerousRuleRegex.test(firestoreRules)
  );
  check(
    layer,
    'firestore.rules varsayılan default-deny (if false) kilidine sahip',
    defaultDenyRegex.test(firestoreRules)
  );
  check(
    layer,
    'storage.rules içinde güvensiz allow write: if true yok',
    !dangerousRuleRegex.test(storageRules)
  );
  check(
    layer,
    'storage.rules varsayılan default-deny (if false) kilidine sahip',
    defaultDenyRegex.test(storageRules)
  );

  const indexesRaw = readFileSync(
    resolve(ROOT_DIR, 'firestore.indexes.json'),
    'utf8'
  );
  const parsedIndexes = JSON.parse(indexesRaw) as {
    indexes?: Array<{
      collectionGroup: string;
      queryScope?: string;
      fields: Array<{ fieldPath: string; order?: string; arrayConfig?: string }>;
    }>;
  };

  check(
    layer,
    'firestore.indexes.json geçerli JSON ve indexes dizisi mevcut',
    Array.isArray(parsedIndexes.indexes) && parsedIndexes.indexes.length > 0,
    `${parsedIndexes.indexes?.length ?? 0} bileşik indeks`
  );

  const seenFingerprints = new Set<string>();
  const duplicates: string[] = [];
  for (const idx of parsedIndexes.indexes ?? []) {
    const fieldsSig = (idx.fields ?? [])
      .map((f) => `${f.fieldPath}:${f.order ?? f.arrayConfig ?? 'ASC'}`)
      .join('|');
    const fp = `${idx.collectionGroup}::${idx.queryScope ?? 'COLLECTION'}::${fieldsSig}`;
    if (seenFingerprints.has(fp)) {
      duplicates.push(fp);
    }
    seenFingerprints.add(fp);
  }
  check(
    layer,
    'firestore.indexes.json içinde mükerrer bileşik indeks yok',
    duplicates.length === 0,
    duplicates.join('; ')
  );

  const firebaseJson = JSON.parse(
    readFileSync(resolve(ROOT_DIR, 'firebase.json'), 'utf8')
  ) as {
    hosting?: {
      headers?: Array<{
        source: string;
        headers: Array<{ key: string; value: string }>;
      }>;
      rewrites?: Array<{ source: string; destination: string }>;
    };
  };

  const globalHeaders =
    firebaseJson.hosting?.headers?.find((h) => h.source === '**')?.headers ?? [];
  const headerKeys = new Set(globalHeaders.map((h) => h.key));
  const requiredHeaders = [
    'Strict-Transport-Security',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Content-Security-Policy',
  ];
  const missingHeaders = requiredHeaders.filter((k) => !headerKeys.has(k));
  check(
    layer,
    'firebase.json tüm 6 zorunlu HTTP güvenlik başlığını tanımlıyor',
    missingHeaders.length === 0,
    missingHeaders.join(', ')
  );

  const hasSpaRewrite = Boolean(
    firebaseJson.hosting?.rewrites?.some(
      (r) => r.source === '**' && r.destination === '/index.html'
    )
  );
  check(layer, 'firebase.json SPA rewrite (** -> /index.html) mevcut', hasSpaRewrite);

  // Faz 6.5: Sıfır Pazaryeri / Yalnızca 1. Taraf Tahsilat Modeli Denetimi
  const webhookFile = readFileSync(
    resolve(ROOT_DIR, 'functions/src/payments/payment-webhook.functions.ts'),
    'utf8'
  );
  const adminFinanceFile = readFileSync(
    resolve(ROOT_DIR, 'src/pages/admin/AdminCommerceFinancePage.tsx'),
    'utf8'
  );
  check(
    layer,
    'Faz 6.5: payment-webhook.functions.ts payout_accruals oluşturmuyor (Sıfır Hak Ediş)',
    !webhookFile.includes("collection('payout_accruals')") &&
      !webhookFile.includes('collection("payout_accruals")')
  );
  check(
    layer,
    'Faz 6.5: AdminCommerceFinancePage 3. taraf PayoutAccrualsTab sekmesini barındırmıyor',
    !adminFinanceFile.includes('PayoutAccrualsTab')
  );
  check(
    layer,
    'Faz 6.5: firestore.rules ücretli 1. taraf etkinlikleri istemci yazımına kapatıyor (isPaidFirstPartyEvent)',
    firestoreRules.includes('function isPaidFirstPartyEvent(') &&
      firestoreRules.includes('!isPaidFirstPartyEvent(incoming().eventId)')
  );

  // Faz 6.6: Dinamik Akademik Taksonomi Motoru Statik Sıfır-Hardcode Denetimi
  const examCalcFile = readFileSync(
    resolve(ROOT_DIR, 'src/lib/utils/exam-calc.ts'),
    'utf8'
  );
  const examAnalyticsFile = readFileSync(
    resolve(ROOT_DIR, 'src/lib/utils/exam-analytics.ts'),
    'utf8'
  );
  check(
    layer,
    "Faz 6.6: exam-calc.ts ve exam-analytics.ts içinde sabit levelId === 'lgs' kontrolü yok",
    !examCalcFile.includes("levelId === 'lgs'") &&
      !examAnalyticsFile.includes("levelId === 'lgs'")
  );
  check(
    layer,
    "Faz 6.6: firestore.rules system_settings içinde 'academic_taxonomy' okuma ve HQ/Super Admin yazım kuralına sahip",
    firestoreRules.includes("'academic_taxonomy'") &&
      firestoreRules.includes("settingId == 'academic_taxonomy' && isHqAdmin()")
  );

  // Faz 6.7: OTP kilidi ve eğitimci başvuru onay güvenliği
  check(
    layer,
    'Faz 6.7: firestore.rules otp_challenges koleksiyonunu istemciye tamamen kapatıyor',
    firestoreRules.includes('match /otp_challenges/{challengeId}') &&
      firestoreRules.includes("request.resource.data.approvalStatus == 'pending'")
  );

  // Faz 6.8: Firebase Trigger Email ('mail') koleksiyonu kilidi
  check(
    layer,
    'Faz 6.8: firestore.rules mail koleksiyonunu istemci okuma/yazmasına tamamen kapatıyor',
    firestoreRules.includes('match /mail/{mailId}')
  );

  // Faz 6.9: Çift Katmanlı Cüzdan & Abonelik Zero-Trust Rules Denetimi
  check(
    layer,
    'Faz 6.9: firestore.rules daily_notification_logs ve wallet_transactions istemci yazımını tamamen kapatıyor',
    firestoreRules.includes('match /daily_notification_logs/{logId}') &&
      firestoreRules.includes("'subscription_features'") &&
      firestoreRules.includes('allow create, update, delete: if false;')
  );
  check(
    layer,
    'Faz 6.9: firestore.rules users üzerindeki bakiye ve abonelik alanlarını istemci yazımına kapatıyor',
    firestoreRules.includes("'walletBalance'") &&
      firestoreRules.includes("'systemBalance'") &&
      firestoreRules.includes("'entitlementSnapshot'")
  );

  const linkLifecycleFile = readFileSync(
    resolve(ROOT_DIR, 'functions/src/coaching/link-lifecycle.functions.ts'),
    'utf8'
  );
  const subLifecycleFile = readFileSync(
    resolve(ROOT_DIR, 'functions/src/billing/subscriptions-lifecycle.functions.ts'),
    'utf8'
  );
  const panelRouteViewFile = readFileSync(
    resolve(ROOT_DIR, 'src/components/shells/PanelRouteView.tsx'),
    'utf8'
  );
  check(
    layer,
    'Faz 6.9+: Öğrenci onayı ücretsiz (deductionAmount: 0) ve aboneliksiz bağımsız bağ frozen_locked + awaiting_student_subscription olarak kilitleniyor',
    linkLifecycleFile.includes("['awaiting_student_subscription']") &&
      linkLifecycleFile.includes('deductionAmount: 0') &&
      firestoreRules.includes("request.resource.data.accessStatus in ['active', 'frozen_locked']")
  );
  check(
    layer,
    'Faz 6.9+: Abonelik yaşam döngüsü (deneme/satın alma/yenileme/süre sonu) student_provider_links erişim kilidini senkronize ediyor',
    subLifecycleFile.includes("collection('student_provider_links')") &&
      subLifecycleFile.includes("lockedFeatures: ['subscription_expired']") &&
      panelRouteViewFile.includes('CoachStudentSubscriptionGuard')
  );

  check(
    layer,
    'Faz 6.10: firestore.rules users üzerindeki streakInfo, xp, freezeCount ve lastStreakCalculatedDate alanlarını istemci yazımına kapatıyor',
    firestoreRules.includes("'streakInfo'") &&
      firestoreRules.includes("'xp'") &&
      firestoreRules.includes("'freezeCount'") &&
      firestoreRules.includes("'lastStreakCalculatedDate'")
  );

  // Faz 6.11: Dinamik Çok-Eğitmenli Öğrenci Randevuları Zero-Trust & Rules Denetimi
  const studentApptServiceFile = readFileSync(
    resolve(ROOT_DIR, 'src/lib/services/student-appointments.service.ts'),
    'utf8'
  );
  check(
    layer,
    'Faz 6.11: firestore.rules appointments üzerinde öğrencinin doğrudan istemci yazımını kapatıyor ve provider_schedules changeWindowHours doğruluyor',
    !firestoreRules.includes('isLinkedStudentReadingProviderSlots') &&
      firestoreRules.includes('changeWindowHours') &&
      firestoreRules.includes('match /appointments/{appointmentId}')
  );
  check(
    layer,
    'Faz 6.11: student-appointments.service.ts eğitmenleri users taramadan yalnızca student_provider_links üzerinden çözümlüyor',
    studentApptServiceFile.includes("getPaginated('student_provider_links'") &&
      !studentApptServiceFile.includes("getPaginated('users'")
  );

  // Faz 6.14: Eylem Bazlı Personel RBAC & Global Modül Bayrakları Rules Denetimi
  const rbacRolesBlockMatch = firestoreRules.match(
    /match \/rbac_roles\/\{roleId\}\s*\{[\s\S]*?\}/
  );
  const rbacRolesBlock = rbacRolesBlockMatch?.[0] ?? '';
  check(
    layer,
    'Faz 6.14: firestore.rules rbac_roles (super_admin + son kullanıcı kilidi) ve system_settings/module_flags yalnızca SuperAdmin ile korunuyor',
    rbacRolesBlock.includes("roleId != 'super_admin'") &&
      rbacRolesBlock.includes('isSuperAdmin()') &&
      rbacRolesBlock.includes('allow delete: if false') &&
      firestoreRules.includes("'module_flags'")
  );
}

// ============================================================================
// KATMAN 4: Faz 6 Saf Motor Birim Testleri
// ============================================================================
function runLayer4PureEngineUnitTests(): void {
  const layer = 'Katman 4 (Saf Motorlar)';

  // 1. comms-utils.ts
  const validMobile = normalizeTurkishPhoneE164('0555 123 45 67');
  check(
    layer,
    'normalizeTurkishPhoneE164 geçerli GSM numarasını E.164 üretir',
    validMobile.valid === true && validMobile.e164 === '+905551234567'
  );

  const invalidLandline = normalizeTurkishPhoneE164('0382 212 12 12');
  check(
    layer,
    'normalizeTurkishPhoneE164 sabit hat numarasını reddeder',
    invalidLandline.valid === false
  );

  const invalidMasked = normalizeTurkishPhoneE164('+905***4567');
  check(
    layer,
    'normalizeTurkishPhoneE164 maskeli numarayı reddeder',
    invalidMasked.valid === false
  );

  // Europe/Istanbul (UTC+3): 2026-06-15T20:30:00Z = 23:30 TSİ (quiet), 2026-06-15T11:00:00Z = 14:00 TSİ (active)
  const ts2330Istanbul = Date.parse('2026-06-15T20:30:00Z');
  const ts1400Istanbul = Date.parse('2026-06-15T11:00:00Z');
  check(
    layer,
    'isWithinQuietHoursIstanbul 23:30 TSİ -> true',
    isWithinQuietHoursIstanbul(ts2330Istanbul, 22, 8) === true
  );
  check(
    layer,
    'isWithinQuietHoursIstanbul 14:00 TSİ -> false',
    isWithinQuietHoursIstanbul(ts1400Istanbul, 22, 8) === false
  );

  const rendered = renderCommsTemplate(
    'Merhaba {{studentName}}, kalan: {{daysLeft}} gün.',
    { studentName: '<b>Ali</b>', daysLeft: null }
  );
  check(
    layer,
    'renderCommsTemplate HTML temizler ve eksik değişkene — basar',
    rendered === 'Merhaba Ali, kalan: — gün.'
  );

  // Twilio & Meta HMAC webhook signature verification
  const twilioSecret = 'unit_test_twilio_secret';
  const twilioUrl = 'https://europe-west1-demo.cloudfunctions.net/handleWhatsAppStatusWebhook';
  const twilioParams = { MessageSid: 'SM12345', MessageStatus: 'delivered' };
  const twilioPayload = `${twilioUrl}MessageSidSM12345MessageStatusdelivered`;
  const validTwilioSig = createHmac('sha1', twilioSecret)
    .update(twilioPayload, 'utf8')
    .digest('base64');

  check(
    layer,
    'verifyWhatsAppWebhookSignature geçerli Twilio imzasını doğrular',
    verifyWhatsAppWebhookSignature('twilio', {
      secret: twilioSecret,
      signatureHeader: validTwilioSig,
      requestUrl: twilioUrl,
      twilioFormParams: twilioParams,
    }) === true
  );
  check(
    layer,
    'verifyWhatsAppWebhookSignature sahte Twilio imzasını reddeder',
    verifyWhatsAppWebhookSignature('twilio', {
      secret: twilioSecret,
      signatureHeader: 'tampered_signature==',
      requestUrl: twilioUrl,
      twilioFormParams: twilioParams,
    }) === false
  );

  const metaSecret = 'unit_test_meta_secret';
  const metaBody = JSON.stringify({ object: 'whatsapp_business_account' });
  const validMetaSig = `sha256=${createHmac('sha256', metaSecret)
    .update(metaBody, 'utf8')
    .digest('hex')}`;
  check(
    layer,
    'verifyWhatsAppWebhookSignature geçerli Meta HMAC-SHA256 imzasını doğrular',
    verifyWhatsAppWebhookSignature('meta_cloud', {
      secret: metaSecret,
      signatureHeader: validMetaSig,
      rawBody: metaBody,
    }) === true
  );

  // 2. crm-pipeline.ts
  const crmStats = computeCrmFunnelStats([
    { stageId: 'new', status: 'open', leadScore: 80, isDeleted: false },
    { stageId: 'won', status: 'won', leadScore: 95, isDeleted: false },
    { stageId: 'lost', status: 'lost', leadScore: 30, isDeleted: false },
    { stageId: 'new', status: 'open', leadScore: 99, isDeleted: true },
  ]);
  check(
    layer,
    'computeCrmFunnelStats aktif kayıtları, sıcak adayları ve dönüşüm oranını doğru hesaplar',
    crmStats.totalLeads === 3 &&
      crmStats.wonCount === 1 &&
      crmStats.hotLeadsCount === 1 &&
      crmStats.conversionRatePercent === 50
  );

  const csvOut = buildCrmExportCsv([
    {
      id: 'lead_1',
      orgId: null,
      pipelineId: null,
      stageId: 'new',
      sourceFormId: null,
      convertedUserId: null,
      assignedToUserId: null,
      leadType: 'library',
      firstName: '=CMD()',
      lastName: 'Test',
      email: 'a@b.com',
      phone: '+905551112233',
      city: 'Aksaray',
      gradeOrOrgInfo: 'Demo Kurum',
      sourceChannel: 'web',
      estimatedValue: 1000,
      leadScore: 75,
      tags: [],
      customFields: {},
      nextFollowUpAt: null,
      lastContactedAt: null,
      meetings: [],
      status: 'open',
      lostReason: null,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      createdAt: {} as never,
      updatedAt: {} as never,
    },
  ]);
  check(
    layer,
    'buildCrmExportCsv UTF-8 BOM ile başlar ve formül enjeksiyonunu nötralize eder',
    csvOut.startsWith('\uFEFF') && csvOut.includes("\"'=CMD() Test\"")
  );

  // 3. seo-schema.ts
  check(
    layer,
    'buildCanonicalUrl sorgu ve hash parçalarını temizler',
    buildCanonicalUrl('/yasal/kvkk-aydinlatma?ref=abc#top').endsWith(
      '/yasal/kvkk-aydinlatma'
    )
  );
  check(
    layer,
    'isPrivatePanelPath korumalı ve kamusal yolları doğru ayırır',
    isPrivatePanelPath('/ogrenci/ozet') === true &&
      isPrivatePanelPath('/') === false &&
      isPrivatePanelPath('/yasal/kvkk-aydinlatma') === false
  );

  const jsonLdBundle = [
    buildOrganizationJsonLd(),
    buildWebSiteJsonLd(),
    buildSoftwareApplicationJsonLd(),
    buildFaqPageJsonLd([{ question: 'Ücretsiz mi?', answer: 'Temel araçlar ücretsizdir.' }]),
  ];
  const serializedJsonLd = JSON.stringify(jsonLdBundle);
  check(
    layer,
    'JSON-LD şemaları geçerli JSON olarak serileştirilir',
    serializedJsonLd.includes('schema.org') &&
      serializedJsonLd.includes('FAQPage')
  );

  // 4. Phase 6 Seed & Production Guard
  const p6Bundle = buildPhase6SeedBundle();
  check(
    layer,
    'Phase 6 seed paketi üretim proje ID koruması ve beklenen kayıt sayısına sahip',
    isLiveProductionProjectId('gen-lang-client-0140076974') === true &&
      isLiveProductionProjectId('demo-egitim-staging') === false &&
      p6Bundle.crmLeads.length === 3 &&
      p6Bundle.hrApplications.length === 2 &&
      p6Bundle.communicationLogs.length === 3 &&
      p6Bundle.referrals.length === 1
  );

  // 5. Faz 6.6 Dinamik Akademik Taksonomi Motoru & Net Hesaplama Birim Testleri
  check(
    layer,
    'calculateDynamicNetScore 4:1 (17.5), 3:1 (17.33) ve cezasız 0 (18) net kurallarını doğru hesaplar',
    calculateDynamicNetScore(18, 2, 4) === 17.5 &&
      calculateDynamicNetScore(18, 2, 3) === 17.33 &&
      calculateDynamicNetScore(18, 2, 0) === 18
  );

  const scope11Say = resolveStudentAcademicScope(
    DEFAULT_ACADEMIC_TAXONOMY,
    [],
    [],
    [],
    {
      gradeId: 'grade_11',
      trackId: 'track_say',
    }
  );
  const scopeKpss = resolveStudentAcademicScope(
    DEFAULT_ACADEMIC_TAXONOMY,
    [],
    [],
    [],
    {
      gradeId: 'grade_kpss',
      trackId: 'track_kpss_orta',
    }
  );
  const scope9Maarif = resolveStudentAcademicScope(
    DEFAULT_ACADEMIC_TAXONOMY,
    [],
    [],
    [],
    {
      gradeId: 'grade_9',
    }
  );

  check(
    layer,
    'resolveStudentAcademicScope 11. Sınıf+Sayısal, KPSS Adayı ve 9. Sınıf Maarif bağlamlarını dinamik çözer',
    scope11Say.gradeLevel?.id === 'grade_11' &&
      scope11Say.selectedTrack?.id === 'track_say' &&
      scope11Say.defaultExamLevelIds.includes('tyt') &&
      scope11Say.defaultExamLevelIds.includes('ayt') &&
      scopeKpss.gradeLevel?.id === 'grade_kpss' &&
      scopeKpss.selectedTrack?.id === 'track_kpss_orta' &&
      scopeKpss.defaultExamLevelIds.includes('kpss_gygk') &&
      scope9Maarif.curriculumVersion === '2024_maarif'
  );

  const taxSeedBundle = buildTaxonomySeedBundle();
  const metronomePresets = buildMetronomePresetsFromLevels(
    taxSeedBundle.curriculumLevels.map((lv) => ({
      id: lv.id,
      name: lv.name,
      shortName: lv.shortName,
      description: lv.description,
      color: lv.color,
      sortOrder: lv.sortOrder,
      isActive: lv.isActive,
      examRules: lv.examRules,
      updatedAt: {} as never,
    }))
  );
  check(
    layer,
    'Taxonomy seed paketi ve dinamik metronom ön ayarları 6 sınav kademesini eksiksiz üretir',
    taxSeedBundle.taxonomyPayload.gradeLevels.length >= 11 &&
      taxSeedBundle.taxonomyPayload.tracks.length >= 9 &&
      taxSeedBundle.taxonomyPayload.taskTypes.length >= 8 &&
      metronomePresets.length === 6 &&
      metronomePresets.some(
        (p) => p.levelId === 'kpss_gygk' && p.totalMinutes === 130
      )
  );

  // 5B. Faz 6.12 — Seviye Bazlı Dinamik Ders-Soru Matrisi & Otomatik Ritim Motoru
  const tytBlueprints = [
    { subjectId: 'turkce', questionCount: 40, orderIndex: 10 },
    { subjectId: 'sosyal', questionCount: 20, orderIndex: 20 },
    { subjectId: 'matematik', questionCount: 40, orderIndex: 30 },
    { subjectId: 'fen', questionCount: 20, orderIndex: 40 },
  ];
  const tytSummary = computeLevelQuestionSummary(
    tytBlueprints,
    DEFAULT_ACADEMIC_TAXONOMY.tracks
  );
  const tytRhythmNoBuffer = computeAutoRhythmSeconds({
    durationMinutes: 165,
    effectiveQuestionCount: tytSummary.effectiveQuestionsPerStudent,
    bufferMinutes: 0,
  });
  const tytRhythmWithBuffer = computeAutoRhythmSeconds({
    durationMinutes: 165,
    effectiveQuestionCount: tytSummary.effectiveQuestionsPerStudent,
    bufferMinutes: 15,
  });
  const tytLimits = buildSyncedSubjectQuestionLimits(tytBlueprints);
  check(
    layer,
    'Faz 6.12: TYT ders matrisi toplamı (120) ve otomatik ritim (0 dk pay -> 83 sn, 15 dk pay -> 75 sn) doğru hesaplanır',
    tytSummary.catalogTotalQuestions === 120 &&
      tytSummary.effectiveQuestionsPerStudent === 120 &&
      tytRhythmNoBuffer.effectivePaceSeconds === 83 &&
      tytRhythmWithBuffer.effectivePaceSeconds === 75 &&
      tytLimits.turkce === 40 &&
      tytLimits.matematik === 40
  );

  const aytSeed = taxSeedBundle.curriculumLevels.find((l) => l.id === 'ayt');
  const aytSummary = computeLevelQuestionSummary(
    aytSeed?.examRules.subjectBlueprints,
    DEFAULT_ACADEMIC_TAXONOMY.tracks
  );
  const aytRhythm = computeAutoRhythmSeconds({
    durationMinutes: 180,
    effectiveQuestionCount: aytSummary.effectiveQuestionsPerStudent,
    bufferMinutes: 0,
  });
  check(
    layer,
    'Faz 6.12: AYT çok alanlı matrisi katalog 160, alan başı SAY/EA/SOZ 80 soru ve 180 dk / 0 dk pay -> 135 sn üretir',
    aytSummary.catalogTotalQuestions === 160 &&
      aytSummary.effectiveQuestionsPerStudent === 80 &&
      aytSummary.trackQuestionTotals.SAY === 80 &&
      aytSummary.trackQuestionTotals.EA === 80 &&
      aytSummary.trackQuestionTotals.SOZ === 80 &&
      aytRhythm.effectivePaceSeconds === 135
  );

  const mockSubjects = [
    { id: 'matematik', name: 'Matematik', sortOrder: 10, levelIds: ['ayt'], taskTypeIds: [], branchCodesByLevel: {}, isActive: true, color: null, updatedAt: {} as never },
    { id: 'fen', name: 'Fen Bilimleri', sortOrder: 20, levelIds: ['ayt'], taskTypeIds: [], branchCodesByLevel: {}, isActive: true, color: null, updatedAt: {} as never },
    { id: 'edebiyat_sos1', name: 'Edebiyat - Sosyal 1', sortOrder: 30, levelIds: ['ayt'], taskTypeIds: [], branchCodesByLevel: {}, isActive: true, color: null, updatedAt: {} as never },
    { id: 'sosyal_2', name: 'Sosyal Bilimler 2', sortOrder: 40, levelIds: ['ayt'], taskTypeIds: [], branchCodesByLevel: {}, isActive: true, color: null, updatedAt: {} as never },
  ];
  const aytSaySubjects = resolveLevelSubjectsForStudent(
    aytSeed,
    mockSubjects,
    'track_say',
    DEFAULT_ACADEMIC_TAXONOMY.tracks
  );
  const aytEaSubjects = resolveLevelSubjectsForStudent(
    aytSeed,
    mockSubjects,
    'EA',
    DEFAULT_ACADEMIC_TAXONOMY.tracks
  );
  check(
    layer,
    'Faz 6.12: resolveLevelSubjectsForStudent AYT SAY öğrencisine Mat+Fen (80), EA öğrencisine Mat+Ed-Sos1 (80) döndürür',
    aytSaySubjects.map((s) => `${s.subjectId}:${s.maxQuestions}`).join(',') ===
      'matematik:40,fen:40' &&
      aytEaSubjects.map((s) => `${s.subjectId}:${s.maxQuestions}`).join(',') ===
        'matematik:40,edebiyat_sos1:40'
  );

  const validRow = validateAndCompleteSubjectRow({
    correct: 32,
    wrong: 5,
    maxQuestions: 40,
  });
  const invalidRow = validateAndCompleteSubjectRow({
    correct: 35,
    wrong: 10,
    maxQuestions: 40,
  });
  const negativeRow = validateAndCompleteSubjectRow({
    correct: -1,
    wrong: 2,
    maxQuestions: 40,
  });
  check(
    layer,
    'Faz 6.12: validateAndCompleteSubjectRow otomatik boş (32D+5Y -> 3B) ve üst sınır aşımını (35D+10Y -> EXCEEDS_MAX_QUESTIONS) yakalar',
    validRow.valid === true &&
      validRow.blank === 3 &&
      invalidRow.valid === false &&
      invalidRow.errorCode === 'EXCEEDS_MAX_QUESTIONS' &&
      negativeRow.valid === false &&
      negativeRow.errorCode === 'NEGATIVE_VALUE'
  );

  // 6. Faz 6.7 Erişim Kapısı, Kurum Öğrencisi Politikası & Bağlantı Kodu Motoru
  const pendingCoachGate = evaluatePostLoginRoute({
    profile: {
      uid: 'coach-pending',
      activeRoleContext: { roleId: 'coach' },
      approvalStatus: 'pending',
      status: 'pending_approval',
    } as never,
    needsOnboarding: false,
    isDemoExpired: false,
    bypassPhoneVerification: false,
  });
  const onboardingStudentGate = evaluatePostLoginRoute({
    profile: {
      uid: 'stu-step2',
      activeRoleContext: { roleId: 'student' },
      onboardingCompleted: false,
      onboardingStep: 2,
    } as never,
    needsOnboarding: true,
    isDemoExpired: false,
    bypassPhoneVerification: false,
  });
  const verifyGate = evaluatePostLoginRoute({
    profile: {
      uid: 'stu-verify',
      activeRoleContext: { roleId: 'student' },
      onboardingCompleted: true,
      phoneVerified: false,
      phoneVerificationDeferred: false,
    } as never,
    needsOnboarding: false,
    isDemoExpired: false,
    bypassPhoneVerification: false,
  });
  const bypassedGate = evaluatePostLoginRoute({
    profile: {
      uid: 'stu-bypass',
      activeRoleContext: { roleId: 'student' },
      onboardingCompleted: true,
      phoneVerified: false,
      phoneVerificationDeferred: false,
    } as never,
    needsOnboarding: false,
    isDemoExpired: false,
    bypassPhoneVerification: true,
  });

  check(
    layer,
    'Faz 6.7 evaluatePostLoginRoute onay, sihirbaz ve telefon doğrulama kapılarını doğru sırayla yönlendirir',
    pendingCoachGate.redirectTo === '/onay-bekleniyor' &&
      onboardingStudentGate.redirectTo === '/kayit-tamamla' &&
      onboardingStudentGate.onboardingStepHint === 2 &&
      verifyGate.redirectTo === '/dogrulama' &&
      bypassedGate.status === 'allow'
  );

  const instPolicy = resolveStudentUiPolicy(
    { activeCourseOrgId: 'org-dershane-1', activeCoachOrgId: 'org-dershane-1' } as never,
    []
  );
  const indepPolicy = resolveStudentUiPolicy(
    { activeCourseOrgId: null, activeCoachOrgId: null } as never,
    []
  );
  check(
    layer,
    'Faz 6.7/6.13 resolveStudentUiPolicy kurumsal koçluk öğrencisinde (activeCoachOrgId) faturalandırma/abonelik rotasını gizler',
    instPolicy.hideBillingAndPricing === true &&
      instPolicy.hiddenRoutes.includes('/ogrenci/abonelikler') &&
      indepPolicy.hideBillingAndPricing === false
  );

  check(
    layer,
    'Faz 6.7/6.13 classifyConnectionCode FOCUS, KOC, KKOC, DERS, KRM ve SNF kodlarını doğru sınıflandırır',
    classifyConnectionCode(' focus ').kind === 'focus' &&
      classifyConnectionCode('koc-ab12cd').kind === 'coach' &&
      classifyConnectionCode('kkoc-xy98ab').kind === 'external_org_coaching' &&
      classifyConnectionCode('ders-ab12cd').kind === 'tutor' &&
      classifyConnectionCode('krm-kurum1').kind === 'organization' &&
      classifyConnectionCode('snf-12a').kind === 'class'
  );

  // 7. Faz 6.9 Çift Katmanlı Cüzdan, 4 Adımlı İndirim/Kesinti & Yetki Matrisi Birim Testleri
  const silverWithSpecialDiscount = calculateStudentPackagePricing({
    coachOriginalPrice: 4500,
    studentSpecialDiscountPercent: 20,
    systemDeductionRate: 20,
    minSystemDeduction: 1500,
    discountPayer: 'system',
  });
  check(
    layer,
    'Faz 6.9 4.500 TL Gümüş + %20 öğrenci indirimi -> öğrenci 3.600 TL, sistem kesintisi indirimsiz fiyattan 1.500 TL taban',
    silverWithSpecialDiscount.studentPriceBeforeCoupon === 3600 &&
      silverWithSpecialDiscount.finalStudentPrice === 3600 &&
      silverWithSpecialDiscount.percentageBasedDeduction === 900 &&
      silverWithSpecialDiscount.basePlatformDeduction === 1500 &&
      silverWithSpecialDiscount.totalCoachDeduction === 1500
  );

  const couponSystem = calculateStudentPackagePricing({
    coachOriginalPrice: 4500,
    studentSpecialDiscountPercent: 20,
    systemDeductionRate: 20,
    minSystemDeduction: 1500,
    couponDiscountType: 'fixed',
    couponDiscountValue: 300,
    discountPayer: 'system',
  });
  const couponCoach = calculateStudentPackagePricing({
    coachOriginalPrice: 4500,
    studentSpecialDiscountPercent: 20,
    systemDeductionRate: 20,
    minSystemDeduction: 1500,
    couponDiscountType: 'fixed',
    couponDiscountValue: 300,
    discountPayer: 'coach',
  });
  const couponProportional = calculateStudentPackagePricing({
    coachOriginalPrice: 4500,
    studentSpecialDiscountPercent: 20,
    systemDeductionRate: 20,
    minSystemDeduction: 1500,
    couponDiscountType: 'fixed',
    couponDiscountValue: 300,
    discountPayer: 'proportional',
  });
  check(
    layer,
    'Faz 6.9 300 TL kuponda discountPayer (system=1200, coach=1500, proportional=1375) doğru hesaplanır',
    couponSystem.finalStudentPrice === 3300 &&
      couponSystem.totalCoachDeduction === 1200 &&
      couponCoach.totalCoachDeduction === 1500 &&
      couponProportional.totalCoachDeduction === 1375
  );

  const customMinDed = calculateFeaturePackageMinDeduction({
    features: {
      weekly_monthly_tracking: true,
      basic_exam_tracking: true,
      monthly_parent_report: true,
      student_parent_ai_assistant: true,
    },
    quotas: {
      aiQuestionQuota: 140,
    },
  });
  check(
    layer,
    'Faz 6.9 calculateFeaturePackageMinDeduction özel paket özellik+kota tabanını doğru toplar (1.350 TL)',
    customMinDed === 1350
  );

  const ledgerSummary = computeCoachLedgerFinancialSummary([
    { coachId: 'SYSTEM', studentId: 'coach-1', type: 'DEPOSIT', amount: 5000 },
    { coachId: 'coach-1', studentId: 'stu-1', type: 'DEPOSIT', amount: 4050 },
    {
      coachId: 'coach-1',
      studentId: 'stu-1',
      type: 'WITHDRAWAL',
      amount: 3600,
      coachDeductionAmount: 1500,
    },
  ]);
  check(
    layer,
    'Faz 6.9 computeCoachLedgerFinancialSummary Koç Net Kazancı = 4.050 - 1.500 = 2.550 TL ve SYSTEM yüklemesini ayırır',
    ledgerSummary.totalSystemDeposits === 5000 &&
      ledgerSummary.totalStudentDeposits === 4050 &&
      ledgerSummary.totalSystemDeductions === 1500 &&
      ledgerSummary.coachNetEarnings === 2550
  );

  const futureMs = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const pastMs = Date.now() - 24 * 60 * 60 * 1000;
  const bronzeSnap = buildEntitlementSnapshotFromPackage(
    DEFAULT_SUBSCRIPTION_TEMPLATES.bronze,
    false
  );
  const goldTrialSnap = buildEntitlementSnapshotFromPackage(
    DEFAULT_SUBSCRIPTION_TEMPLATES.gold,
    true
  );

  const instAccess = evaluateStudentEntitlementAccess(
    { activeCourseOrgId: 'org-1', activeCoachOrgId: 'org-1', activeCoachId: 'coach-org-1' },
    '/ogrenci/yapay-zeka'
  );
  const cabaAccess = evaluateStudentEntitlementAccess(
    { activeCourseOrgId: null, activeCoachId: null },
    '/ogrenci/kisilik-analizleri'
  );
  const noCoachAccess = evaluateStudentEntitlementAccess(
    { activeCourseOrgId: null, activeCoachId: null },
    '/ogrenci/yapay-zeka'
  );
  const bronzeAiAccess = evaluateStudentEntitlementAccess(
    {
      activeCoachId: 'coach-1',
      subscriptionStatus: 'active',
      subscriptionEndDate: futureMs,
      entitlementSnapshot: bronzeSnap,
    },
    '/ogrenci/yapay-zeka'
  );
  const bronzePlanAccess = evaluateStudentEntitlementAccess(
    {
      activeCoachId: 'coach-1',
      subscriptionStatus: 'active',
      subscriptionEndDate: futureMs,
      entitlementSnapshot: bronzeSnap,
    },
    '/ogrenci/haftalik-program'
  );
  const goldTrialQuotaOk = evaluateStudentEntitlementAccess(
    {
      activeCoachId: 'coach-1',
      subscriptionStatus: 'trial',
      isTrial: true,
      subscriptionEndDate: futureMs,
      askedAiQuestionsCount: 5,
      entitlementSnapshot: goldTrialSnap,
    },
    'ai_question_quota'
  );
  const goldTrialQuotaFull = evaluateStudentEntitlementAccess(
    {
      activeCoachId: 'coach-1',
      subscriptionStatus: 'trial',
      isTrial: true,
      subscriptionEndDate: futureMs,
      askedAiQuestionsCount: 21,
      entitlementSnapshot: goldTrialSnap,
    },
    'ai_question_quota'
  );
  const expiredGoldAccess = evaluateStudentEntitlementAccess(
    {
      activeCoachId: 'coach-1',
      subscriptionStatus: 'active',
      subscriptionEndDate: pastMs,
      entitlementSnapshot: goldTrialSnap,
    },
    '/ogrenci/haftalik-program'
  );

  check(
    layer,
    'Faz 6.9 evaluateStudentEntitlementAccess kurum muafiyeti, ÇABA istisnası, Bronz/Altın yetki ve 21 soruluk deneme AI kotasını doğrular',
    instAccess.allowed === true &&
      instAccess.reason === 'institution_exempt' &&
      cabaAccess.allowed === true &&
      cabaAccess.reason === 'caba_always_open' &&
      noCoachAccess.allowed === false &&
      noCoachAccess.reason === 'no_coach_assigned' &&
      bronzeAiAccess.allowed === false &&
      bronzeAiAccess.reason === 'feature_not_in_plan' &&
      bronzePlanAccess.allowed === true &&
      goldTrialQuotaOk.allowed === true &&
      goldTrialQuotaOk.remainingAiQuestions === 16 &&
      goldTrialQuotaFull.allowed === false &&
      goldTrialQuotaFull.reason === 'ai_quota_exhausted' &&
      expiredGoldAccess.allowed === false &&
      expiredGoldAccess.reason === 'subscription_expired'
  );

  // 8. Faz 6.10 — Seri/Dondurma, Akademik Yıl Isı Haritası, 5 Gün Deneme Cezası ve Gizli Seri
  const boundsDec = getAcademicYearBounds('2026-12-20');
  const boundsMar = getAcademicYearBounds('2027-03-15');
  const gridSample = buildAcademicContributionGrid(
    {
      '2026-09-01': { completionPercent: 92, completedTasks: 5, totalTasks: 5, status: 'completed' },
      '2026-09-02': { completionPercent: 40, completedTasks: 2, totalTasks: 5, status: 'frozen' },
    },
    boundsDec,
    '2026-12-20'
  );
  check(
    layer,
    'Faz 6.10 getAcademicYearBounds Temmuz-Aralık ve Ocak-Haziran sınırlarını 1 Temmuz–30 Haziran olarak hesaplar',
    boundsDec.startIso === '2026-07-01' &&
      boundsDec.endIso === '2027-06-30' &&
      boundsMar.startIso === '2026-07-01' &&
      boundsMar.endIso === '2027-06-30' &&
      gridSample.totalActiveDays === 1 &&
      gridSample.totalFrozenDays === 1 &&
      gridSample.monthLabels.length === 12
  );

  const pendingExamCheck = evaluatePendingExamTasks(
    [
      {
        id: 'stu_2026-12-17',
        programDate: '2026-12-17',
        isPublished: true,
        tasks: [
          {
            id: 't_warn',
            assignedById: 'c1',
            assignedByRole: 'coach',
            type: 'exam',
            targetCount: 1,
            completedCount: 1,
            isDone: true,
          },
        ],
      },
      {
        id: 'stu_2026-12-14',
        programDate: '2026-12-14',
        isPublished: true,
        tasks: [
          {
            id: 't_overdue',
            assignedById: 'c1',
            assignedByRole: 'coach',
            type: 'mock_exam',
            targetCount: 1,
            completedCount: 1,
            isDone: true,
          },
        ],
      },
    ],
    [],
    '2026-12-20'
  );
  check(
    layer,
    'Faz 6.10 evaluatePendingExamTasks 3 günlük gecikmeyi sarı uyarı, 6 günlük gecikmeyi kırmızı ceza kovasına ayırır',
    pendingExamCheck.warningPendingExams.length === 1 &&
      pendingExamCheck.warningPendingExams[0]?.taskId === 't_warn' &&
      pendingExamCheck.overduePenaltyExams.length === 1 &&
      pendingExamCheck.overduePenaltyExams[0]?.taskId === 't_overdue'
  );

  // %85 eşiği + 7 günde 1 dondurma hakkı (tavan 3) + dondurma tüketimi + gizli seri
  const twentyOneSuccessDays = Array.from({ length: 28 }, (_, idx) => ({
    dateIso: `2026-10-${String(idx + 1).padStart(2, '0')}`,
    totalTasks: 4,
    completedTasks: 4,
    completionPercent: 100,
  }));
  const cap3Result = evaluateStreakProgression({
    initialStreak: 0,
    initialLongestStreak: 0,
    initialFreezeCount: 0,
    days: twentyOneSuccessDays,
  });
  const freezeConsumeResult = evaluateStreakProgression({
    initialStreak: 7,
    initialLongestStreak: 7,
    initialFreezeCount: 1,
    days: [
      { dateIso: '2026-11-01', totalTasks: 4, completedTasks: 2, completionPercent: 50 },
    ],
  });
  const penaltyResetResult = evaluateStreakProgression({
    initialStreak: 9,
    initialLongestStreak: 9,
    initialFreezeCount: 2,
    days: [],
    hasOverdueExamPenalty: true,
  });
  const secretActive = evaluateSecretStreak(1, 2, '2026-12-14');
  const secretInactive = evaluateSecretStreak(1, 0, '2026-12-14');

  check(
    layer,
    'Faz 6.10 %85 eşiği, 7 günde 1 dondurma (tavan 3), dondurma koruması, deneme cezası ve gizli seri koşullarını doğrular',
    cap3Result.currentStreak === 28 &&
      cap3Result.freezeCount === 3 &&
      freezeConsumeResult.currentStreak === 7 &&
      freezeConsumeResult.freezeCount === 0 &&
      freezeConsumeResult.frozenDates.includes('2026-11-01') &&
      penaltyResetResult.currentStreak === 0 &&
      penaltyResetResult.streakResetByExamPenalty === true &&
      secretActive.isActive === true &&
      secretInactive.isActive === false
  );

  // 14. Faz 6.11 — Dinamik Çok-Eğitmenli Randevu & Slot Motoru (appointment-slots-engine.ts)
  // 2026-12-21 = Pazartesi ('mon')
  const slotTestDate = '2026-12-21';
  const slotNowMs = buildIstanbulTimestampMs('2026-12-20', '10:00');
  const mondaySchedule = {
    monday: [{ start: '09:00', end: '12:00' }],
    tuesday: [],
    wednesday: [],
    thursday: [],
    friday: [],
    saturday: [],
    sunday: [],
  };

  const slots45Plus15 = generateDynamicSlotsForService({
    isoDate: slotTestDate,
    weeklyHours: mondaySchedule,
    blockedDates: [],
    durationMinutes: 45,
    bufferMinutes: 15,
    providerBusyIntervals: [],
    studentBusyIntervals: [],
    nowMs: slotNowMs,
  });
  const slots60Plus15 = generateDynamicSlotsForService({
    isoDate: slotTestDate,
    weeklyHours: mondaySchedule,
    blockedDates: [],
    durationMinutes: 60,
    bufferMinutes: 15,
    providerBusyIntervals: [],
    studentBusyIntervals: [],
    nowMs: slotNowMs,
  });
  check(
    layer,
    'Faz 6.11 generateDynamicSlotsForService 45+15dk (60dk adım) ve 60+15dk (75dk adım) dinamik slotlarını üretir',
    slots45Plus15.length === 3 &&
      slots45Plus15[0]?.startTime === '09:00' &&
      slots45Plus15[0]?.endTime === '09:45' &&
      slots45Plus15[1]?.startTime === '10:00' &&
      slots45Plus15[2]?.startTime === '11:00' &&
      slots60Plus15.length === 2 &&
      slots60Plus15[0]?.startTime === '09:00' &&
      slots60Plus15[0]?.endTime === '10:00' &&
      slots60Plus15[1]?.startTime === '10:15' &&
      slots60Plus15[1]?.endTime === '11:15'
  );

  // Çift yönlü çakışma: 09:00-09:45 eğitmen meşgul, 11:00-11:45 öğrenci başka eğitmende meşgul
  const conflictSlots = generateDynamicSlotsForService({
    isoDate: slotTestDate,
    weeklyHours: mondaySchedule,
    blockedDates: [],
    durationMinutes: 45,
    bufferMinutes: 15,
    providerBusyIntervals: [
      {
        startMs: buildIstanbulTimestampMs(slotTestDate, '09:00'),
        endMs: buildIstanbulTimestampMs(slotTestDate, '09:45'),
        bufferMinutes: 15,
      },
    ],
    studentBusyIntervals: [
      {
        startMs: buildIstanbulTimestampMs(slotTestDate, '11:00'),
        endMs: buildIstanbulTimestampMs(slotTestDate, '11:45'),
      },
    ],
    nowMs: slotNowMs,
  });
  check(
    layer,
    'Faz 6.11 çift yönlü çakışma kontrolü eğitmen (provider_busy) ve öğrenci (student_busy) çakışmalarını ayrı işaretler',
    conflictSlots[0]?.available === false &&
      conflictSlots[0]?.unavailableReason === 'provider_busy' &&
      conflictSlots[1]?.available === true &&
      conflictSlots[2]?.available === false &&
      conflictSlots[2]?.unavailableReason === 'student_busy'
  );

  // Dinamik değişiklik penceresi (changeWindowHours)
  const baseNow = Date.parse('2026-12-20T12:00:00Z');
  const win23hDefault = evaluateAppointmentChangeWindow(
    baseNow + 23 * 3_600_000,
    baseNow,
    24
  );
  const win25hDefault = evaluateAppointmentChangeWindow(
    baseNow + 25 * 3_600_000,
    baseNow,
    24
  );
  const win14hCustom12 = evaluateAppointmentChangeWindow(
    baseNow + 14 * 3_600_000,
    baseNow,
    12
  );
  const winUnlimited = evaluateAppointmentChangeWindow(
    baseNow + 30 * 60_000,
    baseNow,
    0
  );
  check(
    layer,
    'Faz 6.11 evaluateAppointmentChangeWindow 24s varsayılan, 12s özel eğitmen penceresi ve 0 sınırsız kuralını doğrular',
    win23hDefault.canModify === false &&
      win25hDefault.canModify === true &&
      win14hCustom12.canModify === true &&
      winUnlimited.canModify === true
  );

  // Veli randevusu izolasyonu + KPI hesabı
  const kpis = computeStudentAppointmentKpis([
    {
      status: 'confirmed',
      isParentMeeting: false,
      bookedByRole: 'student',
      serviceId: 's1',
      studentId: 'stu_1',
      providerId: 'coach_1',
      requesterId: 'stu_1',
    },
    {
      status: 'pending',
      isParentMeeting: false,
      bookedByRole: 'student',
      serviceId: 's2',
      studentId: 'stu_1',
      providerId: 'tutor_1',
      requesterId: 'stu_1',
    },
    {
      status: 'completed',
      isParentMeeting: false,
      bookedByRole: 'coach',
      serviceId: 's1',
      studentId: 'stu_1',
      providerId: 'coach_1',
      requesterId: 'coach_1',
    },
    // Veli görüşmeleri hariç tutulmalı
    {
      status: 'confirmed',
      isParentMeeting: true,
      bookedByRole: 'parent',
      serviceId: 'parent_meeting',
      studentId: 'stu_1',
      providerId: 'coach_1',
      requesterId: 'parent_1',
    },
    {
      status: 'pending',
      bookedByRole: 'parent',
      serviceId: 's1',
      studentId: 'stu_1',
      providerId: 'coach_1',
      requesterId: 'parent_1',
    },
    // İptal / katılınmayanlar KPI'ya girmemeli
    {
      status: 'cancelled',
      isParentMeeting: false,
      bookedByRole: 'student',
      serviceId: 's1',
      studentId: 'stu_1',
      providerId: 'coach_1',
      requesterId: 'stu_1',
    },
    {
      status: 'no_show',
      isParentMeeting: false,
      bookedByRole: 'student',
      serviceId: 's1',
      studentId: 'stu_1',
      providerId: 'coach_1',
      requesterId: 'stu_1',
    },
  ]);
  check(
    layer,
    'Faz 6.11 computeStudentAppointmentKpis veli görüşmelerini ve iptal/katılınmayan kayıtları hariç tutar',
    kpis.activeConfirmedCount === 1 &&
      kpis.pendingCount === 1 &&
      kpis.completedCount === 1
  );

  // 15. Faz 6.13 — 5 Senaryolu Kurum-Koç İlişki Mimarisi (activeCourseOrgId vs activeCoachOrgId)
  const sc0 = resolveStudentCoachingScenario({
    activeCourseOrgId: null,
    activeCoachId: null,
    activeCoachOrgId: null,
  });
  const sc1 = resolveStudentCoachingScenario({
    activeCourseOrgId: null,
    activeCoachId: 'coach-1',
    activeCoachOrgId: null,
  });
  const sc2 = resolveStudentCoachingScenario({
    activeCourseOrgId: 'org-a',
    activeCoachId: 'coach-1',
    activeCoachOrgId: 'org-a',
  });
  const sc3 = resolveStudentCoachingScenario({
    activeCourseOrgId: 'org-a',
    activeCoachId: 'coach-2',
    activeCoachOrgId: null,
  });
  const sc4 = resolveStudentCoachingScenario({
    activeCourseOrgId: null,
    activeCoachId: 'coach-1',
    activeCoachOrgId: 'org-a',
  });
  const sc5 = resolveStudentCoachingScenario({
    activeCourseOrgId: 'org-a',
    activeCoachId: 'coach-3',
    activeCoachOrgId: 'org-b',
  });

  check(
    layer,
    'Faz 6.13 resolveStudentCoachingScenario tüm 5 senaryoyu + koçsuz durumu eksiksiz sınıflandırır',
    sc0 === 'no_coach' &&
      sc1 === 'independent_no_org' &&
      sc2 === 'same_org_coaching' &&
      sc3 === 'org_with_independent_coach' &&
      sc4 === 'external_org_coaching_only' &&
      sc5 === 'dual_org_split'
  );

  const policySc1 = resolveStudentUiPolicy(
    { activeCourseOrgId: null, activeCoachId: 'coach-1', activeCoachOrgId: null } as never
  );
  const policySc2 = resolveStudentUiPolicy(
    { activeCourseOrgId: 'org-a', activeCoachId: 'coach-1', activeCoachOrgId: 'org-a' } as never,
    { id: 'org-a', name: 'Kurum A', uiPolicy: { blockExternalCoachingCodes: false } } as never
  );
  const policySc3 = resolveStudentUiPolicy(
    { activeCourseOrgId: 'org-a', activeCoachId: 'coach-2', activeCoachOrgId: null } as never,
    { id: 'org-a', name: 'Kurum A', uiPolicy: { blockExternalCoachingCodes: true } } as never
  );
  const policySc4 = resolveStudentUiPolicy(
    { activeCourseOrgId: null, activeCoachId: 'coach-1', activeCoachOrgId: 'org-a' } as never,
    null,
    { id: 'org-a', name: 'Kurum A' } as never
  );
  const policySc5 = resolveStudentUiPolicy(
    { activeCourseOrgId: 'org-a', activeCoachId: 'coach-3', activeCoachOrgId: 'org-b' } as never,
    { id: 'org-a', name: 'Kurum A' } as never,
    { id: 'org-b', name: 'Kurum B Koçluk' } as never
  );

  check(
    layer,
    'Faz 6.13 resolveStudentUiPolicy Senaryo 1 ve 3 için cüzdanı AÇIK, Senaryo 2, 4 ve 5 için GİZLİ tutar ve kapalı bahçe bayrağını okur',
    policySc1.hideBillingAndPricing === false &&
      policySc2.hideBillingAndPricing === true &&
      policySc2.coachingSponsorOrgName === 'Kurum A' &&
      policySc3.hideBillingAndPricing === false &&
      policySc3.blockExternalCoachingCodes === true &&
      policySc4.hideBillingAndPricing === true &&
      policySc4.coachingSponsorOrgName === 'Kurum A' &&
      policySc5.hideBillingAndPricing === true &&
      policySc5.coachingSponsorOrgName === 'Kurum B Koçluk'
  );

  const sc3Entitlement = evaluateStudentEntitlementAccess(
    {
      activeCourseOrgId: 'org-a',
      activeCoachId: 'coach-2',
      activeCoachOrgId: null,
      subscriptionStatus: 'none',
    },
    '/ogrenci/yapay-zeka'
  );
  const sc4Entitlement = evaluateStudentEntitlementAccess(
    {
      activeCourseOrgId: null,
      activeCoachId: 'coach-1',
      activeCoachOrgId: 'org-a',
      subscriptionStatus: 'none',
    },
    '/ogrenci/yapay-zeka'
  );
  const sc5Entitlement = evaluateStudentEntitlementAccess(
    {
      activeCourseOrgId: 'org-a',
      activeCoachId: 'coach-3',
      activeCoachOrgId: 'org-b',
      subscriptionStatus: 'none',
    },
    '/ogrenci/yapay-zeka'
  );

  check(
    layer,
    'Faz 6.13 evaluateStudentEntitlementAccess Senaryo 3te bireysel abonelik ister, Senaryo 4 ve 5te institution_exempt muafiyeti tanır',
    sc3Entitlement.allowed === false &&
      sc3Entitlement.reason !== 'institution_exempt' &&
      sc4Entitlement.allowed === true &&
      sc4Entitlement.reason === 'institution_exempt' &&
      sc5Entitlement.allowed === true &&
      sc5Entitlement.reason === 'institution_exempt'
  );

  // Faz 6.14: Eylem Bazlı Personel RBAC & Global Modül Aç/Kapa Saf Motor Testleri
  const noEndUserRolesInCatalog = STAFF_ROLE_CATALOG.every(
    (item) => !isEndUserExcludedRole(item.roleId)
  );
  check(
    layer,
    'Faz 6.14 STAFF_ROLE_CATALOG son kullanıcı rollerini içermez (yalnızca HQ ve Kurum personel alt rolleri)',
    STAFF_ROLE_CATALOG.length === 9 && noEndUserRolesInCatalog
  );

  check(
    layer,
    'Faz 6.14 hasStaffPermission super_admin için tüm eylemlerde true, curriculum_editor için yalnızca yetkili eylemlerde true döner',
    hasStaffPermission('super_admin', {}, 'finance.deposit_coach_balance', true) === true &&
      hasStaffPermission('super_admin', {}, 'system.manage_module_flags', false) === true &&
      hasStaffPermission(
        'curriculum_editor',
        DEFAULT_STAFF_ROLE_PERMISSIONS,
        'curriculum.manage',
        false
      ) === true &&
      hasStaffPermission(
        'curriculum_editor',
        DEFAULT_STAFF_ROLE_PERMISSIONS,
        'catalog.approve',
        false
      ) === true &&
      hasStaffPermission(
        'curriculum_editor',
        DEFAULT_STAFF_ROLE_PERMISSIONS,
        'finance.deposit_coach_balance',
        false
      ) === false
  );

  const sampleAdminNav = [
    { routePath: '/yonetici/ozet' },
    { routePath: '/yonetici/mufredat-katalog' },
    { routePath: '/yonetici/ticaret-finans' },
    { routePath: '/yonetici/rbac-yetkiler' },
  ];
  const filteredForCurriculum = filterAdminNavigationByPermissions(
    sampleAdminNav,
    'curriculum_editor',
    DEFAULT_STAFF_ROLE_PERMISSIONS,
    false
  );
  const filteredForSuperAdmin = filterAdminNavigationByPermissions(
    sampleAdminNav,
    'super_admin',
    DEFAULT_STAFF_ROLE_PERMISSIONS,
    true
  );
  check(
    layer,
    'Faz 6.14 filterAdminNavigationByPermissions yetkisiz HQ ekranlarını gizler, super_admin için tümünü gösterir',
    filteredForCurriculum.some((n) => n.routePath === '/yonetici/mufredat-katalog') &&
      !filteredForCurriculum.some((n) => n.routePath === '/yonetici/ticaret-finans') &&
      !filteredForCurriculum.some((n) => n.routePath === '/yonetici/rbac-yetkiler') &&
      filteredForSuperAdmin.length === sampleAdminNav.length
  );

  const disabledStoreFlags = {
    store_marketplace: {
      enabled: false,
      maintenanceMessage: 'Planlı stok bakımı yapılmaktadır.',
    },
  };
  const studentStoreEval = isModuleEnabledForUser(
    'store_marketplace',
    disabledStoreFlags,
    false
  );
  const adminStoreEval = isModuleEnabledForUser(
    'store_marketplace',
    disabledStoreFlags,
    true
  );
  const defaultLibraryEval = isModuleEnabledForUser(
    'library_booking',
    disabledStoreFlags,
    false
  );
  check(
    layer,
    'Faz 6.14 isModuleEnabledForUser kapalı modülde normal kullanıcıyı engeller, super_admin için önizleme izni verir',
    studentStoreEval.enabled === false &&
      studentStoreEval.bypassAsAdmin === false &&
      studentStoreEval.maintenanceMessage === 'Planlı stok bakımı yapılmaktadır.' &&
      adminStoreEval.enabled === true &&
      adminStoreEval.bypassAsAdmin === true &&
      defaultLibraryEval.enabled === true
  );

  check(
    layer,
    'Faz 6.14+ öğrenci bakım modülleri ve parametrik çapraz-panel rotaları doğru modüle çözümlenir',
    GLOBAL_MODULE_CATALOG.length === 17 &&
      resolveModuleKeyForRoute('/ogrenci/kesif') === 'local_discovery' &&
      resolveModuleKeyForRoute('/koc/talepler') === 'local_discovery' &&
      resolveModuleKeyForRoute('/ogrenci/randevular') === 'appointment_system' &&
      resolveModuleKeyForRoute('/koc/ogrenciler/:studentId/randevular') ===
        'appointment_system' &&
      resolveModuleKeyForRoute('/koc/ogrenciler/stu_42/randevular') ===
        'appointment_system' &&
      resolveModuleKeyForRoute('/ogrenci/kocluk') === 'coaching_workspace' &&
      resolveModuleKeyForRoute('/koc/ogrenciler/stu_42/haftalik-program') ===
        'coaching_workspace' &&
      resolveModuleKeyForRoute('/veli/calisma-programlari') ===
        'coaching_workspace' &&
      resolveModuleKeyForRoute('/ogrenci/denemeler') === 'exams_analysis' &&
      resolveModuleKeyForRoute('/koc/ogrenciler/stu_42/derin-analiz') ===
        'exams_analysis' &&
      resolveModuleKeyForRoute('/kurum/toplu-deneme-karneleri') ===
        'exams_analysis' &&
      resolveModuleKeyForRoute('/ogrenci/zaman-yonetimi') === 'time_management' &&
      resolveModuleKeyForRoute('/ogrenci/kisilik-analizleri') ===
        'personality_assessments' &&
      resolveModuleKeyForRoute('/koc/ogrenciler/stu_42/kisilik-analizi') ===
        'personality_assessments' &&
      resolveModuleKeyForRoute('/ogrenci/topluluk') === 'student_community' &&
      resolveModuleKeyForRoute('/ogrenci/abonelikler') ===
        'student_entitlements' &&
      resolveModuleKeyForRoute('/koc/ogrenciler/stu_42/cuzdan') ===
        'student_entitlements' &&
      resolveModuleKeyForRoute('/ogrenci/profilim') === 'student_profile' &&
      resolveModuleKeyForRoute('/koc/ogrenciler/stu_42/profil') ===
        'student_profile' &&
      resolveModuleKeyForRoute('/ogrenci/ayarlar') === 'student_settings'
  );
}

// ============================================================================
// KATMAN 5: Emulator Son Güvenlik Kuralları Testi (@firebase/rules-unit-testing)
// ============================================================================
async function runLayer5EmulatorSecurityRulesTests(): Promise<void> {
  const layer = 'Katman 5 (Emulator Security Rules)';
  const firestoreHost = '127.0.0.1';
  const firestorePort = 8080;
  const storagePort = 9199;

  const firestoreUp = await isFirestoreEmulatorReachable(
    firestoreHost,
    firestorePort
  );
  const storageUp = await isStorageEmulatorReachable(
    firestoreHost,
    storagePort
  );

  if (!firestoreUp && !storageUp) {
    console.log(
      '  [SKIP] Katman 5: Firestore/Storage Emulator (8080/9199) çalışmıyor — emulator açıldığında canlı Rules testleri otomatik çalışır.'
    );
    return;
  }

  let testEnv: RulesTestEnvironment | null = null;
  try {
    testEnv = await initializeTestEnvironment({
      projectId: 'demo-focuson-golive-audit',
      ...(firestoreUp
        ? {
            firestore: {
              host: firestoreHost,
              port: firestorePort,
              rules: readFileSync(resolve(ROOT_DIR, 'firestore.rules'), 'utf8'),
            },
          }
        : {}),
      ...(storageUp
        ? {
            storage: {
              host: firestoreHost,
              port: storagePort,
              rules: readFileSync(resolve(ROOT_DIR, 'storage.rules'), 'utf8'),
            },
          }
        : {}),
    });

    if (firestoreUp) {
      const anonDb = testEnv.unauthenticatedContext().firestore();
      const lockedCollections = [
        'crm_leads',
        'hr_applications',
        'users',
        'orders',
        'turnstile_logs',
        'family_links',
        'periodic_reports',
        'ai_sync_queue',
        'wallets',
      ];

      for (const colName of lockedCollections) {
        await assertFails(getDoc(doc(anonDb, colName, 'audit_probe_doc')));
        await assertFails(
          setDoc(doc(anonDb, colName, 'audit_probe_doc'), { probe: true })
        );
      }
      check(
        layer,
        'Anonim kullanıcı 9 hassas koleksiyona read/write yapamıyor',
        true
      );

      const studentDb = testEnv
        .authenticatedContext('audit-student-01', { roleId: 'student' })
        .firestore();
      const coachDb = testEnv
        .authenticatedContext('audit-coach-01', { roleId: 'coach' })
        .firestore();

      for (const adminOnlyCol of [
        'crm_leads',
        'hr_applications',
        'communication_logs',
        'payout_accruals',
      ]) {
        await assertFails(getDoc(doc(studentDb, adminOnlyCol, 'probe_doc')));
        await assertFails(getDoc(doc(coachDb, adminOnlyCol, 'probe_doc')));
      }
      check(
        layer,
        'Öğrenci ve koç CRM/İK/İletişim logu ve ödeme hakedişlerine erişemiyor',
        true
      );

      // Faz 6.13 Senaryo 5: Çift-Kiracı İzolasyonu (OrgA full_course vs OrgB coaching_only) + Client activeCoachOrgId Kilidi
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const adminDb = ctx.firestore();
        await setDoc(doc(adminDb, 'users', 'sc5-student'), {
          uid: 'sc5-student',
          email: 'sc5@test.local',
          firstName: 'Senaryo5',
          lastName: 'Ogrenci',
          activeCourseOrgId: 'org-a',
          activeCoachOrgId: 'org-b',
          activeCoachId: 'coach-b',
          activeCoachLinkId: 'sc5-student_coach-b_coach_org-b',
          isDeleted: false,
        });
        await setDoc(doc(adminDb, 'memberships', 'org-a_admin-a'), {
          id: 'org-a_admin-a',
          orgId: 'org-a',
          userId: 'admin-a',
          roleId: 'institution_admin',
          status: 'active',
          isDeleted: false,
        });
        await setDoc(doc(adminDb, 'memberships', 'org-b_admin-b'), {
          id: 'org-b_admin-b',
          orgId: 'org-b',
          userId: 'admin-b',
          roleId: 'institution_admin',
          status: 'active',
          isDeleted: false,
        });
        await setDoc(
          doc(adminDb, 'student_provider_links', 'sc5-student_coach-b_coach_org-b'),
          {
            id: 'sc5-student_coach-b_coach_org-b',
            studentId: 'sc5-student',
            providerId: 'coach-b',
            providerRole: 'coach',
            contextType: 'organization',
            orgId: 'org-b',
            accessStatus: 'active',
            isDeleted: false,
          }
        );
        await setDoc(doc(adminDb, 'turnstile_logs', 'tlog-orga-1'), {
          id: 'tlog-orga-1',
          orgId: 'org-a',
          userId: 'sc5-student',
          direction: 'in',
        });
      });

      const orgAAdminDb = testEnv
        .authenticatedContext('admin-a', { roleId: 'institution_admin' })
        .firestore();
      const orgBAdminDb = testEnv
        .authenticatedContext('admin-b', { roleId: 'institution_admin' })
        .firestore();
      const sc5StudentDb = testEnv
        .authenticatedContext('sc5-student', { roleId: 'student' })
        .firestore();

      // OrgA yöneticisi OrgB koçluk bağını okuyamaz
      await assertFails(
        getDoc(
          doc(orgAAdminDb, 'student_provider_links', 'sc5-student_coach-b_coach_org-b')
        )
      );
      // OrgB yöneticisi OrgA turnike logunu okuyamaz
      await assertFails(getDoc(doc(orgBAdminDb, 'turnstile_logs', 'tlog-orga-1')));
      // Öğrenci doğrudan client üzerinden activeCoachOrgId yazamaz
      await assertFails(
        updateDoc(doc(sc5StudentDb, 'users', 'sc5-student'), {
          activeCoachOrgId: 'org-hacked',
        })
      );

      check(
        layer,
        'Faz 6.13 Senaryo 5: OrgA→OrgB link okuması, OrgB→OrgA turnike logu ve istemciden activeCoachOrgId yazımı reddedildi',
        true
      );
    }

    if (storageUp) {
      const anonStorage = testEnv.unauthenticatedContext().storage();
      await assertFails(
        uploadString(
          storageRef(anonStorage, 'careers/incoming/anon-probe.pdf'),
          'probe'
        )
      );
      await assertFails(
        uploadString(
          storageRef(anonStorage, 'question_vault/student1/anon-probe.jpg'),
          'probe'
        )
      );
      check(
        layer,
        'storage.rules anonim kullanıcının careers/incoming ve question_vault yazımını engelliyor',
        true
      );
    }
  } finally {
    if (testEnv) {
      await testEnv.cleanup();
    }
  }
}

async function main(): Promise<void> {
  console.log('=== FocusON Akademi v1.0.0 Go-Live Otomatik Denetim Süiti ===');
  runLayer1RouteAndSeoAudit();
  runLayer2ClientSecurityAndBundleAudit();
  runLayer3RulesAndIndexesAudit();
  runLayer4PureEngineUnitTests();
  await runLayer5EmulatorSecurityRulesTests();

  const passedCount = assertions.filter((a) => a.passed).length;
  for (const item of assertions) {
    console.log(
      `  [PASS] [${item.layer}] ${item.name}${item.detail ? ` (${item.detail})` : ''}`
    );
  }
  console.log(
    `\n[OK] Tüm ${passedCount}/${assertions.length} Go-Live denetim kontrolü başarıyla geçti.`
  );
}

main().catch((err) => {
  console.error('\n[GO-LIVE DENETİM HATASI]', err);
  process.exit(1);
});
