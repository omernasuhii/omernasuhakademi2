"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleWhatsAppInboundWebhook = void 0;
exports.classifyInboundWhatsAppCommand = classifyInboundWhatsAppCommand;
exports.verifyMetaWebhookChallengeToken = verifyMetaWebhookChallengeToken;
exports.parseInboundWhatsAppPayload = parseInboundWhatsAppPayload;
// FILE: functions/src/comms/whatsapp-inbound.functions.ts
const node_crypto_1 = require("node:crypto");
const v2_1 = require("firebase-functions/v2");
const https_1 = require("firebase-functions/v2/https");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const comms_utils_js_1 = require("./comms-utils.js");
const REGION = 'europe-west1';
const NINETY_DAYS_MS = 90 * 86_400_000;
const NOTIFICATION_TTL_DAYS = 30;
/** Gelen WhatsApp metnini iki yönlü komut veya serbest mesaj olarak sınıflandırır. */
function classifyInboundWhatsAppCommand(rawBody) {
    const norm = rawBody
        .trim()
        .toUpperCase()
        .replace(/İ/g, 'I')
        .replace(/Ö/g, 'O')
        .replace(/Ü/g, 'U')
        .replace(/Ş/g, 'S')
        .replace(/Ğ/g, 'G')
        .replace(/Ç/g, 'C');
    if (norm === 'DURUM' || norm === 'OZET' || norm === 'PROGRAM')
        return 'STATUS';
    if (norm === 'ONAY' || norm === 'EVET' || norm === 'KATILIYORUM')
        return 'CONFIRM_APPOINTMENT';
    return 'FREE_TEXT';
}
/** Sabit zamanlı (`timingSafeEqual`) Meta webhook doğrulama token kontrolü. */
function verifyMetaWebhookChallengeToken(providedToken, expectedToken) {
    if (!providedToken || !expectedToken)
        return false;
    const a = Buffer.from(providedToken.trim(), 'utf8');
    const b = Buffer.from(expectedToken.trim(), 'utf8');
    if (a.length === 0 || a.length !== b.length)
        return false;
    return (0, node_crypto_1.timingSafeEqual)(a, b);
}
/** Twilio veya Meta Cloud API gövdesinden gelen WhatsApp mesajını ayrıştırır. */
function parseInboundWhatsAppPayload(provider, bodyObj) {
    if (provider === 'twilio') {
        const rawFrom = String(bodyObj.From ?? '').replace(/^whatsapp:/i, '').trim();
        const rawBody = String(bodyObj.Body ?? '').trim();
        const msgId = String(bodyObj.MessageSid ?? bodyObj.SmsSid ?? '').trim();
        const normalized = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(rawFrom);
        if (!normalized.valid || !normalized.e164 || !rawBody)
            return null;
        return {
            provider: 'twilio',
            fromPhoneE164: normalized.e164,
            body: rawBody.slice(0, 1000),
            providerMessageId: msgId || `tw_in_${Date.now()}`,
        };
    }
    // Meta WhatsApp Cloud API formatı
    const entries = Array.isArray(bodyObj.entry) ? bodyObj.entry : [];
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object')
            continue;
        const changes = Array.isArray(entry.changes)
            ? entry.changes
            : [];
        for (const change of changes) {
            if (!change || typeof change !== 'object')
                continue;
            const val = change.value;
            const messages = Array.isArray(val?.messages) ? val?.messages : [];
            for (const msg of messages) {
                if (!msg || typeof msg !== 'object')
                    continue;
                const m = msg;
                const rawFrom = String(m.from ?? '').trim();
                const textObj = m.text;
                const rawBody = typeof textObj?.body === 'string' ? textObj.body.trim() : '';
                const msgId = typeof m.id === 'string' ? m.id.trim() : '';
                const normalized = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(rawFrom);
                if (normalized.valid && normalized.e164 && rawBody) {
                    return {
                        provider: 'meta',
                        fromPhoneE164: normalized.e164,
                        body: rawBody.slice(0, 1000),
                        providerMessageId: msgId || `meta_in_${Date.now()}`,
                    };
                }
            }
        }
    }
    return null;
}
function escapeXml(raw) {
    return raw
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
/**
 * Çift yönlü (Two-Way) WhatsApp Inbound Webhook:
 * - GET: Meta `hub.verify_token` doğrulaması (`timingSafeEqual`).
 * - POST: Twilio (`X-Twilio-Signature`) veya Meta (`X-Hub-Signature-256`) imzasını
 *   sabit zamanlı doğrular; geçersiz imzayı `403` + `error_logs` ile reddeder.
 * - Gelen mesajı `communication_logs`'a işler; `DURUM`, `ONAY` komutlarını yanıtlar,
 *   serbest mesajları öğrencinin aktif koçuna bildirim olarak iletir.
 */
exports.handleWhatsAppInboundWebhook = (0, https_1.onRequest)({ region: REGION, secrets: server_secrets_js_1.TWILIO_SECRETS }, async (req, res) => {
    // 1) Meta GET Challenge doğrulaması
    if (req.method === 'GET') {
        const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
        const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
        const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';
        const expectedVerifyToken = process.env.WHATSAPP_META_VERIFY_TOKEN?.trim() ||
            process.env.WHATSAPP_WEBHOOK_SECRET?.trim() ||
            (0, server_secrets_js_1.getServerSecret)('TWILIO_AUTH_TOKEN') ||
            '';
        if (mode === 'subscribe' && verifyMetaWebhookChallengeToken(token, expectedVerifyToken)) {
            res.status(200).type('text/plain').send(challenge);
            return;
        }
        res.status(403).json({ ok: false, error: 'invalid_verify_token' });
        return;
    }
    if (req.method !== 'POST') {
        res.status(405).json({ ok: false, error: 'method_not_allowed' });
        return;
    }
    const twilioSig = req.get('X-Twilio-Signature') ?? '';
    const metaSig = req.get('X-Hub-Signature-256') ?? '';
    const provider = metaSig ? 'meta' : 'twilio';
    const signatureHeader = provider === 'meta' ? metaSig : twilioSig;
    const secret = provider === 'meta'
        ? (process.env.WHATSAPP_META_APP_SECRET?.trim() || process.env.WHATSAPP_WEBHOOK_SECRET?.trim() || '')
        : ((0, server_secrets_js_1.getServerSecret)('TWILIO_AUTH_TOKEN') || process.env.WHATSAPP_WEBHOOK_SECRET?.trim() || '');
    const requestUrl = `${req.protocol}://${req.get('host') ?? ''}${req.originalUrl}`;
    const bodyObj = req.body && typeof req.body === 'object' ? req.body : {};
    const twilioFormParams = {};
    if (provider === 'twilio') {
        for (const [k, v] of Object.entries(bodyObj)) {
            twilioFormParams[k] = String(v ?? '');
        }
    }
    const isValidSig = (0, comms_utils_js_1.verifyWhatsAppWebhookSignature)(provider === 'meta' ? 'meta_cloud' : 'twilio', {
        secret,
        signatureHeader,
        requestUrl,
        twilioFormParams,
        rawBody: req.rawBody ?? JSON.stringify(bodyObj),
    });
    if (!isValidSig) {
        await firebase_admin_js_1.db.collection('error_logs').add({
            source: 'cloud_function',
            severity: 'critical',
            errorCode: 'WHATSAPP_INBOUND_INVALID_SIGNATURE',
            message: `Geçersiz çift yönlü WhatsApp (${provider}) webhook imzası reddedildi.`,
            stackTrace: null,
            routePath: '/handleWhatsAppInboundWebhook',
            userId: null,
            orgId: null,
            metadata: { provider },
            status: 'open',
            resolvedBy: null,
            resolvedAt: null,
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: firebase_admin_js_1.Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
        });
        res.status(403).json({ ok: false, error: 'invalid_signature' });
        return;
    }
    const parsed = parseInboundWhatsAppPayload(provider, bodyObj);
    if (!parsed) {
        res.status(200).json({ ok: true, ignored: true });
        return;
    }
    try {
        // Kullanıcıyı telefon numarasından eşle
        const usersSnap = await firebase_admin_js_1.db
            .collection('users')
            .where('phoneNumber', '==', parsed.fromPhoneE164)
            .limit(1)
            .get();
        const matchedUser = usersSnap.empty ? null : usersSnap.docs[0];
        const userId = matchedUser?.id ?? null;
        const command = classifyInboundWhatsAppCommand(parsed.body);
        const maskedPhone = (0, comms_utils_js_1.maskRecipientForLog)('whatsapp', parsed.fromPhoneE164);
        const inboundRef = firebase_admin_js_1.db.collection('communication_logs').doc();
        await inboundRef.set({
            id: inboundRef.id,
            orgId: null,
            channel: 'whatsapp',
            direction: 'inbound',
            recipient: maskedPhone,
            templateName: 'whatsapp_inbound',
            providerMessageId: parsed.providerMessageId,
            userId,
            deliveryStatus: 'received',
            payloadSummary: {
                provider,
                command,
                preview: parsed.body.slice(0, 140),
            },
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: firebase_admin_js_1.Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
        });
        let replyText = 'Mesajınız alındı ve ilgili eğitim koçunuza iletildi. — FocusON Akademi';
        if (userId && command === 'STATUS') {
            const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
            const daySnap = await firebase_admin_js_1.db.collection('daily_programs').doc(`${userId}_${todayIso}`).get();
            const tasks = daySnap.exists && Array.isArray(daySnap.data()?.tasks)
                ? daySnap.data()?.tasks
                : [];
            const active = tasks.filter((t) => t.blockType !== 'break');
            const completed = active.filter((t) => t.status === 'completed').length;
            replyText =
                active.length > 0
                    ? `Bugünkü (${todayIso}) program durumunuz: ${completed}/${active.length} görev tamamlandı.`
                    : `Bugün (${todayIso}) için kayıtlı bir çalışma göreviniz bulunmuyor.`;
        }
        else if (userId && command === 'CONFIRM_APPOINTMENT') {
            const apptsSnap = await firebase_admin_js_1.db
                .collection('appointments')
                .where('studentId', '==', userId)
                .where('status', '==', 'pending')
                .limit(1)
                .get();
            if (!apptsSnap.empty) {
                await apptsSnap.docs[0].ref.update({
                    status: 'confirmed',
                    updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                });
                replyText = 'Bekleyen randevunuz onaylandı. Görüşmek üzere! — FocusON Akademi';
            }
            else {
                replyText = 'Onay bekleyen aktif bir randevunuz bulunamadı.';
            }
        }
        else if (userId) {
            // Serbest mesajı aktif koça bildirim olarak aktar
            const coachLinkSnap = await firebase_admin_js_1.db
                .collection('student_provider_links')
                .where('studentId', '==', userId)
                .where('providerRole', '==', 'coach')
                .where('accessStatus', '==', 'active')
                .limit(1)
                .get();
            if (!coachLinkSnap.empty) {
                const coachId = String(coachLinkSnap.docs[0].data().providerId ?? '').trim();
                const orgId = coachLinkSnap.docs[0].data().orgId ?? null;
                if (coachId) {
                    const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
                    await notifRef.set({
                        id: notifRef.id,
                        userId: coachId,
                        orgId,
                        category: 'communication',
                        title: 'WhatsApp Yanıtı Geldi',
                        body: parsed.body.slice(0, 220),
                        actionUrl: `/koc/ogrenciler/${userId}/ozet`,
                        isRead: false,
                        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(NOTIFICATION_TTL_DAYS),
                    });
                }
            }
        }
        if (provider === 'twilio') {
            const replyLogRef = firebase_admin_js_1.db.collection('communication_logs').doc();
            await replyLogRef.set({
                id: replyLogRef.id,
                orgId: null,
                userId,
                channel: 'whatsapp',
                direction: 'outbound',
                recipient: maskedPhone,
                templateName: 'whatsapp_inbound_autoreply',
                providerMessageId: parsed.providerMessageId ? `reply_${parsed.providerMessageId}` : null,
                deliveryStatus: 'sent',
                payloadSummary: {
                    provider: 'twilio',
                    command,
                    replyPreview: replyText.slice(0, 140),
                },
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                expiresAt: firebase_admin_js_1.Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
            }).catch(() => undefined);
            res
                .status(200)
                .type('text/xml; charset=utf-8')
                .send(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(replyText)}</Message></Response>`);
            return;
        }
        res.status(200).json({ ok: true, command, replyText });
    }
    catch (err) {
        v2_1.logger.error('handleWhatsAppInboundWebhook failed', {
            provider,
            error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ ok: false, error: 'internal_error' });
    }
});
//# sourceMappingURL=whatsapp-inbound.functions.js.map