// FILE: functions/src/payments/payment-checkout.functions.ts
import { createHmac, randomBytes } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { getServerSecret } from '../config/server-secrets.js';
import { db } from '../infra/firebase-admin.js';
import {
  buildIyzicoAuthorizationHeader,
  calculateCouponDiscount,
  roundCurrency,
} from './payment-math.js';
import {
  assertItemOwnedByPlatform,
  isAllowedFirstPartyPaymentType,
  type FirstPartyPaymentType,
} from './platform-ownership.js';

const REGION = 'europe-west1';
const SESSION_TTL_DAYS = 90;

export type PaymentCheckoutType = FirstPartyPaymentType;

export type PaymentGatewayProvider = 'paytr' | 'iyzico' | 'emulator_mock';

export interface ValidateCouponCodeInput {
  code?: unknown;
  applicableTo?: unknown;
  orgId?: unknown;
  grossAmount?: unknown;
}

export interface ValidateCouponCodeResult {
  valid: boolean;
  couponId: string | null;
  code: string;
  name: string | null;
  discountType: string | null;
  discountValue: number;
  applicableTo: string | null;
  discountAmount: number;
  finalAmount: number;
  reasonCode: string | null;
  message: string | null;
}

export interface CreatePaymentCheckoutSessionInput {
  paymentType?: unknown;
  provider?: unknown;
  referenceId?: unknown;
  amount?: unknown;
  couponCode?: unknown;
  meta?: unknown;
}

export interface CreatePaymentCheckoutSessionResult {
  merchantOid: string;
  paymentType: PaymentCheckoutType;
  provider: PaymentGatewayProvider;
  gatewayMode: 'live' | 'emulator_mock';
  token: string;
  iframeUrl: string | null;
  redirectUrl: string | null;
  grossAmount: number;
  discountAmount: number;
  finalAmount: number;
  appliedCouponCode: string | null;
  currency: 'TRY';
}

function isEmulatorRuntime(): boolean {
  return (
    process.env.FUNCTIONS_EMULATOR === 'true' ||
    Boolean(process.env.FIRESTORE_EMULATOR_HOST)
  );
}

function buildMerchantOid(paymentType: PaymentCheckoutType): string {
  const prefixMap: Record<PaymentCheckoutType, string> = {
    wallet_topup: 'WLT',
    b2b_subscription_invoice: 'SUB',
    platform_online_course: 'CRS',
    platform_event: 'EVT',
  };
  const tsPart = Date.now().toString(36).toUpperCase();
  const rndPart = randomBytes(4).toString('hex').toUpperCase();
  // PayTR merchant_oid yalnızca alfanümerik karakterler kabul eder
  return `FOA${prefixMap[paymentType]}${tsPart}${rndPart}`;
}

function extractClientIp(
  headers: Record<string, string | string[] | undefined> | undefined
): string {
  const fwd = headers?.['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.split(',')[0].trim();
  }
  return '127.0.0.1';
}

function parseTimestampMillis(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

async function loadFinancialSettings(): Promise<{
  activeProvider: PaymentGatewayProvider;
  checkoutEnabled: boolean;
  minWalletTopUpAmount: number;
  subscriptionMonthlyBasePrice: number;
}> {
  const snap = await db.collection('system_settings').doc('financial').get();
  const cfg = (snap.data()?.config ?? {}) as Record<string, unknown>;
  const providerRaw = String(cfg.activeProvider ?? 'paytr');
  const activeProvider: PaymentGatewayProvider =
    providerRaw === 'iyzico'
      ? 'iyzico'
      : providerRaw === 'emulator_mock'
        ? 'emulator_mock'
        : 'paytr';

  const minTopUp =
    typeof cfg.minWalletTopUpAmount === 'number' && cfg.minWalletTopUpAmount >= 10
      ? cfg.minWalletTopUpAmount
      : 100;

  return {
    activeProvider,
    checkoutEnabled: cfg.checkoutEnabled !== false,
    minWalletTopUpAmount: minTopUp,
    subscriptionMonthlyBasePrice:
      typeof cfg.subscriptionMonthlyBasePrice === 'number'
        ? cfg.subscriptionMonthlyBasePrice
        : 2490,
  };
}

interface VerifiedCouponRecord {
  couponId: string;
  code: string;
  name: string;
  discountType: string;
  discountValue: number;
  applicableTo: string;
  discountAmount: number;
  finalAmount: number;
}

async function evaluateCouponOnServer(params: {
  rawCode: string;
  applicableTo: string;
  orgId: string | null;
  grossAmount: number;
}): Promise<
  | { ok: true; coupon: VerifiedCouponRecord }
  | { ok: false; reasonCode: string; message: string }
> {
  const code = params.rawCode.trim().toUpperCase();
  if (!code || code.length < 3 || code.length > 40) {
    return {
      ok: false,
      reasonCode: 'INVALID_FORMAT',
      message: 'Kupon kodu 3 ile 40 karakter arasında olmalıdır.',
    };
  }

  // Kuponlar yalnızca 1. taraf platform tahsilat kanallarında geçerlidir
  if (
    params.applicableTo !== 'all' &&
    !isAllowedFirstPartyPaymentType(params.applicableTo)
  ) {
    return {
      ok: false,
      reasonCode: 'DIRECT_PAYMENT_ONLY_FOR_PLATFORM_ITEMS',
      message:
        'Kupon kodları yalnızca FocusON Akademi 1. taraf ödemelerinde (cüzdan, B2B SaaS aboneliği, platform eğitim ve etkinlikleri) kullanılabilir.',
    };
  }

  const snap = await db
    .collection('coupons')
    .where('code', '==', code)
    .limit(5)
    .get();

  if (snap.empty) {
    return {
      ok: false,
      reasonCode: 'COUPON_NOT_FOUND',
      message: 'Girilen kupon kodu bulunamadı.',
    };
  }

  const matchedDoc =
    snap.docs.find((d) => {
      const cOrg = d.data().orgId ?? null;
      return cOrg === params.orgId || cOrg === null;
    }) ?? snap.docs[0];

  const cData = matchedDoc.data();
  if (cData.isActive !== true) {
    return {
      ok: false,
      reasonCode: 'COUPON_INACTIVE',
      message: 'Bu kupon kodu şu anda aktif değil.',
    };
  }

  const nowMs = Date.now();
  const startsAtMs = parseTimestampMillis(cData.startsAt);
  const endsAtMs = parseTimestampMillis(cData.endsAt);

  if (startsAtMs !== null && nowMs < startsAtMs) {
    return {
      ok: false,
      reasonCode: 'COUPON_NOT_STARTED',
      message: 'Bu kupon kodunun geçerlilik dönemi henüz başlamadı.',
    };
  }
  if (endsAtMs !== null && nowMs > endsAtMs) {
    return {
      ok: false,
      reasonCode: 'COUPON_EXPIRED',
      message: 'Bu kupon kodunun süresi dolmuş.',
    };
  }

  const maxUsage =
    typeof cData.maxUsage === 'number' && Number.isFinite(cData.maxUsage)
      ? cData.maxUsage
      : null;
  const currentUsage = Number(cData.currentUsage ?? 0);
  if (maxUsage !== null && currentUsage >= maxUsage) {
    return {
      ok: false,
      reasonCode: 'COUPON_USAGE_LIMIT_REACHED',
      message: 'Bu kupon kodunun kullanım limiti dolmuştur.',
    };
  }

  const couponOrgId =
    typeof cData.orgId === 'string' && cData.orgId.trim().length > 0
      ? cData.orgId.trim()
      : null;
  if (couponOrgId !== null && couponOrgId !== params.orgId) {
    return {
      ok: false,
      reasonCode: 'COUPON_ORG_MISMATCH',
      message: 'Bu kupon kodu yalnızca tanımlı kurumda geçerlidir.',
    };
  }

  const applicableTo = String(cData.applicableTo ?? 'all');
  if (
    applicableTo !== 'all' &&
    params.applicableTo !== 'all' &&
    applicableTo !== params.applicableTo
  ) {
    return {
      ok: false,
      reasonCode: 'COUPON_SCOPE_MISMATCH',
      message: 'Bu kupon kodu seçili ödeme türünde geçerli değildir.',
    };
  }

  const discountType = String(cData.discountType ?? 'percentage');
  const discountValue = Number(cData.discountValue ?? 0);
  const { discountAmount, finalAmount } = calculateCouponDiscount({
    grossAmount: Math.max(0, params.grossAmount),
    discountType,
    discountValue,
  });

  return {
    ok: true,
    coupon: {
      couponId: matchedDoc.id,
      code,
      name: String(cData.name ?? code),
      discountType,
      discountValue,
      applicableTo,
      discountAmount,
      finalAmount,
    },
  };
}

/**
 * 1) validateCouponCode — Sunucu taraflı 1. taraf kupon doğrulama (Zero-Trust)
 */
export const validateCouponCode = onCall(
  { region: REGION, maxInstances: 20 },
  async (request): Promise<ValidateCouponCodeResult> => {
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'Kupon doğrulamak için oturum açmalısınız.'
      );
    }

    const input = (request.data ?? {}) as ValidateCouponCodeInput;
    const rawCode = typeof input.code === 'string' ? input.code : '';
    const applicableTo =
      typeof input.applicableTo === 'string' && input.applicableTo.trim()
        ? input.applicableTo.trim()
        : 'all';
    const orgId =
      typeof input.orgId === 'string' && input.orgId.trim()
        ? input.orgId.trim()
        : null;
    const grossAmount =
      typeof input.grossAmount === 'number' && Number.isFinite(input.grossAmount)
        ? Math.max(0, input.grossAmount)
        : 0;

    const evaluated = await evaluateCouponOnServer({
      rawCode,
      applicableTo,
      orgId,
      grossAmount,
    });

    if (!evaluated.ok) {
      return {
        valid: false,
        couponId: null,
        code: rawCode.trim().toUpperCase(),
        name: null,
        discountType: null,
        discountValue: 0,
        applicableTo: null,
        discountAmount: 0,
        finalAmount: roundCurrency(grossAmount),
        reasonCode: evaluated.reasonCode,
        message: evaluated.message,
      };
    }

    return {
      valid: true,
      couponId: evaluated.coupon.couponId,
      code: evaluated.coupon.code,
      name: evaluated.coupon.name,
      discountType: evaluated.coupon.discountType,
      discountValue: evaluated.coupon.discountValue,
      applicableTo: evaluated.coupon.applicableTo,
      discountAmount: evaluated.coupon.discountAmount,
      finalAmount: evaluated.coupon.finalAmount,
      reasonCode: null,
      message: null,
    };
  }
);

async function requestPaytrIframeToken(params: {
  merchantId: string;
  merchantKey: string;
  merchantSalt: string;
  merchantOid: string;
  userIp: string;
  email: string;
  paymentAmountKurus: number;
  userName: string;
  userAddress: string;
  userPhone: string;
  basketTitle: string;
  merchantOkUrl: string;
  merchantFailUrl: string;
}): Promise<{ token: string; iframeUrl: string }> {
  const userBasketJson = JSON.stringify([
    [params.basketTitle.slice(0, 60), (params.paymentAmountKurus / 100).toFixed(2), 1],
  ]);
  const userBasketB64 = Buffer.from(userBasketJson, 'utf8').toString('base64');
  const noInstallment = '0';
  const maxInstallment = '0';
  const currency = 'TL';
  const testMode = process.env.PAYTR_TEST_MODE === '1' ? '1' : '0';

  const hashStr =
    params.merchantId +
    params.userIp +
    params.merchantOid +
    params.email +
    String(params.paymentAmountKurus) +
    userBasketB64 +
    noInstallment +
    maxInstallment +
    currency +
    testMode;

  const paytrToken = createHmac('sha256', params.merchantKey)
    .update(hashStr + params.merchantSalt, 'utf8')
    .digest('base64');

  const formBody = new URLSearchParams({
    merchant_id: params.merchantId,
    user_ip: params.userIp,
    merchant_oid: params.merchantOid,
    email: params.email,
    payment_amount: String(params.paymentAmountKurus),
    paytr_token: paytrToken,
    user_basket: userBasketB64,
    debug_on: testMode,
    no_installment: noInstallment,
    max_installment: maxInstallment,
    user_name: params.userName,
    user_address: params.userAddress,
    user_phone: params.userPhone,
    merchant_ok_url: params.merchantOkUrl,
    merchant_fail_url: params.merchantFailUrl,
    timeout_limit: '30',
    currency,
    test_mode: testMode,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch('https://www.paytr.com/odeme/api/get-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody.toString(),
      signal: controller.signal,
    });
    const json = (await resp.json()) as {
      status?: string;
      token?: string;
      reason?: string;
    };
    if (json.status !== 'success' || !json.token) {
      throw new HttpsError(
        'unavailable',
        `PayTR ödeme oturumu başlatılamadı: ${json.reason ?? 'Bilinmeyen hata'}`
      );
    }
    return {
      token: json.token,
      iframeUrl: `https://www.paytr.com/odeme/guvenli/${json.token}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function requestIyzicoCheckoutForm(params: {
  apiKey: string;
  secretKey: string;
  merchantOid: string;
  amountTry: number;
  email: string;
  userId: string;
  firstName: string;
  lastName: string;
  phone: string;
  city: string;
  address: string;
  userIp: string;
  basketTitle: string;
  callbackUrl: string;
}): Promise<{ token: string; redirectUrl: string }> {
  const baseUrl =
    process.env.IYZICO_BASE_URL?.trim() || 'https://sandbox-api.iyzipay.com';
  const uriPath = '/payment/iyzipos/checkoutform/initialize/auth/ecom';
  const randomKey = `${Date.now()}${randomBytes(4).toString('hex')}`;
  const priceStr = params.amountTry.toFixed(2);

  const bodyObj = {
    locale: 'tr',
    conversationId: params.merchantOid,
    price: priceStr,
    paidPrice: priceStr,
    currency: 'TRY',
    basketId: params.merchantOid,
    paymentGroup: 'PRODUCT',
    callbackUrl: params.callbackUrl,
    buyer: {
      id: params.userId,
      name: params.firstName || 'FocusON',
      surname: params.lastName || 'Kullanici',
      gsmNumber: params.phone || '+905000000000',
      email: params.email,
      identityNumber: '11111111111',
      registrationAddress: params.address || 'Istanbul, Turkiye',
      ip: params.userIp,
      city: params.city || 'Istanbul',
      country: 'Turkey',
    },
    shippingAddress: {
      contactName: `${params.firstName} ${params.lastName}`.trim() || 'FocusON',
      city: params.city || 'Istanbul',
      country: 'Turkey',
      address: params.address || 'Istanbul, Turkiye',
    },
    billingAddress: {
      contactName: `${params.firstName} ${params.lastName}`.trim() || 'FocusON',
      city: params.city || 'Istanbul',
      country: 'Turkey',
      address: params.address || 'Istanbul, Turkiye',
    },
    basketItems: [
      {
        id: params.merchantOid,
        name: params.basketTitle.slice(0, 64),
        category1: 'Egitim',
        itemType: 'VIRTUAL',
        price: priceStr,
      },
    ],
  };

  const requestBody = JSON.stringify(bodyObj);
  const authHeader = buildIyzicoAuthorizationHeader({
    apiKey: params.apiKey,
    secretKey: params.secretKey,
    randomKey,
    uriPath,
    requestBody,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(`${baseUrl}${uriPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
        'x-iyzi-rnd': randomKey,
      },
      body: requestBody,
      signal: controller.signal,
    });
    const json = (await resp.json()) as {
      status?: string;
      token?: string;
      paymentPageUrl?: string;
      errorMessage?: string;
    };
    if (json.status !== 'success' || !json.token || !json.paymentPageUrl) {
      throw new HttpsError(
        'unavailable',
        `iyzico ödeme oturumu başlatılamadı: ${json.errorMessage ?? 'Bilinmeyen hata'}`
      );
    }
    return {
      token: json.token,
      redirectUrl: json.paymentPageUrl,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * 2) createPaymentCheckoutSession — YALNIZCA 1. Taraf FocusON Akademi Ödemeleri İçin Zero-Trust Oturum Başlatıcı
 * İzin verilen 4 kalem:
 *   - wallet_topup
 *   - b2b_subscription_invoice
 *   - platform_online_course (sunucuda 1. taraf HQ/SuperAdmin sahipliği doğrulanır)
 *   - platform_event (sunucuda 1. taraf HQ/SuperAdmin sahipliği doğrulanır)
 *
 * Üçüncü taraf mağaza siparişleri, kütüphane rezervasyonları veya üçüncü taraf kurs/etkinlikler
 * kesinlikle reddedilir (DIRECT_PAYMENT_ONLY_FOR_PLATFORM_ITEMS).
 */
export const createPaymentCheckoutSession = onCall(
  {
    region: REGION,
    maxInstances: 20,
  },
  async (request): Promise<CreatePaymentCheckoutSessionResult> => {
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'Ödeme oturumu başlatmak için giriş yapmalısınız.'
      );
    }

    const uid = request.auth.uid;
    const input = (request.data ?? {}) as CreatePaymentCheckoutSessionInput;

    const rawPaymentType = String(input.paymentType ?? '').trim();
    if (!isAllowedFirstPartyPaymentType(rawPaymentType)) {
      throw new HttpsError(
        'failed-precondition',
        'DIRECT_PAYMENT_ONLY_FOR_PLATFORM_ITEMS: FocusON Akademi çevrimiçi ödeme ağ geçidi yalnızca 1. taraf platform tahsilatları (cüzdan yükleme, B2B SaaS aboneliği, FocusON Akademi kursları ve platform etkinlikleri) için kullanılabilir.'
      );
    }
    const paymentType: PaymentCheckoutType = rawPaymentType;

    const financialSettings = await loadFinancialSettings();
    if (!financialSettings.checkoutEnabled) {
      throw new HttpsError(
        'failed-precondition',
        'Ödeme sistemi geçici olarak bakım modundadır.'
      );
    }

    const requestedProvider = String(input.provider ?? '').trim();
    const provider: PaymentGatewayProvider =
      requestedProvider === 'iyzico'
        ? 'iyzico'
        : requestedProvider === 'paytr'
          ? 'paytr'
          : requestedProvider === 'emulator_mock'
            ? 'emulator_mock'
            : financialSettings.activeProvider;

    const referenceId =
      typeof input.referenceId === 'string' ? input.referenceId.trim() : '';
    const rawCouponCode =
      typeof input.couponCode === 'string' ? input.couponCode.trim() : '';

    // Kullanıcı profili (alıcı bilgileri için)
    const userSnap = await db.collection('users').doc(uid).get();
    const userData = userSnap.data() ?? {};
    const buyerEmail =
      (typeof request.auth.token.email === 'string' && request.auth.token.email) ||
      (typeof userData.email === 'string' && userData.email) ||
      'kullanici@omernasuhakademi.com';
    const firstName = String(userData.firstName ?? 'FocusON');
    const lastName = String(userData.lastName ?? 'Kullanici');
    const buyerPhone = String(userData.phone ?? '+905000000000');
    const buyerCity = String(userData.city ?? 'Istanbul');

    let grossAmount = 0;
    let orgId: string | null = null;
    let basketTitle = 'FocusON Akademi Platform Ödemesi';
    let resolvedReferenceId = referenceId;
    const fulfillmentMeta: Record<string, unknown> = {};

    // =========================================================================
    // 4 İZİNLİ 1. TARAF ÖDEME TÜRÜ İÇİN SUNUCU TARAFI TUTAR & SAHİPLİK DOĞRULAMA
    // =========================================================================
    if (paymentType === 'wallet_topup') {
      const requestedAmount = Number(input.amount ?? 0);
      const minAllowed = Math.max(10, financialSettings.minWalletTopUpAmount);
      if (
        !Number.isFinite(requestedAmount) ||
        requestedAmount < minAllowed ||
        requestedAmount > 50000
      ) {
        throw new HttpsError(
          'invalid-argument',
          `Cüzdan yükleme tutarı ${minAllowed} TL ile 50.000 TL arasında olmalıdır.`
        );
      }
      grossAmount = roundCurrency(requestedAmount);
      resolvedReferenceId = uid;
      basketTitle = `FocusON Sistem Cüzdanı Yükleme (${grossAmount} TL)`;
    } else if (paymentType === 'b2b_subscription_invoice') {
      if (!referenceId) {
        throw new HttpsError(
          'invalid-argument',
          'Abonelik faturası için subscriptionId (referenceId) zorunludur.'
        );
      }
      const subSnap = await db.collection('subscriptions').doc(referenceId).get();
      if (!subSnap.exists) {
        throw new HttpsError('not-found', 'Abonelik kaydı bulunamadı.');
      }
      const subData = subSnap.data() ?? {};
      orgId = typeof subData.orgId === 'string' ? subData.orgId : null;

      // Kurum yöneticisi veya bireysel abone doğrulaması
      const isSubscriberOwner = subData.userId === uid;
      let isOrgAdmin = false;
      if (orgId) {
        const memSnap = await db
          .collection('memberships')
          .doc(`${orgId}_${uid}`)
          .get();
        const memData = memSnap.data();
        const roleId = String(memData?.roleId ?? '');
        isOrgAdmin =
          memSnap.exists &&
          memData?.status === 'active' &&
          [
            'institution_admin',
            'library_admin',
            'store_admin',
            'publisher_admin',
            'super_admin',
            'hq_admin',
          ].includes(roleId);
      }
      const isAdminClaim =
        request.auth.token.isSuperAdmin === true ||
        request.auth.token.isHqAdmin === true;

      if (!isSubscriberOwner && !isOrgAdmin && !isAdminClaim) {
        throw new HttpsError(
          'permission-denied',
          'Bu abonelik faturasını ödeme yetkiniz bulunmuyor.'
        );
      }

      const activeStudentQuota = Math.max(1, Number(subData.activeStudentQuota ?? 50));
      const seatQuota = Math.max(0, Number(subData.seatQuota ?? 0));
      const computedPrice =
        typeof subData.invoiceAmount === 'number' && subData.invoiceAmount > 0
          ? Number(subData.invoiceAmount)
          : roundCurrency(
              financialSettings.subscriptionMonthlyBasePrice +
                Math.max(0, activeStudentQuota - 50) * 15 +
                seatQuota * 10
            );
      grossAmount = computedPrice;
      basketTitle = `FocusON SaaS Abonelik (${String(subData.planCode ?? 'Kurumsal')})`;
      fulfillmentMeta.subscriptionId = referenceId;
      fulfillmentMeta.orgId = orgId;
    } else if (paymentType === 'platform_online_course') {
      if (!referenceId) {
        throw new HttpsError(
          'invalid-argument',
          'Platform eğitimi ödemesi için courseId (referenceId) zorunludur.'
        );
      }
      const courseSnap = await db.collection('courses').doc(referenceId).get();
      if (!courseSnap.exists) {
        throw new HttpsError('not-found', 'Eğitim bulunamadı.');
      }
      const cData = (courseSnap.data() ?? {}) as Record<string, unknown>;
      if (cData.isDeleted === true || cData.status !== 'published') {
        throw new HttpsError(
          'failed-precondition',
          'Bu eğitim şu anda kayıt kabul etmiyor.'
        );
      }

      // Zero-Trust 1. taraf sahiplik kontrolü (üçüncü taraf eğitmen/kurum kurslarını kesinlikle reddeder)
      await assertItemOwnedByPlatform(cData, 'instructorId');

      const price = roundCurrency(Number(cData.price ?? 0));
      if (price <= 0) {
        throw new HttpsError(
          'failed-precondition',
          'Ücretsiz eğitimler doğrudan kayıt ile açılabilir.'
        );
      }

      const existingEnr = await db
        .collection('course_enrollments')
        .doc(`${referenceId}_${uid}`)
        .get();
      if (existingEnr.exists) {
        const existingStatus = String(existingEnr.data()?.status ?? 'active');
        if (existingStatus === 'active') {
          throw new HttpsError(
            'already-exists',
            'Bu eğitime zaten kayıtlısınız.'
          );
        }
      }

      grossAmount = price;
      orgId = null;
      basketTitle = `FocusON Akademi Eğitimi: ${String(cData.title ?? referenceId)}`;
      fulfillmentMeta.courseId = referenceId;
      fulfillmentMeta.courseTitle = String(cData.title ?? '');
    } else if (paymentType === 'platform_event') {
      if (!referenceId) {
        throw new HttpsError(
          'invalid-argument',
          'Platform etkinliği bileti için eventId (referenceId) zorunludur.'
        );
      }
      const eventSnap = await db.collection('academy_events').doc(referenceId).get();
      if (!eventSnap.exists) {
        throw new HttpsError('not-found', 'Etkinlik bulunamadı.');
      }
      const evData = (eventSnap.data() ?? {}) as Record<string, unknown>;
      if (evData.status !== 'published') {
        throw new HttpsError(
          'failed-precondition',
          'Bu etkinlik şu anda bilet satışına açık değil.'
        );
      }

      // Zero-Trust 1. taraf sahiplik kontrolü (üçüncü taraf kurum/koç etkinliklerini kesinlikle reddeder)
      await assertItemOwnedByPlatform(evData, 'organizerId');

      const ticketPrice = roundCurrency(Number(evData.ticketPrice ?? 0));
      if (ticketPrice <= 0) {
        throw new HttpsError(
          'failed-precondition',
          'Ücretsiz etkinliklere doğrudan kayıt olabilirsiniz.'
        );
      }

      const currentRegistered = Number(evData.registeredCount ?? 0);
      const capacity =
        typeof evData.capacity === 'number' && Number.isFinite(evData.capacity)
          ? evData.capacity
          : null;
      if (capacity !== null && currentRegistered >= capacity) {
        throw new HttpsError(
          'resource-exhausted',
          'Etkinlik kontenjanı dolmuştur.'
        );
      }

      const existingReg = await db
        .collection('event_registrations')
        .doc(`${referenceId}_${uid}`)
        .get();
      if (
        existingReg.exists &&
        String(existingReg.data()?.rsvpStatus ?? '') !== 'cancelled'
      ) {
        throw new HttpsError(
          'already-exists',
          'Bu etkinlik için aktif bir biletiniz zaten mevcut.'
        );
      }

      grossAmount = ticketPrice;
      orgId = null;
      basketTitle = `FocusON Etkinlik Bileti: ${String(evData.title ?? referenceId)}`;
      fulfillmentMeta.eventId = referenceId;
      fulfillmentMeta.eventTitle = String(evData.title ?? '');
    }

    // Kupon indirimi sunucu tarafında uygulanır
    let discountAmount = 0;
    let finalAmount = grossAmount;
    let appliedCouponId: string | null = null;
    let appliedCouponCode: string | null = null;

    if (rawCouponCode) {
      const couponCheck = await evaluateCouponOnServer({
        rawCode: rawCouponCode,
        applicableTo: paymentType,
        orgId,
        grossAmount,
      });
      if (!couponCheck.ok) {
        throw new HttpsError('failed-precondition', couponCheck.message);
      }
      discountAmount = couponCheck.coupon.discountAmount;
      finalAmount = couponCheck.coupon.finalAmount;
      appliedCouponId = couponCheck.coupon.couponId;
      appliedCouponCode = couponCheck.coupon.code;
    }

    if (finalAmount < 1) {
      throw new HttpsError(
        'failed-precondition',
        'Ödenecek tutar en az 1 TL olmalıdır.'
      );
    }

    const merchantOid = buildMerchantOid(paymentType);
    const appOrigin =
      process.env.APP_PUBLIC_ORIGIN?.trim() || 'https://panel.omernasuhakademi.com';
    const userIp = extractClientIp(
      request.rawRequest?.headers as
        | Record<string, string | string[] | undefined>
        | undefined
    );

    const paytrMerchantId = getServerSecret('PAYTR_MERCHANT_ID') ?? '';
    const paytrMerchantKey = getServerSecret('PAYTR_MERCHANT_KEY') ?? '';
    const paytrMerchantSalt = getServerSecret('PAYTR_MERCHANT_SALT') ?? '';
    const iyzicoApiKey = getServerSecret('IYZICO_API_KEY') ?? '';
    const iyzicoSecretKey = getServerSecret('IYZICO_SECRET_KEY') ?? '';

    let gatewayMode: 'live' | 'emulator_mock' = 'emulator_mock';
    let resolvedProvider: PaymentGatewayProvider = provider;
    let token = `MOCK_${merchantOid}`;
    let iframeUrl: string | null = null;
    let redirectUrl: string | null = null;

    const hasPaytrSecrets = Boolean(
      paytrMerchantId && paytrMerchantKey && paytrMerchantSalt
    );
    const hasIyzicoSecrets = Boolean(iyzicoApiKey && iyzicoSecretKey);

    if (provider === 'paytr' && hasPaytrSecrets && !isEmulatorRuntime()) {
      const paytrRes = await requestPaytrIframeToken({
        merchantId: paytrMerchantId,
        merchantKey: paytrMerchantKey,
        merchantSalt: paytrMerchantSalt,
        merchantOid,
        userIp,
        email: buyerEmail,
        paymentAmountKurus: Math.round(finalAmount * 100),
        userName: `${firstName} ${lastName}`.trim(),
        userAddress: `${buyerCity}, Turkiye`,
        userPhone: buyerPhone,
        basketTitle,
        merchantOkUrl: `${appOrigin}/odeme/sonuc?status=success&oid=${merchantOid}`,
        merchantFailUrl: `${appOrigin}/odeme/sonuc?status=fail&oid=${merchantOid}`,
      });
      gatewayMode = 'live';
      resolvedProvider = 'paytr';
      token = paytrRes.token;
      iframeUrl = paytrRes.iframeUrl;
    } else if (provider === 'iyzico' && hasIyzicoSecrets && !isEmulatorRuntime()) {
      const projectId = process.env.GCLOUD_PROJECT || 'omernasuhakademi2';
      const callbackUrl = `https://${REGION}-${projectId}.cloudfunctions.net/handlePaymentGatewayWebhook?provider=iyzico&merchantOid=${merchantOid}`;
      const iyzicoRes = await requestIyzicoCheckoutForm({
        apiKey: iyzicoApiKey,
        secretKey: iyzicoSecretKey,
        merchantOid,
        amountTry: finalAmount,
        email: buyerEmail,
        userId: uid,
        firstName,
        lastName,
        phone: buyerPhone,
        city: buyerCity,
        address: `${buyerCity}, Turkiye`,
        userIp,
        basketTitle,
        callbackUrl,
      });
      gatewayMode = 'live';
      resolvedProvider = 'iyzico';
      token = iyzicoRes.token;
      redirectUrl = iyzicoRes.redirectUrl;
    } else if (!isEmulatorRuntime()) {
      throw new HttpsError(
        'failed-precondition',
        'Canlı ortamda seçili ödeme sağlayıcısının sunucu .env / secret anahtarları tanımlı değil.'
      );
    } else {
      gatewayMode = 'emulator_mock';
      resolvedProvider = 'emulator_mock';
      token = `MOCK_TOKEN_${merchantOid}`;
    }

    // Oturum kaydı mevcut şemadaki communication_logs koleksiyonuna TTL ile yazılır
    // 1. taraf doğrudan tahsilat: pazaryeri komisyonu ve 3. taraf hak edişi KESİNLİKLE 0'dır.
    const expiresAt = Timestamp.fromMillis(
      Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    await db
      .collection('communication_logs')
      .doc(merchantOid)
      .set({
        id: merchantOid,
        orgId,
        userId: uid,
        channel: 'payment',
        recipientAddress: buyerEmail,
        templateKey: `payment_${paymentType}`,
        payloadSummary: {
          merchantOid,
          paymentType,
          provider: resolvedProvider,
          gatewayMode,
          referenceId: resolvedReferenceId,
          grossAmount,
          discountAmount,
          netChargedAmount: finalAmount,
          currency: 'TRY',
          appliedCouponId,
          appliedCouponCode,
          platformCommissionRate: 0,
          platformCommissionAmount: 0,
          netPayoutAmount: 0,
          billingModel: 'first_party_direct',
          fulfillmentMeta,
          processedAt: null,
        },
        providerMessageId: token,
        deliveryStatus: 'initiated',
        errorMessage: null,
        expiresAt,
        createdAt: FieldValue.serverTimestamp(),
      });

    return {
      merchantOid,
      paymentType,
      provider: resolvedProvider,
      gatewayMode,
      token,
      iframeUrl,
      redirectUrl,
      grossAmount,
      discountAmount,
      finalAmount,
      appliedCouponCode,
      currency: 'TRY',
    };
  }
);
