"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALL_SERVER_SECRETS = exports.TWILIO_HMAC_SECRETS = exports.TWILIO_SECRETS = exports.PAYTR_SECRETS = exports.GEMINI_SECRETS = exports.TWILIO_WHATSAPP_FROM_SECRET = exports.TWILIO_AUTH_TOKEN_SECRET = exports.TWILIO_ACCOUNT_SID_SECRET = exports.PAYTR_MERCHANT_SALT_SECRET = exports.PAYTR_MERCHANT_KEY_SECRET = exports.PAYTR_MERCHANT_ID_SECRET = exports.GEMINI_API_KEY_SECRET = exports.SERVER_SECRET_KEYS = void 0;
exports.getServerSecret = getServerSecret;
exports.hasServerSecret = hasServerSecret;
// FILE: functions/src/config/server-secrets.ts
const params_1 = require("firebase-functions/params");
/**
 * Yalnızca sunucu tarafında (`functions/`) okunmasına izin verilen 7 ortam/gizli anahtar.
 * Ön yüzde `VITE_` önekiyle kullanılması kesinlikle yasaktır.
 */
exports.SERVER_SECRET_KEYS = [
    'GEMINI_API_KEY',
    'PAYTR_MERCHANT_ID',
    'PAYTR_MERCHANT_KEY',
    'PAYTR_MERCHANT_SALT',
    'TWILIO_ACCOUNT_SID',
    'TWILIO_AUTH_TOKEN',
    'TWILIO_WHATSAPP_FROM',
];
/**
 * Firebase Functions v2 / Cloud Run kalıcı Secret Manager tanımları.
 * Fonksiyon seçeneklerinde (`secrets: [...]`) en az yetki (least-privilege) ilkesiyle bağlanır;
 * `firebase deploy --only functions` çalıştırıldığında Cloud Run secret bağlantıları otomatik korunur.
 */
exports.GEMINI_API_KEY_SECRET = (0, params_1.defineSecret)('GEMINI_API_KEY');
exports.PAYTR_MERCHANT_ID_SECRET = (0, params_1.defineSecret)('PAYTR_MERCHANT_ID');
exports.PAYTR_MERCHANT_KEY_SECRET = (0, params_1.defineSecret)('PAYTR_MERCHANT_KEY');
exports.PAYTR_MERCHANT_SALT_SECRET = (0, params_1.defineSecret)('PAYTR_MERCHANT_SALT');
exports.TWILIO_ACCOUNT_SID_SECRET = (0, params_1.defineSecret)('TWILIO_ACCOUNT_SID');
exports.TWILIO_AUTH_TOKEN_SECRET = (0, params_1.defineSecret)('TWILIO_AUTH_TOKEN');
exports.TWILIO_WHATSAPP_FROM_SECRET = (0, params_1.defineSecret)('TWILIO_WHATSAPP_FROM');
exports.GEMINI_SECRETS = [exports.GEMINI_API_KEY_SECRET];
exports.PAYTR_SECRETS = [
    exports.PAYTR_MERCHANT_ID_SECRET,
    exports.PAYTR_MERCHANT_KEY_SECRET,
    exports.PAYTR_MERCHANT_SALT_SECRET,
];
exports.TWILIO_SECRETS = [
    exports.TWILIO_ACCOUNT_SID_SECRET,
    exports.TWILIO_AUTH_TOKEN_SECRET,
    exports.TWILIO_WHATSAPP_FROM_SECRET,
];
/** Yalnızca HMAC imzalama/doğrulama (OTP proof, ICS feed, paylaşım tokenı) için gereken secret */
exports.TWILIO_HMAC_SECRETS = [exports.TWILIO_AUTH_TOKEN_SECRET];
exports.ALL_SERVER_SECRETS = [
    ...exports.GEMINI_SECRETS,
    ...exports.PAYTR_SECRETS,
    ...exports.TWILIO_SECRETS,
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