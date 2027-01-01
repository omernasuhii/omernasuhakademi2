"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deferPhoneVerification = exports.verifyWhatsAppOtp = exports.sendWhatsAppOtp = exports.checkRegistrationAvailability = void 0;
exports.createOtpProofToken = createOtpProofToken;
exports.verifyOtpProofToken = verifyOtpProofToken;
// FILE: functions/src/auth/whatsapp-otp.functions.ts
const node_crypto_1 = require("node:crypto");
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const https_1 = require("firebase-functions/v2/https");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const channel_adapters_js_1 = require("../comms/channel-adapters.js");
const comms_utils_js_1 = require("../comms/comms-utils.js");
const OTP_TTL_MS = 5 * 60_000;
const OTP_COOLDOWN_MS = 60_000;
const OTP_MAX_ATTEMPTS = 5;
function readHmacKey() {
    const otpSecret = process.env.OTP_HMAC_SECRET?.trim();
    if (otpSecret && otpSecret.length >= 16) {
        return otpSecret;
    }
    return ((0, server_secrets_js_1.getServerSecret)('TWILIO_AUTH_TOKEN') ??
        'focuson-dev-otp-hmac-fallback-key-2026');
}
function hashOtpCode(code, salt) {
    return (0, node_crypto_1.createHash)('sha256')
        .update(`${salt}:${code.trim()}`)
        .digest('hex');
}
function safeEqualHex(a, b) {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length) {
        return false;
    }
    return (0, node_crypto_1.timingSafeEqual)(bufA, bufB);
}
function createOtpProofToken(phoneE164, expiresAtMs) {
    const payload = Buffer.from(JSON.stringify({ p: phoneE164, exp: expiresAtMs }), 'utf8').toString('base64url');
    const sig = (0, node_crypto_1.createHmac)('sha256', readHmacKey())
        .update(payload)
        .digest('base64url');
    return `${payload}.${sig}`;
}
function verifyOtpProofToken(token, expectedPhoneE164) {
    if (!token || typeof token !== 'string' || !expectedPhoneE164) {
        return false;
    }
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
        return false;
    }
    const expectedSig = (0, node_crypto_1.createHmac)('sha256', readHmacKey())
        .update(parts[0])
        .digest('base64url');
    const sigBuf = Buffer.from(parts[1], 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !(0, node_crypto_1.timingSafeEqual)(sigBuf, expectedBuf)) {
        return false;
    }
    try {
        const decoded = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
        return (decoded.p === expectedPhoneE164 &&
            typeof decoded.exp === 'number' &&
            decoded.exp > Date.now());
    }
    catch {
        return false;
    }
}
exports.checkRegistrationAvailability = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    const data = (request.data ?? {});
    const rawEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const rawPhone = typeof data.phone === 'string' ? data.phone.trim() : '';
    let emailTaken = false;
    let phoneTaken = false;
    let normalizedPhone = null;
    if (rawEmail) {
        const adminAuth = (0, auth_1.getAuth)((0, app_1.getApps)().length ? (0, app_1.getApp)() : undefined);
        try {
            await adminAuth.getUserByEmail(rawEmail);
            emailTaken = true;
        }
        catch {
            const snap = await firebase_admin_js_1.db
                .collection('users')
                .where('email', '==', rawEmail)
                .where('isDeleted', '==', false)
                .limit(1)
                .get();
            emailTaken = !snap.empty;
        }
    }
    if (rawPhone) {
        const norm = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(rawPhone);
        if (!norm.valid || !norm.e164) {
            throw new https_1.HttpsError('invalid-argument', 'INVALID_PHONE: Geçerli bir Türkiye cep telefonu numarası (+90 5XX...) giriniz.');
        }
        normalizedPhone = norm.e164;
        const phoneSnap = await firebase_admin_js_1.db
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
});
exports.sendWhatsAppOtp = (0, https_1.onCall)({
    region: 'europe-west1',
    cors: true,
    secrets: server_secrets_js_1.TWILIO_SECRETS,
}, async (request) => {
    const data = (request.data ?? {});
    const rawPhone = typeof data.phone === 'string' ? data.phone : '';
    const purpose = typeof data.purpose === 'string' && data.purpose.trim()
        ? data.purpose.trim().slice(0, 48)
        : 'phone_verification';
    const norm = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(rawPhone);
    if (!norm.valid || !norm.e164) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PHONE: Geçerli bir Türkiye GSM numarası (05XX XXX XX XX) giriniz.');
    }
    const phoneKey = (0, node_crypto_1.createHash)('sha256').update(norm.e164).digest('hex').slice(0, 24);
    const rateDocRef = firebase_admin_js_1.db.collection('otp_challenges').doc(`rate_${phoneKey}`);
    const nowMs = Date.now();
    const rateSnap = await rateDocRef.get();
    if (rateSnap.exists) {
        const lastSentMs = Number(rateSnap.data()?.lastSentAtMs ?? 0);
        if (nowMs - lastSentMs < OTP_COOLDOWN_MS) {
            const waitSec = Math.ceil((OTP_COOLDOWN_MS - (nowMs - lastSentMs)) / 1000);
            throw new https_1.HttpsError('resource-exhausted', `OTP_COOLDOWN: Yeni doğrulama kodu istemek için ${waitSec} saniye bekleyiniz.`);
        }
    }
    const otpCode = String((0, node_crypto_1.randomInt)(100_000, 1_000_000));
    const salt = (0, node_crypto_1.randomBytes)(16).toString('hex');
    const codeHash = hashOtpCode(otpCode, salt);
    const challengeId = `otp_${(0, node_crypto_1.randomUUID)().replace(/-/g, '').slice(0, 20)}`;
    const nowTs = firebase_admin_js_1.Timestamp.fromMillis(nowMs);
    const expiresAtMs = nowMs + OTP_TTL_MS;
    const expiresTs = firebase_admin_js_1.Timestamp.fromMillis(expiresAtMs);
    const rawOrigin = typeof data.origin === 'string' ? data.origin.trim() : '';
    const appOrigin = /^https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(rawOrigin)
        ? rawOrigin
        : process.env.PUBLIC_APP_ORIGIN?.trim() || '';
    const oneClickLink = appOrigin
        ? `${appOrigin.replace(/\/+$/, '')}/v?ch=${encodeURIComponent(challengeId)}&c=${encodeURIComponent(otpCode)}`
        : '';
    const bodyText = oneClickLink
        ? `FocusON Akademi doğrulama kodunuz: ${otpCode}. Bu kod 5 dakika geçerlidir.\nTek tıkla doğrulamak için: ${oneClickLink}`
        : `FocusON Akademi doğrulama kodunuz: ${otpCode}. Bu kod 5 dakika geçerlidir.`;
    const delivery = await (0, channel_adapters_js_1.sendWhatsAppMessage)({
        provider: 'twilio',
        toPhoneRaw: norm.e164,
        bodyText,
        templateName: 'otp_verification_6digit',
    });
    const batch = firebase_admin_js_1.db.batch();
    batch.set(firebase_admin_js_1.db.collection('otp_challenges').doc(challengeId), {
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
    batch.set(rateDocRef, {
        id: `rate_${phoneKey}`,
        lastSentAtMs: nowMs,
        expiresAt: firebase_admin_js_1.Timestamp.fromMillis(nowMs + 3_600_000),
    }, { merge: true });
    const commLogRef = firebase_admin_js_1.db.collection('communication_logs').doc(`wa_otp_${challengeId}`);
    batch.set(commLogRef, {
        id: commLogRef.id,
        orgId: null,
        userId: request.auth?.uid ?? null,
        channel: 'whatsapp',
        direction: 'outbound',
        recipient: (0, comms_utils_js_1.maskRecipientForLog)('whatsapp', norm.e164),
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
        expiresAt: firebase_admin_js_1.Timestamp.fromMillis(nowMs + 60 * 24 * 60 * 60 * 1000),
    });
    await batch.commit();
    return {
        challengeId,
        normalizedPhone: norm.e164,
        expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
        deliveryMode: delivery.deliveryMode,
        sandboxPreviewCode: delivery.deliveryMode === 'emulator_mock' ? otpCode : null,
    };
});
exports.verifyWhatsAppOtp = (0, https_1.onCall)({
    region: 'europe-west1',
    cors: true,
    secrets: server_secrets_js_1.TWILIO_HMAC_SECRETS,
}, async (request) => {
    const data = (request.data ?? {});
    let challengeId = typeof data.challengeId === 'string' ? data.challengeId.trim() : '';
    const lookupUid = typeof data.uid === 'string' ? data.uid.trim() : '';
    const code = typeof data.code === 'string' ? data.code.trim() : '';
    if (!challengeId && lookupUid && /^[0-9]{6}$/.test(code)) {
        const byUidSnap = await firebase_admin_js_1.db
            .collection('otp_challenges')
            .where('uid', '==', lookupUid)
            .limit(10)
            .get();
        const latestDoc = byUidSnap.docs
            .slice()
            .sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) -
            (a.data().createdAt?.toMillis?.() ?? 0))[0];
        if (latestDoc) {
            challengeId = latestDoc.id;
        }
    }
    if (!challengeId || !/^[0-9]{6}$/.test(code)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_OTP_INPUT: 6 haneli doğrulama kodunu eksiksiz giriniz.');
    }
    const challengeRef = firebase_admin_js_1.db.collection('otp_challenges').doc(challengeId);
    const snap = await challengeRef.get();
    if (!snap.exists) {
        throw new https_1.HttpsError('not-found', 'OTP_NOT_FOUND: Doğrulama oturumu bulunamadı. Lütfen yeni kod isteyin.');
    }
    const record = snap.data() ?? {};
    const nowMs = Date.now();
    const expiresAtMs = record.expiresAt?.toMillis?.() ?? 0;
    if (nowMs > expiresAtMs) {
        throw new https_1.HttpsError('deadline-exceeded', 'OTP_EXPIRED: Doğrulama kodunun süresi doldu. Lütfen yeni kod isteyin.');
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
        throw new https_1.HttpsError('resource-exhausted', 'OTP_MAX_ATTEMPTS: Çok fazla hatalı deneme yapıldı. Lütfen yeni kod isteyin.');
    }
    const candidateHash = hashOtpCode(code, String(record.salt ?? ''));
    const matches = safeEqualHex(candidateHash, String(record.codeHash ?? ''));
    if (!matches) {
        await challengeRef.update({
            attempts: attempts + 1,
            updatedAt: firebase_admin_js_1.Timestamp.now(),
        });
        throw new https_1.HttpsError('permission-denied', `OTP_MISMATCH: Doğrulama kodu hatalı. Kalan deneme hakkı: ${Math.max(0, maxAttempts - attempts - 1)}.`);
    }
    const phoneE164 = String(record.phoneE164 ?? '');
    const batch = firebase_admin_js_1.db.batch();
    batch.update(challengeRef, {
        verified: true,
        verifiedAt: firebase_admin_js_1.Timestamp.now(),
    });
    const targetUid = request.auth?.uid ||
        (typeof record.uid === 'string' && record.uid.trim()
            ? record.uid.trim()
            : '');
    if (targetUid) {
        const userRef = firebase_admin_js_1.db.collection('users').doc(targetUid);
        const userSnap = await userRef.get();
        if (userSnap.exists) {
            batch.update(userRef, {
                phone: phoneE164,
                phoneVerified: true,
                phoneVerificationDeferred: false,
                updatedAt: firebase_admin_js_1.Timestamp.now(),
            });
        }
    }
    await batch.commit();
    return {
        verified: true,
        normalizedPhone: phoneE164,
        otpProofToken: createOtpProofToken(phoneE164, nowMs + 15 * 60_000),
    };
});
exports.deferPhoneVerification = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const userRef = firebase_admin_js_1.db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (userSnap.exists) {
        await userRef.update({
            phoneVerificationDeferred: true,
            updatedAt: firebase_admin_js_1.Timestamp.now(),
        });
    }
    return { deferred: true };
});
//# sourceMappingURL=whatsapp-otp.functions.js.map