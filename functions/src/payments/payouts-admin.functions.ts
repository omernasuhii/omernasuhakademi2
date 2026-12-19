// FILE: functions/src/payments/payouts-admin.functions.ts
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db, Timestamp } from '../infra/firebase-admin.js';
import { assertValidSegment, buildTtlTimestamp } from '../utils/link-guards.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

function requireHqOrSuperAdmin(auth?: {
  uid?: string;
  token?: Record<string, unknown>;
} | null): string {
  const uid = auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError(
      'unauthenticated',
      'Bu işlem için oturum açmanız gerekir.'
    );
  }
  const claims = auth?.token ?? {};
  const allowed =
    claims.isSuperAdmin === true ||
    claims.role === 'super_admin' ||
    claims.super_admin === true ||
    claims.isHqAdmin === true ||
    claims.role === 'hq_admin' ||
    claims.hq_admin === true;
  if (!allowed) {
    throw new HttpsError(
      'permission-denied',
      'PAYOUT_ADMIN_REQUIRED: Hakediş ödeme durumu yalnızca HQ/SuperAdmin tarafından güncellenebilir.'
    );
  }
  return uid;
}

const ALLOWED_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  accrued: new Set(['approved', 'cancelled']),
  pending: new Set(['approved', 'cancelled']),
  approved: new Set(['paid', 'cancelled']),
};

export interface UpdatePayoutAccrualStatusInput {
  accrualId: string;
  nextStatus: 'approved' | 'paid' | 'cancelled';
  bankReferenceNo?: string | null;
  adminNote?: string | null;
}

export interface UpdatePayoutAccrualStatusResult {
  accrualId: string;
  previousStatus: string;
  payoutStatus: 'approved' | 'paid' | 'cancelled';
  paidAtIso: string | null;
}

/**
 * Yönetici Hakediş Onay ve Ödeme İşleme (updatePayoutAccrualStatus):
 * - Yalnızca isSuperAdmin || isHqAdmin çağırabilir.
 * - accrued/pending -> approved | cancelled, approved -> paid | cancelled geçişlerini uygular.
 * - `paid` geçişinde banka dekont referansı zorunludur; dekont no & yönetici notu `audit_logs` içine yazılır.
 */
export const updatePayoutAccrualStatus = onCall(
  FUNCTION_OPTIONS,
  async (request): Promise<UpdatePayoutAccrualStatusResult> => {
    const actorUid = requireHqOrSuperAdmin(request.auth);
    const raw = (request.data ?? {}) as Partial<UpdatePayoutAccrualStatusInput>;

    const accrualId = assertValidSegment(raw.accrualId, 'accrualId');
    const nextStatus =
      raw.nextStatus === 'approved' ||
      raw.nextStatus === 'paid' ||
      raw.nextStatus === 'cancelled'
        ? raw.nextStatus
        : null;

    if (!nextStatus) {
      throw new HttpsError(
        'invalid-argument',
        'Geçerli bir hedef hakediş durumu (approved | paid | cancelled) belirtiniz.'
      );
    }

    const bankReferenceNo =
      typeof raw.bankReferenceNo === 'string' && raw.bankReferenceNo.trim()
        ? raw.bankReferenceNo.trim().slice(0, 120)
        : null;

    if (nextStatus === 'paid' && (!bankReferenceNo || bankReferenceNo.length < 3)) {
      throw new HttpsError(
        'invalid-argument',
        'Ödeme tamamlandı (paid) işaretlemek için en az 3 karakterlik banka dekont/referans numarası zorunludur.'
      );
    }

    const adminNote =
      typeof raw.adminNote === 'string' && raw.adminNote.trim()
        ? raw.adminNote.trim().slice(0, 500)
        : null;

    const accrualRef = db.collection('payout_accruals').doc(accrualId);

    return db.runTransaction(async (tx) => {
      const snap = await tx.get(accrualRef);
      if (!snap.exists) {
        throw new HttpsError('not-found', 'Hakediş tahakkuk kaydı bulunamadı.');
      }

      const data = snap.data() ?? {};
      const previousStatus = String(data.payoutStatus ?? 'accrued');
      const allowedSet = ALLOWED_TRANSITIONS[previousStatus];

      if (!allowedSet || !allowedSet.has(nextStatus)) {
        throw new HttpsError(
          'failed-precondition',
          `INVALID_PAYOUT_TRANSITION: "${previousStatus}" durumundan "${nextStatus}" durumuna geçiş yapılamaz.`
        );
      }

      const now = Timestamp.now();
      const paidAtValue = nextStatus === 'paid' ? now : data.paidAt ?? null;

      tx.update(accrualRef, {
        payoutStatus: nextStatus,
        paidAt: paidAtValue,
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId: typeof data.payeeOrgId === 'string' ? data.payeeOrgId : null,
        performedBy: actorUid,
        actionType: 'payout_status_change',
        targetCollection: 'payout_accruals',
        targetDocId: accrualId,
        changesDiff: {
          previousStatus,
          payoutStatus: nextStatus,
          bankReferenceNo,
          adminNote,
          netPayableAmount:
            typeof data.netPayableAmount === 'number' ? data.netPayableAmount : 0,
        },
        createdAt: now,
        expiresAt: buildTtlTimestamp(365),
      });

      return {
        accrualId,
        previousStatus,
        payoutStatus: nextStatus,
        paidAtIso: nextStatus === 'paid' ? now.toDate().toISOString() : null,
      };
    });
  }
);
