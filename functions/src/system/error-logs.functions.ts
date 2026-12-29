// FILE: functions/src/system/error-logs.functions.ts
import { createHash } from 'node:crypto';
import type { QueryDocumentSnapshot } from 'firebase-admin/firestore';
import {
  HttpsError,
  onCall,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import {
  assertStaffPermission,
  isSuperAdminClaims,
} from '../auth/staff-permissions.js';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

const REGION = 'europe-west1' as const;

export const SYSTEM_ERROR_LOGS_COLLECTION = 'error_logs' as const;
export const AUDIT_LOGS_COLLECTION = 'audit_logs' as const;

export type SystemErrorSource =
  | 'client_boundary'
  | 'client_async'
  | 'client_window'
  | 'server';

export type SystemErrorSeverity = 'info' | 'warning' | 'error' | 'critical';

export type SystemErrorStatus =
  | 'open'
  | 'investigating'
  | 'resolved'
  | 'archived';

export interface SystemErrorLogDto {
  id: string;
  fingerprint: string;
  source: SystemErrorSource;
  severity: SystemErrorSeverity;
  status: SystemErrorStatus;
  route: string;
  message: string;
  stack: string | null;
  componentStack: string | null;
  metadata: Record<string, unknown> | null;
  userUid: string | null;
  userRoleId: string | null;
  userAgent: string | null;
  appVersion: string | null;
  occurrenceCount: number;
  firstOccurredAtIso: string | null;
  lastOccurredAtIso: string | null;
  resolutionNote: string | null;
  resolvedByUid: string | null;
  resolvedAtIso: string | null;
  isDeleted: boolean;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface LogSystemErrorResult {
  logged: true;
  deduplicated: boolean;
  logId: string;
}

export interface ListSystemErrorLogsCounts {
  open: number;
  investigating: number;
  resolved: number;
  archived: number;
  criticalOpen: number;
}

export interface ListSystemErrorLogsResult {
  counts: ListSystemErrorLogsCounts;
  items: SystemErrorLogDto[];
  totalMatched: number;
}

export interface UpdateSystemErrorLogStatusResult {
  updated: true;
  logId: string;
  status: SystemErrorStatus;
  isDeleted: boolean;
}

const VALID_SOURCES = new Set<SystemErrorSource>([
  'client_boundary',
  'client_async',
  'client_window',
  'server',
]);

const VALID_SEVERITIES = new Set<SystemErrorSeverity>([
  'info',
  'warning',
  'error',
  'critical',
]);

const VALID_STATUSES = new Set<SystemErrorStatus>([
  'open',
  'investigating',
  'resolved',
  'archived',
]);

const END_USER_BLOCKED_ROLES = new Set<string>([
  'student',
  'parent',
  'coach',
  'private_tutor',
  'institution_admin',
  'exam_coordinator',
  'turnstile_desk',
  'publisher',
  'store_admin',
  'library_admin',
  'demo_user',
]);

const SENSITIVE_METADATA_KEY_TOKENS: readonly string[] = [
  'password',
  'token',
  'secret',
  'authorization',
  'cookie',
  'apikey',
  'tc',
  'phone',
  'email',
];

const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_PATTERN =
  /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const GOOGLE_API_KEY_PATTERN = /AIza[0-9A-Za-z\-_]{20,}/g;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const TR_PHONE_PATTERN =
  /(?:\+?90|0)\s*5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/g;
const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const LONG_NUMBER_PATTERN = /\b\d{6,}\b/g;

const DEDUP_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const RATE_LIMIT_MAP_MAX_KEYS = 5000;
const METADATA_MAX_KEYS = 20;
const METADATA_MAX_DEPTH = 3;
const METADATA_MAX_SERIALIZED_LENGTH = 2000;
const ERROR_LOG_TTL_DAYS = 180;
const AUDIT_LOG_TTL_DAYS = 365;

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}

const errorLogRateLimitStore = new Map<string, RateLimitBucket>();

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if ('_methodName' in record || typeof record['toMillis'] === 'function') {
    return false;
  }
  return true;
}

function stripUndefinedInternal(
  value: unknown,
  seen: WeakSet<object>
): unknown {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return value;
    seen.add(value);
    try {
      const cleaned: unknown[] = [];
      for (const item of value) {
        if (item === undefined) continue;
        cleaned.push(stripUndefinedInternal(item, seen));
      }
      return cleaned;
    } finally {
      seen.delete(value);
    }
  }
  if (isPlainRecord(value)) {
    if (seen.has(value)) return value;
    seen.add(value);
    try {
      const cleaned: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value)) {
        if (entry === undefined) continue;
        cleaned[key] = stripUndefinedInternal(entry, seen);
      }
      return cleaned;
    } finally {
      seen.delete(value);
    }
  }
  return value;
}

function stripUndefinedDeep<T extends Record<string, unknown>>(payload: T): T {
  return stripUndefinedInternal(payload, new WeakSet<object>()) as T;
}

function safeTimestampToMs(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'object') {
    const candidate = value as Record<string, unknown>;
    if (typeof candidate['toMillis'] === 'function') {
      try {
        const ms = (candidate['toMillis'] as () => unknown)();
        if (typeof ms === 'number' && Number.isFinite(ms)) {
          return ms;
        }
      } catch {
        return null;
      }
    }
    if (typeof candidate['toDate'] === 'function') {
      try {
        const dt = (candidate['toDate'] as () => unknown)();
        if (dt instanceof Date && Number.isFinite(dt.getTime())) {
          return dt.getTime();
        }
      } catch {
        return null;
      }
    }
    const rawSeconds =
      typeof candidate['seconds'] === 'number'
        ? candidate['seconds']
        : typeof candidate['_seconds'] === 'number'
          ? candidate['_seconds']
          : null;
    if (rawSeconds !== null && Number.isFinite(rawSeconds)) {
      const rawNanos =
        typeof candidate['nanoseconds'] === 'number' &&
        Number.isFinite(candidate['nanoseconds'])
          ? candidate['nanoseconds']
          : typeof candidate['_nanoseconds'] === 'number' &&
              Number.isFinite(candidate['_nanoseconds'])
            ? candidate['_nanoseconds']
            : 0;
      const computed = Math.round(rawSeconds * 1000 + rawNanos / 1_000_000);
      return Number.isFinite(computed) ? computed : null;
    }
  }
  return null;
}

function timestampToIsoOrNull(value: unknown): string | null {
  const ms = safeTimestampToMs(value);
  if (ms === null) return null;
  try {
    return new Date(ms).toISOString();
  } catch {
    return null;
  }
}

/**
 * Hassas kimlik, oturum belirteci, API anahtarı ve PII kalıplarını maskeler,
 * sonucu `maxLength` sınırında güvenli biçimde kırpar.
 */
export function redactSensitiveText(raw: string, maxLength: number): string {
  const safeMax = Math.max(1, Math.trunc(Number.isFinite(maxLength) ? maxLength : 300));
  const masked = raw
    .trim()
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(JWT_PATTERN, '[JWT_REDACTED]')
    .replace(GOOGLE_API_KEY_PATTERN, '[API_KEY_REDACTED]')
    .replace(EMAIL_PATTERN, '[EMAIL_REDACTED]')
    .replace(TR_PHONE_PATTERN, '[PHONE_REDACTED]');

  if (masked.length <= safeMax) {
    return masked;
  }
  return `${masked.slice(0, safeMax)}...[truncated]`;
}

function isSensitiveMetadataKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_METADATA_KEY_TOKENS.some((token) => lower.includes(token));
}

function sanitizeMetadataNode(
  value: unknown,
  depth: number,
  seen: WeakSet<object>
): unknown {
  if (value === null || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string') {
    return redactSensitiveText(value, 300);
  }
  if (
    value === undefined ||
    typeof value === 'function' ||
    typeof value === 'symbol' ||
    typeof value === 'bigint'
  ) {
    return undefined;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : undefined;
  }
  if (depth >= METADATA_MAX_DEPTH) {
    return '[MAX_DEPTH]';
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);
    try {
      const cleaned: unknown[] = [];
      for (const item of value.slice(0, METADATA_MAX_KEYS)) {
        const sanitized = sanitizeMetadataNode(item, depth + 1, seen);
        if (sanitized !== undefined) {
          cleaned.push(sanitized);
        }
      }
      return cleaned;
    } finally {
      seen.delete(value);
    }
  }
  if (isPlainRecord(value)) {
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);
    try {
      const cleaned: Record<string, unknown> = {};
      let keyCount = 0;
      for (const [rawKey, entryValue] of Object.entries(value)) {
        if (keyCount >= METADATA_MAX_KEYS) {
          break;
        }
        const safeKey = rawKey.trim().slice(0, 64);
        if (!safeKey) continue;
        if (isSensitiveMetadataKey(safeKey)) {
          cleaned[safeKey] = '[REDACTED]';
          keyCount += 1;
          continue;
        }
        const sanitized = sanitizeMetadataNode(entryValue, depth + 1, seen);
        if (sanitized !== undefined) {
          cleaned[safeKey] = sanitized;
          keyCount += 1;
        }
      }
      return cleaned;
    } finally {
      seen.delete(value);
    }
  }
  return undefined;
}

/**
 * İstemciden gelen metadata nesnesini derinlik, anahtar sayısı, hassas alan adı
 * ve toplam serileştirilmiş boyut sınırlarıyla güvenli biçimde temizler.
 */
export function sanitizeMetadata(
  raw: unknown
): Record<string, unknown> | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const sanitized = sanitizeMetadataNode(raw, 0, new WeakSet<object>());
  if (!isPlainRecord(sanitized) || Object.keys(sanitized).length === 0) {
    return null;
  }

  let serialized = '';
  try {
    serialized = JSON.stringify(sanitized);
  } catch {
    return null;
  }

  if (serialized.length > METADATA_MAX_SERIALIZED_LENGTH) {
    return {
      truncated: true,
      preview: redactSensitiveText(serialized, 1800),
    };
  }

  return sanitized;
}

function normalizeForFingerprint(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(UUID_PATTERN, '#')
    .replace(LONG_NUMBER_PATTERN, '#')
    .replace(/\s+/g, ' ');
}

/**
 * Aynı kök hatayı 10 dakikalık pencerede tekilleştirmek için deterministik
 * 24 karakterli SHA-256 hex parmak izi üretir.
 */
export function buildErrorFingerprint(
  source: SystemErrorSource,
  route: string,
  message: string
): string {
  const normalizedRoute = normalizeForFingerprint(route).slice(0, 200);
  const normalizedMessage = normalizeForFingerprint(message).slice(0, 240);
  const input = `${source}|${normalizedRoute}|${normalizedMessage}`;
  return createHash('sha256').update(input).digest('hex').slice(0, 24);
}

function resolveRateLimitActorKey(request: CallableRequest<unknown>): string {
  if (request.auth?.uid) {
    return `uid:${request.auth.uid}`;
  }
  const forwardedHeader = request.rawRequest?.headers?.['x-forwarded-for'];
  const forwardedIp =
    typeof forwardedHeader === 'string'
      ? forwardedHeader.split(',')[0]?.trim()
      : Array.isArray(forwardedHeader)
        ? forwardedHeader[0]?.trim()
        : undefined;
  const rawIp =
    forwardedIp ||
    request.rawRequest?.ip ||
    request.rawRequest?.socket?.remoteAddress ||
    '';

  if (rawIp.trim()) {
    const hashedIp = createHash('sha256')
      .update(rawIp.trim())
      .digest('hex')
      .slice(0, 20);
    return `ip:${hashedIp}`;
  }
  return 'anonymous';
}

function checkInMemoryRateLimit(actorKey: string): void {
  const nowMs = Date.now();

  if (errorLogRateLimitStore.size > RATE_LIMIT_MAP_MAX_KEYS) {
    for (const [key, bucket] of errorLogRateLimitStore.entries()) {
      if (bucket.resetAtMs <= nowMs) {
        errorLogRateLimitStore.delete(key);
      }
    }
    if (errorLogRateLimitStore.size > RATE_LIMIT_MAP_MAX_KEYS) {
      errorLogRateLimitStore.clear();
    }
  }

  const existing = errorLogRateLimitStore.get(actorKey);
  if (!existing || existing.resetAtMs <= nowMs) {
    errorLogRateLimitStore.set(actorKey, {
      count: 1,
      resetAtMs: nowMs + RATE_LIMIT_WINDOW_MS,
    });
    return;
  }

  if (existing.count >= RATE_LIMIT_MAX_REQUESTS) {
    throw new HttpsError(
      'resource-exhausted',
      'ERROR_LOG_RATE_LIMITED'
    );
  }

  existing.count += 1;
}

async function assertCanManageSystemErrorLogs(
  request: CallableRequest<unknown>
): Promise<{ actorUid: string; roleId: string }> {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  }

  const actorUid = request.auth.uid;
  const token = (request.auth.token ?? {}) as Record<string, unknown>;

  if (
    isSuperAdminClaims(token) ||
    token['roleId'] === 'super_admin'
  ) {
    return { actorUid, roleId: 'super_admin' };
  }

  try {
    const verified = await assertStaffPermission(
      db,
      actorUid,
      token,
      'system.view_error_logs'
    );
    return { actorUid: verified.actorUid, roleId: verified.roleId };
  } catch (err: unknown) {
    const errCode =
      err &&
      typeof err === 'object' &&
      'code' in err &&
      typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : '';
    const isPermissionError = errCode === 'permission-denied';
    if (!isPermissionError) {
      throw err;
    }

    const tokenRole =
      typeof token['roleId'] === 'string'
        ? token['roleId'].trim()
        : typeof token['role'] === 'string'
          ? token['role'].trim()
          : '';

    const isHqAdminToken =
      token['isHqAdmin'] === true || tokenRole === 'hq_admin';

    if (!isHqAdminToken || END_USER_BLOCKED_ROLES.has(tokenRole)) {
      throw new HttpsError(
        'permission-denied',
        'MISSING_STAFF_PERMISSION: Sistem hata günlüklerine erişim yetkiniz bulunmamaktadır.'
      );
    }

    const roleSnap = await db.collection('rbac_roles').doc('hq_admin').get();
    if (roleSnap.exists) {
      const roleData = (roleSnap.data() ?? {}) as Record<string, unknown>;
      if (roleData['isActive'] === false) {
        throw new HttpsError(
          'permission-denied',
          'MISSING_STAFF_PERMISSION: HQ yönetici rolü pasif durumdadır.'
        );
      }
      const rawPerms = roleData['permissions'];
      if (
        rawPerms &&
        typeof rawPerms === 'object' &&
        !Array.isArray(rawPerms) &&
        (rawPerms as Record<string, unknown>)['system.view_error_logs'] === false
      ) {
        throw new HttpsError(
          'permission-denied',
          'MISSING_STAFF_PERMISSION: Sistem hata günlükleri yetkisi rol şablonunda kapatılmıştır.'
        );
      }
    }

    return { actorUid, roleId: 'hq_admin' };
  }
}

function parseSource(raw: unknown): SystemErrorSource {
  if (typeof raw === 'string' && VALID_SOURCES.has(raw as SystemErrorSource)) {
    return raw as SystemErrorSource;
  }
  return 'client_async';
}

function parseSeverity(
  raw: unknown,
  source: SystemErrorSource
): SystemErrorSeverity {
  if (
    typeof raw === 'string' &&
    VALID_SEVERITIES.has(raw as SystemErrorSeverity)
  ) {
    return raw as SystemErrorSeverity;
  }
  return source === 'client_boundary' ? 'critical' : 'error';
}

function parseStatus(raw: unknown): SystemErrorStatus {
  if (typeof raw === 'string' && VALID_STATUSES.has(raw as SystemErrorStatus)) {
    return raw as SystemErrorStatus;
  }
  return 'open';
}

function mapDocToDto(
  docId: string,
  data: Record<string, unknown>
): SystemErrorLogDto {
  const source = parseSource(data['source']);
  const severity = parseSeverity(data['severity'], source);
  const status = parseStatus(data['status']);

  const rawOccurrence = data['occurrenceCount'];
  const occurrenceCount =
    typeof rawOccurrence === 'number' &&
    Number.isFinite(rawOccurrence) &&
    rawOccurrence >= 1
      ? Math.trunc(rawOccurrence)
      : 1;

  const resolvedRoute =
    typeof data['routePath'] === 'string' && data['routePath']
      ? data['routePath']
      : typeof data['route'] === 'string'
        ? data['route']
        : 'unknown';
  const resolvedMessage =
    typeof data['errorMessage'] === 'string' && data['errorMessage']
      ? data['errorMessage']
      : typeof data['message'] === 'string'
        ? data['message']
        : '';
  const resolvedStack =
    typeof data['errorStack'] === 'string'
      ? data['errorStack']
      : typeof data['stack'] === 'string'
        ? data['stack']
        : null;
  const resolvedUserUid =
    typeof data['userId'] === 'string'
      ? data['userId']
      : typeof data['userUid'] === 'string'
        ? data['userUid']
        : null;

  return {
    id: docId,
    fingerprint:
      typeof data['fingerprint'] === 'string' ? data['fingerprint'] : '',
    source,
    severity,
    status,
    route: resolvedRoute,
    message: resolvedMessage,
    stack: resolvedStack,
    componentStack:
      typeof data['componentStack'] === 'string'
        ? data['componentStack']
        : null,
    metadata: isPlainRecord(data['metadata']) ? data['metadata'] : null,
    userUid: resolvedUserUid,
    userRoleId:
      typeof data['userRoleId'] === 'string' ? data['userRoleId'] : null,
    userAgent: typeof data['userAgent'] === 'string' ? data['userAgent'] : null,
    appVersion:
      typeof data['appVersion'] === 'string' ? data['appVersion'] : null,
    occurrenceCount,
    firstOccurredAtIso: timestampToIsoOrNull(
      data['firstOccurredAt'] ?? data['createdAt']
    ),
    lastOccurredAtIso: timestampToIsoOrNull(
      data['lastOccurredAt'] ?? data['updatedAt'] ?? data['createdAt']
    ),
    resolutionNote:
      typeof data['resolutionNote'] === 'string'
        ? data['resolutionNote']
        : null,
    resolvedByUid:
      typeof data['resolvedByUid'] === 'string' ? data['resolvedByUid'] : null,
    resolvedAtIso: timestampToIsoOrNull(data['resolvedAt']),
    isDeleted: data['isDeleted'] === true,
    createdAtIso: timestampToIsoOrNull(data['createdAt']),
    updatedAtIso: timestampToIsoOrNull(data['updatedAt'] ?? data['createdAt']),
  };
}

/**
 * 1) logSystemError — İstemci/Sunucu hata kayıtlarını PII maskelemesi, hız sınırı
 * ve 10 dakikalık SHA-256 parmak izi tekilleştirmesiyle `error_logs` koleksiyonuna kaydeder.
 */
export const logSystemError = onCall(
  { region: REGION, cors: true, maxInstances: 20 },
  async (request: CallableRequest<unknown>): Promise<LogSystemErrorResult> => {
    const actorKey = resolveRateLimitActorKey(request);
    checkInMemoryRateLimit(actorKey);

    if (!isPlainRecord(request.data)) {
      throw new HttpsError(
        'invalid-argument',
        'Hata raporu geçerli bir nesne olmalıdır.'
      );
    }

    const data = request.data;
    const rawMessage = typeof data['message'] === 'string' ? data['message'].trim() : '';
    if (!rawMessage) {
      throw new HttpsError(
        'invalid-argument',
        'Hata mesajı (message) boş olamaz.'
      );
    }

    const source = parseSource(data['source']);
    const severity = parseSeverity(data['severity'], source);

    const rawRoute = typeof data['route'] === 'string' ? data['route'].trim() : '';
    const route = rawRoute ? redactSensitiveText(rawRoute, 300) : 'unknown';
    const message = redactSensitiveText(rawMessage, 1000);

    const stack =
      typeof data['stack'] === 'string' && data['stack'].trim()
        ? redactSensitiveText(data['stack'], 4000)
        : null;

    const componentStack =
      typeof data['componentStack'] === 'string' && data['componentStack'].trim()
        ? redactSensitiveText(data['componentStack'], 2500)
        : null;

    const userAgent =
      typeof data['userAgent'] === 'string' && data['userAgent'].trim()
        ? redactSensitiveText(data['userAgent'], 300)
        : null;

    const appVersion =
      typeof data['appVersion'] === 'string' && data['appVersion'].trim()
        ? data['appVersion'].trim().slice(0, 64)
        : null;

    const errorCode =
      typeof data['errorCode'] === 'string' && data['errorCode'].trim()
        ? data['errorCode'].trim().slice(0, 64)
        : source.toUpperCase();

    const metadata = sanitizeMetadata(data['metadata']) ?? {};
    const fingerprint = buildErrorFingerprint(source, route, message);

    const token = (request.auth?.token ?? {}) as Record<string, unknown>;
    const rawRoleId = token['roleId'] ?? token['role'] ?? '';
    const userRoleId =
      typeof rawRoleId === 'string' && rawRoleId.trim()
        ? rawRoleId.trim().slice(0, 64)
        : null;
    const userUid = request.auth?.uid ?? null;

    const nowMs = Date.now();
    const existingSnap = await db
      .collection(SYSTEM_ERROR_LOGS_COLLECTION)
      .where('fingerprint', '==', fingerprint)
      .limit(5)
      .get();

    let matchedDoc: QueryDocumentSnapshot | null = null;
    let matchedLastMs = -1;

    for (const candidate of existingSnap.docs) {
      const candidateData = candidate.data() as Record<string, unknown>;
      if (candidateData['isDeleted'] === true) {
        continue;
      }
      const candidateStatus = candidateData['status'];
      if (candidateStatus !== 'open' && candidateStatus !== 'investigating') {
        continue;
      }
      const lastMs =
        safeTimestampToMs(candidateData['lastOccurredAt']) ??
        safeTimestampToMs(candidateData['updatedAt']) ??
        safeTimestampToMs(candidateData['createdAt']);

      if (lastMs !== null && nowMs - lastMs <= DEDUP_WINDOW_MS && lastMs > matchedLastMs) {
        matchedDoc = candidate;
        matchedLastMs = lastMs;
      }
    }

    if (matchedDoc) {
      const existingData = matchedDoc.data() as Record<string, unknown>;
      const updatePayload: Record<string, unknown> = {
        occurrenceCount: FieldValue.increment(1),
        lastOccurredAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      const existingStack =
        (typeof existingData['errorStack'] === 'string' && existingData['errorStack'].trim()) ||
        (typeof existingData['stack'] === 'string' && existingData['stack'].trim());
      if (!existingStack && stack) {
        updatePayload['stack'] = stack;
        updatePayload['errorStack'] = stack;
      }

      const existingComponentStack =
        typeof existingData['componentStack'] === 'string' &&
        existingData['componentStack'].trim();
      if (!existingComponentStack && componentStack) {
        updatePayload['componentStack'] = componentStack;
      }

      await matchedDoc.ref.update(stripUndefinedDeep(updatePayload));

      return {
        logged: true,
        deduplicated: true,
        logId: matchedDoc.id,
      };
    }

    const newRef = db.collection(SYSTEM_ERROR_LOGS_COLLECTION).doc();
    const nowTs = FieldValue.serverTimestamp();

    const newDocPayload: Record<string, unknown> = {
      id: newRef.id,
      userId: userUid,
      userUid,
      fingerprint,
      source,
      severity,
      errorCode,
      errorMessage: message,
      errorStack: stack,
      routePath: route,
      status: 'open',
      route,
      message,
      stack,
      componentStack,
      metadata,
      userRoleId,
      userAgent,
      appVersion,
      occurrenceCount: 1,
      firstOccurredAt: nowTs,
      lastOccurredAt: nowTs,
      resolutionNote: null,
      resolvedByUid: null,
      resolvedAt: null,
      isDeleted: false,
      createdAt: nowTs,
      updatedAt: nowTs,
      expiresAt: buildTtlTimestamp(ERROR_LOG_TTL_DAYS),
    };

    await newRef.set(stripUndefinedDeep(newDocPayload));

    return {
      logged: true,
      deduplicated: false,
      logId: newRef.id,
    };
  }
);

/**
 * 2) listSystemErrorLogs — Bileşik indeks gerektirmeden tek alanlı orderBy('createdAt') ile
 * tüm `error_logs` kayıtlarını özet istatistikler ve filtrelerle listeler.
 */
export const listSystemErrorLogs = onCall(
  { region: REGION, cors: true },
  async (request: CallableRequest<unknown>): Promise<ListSystemErrorLogsResult> => {
    await assertCanManageSystemErrorLogs(request);

    const data = isPlainRecord(request.data) ? request.data : {};

    const rawStatus = typeof data['status'] === 'string' ? data['status'].trim() : 'all';
    const statusFilter: SystemErrorStatus | 'all' =
      rawStatus === 'all' || VALID_STATUSES.has(rawStatus as SystemErrorStatus)
        ? (rawStatus as SystemErrorStatus | 'all')
        : 'all';

    const rawSeverity =
      typeof data['severity'] === 'string' ? data['severity'].trim() : 'all';
    const severityFilter: SystemErrorSeverity | 'all' =
      rawSeverity === 'all' ||
      VALID_SEVERITIES.has(rawSeverity as SystemErrorSeverity)
        ? (rawSeverity as SystemErrorSeverity | 'all')
        : 'all';

    const rawSource = typeof data['source'] === 'string' ? data['source'].trim() : 'all';
    const sourceFilter: SystemErrorSource | 'all' =
      rawSource === 'all' || VALID_SOURCES.has(rawSource as SystemErrorSource)
        ? (rawSource as SystemErrorSource | 'all')
        : 'all';

    const includeArchived = data['includeArchived'] === true;
    const searchQuery =
      typeof data['searchQuery'] === 'string'
        ? data['searchQuery'].trim().toLowerCase()
        : '';

    const rawLimit = Number(data['limit'] ?? 40);
    const safeLimit = Math.max(
      1,
      Math.min(100, Math.trunc(Number.isFinite(rawLimit) ? rawLimit : 40))
    );

    const snapshot = await db
      .collection(SYSTEM_ERROR_LOGS_COLLECTION)
      .orderBy('createdAt', 'desc')
      .limit(200)
      .get();

    const allDtos: SystemErrorLogDto[] = snapshot.docs
      .map((docSnap) =>
        mapDocToDto(docSnap.id, docSnap.data() as Record<string, unknown>)
      )
      .sort((a, b) => {
        const aMs = safeTimestampToMs(a.lastOccurredAtIso ?? a.createdAtIso) ?? 0;
        const bMs = safeTimestampToMs(b.lastOccurredAtIso ?? b.createdAtIso) ?? 0;
        return bMs - aMs;
      });

    const counts: ListSystemErrorLogsCounts = {
      open: 0,
      investigating: 0,
      resolved: 0,
      archived: 0,
      criticalOpen: 0,
    };

    for (const item of allDtos) {
      if (item.isDeleted || item.status === 'archived') {
        counts.archived += 1;
        continue;
      }
      if (item.status === 'open') {
        counts.open += 1;
        if (item.severity === 'critical') {
          counts.criticalOpen += 1;
        }
      } else if (item.status === 'investigating') {
        counts.investigating += 1;
        if (item.severity === 'critical') {
          counts.criticalOpen += 1;
        }
      } else if (item.status === 'resolved') {
        counts.resolved += 1;
      }
    }

    const filtered = allDtos.filter((item) => {
      if (
        !includeArchived &&
        statusFilter !== 'archived' &&
        (item.isDeleted || item.status === 'archived')
      ) {
        return false;
      }
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (severityFilter !== 'all' && item.severity !== severityFilter) {
        return false;
      }
      if (sourceFilter !== 'all' && item.source !== sourceFilter) {
        return false;
      }
      if (searchQuery) {
        const haystack = [
          item.message,
          item.route,
          item.fingerprint,
          item.userUid ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchQuery)) {
          return false;
        }
      }
      return true;
    });

    return {
      counts,
      items: filtered.slice(0, safeLimit),
      totalMatched: filtered.length,
    };
  }
);

/**
 * 3) updateSystemErrorLogStatus — Atomik transaction ile hata kaydının durumunu
 * günceller, arşivlemede kesin Soft Delete uygular ve `audit_logs` yazar.
 */
export const updateSystemErrorLogStatus = onCall(
  { region: REGION, cors: true },
  async (
    request: CallableRequest<unknown>
  ): Promise<UpdateSystemErrorLogStatusResult> => {
    const { actorUid } = await assertCanManageSystemErrorLogs(request);

    if (!isPlainRecord(request.data)) {
      throw new HttpsError(
        'invalid-argument',
        'Güncelleme isteği geçerli bir nesne olmalıdır.'
      );
    }

    const rawLogId =
      typeof request.data['logId'] === 'string'
        ? request.data['logId'].trim()
        : '';
    if (!rawLogId || rawLogId.length > 128 || rawLogId.includes('/')) {
      throw new HttpsError(
        'invalid-argument',
        'Geçerli bir hata kaydı kimliği (logId) zorunludur.'
      );
    }

    const rawStatus = request.data['status'];
    if (
      typeof rawStatus !== 'string' ||
      !VALID_STATUSES.has(rawStatus as SystemErrorStatus)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Durum yalnızca open, investigating, resolved veya archived olabilir.'
      );
    }
    const nextStatus = rawStatus as SystemErrorStatus;

    const rawResolutionNote = request.data['resolutionNote'];
    let sanitizedNote: string | null | undefined = undefined;
    if (rawResolutionNote === null) {
      sanitizedNote = null;
    } else if (typeof rawResolutionNote === 'string') {
      const cleanedNote = redactSensitiveText(rawResolutionNote, 1000);
      sanitizedNote = cleanedNote.length > 0 ? cleanedNote : null;
    } else if (rawResolutionNote !== undefined) {
      throw new HttpsError(
        'invalid-argument',
        'Çözüm notu (resolutionNote) metin veya null olmalıdır.'
      );
    }

    const isDeleted = nextStatus === 'archived';
    const docRef = db.collection(SYSTEM_ERROR_LOGS_COLLECTION).doc(rawLogId);

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) {
        throw new HttpsError('not-found', 'ERROR_LOG_NOT_FOUND');
      }

      const existingData = (snap.data() ?? {}) as Record<string, unknown>;
      const previousStatus = parseStatus(existingData['status']);
      const nowTs = FieldValue.serverTimestamp();

      const updateFields: Record<string, unknown> = {
        status: nextStatus,
        isDeleted,
        updatedAt: nowTs,
      };

      if (nextStatus === 'resolved') {
        updateFields['resolvedAt'] = nowTs;
        updateFields['resolvedByUid'] = actorUid;
      }

      if (nextStatus === 'archived') {
        updateFields['archivedAt'] = nowTs;
        updateFields['archivedByUid'] = actorUid;
      }

      if (sanitizedNote !== undefined) {
        updateFields['resolutionNote'] = sanitizedNote;
      }

      tx.update(docRef, stripUndefinedDeep(updateFields));

      const auditRef = db.collection(AUDIT_LOGS_COLLECTION).doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        action: 'system_error_log_status_updated',
        actionType: 'system_error_log_status_updated',
        actorUid,
        performedBy: actorUid,
        targetCollection: SYSTEM_ERROR_LOGS_COLLECTION,
        targetId: rawLogId,
        targetDocId: rawLogId,
        details: {
          previousStatus,
          nextStatus,
          isDeleted,
        },
        createdAt: nowTs,
        expiresAt: buildTtlTimestamp(AUDIT_LOG_TTL_DAYS),
      });
    });

    return {
      updated: true,
      logId: rawLogId,
      status: nextStatus,
      isDeleted,
    };
  }
);
