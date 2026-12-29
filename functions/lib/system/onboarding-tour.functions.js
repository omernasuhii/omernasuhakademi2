"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.markOnboardingTourCompleted = exports.ALLOWED_ONBOARDING_TOUR_KEYS = void 0;
// FILE: functions/src/system/onboarding-tour.functions.ts
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const REGION = 'europe-west1';
const USERS_COLLECTION = 'users';
exports.ALLOWED_ONBOARDING_TOUR_KEYS = new Set([
    'admin',
    'hq',
    'student',
    'parent',
    'coach_general',
    'coach_student_context',
    'private_tutor',
    'institution',
    'library',
    'store',
    'publisher',
    'turnstile',
    'demo',
]);
function isPlainRecord(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}
/**
 * Oturumlu kullanıcının belirli bir panel rehber turu için tamamlama/geçme
 * sürümünü kullanıcı profiline güvenli biçimde (dot-path enjeksiyonuna karşı allowlist ile) yazar.
 */
exports.markOnboardingTourCompleted = (0, https_1.onCall)({
    region: REGION,
    cors: true,
    maxInstances: 20,
}, async (request) => {
    const actorUid = request.auth?.uid;
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    if (!isPlainRecord(request.data)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_TOUR_PAYLOAD');
    }
    const rawTourKey = request.data['tourKey'];
    const tourKey = typeof rawTourKey === 'string' ? rawTourKey.trim() : '';
    if (!tourKey || !exports.ALLOWED_ONBOARDING_TOUR_KEYS.has(tourKey)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_TOUR_KEY');
    }
    const rawVersion = request.data['version'];
    if (typeof rawVersion !== 'number' ||
        !Number.isInteger(rawVersion) ||
        rawVersion < 1 ||
        rawVersion > 100) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_TOUR_VERSION');
    }
    const version = rawVersion;
    const rawOutcome = request.data['outcome'];
    let outcome = 'completed';
    if (rawOutcome !== undefined) {
        if (rawOutcome !== 'completed' && rawOutcome !== 'skipped') {
            throw new https_1.HttpsError('invalid-argument', 'INVALID_TOUR_OUTCOME');
        }
        outcome = rawOutcome;
    }
    const userRef = firebase_admin_js_1.db.collection(USERS_COLLECTION).doc(actorUid);
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists) {
            throw new https_1.HttpsError('not-found', 'USER_PROFILE_NOT_FOUND');
        }
        const userData = (userSnap.data() ?? {});
        if (userData['isDeleted'] === true) {
            throw new https_1.HttpsError('failed-precondition', 'USER_INACTIVE');
        }
        const nowTs = firebase_admin_js_1.FieldValue.serverTimestamp();
        tx.set(userRef, {
            completedTours: {
                [tourKey]: version,
            },
            completedToursMeta: {
                [tourKey]: {
                    version,
                    outcome,
                    updatedAt: nowTs,
                },
            },
            updatedAt: nowTs,
        }, { merge: true });
    });
    return {
        saved: true,
        tourKey,
        version,
        outcome,
    };
});
//# sourceMappingURL=onboarding-tour.functions.js.map