// FILE: functions/src/auth/whatsapp-otp.functions.ts
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import {
  getServerSecret,
  TWILIO_HMAC_SECRETS,
  TWILIO_SECRETS,
} from '../config/server-secrets.js';
import { db, Timestamp } from '../infra/firebase-admin.js';
import { sendWhatsAppMessage } from '../comms/channel-adapters.js';
import {
  maskRecipientForLog,
  normalizeTurkishPhoneE164,
} from '../comms/comms-utils.js';

const OTP_TTL_MS = 5 * 60_000;
const OTP_COOLDOWN_MS = 60_000;
const OTP_MAX_ATTEMPTS = 5;

function readHmacKey(): string {
  const otpSecret = process.env.OTP_HMAC_SECRET?.trim();
  if (otpSecret && otpSecret.length >= 16) {
    return otpSecret;
  }
  return (
    getServerSecret('TWILIO_AUTH_TOKEN') ??
    'focuson-dev-otp-hmac-fallback-key-2026'
  );
}

function hashOtpCode(code: string, salt: string): string {
  return createHash('sha256')
    .update(`${salt}:${code.trim()}`)
    .digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function createOtpProofToken(phoneE164: string, expiresAtMs: number): string {
  const payload = Buffer.from(
    JSON.stringify({ p: phoneE164, exp: expiresAtMs }),
    'utf8'
  ).toString('base64url');
  const sig = createHmac('sha256', readHmacKey())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyOtpProofToken(
  token: string | null | undefined,
  expectedPhoneE164: string | null | undefined
): boolean {
  if (!token || typeof token !== 'string' || !expectedPhoneE164) {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return false;
  }
  const expectedSig = createHmac('sha256', readHmacKey())
    .update(parts[0])
    .digest('base64url');
  const sigBuf = Buffer.from(parts[1], 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }
  try {
    const decoded = JSON.parse(
      Buffer.from(parts[0], 'base64url').toString('utf8')
    ) as { p?: unknown; exp?: unknown };
    return (
      decoded.p === expectedPhoneE164 &&
      typeof decoded.exp === 'number' &&
      decoded.exp > Date.now()
    );
  } catch {
    return false;
  }
}

export const checkRegistrationAvailability = onCall(
  { region: 'europe-west1', cors: true },
  async (request) => {
    const data = (request.data ?? {}) as Record<string, unknown>;
    const rawEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const rawPhone = typeof data.phone === 'string' ? data.phone.trim() : '';

    let emailTaken = false;
    let phoneTaken = false;
    let normalizedPhone: string | null = null;

    if (rawEmail) {
      const adminAuth = getAuth(getApps().length ? getApp() : undefined);
      try {
        await adminAuth.getUserByEmail(rawEmail);
        emailTaken = true;
      } catch {
        const snap = await db
          .collection('users')
          .where('email', '==', rawEmail)
          .where('isDeleted', '==', false)
          .limit(1)
          .get();
        emailTaken = !snap.empty;
      }
    }

    if (rawPhone) {
      const norm = normalizeTurkishPhoneE164(rawPhone);
      if (!norm.valid || !norm.e164) {
        throw new HttpsError(
          'invalid-argument',
          'INVALID_PHONE: Geçerli bir Türkiye cep telefonu numarası (+90 5XX...) giriniz.'
        );
      }
      normalizedPhone = norm.e164;
      const phoneSnap = await db
        .collection('users')
        .where('phone', '==', normalizedPhone)
        .where('isDeleted', '==', false)
        .limit(1)
        .get();
      phoneTaken = !phoneSnap.empty;
    }

    return {
      available: !emailTaken && !phoneTaken,
      emailTaken,
      phoneTaken,
      normalizedPhone,
    };
  }
);

export const sendWhatsAppOtp = onCall(
  {
    region: 'europe-west1',
    cors: true,
    secrets: TWILIO_SECRETS,
  },
  async (request) => {
    const data = (request.data ?? {}) as Record<string, unknown>;
    const rawPhone = typeof data.phone === 'string' ? data.phone : '';
    const purpose =
      typeof data.purpose === 'string' && data.purpose.trim()
        ? data.purpose.trim().slice(0, 48)
        : 'phone_verification';

    const norm = normalizeTurkishPhoneE164(rawPhone);
    if (!norm.valid || !norm.e164) {
      throw new HttpsError(
        'invalid-argument',
        'INVALID_PHONE: Geçerli bir Türkiye GSM numarası (05XX XXX XX XX) giriniz.'
      );
    }

    const phoneKey = createHash('sha256').update(norm.e164).digest('hex').slice(0, 24);
    const rateDocRef = db.collection('otp_challenges').doc(`rate_${phoneKey}`);
    const nowMs = Date.now();
    const rateSnap = await rateDocRef.get();
    if (rateSnap.exists) {
      const lastSentMs = Number(rateSnap.data()?.lastSentAtMs ?? 0);
      if (nowMs - lastSentMs < OTP_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_COOLDOWN_MS - (nowMs - lastSentMs)) / 1000);
        throw new HttpsError(
          'resource-exhausted',
          `OTP_COOLDOWN: Yeni doğrulama kodu istemek için ${waitSec} saniye bekleyiniz.`
        );
      }
    }

    const otpCode = String(randomInt(100_000, 1_000_000));
    const salt = randomBytes(16).toString('hex');
    const codeHash = hashOtpCode(otpCode, salt);
    const challengeId = `otp_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const nowTs = Timestamp.fromMillis(nowMs);
    const expiresAtMs = nowMs + OTP_TTL_MS;
    const expiresTs = Timestamp.fromMillis(expiresAtMs);

    const rawOrigin =
      typeof data.origin === 'string' ? data.origin.trim() : '';
    const appOrigin =
      /^https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(rawOrigin)
        ? rawOrigin
        : process.env.PUBLIC_APP_ORIGIN?.trim() || '';
    const oneClickLink = appOrigin
      ? `${appOrigin.replace(/\/+$/, '')}/v?ch=${encodeURIComponent(challengeId)}&c=${encodeURIComponent(otpCode)}`
      : '';
    const bodyText = oneClickLink
      ? `FocusON Akademi doğrulama kodunuz: ${otpCode}. Bu kod 5 dakika geçerlidir.\nTek tıkla doğrulamak için: ${oneClickLink}`
      : `FocusON Akademi doğrulama kodunuz: ${otpCode}. Bu kod 5 dakika geçerlidir.`;

    const delivery = await sendWhatsAppMessage({
      provider: 'twilio',
      toPhoneRaw: norm.e164,
      bodyText,
      templateName: 'otp_verification_6digit',
    });

    const batch = db.batch();
    batch.set(db.collection('otp_challenges').doc(challengeId), {
      id: challengeId,
      uid: request.auth?.uid ?? null,
      phoneE164: norm.e164,
      purpose,
      salt,
      codeHash,
      attempts: 0,
      maxAttempts: OTP_MAX_ATTEMPTS,
      verified: false,
      deliveryMode: delivery.deliveryMode,
      createdAt: nowTs,
      expiresAt: expiresTs,
    });
    batch.set(
      rateDocRef,
      {
        id: `rate_${phoneKey}`,
        lastSentAtMs: nowMs,
        expiresAt: Timestamp.fromMillis(nowMs + 3_600_000),
      },
      { merge: true }
    );
    const commLogRef = db.collection('communication_logs').doc(`wa_otp_${challengeId}`);
    batch.set(commLogRef, {
      id: commLogRef.id,
      orgId: null,
      userId: request.auth?.uid ?? null,
      channel: 'whatsapp',
      direction: 'outbound',
      recipient: maskRecipientForLog('whatsapp', norm.e164),
      templateName: 'otp_verification_6digit',
      providerMessageId: delivery.providerMessageId ?? null,
      deliveryStatus: delivery.status,
      payloadSummary: {
        eventType: 'otp_verification_6digit',
        purpose,
        deliveryMode: delivery.deliveryMode,
        ...(delivery.errorCode ? { errorCode: delivery.errorCode } : {}),
      },
      createdAt: nowTs,
      expiresAt: Timestamp.fromMillis(nowMs + 60 * 24 * 60 * 60 * 1000),
    });
    await batch.commit();

    return {
      challengeId,
      normalizedPhone: norm.e164,
      expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
      deliveryMode: delivery.deliveryMode,
      sandboxPreviewCode: delivery.deliveryMode === 'emulator_mock' ? otpCode : null,
    };
  }
);

export const verifyWhatsAppOtp = onCall(
  {
    region: 'europe-west1',
    cors: true,
    secrets: TWILIO_HMAC_SECRETS,
  },
  async (request) => {
    const data = (request.data ?? {}) as Record<string, unknown>;
    let challengeId =
      typeof data.challengeId === 'string' ? data.challengeId.trim() : '';
    const lookupUid =
      typeof data.uid === 'string' ? data.uid.trim() : '';
    const code = typeof data.code === 'string' ? data.code.trim() : '';

    if (!challengeId && lookupUid && /^[0-9]{6}$/.test(code)) {
      const byUidSnap = await db
        .collection('otp_challenges')
        .where('uid', '==', lookupUid)
        .limit(10)
        .get();
      const latestDoc = byUidSnap.docs
        .slice()
        .sort(
          (a, b) =>
            (b.data().createdAt?.toMillis?.() ?? 0) -
            (a.data().createdAt?.toMillis?.() ?? 0)
        )[0];
      if (latestDoc) {
        challengeId = latestDoc.id;
      }
    }

    if (!challengeId || !/^[0-9]{6}$/.test(code)) {
      throw new HttpsError(
        'invalid-argument',
        'INVALID_OTP_INPUT: 6 haneli doğrulama kodunu eksiksiz giriniz.'
      );
    }

    const challengeRef = db.collection('otp_challenges').doc(challengeId);
    const snap = await challengeRef.get();
    if (!snap.exists) {
      throw new HttpsError(
        'not-found',
        'OTP_NOT_FOUND: Doğrulama oturumu bulunamadı. Lütfen yeni kod isteyin.'
      );
    }

    const record = snap.data() ?? {};
    const nowMs = Date.now();
    const expiresAtMs = record.expiresAt?.toMillis?.() ?? 0;
    if (nowMs > expiresAtMs) {
      throw new HttpsError(
        'deadline-exceeded',
        'OTP_EXPIRED: Doğrulama kodunun süresi doldu. Lütfen yeni kod isteyin.'
      );
    }

    if (record.verified === true) {
      const phoneE164 = String(record.phoneE164 ?? '');
      return {
        verified: true,
        normalizedPhone: phoneE164,
        otpProofToken: createOtpProofToken(phoneE164, nowMs + 15 * 60_000),
      };
    }

    const attempts = Number(record.attempts ?? 0);
    const maxAttempts = Number(record.maxAttempts ?? OTP_MAX_ATTEMPTS);
    if (attempts >= maxAttempts) {
      throw new HttpsError(
        'resource-exhausted',
        'OTP_MAX_ATTEMPTS: Çok fazla hatalı deneme yapıldı. Lütfen yeni kod isteyin.'
      );
    }

    const candidateHash = hashOtpCode(code, String(record.salt ?? ''));
    const matches = safeEqualHex(candidateHash, String(record.codeHash ?? ''));

    if (!matches) {
      await challengeRef.update({
        attempts: attempts + 1,
        updatedAt: Timestamp.now(),
      });
      throw new HttpsError(
        'permission-denied',
        `OTP_MISMATCH: Doğrulama kodu hatalı. Kalan deneme hakkı: ${Math.max(0, maxAttempts - attempts - 1)}.`
      );
    }

    const phoneE164 = String(record.phoneE164 ?? '');
    const batch = db.batch();
    batch.update(challengeRef, {
      verified: true,
      verifiedAt: Timestamp.now(),
    });

    const targetUid =
      request.auth?.uid ||
      (typeof record.uid === 'string' && record.uid.trim()
        ? record.uid.trim()
        : '');

    if (targetUid) {
      const userRef = db.collection('users').doc(targetUid);
      const userSnap = await userRef.get();
      if (userSnap.exists) {
        batch.update(userRef, {
          phone: phoneE164,
          phoneVerified: true,
          phoneVerificationDeferred: false,
          updatedAt: Timestamp.now(),
        });
      }
    }

    await batch.commit();

    return {
      verified: true,
      normalizedPhone: phoneE164,
      otpProofToken: createOtpProofToken(phoneE164, nowMs + 15 * 60_000),
    };
  }
);

export const deferPhoneVerification = onCall(
  { region: 'europe-west1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (userSnap.exists) {
      await userRef.update({
        phoneVerificationDeferred: true,
        updatedAt: Timestamp.now(),
      });
    }
    return { deferred: true };
  }
);
