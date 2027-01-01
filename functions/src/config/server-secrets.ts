// FILE: functions/src/config/server-secrets.ts
import { defineSecret } from 'firebase-functions/params';

/**
 * Yalnızca sunucu tarafında (`functions/`) okunmasına izin verilen 7 ortam/gizli anahtar.
 * Ön yüzde `VITE_` önekiyle kullanılması kesinlikle yasaktır.
 */
export const SERVER_SECRET_KEYS = [
  'GEMINI_API_KEY',
  'PAYTR_MERCHANT_ID',
  'PAYTR_MERCHANT_KEY',
  'PAYTR_MERCHANT_SALT',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_WHATSAPP_FROM',
] as const;

export type ServerSecretKey = (typeof SERVER_SECRET_KEYS)[number];

/**
 * Firebase Functions v2 / Cloud Run kalıcı Secret Manager tanımları.
 * Fonksiyon seçeneklerinde (`secrets: [...]`) en az yetki (least-privilege) ilkesiyle bağlanır;
 * `firebase deploy --only functions` çalıştırıldığında Cloud Run secret bağlantıları otomatik korunur.
 */
export const GEMINI_API_KEY_SECRET = defineSecret('GEMINI_API_KEY');
export const PAYTR_MERCHANT_ID_SECRET = defineSecret('PAYTR_MERCHANT_ID');
export const PAYTR_MERCHANT_KEY_SECRET = defineSecret('PAYTR_MERCHANT_KEY');
export const PAYTR_MERCHANT_SALT_SECRET = defineSecret('PAYTR_MERCHANT_SALT');
export const TWILIO_ACCOUNT_SID_SECRET = defineSecret('TWILIO_ACCOUNT_SID');
export const TWILIO_AUTH_TOKEN_SECRET = defineSecret('TWILIO_AUTH_TOKEN');
export const TWILIO_WHATSAPP_FROM_SECRET = defineSecret('TWILIO_WHATSAPP_FROM');

export const GEMINI_SECRETS = [GEMINI_API_KEY_SECRET];

export const PAYTR_SECRETS = [
  PAYTR_MERCHANT_ID_SECRET,
  PAYTR_MERCHANT_KEY_SECRET,
  PAYTR_MERCHANT_SALT_SECRET,
];

export const TWILIO_SECRETS = [
  TWILIO_ACCOUNT_SID_SECRET,
  TWILIO_AUTH_TOKEN_SECRET,
  TWILIO_WHATSAPP_FROM_SECRET,
];

/** Yalnızca HMAC imzalama/doğrulama (OTP proof, ICS feed, paylaşım tokenı) için gereken secret */
export const TWILIO_HMAC_SECRETS = [TWILIO_AUTH_TOKEN_SECRET];

export const ALL_SERVER_SECRETS = [
  ...GEMINI_SECRETS,
  ...PAYTR_SECRETS,
  ...TWILIO_SECRETS,
];

/**
 * Ortam değişkenini (`process.env[key]`) hem yerel / AI Studio `.env` hem de
 * Cloud Functions çalışma zamanı ile uyumlu tek merkezden okur.
 * Boş veya yalnızca boşluk karakteri içeriyorsa `null` döndürür.
 */
export function getServerSecret(key: ServerSecretKey): string | null {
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
export function hasServerSecret(key: ServerSecretKey): boolean {
  return getServerSecret(key) !== null;
}
