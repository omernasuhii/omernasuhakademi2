// FILE: functions/src/coaching/wallet-sandbox.function.ts
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { Timestamp, db } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

/**
 * Yalnızca Emulator, Staging (ALLOW_WALLET_SANDBOX=true) veya Süper Admin
 * oturumlarında çalışan test bakiye yükleme fonksiyonu.
 * Canlı üretim ortamında normal kullanıcılar için failed-precondition ile kapanır.
 */
export const topUpWalletSandbox = onCall(FUNCTION_OPTIONS, async (request) => {
  const uid = request.auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Bu işlem için oturum açmanız gerekir.');
  }

  const isEmulator =
    process.env.FUNCTIONS_EMULATOR === 'true' ||
    Boolean(process.env.FIREBASE_EMULATOR_HUB);
  const allowSandboxEnv = process.env.ALLOW_WALLET_SANDBOX === 'true';
  const token = (request.auth?.token ?? {}) as Record<string, unknown>;
  const isSuperAdmin = await isSuperAdminActor(db, uid, token);

  if (!isEmulator && !allowSandboxEnv && !isSuperAdmin) {
    throw new HttpsError(
      'failed-precondition',
      'SANDBOX_TOPUP_DISABLED_IN_PRODUCTION: Test bakiye yükleme canlı üretim ortamında devre dışıdır.'
    );
  }

  const raw = (request.data ?? {}) as { amount?: unknown; bucket?: unknown };
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
    throw new HttpsError(
      'invalid-argument',
      'Yükleme tutarı 1 ile 50.000 TRY arasında olmalıdır.'
    );
  }
  const roundedAmount = Math.round(amount * 100) / 100;
  const bucket = raw.bucket === 'bonus' ? 'bonus' : 'cash';

  const walletRef = db.collection('wallets').doc(uid);

  return db.runTransaction(async (tx) => {
    const walletSnap = await tx.get(walletRef);
    const now = Timestamp.now();

    const prevCash =
      walletSnap.exists && typeof walletSnap.data()?.cashBalance === 'number'
        ? (walletSnap.data()?.cashBalance as number)
        : 0;
    const prevBonus =
      walletSnap.exists && typeof walletSnap.data()?.bonusBalance === 'number'
        ? (walletSnap.data()?.bonusBalance as number)
        : 0;

    const nextCash = bucket === 'cash' ? prevCash + roundedAmount : prevCash;
    const nextBonus = bucket === 'bonus' ? prevBonus + roundedAmount : prevBonus;

    if (walletSnap.exists) {
      tx.update(walletRef, {
        cashBalance: nextCash,
        bonusBalance: nextBonus,
        updatedAt: now,
      });
    } else {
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

    const txRef = db.collection('wallet_transactions').doc();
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

    const auditRef = db.collection('audit_logs').doc();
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
      expiresAt: buildTtlTimestamp(365),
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
