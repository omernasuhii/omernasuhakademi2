// FILE: functions/src/crm-hr/public-intake-guard.ts
import { HttpsError } from 'firebase-functions/v2/https';
import type { Firestore } from 'firebase-admin/firestore';

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_EMAIL_REQUESTS_IN_WINDOW = 3;
const MAX_IP_REQUESTS_IN_WINDOW = 8;

const inMemoryIpWindow = new Map<string, number[]>();
const inMemoryEmailWindow = new Map<string, number[]>();

const STRICT_EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function pruneTimestamps(list: number[], cutoff: number): number[] {
  return list.filter((ts) => ts >= cutoff);
}

function recordAndCheckMemoryBucket(
  store: Map<string, number[]>,
  key: string,
  limit: number,
  nowMs: number
): boolean {
  const cutoff = nowMs - RATE_WINDOW_MS;
  const current = pruneTimestamps(store.get(key) ?? [], cutoff);
  if (current.length >= limit) {
    store.set(key, current);
    return false;
  }
  current.push(nowMs);
  store.set(key, current);
  if (store.size > 2000) {
    for (const [entryKey, timestamps] of store.entries()) {
      const remaining = pruneTimestamps(timestamps, cutoff);
      if (remaining.length === 0) {
        store.delete(entryKey);
      } else {
        store.set(entryKey, remaining);
      }
    }
  }
  return true;
}

export function extractClientIp(rawRequest?: {
  ip?: string;
  headers?: Record<string, unknown>;
}): string {
  if (!rawRequest) return 'unknown';
  const forwarded = rawRequest.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  if (typeof rawRequest.ip === 'string' && rawRequest.ip.trim()) {
    return rawRequest.ip.trim().slice(0, 64);
  }
  return 'unknown';
}

export function validateStrictEmail(
  rawEmail: unknown,
  fieldLabel = 'E-posta'
): string {
  if (typeof rawEmail !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldLabel} metin olmalıdır.`);
  }
  const normalized = rawEmail.trim().toLowerCase();
  if (
    !normalized ||
    normalized.length > 160 ||
    !STRICT_EMAIL_REGEX.test(normalized)
  ) {
    throw new HttpsError(
      'invalid-argument',
      `Geçerli bir ${fieldLabel.toLowerCase()} adresi giriniz.`
    );
  }
  return normalized;
}

export function normalizeTurkishPhone(rawPhone: unknown): string {
  if (typeof rawPhone !== 'string') {
    throw new HttpsError(
      'invalid-argument',
      'Geçerli bir Türkiye telefon numarası giriniz.'
    );
  }
  const stripped = rawPhone.replace(/[\s().-]+/g, '');
  let nationalTen = '';
  if (/^\+905\d{9}$/.test(stripped) || /^\+90\d{10}$/.test(stripped)) {
    nationalTen = stripped.slice(3);
  } else if (/^90\d{10}$/.test(stripped)) {
    nationalTen = stripped.slice(2);
  } else if (/^0\d{10}$/.test(stripped)) {
    nationalTen = stripped.slice(1);
  } else if (/^5\d{9}$/.test(stripped)) {
    nationalTen = stripped;
  } else {
    throw new HttpsError(
      'invalid-argument',
      'Telefon numarası geçerli Türkiye formatında olmalıdır (ör. 05XX XXX XX XX).'
    );
  }
  return `+90${nationalTen}`;
}

export function validateOptionalHttpsUrl(
  rawUrl: unknown,
  fieldLabel = 'Bağlantı'
): string | null {
  if (rawUrl === null || rawUrl === undefined) {
    return null;
  }
  if (typeof rawUrl !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldLabel} metin olmalıdır.`);
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > 500) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldLabel} en fazla 500 karakter olabilir.`
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpsError(
      'invalid-argument',
      `${fieldLabel} geçerli bir URL olmalıdır.`
    );
  }
  if (parsed.protocol !== 'https:') {
    throw new HttpsError(
      'invalid-argument',
      `${fieldLabel} güvenlik gereği yalnızca https:// ile başlamalıdır.`
    );
  }
  return parsed.toString();
}

export function splitFullName(
  fullName: string
): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstName: '', lastName: '-' };
  }
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: '-' };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export function requireHqOrSuperAdmin(
  auth?: { uid?: string; token?: Record<string, unknown> } | null
): string {
  const uid = auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError(
      'unauthenticated',
      'Bu işlem için oturum açmanız gerekir.'
    );
  }
  const claims = auth?.token ?? {};
  const isSuper =
    claims.isSuperAdmin === true ||
    claims.role === 'super_admin' ||
    claims.super_admin === true;
  const isHq =
    claims.isHqAdmin === true ||
    claims.role === 'hq_admin' ||
    claims.hq_admin === true;
  if (!isSuper && !isHq) {
    throw new HttpsError(
      'permission-denied',
      'ADMIN_ACCESS_REQUIRED: Bu işlem yalnızca HQ veya Süper Yönetici yetkisiyle yapılabilir.'
    );
  }
  return uid;
}

export interface AssertPublicSubmissionSafeParams {
  db: Firestore;
  collectionName: 'crm_leads' | 'hr_applications';
  email: string;
  ipAddress: string;
  websiteTrap?: unknown;
  checkPersistedEmailWindow?: boolean;
}

export async function assertPublicSubmissionSafe(
  params: AssertPublicSubmissionSafeParams
): Promise<void> {
  if (
    typeof params.websiteTrap === 'string' &&
    params.websiteTrap.trim().length > 0
  ) {
    throw new HttpsError(
      'invalid-argument',
      'SPAM_HONEYPOT_TRIGGERED: Başvuru doğrulaması başarısız.'
    );
  }

  const nowMs = Date.now();
  const normalizedIp = params.ipAddress || 'unknown';
  if (normalizedIp !== 'unknown') {
    const ipOk = recordAndCheckMemoryBucket(
      inMemoryIpWindow,
      `${params.collectionName}:ip:${normalizedIp}`,
      MAX_IP_REQUESTS_IN_WINDOW,
      nowMs
    );
    if (!ipOk) {
      throw new HttpsError(
        'resource-exhausted',
        'RATE_LIMIT_EXCEEDED: Çok fazla başvuru denemesi yaptınız. Lütfen 15 dakika sonra tekrar deneyin.'
      );
    }
  }

  const memEmailOk = recordAndCheckMemoryBucket(
    inMemoryEmailWindow,
    `${params.collectionName}:email:${params.email}`,
    MAX_EMAIL_REQUESTS_IN_WINDOW,
    nowMs
  );
  if (!memEmailOk) {
    throw new HttpsError(
      'resource-exhausted',
      'RATE_LIMIT_EXCEEDED: Aynı e-posta adresiyle 15 dakika içinde en fazla 3 işlem yapılabilir.'
    );
  }

  if (params.checkPersistedEmailWindow !== false) {
    const cutoffMs = nowMs - RATE_WINDOW_MS;
    const recentSnap = await params.db
      .collection(params.collectionName)
      .where('email', '==', params.email)
      .limit(12)
      .get();

    let recentCount = 0;
    for (const docSnap of recentSnap.docs) {
      const createdAt = docSnap.get('createdAt') as
        | { toMillis?: () => number }
        | undefined;
      if (
        createdAt &&
        typeof createdAt.toMillis === 'function' &&
        createdAt.toMillis() >= cutoffMs
      ) {
        recentCount += 1;
      }
    }

    if (recentCount >= MAX_EMAIL_REQUESTS_IN_WINDOW) {
      throw new HttpsError(
        'resource-exhausted',
        'RATE_LIMIT_EXCEEDED: Bu e-posta adresiyle kısa süre içinde çok fazla başvuru gönderildi.'
      );
    }
  }
}
