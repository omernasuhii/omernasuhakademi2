"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateSystemErrorLogStatus = exports.listSystemErrorLogs = exports.logSystemError = exports.AUDIT_LOGS_COLLECTION = exports.SYSTEM_ERROR_LOGS_COLLECTION = void 0;
exports.redactSensitiveText = redactSensitiveText;
exports.sanitizeMetadata = sanitizeMetadata;
exports.buildErrorFingerprint = buildErrorFingerprint;
// FILE: functions/src/system/error-logs.functions.ts
const node_crypto_1 = require("node:crypto");
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const REGION = 'europe-west1';
exports.SYSTEM_ERROR_LOGS_COLLECTION = 'error_logs';
exports.AUDIT_LOGS_COLLECTION = 'audit_logs';
const VALID_SOURCES = new Set([
    'client_boundary',
    'client_async',
    'client_window',
    'server',
]);
const VALID_SEVERITIES = new Set([
    'info',
    'warning',
    'error',
    'critical',
]);
const VALID_STATUSES = new Set([
    'open',
    'investigating',
    'resolved',
    'archived',
]);
const END_USER_BLOCKED_ROLES = new Set([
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
const SENSITIVE_METADATA_KEY_TOKENS = [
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
const JWT_PATTERN = /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const GOOGLE_API_KEY_PATTERN = /AIza[0-9A-Za-z\-_]{20,}/g;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const TR_PHONE_PATTERN = /(?:\+?90|0)\s*5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/g;
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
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
const errorLogRateLimitStore = new Map();
function isPlainRecord(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
        return false;
    }
    const record = value;
    if ('_methodName' in record || typeof record['toMillis'] === 'function') {
        return false;
    }
    return true;
}
function stripUndefinedInternal(value, seen) {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }
    if (Array.isArray(value)) {
        if (seen.has(value))
            return value;
        seen.add(value);
        try {
            const cleaned = [];
            for (const item of value) {
                if (item === undefined)
                    continue;
                cleaned.push(stripUndefinedInternal(item, seen));
            }
            return cleaned;
        }
        finally {
            seen.delete(value);
        }
    }
    if (isPlainRecord(value)) {
        if (seen.has(value))
            return value;
        seen.add(value);
        try {
            const cleaned = {};
            for (const [key, entry] of Object.entries(value)) {
                if (entry === undefined)
                    continue;
                cleaned[key] = stripUndefinedInternal(entry, seen);
            }
            return cleaned;
        }
        finally {
            seen.delete(value);
        }
    }
    return value;
}
function stripUndefinedDeep(payload) {
    return stripUndefinedInternal(payload, new WeakSet());
}
function safeTimestampToMs(value) {
    if (value === null || value === undefined)
        return null;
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
        const candidate = value;
        if (typeof candidate['toMillis'] === 'function') {
            try {
                const ms = candidate['toMillis']();
                if (typeof ms === 'number' && Number.isFinite(ms)) {
                    return ms;
                }
            }
            catch {
                return null;
            }
        }
        if (typeof candidate['toDate'] === 'function') {
            try {
                const dt = candidate['toDate']();
                if (dt instanceof Date && Number.isFinite(dt.getTime())) {
                    return dt.getTime();
                }
            }
            catch {
                return null;
            }
        }
        const rawSeconds = typeof candidate['seconds'] === 'number'
            ? candidate['seconds']
            : typeof candidate['_seconds'] === 'number'
                ? candidate['_seconds']
                : null;
        if (rawSeconds !== null && Number.isFinite(rawSeconds)) {
            const rawNanos = typeof candidate['nanoseconds'] === 'number' &&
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
function timestampToIsoOrNull(value) {
    const ms = safeTimestampToMs(value);
    if (ms === null)
        return null;
    try {
        return new Date(ms).toISOString();
    }
    catch {
        return null;
    }
}
/**
 * Hassas kimlik, oturum belirteci, API anahtarı ve PII kalıplarını maskeler,
 * sonucu `maxLength` sınırında güvenli biçimde kırpar.
 */
function redactSensitiveText(raw, maxLength) {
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
function isSensitiveMetadataKey(key) {
    const lower = key.toLowerCase();
    return SENSITIVE_METADATA_KEY_TOKENS.some((token) => lower.includes(token));
}
function sanitizeMetadataNode(value, depth, seen) {
    if (value === null || typeof value === 'boolean') {
        return value;
    }
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : undefined;
    }
    if (typeof value === 'string') {
        return redactSensitiveText(value, 300);
    }
    if (value === undefined ||
        typeof value === 'function' ||
        typeof value === 'symbol' ||
        typeof value === 'bigint') {
        return undefined;
    }
    if (value instanceof Date) {
        return Number.isFinite(value.getTime()) ? value.toISOString() : undefined;
    }
    if (depth >= METADATA_MAX_DEPTH) {
        return '[MAX_DEPTH]';
    }
    if (Array.isArray(value)) {
        if (seen.has(value))
            return '[CIRCULAR]';
        seen.add(value);
        try {
            const cleaned = [];
            for (const item of value.slice(0, METADATA_MAX_KEYS)) {
                const sanitized = sanitizeMetadataNode(item, depth + 1, seen);
                if (sanitized !== undefined) {
                    cleaned.push(sanitized);
                }
            }
            return cleaned;
        }
        finally {
            seen.delete(value);
        }
    }
    if (isPlainRecord(value)) {
        if (seen.has(value))
            return '[CIRCULAR]';
        seen.add(value);
        try {
            const cleaned = {};
            let keyCount = 0;
            for (const [rawKey, entryValue] of Object.entries(value)) {
                if (keyCount >= METADATA_MAX_KEYS) {
                    break;
                }
                const safeKey = rawKey.trim().slice(0, 64);
                if (!safeKey)
                    continue;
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
        }
        finally {
            seen.delete(value);
        }
    }
    return undefined;
}
/**
 * İstemciden gelen metadata nesnesini derinlik, anahtar sayısı, hassas alan adı
 * ve toplam serileştirilmiş boyut sınırlarıyla güvenli biçimde temizler.
 */
function sanitizeMetadata(raw) {
    if (!isPlainRecord(raw)) {
        return null;
    }
    const sanitized = sanitizeMetadataNode(raw, 0, new WeakSet());
    if (!isPlainRecord(sanitized) || Object.keys(sanitized).length === 0) {
        return null;
    }
    let serialized = '';
    try {
        serialized = JSON.stringify(sanitized);
    }
    catch {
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
function normalizeForFingerprint(raw) {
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
function buildErrorFingerprint(source, route, message) {
    const normalizedRoute = normalizeForFingerprint(route).slice(0, 200);
    const normalizedMessage = normalizeForFingerprint(message).slice(0, 240);
    const input = `${source}|${normalizedRoute}|${normalizedMessage}`;
    return (0, node_crypto_1.createHash)('sha256').update(input).digest('hex').slice(0, 24);
}
function resolveRateLimitActorKey(request) {
    if (request.auth?.uid) {
        return `uid:${request.auth.uid}`;
    }
    const forwardedHeader = request.rawRequest?.headers?.['x-forwarded-for'];
    const forwardedIp = typeof forwardedHeader === 'string'
        ? forwardedHeader.split(',')[0]?.trim()
        : Array.isArray(forwardedHeader)
            ? forwardedHeader[0]?.trim()
            : undefined;
    const rawIp = forwardedIp ||
        request.rawRequest?.ip ||
        request.rawRequest?.socket?.remoteAddress ||
        '';
    if (rawIp.trim()) {
        const hashedIp = (0, node_crypto_1.createHash)('sha256')
            .update(rawIp.trim())
            .digest('hex')
            .slice(0, 20);
        return `ip:${hashedIp}`;
    }
    return 'anonymous';
}
function checkInMemoryRateLimit(actorKey) {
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
        throw new https_1.HttpsError('resource-exhausted', 'ERROR_LOG_RATE_LIMITED');
    }
    existing.count += 1;
}
async function assertCanManageSystemErrorLogs(request) {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const actorUid = request.auth.uid;
    const token = (request.auth.token ?? {});
    if ((0, staff_permissions_js_1.isSuperAdminClaims)(token) ||
        token['roleId'] === 'super_admin') {
        return { actorUid, roleId: 'super_admin' };
    }
    try {
        const verified = await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, actorUid, token, 'system.view_error_logs');
        return { actorUid: verified.actorUid, roleId: verified.roleId };
    }
    catch (err) {
        const errCode = err &&
            typeof err === 'object' &&
            'code' in err &&
            typeof err.code === 'string'
            ? err.code
            : '';
        const isPermissionError = errCode === 'permission-denied';
        if (!isPermissionError) {
            throw err;
        }
        const tokenRole = typeof token['roleId'] === 'string'
            ? token['roleId'].trim()
            : typeof token['role'] === 'string'
                ? token['role'].trim()
                : '';
        const isHqAdminToken = token['isHqAdmin'] === true || tokenRole === 'hq_admin';
        if (!isHqAdminToken || END_USER_BLOCKED_ROLES.has(tokenRole)) {
            throw new https_1.HttpsError('permission-denied', 'MISSING_STAFF_PERMISSION: Sistem hata günlüklerine erişim yetkiniz bulunmamaktadır.');
        }
        const roleSnap = await firebase_admin_js_1.db.collection('rbac_roles').doc('hq_admin').get();
        if (roleSnap.exists) {
            const roleData = (roleSnap.data() ?? {});
            if (roleData['isActive'] === false) {
                throw new https_1.HttpsError('permission-denied', 'MISSING_STAFF_PERMISSION: HQ yönetici rolü pasif durumdadır.');
            }
            const rawPerms = roleData['permissions'];
            if (rawPerms &&
                typeof rawPerms === 'object' &&
                !Array.isArray(rawPerms) &&
                rawPerms['system.view_error_logs'] === false) {
                throw new https_1.HttpsError('permission-denied', 'MISSING_STAFF_PERMISSION: Sistem hata günlükleri yetkisi rol şablonunda kapatılmıştır.');
            }
        }
        return { actorUid, roleId: 'hq_admin' };
    }
}
function parseSource(raw) {
    if (typeof raw === 'string' && VALID_SOURCES.has(raw)) {
        return raw;
    }
    return 'client_async';
}
function parseSeverity(raw, source) {
    if (typeof raw === 'string' &&
        VALID_SEVERITIES.has(raw)) {
        return raw;
    }
    return source === 'client_boundary' ? 'critical' : 'error';
}
function parseStatus(raw) {
    if (typeof raw === 'string' && VALID_STATUSES.has(raw)) {
        return raw;
    }
    return 'open';
}
function mapDocToDto(docId, data) {
    const source = parseSource(data['source']);
    const severity = parseSeverity(data['severity'], source);
    const status = parseStatus(data['status']);
    const rawOccurrence = data['occurrenceCount'];
    const occurrenceCount = typeof rawOccurrence === 'number' &&
        Number.isFinite(rawOccurrence) &&
        rawOccurrence >= 1
        ? Math.trunc(rawOccurrence)
        : 1;
    const resolvedRoute = typeof data['routePath'] === 'string' && data['routePath']
        ? data['routePath']
        : typeof data['route'] === 'string'
            ? data['route']
            : 'unknown';
    const resolvedMessage = typeof data['errorMessage'] === 'string' && data['errorMessage']
        ? data['errorMessage']
        : typeof data['message'] === 'string'
            ? data['message']
            : '';
    const resolvedStack = typeof data['errorStack'] === 'string'
        ? data['errorStack']
        : typeof data['stack'] === 'string'
            ? data['stack']
            : null;
    const resolvedUserUid = typeof data['userId'] === 'string'
        ? data['userId']
        : typeof data['userUid'] === 'string'
            ? data['userUid']
            : null;
    return {
        id: docId,
        fingerprint: typeof data['fingerprint'] === 'string' ? data['fingerprint'] : '',
        source,
        severity,
        status,
        route: resolvedRoute,
        message: resolvedMessage,
        stack: resolvedStack,
        componentStack: typeof data['componentStack'] === 'string'
            ? data['componentStack']
            : null,
        metadata: isPlainRecord(data['metadata']) ? data['metadata'] : null,
        userUid: resolvedUserUid,
        userRoleId: typeof data['userRoleId'] === 'string' ? data['userRoleId'] : null,
        userAgent: typeof data['userAgent'] === 'string' ? data['userAgent'] : null,
        appVersion: typeof data['appVersion'] === 'string' ? data['appVersion'] : null,
        occurrenceCount,
        firstOccurredAtIso: timestampToIsoOrNull(data['firstOccurredAt'] ?? data['createdAt']),
        lastOccurredAtIso: timestampToIsoOrNull(data['lastOccurredAt'] ?? data['updatedAt'] ?? data['createdAt']),
        resolutionNote: typeof data['resolutionNote'] === 'string'
            ? data['resolutionNote']
            : null,
        resolvedByUid: typeof data['resolvedByUid'] === 'string' ? data['resolvedByUid'] : null,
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
exports.logSystemError = (0, https_1.onCall)({ region: REGION, cors: true, maxInstances: 20 }, async (request) => {
    const actorKey = resolveRateLimitActorKey(request);
    checkInMemoryRateLimit(actorKey);
    if (!isPlainRecord(request.data)) {
        throw new https_1.HttpsError('invalid-argument', 'Hata raporu geçerli bir nesne olmalıdır.');
    }
    const data = request.data;
    const rawMessage = typeof data['message'] === 'string' ? data['message'].trim() : '';
    if (!rawMessage) {
        throw new https_1.HttpsError('invalid-argument', 'Hata mesajı (message) boş olamaz.');
    }
    const source = parseSource(data['source']);
    const severity = parseSeverity(data['severity'], source);
    const rawRoute = typeof data['route'] === 'string' ? data['route'].trim() : '';
    const route = rawRoute ? redactSensitiveText(rawRoute, 300) : 'unknown';
    const message = redactSensitiveText(rawMessage, 1000);
    const stack = typeof data['stack'] === 'string' && data['stack'].trim()
        ? redactSensitiveText(data['stack'], 4000)
        : null;
    const componentStack = typeof data['componentStack'] === 'string' && data['componentStack'].trim()
        ? redactSensitiveText(data['componentStack'], 2500)
        : null;
    const userAgent = typeof data['userAgent'] === 'string' && data['userAgent'].trim()
        ? redactSensitiveText(data['userAgent'], 300)
        : null;
    const appVersion = typeof data['appVersion'] === 'string' && data['appVersion'].trim()
        ? data['appVersion'].trim().slice(0, 64)
        : null;
    const errorCode = typeof data['errorCode'] === 'string' && data['errorCode'].trim()
        ? data['errorCode'].trim().slice(0, 64)
        : source.toUpperCase();
    const metadata = sanitizeMetadata(data['metadata']) ?? {};
    const fingerprint = buildErrorFingerprint(source, route, message);
    const token = (request.auth?.token ?? {});
    const rawRoleId = token['roleId'] ?? token['role'] ?? '';
    const userRoleId = typeof rawRoleId === 'string' && rawRoleId.trim()
        ? rawRoleId.trim().slice(0, 64)
        : null;
    const userUid = request.auth?.uid ?? null;
    const nowMs = Date.now();
    const existingSnap = await firebase_admin_js_1.db
        .collection(exports.SYSTEM_ERROR_LOGS_COLLECTION)
        .where('fingerprint', '==', fingerprint)
        .limit(5)
        .get();
    let matchedDoc = null;
    let matchedLastMs = -1;
    for (const candidate of existingSnap.docs) {
        const candidateData = candidate.data();
        if (candidateData['isDeleted'] === true) {
            continue;
        }
        const candidateStatus = candidateData['status'];
        if (candidateStatus !== 'open' && candidateStatus !== 'investigating') {
            continue;
        }
        const lastMs = safeTimestampToMs(candidateData['lastOccurredAt']) ??
            safeTimestampToMs(candidateData['updatedAt']) ??
            safeTimestampToMs(candidateData['createdAt']);
        if (lastMs !== null && nowMs - lastMs <= DEDUP_WINDOW_MS && lastMs > matchedLastMs) {
            matchedDoc = candidate;
            matchedLastMs = lastMs;
        }
    }
    if (matchedDoc) {
        const existingData = matchedDoc.data();
        const updatePayload = {
            occurrenceCount: firebase_admin_js_1.FieldValue.increment(1),
            lastOccurredAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        };
        const existingStack = (typeof existingData['errorStack'] === 'string' && existingData['errorStack'].trim()) ||
            (typeof existingData['stack'] === 'string' && existingData['stack'].trim());
        if (!existingStack && stack) {
            updatePayload['stack'] = stack;
            updatePayload['errorStack'] = stack;
        }
        const existingComponentStack = typeof existingData['componentStack'] === 'string' &&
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
    const newRef = firebase_admin_js_1.db.collection(exports.SYSTEM_ERROR_LOGS_COLLECTION).doc();
    const nowTs = firebase_admin_js_1.FieldValue.serverTimestamp();
    const newDocPayload = {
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
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(ERROR_LOG_TTL_DAYS),
    };
    await newRef.set(stripUndefinedDeep(newDocPayload));
    return {
        logged: true,
        deduplicated: false,
        logId: newRef.id,
    };
});
/**
 * 2) listSystemErrorLogs — Bileşik indeks gerektirmeden tek alanlı orderBy('createdAt') ile
 * tüm `error_logs` kayıtlarını özet istatistikler ve filtrelerle listeler.
 */
exports.listSystemErrorLogs = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    await assertCanManageSystemErrorLogs(request);
    const data = isPlainRecord(request.data) ? request.data : {};
    const rawStatus = typeof data['status'] === 'string' ? data['status'].trim() : 'all';
    const statusFilter = rawStatus === 'all' || VALID_STATUSES.has(rawStatus)
        ? rawStatus
        : 'all';
    const rawSeverity = typeof data['severity'] === 'string' ? data['severity'].trim() : 'all';
    const severityFilter = rawSeverity === 'all' ||
        VALID_SEVERITIES.has(rawSeverity)
        ? rawSeverity
        : 'all';
    const rawSource = typeof data['source'] === 'string' ? data['source'].trim() : 'all';
    const sourceFilter = rawSource === 'all' || VALID_SOURCES.has(rawSource)
        ? rawSource
        : 'all';
    const includeArchived = data['includeArchived'] === true;
    const searchQuery = typeof data['searchQuery'] === 'string'
        ? data['searchQuery'].trim().toLowerCase()
        : '';
    const rawLimit = Number(data['limit'] ?? 40);
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(Number.isFinite(rawLimit) ? rawLimit : 40)));
    const snapshot = await firebase_admin_js_1.db
        .collection(exports.SYSTEM_ERROR_LOGS_COLLECTION)
        .orderBy('createdAt', 'desc')
        .limit(200)
        .get();
    const allDtos = snapshot.docs
        .map((docSnap) => mapDocToDto(docSnap.id, docSnap.data()))
        .sort((a, b) => {
        const aMs = safeTimestampToMs(a.lastOccurredAtIso ?? a.createdAtIso) ?? 0;
        const bMs = safeTimestampToMs(b.lastOccurredAtIso ?? b.createdAtIso) ?? 0;
        return bMs - aMs;
    });
    const counts = {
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
        }
        else if (item.status === 'investigating') {
            counts.investigating += 1;
            if (item.severity === 'critical') {
                counts.criticalOpen += 1;
            }
        }
        else if (item.status === 'resolved') {
            counts.resolved += 1;
        }
    }
    const filtered = allDtos.filter((item) => {
        if (!includeArchived &&
            statusFilter !== 'archived' &&
            (item.isDeleted || item.status === 'archived')) {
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
});
/**
 * 3) updateSystemErrorLogStatus — Atomik transaction ile hata kaydının durumunu
 * günceller, arşivlemede kesin Soft Delete uygular ve `audit_logs` yazar.
 */
exports.updateSystemErrorLogStatus = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    const { actorUid } = await assertCanManageSystemErrorLogs(request);
    if (!isPlainRecord(request.data)) {
        throw new https_1.HttpsError('invalid-argument', 'Güncelleme isteği geçerli bir nesne olmalıdır.');
    }
    const rawLogId = typeof request.data['logId'] === 'string'
        ? request.data['logId'].trim()
        : '';
    if (!rawLogId || rawLogId.length > 128 || rawLogId.includes('/')) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir hata kaydı kimliği (logId) zorunludur.');
    }
    const rawStatus = request.data['status'];
    if (typeof rawStatus !== 'string' ||
        !VALID_STATUSES.has(rawStatus)) {
        throw new https_1.HttpsError('invalid-argument', 'Durum yalnızca open, investigating, resolved veya archived olabilir.');
    }
    const nextStatus = rawStatus;
    const rawResolutionNote = request.data['resolutionNote'];
    let sanitizedNote = undefined;
    if (rawResolutionNote === null) {
        sanitizedNote = null;
    }
    else if (typeof rawResolutionNote === 'string') {
        const cleanedNote = redactSensitiveText(rawResolutionNote, 1000);
        sanitizedNote = cleanedNote.length > 0 ? cleanedNote : null;
    }
    else if (rawResolutionNote !== undefined) {
        throw new https_1.HttpsError('invalid-argument', 'Çözüm notu (resolutionNote) metin veya null olmalıdır.');
    }
    const isDeleted = nextStatus === 'archived';
    const docRef = firebase_admin_js_1.db.collection(exports.SYSTEM_ERROR_LOGS_COLLECTION).doc(rawLogId);
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        if (!snap.exists) {
            throw new https_1.HttpsError('not-found', 'ERROR_LOG_NOT_FOUND');
        }
        const existingData = (snap.data() ?? {});
        const previousStatus = parseStatus(existingData['status']);
        const nowTs = firebase_admin_js_1.FieldValue.serverTimestamp();
        const updateFields = {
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
        const auditRef = firebase_admin_js_1.db.collection(exports.AUDIT_LOGS_COLLECTION).doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            action: 'system_error_log_status_updated',
            actionType: 'system_error_log_status_updated',
            actorUid,
            performedBy: actorUid,
            targetCollection: exports.SYSTEM_ERROR_LOGS_COLLECTION,
            targetId: rawLogId,
            targetDocId: rawLogId,
            details: {
                previousStatus,
                nextStatus,
                isDeleted,
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(AUDIT_LOG_TTL_DAYS),
        });
    });
    return {
        updated: true,
        logId: rawLogId,
        status: nextStatus,
        isDeleted,
    };
});
//# sourceMappingURL=error-logs.functions.js.map