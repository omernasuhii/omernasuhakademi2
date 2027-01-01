"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.topUpWalletSandbox = void 0;
// FILE: functions/src/coaching/wallet-sandbox.function.ts
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const FUNCTION_OPTIONS = {
    region: 'europe-west1',
    cors: true,
};
/**
 * Yalnızca Emulator, Staging (ALLOW_WALLET_SANDBOX=true) veya Süper Admin
 * oturumlarında çalışan test bakiye yükleme fonksiyonu.
 * Canlı üretim ortamında normal kullanıcılar için failed-precondition ile kapanır.
 */
exports.topUpWalletSandbox = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const uid = request.auth?.uid?.trim();
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Bu işlem için oturum açmanız gerekir.');
    }
    const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true' ||
        Boolean(process.env.FIREBASE_EMULATOR_HUB);
    const allowSandboxEnv = process.env.ALLOW_WALLET_SANDBOX === 'true';
    const token = (request.auth?.token ?? {});
    const isSuperAdmin = await (0, staff_permissions_js_1.isSuperAdminActor)(firebase_admin_js_1.db, uid, token);
    if (!isEmulator && !allowSandboxEnv && !isSuperAdmin) {
        throw new https_1.HttpsError('failed-precondition', 'SANDBOX_TOPUP_DISABLED_IN_PRODUCTION: Test bakiye yükleme canlı üretim ortamında devre dışıdır.');
    }
    const raw = (request.data ?? {});
    const amount = Number(raw.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
        throw new https_1.HttpsError('invalid-argument', 'Yükleme tutarı 1 ile 50.000 TRY arasında olmalıdır.');
    }
    const roundedAmount = Math.round(amount * 100) / 100;
    const bucket = raw.bucket === 'bonus' ? 'bonus' : 'cash';
    const walletRef = firebase_admin_js_1.db.collection('wallets').doc(uid);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const walletSnap = await tx.get(walletRef);
        const now = firebase_admin_js_1.Timestamp.now();
        const prevCash = walletSnap.exists && typeof walletSnap.data()?.cashBalance === 'number'
            ? walletSnap.data()?.cashBalance
            : 0;
        const prevBonus = walletSnap.exists && typeof walletSnap.data()?.bonusBalance === 'number'
            ? walletSnap.data()?.bonusBalance
            : 0;
        const nextCash = bucket === 'cash' ? prevCash + roundedAmount : prevCash;
        const nextBonus = bucket === 'bonus' ? prevBonus + roundedAmount : prevBonus;
        if (walletSnap.exists) {
            tx.update(walletRef, {
                cashBalance: nextCash,
                bonusBalance: nextBonus,
                updatedAt: now,
            });
        }
        else {
            tx.set(walletRef, {
                id: uid,
                ownerType: 'user',
                ownerUserId: uid,
                ownerOrgId: null,
                cashBalance: nextCash,
                bonusBalance: nextBonus,
                currency: 'TRY',
                updatedAt: now,
            });
        }
        const txRef = firebase_admin_js_1.db.collection('wallet_transactions').doc();
        tx.set(txRef, {
            id: txRef.id,
            walletId: uid,
            transactionType: 'deposit',
            balanceBucket: bucket,
            amount: roundedAmount,
            balanceAfter: bucket === 'cash' ? nextCash : nextBonus,
            referenceType: null,
            referenceId: null,
            description: 'Sandbox test bakiye yüklemesi',
            createdAt: now,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: uid,
            actionType: 'wallet_transaction',
            targetCollection: 'wallets',
            targetDocId: uid,
            changesDiff: {
                bucket: { from: bucket, to: bucket },
                amount: { from: 0, to: roundedAmount },
            },
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
            createdAt: now,
        });
        return {
            walletId: uid,
            cashBalance: nextCash,
            bonusBalance: nextBonus,
            transactionId: txRef.id,
        };
    });
});
//# sourceMappingURL=wallet-sandbox.function.js.map