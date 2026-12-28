// FILE: functions/src/config/server-secrets.ts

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
