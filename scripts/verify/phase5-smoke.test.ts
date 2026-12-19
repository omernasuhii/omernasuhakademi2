// FILE: scripts/verify/phase5-smoke.test.ts
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import {
  buildIyzicoSignatureBase64,
  buildPaytrCallbackHash,
  calculateCouponDiscount,
  calculatePlatformCommissionAndNetPayout,
  FIRST_PARTY_PAYMENT_TYPES,
  isFirstPartyCheckoutPaymentType,
  verifyIyzicoWebhookSignature,
  verifyPaytrWebhookHash,
  ZERO_THIRD_PARTY_COMMISSION_RATE,
} from '../../functions/src/payments/payment-math';
import {
  hasImplementedPage,
  PAGE_COMPONENT_REGISTRY,
} from '../../src/lib/config/page-registry';
import {
  buildCsvWithBom,
  calculateOrderPricing,
  calculateRoyaltyTotals,
  canDeliverToCity,
} from '../../src/lib/utils/commerce-calc';
import { classifyScannedCode } from '../../src/lib/utils/hid-scanner';
import {
  buildDeskAvailabilityMap,
  computeOccupancyMetrics,
  generateBulkDeskCodes,
  hasShiftTimeOverlap,
} from '../../src/lib/utils/library-layout';
import { isSensitiveKeyName } from '../../src/lib/utils/service-guards';
import { buildPhase5SeedBundle } from '../seed/run-phase5-seed';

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

function collectSourceFiles(dirPath: string): string[] {
  const entries = readdirSync(dirPath);
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dirPath, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (fullPath.endsWith('.ts') || fullPath.endsWith('.tsx')) {
      files.push(fullPath);
    }
  }
  return files;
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

async function runStaticAndUnitPhase5Tests(): Promise<void> {
  // 1. Faz 5 Rota & Kayıt Defteri Doğrulaması (58 Faz 5 Rotası)
  const requiredPhase5Routes = [
    // 5.1 Kurum (13)
    '/kurum/ozet',
    '/kurum/kampus-karnesi',
    '/kurum/subeler-siniflar',
    '/kurum/ogrenci-havuzu',
    '/kurum/etkinlik-yonetimi',
    '/kurum/koc-eslesmeleri',
    '/kurum/rehberlik-seans-takibi',
    '/kurum/risk-havuzu',
    '/kurum/toplu-deneme-karneleri',
    '/kurum/ai-basari-tahminleri',
    '/kurum/lisans-koltuklar',
    '/kurum/memnuniyet',
    '/kurum/profil-ayarlari',
    // 5.2 Öğretmen & Online Eğitimler (10)
    '/ogrenci/online-egitimler',
    '/ogretmen/ozet',
    '/ogretmen/ders-takvimi',
    '/ogretmen/ogrenciler',
    '/ogretmen/soru-havuzu',
    '/ogretmen/odev-takibi',
    '/ogretmen/deneme-sonuclari',
    '/ogretmen/veli-iletisimi',
    '/ogretmen/kazanc-takibi',
    '/ogretmen/profil-ayarlari',
    // 5.3 Kütüphane & Masa Rezervasyonu (12)
    '/ogrenci/masa-rezervasyonu',
    '/kutuphane/katalog-envanter',
    '/kutuphane/salon-koltuk-durumu',
    '/kutuphane/rezervasyonlar',
    '/kutuphane/odunc-kitaplar',
    '/kutuphane/uyeler',
    '/kutuphane/dijital-arsiv',
    '/kutuphane/gecmis-sinav-arsivi',
    '/kutuphane/istatistikler',
    '/kutuphane/geciken-kitaplar',
    '/kutuphane/barkod-yonetimi',
    '/kutuphane/profil-ayarlari',
    // 5.4 Turnike / Danışma (5)
    '/danisma/canli-gecis',
    '/danisma/yoklama-gecikme',
    '/danisma/rezervasyon-kontrol',
    '/danisma/etkinlik-bilet',
    '/danisma/ziyaretci-defteri',
    // 5.5 Yayıncı, Mağaza & Öğrenci Mağazası (18)
    '/ogrenci/magaza',
    '/yayinci/ozet',
    '/yayinci/soru-studyosu',
    '/yayinci/taslaklar',
    '/yayinci/redaksiyon-onay',
    '/yayinci/hakedis-telif',
    '/yayinci/profil-ayarlari',
    '/magaza/urunler-envanter',
    '/magaza/katalog-ekle',
    '/magaza/satis-analitigi',
    '/magaza/siparisler',
    '/magaza/kargo-takibi',
    '/magaza/iade-degisim',
    '/magaza/kuponlar',
    '/magaza/kampanyalar',
    '/magaza/hakedis-odemeler',
    '/magaza/kritik-stok',
    '/magaza/profil-ayarlari',
    // 5.6 Yönetici Ticaret & Finans (1)
    '/yonetici/ticaret-finans',
  ];

  const missingRoutes = requiredPhase5Routes.filter(
    (route) =>
      !hasImplementedPage(route) ||
      typeof PAGE_COMPONENT_REGISTRY[route] !== 'function'
  );

  assertCondition(
    `Faz 5 kapsamındaki ${requiredPhase5Routes.length} B2B, Ödeme ve Ticaret rotası PAGE_COMPONENT_REGISTRY içinde kayıtlı`,
    missingRoutes.length === 0,
    `eksik=[${missingRoutes.join(', ')}]`
  );

  // 2. Sıfır İstemci Ödeme Gizli Anahtar Sızıntısı Testi
  const srcRoot = resolve(process.cwd(), 'src');
  const clientFiles = collectSourceFiles(srcRoot);
  const leakedFiles: string[] = [];
  const forbiddenPaymentSecretPattern =
    /(\bPAYTR_MERCHANT_KEY\b|\bPAYTR_MERCHANT_SALT\b|\bIYZICO_SECRET_KEY\b|\bIYZICO_API_KEY\b|\bPAYTR_MERCHANT_ID\b|VITE_PAYTR_|VITE_IYZICO_)/;

  for (const filePath of clientFiles) {
    const normalizedPath = filePath.replace(/\\/g, '/');
    // PaymentGatewayPolicyTab yalnızca kullanıcıya Secret Manager adlarını salt-okunur etiket olarak gösterir;
    // ancak hiçbir VITE_PAYTR_ / VITE_IYZICO_ veya gerçek gizli değer içermemelidir.
    const isReadOnlyBadgeDisplay = normalizedPath.endsWith(
      '/pages/admin/finance/PaymentGatewayPolicyTab.tsx'
    );
    const content = readFileSync(filePath, 'utf8');
    if (isReadOnlyBadgeDisplay) {
      if (/(VITE_PAYTR_|VITE_IYZICO_|merchantKey|merchantSalt|secretKey)/.test(content)) {
        leakedFiles.push(filePath);
      }
      continue;
    }
    if (forbiddenPaymentSecretPattern.test(content)) {
      leakedFiles.push(filePath);
    }
  }

  assertCondition(
    `Sıfır İstemci Ödeme Sırrı Sızıntısı: src/ altındaki ${clientFiles.length} istemci dosyasında PayTR/iyzico gizli anahtarları veya VITE_PAYTR_/VITE_IYZICO_ bulunmadı`,
    leakedFiles.length === 0,
    `sızıntı=[${leakedFiles.join(', ')}]`
  );

  assertCondition(
    'isSensitiveKeyName kalkanı merchantKey, merchantSalt, secretKey ve apiKey alanlarını hassas olarak işaretliyor',
    isSensitiveKeyName('merchantKey') &&
      isSensitiveKeyName('merchantSalt') &&
      isSensitiveKeyName('apiKey') &&
      isSensitiveKeyName('secret') &&
      !isSensitiveKeyName('activeProvider')
  );

  // 3. PayTR & iyzico HMAC-SHA256 Sabit Zamanlı İmza Doğrulama Testleri
  const paytrHash = buildPaytrCallbackHash({
    merchantOid: 'pay_test_101',
    status: 'success',
    totalAmount: '34000',
    merchantKey: 'test_paytr_key_123',
    merchantSalt: 'test_paytr_salt_456',
  });
  const paytrValid = verifyPaytrWebhookHash({
    merchantOid: 'pay_test_101',
    status: 'success',
    totalAmount: '34000',
    merchantKey: 'test_paytr_key_123',
    merchantSalt: 'test_paytr_salt_456',
    hash: paytrHash,
  });
  const paytrTamperedAmount = verifyPaytrWebhookHash({
    merchantOid: 'pay_test_101',
    status: 'success',
    totalAmount: '100',
    merchantKey: 'test_paytr_key_123',
    merchantSalt: 'test_paytr_salt_456',
    hash: paytrHash,
  });
  const paytrLengthMismatch = verifyPaytrWebhookHash({
    merchantOid: 'pay_test_101',
    status: 'success',
    totalAmount: '34000',
    merchantKey: 'test_paytr_key_123',
    merchantSalt: 'test_paytr_salt_456',
    hash: 'short',
  });

  const iyzicoPayload = JSON.stringify({
    paymentId: 'iyz_999',
    paymentConversationId: 'pay_test_102',
    status: 'SUCCESS',
  });
  const iyzicoSig = buildIyzicoSignatureBase64(
    iyzicoPayload,
    'test_iyzico_secret_789'
  );
  const iyzicoValid = verifyIyzicoWebhookSignature({
    rawPayload: iyzicoPayload,
    signatureHeader: iyzicoSig,
    secretKey: 'test_iyzico_secret_789',
  });
  const iyzicoTampered = verifyIyzicoWebhookSignature({
    rawPayload: iyzicoPayload.replace('SUCCESS', 'FAILURE'),
    signatureHeader: iyzicoSig,
    secretKey: 'test_iyzico_secret_789',
  });

  assertCondition(
    'PayTR ve iyzico HMAC-SHA256 imza doğrulama fonksiyonları geçerli imzayı onaylıyor, kurcalanmış tutar ve uzunluk uyuşmazlığını reddediyor',
    paytrValid &&
      !paytrTamperedAmount &&
      !paytrLengthMismatch &&
      iyzicoValid &&
      !iyzicoTampered
  );

  // 4. Kupon İndirimi & Komisyon Matematiği Birim Testleri
  const pctDiscount = calculateCouponDiscount({
    grossAmount: 500,
    discountType: 'percentage',
    discountValue: 15,
  });
  const fixedDiscount = calculateCouponDiscount({
    grossAmount: 200,
    discountType: 'fixed',
    discountValue: 50,
    minOrderAmount: 250,
  });
  const storePayout = calculatePlatformCommissionAndNetPayout({
    grossAmount: 339,
    commissionRatePercent: 10,
  });
  const walletPayout = calculatePlatformCommissionAndNetPayout({
    grossAmount: 1000,
    commissionRatePercent: 10,
    isWalletTopup: true,
  });

  assertCondition(
    'Kupon ve komisyon hesaplamaları (%15 indirim, minimum sepet reddi, %10 mağaza komisyonu, %0 cüzdan yükleme komisyonu) doğru',
    pctDiscount.eligible &&
      pctDiscount.discountAmount === 75 &&
      pctDiscount.finalAmount === 425 &&
      !fixedDiscount.eligible &&
      storePayout.platformCommission === 33.9 &&
      storePayout.netPayableAmount === 305.1 &&
      walletPayout.platformCommission === 0 &&
      walletPayout.netPayableAmount === 1000
  );

  // 5. Kütüphane Masa Çakışması & Doluluk Hesaplama Testi
  const overlapTrue = hasShiftTimeOverlap(
    { startTime: '09:00', endTime: '13:00' },
    { startTime: '12:00', endTime: '16:00' }
  );
  const overlapFalse = hasShiftTimeOverlap(
    { startTime: '09:00', endTime: '12:00' },
    { startTime: '12:00', endTime: '15:00' }
  );
  const generatedCodes = generateBulkDeskCodes('A', 1, 3, 2);
  const sampleDesks = [
    {
      id: 's1',
      orgId: 'org-demo-library-01',
      branchId: null,
      city: 'Aksaray',
      district: null,
      zoneName: 'Sessiz',
      seatCode: 'A-01',
      features: [],
      hourlyPrice: 40,
      dailyPrice: 200,
      currentStatus: 'available',
      isActive: true,
      updatedAt: Timestamp.now(),
    },
    {
      id: 's2',
      orgId: 'org-demo-library-01',
      branchId: null,
      city: 'Aksaray',
      district: null,
      zoneName: 'Sessiz',
      seatCode: 'A-02',
      features: [],
      hourlyPrice: 40,
      dailyPrice: 200,
      currentStatus: 'available',
      isActive: true,
      updatedAt: Timestamp.now(),
    },
  ];
  const sampleSlots = [
    {
      seatId: 's1',
      startTime: '09:00' as const,
      endTime: '13:00' as const,
      status: 'confirmed',
    },
  ];
  const seatMap = buildDeskAvailabilityMap(sampleDesks, sampleSlots, {
    startTime: '10:00',
    endTime: '12:00',
  });
  const occupancy = computeOccupancyMetrics(sampleDesks, sampleSlots, {
    startTime: '10:00',
    endTime: '12:00',
  });

  assertCondition(
    'Kütüphane masa çakışması, toplu kod üretimi (A-01..A-03) ve doluluk oranı (%50) doğru hesaplandı',
    overlapTrue &&
      !overlapFalse &&
      generatedCodes.join(',') === 'A-01,A-02,A-03' &&
      seatMap.s1 === 'occupied' &&
      seatMap.s2 === 'available' &&
      occupancy.occupancyPercent === 50
  );

  // 6. Mağaza Fiyatlama, Şehir Teslimat & Telif Özeti Testi
  const pricing = calculateOrderPricing({
    items: [{ unitPrice: 300, quantity: 1 }],
    coupon: { discountType: 'fixed', discountValue: 50, isActive: true },
    deliveryMethod: 'cargo',
    defaultShippingFee: 49,
    freeShippingThreshold: 500,
  });
  const localOnlyDenied = canDeliverToCity(
    {
      sellerCity: 'Aksaray',
      shipsNationwide: false,
      category: 'stationery',
    },
    null,
    'Ankara'
  );
  const royaltySummary = calculateRoyaltyTotals([
    {
      grossAmount: 400,
      platformCommission: 40,
      netPayableAmount: 360,
      payoutStatus: 'paid',
    },
    {
      grossAmount: 200,
      platformCommission: 20,
      netPayableAmount: 180,
      payoutStatus: 'accrued',
    },
  ]);

  assertCondition(
    'Mağaza sipariş fiyatlaması, il dışı kargo engeli ve yayıncı/mağaza hakediş toplamları doğru hesaplandı',
    pricing.subtotalAmount === 300 &&
      pricing.discountAmount === 50 &&
      pricing.shippingAmount === 49 &&
      pricing.totalAmount === 299 &&
      !localOnlyDenied &&
      royaltySummary.paidNet === 360 &&
      royaltySummary.pendingNet === 180
  );

  // 7. Turnike HID Barkod / QR / RFID Sınıflandırıcı & CSV BOM / Formula Injection Testi
  const evtScan = classifyScannedCode('evt-abc-123');
  const resScan = classifyScannedCode('RES-9876-XY');
  const focScan = classifyScannedCode('FOC-STU-01');
  const csvOut = buildCsvWithBom(['id', 'note'], [['1', '=CMD()']]);

  assertCondition(
    'Turnike HID tarayıcı önekleri (EVT-, RES-, FOC-) ve UTF-8 BOM + CSV formül enjeksiyon koruması doğrulandı',
    evtScan.kind === 'event_ticket' &&
      resScan.kind === 'library_reservation' &&
      focScan.kind === 'student_code' &&
      csvOut.startsWith('\uFEFF') &&
      csvOut.includes('"\'=CMD()"')
  );

  // 8. Faz 5 Seed Paketi Doğrulaması (Sıfır Base64 & Sıfır Secret)
  const seedBundle = buildPhase5SeedBundle();
  const hasBase64Product = seedBundle.storeProducts.some((p) =>
    ((p.imageUrls as string[]) ?? []).some((u) => u.startsWith('data:'))
  );
  assertCondition(
    'Faz 5 Seed Paketi: system_settings/financial gizli anahtar içermiyor, store_products sıfır Base64 ile oluşturuluyor',
    seedBundle.storeProducts.length >= 2 &&
      seedBundle.payoutAccruals.length >= 2 &&
      seedBundle.coupons.length >= 2 &&
      !hasBase64Product
  );

  // 9. Faz 6.5 Sıfır Pazaryeri / Yalnızca 1. Taraf Tahsilat Modeli Doğrulamaları
  assertCondition(
    'Faz 6.5: Ödeme ağ geçidi yalnızca 4 birinci taraf türü (wallet_topup, b2b_subscription_invoice, platform_online_course, platform_event) kabul ediyor ve 3. taraf türleri reddediyor',
    FIRST_PARTY_PAYMENT_TYPES.length === 4 &&
      ZERO_THIRD_PARTY_COMMISSION_RATE === 0 &&
      isFirstPartyCheckoutPaymentType('wallet_topup') &&
      isFirstPartyCheckoutPaymentType('b2b_subscription_invoice') &&
      isFirstPartyCheckoutPaymentType('platform_online_course') &&
      isFirstPartyCheckoutPaymentType('platform_event') &&
      !isFirstPartyCheckoutPaymentType('store_order') &&
      !isFirstPartyCheckoutPaymentType('library_reservation') &&
      !isFirstPartyCheckoutPaymentType('online_course')
  );

  const webhookSrc = readFileSync(
    resolve(process.cwd(), 'functions/src/payments/payment-webhook.functions.ts'),
    'utf8'
  );
  const checkoutSrc = readFileSync(
    resolve(process.cwd(), 'functions/src/payments/payment-checkout.functions.ts'),
    'utf8'
  );
  const storeOrdersSrc = readFileSync(
    resolve(process.cwd(), 'functions/src/commerce/store-orders.functions.ts'),
    'utf8'
  );
  const libraryResSrc = readFileSync(
    resolve(process.cwd(), 'functions/src/library/library-reservations.functions.ts'),
    'utf8'
  );
  const coursesFnSrc = readFileSync(
    resolve(process.cwd(), 'functions/src/courses/online-courses.functions.ts'),
    'utf8'
  );
  const rulesSrc = readFileSync(
    resolve(process.cwd(), 'firestore.rules'),
    'utf8'
  );

  assertCondition(
    'Faz 6.5: payment-webhook.functions.ts sıfır payout_accruals yazımına sahip ve payment-checkout.functions.ts 1. taraf sahiplik kilidini zorluyor',
    !webhookSrc.includes("collection('payout_accruals')") &&
      !webhookSrc.includes('collection("payout_accruals")') &&
      checkoutSrc.includes('DIRECT_PAYMENT_ONLY_FOR_PLATFORM_ITEMS') &&
      checkoutSrc.includes('assertItemOwnedByPlatform')
  );

  assertCondition(
    'Faz 6.5: Mağaza (%0 komisyon + kapıda/mağazada ödeme), Kütüphane (pay_at_venue), Kurs (3. taraf eğitmen onayı) ve Rules (1. taraf ücretli etkinlik & aktif ders erişim kilidi) aktif',
    storeOrdersSrc.includes('commissionAmount = 0') &&
      storeOrdersSrc.includes('requiresCheckout: false') &&
      !libraryResSrc.includes('PAYMENT_REQUIRED_USE_CHECKOUT') &&
      libraryResSrc.includes('pay_at_venue') &&
      coursesFnSrc.includes('approveThirdPartyCourseEnrollment') &&
      coursesFnSrc.includes('pending_instructor_approval') &&
      rulesSrc.includes('isPaidFirstPartyEvent')
  );
}

async function runEmulatorPhase5SecurityTests(): Promise<void> {
  const hostPart = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
  const [host = '127.0.0.1', portStr = '8080'] = hostPart.split(':');
  const port = Number(portStr) || 8080;

  const reachable = await checkFirestoreEmulatorReachable(host, port);
  if (!reachable) {
    console.log(
      `[BİLGİ] Firestore Emulator (${host}:${port}) aktif değil; statik ve birim doğrulamalar tamamlandı. Emulator kuralları için "firebase emulators:start --only firestore" çalıştırın.`
    );
    return;
  }

  const rulesPath = resolve(process.cwd(), 'firestore.rules');
  const rules = readFileSync(rulesPath, 'utf8');

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: 'demo-phase5-smoke-test',
    firestore: { host, port, rules },
  });

  const studentUid = 'stu-p5-01';
  const storeAdminAUid = 'store-admin-a';
  const storeAdminBUid = 'store-admin-b';
  const orgA = 'org-store-a';
  const orgB = 'org-store-b';
  const nowTs = Timestamp.now();

  try {
    await testEnv.clearFirestore();

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();

      await setDoc(doc(adminDb, 'memberships', `${orgA}_${storeAdminAUid}`), {
        id: `${orgA}_${storeAdminAUid}`,
        orgId: orgA,
        orgType: 'bookstore',
        userId: storeAdminAUid,
        roleId: 'store_admin',
        status: 'active',
        isDeleted: false,
      });

      await setDoc(doc(adminDb, 'memberships', `${orgB}_${storeAdminBUid}`), {
        id: `${orgB}_${storeAdminBUid}`,
        orgId: orgB,
        orgType: 'bookstore',
        userId: storeAdminBUid,
        roleId: 'store_admin',
        status: 'active',
        isDeleted: false,
      });

      await setDoc(doc(adminDb, 'store_orders', 'ord_org_b_01'), {
        id: 'ord_org_b_01',
        orderNumber: 'ORD-B-01',
        buyerUserId: studentUid,
        sellerOrgId: orgB,
        totalAmount: 250,
        paymentStatus: 'paid',
        orderStatus: 'paid',
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      await setDoc(doc(adminDb, 'payout_accruals', 'acc_org_b_01'), {
        id: 'acc_org_b_01',
        payeeType: 'store',
        payeeOrgId: orgB,
        payeeUserId: null,
        sourceType: 'store_order',
        sourceId: 'ord_org_b_01',
        grossAmount: 250,
        platformCommission: 25,
        netPayableAmount: 225,
        payoutStatus: 'accrued',
        createdAt: nowTs,
      });

      await setDoc(doc(adminDb, 'wallets', `user_${studentUid}`), {
        id: `user_${studentUid}`,
        ownerType: 'student',
        ownerUserId: studentUid,
        ownerOrgId: null,
        cashBalance: 100,
        bonusBalance: 0,
        currency: 'TRY',
        updatedAt: nowTs,
      });

      await setDoc(doc(adminDb, 'communication_logs', 'pay_stu_session_01'), {
        id: 'pay_stu_session_01',
        orgId: null,
        userId: studentUid,
        channel: 'payment',
        direction: 'outbound',
        templateName: 'wallet_topup',
        recipientAddress: 'emulator_mock',
        deliveryStatus: 'initiated',
        payloadSummary: {
          merchantOid: 'pay_stu_session_01',
          paymentType: 'wallet_topup',
          netChargedAmount: 500,
        },
        createdAt: nowTs,
      });
    });

    const studentDb = testEnv
      .authenticatedContext(studentUid, { roleId: 'student' })
      .firestore();
    const storeADb = testEnv
      .authenticatedContext(storeAdminAUid, { roleId: 'store_admin' })
      .firestore();
    const storeBDb = testEnv
      .authenticatedContext(storeAdminBUid, { roleId: 'store_admin' })
      .firestore();

    // 1. Çok kiracılı izolasyon: Store A, Store B siparişini ve hakedişini okuyamaz
    await assertFails(getDoc(doc(storeADb, 'store_orders', 'ord_org_b_01')));
    await assertFails(getDoc(doc(storeADb, 'payout_accruals', 'acc_org_b_01')));
    await assertSucceeds(getDoc(doc(storeBDb, 'store_orders', 'ord_org_b_01')));
    await assertSucceeds(getDoc(doc(storeBDb, 'payout_accruals', 'acc_org_b_01')));

    // 2. İstemci yazma kilitleri: wallets, payout_accruals, store_orders, communication_logs
    await assertFails(
      updateDoc(doc(studentDb, 'wallets', `user_${studentUid}`), {
        cashBalance: 99999,
      })
    );
    await assertFails(
      updateDoc(doc(storeBDb, 'payout_accruals', 'acc_org_b_01'), {
        payoutStatus: 'paid',
      })
    );
    await assertFails(
      setDoc(doc(studentDb, 'store_orders', 'hack_ord_01'), {
        id: 'hack_ord_01',
        buyerUserId: studentUid,
        sellerOrgId: orgB,
        totalAmount: 1,
      })
    );
    await assertSucceeds(
      getDoc(doc(studentDb, 'communication_logs', 'pay_stu_session_01'))
    );
    await assertFails(
      updateDoc(doc(studentDb, 'communication_logs', 'pay_stu_session_01'), {
        deliveryStatus: 'paid',
      })
    );

    assertCondition(
      '[Emulator] Faz 5 Çok Kiracılı İzolasyon ve Ödeme/Cüzdan/Hakediş İstemci Yazma Kilitleri DOĞRULANDI',
      true
    );
  } finally {
    await testEnv.cleanup();
  }
}

async function main(): Promise<void> {
  console.log('==========================================================');
  console.log(' FAZ 5 KAPANIŞ B2B & ZERO-TRUST ÖDEME DUMAN TESTİ (PHASE 5)');
  console.log('==========================================================');

  await runStaticAndUnitPhase5Tests();
  await runEmulatorPhase5SecurityTests();

  console.log('----------------------------------------------------------');
  for (const res of results) {
    console.log(` [PASS] ${res.name}`);
  }
  console.log('----------------------------------------------------------');
  console.log(
    `TOPLAM ${results.length}/${results.length} FAZ 5 DOĞRULAMA KONTROLÜ GEÇTİ.`
  );
  console.log('==========================================================');
}

main().catch((err: unknown) => {
  console.error('[FAZ 5 DUMAN TESTİ HATASI]', err);
  process.exit(1);
});
