"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncStorageAuthClaims = void 0;
// FILE: functions/src/auth/storage-claims.functions.ts
const auth_1 = require("firebase-admin/auth");
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const STORAGE_ADMIN_ORG_ROLES = new Set([
    'institution_admin',
    'library_admin',
    'store_admin',
    'publisher',
]);
const MAX_ORG_CLAIMS = 12;
/**
 * Named Firestore veritabanındaki (omernasuhakademi2) aktif kurumsal yönetici
 * üyeliklerini Firebase Auth Custom Claims (`orgRoles`) üzerine senkronize eder.
 * Firebase Storage kuralları cross-service firestore.exists() ile yalnızca (default)
 * veritabanını okuyabildiğinden, B2B medya yüklemeleri için güvenli yetki köprüsüdür.
 */
exports.syncStorageAuthClaims = (0, https_1.onCall)({
    region: 'europe-west1',
    enforceAppCheck: false,
}, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'UNAUTHENTICATED: Oturum açmış olmanız gerekmektedir.');
    }
    const membershipsSnap = await firebase_admin_js_1.db
        .collection('memberships')
        .where('userId', '==', uid)
        .where('status', '==', 'active')
        .where('isDeleted', '==', false)
        .limit(30)
        .get();
    const nowMs = Date.now();
    const orgRoles = {};
    let count = 0;
    for (const snap of membershipsSnap.docs) {
        if (count >= MAX_ORG_CLAIMS)
            break;
        const data = snap.data();
        const orgId = typeof data.orgId === 'string' ? data.orgId.trim() : '';
        const roleId = typeof data.roleId === 'string' ? data.roleId.trim() : '';
        const expiresAt = data.expiresAt;
        if (expiresAt &&
            typeof expiresAt.toMillis === 'function' &&
            expiresAt.toMillis() <= nowMs) {
            continue;
        }
        if (orgId && STORAGE_ADMIN_ORG_ROLES.has(roleId)) {
            orgRoles[orgId] = roleId;
            count += 1;
            continue;
        }
        if (orgId && Array.isArray(data.secondaryRoleIds)) {
            const matchedSecondary = data.secondaryRoleIds.find((r) => typeof r === 'string' && STORAGE_ADMIN_ORG_ROLES.has(r));
            if (matchedSecondary) {
                orgRoles[orgId] = matchedSecondary;
                count += 1;
            }
        }
    }
    const authAdmin = (0, auth_1.getAuth)(firebase_admin_js_1.adminApp);
    const userRecord = await authAdmin.getUser(uid);
    const existingClaims = (userRecord.customClaims ?? {});
    await authAdmin.setCustomUserClaims(uid, {
        ...existingClaims,
        orgRoles,
    });
    return {
        synced: true,
        orgRoles,
    };
});
//# sourceMappingURL=storage-claims.functions.js.map