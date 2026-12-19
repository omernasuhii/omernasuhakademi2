"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeTurkishPhoneE164 = normalizeTurkishPhoneE164;
exports.renderCommsTemplate = renderCommsTemplate;
exports.isWithinQuietHoursIstanbul = isWithinQuietHoursIstanbul;
exports.buildCommsDedupKey = buildCommsDedupKey;
exports.verifyWhatsAppWebhookSignature = verifyWhatsAppWebhookSignature;
exports.maskRecipientForLog = maskRecipientForLog;
exports.formatIstanbulDateIso = formatIstanbulDateIso;
exports.parseIstanbulDateTimeMs = parseIstanbulDateTimeMs;
exports.formatIstanbulTimeHHMM = formatIstanbulTimeHHMM;
// FILE: functions/src/comms/comms-utils.ts
const node_crypto_1 = require("node:crypto");
/**
 * Türkiye GSM numaralarını (+905XXXXXXXXX) sıkı E.164 formatına normalize eder.
 * Sabit hatlar, maskelenmiş numaralar veya geçersiz uzunluklar reddedilir.
 */
function normalizeTurkishPhoneE164(rawPhone) {
    if (!rawPhone || typeof rawPhone !== 'string') {
        return { valid: false, reason: 'missing_phone' };
    }
    const trimmed = rawPhone.trim();
    if (!trimmed) {
        return { valid: false, reason: 'missing_phone' };
    }
    if (trimmed.includes('*')) {
        return { valid: false, reason: 'masked_phone' };
    }
    // Yalnızca izin verilen ayırıcıları temizle; harf vb. varsa reddet
    if (/[^0-9+\-\s().]/.test(trimmed)) {
        return { valid: false, reason: 'invalid_characters' };
    }
    let digits = trimmed.replace(/[^0-9]/g, '');
    if (digits.startsWith('00')) {
        digits = digits.slice(2);
    }
    let local10 = '';
    if (digits.length === 10 && digits.startsWith('5')) {
        local10 = digits;
    }
    else if (digits.length === 11 && digits.startsWith('05')) {
        local10 = digits.slice(1);
    }
    else if (digits.length === 12 && digits.startsWith('905')) {
        local10 = digits.slice(2);
    }
    else {
        return { valid: false, reason: 'not_turkish_mobile' };
    }
    if (!/^5[0-9]{9}$/.test(local10)) {
        return { valid: false, reason: 'not_turkish_mobile' };
    }
    const metaDigits = `90${local10}`;
    const e164 = `+${metaDigits}`;
    return {
        valid: true,
        e164,
        twilioWhatsApp: `whatsapp:${e164}`,
        metaDigits,
    };
}
/**
 * Şablon içindeki {{degisken}} yer tutucularını kontrol karakterleri ve HTML etiketlerinden
 * arındırarak güvenli şekilde doldurur. Eksik değişkenler ham {{...}} yerine "—" ile değiştirilir.
 */
function renderCommsTemplate(templateText, variables) {
    const safeTemplate = typeof templateText === 'string' ? templateText : '';
    return safeTemplate.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, rawKey) => {
        const val = variables[rawKey];
        if (val === null || val === undefined) {
            return '—';
        }
        const sanitized = String(val)
            .replace(/<[^>]*>/g, '')
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        return sanitized.length > 0 ? sanitized.slice(0, 240) : '—';
    });
}
/**
 * Verilen UTC zaman damgasının Europe/Istanbul saat diliminde sessiz saatler
 * (varsayılan 22:00 – 08:00) içinde olup olmadığını hesaplar.
 */
function isWithinQuietHoursIstanbul(nowMs, startHour = 22, endHour = 8) {
    const safeStart = ((Math.floor(startHour) % 24) + 24) % 24;
    const safeEnd = ((Math.floor(endHour) % 24) + 24) % 24;
    if (safeStart === safeEnd) {
        return false;
    }
    const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Istanbul',
        hour: '2-digit',
        hour12: false,
    });
    const hourStr = formatter.format(new Date(nowMs));
    const parsed = Number.parseInt(hourStr, 10);
    const hour = Number.isFinite(parsed) ? parsed % 24 : 0;
    if (safeStart > safeEnd) {
        // Gece yarısı sarımı (ör. 22:00 -> 08:00)
        return hour >= safeStart || hour < safeEnd;
    }
    return hour >= safeStart && hour < safeEnd;
}
/**
 * Aynı olay + alıcı + kanal + referans kaydı için deterministik ve Firestore belge ID'si uyumlu
 * tekilleştirme anahtarı üretir.
 */
function buildCommsDedupKey(eventType, recipientUid, channel, referenceId) {
    const cleanPart = (value, maxLen) => value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .slice(0, maxLen) || 'na';
    const rawPayload = `${eventType.trim()}|${recipientUid.trim()}|${channel.trim()}|${referenceId.trim()}`;
    const hash = (0, node_crypto_1.createHash)('sha256').update(rawPayload).digest('hex').slice(0, 16);
    return `${cleanPart(eventType, 24)}_${cleanPart(channel, 12)}_${hash}`;
}
function safeTimingEqualUtf8(expected, actual) {
    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(actual, 'utf8');
    if (expectedBuf.length !== actualBuf.length) {
        return false;
    }
    return (0, node_crypto_1.timingSafeEqual)(expectedBuf, actualBuf);
}
/**
 * Twilio (X-Twilio-Signature, HMAC-SHA1 Base64) ve Meta Cloud API
 * (X-Hub-Signature-256, HMAC-SHA256 Hex) webhook imzalarını sabit zamanlı doğrular.
 */
function verifyWhatsAppWebhookSignature(provider, params) {
    const secret = params.secret?.trim();
    const signature = params.signatureHeader?.trim();
    if (!secret || !signature) {
        return false;
    }
    if (provider === 'twilio') {
        const baseUrl = params.requestUrl?.trim() ?? '';
        if (!baseUrl) {
            return false;
        }
        const form = params.twilioFormParams ?? {};
        const sortedKeys = Object.keys(form).sort();
        let data = baseUrl;
        for (const key of sortedKeys) {
            data += key + (form[key] ?? '');
        }
        const expected = (0, node_crypto_1.createHmac)('sha1', secret).update(data, 'utf8').digest('base64');
        return safeTimingEqualUtf8(expected, signature);
    }
    // meta_cloud
    const rawBody = params.rawBody ?? '';
    const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
    const expectedHex = (0, node_crypto_1.createHmac)('sha256', secret).update(bodyBuf).digest('hex');
    const expectedHeader = `sha256=${expectedHex}`;
    return safeTimingEqualUtf8(expectedHeader, signature);
}
/**
 * KVKK gereği `communication_logs.recipient` alanına ham telefon veya e-posta yazmaz;
 * maskelenmiş değer üretir.
 */
function maskRecipientForLog(channel, rawRecipient) {
    const value = (rawRecipient ?? '').trim();
    if (!value) {
        return '***';
    }
    if (channel === 'whatsapp') {
        const clean = value.replace(/^whatsapp:/i, '');
        if (clean.length >= 9) {
            return `${clean.slice(0, 4)}***${clean.slice(-4)}`;
        }
        return '+905***';
    }
    if (channel === 'email') {
        const atIndex = value.indexOf('@');
        if (atIndex > 1) {
            return `${value[0]}***${value.slice(atIndex)}`;
        }
        return '***@***';
    }
    if (value.length > 10) {
        return `${value.slice(0, 4)}***${value.slice(-3)}`;
    }
    return value;
}
/**
 * Europe/Istanbul saat diliminde YYYY-MM-DD tarih dizesi üretir.
 */
function formatIstanbulDateIso(nowMs) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date(nowMs));
    const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
    const month = parts.find((p) => p.type === 'month')?.value ?? '01';
    const day = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${year}-${month}-${day}`;
}
/**
 * Europe/Istanbul (sabit UTC+3) tarih (YYYY-MM-DD) ve saat (HH:mm) ikilisini UTC epoch ms'ye çevirir.
 */
function parseIstanbulDateTimeMs(dateIso, timeHHMM) {
    if (!dateIso || !timeHHMM)
        return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso.trim()))
        return null;
    if (!/^\d{2}:\d{2}$/.test(timeHHMM.trim()))
        return null;
    const parsed = Date.parse(`${dateIso.trim()}T${timeHHMM.trim()}:00+03:00`);
    return Number.isFinite(parsed) ? parsed : null;
}
function formatIstanbulTimeHHMM(nowMs) {
    return new Intl.DateTimeFormat('tr-TR', {
        timeZone: 'Europe/Istanbul',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(new Date(nowMs));
}
//# sourceMappingURL=comms-utils.js.map