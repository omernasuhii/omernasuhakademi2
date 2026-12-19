"use strict";
// FILE: functions/src/config/server-secrets.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.SERVER_SECRET_KEYS = void 0;
exports.getServerSecret = getServerSecret;
exports.hasServerSecret = hasServerSecret;
/**
 * Yalnızca sunucu tarafında (`functions/`) okunmasına izin verilen 11 ortam/gizli anahtar.
 * Ön yüzde `VITE_` önekiyle kullanılması kesinlikle yasaktır.
 */
exports.SERVER_SECRET_KEYS = [
    'GEMINI_API_KEY',
    'PAYTR_MERCHANT_ID',
    'PAYTR_MERCHANT_KEY',
    'PAYTR_MERCHANT_SALT',
    'IYZICO_API_KEY',
    'IYZICO_SECRET_KEY',
    'TWILIO_ACCOUNT_SID',
    'TWILIO_AUTH_TOKEN',
    'TWILIO_WHATSAPP_FROM',
    'META_WHATSAPP_TOKEN',
    'META_WHATSAPP_PHONE_ID',
];
/**
 * Ortam değişkenini (`process.env[key]`) hem yerel / AI Studio `.env` hem de
 * Cloud Functions çalışma zamanı ile uyumlu tek merkezden okur.
 * Boş veya yalnızca boşluk karakteri içeriyorsa `null` döndürür.
 */
function getServerSecret(key) {
    const raw = process.env[key];
    if (typeof raw !== 'string') {
        return null;
    }
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
}
/**
 * Gizli anahtarın tanımlı olup olmadığını değer veya uzunluk sızdırmadan
 * yalnızca boolean olarak kontrol eder.
 */
function hasServerSecret(key) {
    return getServerSecret(key) !== null;
}
//# sourceMappingURL=server-secrets.js.map