// FILE: functions/src/comms/push-notifications.functions.ts
import { createHash } from 'node:crypto';
import type { DocumentData, QueryDocumentSnapshot, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import {
  HttpsError,
  onCall,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import { adminApp, db, FieldValue } from '../infra/firebase-admin.js';

const REGION = 'europe-west1' as const;
const TURNSTILE_CARD_PREFIX = 'turnstile_card:' as const;

export const USER_DEVICES_COLLECTION = 'user_devices' as const;
export const NOTIFICATIONS_COLLECTION = 'notifications' as const;

export type PushDevicePlatform = 'web' | 'android' | 'ios';

export interface UserDeviceSummaryDto {
  deviceId: string;
  platform: PushDevicePlatform;
  deviceLabel: string | null;
  lastSeenAtIso: string | null;
}

export interface SaveUserFcmTokenInput {
  token: string;
  platform?: PushDevicePlatform;
  deviceLabel?: string | null;
  userAgent?: string | null;
}

export interface SaveUserFcmTokenResult {
  saved: true;
  deviceId: string;
  platform: PushDevicePlatform;
  reassignedFromAnotherUser: boolean;
}

export interface DeactivateUserFcmTokenInput {
  token?: string;
  deviceId?: string;
  deactivateAllForCurrentUser?: boolean;
}

export interface DeactivateUserFcmTokenResult {
  deactivated: boolean;
  count: number;
}

export interface GetPushChannelStatusResult {
  ready: boolean;
  activeDeviceCount: number;
  devices: UserDeviceSummaryDto[];
}

export interface MarkNotificationsReadInput {
  notificationIds?: string[];
  markAll?: boolean;
}

export interface MarkNotificationsReadResult {
  updatedCount: number;
  hasMore: boolean;
}

const VALID_PLATFORMS = new Set<PushDevicePlatform>(['web', 'android', 'ios']);

export function buildDeviceDocId(token: string): string {
  const hash = createHash('sha256').update(token).digest('hex');
  return `fcm_${hash.slice(0, 32)}`;
}

export function validateFcmToken(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpsError('invalid-argument', 'INVALID_FCM_TOKEN');
  }
  const trimmed = raw.trim();
  if (
    trimmed.length < 20 ||
    trimmed.length > 4096 ||
    /\s/.test(trimmed) ||
    trimmed.startsWith(TURNSTILE_CARD_PREFIX)
  ) {
    throw new HttpsError('invalid-argument', 'INVALID_FCM_TOKEN');
  }
  return trimmed;
}

function validatePlatform(raw: unknown): PushDevicePlatform {
  if (raw === undefined || raw === null || raw === '') {
    return 'web';
  }
  if (typeof raw === 'string' && VALID_PLATFORMS.has(raw as PushDevicePlatform)) {
    return raw as PushDevicePlatform;
  }
  throw new HttpsError('invalid-argument', 'INVALID_DEVICE_PLATFORM');
}

export function sanitizeOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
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

function assertAuthenticatedUid(request: CallableRequest<unknown>): string {
  const uid = request.auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  }
  return uid;
}

function isTurnstileCardToken(raw: unknown): boolean {
  return typeof raw === 'string' && raw.startsWith(TURNSTILE_CARD_PREFIX);
}

function toMsSafe(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && 'toMillis' in value && typeof (value as Timestamp).toMillis === 'function') {
    return (value as Timestamp).toMillis();
  }
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toIsoSafe(value: unknown): string | null {
  const ms = toMsSafe(value);
  return ms > 0 ? new Date(ms).toISOString() : null;
}

export const saveUserFcmToken = onCall(
  { region: REGION, maxInstances: 20 },
  async (request: CallableRequest<SaveUserFcmTokenInput>): Promise<SaveUserFcmTokenResult> => {
    const actorUid = assertAuthenticatedUid(request);
    const data = (request.data ?? {}) as Partial<SaveUserFcmTokenInput>;

    const token = validateFcmToken(data.token);
    const platform = validatePlatform(data.platform);
    const deviceLabel = sanitizeOptionalText(data.deviceLabel, 100);
    // Validate optional userAgent for hygiene without expanding locked user_devices schema
    sanitizeOptionalText(data.userAgent, 300);

    const deviceId = buildDeviceDocId(token);
    const deviceRef = db.collection(USER_DEVICES_COLLECTION).doc(deviceId);
    const existingSnap = await deviceRef.get();

    let duplicateDocs: QueryDocumentSnapshot<DocumentData>[] = [];
    if (Buffer.byteLength(token, 'utf8') <= 1400) {
      const dupSnap = await db
        .collection(USER_DEVICES_COLLECTION)
        .where('fcmToken', '==', token)
        .limit(10)
        .get()
        .catch(() => null);
      if (dupSnap) {
        duplicateDocs = dupSnap.docs.filter(
          (docSnap) => docSnap.id !== deviceId && docSnap.data().isActive === true
        );
      }
    }

    const existingUserId = existingSnap.exists ? existingSnap.data()?.userId : null;
    const reassignedFromAnotherUser = Boolean(
      typeof existingUserId === 'string' && existingUserId.length > 0 && existingUserId !== actorUid
    );

    const batch = db.batch();
    for (const dupDoc of duplicateDocs) {
      batch.update(dupDoc.ref, {
        isActive: false,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    batch.set(
      deviceRef,
      {
        id: deviceId,
        userId: actorUid,
        fcmToken: token,
        platform,
        deviceName: deviceLabel,
        isActive: true,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();

    return {
      saved: true,
      deviceId,
      platform,
      reassignedFromAnotherUser,
    };
  }
);

export const deactivateUserFcmToken = onCall(
  { region: REGION },
  async (
    request: CallableRequest<DeactivateUserFcmTokenInput>
  ): Promise<DeactivateUserFcmTokenResult> => {
    const actorUid = assertAuthenticatedUid(request);
    const data = (request.data ?? {}) as Partial<DeactivateUserFcmTokenInput>;

    const deactivateAll = data.deactivateAllForCurrentUser === true;
    const rawDeviceId = typeof data.deviceId === 'string' ? data.deviceId.trim() : '';
    const hasToken = typeof data.token === 'string' && data.token.trim().length > 0;

    if (!deactivateAll && !rawDeviceId && !hasToken) {
      throw new HttpsError('invalid-argument', 'DEACTIVATE_TARGET_REQUIRED');
    }

    if (deactivateAll) {
      const snap = await db
        .collection(USER_DEVICES_COLLECTION)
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

      const batch = db.batch();
      for (const docSnap of activePushDocs) {
        batch.update(docSnap.ref, {
          isActive: false,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
      return { deactivated: true, count: activePushDocs.length };
    }

    const targetId = rawDeviceId || buildDeviceDocId(validateFcmToken(data.token));
    const targetRef = db.collection(USER_DEVICES_COLLECTION).doc(targetId);
    const targetSnap = await targetRef.get();

    if (!targetSnap.exists) {
      return { deactivated: false, count: 0 };
    }

    const targetData = targetSnap.data() ?? {};
    if (
      targetData.userId !== actorUid ||
      targetData.isActive !== true ||
      isTurnstileCardToken(targetData.fcmToken)
    ) {
      return { deactivated: false, count: 0 };
    }

    await targetRef.update({
      isActive: false,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { deactivated: true, count: 1 };
  }
);

export const getPushChannelStatus = onCall(
  { region: REGION },
  async (request: CallableRequest<unknown>): Promise<GetPushChannelStatusResult> => {
    const actorUid = assertAuthenticatedUid(request);

    const snap = await db
      .collection(USER_DEVICES_COLLECTION)
      .where('userId', '==', actorUid)
      .limit(25)
      .get();

    const activePushDocs = snap.docs
      .filter((docSnap) => {
        const docData = docSnap.data();
        return docData.isActive === true && !isTurnstileCardToken(docData.fcmToken);
      })
      .sort((a, b) => toMsSafe(b.data().updatedAt) - toMsSafe(a.data().updatedAt));

    const devices: UserDeviceSummaryDto[] = activePushDocs.map((docSnap) => {
      const docData = docSnap.data();
      const rawPlatform = docData.platform;
      const platform: PushDevicePlatform =
        typeof rawPlatform === 'string' && VALID_PLATFORMS.has(rawPlatform as PushDevicePlatform)
          ? (rawPlatform as PushDevicePlatform)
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
      getMessaging(adminApp);
      ready = true;
    } catch {
      ready = false;
    }

    return {
      ready,
      activeDeviceCount: devices.length,
      devices,
    };
  }
);

export const markNotificationsRead = onCall(
  { region: REGION },
  async (
    request: CallableRequest<MarkNotificationsReadInput>
  ): Promise<MarkNotificationsReadResult> => {
    const actorUid = assertAuthenticatedUid(request);
    const data = (request.data ?? {}) as Partial<MarkNotificationsReadInput>;
    const markAll = data.markAll === true;

    if (markAll) {
      const snap = await db
        .collection(NOTIFICATIONS_COLLECTION)
        .where('userId', '==', actorUid)
        .limit(200)
        .get();

      const unreadDocs = snap.docs.filter((docSnap) => {
        const docData = docSnap.data();
        return docData.isRead !== true && docData.isDeleted !== true;
      });

      if (unreadDocs.length > 0) {
        const batch = db.batch();
        for (const docSnap of unreadDocs) {
          batch.update(docSnap.ref, {
            isRead: true,
            readAt: FieldValue.serverTimestamp(),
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
      throw new HttpsError('invalid-argument', 'NOTIFICATION_IDS_REQUIRED');
    }

    const uniqueIds = Array.from(
      new Set(
        data.notificationIds
          .filter((id): id is string => typeof id === 'string')
          .map((id) => id.trim())
          .filter((id) => id.length > 0 && !/\s/.test(id) && !id.includes('/'))
      )
    );

    if (uniqueIds.length === 0 || uniqueIds.length > 100) {
      throw new HttpsError('invalid-argument', 'INVALID_NOTIFICATION_IDS');
    }

    const refs = uniqueIds.map((id) => db.collection(NOTIFICATIONS_COLLECTION).doc(id));
    const snaps = await db.getAll(...refs);

    for (const snap of snaps) {
      if (snap.exists && snap.data()?.userId !== actorUid) {
        throw new HttpsError('permission-denied', 'NOTIFICATION_OWNERSHIP_MISMATCH');
      }
    }

    const targets = snaps.filter((snap) => {
      if (!snap.exists) return false;
      const docData = snap.data() ?? {};
      return docData.userId === actorUid && docData.isRead !== true && docData.isDeleted !== true;
    });

    if (targets.length > 0) {
      const batch = db.batch();
      for (const snap of targets) {
        batch.update(snap.ref, {
          isRead: true,
          readAt: FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return {
      updatedCount: targets.length,
      hasMore: false,
    };
  }
);
