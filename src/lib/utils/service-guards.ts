// FILE: src/lib/utils/service-guards.ts
import { Timestamp } from 'firebase/firestore';
import type { AuditFieldChange } from '@/lib/types/domains/system';

const SENSITIVE_KEY_SET = new Set<string>([
  'password',
  'token',
  'authtoken',
  'accesstoken',
  'refreshtoken',
  'secret',
  'apikey',
  'merchantkey',
  'merchantsalt',
  'iban',
  'cardnumber',
  'cvv',
  'tckimlik',
]);

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|auth_?token|access_?token|refresh_?token|secret|api_?key|merchant_?key|merchant_?salt|iban|card_?number|cvv|tc_?kimlik)/i;

const FORBIDDEN_BASE64_MEDIA_PREFIX_REGEX =
  /^\s*data:(image\/|application\/pdf|audio\/|video\/)/i;

const FORBIDDEN_BASE64_MEDIA_INLINE_REGEX =
  /data:(image\/[a-z0-9.+-]+|application\/pdf|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+);base64,/i;

const IGNORED_DIFF_KEYS = new Set<string>([
  'updatedAt',
  'createdAt',
  'lastSeenAt',
  'expiresAt',
]);

export interface GuardViolationError extends Error {
  readonly code: string;
  readonly userMessage: string;
  readonly severity: 'warning' | 'error' | 'critical';
  readonly context?: Record<string, unknown>;
}

function createGuardError(
  code: string,
  userMessage: string,
  context?: Record<string, unknown>
): GuardViolationError {
  const err = new Error(userMessage) as GuardViolationError & {
    code: string;
    userMessage: string;
    severity: 'warning' | 'error' | 'critical';
    context?: Record<string, unknown>;
  };
  err.name = 'AppError';
  err.code = code;
  err.userMessage = userMessage;
  err.severity = 'error';
  err.context = context;
  return err;
}

export function isSensitiveKeyName(key: string): boolean {
  const normalized = key.replace(/[\s_-]+/g, '').toLowerCase();
  if (SENSITIVE_KEY_SET.has(normalized)) {
    return true;
  }
  return SENSITIVE_KEY_PATTERN.test(key);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (value instanceof Date || value instanceof Timestamp) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Firestore yazma yüklerindeki `undefined` alanları özyinelemeli temizler;
 * `Timestamp`, `Date`, `FieldValue` (`serverTimestamp`, `increment` vb.) nesnelerine dokunmaz.
 */
export function stripUndefinedDeep<T>(input: T, depth = 0): T {
  if (depth > 16 || input === null || input === undefined) {
    return input;
  }
  if (Array.isArray(input)) {
    const cleaned = input
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item, depth + 1));
    return cleaned as unknown as T;
  }
  if (isPlainRecord(input)) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) {
        out[key] = stripUndefinedDeep(value, depth + 1);
      }
    }
    return out as T;
  }
  return input;
}

/**
 * Hata veya denetim loglarına yazılmadan önce nesneleri özyinelemeli tarayıp
 * hassas anahtarları (`password`, `token`, `authToken`, `accessToken`, `refreshToken`,
 * `secret`, `apiKey`, `merchantKey`, `merchantSalt`, `iban`, `cardNumber`, `cvv`, `tcKimlik`)
 * "[REDACTED]" ile maskeler.
 */
export function redactSensitiveData(input: unknown, depth = 0): unknown {
  if (depth > 12) {
    return '[MAX_DEPTH]';
  }
  if (input === null || input === undefined) {
    return input;
  }
  if (typeof input === 'string' || typeof input === 'number' || typeof input === 'boolean') {
    return input;
  }
  if (input instanceof Timestamp || input instanceof Date) {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSensitiveData(item, depth + 1));
  }
  if (isPlainRecord(input)) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (isSensitiveKeyName(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactSensitiveData(value, depth + 1);
      }
    }
    return out;
  }
  return String(input);
}

/**
 * Firestore 1 MB doküman limitini korumak için yazılacak veride
 * `data:image/`, `data:application/pdf`, `data:audio/`, `data:video/` ile başlayan
 * Base64 medya dizgilerini yakalar ve `BASE64_MEDIA_FORBIDDEN` fırlatır.
 * Temiz düz metin `<svg>` (`aiDiagramSvg` vb.) engellenmez.
 */
export function assertNoBase64Media(payload: unknown, currentPath = 'root'): void {
  if (payload === null || payload === undefined) {
    return;
  }
  if (typeof payload === 'string') {
    const trimmed = payload.trimStart();
    if (trimmed.startsWith('<svg') || trimmed.startsWith('<?xml')) {
      return;
    }
    if (
      FORBIDDEN_BASE64_MEDIA_PREFIX_REGEX.test(trimmed) ||
      FORBIDDEN_BASE64_MEDIA_INLINE_REGEX.test(trimmed)
    ) {
      throw createGuardError(
        'BASE64_MEDIA_FORBIDDEN',
        `Veritabanına Base64 medya gömülemez (${currentPath}). Lütfen dosyayı Cloud Storage'a yükleyip yalnızca URL veya storagePath kaydedin.`,
        { fieldPath: currentPath }
      );
    }
    return;
  }
  if (Array.isArray(payload)) {
    for (let i = 0; i < payload.length; i += 1) {
      assertNoBase64Media(payload[i], `${currentPath}[${i}]`);
    }
    return;
  }
  if (isPlainRecord(payload)) {
    for (const [key, value] of Object.entries(payload)) {
      assertNoBase64Media(value, currentPath === 'root' ? key : `${currentPath}.${key}`);
    }
  }
}

function normalizeForComparison(value: unknown): string {
  if (value === undefined) return '__undefined__';
  if (value === null) return 'null';
  if (value instanceof Timestamp) {
    return `ts:${value.toMillis()}`;
  }
  if (value instanceof Date) {
    return `date:${value.getTime()}`;
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return `${typeof value}:${String(value)}`;
}

/**
 * Güncelleme işlemlerinde yalnızca gerçekten değişen alanları `{ [field]: { from, to } }`
 * biçiminde hesaplar; değişmeyen alanları ve hassas anahtarları maskeleyerek döndürür.
 */
export function computeChangesDiff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown>
): Record<string, AuditFieldChange> | null {
  const safeBefore = before ?? {};
  const diff: Record<string, AuditFieldChange> = {};

  for (const [key, nextVal] of Object.entries(after)) {
    if (nextVal === undefined || IGNORED_DIFF_KEYS.has(key)) {
      continue;
    }

    const prevVal = safeBefore[key];
    if (normalizeForComparison(prevVal) === normalizeForComparison(nextVal)) {
      continue;
    }

    const redactedFrom = isSensitiveKeyName(key)
      ? '[REDACTED]'
      : redactSensitiveData(prevVal ?? null);
    const redactedTo = isSensitiveKeyName(key)
      ? '[REDACTED]'
      : redactSensitiveData(nextVal);

    diff[key] = {
      from: redactedFrom,
      to: redactedTo,
      before: redactedFrom,
      after: redactedTo,
    };
  }

  return Object.keys(diff).length > 0 ? diff : null;
}

/**
 * Firestore TTL politikaları için `Timestamp.fromMillis(Date.now() + days * 86_400_000)` döndürür.
 */
export function computeExpiresAt(days: number): Timestamp {
  const safeDays = Number.isFinite(days) && days > 0 ? days : 30;
  return Timestamp.fromMillis(Date.now() + safeDays * 86_400_000);
}
