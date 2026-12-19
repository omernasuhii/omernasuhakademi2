// FILE: functions/src/payments/payment-webhook.functions.ts
import { createHash } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { getServerSecret } from '../config/server-secrets.js';
import { db } from '../infra/firebase-admin.js';
import {
  buildIyzicoAuthorizationHeader,
  roundCurrency,
  verifyIyzicoWebhookSignature,
  verifyPaytrWebhookHash,
} from './payment-math.js';
import { isAllowedFirstPartyPaymentType } from './platform-ownership.js';

const REGION = 'europe-west1';
const NOTIFICATION_TTL_DAYS = 90;

function isEmulatorRuntime(): boolean {
  return (
    process.env.FUNCTIONS_EMULATOR === 'true' ||
    Boolean(process.env.FIRESTORE_EMULATOR_HOST)
  );
}

function buildServerEventTicketCode(eventId: string, userId: string): string {
  const hashHex = createHash('sha256')
    .update(`${eventId}:${userId}:focuson-event-ticket`, 'utf8')
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
  return `EVT-${hashHex}`;
}

export interface SettlementResult {
  merchantOid: string;
  paymentType: string;
  status: 'paid' | 'failed';
  alreadyProcessed: boolean;
  fulfillment: Record<string, unknown> | null;
}

/**
 * İdempotent & Atomik 1. Taraf Ödeme Tamamlama (Settlement) Çekirdeği:
 * Yalnızca 4 izinli 1. taraf platform ödeme türünü işler:
 *   - wallet_topup
 *   - b2b_subscription_invoice
 *   - platform_online_course
 *   - platform_event
 *
 * Üçüncü taraf pazaryeri siparişi, komisyon veya `payout_accruals` kaydı ASLA üretmez.
 */
export async function settlePaymentSessionIdempotent(params: {
  merchantOid: string;
  outcome: 'paid' | 'failed';
  provider: string;
  providerTxRef: string | null;
  verifiedAmountTry: number | null;
  failureReason: string | null;
}): Promise<SettlementResult> {
  const sessionRef = db.collection('communication_logs').doc(params.merchantOid);

  return db.runTransaction(async (tx) => {
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists) {
      throw new HttpsError(
        'not-found',
        `Ödeme oturumu bulunamadı (${params.merchantOid}).`
      );
    }

    const sessionData = sessionSnap.data() ?? {};
    const currentStatus = String(sessionData.deliveryStatus ?? 'initiated');
    const summary = (sessionData.payloadSummary ?? {}) as Record<string, unknown>;
    const paymentType = String(summary.paymentType ?? '');

    if (!isAllowedFirstPartyPaymentType(paymentType)) {
      throw new HttpsError(
        'failed-precondition',
        'DIRECT_PAYMENT_ONLY_FOR_PLATFORM_ITEMS: Geçersiz veya 3. taraf ödeme oturumu işlenemez.'
      );
    }

    // İdempotans kilidi: aynı webhook ikinci kez gelirse yan etki üretmeden döner
    if (currentStatus === 'paid' || currentStatus === 'failed') {
      return {
        merchantOid: params.merchantOid,
        paymentType,
        status: currentStatus === 'paid' ? 'paid' : 'failed',
        alreadyProcessed: true,
        fulfillment:
          (summary.fulfillmentResult as Record<string, unknown> | null) ?? null,
      };
    }

    const userId = String(sessionData.userId ?? '');
    const orgId =
      typeof sessionData.orgId === 'string' && sessionData.orgId.trim()
        ? sessionData.orgId.trim()
        : null;
    const referenceId = String(summary.referenceId ?? '');
    const netChargedAmount = roundCurrency(Number(summary.netChargedAmount ?? 0));
    const appliedCouponId =
      typeof summary.appliedCouponId === 'string' && summary.appliedCouponId.trim()
        ? summary.appliedCouponId.trim()
        : null;
    const fulfillmentMeta = (summary.fulfillmentMeta ?? {}) as Record<
      string,
      unknown
    >;

    if (
      params.outcome === 'paid' &&
      params.verifiedAmountTry !== null &&
      Math.abs(params.verifiedAmountTry - netChargedAmount) > 0.05
    ) {
      throw new HttpsError(
        'failed-precondition',
        `Webhook tutar uyuşmazlığı: beklenen ${netChargedAmount}, gelen ${params.verifiedAmountTry}`
      );
    }

    const nowTs = FieldValue.serverTimestamp();
    const notifExpiresAt = Timestamp.fromMillis(
      Date.now() + NOTIFICATION_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    if (params.outcome === 'failed') {
      tx.update(sessionRef, {
        deliveryStatus: 'failed',
        errorMessage: params.failureReason ?? 'Ödeme başarısız oldu.',
        'payloadSummary.processedAt': new Date().toISOString(),
      });

      return {
        merchantOid: params.merchantOid,
        paymentType,
        status: 'failed',
        alreadyProcessed: false,
        fulfillment: null,
      };
    }

    // =========================================================================
    // TÜM OKUMALARI YAZMALARDAN ÖNCE YAP (Firestore Transaction kuralı)
    // =========================================================================
    let fulfillmentResult: Record<string, unknown> = {};

    if (paymentType === 'wallet_topup') {
      const walletRef = db.collection('wallets').doc(userId);
      const walletSnap = await tx.get(walletRef);
      const prevCash = walletSnap.exists
        ? Number(walletSnap.data()?.cashBalance ?? 0)
        : 0;
      const prevBonus = walletSnap.exists
        ? Number(walletSnap.data()?.bonusBalance ?? 0)
        : 0;
      const nextCash = roundCurrency(prevCash + netChargedAmount);

      if (walletSnap.exists) {
        tx.update(walletRef, {
          cashBalance: nextCash,
          updatedAt: nowTs,
        });
      } else {
        tx.set(walletRef, {
          id: userId,
          ownerType: 'coach',
          ownerUserId: userId,
          ownerOrgId: null,
          cashBalance: nextCash,
          bonusBalance: prevBonus,
          currency: 'TRY',
          updatedAt: nowTs,
        });
      }

      const txId = `wtx_${params.merchantOid}`;
      tx.set(db.collection('wallet_transactions').doc(txId), {
        id: txId,
        walletId: userId,
        transactionType: 'topup',
        balanceBucket: 'cash',
        amount: netChargedAmount,
        balanceAfter: nextCash,
        referenceType: 'payment_gateway',
        referenceId: params.merchantOid,
        description: `${params.provider.toUpperCase()} ile cüzdan bakiye yüklemesi`,
        createdAt: nowTs,
      });

      const notifRef = db.collection('notifications').doc();
      tx.set(notifRef, {
        id: notifRef.id,
        userId,
        orgId: null,
        title: 'Cüzdan Bakiye Yüklemesi Tamamlandı',
        body: `Sistem cüzdanınıza ${netChargedAmount.toFixed(2)} TL eklendi. Güncel nakit bakiye: ${nextCash.toFixed(2)} TL.`,
        notificationType: 'wallet_topup',
        relatedEntityId: params.merchantOid,
        actionUrl: '/koc/cuzdan',
        isRead: false,
        expiresAt: notifExpiresAt,
        createdAt: nowTs,
      });

      fulfillmentResult = {
        walletId: userId,
        cashBalanceAfter: nextCash,
        walletTransactionId: txId,
      };
    } else if (paymentType === 'b2b_subscription_invoice') {
      const subId = String(fulfillmentMeta.subscriptionId ?? referenceId);
      const subRef = db.collection('subscriptions').doc(subId);
      const subSnap = await tx.get(subRef);
      if (!subSnap.exists) {
        throw new HttpsError('not-found', 'Abonelik kaydı bulunamadı.');
      }
      const subData = subSnap.data() ?? {};
      const subOrgId =
        typeof subData.orgId === 'string' && subData.orgId.trim()
          ? subData.orgId.trim()
          : orgId;

      const currentEndsMs =
        subData.endsAt && typeof subData.endsAt.toMillis === 'function'
          ? subData.endsAt.toMillis()
          : Date.now();
      const baseMs = Math.max(Date.now(), currentEndsMs);
      const nextEndsAt = Timestamp.fromMillis(baseMs + 30 * 24 * 60 * 60 * 1000);

      tx.update(subRef, {
        status: 'active',
        endsAt: nextEndsAt,
        updatedAt: nowTs,
      });

      if (subOrgId) {
        tx.set(
          db.collection('organizations').doc(subOrgId),
          {
            subscriptionStatus: 'active',
            updatedAt: nowTs,
          },
          { merge: true }
        );
      }

      const notifRef = db.collection('notifications').doc();
      tx.set(notifRef, {
        id: notifRef.id,
        userId,
        orgId: subOrgId,
        title: 'Platform SaaS Aboneliği Yenilendi',
        body: `${netChargedAmount.toFixed(2)} TL tutarındaki SaaS abonelik ödemeniz onaylandı. Lisans süreniz 30 gün uzatıldı.`,
        notificationType: 'subscription_paid',
        relatedEntityId: subId,
        actionUrl: '/kurum/abonelik',
        isRead: false,
        expiresAt: notifExpiresAt,
        createdAt: nowTs,
      });

      fulfillmentResult = {
        subscriptionId: subId,
        orgId: subOrgId,
        status: 'active',
        endsAtIso: nextEndsAt.toDate().toISOString(),
      };
    } else if (paymentType === 'platform_online_course') {
      const courseId = String(fulfillmentMeta.courseId ?? referenceId);
      const courseRef = db.collection('courses').doc(courseId);
      const enrId = `${courseId}_${userId}`;
      const enrRef = db.collection('course_enrollments').doc(enrId);

      const [courseSnap, enrSnap] = await Promise.all([
        tx.get(courseRef),
        tx.get(enrRef),
      ]);
      if (!courseSnap.exists) {
        throw new HttpsError('not-found', 'Platform eğitimi bulunamadı.');
      }
      const cData = courseSnap.data() ?? {};

      const wasActive =
        enrSnap.exists && String(enrSnap.data()?.status ?? 'active') === 'active';

      if (!wasActive) {
        tx.set(
          enrRef,
          {
            id: enrId,
            courseId,
            studentId: userId,
            orgId: null,
            status: 'active',
            paymentStatus: 'paid',
            pricePaid: netChargedAmount,
            paidMerchantOid: params.merchantOid,
            completedLessonIds: enrSnap.exists
              ? (enrSnap.data()?.completedLessonIds ?? [])
              : [],
            progressPercent: enrSnap.exists
              ? Number(enrSnap.data()?.progressPercent ?? 0)
              : 0,
            lastLessonId: enrSnap.exists
              ? (enrSnap.data()?.lastLessonId ?? null)
              : null,
            enrolledAt: nowTs,
            completedAt: null,
            updatedAt: nowTs,
          },
          { merge: true }
        );

        tx.update(courseRef, {
          enrolledCount: FieldValue.increment(1),
          updatedAt: nowTs,
        });
      }

      const notifRef = db.collection('notifications').doc();
      tx.set(notifRef, {
        id: notifRef.id,
        userId,
        orgId: null,
        title: 'FocusON Akademi Eğitim Kaydınız Açıldı',
        body: `"${String(cData.title ?? courseId)}" eğitimine kaydınız tamamlandı. Hemen izlemeye başlayabilirsiniz.`,
        notificationType: 'course_enrolled',
        relatedEntityId: courseId,
        actionUrl: '/ogrenci/online-egitimler',
        isRead: false,
        expiresAt: notifExpiresAt,
        createdAt: nowTs,
      });

      fulfillmentResult = {
        enrollmentId: enrId,
        courseId,
        status: 'active',
        paymentStatus: 'paid',
        pricePaid: netChargedAmount,
      };
    } else if (paymentType === 'platform_event') {
      const eventId = String(fulfillmentMeta.eventId ?? referenceId);
      const eventRef = db.collection('academy_events').doc(eventId);
      const regId = `${eventId}_${userId}`;
      const regRef = db.collection('event_registrations').doc(regId);

      const [eventSnap, regSnap] = await Promise.all([
        tx.get(eventRef),
        tx.get(regRef),
      ]);
      if (!eventSnap.exists) {
        throw new HttpsError('not-found', 'Platform etkinliği bulunamadı.');
      }
      const evData = eventSnap.data() ?? {};

      const alreadyRegistered =
        regSnap.exists && String(regSnap.data()?.rsvpStatus ?? '') !== 'cancelled';

      if (!alreadyRegistered) {
        const currentCount = Number(evData.registeredCount ?? 0);
        const capacity =
          typeof evData.capacity === 'number' && Number.isFinite(evData.capacity)
            ? evData.capacity
            : null;
        if (capacity !== null && currentCount >= capacity) {
          throw new HttpsError(
            'resource-exhausted',
            'Etkinlik kontenjanı dolduğu için bilet oluşturulamadı.'
          );
        }

        const ticketCode = buildServerEventTicketCode(eventId, userId);

        tx.set(
          regRef,
          {
            id: regId,
            eventId,
            userId,
            orgId: null,
            rsvpStatus: 'registered',
            ticketCode,
            checkedInAt: null,
            paidAmount: netChargedAmount,
            paymentStatus: 'paid',
            paidMerchantOid: params.merchantOid,
            registeredAt: nowTs,
          },
          { merge: true }
        );

        tx.update(eventRef, {
          registeredCount: currentCount + 1,
          updatedAt: nowTs,
        });

        const notifRef = db.collection('notifications').doc();
        tx.set(notifRef, {
          id: notifRef.id,
          userId,
          orgId: null,
          title: 'Etkinlik Biletiniz Hazır',
          body: `"${String(evData.title ?? eventId)}" etkinliği için dijital biletiniz oluşturuldu (${ticketCode}).`,
          notificationType: 'event_ticket_issued',
          relatedEntityId: eventId,
          actionUrl: '/ogrenci/etkinlikler',
          isRead: false,
          expiresAt: notifExpiresAt,
          createdAt: nowTs,
        });

        fulfillmentResult = {
          registrationId: regId,
          eventId,
          rsvpStatus: 'registered',
          paymentStatus: 'paid',
          ticketCode,
          paidAmount: netChargedAmount,
        };
      } else {
        fulfillmentResult = {
          registrationId: regId,
          eventId,
          rsvpStatus: String(regSnap.data()?.rsvpStatus ?? 'registered'),
          paymentStatus: 'paid',
          ticketCode: String(regSnap.data()?.ticketCode ?? ''),
          paidAmount: netChargedAmount,
        };
      }
    }

    // Kupon kullanım sayacı atomik artırılır
    if (appliedCouponId) {
      tx.update(db.collection('coupons').doc(appliedCouponId), {
        currentUsage: FieldValue.increment(1),
      });
    }

    // Oturum dokümanı "paid" olarak kapatılır (idempotans)
    tx.update(sessionRef, {
      deliveryStatus: 'paid',
      providerMessageId:
        params.providerTxRef ?? sessionData.providerMessageId ?? null,
      errorMessage: null,
      'payloadSummary.processedAt': new Date().toISOString(),
      'payloadSummary.fulfillmentResult': fulfillmentResult,
    });

    // Denetim izi (audit_logs)
    const auditRef = db.collection('audit_logs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: userId || 'system_webhook',
      actionType: 'payment_settled',
      targetCollection: 'communication_logs',
      targetDocId: params.merchantOid,
      changesDiff: {
        paymentType: { before: null, after: paymentType },
        netChargedAmount: { before: 0, after: netChargedAmount },
        provider: { before: null, after: params.provider },
        billingModel: { before: null, after: 'first_party_direct' },
      },
      ipAddress: null,
      userAgent: 'payment-webhook',
      expiresAt: notifExpiresAt,
      createdAt: nowTs,
    });

    return {
      merchantOid: params.merchantOid,
      paymentType,
      status: 'paid',
      alreadyProcessed: false,
      fulfillment: fulfillmentResult,
    };
  });
}

async function retrieveIyzicoCheckoutResult(params: {
  apiKey: string;
  secretKey: string;
  token: string;
  conversationId: string;
}): Promise<{
  ok: boolean;
  paidPrice: number | null;
  paymentId: string | null;
  errorMessage: string | null;
}> {
  const baseUrl =
    process.env.IYZICO_BASE_URL?.trim() || 'https://sandbox-api.iyzipay.com';
  const uriPath = '/payment/iyzipos/checkoutform/auth/ecom/detail';
  const randomKey = `${Date.now()}iyzi`;
  const requestBody = JSON.stringify({
    locale: 'tr',
    conversationId: params.conversationId,
    token: params.token,
  });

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
      paymentStatus?: string;
      paidPrice?: number | string;
      paymentId?: string;
      errorMessage?: string;
    };
    const isSuccess =
      json.status === 'success' &&
      String(json.paymentStatus ?? '').toUpperCase() === 'SUCCESS';
    const paidPrice =
      json.paidPrice !== undefined ? Number(json.paidPrice) : null;
    return {
      ok: isSuccess,
      paidPrice: paidPrice !== null && Number.isFinite(paidPrice) ? paidPrice : null,
      paymentId: json.paymentId ?? null,
      errorMessage: json.errorMessage ?? null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * 3) handlePaymentGatewayWebhook — PayTR & iyzico HTTP Webhook İşleyicisi
 */
export const handlePaymentGatewayWebhook = onRequest(
  {
    region: REGION,
    maxInstances: 30,
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('METHOD_NOT_ALLOWED');
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const providerQuery = String(req.query?.provider ?? '').toLowerCase();

    // ---- A) PayTR Callback ----
    if (
      providerQuery === 'paytr' ||
      (typeof body.merchant_oid === 'string' && typeof body.hash === 'string')
    ) {
      const merchantOid = String(body.merchant_oid ?? '').trim();
      const status = String(body.status ?? '').trim();
      const totalAmount = String(body.total_amount ?? '').trim();
      const hash = String(body.hash ?? '').trim();
      const failedReasonMsg = String(body.failed_reason_msg ?? '').trim() || null;

      const merchantKey = getServerSecret('PAYTR_MERCHANT_KEY') ?? '';
      const merchantSalt = getServerSecret('PAYTR_MERCHANT_SALT') ?? '';

      if (!merchantKey || !merchantSalt) {
        res.status(500).send('PAYTR_SECRETS_NOT_CONFIGURED');
        return;
      }

      const valid = verifyPaytrWebhookHash({
        merchantOid,
        status,
        totalAmount,
        hash,
        merchantKey,
        merchantSalt,
      });

      if (!valid) {
        res.status(403).send('INVALID_PAYTR_HASH');
        return;
      }

      try {
        const verifiedAmountTry = Number(totalAmount) / 100;
        await settlePaymentSessionIdempotent({
          merchantOid,
          outcome: status === 'success' ? 'paid' : 'failed',
          provider: 'paytr',
          providerTxRef: merchantOid,
          verifiedAmountTry: Number.isFinite(verifiedAmountTry)
            ? roundCurrency(verifiedAmountTry)
            : null,
          failureReason: failedReasonMsg,
        });
        res.status(200).send('OK');
      } catch (err) {
        console.error('PayTR webhook settlement error:', err);
        res.status(500).send('SETTLEMENT_ERROR');
      }
      return;
    }

    // ---- B) iyzico Callback / Webhook ----
    if (providerQuery === 'iyzico' || typeof body.token === 'string') {
      const iyzicoApiKey = getServerSecret('IYZICO_API_KEY') ?? '';
      const iyzicoSecretKey = getServerSecret('IYZICO_SECRET_KEY') ?? '';

      if (!iyzicoApiKey || !iyzicoSecretKey) {
        res.status(500).send('IYZICO_SECRETS_NOT_CONFIGURED');
        return;
      }

      const signatureHeader = String(
        req.headers['x-iyz-signature-v3'] ?? ''
      ).trim();
      const token = String(body.token ?? '').trim();
      const merchantOid = String(
        req.query?.merchantOid ??
          body.paymentConversationId ??
          body.conversationId ??
          ''
      ).trim();

      if (signatureHeader) {
        const rawPayload =
          typeof req.rawBody === 'string'
            ? req.rawBody
            : Buffer.isBuffer(req.rawBody)
              ? req.rawBody.toString('utf8')
              : JSON.stringify(body);
        const sigValid = verifyIyzicoWebhookSignature({
          rawPayload,
          signatureHeader,
          secretKey: iyzicoSecretKey,
        });
        if (!sigValid) {
          res.status(403).send('INVALID_IYZICO_SIGNATURE');
          return;
        }

        try {
          await settlePaymentSessionIdempotent({
            merchantOid,
            outcome:
              String(body.status ?? '').toUpperCase() === 'SUCCESS'
                ? 'paid'
                : 'failed',
            provider: 'iyzico',
            providerTxRef: String(body.paymentId ?? '') || null,
            verifiedAmountTry: null,
            failureReason:
              String(body.status ?? '').toUpperCase() === 'SUCCESS'
                ? null
                : 'iyzico ödemesi reddedildi.',
          });
          res.status(200).json({ status: 'ok' });
        } catch (err) {
          console.error('iyzico webhook settlement error:', err);
          res.status(500).json({ error: 'SETTLEMENT_ERROR' });
        }
        return;
      }

      if (!token || !merchantOid) {
        res.status(400).send('MISSING_IYZICO_TOKEN');
        return;
      }

      try {
        const retrieved = await retrieveIyzicoCheckoutResult({
          apiKey: iyzicoApiKey,
          secretKey: iyzicoSecretKey,
          token,
          conversationId: merchantOid,
        });
        await settlePaymentSessionIdempotent({
          merchantOid,
          outcome: retrieved.ok ? 'paid' : 'failed',
          provider: 'iyzico',
          providerTxRef: retrieved.paymentId,
          verifiedAmountTry: retrieved.paidPrice,
          failureReason: retrieved.errorMessage,
        });
        res.status(200).json({ status: retrieved.ok ? 'paid' : 'failed' });
      } catch (err) {
        console.error('iyzico callback retrieve error:', err);
        res.status(500).json({ error: 'IYZICO_RETRIEVE_FAILED' });
      }
      return;
    }

    res.status(400).send('UNSUPPORTED_PAYMENT_WEBHOOK');
  }
);

/**
 * 4) simulateMockPaymentWebhook — Yalnızca Emulator / Sandbox ortamında test simülasyonu
 */
export const simulateMockPaymentWebhook = onCall(
  { region: REGION, maxInstances: 10 },
  async (request): Promise<SettlementResult> => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }

    if (!isEmulatorRuntime()) {
      throw new HttpsError(
        'permission-denied',
        'Mock ödeme simülasyonu canlı üretim ortamında kesinlikle devre dışıdır.'
      );
    }

    const input = (request.data ?? {}) as {
      merchantOid?: unknown;
      outcome?: unknown;
    };
    const merchantOid =
      typeof input.merchantOid === 'string' ? input.merchantOid.trim() : '';
    const outcome = input.outcome === 'failed' ? 'failed' : 'paid';

    if (!merchantOid) {
      throw new HttpsError('invalid-argument', 'merchantOid zorunludur.');
    }

    const sessionSnap = await db
      .collection('communication_logs')
      .doc(merchantOid)
      .get();
    if (!sessionSnap.exists) {
      throw new HttpsError('not-found', 'Ödeme oturumu bulunamadı.');
    }
    const sessionData = sessionSnap.data() ?? {};
    const isAdmin =
      request.auth.token.isSuperAdmin === true ||
      request.auth.token.isHqAdmin === true;
    if (sessionData.userId !== request.auth.uid && !isAdmin) {
      throw new HttpsError(
        'permission-denied',
        'Yalnızca kendi ödeme oturumunuzu simüle edebilirsiniz.'
      );
    }

    return settlePaymentSessionIdempotent({
      merchantOid,
      outcome,
      provider: 'emulator_mock',
      providerTxRef: `MOCK_TX_${merchantOid}`,
      verifiedAmountTry: null,
      failureReason:
        outcome === 'failed' ? 'Simülasyon: ödeme reddedildi.' : null,
    });
  }
);
