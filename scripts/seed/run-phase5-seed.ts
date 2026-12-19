// FILE: scripts/seed/run-phase5-seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  BUSINESS_DEFAULTS,
  COURSE_TYPES,
  PAYEE_TYPES,
  STORE_PRODUCT_CATEGORIES,
  SYSTEM_SETTING_IDS,
} from '../../src/lib/types/constants';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
]);

export interface Phase5SeedCliOptions {
  target: 'emulator' | 'staging' | null;
  dryRun: boolean;
  projectId: string;
  databaseId: string;
}

export interface Phase5SeedBundle {
  systemSettings: Array<Record<string, unknown> & { id: string }>;
  storeProducts: Array<Record<string, unknown> & { id: string }>;
  librarySeats: Array<Record<string, unknown> & { id: string }>;
  courses: Array<Record<string, unknown> & { id: string }>;
  coupons: Array<Record<string, unknown> & { id: string }>;
  storeOrders: Array<Record<string, unknown> & { id: string }>;
  payoutAccruals: Array<Record<string, unknown> & { id: string }>;
  abandonedCarts: Array<Record<string, unknown> & { id: string }>;
  communicationLogs: Array<Record<string, unknown> & { id: string }>;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

export function parsePhase5CliArgs(argv: string[]): Phase5SeedCliOptions {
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

export function enforcePhase5ProductionGuard(
  options: Phase5SeedCliOptions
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
      `[ÜRETİM KORUMA KİLİDİ] Hedef proje ("${options.projectId}") canlı üretim veritabanıdır! Canlı ortama Faz 5 seed yazılması kesinlikle yasaktır.`
    );
    process.exit(1);
  }

  if (options.target === 'emulator' && !options.dryRun) {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
  }
}

export function buildPhase5SeedBundle(baseDate = new Date()): Phase5SeedBundle {
  const nowTs = Timestamp.fromDate(baseDate);
  const ttl30DaysTs = Timestamp.fromDate(addDays(baseDate, 30));
  const nextYearTs = Timestamp.fromDate(addDays(baseDate, 365));

  const studentUid = 'demo-student-01';
  const coachUid = 'demo-coach-01';
  const instOrgId = 'org-demo-inst-01';
  const libraryOrgId = 'org-demo-library-01';
  const storeOrgId = 'org-demo-store-01';

  // 1. system_settings/financial — Ödeme ağ geçidi politikası (SIFIR GİZLİ ANAHTAR)
  const systemSettings = [
    {
      id: SYSTEM_SETTING_IDS.FINANCIAL,
      key: SYSTEM_SETTING_IDS.FINANCIAL,
      config: {
        currency: 'TRY',
        defaultVatRate: 20,
        coachPrepaid28dPerStudent: 250,
        gracePeriodDays: BUSINESS_DEFAULTS.GRACE_PERIOD_DAYS,
        prepaidTiers: { bronze: 250, silver: 450, gold: 750 },
        quotaPackages: {
          tutor_10: 490,
          tutor_25: 990,
          store_standard: 1290,
          library_pro: 1890,
          institution_100: 4990,
        },
        activeProvider: 'emulator_mock',
        checkoutEnabled: true,
        defaultCommissionRate: 10,
        libraryCommissionRate: 10,
        courseCommissionRate: 15,
        payoutHoldDays: 7,
        storeDefaultShippingFee: 49,
        storeFreeShippingThreshold: 500,
        merchantCodeDisplay: 'DEMO-FOCUSON-01',
      },
      updatedBy: 'system_phase5_seed',
      updatedAt: nowTs,
    },
  ];

  // 2. store_products — Kırtasiye & Kitap vitrin ürünleri (Sıfır Base64)
  const storeProducts = [
    {
      id: 'prod_p5_tyt_mat_01',
      sellerOrgId: storeOrgId,
      sellerCity: 'Aksaray',
      sellerDistrict: 'Merkez',
      shipsNationwide: true,
      resourceId: 'res-tyt-mat-sb-01',
      title: 'TYT Matematik Yeni Nesil Soru Bankası (2026 Baskı)',
      description:
        'Video çözümlü, kazanım odaklı 1420 soruluk TYT Matematik soru bankası.',
      category: STORE_PRODUCT_CATEGORIES.BOOK,
      sku: 'ANADOLU-TYT-MAT-2026',
      price: 340,
      compareAtPrice: 410,
      stockQuantity: 45,
      criticalStockThreshold: 10,
      imageUrls: [
        'https://storage.googleapis.com/demo-egitim-bucket/store/tyt_mat_2026.webp',
      ],
      isCampaignFeatured: true,
      isActive: true,
      isDeleted: false,
    },
    {
      id: 'prod_p5_kalem_set_02',
      sellerOrgId: storeOrgId,
      sellerCity: 'Aksaray',
      sellerDistrict: 'Merkez',
      shipsNationwide: false,
      resourceId: null,
      title: 'Sınav Odaklanma Fosforlu Kalem & Kronometre Seti',
      description: 'Sessiz kütüphane kullanımına uygun masaüstü çalışma seti.',
      category: STORE_PRODUCT_CATEGORIES.STATIONERY,
      sku: 'ANADOLU-STAT-02',
      price: 185,
      compareAtPrice: 220,
      stockQuantity: 28,
      criticalStockThreshold: 5,
      imageUrls: [
        'https://storage.googleapis.com/demo-egitim-bucket/store/kalem_set_02.webp',
      ],
      isCampaignFeatured: false,
      isActive: true,
      isDeleted: false,
    },
  ];

  // 3. library_seats — Kütüphane çalışma masaları
  const librarySeats = [
    {
      id: 'seat_p5_a01',
      orgId: libraryOrgId,
      branchId: null,
      city: 'Aksaray',
      district: 'Merkez',
      zoneName: 'Sessiz Kabin Bölgesi',
      seatCode: 'A-01',
      features: ['power_outlet', 'silent_zone', 'individual_cabin', 'wifi'],
      hourlyPrice: 45,
      dailyPrice: 220,
      currentStatus: 'available',
      isActive: true,
      updatedAt: nowTs,
    },
    {
      id: 'seat_p5_a02',
      orgId: libraryOrgId,
      branchId: null,
      city: 'Aksaray',
      district: 'Merkez',
      zoneName: 'Sessiz Kabin Bölgesi',
      seatCode: 'A-02',
      features: ['power_outlet', 'silent_zone', 'reading_lamp', 'wifi'],
      hourlyPrice: 45,
      dailyPrice: 220,
      currentStatus: 'available',
      isActive: true,
      updatedAt: nowTs,
    },
  ];

  // 4. courses — Ödeme akışı için örnek ücretli online kurs
  const courses = [
    {
      id: 'course_p5_tyt_kamp_01',
      orgId: instOrgId,
      contextType: 'institution',
      instructorId: coachUid,
      title: 'TYT Matematik Problemler & Hız Kampı',
      description: '12 derslik yoğunlaştırılmış yeni nesil problem kampı.',
      thumbnailUrl:
        'https://storage.googleapis.com/demo-egitim-bucket/courses/tyt_kamp.webp',
      levelId: 'level-yks-tyt',
      subjectId: 'subj-tyt-mat',
      courseType: COURSE_TYPES.RECORDED,
      price: 590,
      totalLessons: 12,
      totalDurationMinutes: 480,
      status: 'published',
      isDeleted: false,
    },
  ];

  // 5. coupons — Ekosistem indirim kuponları
  const coupons = [
    {
      id: 'cpn_yks2026',
      orgId: null,
      code: 'YKS2026',
      name: '2026 YKS %15 Ekosistem İndirimi',
      discountType: 'percentage',
      discountValue: 15,
      applicableTo: 'all',
      maxUsage: 1000,
      currentUsage: 4,
      startsAt: nowTs,
      endsAt: nextYearTs,
      isActive: true,
      createdAt: nowTs,
    },
    {
      id: 'cpn_hosgeldin50',
      orgId: storeOrgId,
      code: 'HOSGELDIN50',
      name: 'Mağaza İlk Siparişe Özel 50 TL İndirim',
      discountType: 'fixed',
      discountValue: 50,
      applicableTo: 'store_order',
      maxUsage: 300,
      currentUsage: 2,
      startsAt: nowTs,
      endsAt: nextYearTs,
      isActive: true,
      createdAt: nowTs,
    },
  ];

  // 6. store_orders — Örnek mağaza siparişi
  const storeOrders = [
    {
      id: 'ord_p5_demo_01',
      orderNumber: 'ORD-2026-P501',
      buyerUserId: studentUid,
      beneficiaryStudentId: studentUid,
      autoSyncToStudentBooks: true,
      sellerOrgId: storeOrgId,
      items: [
        {
          productId: 'prod_p5_tyt_mat_01',
          resourceId: 'res-tyt-mat-sb-01',
          title: 'TYT Matematik Yeni Nesil Soru Bankası (2026 Baskı)',
          sku: 'ANADOLU-TYT-MAT-2026',
          quantity: 1,
          unitPrice: 340,
          lineTotal: 340,
        },
      ],
      subtotalAmount: 340,
      discountAmount: 50,
      shippingAmount: 49,
      totalAmount: 339,
      commissionAmount: 33.9,
      couponCode: 'HOSGELDIN50',
      deliveryMethod: 'store_pickup',
      shippingAddress: null,
      cargoCompany: null,
      cargoTrackingCode: 'PKP-5019-AX',
      paymentProvider: 'emulator_mock',
      paymentStatus: 'paid',
      orderStatus: 'paid',
    },
  ];

  // 7. payout_accruals — Hakediş onay kuyruğu örnekleri (accrued & approved)
  const payoutAccruals = [
    {
      id: 'acc_p5_store_01',
      payeeType: PAYEE_TYPES.BOOKSTORE,
      payeeUserId: null,
      payeeOrgId: storeOrgId,
      sourceType: 'store_order',
      sourceId: 'ord_p5_demo_01',
      grossAmount: 339,
      platformCommission: 33.9,
      netPayableAmount: 305.1,
      payoutStatus: 'accrued',
      paidAt: null,
      createdAt: nowTs,
    },
    {
      id: 'acc_p5_library_02',
      payeeType: 'library',
      payeeUserId: null,
      payeeOrgId: libraryOrgId,
      sourceType: 'library_reservation',
      sourceId: 'res_p5_demo_02',
      grossAmount: 220,
      platformCommission: 22,
      netPayableAmount: 198,
      payoutStatus: 'approved',
      paidAt: null,
      createdAt: nowTs,
    },
  ];

  // 8. abandoned_carts — Terk edilmiş & kurtarılmış sepet örnekleri (TTL zorunlu)
  const abandonedCarts = [
    {
      id: 'cart_p5_abandoned_01',
      orgId: storeOrgId,
      userId: studentUid,
      contactEmail: 'demo.ogrenci@egitim.local',
      contactPhone: null,
      items: [
        {
          productId: 'prod_p5_kalem_set_02',
          resourceId: null,
          title: 'Sınav Odaklanma Fosforlu Kalem & Kronometre Seti',
          sku: 'ANADOLU-STAT-02',
          quantity: 1,
          unitPrice: 185,
          lineTotal: 185,
        },
      ],
      subtotalAmount: 185,
      currency: 'TRY',
      recoveryCouponId: 'cpn_hosgeldin50',
      reminderCount: 1,
      lastReminderSentAt: nowTs,
      reminderChannelsUsed: ['in_app'],
      status: 'abandoned',
      recoveredOrderId: null,
      abandonedAt: nowTs,
      updatedAt: nowTs,
      expiresAt: ttl30DaysTs,
    },
    {
      id: 'cart_p5_recovered_02',
      orgId: storeOrgId,
      userId: studentUid,
      contactEmail: 'demo.ogrenci@egitim.local',
      contactPhone: null,
      items: [
        {
          productId: 'prod_p5_tyt_mat_01',
          resourceId: 'res-tyt-mat-sb-01',
          title: 'TYT Matematik Yeni Nesil Soru Bankası (2026 Baskı)',
          sku: 'ANADOLU-TYT-MAT-2026',
          quantity: 1,
          unitPrice: 340,
          lineTotal: 340,
        },
      ],
      subtotalAmount: 340,
      currency: 'TRY',
      recoveryCouponId: 'cpn_hosgeldin50',
      reminderCount: 1,
      lastReminderSentAt: nowTs,
      reminderChannelsUsed: ['in_app'],
      status: 'recovered',
      recoveredOrderId: 'ord_p5_demo_01',
      abandonedAt: nowTs,
      updatedAt: nowTs,
      expiresAt: ttl30DaysTs,
    },
  ];

  // 9. communication_logs (channel: 'payment') — Örnek doğrulanmış ödeme oturumu
  const communicationLogs = [
    {
      id: 'pay_p5_demo_session_01',
      orgId: storeOrgId,
      userId: studentUid,
      channel: 'payment',
      direction: 'outbound',
      templateName: 'store_order',
      recipientAddress: 'emulator_mock',
      deliveryStatus: 'paid',
      providerMessageId: 'mock_tx_p5_01',
      payloadSummary: {
        merchantOid: 'pay_p5_demo_session_01',
        provider: 'emulator_mock',
        paymentType: 'store_order',
        referenceId: 'ord_p5_demo_01',
        buyerUserId: studentUid,
        orgId: storeOrgId,
        grossAmount: 389,
        discountAmount: 50,
        netChargedAmount: 339,
        couponCode: 'HOSGELDIN50',
        commissionRatePercent: 10,
      },
      errorMessage: null,
      createdAt: nowTs,
      expiresAt: ttl30DaysTs,
    },
  ];

  return {
    systemSettings,
    storeProducts,
    librarySeats,
    courses,
    coupons,
    storeOrders,
    payoutAccruals,
    abandonedCarts,
    communicationLogs,
  };
}

function summarizeBundleCounts(
  bundle: Phase5SeedBundle
): Record<string, number> {
  return {
    system_settings: bundle.systemSettings.length,
    store_products: bundle.storeProducts.length,
    library_seats: bundle.librarySeats.length,
    courses: bundle.courses.length,
    coupons: bundle.coupons.length,
    store_orders: bundle.storeOrders.length,
    payout_accruals: bundle.payoutAccruals.length,
    abandoned_carts: bundle.abandonedCarts.length,
    communication_logs: bundle.communicationLogs.length,
  };
}

export async function runPhase5Seed(
  argv = process.argv.slice(2)
): Promise<void> {
  const options = parsePhase5CliArgs(argv);
  enforcePhase5ProductionGuard(options);

  const bundle = buildPhase5SeedBundle();
  const counts = summarizeBundleCounts(bundle);
  const totalDocs = Object.values(counts).reduce((sum, n) => sum + n, 0);

  if (options.dryRun) {
    console.log('==========================================================');
    console.log(' FAZ 5 KAPANIŞ B2B & ÖDEME SEED — DRY-RUN RAPORU (YAZMA YOK)');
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

  for (const setting of bundle.systemSettings) {
    batch.set(db.collection('system_settings').doc(setting.id), setting, {
      merge: true,
    });
  }
  for (const prod of bundle.storeProducts) {
    batch.set(
      db.collection('store_products').doc(prod.id),
      {
        ...prod,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const seat of bundle.librarySeats) {
    batch.set(db.collection('library_seats').doc(seat.id), seat, { merge: true });
  }
  for (const course of bundle.courses) {
    batch.set(
      db.collection('courses').doc(course.id),
      {
        ...course,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const cpn of bundle.coupons) {
    batch.set(db.collection('coupons').doc(cpn.id), cpn, { merge: true });
  }
  for (const ord of bundle.storeOrders) {
    batch.set(
      db.collection('store_orders').doc(ord.id),
      {
        ...ord,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  for (const acc of bundle.payoutAccruals) {
    batch.set(db.collection('payout_accruals').doc(acc.id), acc, { merge: true });
  }
  for (const cart of bundle.abandonedCarts) {
    batch.set(db.collection('abandoned_carts').doc(cart.id), cart, {
      merge: true,
    });
  }
  for (const log of bundle.communicationLogs) {
    batch.set(db.collection('communication_logs').doc(log.id), log, {
      merge: true,
    });
  }

  await batch.commit();

  console.log('==========================================================');
  console.log(' FAZ 5 KAPANIŞ B2B & ÖDEME SEED BAŞARIYLA TAMAMLANDI');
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
  process.argv[1]?.replace(/\\/g, '/').endsWith('run-phase5-seed.ts');

if (isDirectCliExecution) {
  runPhase5Seed().catch((err: unknown) => {
    console.error('[run-phase5-seed HATA]', err);
    process.exit(1);
  });
}
