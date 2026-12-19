"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmailChannelAdapter = exports.FirebaseTriggerEmailAdapter = void 0;
exports.sendWhatsAppMessage = sendWhatsAppMessage;
exports.sendTransactionalEmail = sendTransactionalEmail;
exports.sendFcmPushToUser = sendFcmPushToUser;
exports.getWhatsAppWebhookSecret = getWhatsAppWebhookSecret;
// FILE: functions/src/comms/channel-adapters.ts
const node_crypto_1 = require("node:crypto");
const messaging_1 = require("firebase-admin/messaging");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const comms_utils_js_1 = require("./comms-utils.js");
function isEmulatorRuntime() {
    return process.env.FUNCTIONS_EMULATOR === 'true';
}
/**
 * WhatsApp adaptörü (Twilio WhatsApp Business API & Meta Cloud API).
 * Emülatörde veya gizli anahtarlar atanmamışsa güvenli `emulator_mock` modunda çalışır.
 */
async function sendWhatsAppMessage(input) {
    const normalized = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(input.toPhoneRaw);
    if (!normalized.valid || !normalized.e164 || !normalized.twilioWhatsApp || !normalized.metaDigits) {
        return {
            ok: false,
            status: 'failed',
            deliveryMode: isEmulatorRuntime() ? 'emulator_mock' : 'live',
            providerMessageId: null,
            errorCode: 'INVALID_PHONE',
            errorMessage: normalized.reason ?? 'invalid_turkish_mobile_number',
        };
    }
    if (input.provider === 'meta_cloud') {
        const token = (0, server_secrets_js_1.getServerSecret)('META_WHATSAPP_TOKEN') ?? '';
        const phoneId = (0, server_secrets_js_1.getServerSecret)('META_WHATSAPP_PHONE_ID') ?? '';
        if (isEmulatorRuntime() || !token || !phoneId) {
            return {
                ok: true,
                status: 'mock_sent',
                deliveryMode: 'emulator_mock',
                providerMessageId: `mock_meta_${(0, node_crypto_1.randomUUID)().slice(0, 12)}`,
            };
        }
        try {
            const endpoint = `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneId)}/messages`;
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    messaging_product: 'whatsapp',
                    to: normalized.metaDigits,
                    type: 'text',
                    text: { preview_url: false, body: input.bodyText.slice(0, 1024) },
                }),
                signal: AbortSignal.timeout(10_000),
            });
            const payload = (await response.json().catch(() => ({})));
            if (!response.ok) {
                return {
                    ok: false,
                    status: 'failed',
                    deliveryMode: 'live',
                    providerMessageId: null,
                    errorCode: String(payload.error?.code ?? response.status),
                    errorMessage: payload.error?.message ?? `Meta Cloud API HTTP ${response.status}`,
                };
            }
            return {
                ok: true,
                status: 'sent',
                deliveryMode: 'live',
                providerMessageId: payload.messages?.[0]?.id ?? `meta_${(0, node_crypto_1.randomUUID)().slice(0, 12)}`,
            };
        }
        catch (err) {
            return {
                ok: false,
                status: 'failed',
                deliveryMode: 'live',
                providerMessageId: null,
                errorCode: 'META_NETWORK_ERROR',
                errorMessage: err instanceof Error ? err.message : 'Meta Cloud request failed',
            };
        }
    }
    // Twilio WhatsApp Business API
    const accountSid = (0, server_secrets_js_1.getServerSecret)('TWILIO_ACCOUNT_SID') ?? '';
    const authToken = (0, server_secrets_js_1.getServerSecret)('TWILIO_AUTH_TOKEN') ?? '';
    const fromWhatsApp = (0, server_secrets_js_1.getServerSecret)('TWILIO_WHATSAPP_FROM') ?? '';
    if (isEmulatorRuntime() || !accountSid || !authToken || !fromWhatsApp) {
        return {
            ok: true,
            status: 'mock_sent',
            deliveryMode: 'emulator_mock',
            providerMessageId: `mock_twilio_${(0, node_crypto_1.randomUUID)().slice(0, 12)}`,
        };
    }
    try {
        const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
        const formBody = new URLSearchParams({
            From: fromWhatsApp.startsWith('whatsapp:') ? fromWhatsApp : `whatsapp:${fromWhatsApp}`,
            To: normalized.twilioWhatsApp,
            Body: input.bodyText.slice(0, 1500),
        });
        const basicAuth = Buffer.from(`${accountSid}:${authToken}`, 'utf8').toString('base64');
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                Authorization: `Basic ${basicAuth}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: formBody.toString(),
            signal: AbortSignal.timeout(10_000),
        });
        const payload = (await response.json().catch(() => ({})));
        if (!response.ok) {
            return {
                ok: false,
                status: 'failed',
                deliveryMode: 'live',
                providerMessageId: null,
                errorCode: String(payload.code ?? response.status),
                errorMessage: payload.message ?? `Twilio HTTP ${response.status}`,
            };
        }
        return {
            ok: true,
            status: 'sent',
            deliveryMode: 'live',
            providerMessageId: payload.sid ?? `SM_${(0, node_crypto_1.randomUUID)().slice(0, 12)}`,
        };
    }
    catch (err) {
        return {
            ok: false,
            status: 'failed',
            deliveryMode: 'live',
            providerMessageId: null,
            errorCode: 'TWILIO_NETWORK_ERROR',
            errorMessage: err instanceof Error ? err.message : 'Twilio request failed',
        };
    }
}
function escapeEmailHtml(raw) {
    return raw
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function buildEscapedEmailHtml(subject, textBody) {
    const safeSubject = escapeEmailHtml(subject);
    const safeBody = escapeEmailHtml(textBody).replace(/\r?\n/g, '<br />');
    return [
        '<div style="font-family: system-ui, -apple-system, sans-serif; color: #0f172a; line-height: 1.6; max-width: 600px;">',
        `  <h2 style="font-size: 16px; margin: 0 0 12px 0;">${safeSubject}</h2>`,
        `  <p style="font-size: 14px; margin: 0;">${safeBody}</p>`,
        '</div>',
    ].join('\n');
}
/**
 * Firebase Resmi "Trigger Email from Firestore" (`firestore-send-email`) Adaptörü.
 * Harici API anahtarı gerektirmez; `mail` koleksiyonuna standart doküman yazar.
 */
exports.FirebaseTriggerEmailAdapter = {
    async send(input) {
        const email = input.toEmail.trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return {
                ok: false,
                status: 'failed',
                deliveryMode: isEmulatorRuntime() ? 'emulator_mock' : 'live',
                providerMessageId: null,
                errorCode: 'INVALID_EMAIL',
                errorMessage: 'invalid_email_address',
            };
        }
        const safeSubject = input.subject.slice(0, 160);
        const safeText = input.textBody.slice(0, 4000);
        const mailRef = input.db.collection('mail').doc();
        await mailRef.set({
            to: email,
            message: {
                subject: safeSubject,
                text: safeText,
                html: buildEscapedEmailHtml(safeSubject, safeText),
            },
            metadata: {
                eventType: input.eventType ?? 'system_notification',
                dedupKey: input.dedupKey ?? null,
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            },
        });
        return {
            ok: true,
            status: 'queued_firebase_mail',
            deliveryMode: 'live',
            providerMessageId: mailRef.id,
        };
    },
};
exports.EmailChannelAdapter = exports.FirebaseTriggerEmailAdapter;
async function sendTransactionalEmail(input) {
    return exports.FirebaseTriggerEmailAdapter.send(input);
}
const INVALID_FCM_ERROR_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
]);
/**
 * FCM Push adaptörü:
 * `user_devices` koleksiyonundan aktif cihazları (`limit(10)`) çeker,
 * geçersiz token'ları fiziksel silmek yerine `isActive: false` olarak yumuşak pasifleştirir.
 */
async function sendFcmPushToUser(input) {
    const devicesSnap = await input.db
        .collection('user_devices')
        .where('userId', '==', input.recipientUid)
        .where('isActive', '==', true)
        .limit(10)
        .get();
    if (devicesSnap.empty) {
        return {
            ok: false,
            status: 'failed',
            deliveryMode: isEmulatorRuntime() ? 'emulator_mock' : 'live',
            providerMessageId: null,
            errorCode: 'NO_ACTIVE_DEVICE',
            errorMessage: 'Kullanıcının kayıtlı aktif push cihazı bulunamadı.',
        };
    }
    const deviceEntries = devicesSnap.docs
        .map((docSnap) => ({
        ref: docSnap.ref,
        token: String(docSnap.data().fcmToken ?? '').trim(),
    }))
        .filter((entry) => entry.token.length > 0);
    if (deviceEntries.length === 0) {
        return {
            ok: false,
            status: 'failed',
            deliveryMode: isEmulatorRuntime() ? 'emulator_mock' : 'live',
            providerMessageId: null,
            errorCode: 'NO_VALID_FCM_TOKEN',
            errorMessage: 'Aktif cihaz kayıtlarında geçerli FCM token bulunamadı.',
        };
    }
    const allLocalPlaceholderTokens = deviceEntries.every((entry) => entry.token.startsWith('web_') || entry.token.startsWith('fcm_web_') || entry.token.startsWith('mock_'));
    if (isEmulatorRuntime() || allLocalPlaceholderTokens) {
        return {
            ok: true,
            status: 'mock_sent',
            deliveryMode: 'emulator_mock',
            providerMessageId: `mock_fcm_${(0, node_crypto_1.randomUUID)().slice(0, 12)}`,
        };
    }
    try {
        const messaging = (0, messaging_1.getMessaging)(firebase_admin_js_1.adminApp);
        const multicastResponse = await messaging.sendEachForMulticast({
            tokens: deviceEntries.map((e) => e.token),
            notification: {
                title: input.title.slice(0, 120),
                body: input.body.slice(0, 400),
            },
            data: input.actionLink
                ? { actionLink: input.actionLink.slice(0, 256) }
                : undefined,
        });
        // Geçersiz token'ları fiziksel silme yasağına uygun olarak `isActive: false` yap
        const deactivateUpdates = [];
        let firstMessageId = null;
        let firstErrorCode;
        let firstErrorMessage;
        multicastResponse.responses.forEach((resp, idx) => {
            if (resp.success) {
                if (!firstMessageId && resp.messageId) {
                    firstMessageId = resp.messageId;
                }
            }
            else {
                const code = resp.error?.code;
                if (!firstErrorCode && code) {
                    firstErrorCode = code;
                    firstErrorMessage = resp.error?.message;
                }
                if (code && INVALID_FCM_ERROR_CODES.has(code)) {
                    const target = deviceEntries[idx];
                    if (target) {
                        deactivateUpdates.push(target.ref.update({
                            isActive: false,
                            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                        }));
                    }
                }
            }
        });
        if (deactivateUpdates.length > 0) {
            await Promise.allSettled(deactivateUpdates);
        }
        if (multicastResponse.successCount > 0) {
            return {
                ok: true,
                status: 'sent',
                deliveryMode: 'live',
                providerMessageId: firstMessageId ?? `fcm_${(0, node_crypto_1.randomUUID)().slice(0, 12)}`,
            };
        }
        return {
            ok: false,
            status: 'failed',
            deliveryMode: 'live',
            providerMessageId: null,
            errorCode: firstErrorCode ?? 'FCM_SEND_FAILED',
            errorMessage: firstErrorMessage ?? 'Hiçbir cihaza push bildirimi ulaştırılamadı.',
        };
    }
    catch (err) {
        return {
            ok: false,
            status: 'failed',
            deliveryMode: 'live',
            providerMessageId: null,
            errorCode: 'FCM_RUNTIME_ERROR',
            errorMessage: err instanceof Error ? err.message : 'FCM push error',
        };
    }
}
function getWhatsAppWebhookSecret(provider) {
    if (provider === 'twilio') {
        return (0, server_secrets_js_1.getServerSecret)('TWILIO_AUTH_TOKEN') ?? '';
    }
    return (0, server_secrets_js_1.getServerSecret)('META_WHATSAPP_TOKEN') ?? '';
}
//# sourceMappingURL=channel-adapters.js.map