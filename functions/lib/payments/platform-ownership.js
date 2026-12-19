"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALLOWED_FIRST_PARTY_PAYMENT_TYPES = void 0;
exports.isAllowedFirstPartyPaymentType = isAllowedFirstPartyPaymentType;
exports.isFirstPartyPlatformOwner = isFirstPartyPlatformOwner;
exports.isDocumentOwnedByPlatform = isDocumentOwnedByPlatform;
exports.assertItemOwnedByPlatform = assertItemOwnedByPlatform;
// FILE: functions/src/payments/platform-ownership.ts
const auth_1 = require("firebase-admin/auth");
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
exports.ALLOWED_FIRST_PARTY_PAYMENT_TYPES = new Set([
    'wallet_topup',
    'b2b_subscription_invoice',
    'platform_online_course',
    'platform_event',
]);
const PLATFORM_ADMIN_ROLES = new Set(['super_admin', 'hq_admin']);
function isAllowedFirstPartyPaymentType(value) {
    return exports.ALLOWED_FIRST_PARTY_PAYMENT_TYPES.has(value);
}
/**
 * Bir kullanıcının FocusON Akademi Merkez / HQ (1. taraf) yöneticisi olup olmadığını
 * sunucu tarafında (Firestore users/{uid} + Firebase Auth custom claims) doğrular.
 */
async function isFirstPartyPlatformOwner(ownerUid) {
    const cleanUid = typeof ownerUid === 'string' ? ownerUid.trim() : '';
    if (!cleanUid) {
        return false;
    }
    // 1) Firestore users/{uid} belgesinden rol kontrolü (Emulator ve üretimde tutarlı)
    try {
        const userSnap = await firebase_admin_js_1.db.collection('users').doc(cleanUid).get();
        if (userSnap.exists) {
            const userData = userSnap.data() ?? {};
            const activeRole = typeof userData.activeRoleContext?.roleId === 'string'
                ? String(userData.activeRoleContext.roleId)
                : '';
            const primaryRole = typeof userData.primaryRole === 'string' ? userData.primaryRole : '';
            const roleId = typeof userData.roleId === 'string' ? userData.roleId : '';
            if (userData.isSuperAdmin === true ||
                userData.isHqAdmin === true ||
                PLATFORM_ADMIN_ROLES.has(activeRole) ||
                PLATFORM_ADMIN_ROLES.has(primaryRole) ||
                PLATFORM_ADMIN_ROLES.has(roleId)) {
                return true;
            }
        }
    }
    catch {
        // Firestore okuma hatasında Auth custom claims kontrolüne düşülür
    }
    // 2) Firebase Auth custom claims kontrolü
    try {
        const authRecord = await (0, auth_1.getAuth)().getUser(cleanUid);
        const claims = (authRecord.customClaims ?? {});
        if (claims.isSuperAdmin === true ||
            claims.isHqAdmin === true ||
            (typeof claims.role === 'string' && PLATFORM_ADMIN_ROLES.has(claims.role))) {
            return true;
        }
    }
    catch {
        // Kullanıcı Auth kaydı bulunamadığında false dönülür
    }
    return false;
}
/**
 * Bir online kurs veya etkinliğin kesin olarak FocusON Akademi (1. taraf / HQ)
 * mülkiyetinde olup olmadığını doğrular:
 * - Üçüncü taraf bir kuruma (`orgId != null`) bağlı olmamalıdır.
 * - Oluşturan eğitmen (`instructorId`) veya organizatör (`organizerId`) HQ / SuperAdmin olmalıdır.
 */
async function isDocumentOwnedByPlatform(docData, ownerUidField) {
    const rawOrgId = docData.orgId;
    if (typeof rawOrgId === 'string' && rawOrgId.trim().length > 0) {
        return false;
    }
    const ownerUid = typeof docData[ownerUidField] === 'string'
        ? String(docData[ownerUidField]).trim()
        : '';
    if (!ownerUid) {
        return false;
    }
    return isFirstPartyPlatformOwner(ownerUid);
}
/**
 * Zero-Trust 1. taraf sahiplik kilidi:
 * Üçüncü taraf kurum/eğitmen/mağaza/kütüphane öğeleri için çevrimiçi ödeme başlatılmasını engeller.
 */
async function assertItemOwnedByPlatform(docData, ownerUidField) {
    const owned = await isDocumentOwnedByPlatform(docData, ownerUidField);
    if (!owned) {
        throw new https_1.HttpsError('failed-precondition', 'DIRECT_PAYMENT_ONLY_FOR_PLATFORM_ITEMS: Çevrimiçi ödeme yalnızca FocusON Akademi tarafından sunulan 1. taraf eğitim ve etkinliklerde kullanılabilir.');
    }
}
//# sourceMappingURL=platform-ownership.js.map