"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processDelayedNotificationsCron = exports.cancelScheduledNotification = exports.scheduleDelayedNotification = exports.ALLOWED_CATEGORIES = exports.STALE_FCM_ERROR_CODES = exports.MAX_DELIVERY_ATTEMPTS = exports.STUCK_PROCESSING_THRESHOLD_MS = exports.MAX_PAST_TOLERANCE_MS = exports.MAX_SCHEDULE_AHEAD_MS = exports.QUIET_HOURS_END = exports.QUIET_HOURS_START = exports.ISTANBUL_TIME_ZONE = void 0;
exports.getIstanbulHourAndDateParts = getIstanbulHourAndDateParts;
exports.isIstanbulQuietHour = isIstanbulQuietHour;
exports.computeNextIstanbulMorningMs = computeNextIstanbulMorningMs;
exports.sanitizeSafeInternalActionUrl = sanitizeSafeInternalActionUrl;
const messaging_1 = require("firebase-admin/messaging");
const https_1 = require("firebase-functions/v2/https");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const REGION = 'europe-west1';
const NOTIFICATION_LOGS_COLLECTION = 'notification_logs';
const NOTIFICATIONS_COLLECTION = 'notifications';
const USER_DEVICES_COLLECTION = 'user_devices';
const TURNSTILE_CARD_PREFIX = 'turnstile_card:';
exports.ISTANBUL_TIME_ZONE = 'Europe/Istanbul';
exports.QUIET_HOURS_START = 22;
exports.QUIET_HOURS_END = 8;
exports.MAX_SCHEDULE_AHEAD_MS = 90 * 24 * 60 * 60 * 1000;
exports.MAX_PAST_TOLERANCE_MS = 60 * 1000;
exports.STUCK_PROCESSING_THRESHOLD_MS = 15 * 60 * 1000;
exports.MAX_DELIVERY_ATTEMPTS = 3;
exports.STALE_FCM_ERROR_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
    'messaging/mismatched-credential',
]);
exports.ALLOWED_CATEGORIES = new Set([
    'system',
    'program',
    'exam',
    'appointment',
    'payment',
    'chat',
    'announcement',
    'reminder',
]);
const ISTANBUL_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
    timeZone: exports.ISTANBUL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
});
function getIstanbulHourAndDateParts(date) {
    const parts = ISTANBUL_PARTS_FORMATTER.formatToParts(date);
    let year = 1970;
    let month = 1;
    let day = 1;
    let hour = 0;
    let minute = 0;
    for (const part of parts) {
        if (part.type === 'year')
            year = Number.parseInt(part.value, 10);
        else if (part.type === 'month')
            month = Number.parseInt(part.value, 10);
        else if (part.type === 'day')
            day = Number.parseInt(part.value, 10);
        else if (part.type === 'hour') {
            const parsed = Number.parseInt(part.value, 10);
            hour = parsed === 24 ? 0 : parsed;
        }
        else if (part.type === 'minute') {
            minute = Number.parseInt(part.value, 10);
        }
    }
    return { year, month, day, hour, minute };
}
function isIstanbulQuietHour(date) {
    const { hour } = getIstanbulHourAndDateParts(date);
    return hour >= exports.QUIET_HOURS_START || hour < exports.QUIET_HOURS_END;
}
function computeNextIstanbulMorningMs(nowDate) {
    const { year, month, day, hour } = getIstanbulHourAndDateParts(nowDate);
    // Türkiye kalıcı UTC+3 saat diliminde olduğundan 05:05 UTC = 08:05 Europe/Istanbul
    const dayOffset = hour >= exports.QUIET_HOURS_START ? 1 : 0;
    return Date.UTC(year, month - 1, day + dayOffset, 5, 5, 0);
}
function sanitizeSafeInternalActionUrl(raw) {
    if (raw === null || raw === undefined || raw === '') {
        return null;
    }
    if (typeof raw !== 'string') {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_ACTION_URL');
    }
    const trimmed = raw.trim();
    if (!trimmed) {
        return null;
    }
    if (!trimmed.startsWith('/') ||
        trimmed.startsWith('//') ||
        trimmed.includes('\\') ||
        trimmed.length > 300 ||
        /[\u0000-\u001f\u007f]/.test(trimmed)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_ACTION_URL');
    }
    return trimmed;
}
function sanitizeText(raw, minLen, maxLen, errorCode) {
    if (typeof raw !== 'string') {
        throw new https_1.HttpsError('invalid-argument', errorCode);
    }
    let cleaned = '';
    for (let i = 0; i < raw.length; i += 1) {
        const code = raw.charCodeAt(i);
        if ((code >= 0x20 && code !== 0x7f) || code === 0x09 || code === 0x0a) {
            cleaned += raw[i];
        }
    }
    const trimmed = cleaned.trim();
    if (trimmed.length < minLen || trimmed.length > maxLen) {
        throw new https_1.HttpsError('invalid-argument', errorCode);
    }
    return trimmed;
}
function sanitizeOptionalText(raw, maxLen) {
    if (typeof raw !== 'string')
        return null;
    const trimmed = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}
function sanitizeMetadataValue(value, depth) {
    if (depth > 2)
        return undefined;
    if (value === null || typeof value === 'boolean')
        return value;
    if (typeof value === 'number')
        return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (/^data:[a-z0-9+/=-]+;base64,/i.test(trimmed))
            return undefined;
        return trimmed.slice(0, 300);
    }
    if (Array.isArray(value)) {
        const items = [];
        for (const entry of value.slice(0, 15)) {
            const sanitized = sanitizeMetadataValue(entry, depth + 1);
            if (sanitized !== undefined)
                items.push(sanitized);
        }
        return items;
    }
    if (typeof value === 'object') {
        const out = {};
        let count = 0;
        for (const [k, v] of Object.entries(value)) {
            if (count >= 20)
                break;
            const cleanKey = k.trim().slice(0, 64);
            if (!cleanKey)
                continue;
            const sanitized = sanitizeMetadataValue(v, depth + 1);
            if (sanitized !== undefined) {
                out[cleanKey] = sanitized;
                count += 1;
            }
        }
        return out;
    }
    return undefined;
}
function sanitizeMetadata(raw) {
    if (raw === null || raw === undefined)
        return null;
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_METADATA');
    }
    const sanitized = sanitizeMetadataValue(raw, 0);
    if (!sanitized || typeof sanitized !== 'object' || Array.isArray(sanitized)) {
        return null;
    }
    return Object.keys(sanitized).length > 0
        ? sanitized
        : null;
}
function toMsSafe(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return value;
    if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
        return value.toMillis();
    }
    if (value instanceof Date)
        return value.getTime();
    return 0;
}
function isUserActive(data) {
    if (!data)
        return false;
    if (data.isDeleted === true)
        return false;
    const status = typeof data.status === 'string' ? data.status : '';
    return status !== 'archived' && status !== 'suspended';
}
function isFamilyLinkKvkkApproved(data) {
    if (data.kvkkConsent && typeof data.kvkkConsent === 'object') {
        return data.kvkkConsent.accepted === true;
    }
    return data.kvkkApproved !== false;
}
async function hasAnyStaffPermission(actorUid, token, requiredPermissions) {
    for (const perm of requiredPermissions) {
        try {
            await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, actorUid, token, perm);
            return true;
        }
        catch {
            // Sonraki yetki veya rol yoluna geç
        }
    }
    return false;
}
function resolveActorRoleId(token, actorData) {
    const activeRoleCtx = actorData?.activeRoleContext && typeof actorData.activeRoleContext === 'object'
        ? actorData.activeRoleContext
        : null;
    const candidates = [
        token.roleId,
        token.role,
        activeRoleCtx?.roleId,
        actorData?.primaryRoleId,
        actorData?.roleId,
    ];
    for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
            return candidate.trim();
        }
    }
    return 'user';
}
async function assertActorCanScheduleForTarget(actorUid, token, targetUserId) {
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const actorUserSnap = await firebase_admin_js_1.db.collection('users').doc(actorUid).get();
    const actorUserData = actorUserSnap.exists ? actorUserSnap.data() : undefined;
    const actorRoleId = resolveActorRoleId(token, actorUserData);
    // 1. Kendine hatırlatma
    if (actorUid === targetUserId) {
        return { actorRoleId };
    }
    // 2. Süper Admin / HQ / Yetkili Personel
    const actorAdmin = await (0, staff_permissions_js_1.isHqOrSuperAdminActor)(firebase_admin_js_1.db, actorUid, token);
    const isAdminToken = actorAdmin.isSuperAdmin ||
        actorAdmin.isHqAdmin ||
        (0, staff_permissions_js_1.isSuperAdminClaims)(token) ||
        actorRoleId === 'super_admin' ||
        actorRoleId === 'hq_admin';
    if (isAdminToken) {
        return { actorRoleId: actorAdmin.isSuperAdmin ? 'super_admin' : actorRoleId };
    }
    if (await hasAnyStaffPermission(actorUid, token, ['comms.manage_templates', 'users.manage'])) {
        return { actorRoleId };
    }
    // 3. Koç veya Özel Ders Hocası
    if (actorRoleId === 'coach' || actorRoleId === 'private_tutor') {
        const [linksByProviderId, linksByLegacyProviderUid] = await Promise.all([
            firebase_admin_js_1.db.collection('student_provider_links').where('providerId', '==', actorUid).limit(100).get(),
            firebase_admin_js_1.db.collection('student_provider_links').where('providerUid', '==', actorUid).limit(100).get(),
        ]);
        const activeStudentIds = new Set();
        const collectActiveLinks = (docs) => {
            for (const linkDoc of docs) {
                const d = linkDoc.data();
                const isActive = d.isDeleted !== true &&
                    (d.accessStatus === 'active' || d.accessStatus === 'grace_period' || d.status === 'active');
                if (!isActive)
                    continue;
                const stuId = typeof d.studentId === 'string'
                    ? d.studentId
                    : (typeof d.studentUid === 'string' ? d.studentUid : '');
                if (stuId)
                    activeStudentIds.add(stuId);
            }
        };
        collectActiveLinks(linksByProviderId.docs);
        collectActiveLinks(linksByLegacyProviderUid.docs);
        if (activeStudentIds.has(targetUserId)) {
            return { actorRoleId };
        }
        if (activeStudentIds.size > 0) {
            const [familyByParentUserId, familyByLegacyParentUid] = await Promise.all([
                firebase_admin_js_1.db.collection('family_links').where('parentUserId', '==', targetUserId).limit(20).get(),
                firebase_admin_js_1.db.collection('family_links').where('parentUid', '==', targetUserId).limit(20).get(),
            ]);
            const checkFamilyDocs = (docs) => docs.some((famDoc) => {
                const d = famDoc.data();
                if (d.isDeleted === true || d.status !== 'active' || !isFamilyLinkKvkkApproved(d)) {
                    return false;
                }
                const linkedStudent = typeof d.studentUserId === 'string'
                    ? d.studentUserId
                    : (typeof d.studentUid === 'string' ? d.studentUid : '');
                return linkedStudent.length > 0 && activeStudentIds.has(linkedStudent);
            });
            if (checkFamilyDocs(familyByParentUserId.docs) || checkFamilyDocs(familyByLegacyParentUid.docs)) {
                return { actorRoleId };
            }
        }
    }
    // 4. Kurum Yöneticisi / Ölçme-Değerlendirme Koordinatörü
    if (actorRoleId === 'institution_admin' || actorRoleId === 'exam_coordinator') {
        const rawOrgId = token.activeOrgId ??
            token.orgId ??
            actorUserData?.activeOrgId ??
            actorUserData?.orgId;
        const actorOrgId = typeof rawOrgId === 'string' ? rawOrgId.trim() : '';
        if (actorOrgId) {
            const [actorMemSnap, targetMemSnap] = await Promise.all([
                firebase_admin_js_1.db.collection('memberships').doc(`${actorOrgId}_${actorUid}`).get(),
                firebase_admin_js_1.db.collection('memberships').where('userId', '==', targetUserId).limit(20).get(),
            ]);
            const actorMem = actorMemSnap.exists ? actorMemSnap.data() : undefined;
            const actorMemActive = Boolean(actorMem) &&
                actorMem?.isDeleted !== true &&
                actorMem?.status === 'active' &&
                (actorMem?.roleId === 'institution_admin' || actorMem?.roleId === 'exam_coordinator');
            if (actorMemActive) {
                const targetInSameOrg = targetMemSnap.docs.some((mDoc) => {
                    const m = mDoc.data();
                    return m.orgId === actorOrgId && m.status === 'active' && m.isDeleted !== true;
                });
                if (targetInSameOrg) {
                    return { actorRoleId };
                }
            }
        }
    }
    throw new https_1.HttpsError('permission-denied', 'NOTIFICATION_TARGET_NOT_AUTHORIZED');
}
exports.scheduleDelayedNotification = (0, https_1.onCall)({ region: REGION, maxInstances: 20, cors: true }, async (request) => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const token = (request.auth?.token ?? {});
    const data = (request.data ?? {});
    const targetUserId = sanitizeText(data.targetUserId, 1, 128, 'INVALID_TARGET_USER_ID');
    const title = sanitizeText(data.title, 1, 140, 'INVALID_NOTIFICATION_TITLE');
    const body = sanitizeText(data.body, 1, 600, 'INVALID_NOTIFICATION_BODY');
    const nowMs = Date.now();
    if (typeof data.scheduledForMs !== 'number' ||
        !Number.isFinite(data.scheduledForMs) ||
        data.scheduledForMs < nowMs - exports.MAX_PAST_TOLERANCE_MS ||
        data.scheduledForMs > nowMs + exports.MAX_SCHEDULE_AHEAD_MS) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_SCHEDULE_TIME');
    }
    const scheduledForMs = Math.trunc(data.scheduledForMs);
    const category = data.category ?? 'reminder';
    if (!exports.ALLOWED_CATEGORIES.has(category)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_NOTIFICATION_CATEGORY');
    }
    const actionUrl = sanitizeSafeInternalActionUrl(data.actionUrl);
    const urgent = Boolean(data.urgent);
    const dedupKey = data.dedupKey === undefined || data.dedupKey === null || data.dedupKey === ''
        ? null
        : sanitizeText(data.dedupKey, 1, 120, 'INVALID_DEDUP_KEY');
    const metadata = sanitizeMetadata(data.metadata);
    const { actorRoleId } = await assertActorCanScheduleForTarget(actorUid, token, targetUserId);
    const targetUserSnap = await firebase_admin_js_1.db.collection('users').doc(targetUserId).get();
    if (!targetUserSnap.exists || !isUserActive(targetUserSnap.data())) {
        throw new https_1.HttpsError('failed-precondition', 'TARGET_USER_INACTIVE');
    }
    if (dedupKey) {
        const existingSnap = await firebase_admin_js_1.db
            .collection(NOTIFICATION_LOGS_COLLECTION)
            .where('dedupKey', '==', dedupKey)
            .limit(5)
            .get();
        const matched = existingSnap.docs.find((docSnap) => {
            const d = docSnap.data();
            return (d.targetUserId === targetUserId &&
                d.isDeleted !== true &&
                (d.deliveryState === 'scheduled' || d.deliveryState === 'processing' || d.deliveryState === 'sent'));
        });
        if (matched) {
            const existingScheduledForMs = toMsSafe(matched.data().scheduledForMs) || scheduledForMs;
            return {
                scheduled: true,
                deduplicated: true,
                logId: matched.id,
                scheduledForMs: existingScheduledForMs,
            };
        }
    }
    const newLogRef = firebase_admin_js_1.db.collection(NOTIFICATION_LOGS_COLLECTION).doc();
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    const batch = firebase_admin_js_1.db.batch();
    batch.set(newLogRef, {
        id: newLogRef.id,
        deliveryState: 'scheduled',
        channel: 'in_app_and_push',
        targetUserId,
        createdByUid: actorUid,
        createdByRoleId: actorRoleId,
        title,
        body,
        category,
        actionUrl,
        urgent,
        scheduledForMs,
        scheduledFor: firebase_admin_js_1.Timestamp.fromMillis(scheduledForMs),
        dedupKey,
        metadata,
        deferredCount: 0,
        attemptCount: 0,
        isDeleted: false,
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
    });
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        performedBy: actorUid,
        actionType: 'delayed_notification_scheduled',
        targetCollection: NOTIFICATION_LOGS_COLLECTION,
        targetDocId: newLogRef.id,
        changesDiff: {
            targetUserId: { before: null, after: targetUserId },
            scheduledForMs: { before: null, after: scheduledForMs },
            category: { before: null, after: category },
        },
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return {
        scheduled: true,
        deduplicated: false,
        logId: newLogRef.id,
        scheduledForMs,
    };
});
exports.cancelScheduledNotification = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const token = (request.auth?.token ?? {});
    const data = (request.data ?? {});
    const logId = sanitizeText(data.logId, 1, 160, 'INVALID_LOG_ID');
    const cleanReason = sanitizeOptionalText(data.reason, 240);
    const actorAdmin = await (0, staff_permissions_js_1.isHqOrSuperAdminActor)(firebase_admin_js_1.db, actorUid, token);
    const isAdminActor = actorAdmin.isSuperAdmin || actorAdmin.isHqAdmin;
    const logRef = firebase_admin_js_1.db.collection(NOTIFICATION_LOGS_COLLECTION).doc(logId);
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const logSnap = await tx.get(logRef);
        if (!logSnap.exists) {
            throw new https_1.HttpsError('not-found', 'NOTIFICATION_LOG_NOT_FOUND');
        }
        const logData = logSnap.data() ?? {};
        if (logData.createdByUid !== actorUid && !isAdminActor) {
            throw new https_1.HttpsError('permission-denied', 'NOTIFICATION_CANCEL_FORBIDDEN');
        }
        if (logData.deliveryState !== 'scheduled') {
            throw new https_1.HttpsError('failed-precondition', 'NOTIFICATION_NOT_CANCELLABLE');
        }
        tx.update(logRef, {
            deliveryState: 'cancelled',
            cancelledByUid: actorUid,
            cancelledAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            failureReason: cleanReason ?? 'CANCELLED_BY_ACTOR',
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        });
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: actorUid,
            actionType: 'delayed_notification_cancelled',
            targetCollection: NOTIFICATION_LOGS_COLLECTION,
            targetDocId: logId,
            changesDiff: {
                deliveryState: { before: 'scheduled', after: 'cancelled' },
                reason: { before: null, after: cleanReason ?? 'CANCELLED_BY_ACTOR' },
            },
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
    });
    return { cancelled: true, logId };
});
async function recoverStuckProcessingLogs(nowMs) {
    const stuckSnap = await firebase_admin_js_1.db
        .collection(NOTIFICATION_LOGS_COLLECTION)
        .where('deliveryState', '==', 'processing')
        .limit(50)
        .get();
    let recovered = 0;
    for (const docSnap of stuckSnap.docs) {
        const docData = docSnap.data();
        if (docData.isDeleted === true)
            continue;
        const claimedAtMs = toMsSafe(docData.claimedAt);
        if (claimedAtMs <= 0 || claimedAtMs >= nowMs - exports.STUCK_PROCESSING_THRESHOLD_MS)
            continue;
        try {
            const didRecover = await firebase_admin_js_1.db.runTransaction(async (tx) => {
                const freshSnap = await tx.get(docSnap.ref);
                if (!freshSnap.exists)
                    return false;
                const freshData = freshSnap.data() ?? {};
                if (freshData.deliveryState !== 'processing')
                    return false;
                const attempts = typeof freshData.attemptCount === 'number' ? freshData.attemptCount : 1;
                if (attempts >= exports.MAX_DELIVERY_ATTEMPTS) {
                    tx.update(docSnap.ref, {
                        deliveryState: 'failed',
                        failureReason: 'PROCESSING_TIMEOUT',
                        failedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                    });
                }
                else {
                    const retryAtMs = nowMs + 10 * 60_000;
                    tx.update(docSnap.ref, {
                        deliveryState: 'scheduled',
                        scheduledForMs: retryAtMs,
                        scheduledFor: firebase_admin_js_1.Timestamp.fromMillis(retryAtMs),
                        lastErrorMessage: 'PROCESSING_TIMEOUT_RETRY',
                        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                    });
                }
                return true;
            });
            if (didRecover)
                recovered += 1;
        }
        catch (err) {
            console.error('recoverStuckProcessingLogs item error:', docSnap.id, err);
        }
    }
    return recovered;
}
exports.processDelayedNotificationsCron = (0, scheduler_1.onSchedule)({
    schedule: '*/10 * * * *',
    timeZone: exports.ISTANBUL_TIME_ZONE,
    region: REGION,
    maxInstances: 1,
    memory: '256MiB',
    timeoutSeconds: 120,
}, async () => {
    const nowDate = new Date();
    const nowMs = nowDate.getTime();
    const summary = {
        recoveredStuck: 0,
        processed: 0,
        sent: 0,
        deferredQuietHours: 0,
        cancelledInactive: 0,
        failed: 0,
        deactivatedDevices: 0,
    };
    summary.recoveredStuck = await recoverStuckProcessingLogs(nowMs);
    const scheduledSnap = await firebase_admin_js_1.db
        .collection(NOTIFICATION_LOGS_COLLECTION)
        .where('deliveryState', '==', 'scheduled')
        .limit(200)
        .get();
    const dueDocs = scheduledSnap.docs
        .filter((docSnap) => {
        const d = docSnap.data();
        const schedMs = toMsSafe(d.scheduledForMs) || toMsSafe(d.scheduledFor);
        return d.isDeleted !== true && schedMs > 0 && schedMs <= nowMs;
    })
        .sort((a, b) => {
        const aMs = toMsSafe(a.data().scheduledForMs) || toMsSafe(a.data().scheduledFor);
        const bMs = toMsSafe(b.data().scheduledForMs) || toMsSafe(b.data().scheduledFor);
        return aMs - bMs;
    })
        .slice(0, 100);
    const quietNow = isIstanbulQuietHour(nowDate);
    const nextMorningMs = quietNow ? computeNextIstanbulMorningMs(nowDate) : nowMs;
    for (const docSnap of dueDocs) {
        summary.processed += 1;
        const logRef = docSnap.ref;
        const rawData = docSnap.data();
        let claimedAttemptCount = typeof rawData.attemptCount === 'number' && Number.isFinite(rawData.attemptCount)
            ? rawData.attemptCount + 1
            : 1;
        try {
            if (quietNow && rawData.urgent !== true) {
                const deferred = await firebase_admin_js_1.db.runTransaction(async (tx) => {
                    const freshSnap = await tx.get(logRef);
                    if (!freshSnap.exists || freshSnap.data()?.deliveryState !== 'scheduled')
                        return false;
                    tx.update(logRef, {
                        scheduledForMs: nextMorningMs,
                        scheduledFor: firebase_admin_js_1.Timestamp.fromMillis(nextMorningMs),
                        deferredCount: firebase_admin_js_1.FieldValue.increment(1),
                        lastDeferredReason: 'ISTANBUL_QUIET_HOURS',
                        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                    });
                    return true;
                });
                if (deferred)
                    summary.deferredQuietHours += 1;
                continue;
            }
            const claimResult = await firebase_admin_js_1.db.runTransaction(async (tx) => {
                const freshSnap = await tx.get(logRef);
                if (!freshSnap.exists)
                    return null;
                const freshData = freshSnap.data() ?? {};
                const freshSchedMs = toMsSafe(freshData.scheduledForMs) || toMsSafe(freshData.scheduledFor);
                if (freshData.deliveryState !== 'scheduled' || freshSchedMs > nowMs) {
                    return null;
                }
                const nextAttempt = typeof freshData.attemptCount === 'number' && Number.isFinite(freshData.attemptCount)
                    ? freshData.attemptCount + 1
                    : 1;
                tx.update(logRef, {
                    deliveryState: 'processing',
                    claimedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                    attemptCount: firebase_admin_js_1.FieldValue.increment(1),
                    updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                });
                return { data: freshData, nextAttempt };
            });
            if (!claimResult)
                continue;
            const logData = claimResult.data;
            claimedAttemptCount = claimResult.nextAttempt;
            const targetUserId = typeof logData.targetUserId === 'string' ? logData.targetUserId.trim() : '';
            if (!targetUserId) {
                await logRef.update({
                    deliveryState: 'cancelled',
                    failureReason: 'TARGET_USER_MISSING',
                    updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                });
                summary.cancelledInactive += 1;
                continue;
            }
            const targetUserSnap = await firebase_admin_js_1.db.collection('users').doc(targetUserId).get();
            const targetUserData = targetUserSnap.exists ? targetUserSnap.data() : undefined;
            if (!targetUserSnap.exists || !isUserActive(targetUserData)) {
                await logRef.update({
                    deliveryState: 'cancelled',
                    failureReason: 'TARGET_USER_INACTIVE',
                    updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                });
                summary.cancelledInactive += 1;
                continue;
            }
            const notifPrefs = (targetUserData?.notificationPreferences ?? {});
            const canSendPush = notifPrefs.pushEnabled !== false;
            const title = typeof logData.title === 'string' ? logData.title : 'Bildirim';
            const body = typeof logData.body === 'string' ? logData.body : '';
            const category = typeof logData.category === 'string' && exports.ALLOWED_CATEGORIES.has(logData.category)
                ? logData.category
                : 'reminder';
            const urgent = logData.urgent === true;
            let safeActionUrl = null;
            try {
                safeActionUrl = sanitizeSafeInternalActionUrl(logData.actionUrl);
            }
            catch {
                safeActionUrl = null;
            }
            const notificationId = `notif_log_${docSnap.id}`;
            await firebase_admin_js_1.db.collection(NOTIFICATIONS_COLLECTION).doc(notificationId).set({
                id: notificationId,
                userId: targetUserId,
                title,
                body,
                message: body,
                category,
                notifType: category,
                read: false,
                isRead: false,
                urgent,
                actionUrl: safeActionUrl,
                actionLink: safeActionUrl,
                sourceLogId: docSnap.id,
                isDeleted: false,
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
            }, { merge: true });
            let pushAttemptedCount = 0;
            let pushSuccessCount = 0;
            let pushFailureCount = 0;
            let deactivatedDeviceCount = 0;
            if (canSendPush) {
                const devicesSnap = await firebase_admin_js_1.db
                    .collection(USER_DEVICES_COLLECTION)
                    .where('userId', '==', targetUserId)
                    .limit(25)
                    .get();
                const activeDevices = devicesSnap.docs
                    .map((d) => {
                    const dev = d.data();
                    const rawToken = typeof dev.fcmToken === 'string'
                        ? dev.fcmToken
                        : (typeof dev.token === 'string' ? dev.token : '');
                    return { ref: d.ref, isActive: dev.isActive === true, token: rawToken.trim() };
                })
                    .filter((entry) => entry.isActive &&
                    entry.token.length >= 20 &&
                    !entry.token.startsWith(TURNSTILE_CARD_PREFIX));
                if (activeDevices.length > 0) {
                    pushAttemptedCount = activeDevices.length;
                    const multicastResponse = await (0, messaging_1.getMessaging)(firebase_admin_js_1.adminApp).sendEachForMulticast({
                        tokens: activeDevices.map((entry) => entry.token),
                        notification: { title, body },
                        data: {
                            notificationId,
                            category,
                            actionUrl: safeActionUrl ?? '',
                            urgent: String(urgent),
                        },
                        ...(safeActionUrl ? { webpush: { fcmOptions: { link: safeActionUrl } } } : {}),
                    });
                    pushSuccessCount = multicastResponse.successCount;
                    pushFailureCount = multicastResponse.failureCount;
                    const staleRefs = [];
                    multicastResponse.responses.forEach((resp, idx) => {
                        const errCode = resp.error?.code;
                        if (!resp.success && errCode && exports.STALE_FCM_ERROR_CODES.has(errCode)) {
                            const targetDevice = activeDevices[idx];
                            if (targetDevice)
                                staleRefs.push({ ref: targetDevice.ref, reason: errCode });
                        }
                    });
                    if (staleRefs.length > 0) {
                        const staleBatch = firebase_admin_js_1.db.batch();
                        for (const item of staleRefs) {
                            staleBatch.update(item.ref, {
                                isActive: false,
                                deactivatedReason: item.reason,
                                deactivatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                                updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                            });
                        }
                        await staleBatch.commit();
                        deactivatedDeviceCount = staleRefs.length;
                        summary.deactivatedDevices += staleRefs.length;
                    }
                }
            }
            await logRef.update({
                deliveryState: 'sent',
                sentAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                inAppNotificationId: notificationId,
                pushAttemptedCount,
                pushSuccessCount,
                pushFailureCount,
                deactivatedDeviceCount,
                lastErrorMessage: null,
                updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            });
            summary.sent += 1;
        }
        catch (err) {
            const sanitizedError = sanitizeOptionalText(err instanceof Error ? err.message : String(err), 400) ?? 'UNKNOWN_DELIVERY_ERROR';
            try {
                if (claimedAttemptCount >= exports.MAX_DELIVERY_ATTEMPTS) {
                    await logRef.update({
                        deliveryState: 'failed',
                        failedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                        lastErrorMessage: sanitizedError,
                        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                    });
                    summary.failed += 1;
                }
                else {
                    const retryAtMs = nowMs + 10 * 60_000;
                    await logRef.update({
                        deliveryState: 'scheduled',
                        scheduledForMs: retryAtMs,
                        scheduledFor: firebase_admin_js_1.Timestamp.fromMillis(retryAtMs),
                        lastErrorMessage: sanitizedError,
                        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                    });
                }
            }
            catch (recoveryErr) {
                console.error('processDelayedNotificationsCron recovery error:', docSnap.id, recoveryErr);
            }
        }
    }
    console.info('processDelayedNotificationsCron summary:', JSON.stringify(summary));
});
//# sourceMappingURL=notification-engine.cron.js.map