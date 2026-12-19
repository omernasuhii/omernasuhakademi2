// FILE: src/lib/services/audit.service.ts
import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import { TTL_DAYS, type AuditActionType } from '@/lib/types/constants';
import type { AuditFieldChange } from '@/lib/types/domains/system';
import type { AnyCollectionName } from '@/lib/types/schema';
import { computeExpiresAt, redactSensitiveData } from '@/lib/utils/service-guards';
import { errorService } from './error.service';

export type AuditRecordActionType =
  | AuditActionType
  | 'create'
  | 'update'
  | 'soft_delete'
  | 'restore'
  | 'permission_change';

export interface RecordAuditParams {
  orgId?: string | null;
  performedBy?: string | null;
  actionType: AuditRecordActionType;
  targetCollection: AnyCollectionName | string;
  targetDocId: string;
  changesDiff?: Record<string, AuditFieldChange> | null;
}

let isRecordingAudit = false;

export const auditService = {
  async record(params: RecordAuditParams): Promise<void> {
    if (
      params.targetCollection === 'audit_logs' ||
      params.targetCollection === 'error_logs'
    ) {
      return;
    }

    if (
      params.actionType === 'update' &&
      (!params.changesDiff || Object.keys(params.changesDiff).length === 0)
    ) {
      return;
    }

    const actorUid =
      params.performedBy ?? auth.currentUser?.uid ?? null;
    if (!actorUid) {
      return;
    }

    if (isRecordingAudit) {
      return;
    }

    const sanitizedDiff = params.changesDiff
      ? (redactSensitiveData(params.changesDiff) as Record<
          string,
          AuditFieldChange
        >)
      : null;

    isRecordingAudit = true;
    try {
      const auditDocRef = doc(collection(db, 'audit_logs'));
      await setDoc(auditDocRef, {
        id: auditDocRef.id,
        orgId: params.orgId ?? null,
        performedBy: actorUid,
        actionType: params.actionType,
        targetCollection: String(params.targetCollection).slice(0, 64),
        targetDocId: String(params.targetDocId).slice(0, 128),
        changesDiff: sanitizedDiff,
        createdAt: serverTimestamp(),
        expiresAt: computeExpiresAt(TTL_DAYS.audit_logs),
      });
    } catch (error) {
      await errorService.capture(error, {
        userId: actorUid,
        collection: 'audit_logs',
        operation: 'auditService.record',
        severity: 'warning',
        metadata: {
          targetCollection: params.targetCollection,
          targetDocId: params.targetDocId,
          actionType: params.actionType,
        },
      });
    } finally {
      isRecordingAudit = false;
    }
  },
};
