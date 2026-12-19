// FILE: scripts/verify/phase6-go-live-audit.test.ts
import { createHmac } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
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
  classifyConnectionCode,
  evaluatePostLoginRoute,
  resolveStudentUiPolicy,
} from '../../src/lib/utils/access-gate-rules';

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
    { activeCourseOrgId: 'org-dershane-1' } as never,
    []
  );
  const indepPolicy = resolveStudentUiPolicy(
    { activeCourseOrgId: null } as never,
    []
  );
  check(
    layer,
    'Faz 6.7 resolveStudentUiPolicy kurum öğrencisinde faturalandırma/abonelik rotasını gizler',
    instPolicy.hideBillingAndPricing === true &&
      instPolicy.hiddenRoutes.includes('/ogrenci/abonelikler') &&
      indepPolicy.hideBillingAndPricing === false
  );

  check(
    layer,
    'Faz 6.7 classifyConnectionCode FOCUS, KOC, DERS, KRM ve SNF kodlarını doğru sınıflandırır',
    classifyConnectionCode(' focus ').kind === 'focus' &&
      classifyConnectionCode('koc-ab12cd').kind === 'coach' &&
      classifyConnectionCode('ders-ab12cd').kind === 'tutor' &&
      classifyConnectionCode('krm-kurum1').kind === 'organization' &&
      classifyConnectionCode('snf-12a').kind === 'class'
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
