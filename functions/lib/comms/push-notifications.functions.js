"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.markNotificationsRead = exports.getPushChannelStatus = exports.deactivateUserFcmToken = exports.saveUserFcmToken = exports.NOTIFICATIONS_COLLECTION = exports.USER_DEVICES_COLLECTION = void 0;
exports.buildDeviceDocId = buildDeviceDocId;
exports.validateFcmToken = validateFcmToken;
exports.sanitizeOptionalText = sanitizeOptionalText;
// FILE: functions/src/comms/push-notifications.functions.ts
const node_crypto_1 = require("node:crypto");
const messaging_1 = require("firebase-admin/messaging");
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const REGION = 'europe-west1';
const TURNSTILE_CARD_PREFIX = 'turnstile_card:';
exports.USER_DEVICES_COLLECTION = 'user_devices';
exports.NOTIFICATIONS_COLLECTION = 'notifications';
const VALID_PLATFORMS = new Set(['web', 'android', 'ios']);
function buildDeviceDocId(token) {
    const hash = (0, node_crypto_1.createHash)('sha256').update(token).digest('hex');
    return `fcm_${hash.slice(0, 32)}`;
}
function validateFcmToken(raw) {
    if (typeof raw !== 'string') {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_FCM_TOKEN');
    }
    const trimmed = raw.trim();
    if (trimmed.length < 20 ||
        trimmed.length > 4096 ||
        /\s/.test(trimmed) ||
        trimmed.startsWith(TURNSTILE_CARD_PREFIX)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_FCM_TOKEN');
    }
    return trimmed;
}
function validatePlatform(raw) {
    if (raw === undefined || raw === null || raw === '') {
        return 'web';
    }
    if (typeof raw === 'string' && VALID_PLATFORMS.has(raw)) {
        return raw;
    }
    throw new https_1.HttpsError('invalid-argument', 'INVALID_DEVICE_PLATFORM');
}
function sanitizeOptionalText(raw, maxLen) {
    if (typeof raw !== 'string')
        return null;
    let cleaned = '';
    for (let i = 0; i < raw.length; i += 1) {
        const code = raw.charCodeAt(i);
        if ((code >= 0x20 && code !== 0x7f) || code === 0x09) {
            cleaned += raw[i];
        }
    }
    const trimmed = cleaned.trim().slice(0, maxLen).trim();
    return trimmed.length > 0 ? trimmed : null;
}
function assertAuthenticatedUid(request) {
    const uid = request.auth?.uid?.trim();
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    return uid;
}
function isTurnstileCardToken(raw) {
    return typeof raw === 'string' && raw.startsWith(TURNSTILE_CARD_PREFIX);
}
function toMsSafe(value) {
    if (!value)
        return 0;
    if (typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
        return value.toMillis();
    }
    if (value instanceof Date)
        return value.getTime();
    if (typeof value === 'string' || typeof value === 'number') {
        const parsed = new Date(value).getTime();
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}
function toIsoSafe(value) {
    const ms = toMsSafe(value);
    return ms > 0 ? new Date(ms).toISOString() : null;
}
exports.saveUserFcmToken = (0, https_1.onCall)({ region: REGION, maxInstances: 20 }, async (request) => {
    const actorUid = assertAuthenticatedUid(request);
    const data = (request.data ?? {});
    const token = validateFcmToken(data.token);
    const platform = validatePlatform(data.platform);
    const deviceLabel = sanitizeOptionalText(data.deviceLabel, 100);
    // Validate optional userAgent for hygiene without expanding locked user_devices schema
    sanitizeOptionalText(data.userAgent, 300);
    const deviceId = buildDeviceDocId(token);
    const deviceRef = firebase_admin_js_1.db.collection(exports.USER_DEVICES_COLLECTION).doc(deviceId);
    const existingSnap = await deviceRef.get();
    let duplicateDocs = [];
    if (Buffer.byteLength(token, 'utf8') <= 1400) {
        const dupSnap = await firebase_admin_js_1.db
            .collection(exports.USER_DEVICES_COLLECTION)
            .where('fcmToken', '==', token)
            .limit(10)
            .get()
            .catch(() => null);
        if (dupSnap) {
            duplicateDocs = dupSnap.docs.filter((docSnap) => docSnap.id !== deviceId && docSnap.data().isActive === true);
        }
    }
    const existingUserId = existingSnap.exists ? existingSnap.data()?.userId : null;
    const reassignedFromAnotherUser = Boolean(typeof existingUserId === 'string' && existingUserId.length > 0 && existingUserId !== actorUid);
    const batch = firebase_admin_js_1.db.batch();
    for (const dupDoc of duplicateDocs) {
        batch.update(dupDoc.ref, {
            isActive: false,
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        });
    }
    batch.set(deviceRef, {
        id: deviceId,
        userId: actorUid,
        fcmToken: token,
        platform,
        deviceName: deviceLabel,
        isActive: true,
        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    await batch.commit();
    return {
        saved: true,
        deviceId,
        platform,
        reassignedFromAnotherUser,
    };
});
exports.deactivateUserFcmToken = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const actorUid = assertAuthenticatedUid(request);
    const data = (request.data ?? {});
    const deactivateAll = data.deactivateAllForCurrentUser === true;
    const rawDeviceId = typeof data.deviceId === 'string' ? data.deviceId.trim() : '';
    const hasToken = typeof data.token === 'string' && data.token.trim().length > 0;
    if (!deactivateAll && !rawDeviceId && !hasToken) {
        throw new https_1.HttpsError('invalid-argument', 'DEACTIVATE_TARGET_REQUIRED');
    }
    if (deactivateAll) {
        const snap = await firebase_admin_js_1.db
            .collection(exports.USER_DEVICES_COLLECTION)
            .where('userId', '==', actorUid)
            .limit(50)
            .get();
        const activePushDocs = snap.docs.filter((docSnap) => {
            const docData = docSnap.data();
            return docData.isActive === true && !isTurnstileCardToken(docData.fcmToken);
        });
        if (activePushDocs.length === 0) {
            return { deactivated: false, count: 0 };
        }
        const batch = firebase_admin_js_1.db.batch();
        for (const docSnap of activePushDocs) {
            batch.update(docSnap.ref, {
                isActive: false,
                updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            });
        }
        await batch.commit();
        return { deactivated: true, count: activePushDocs.length };
    }
    const targetId = rawDeviceId || buildDeviceDocId(validateFcmToken(data.token));
    const targetRef = firebase_admin_js_1.db.collection(exports.USER_DEVICES_COLLECTION).doc(targetId);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) {
        return { deactivated: false, count: 0 };
    }
    const targetData = targetSnap.data() ?? {};
    if (targetData.userId !== actorUid ||
        targetData.isActive !== true ||
        isTurnstileCardToken(targetData.fcmToken)) {
        return { deactivated: false, count: 0 };
    }
    await targetRef.update({
        isActive: false,
        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
    });
    return { deactivated: true, count: 1 };
});
exports.getPushChannelStatus = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const actorUid = assertAuthenticatedUid(request);
    const snap = await firebase_admin_js_1.db
        .collection(exports.USER_DEVICES_COLLECTION)
        .where('userId', '==', actorUid)
        .limit(25)
        .get();
    const activePushDocs = snap.docs
        .filter((docSnap) => {
        const docData = docSnap.data();
        return docData.isActive === true && !isTurnstileCardToken(docData.fcmToken);
    })
        .sort((a, b) => toMsSafe(b.data().updatedAt) - toMsSafe(a.data().updatedAt));
    const devices = activePushDocs.map((docSnap) => {
        const docData = docSnap.data();
        const rawPlatform = docData.platform;
        const platform = typeof rawPlatform === 'string' && VALID_PLATFORMS.has(rawPlatform)
            ? rawPlatform
            : 'web';
        return {
            deviceId: docSnap.id,
            platform,
            deviceLabel: typeof docData.deviceName === 'string' ? docData.deviceName : null,
            lastSeenAtIso: toIsoSafe(docData.updatedAt),
        };
    });
    let ready = false;
    try {
        (0, messaging_1.getMessaging)(firebase_admin_js_1.adminApp);
        ready = true;
    }
    catch {
        ready = false;
    }
    return {
        ready,
        activeDeviceCount: devices.length,
        devices,
    };
});
exports.markNotificationsRead = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const actorUid = assertAuthenticatedUid(request);
    const data = (request.data ?? {});
    const markAll = data.markAll === true;
    if (markAll) {
        const snap = await firebase_admin_js_1.db
            .collection(exports.NOTIFICATIONS_COLLECTION)
            .where('userId', '==', actorUid)
            .limit(200)
            .get();
        const unreadDocs = snap.docs.filter((docSnap) => {
            const docData = docSnap.data();
            return docData.isRead !== true && docData.isDeleted !== true;
        });
        if (unreadDocs.length > 0) {
            const batch = firebase_admin_js_1.db.batch();
            for (const docSnap of unreadDocs) {
                batch.update(docSnap.ref, {
                    isRead: true,
                    readAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                });
            }
            await batch.commit();
        }
        return {
            updatedCount: unreadDocs.length,
            hasMore: snap.size === 200,
        };
    }
    if (!Array.isArray(data.notificationIds)) {
        throw new https_1.HttpsError('invalid-argument', 'NOTIFICATION_IDS_REQUIRED');
    }
    const uniqueIds = Array.from(new Set(data.notificationIds
        .filter((id) => typeof id === 'string')
        .map((id) => id.trim())
        .filter((id) => id.length > 0 && !/\s/.test(id) && !id.includes('/'))));
    if (uniqueIds.length === 0 || uniqueIds.length > 100) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_NOTIFICATION_IDS');
    }
    const refs = uniqueIds.map((id) => firebase_admin_js_1.db.collection(exports.NOTIFICATIONS_COLLECTION).doc(id));
    const snaps = await firebase_admin_js_1.db.getAll(...refs);
    for (const snap of snaps) {
        if (snap.exists && snap.data()?.userId !== actorUid) {
            throw new https_1.HttpsError('permission-denied', 'NOTIFICATION_OWNERSHIP_MISMATCH');
        }
    }
    const targets = snaps.filter((snap) => {
        if (!snap.exists)
            return false;
        const docData = snap.data() ?? {};
        return docData.userId === actorUid && docData.isRead !== true && docData.isDeleted !== true;
    });
    if (targets.length > 0) {
        const batch = firebase_admin_js_1.db.batch();
        for (const snap of targets) {
            batch.update(snap.ref, {
                isRead: true,
                readAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            });
        }
        await batch.commit();
    }
    return {
        updatedCount: targets.length,
        hasMore: false,
    };
});
//# sourceMappingURL=push-notifications.functions.js.map