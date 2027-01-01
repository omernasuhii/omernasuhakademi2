// FILE: functions/src/comms/notification-engine.cron.ts
import type { DocumentData, QueryDocumentSnapshot, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  assertStaffPermission,
  isHqOrSuperAdminActor,
  isSuperAdminClaims,
} from '../auth/staff-permissions.js';
import { adminApp, db, FieldValue, Timestamp as AdminTimestamp } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

const REGION = 'europe-west1' as const;
const NOTIFICATION_LOGS_COLLECTION = 'notification_logs' as const;
const NOTIFICATIONS_COLLECTION = 'notifications' as const;
const USER_DEVICES_COLLECTION = 'user_devices' as const;
const TURNSTILE_CARD_PREFIX = 'turnstile_card:' as const;

export const ISTANBUL_TIME_ZONE = 'Europe/Istanbul' as const;
export const QUIET_HOURS_START = 22;
export const QUIET_HOURS_END = 8;
export const MAX_SCHEDULE_AHEAD_MS = 90 * 24 * 60 * 60 * 1000;
export const MAX_PAST_TOLERANCE_MS = 60 * 1000;
export const STUCK_PROCESSING_THRESHOLD_MS = 15 * 60 * 1000;
export const MAX_DELIVERY_ATTEMPTS = 3;

export const STALE_FCM_ERROR_CODES = new Set<string>([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

export type NotificationCategory =
  | 'system'
  | 'program'
  | 'exam'
  | 'appointment'
  | 'payment'
  | 'chat'
  | 'announcement'
  | 'reminder';

export const ALLOWED_CATEGORIES = new Set<NotificationCategory>([
  'system',
  'program',
  'exam',
  'appointment',
  'payment',
  'chat',
  'announcement',
  'reminder',
]);

export type NotificationDeliveryState =
  | 'scheduled'
  | 'processing'
  | 'sent'
  | 'cancelled'
  | 'failed';

export interface IstanbulHourAndDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export interface ScheduleDelayedNotificationInput {
  targetUserId: string;
  title: string;
  body: string;
  scheduledForMs: number;
  category?: NotificationCategory;
  actionUrl?: string | null;
  urgent?: boolean;
  dedupKey?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ScheduleDelayedNotificationResult {
  scheduled: true;
  deduplicated: boolean;
  logId: string;
  scheduledForMs: number;
}

export interface CancelScheduledNotificationInput {
  logId: string;
  reason?: string | null;
}

export interface CancelScheduledNotificationResult {
  cancelled: true;
  logId: string;
}

interface CronExecutionSummary {
  recoveredStuck: number;
  processed: number;
  sent: number;
  deferredQuietHours: number;
  cancelledInactive: number;
  failed: number;
  deactivatedDevices: number;
}

const ISTANBUL_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: ISTANBUL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function getIstanbulHourAndDateParts(date: Date): IstanbulHourAndDateParts {
  const parts = ISTANBUL_PARTS_FORMATTER.formatToParts(date);
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;

  for (const part of parts) {
    if (part.type === 'year') year = Number.parseInt(part.value, 10);
    else if (part.type === 'month') month = Number.parseInt(part.value, 10);
    else if (part.type === 'day') day = Number.parseInt(part.value, 10);
    else if (part.type === 'hour') {
      const parsed = Number.parseInt(part.value, 10);
      hour = parsed === 24 ? 0 : parsed;
    } else if (part.type === 'minute') {
      minute = Number.parseInt(part.value, 10);
    }
  }

  return { year, month, day, hour, minute };
}

export function isIstanbulQuietHour(date: Date): boolean {
  const { hour } = getIstanbulHourAndDateParts(date);
  return hour >= QUIET_HOURS_START || hour < QUIET_HOURS_END;
}

export function computeNextIstanbulMorningMs(nowDate: Date): number {
  const { year, month, day, hour } = getIstanbulHourAndDateParts(nowDate);
  // Türkiye kalıcı UTC+3 saat diliminde olduğundan 05:05 UTC = 08:05 Europe/Istanbul
  const dayOffset = hour >= QUIET_HOURS_START ? 1 : 0;
  return Date.UTC(year, month - 1, day + dayOffset, 5, 5, 0);
}

export function sanitizeSafeInternalActionUrl(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new HttpsError('invalid-argument', 'INVALID_ACTION_URL');
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    trimmed.length > 300 ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    throw new HttpsError('invalid-argument', 'INVALID_ACTION_URL');
  }
  return trimmed;
}

function sanitizeText(raw: unknown, minLen: number, maxLen: number, errorCode: string): string {
  if (typeof raw !== 'string') {
    throw new HttpsError('invalid-argument', errorCode);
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
    throw new HttpsError('invalid-argument', errorCode);
  }
  return trimmed;
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}

function sanitizeMetadataValue(value: unknown, depth: number): unknown {
  if (depth > 2) return undefined;
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^data:[a-z0-9+/=-]+;base64,/i.test(trimmed)) return undefined;
    return trimmed.slice(0, 300);
  }
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const entry of value.slice(0, 15)) {
      const sanitized = sanitizeMetadataValue(entry, depth + 1);
      if (sanitized !== undefined) items.push(sanitized);
    }
    return items;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 20) break;
      const cleanKey = k.trim().slice(0, 64);
      if (!cleanKey) continue;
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

function sanitizeMetadata(raw: unknown): Record<string, unknown> | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new HttpsError('invalid-argument', 'INVALID_METADATA');
  }
  const sanitized = sanitizeMetadataValue(raw, 0);
  if (!sanitized || typeof sanitized !== 'object' || Array.isArray(sanitized)) {
    return null;
  }
  return Object.keys(sanitized as Record<string, unknown>).length > 0
    ? (sanitized as Record<string, unknown>)
    : null;
}

function toMsSafe(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as Timestamp).toMillis === 'function') {
    return (value as Timestamp).toMillis();
  }
  if (value instanceof Date) return value.getTime();
  return 0;
}

function isUserActive(data: DocumentData | undefined): boolean {
  if (!data) return false;
  if (data.isDeleted === true) return false;
  const status = typeof data.status === 'string' ? data.status : '';
  return status !== 'archived' && status !== 'suspended';
}

function isFamilyLinkKvkkApproved(data: DocumentData): boolean {
  if (data.kvkkConsent && typeof data.kvkkConsent === 'object') {
    return (data.kvkkConsent as { accepted?: unknown }).accepted === true;
  }
  return data.kvkkApproved !== false;
}

async function hasAnyStaffPermission(
  actorUid: string,
  token: Record<string, unknown>,
  requiredPermissions: readonly string[]
): Promise<boolean> {
  for (const perm of requiredPermissions) {
    try {
      await assertStaffPermission(db, actorUid, token, perm);
      return true;
    } catch {
      // Sonraki yetki veya rol yoluna geç
    }
  }
  return false;
}

function resolveActorRoleId(
  token: Record<string, unknown>,
  actorData: DocumentData | undefined
): string {
  const activeRoleCtx =
    actorData?.activeRoleContext && typeof actorData.activeRoleContext === 'object'
      ? (actorData.activeRoleContext as Record<string, unknown>)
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

async function assertActorCanScheduleForTarget(
  actorUid: string,
  token: Record<string, unknown>,
  targetUserId: string
): Promise<{ actorRoleId: string }> {
  if (!actorUid) {
    throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  }

  const actorUserSnap = await db.collection('users').doc(actorUid).get();
  const actorUserData = actorUserSnap.exists ? actorUserSnap.data() : undefined;
  const actorRoleId = resolveActorRoleId(token, actorUserData);

  // 1. Kendine hatırlatma
  if (actorUid === targetUserId) {
    return { actorRoleId };
  }

  // 2. Süper Admin / HQ / Yetkili Personel
  const actorAdmin = await isHqOrSuperAdminActor(db, actorUid, token);
  const isAdminToken =
    actorAdmin.isSuperAdmin ||
    actorAdmin.isHqAdmin ||
    isSuperAdminClaims(token) ||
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
      db.collection('student_provider_links').where('providerId', '==', actorUid).limit(100).get(),
      db.collection('student_provider_links').where('providerUid', '==', actorUid).limit(100).get(),
    ]);

    const activeStudentIds = new Set<string>();
    const collectActiveLinks = (docs: QueryDocumentSnapshot<DocumentData>[]) => {
      for (const linkDoc of docs) {
        const d = linkDoc.data();
        const isActive =
          d.isDeleted !== true &&
          (d.accessStatus === 'active' || d.accessStatus === 'grace_period' || d.status === 'active');
        if (!isActive) continue;
        const stuId = typeof d.studentId === 'string'
          ? d.studentId
          : (typeof d.studentUid === 'string' ? d.studentUid : '');
        if (stuId) activeStudentIds.add(stuId);
      }
    };
    collectActiveLinks(linksByProviderId.docs);
    collectActiveLinks(linksByLegacyProviderUid.docs);

    if (activeStudentIds.has(targetUserId)) {
      return { actorRoleId };
    }

    if (activeStudentIds.size > 0) {
      const [familyByParentUserId, familyByLegacyParentUid] = await Promise.all([
        db.collection('family_links').where('parentUserId', '==', targetUserId).limit(20).get(),
        db.collection('family_links').where('parentUid', '==', targetUserId).limit(20).get(),
      ]);

      const checkFamilyDocs = (docs: QueryDocumentSnapshot<DocumentData>[]) =>
        docs.some((famDoc) => {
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
    const rawOrgId =
      token.activeOrgId ??
      token.orgId ??
      actorUserData?.activeOrgId ??
      actorUserData?.orgId;
    const actorOrgId = typeof rawOrgId === 'string' ? rawOrgId.trim() : '';

    if (actorOrgId) {
      const [actorMemSnap, targetMemSnap] = await Promise.all([
        db.collection('memberships').doc(`${actorOrgId}_${actorUid}`).get(),
        db.collection('memberships').where('userId', '==', targetUserId).limit(20).get(),
      ]);

      const actorMem = actorMemSnap.exists ? actorMemSnap.data() : undefined;
      const actorMemActive =
        Boolean(actorMem) &&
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

  throw new HttpsError('permission-denied', 'NOTIFICATION_TARGET_NOT_AUTHORIZED');
}

export const scheduleDelayedNotification = onCall(
  { region: REGION, maxInstances: 20, cors: true },
  async (
    request: CallableRequest<ScheduleDelayedNotificationInput>
  ): Promise<ScheduleDelayedNotificationResult> => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
      throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const token = (request.auth?.token ?? {}) as Record<string, unknown>;
    const data = (request.data ?? {}) as Partial<ScheduleDelayedNotificationInput>;

    const targetUserId = sanitizeText(data.targetUserId, 1, 128, 'INVALID_TARGET_USER_ID');
    const title = sanitizeText(data.title, 1, 140, 'INVALID_NOTIFICATION_TITLE');
    const body = sanitizeText(data.body, 1, 600, 'INVALID_NOTIFICATION_BODY');

    const nowMs = Date.now();
    if (
      typeof data.scheduledForMs !== 'number' ||
      !Number.isFinite(data.scheduledForMs) ||
      data.scheduledForMs < nowMs - MAX_PAST_TOLERANCE_MS ||
      data.scheduledForMs > nowMs + MAX_SCHEDULE_AHEAD_MS
    ) {
      throw new HttpsError('invalid-argument', 'INVALID_SCHEDULE_TIME');
    }
    const scheduledForMs = Math.trunc(data.scheduledForMs);

    const category: NotificationCategory = data.category ?? 'reminder';
    if (!ALLOWED_CATEGORIES.has(category)) {
      throw new HttpsError('invalid-argument', 'INVALID_NOTIFICATION_CATEGORY');
    }

    const actionUrl = sanitizeSafeInternalActionUrl(data.actionUrl);
    const urgent = Boolean(data.urgent);
    const dedupKey = data.dedupKey === undefined || data.dedupKey === null || data.dedupKey === ''
      ? null
      : sanitizeText(data.dedupKey, 1, 120, 'INVALID_DEDUP_KEY');
    const metadata = sanitizeMetadata(data.metadata);

    const { actorRoleId } = await assertActorCanScheduleForTarget(actorUid, token, targetUserId);

    const targetUserSnap = await db.collection('users').doc(targetUserId).get();
    if (!targetUserSnap.exists || !isUserActive(targetUserSnap.data())) {
      throw new HttpsError('failed-precondition', 'TARGET_USER_INACTIVE');
    }

    if (dedupKey) {
      const existingSnap = await db
        .collection(NOTIFICATION_LOGS_COLLECTION)
        .where('dedupKey', '==', dedupKey)
        .limit(5)
        .get();

      const matched = existingSnap.docs.find((docSnap) => {
        const d = docSnap.data();
        return (
          d.targetUserId === targetUserId &&
          d.isDeleted !== true &&
          (d.deliveryState === 'scheduled' || d.deliveryState === 'processing' || d.deliveryState === 'sent')
        );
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

    const newLogRef = db.collection(NOTIFICATION_LOGS_COLLECTION).doc();
    const auditRef = db.collection('audit_logs').doc();
    const batch = db.batch();

    batch.set(newLogRef, {
      id: newLogRef.id,
      deliveryState: 'scheduled' satisfies NotificationDeliveryState,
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
      scheduledFor: AdminTimestamp.fromMillis(scheduledForMs),
      dedupKey,
      metadata,
      deferredCount: 0,
      attemptCount: 0,
      isDeleted: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: buildTtlTimestamp(180),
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
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: buildTtlTimestamp(365),
    });

    await batch.commit();

    return {
      scheduled: true,
      deduplicated: false,
      logId: newLogRef.id,
      scheduledForMs,
    };
  }
);

export const cancelScheduledNotification = onCall(
  { region: REGION, cors: true },
  async (
    request: CallableRequest<CancelScheduledNotificationInput>
  ): Promise<CancelScheduledNotificationResult> => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
      throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const token = (request.auth?.token ?? {}) as Record<string, unknown>;
    const data = (request.data ?? {}) as Partial<CancelScheduledNotificationInput>;
    const logId = sanitizeText(data.logId, 1, 160, 'INVALID_LOG_ID');
    const cleanReason = sanitizeOptionalText(data.reason, 240);

    const actorAdmin = await isHqOrSuperAdminActor(db, actorUid, token);
    const isAdminActor = actorAdmin.isSuperAdmin || actorAdmin.isHqAdmin;

    const logRef = db.collection(NOTIFICATION_LOGS_COLLECTION).doc(logId);
    const auditRef = db.collection('audit_logs').doc();

    await db.runTransaction(async (tx) => {
      const logSnap = await tx.get(logRef);
      if (!logSnap.exists) {
        throw new HttpsError('not-found', 'NOTIFICATION_LOG_NOT_FOUND');
      }
      const logData = logSnap.data() ?? {};
      if (logData.createdByUid !== actorUid && !isAdminActor) {
        throw new HttpsError('permission-denied', 'NOTIFICATION_CANCEL_FORBIDDEN');
      }
      if (logData.deliveryState !== 'scheduled') {
        throw new HttpsError('failed-precondition', 'NOTIFICATION_NOT_CANCELLABLE');
      }

      tx.update(logRef, {
        deliveryState: 'cancelled' satisfies NotificationDeliveryState,
        cancelledByUid: actorUid,
        cancelledAt: FieldValue.serverTimestamp(),
        failureReason: cleanReason ?? 'CANCELLED_BY_ACTOR',
        updatedAt: FieldValue.serverTimestamp(),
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
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: buildTtlTimestamp(365),
      });
    });

    return { cancelled: true, logId };
  }
);

async function recoverStuckProcessingLogs(nowMs: number): Promise<number> {
  const stuckSnap = await db
    .collection(NOTIFICATION_LOGS_COLLECTION)
    .where('deliveryState', '==', 'processing')
    .limit(50)
    .get();

  let recovered = 0;
  for (const docSnap of stuckSnap.docs) {
    const docData = docSnap.data();
    if (docData.isDeleted === true) continue;
    const claimedAtMs = toMsSafe(docData.claimedAt);
    if (claimedAtMs <= 0 || claimedAtMs >= nowMs - STUCK_PROCESSING_THRESHOLD_MS) continue;

    try {
      const didRecover = await db.runTransaction(async (tx) => {
        const freshSnap = await tx.get(docSnap.ref);
        if (!freshSnap.exists) return false;
        const freshData = freshSnap.data() ?? {};
        if (freshData.deliveryState !== 'processing') return false;

        const attempts = typeof freshData.attemptCount === 'number' ? freshData.attemptCount : 1;
        if (attempts >= MAX_DELIVERY_ATTEMPTS) {
          tx.update(docSnap.ref, {
            deliveryState: 'failed' satisfies NotificationDeliveryState,
            failureReason: 'PROCESSING_TIMEOUT',
            failedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          const retryAtMs = nowMs + 10 * 60_000;
          tx.update(docSnap.ref, {
            deliveryState: 'scheduled' satisfies NotificationDeliveryState,
            scheduledForMs: retryAtMs,
            scheduledFor: AdminTimestamp.fromMillis(retryAtMs),
            lastErrorMessage: 'PROCESSING_TIMEOUT_RETRY',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        return true;
      });
      if (didRecover) recovered += 1;
    } catch (err) {
      console.error('recoverStuckProcessingLogs item error:', docSnap.id, err);
    }
  }
  return recovered;
}

export const processDelayedNotificationsCron = onSchedule(
  {
    schedule: '*/10 * * * *',
    timeZone: ISTANBUL_TIME_ZONE,
    region: REGION,
    maxInstances: 1,
    memory: '256MiB',
    timeoutSeconds: 120,
  },
  async (): Promise<void> => {
    const nowDate = new Date();
    const nowMs = nowDate.getTime();
    const summary: CronExecutionSummary = {
      recoveredStuck: 0,
      processed: 0,
      sent: 0,
      deferredQuietHours: 0,
      cancelledInactive: 0,
      failed: 0,
      deactivatedDevices: 0,
    };

    summary.recoveredStuck = await recoverStuckProcessingLogs(nowMs);

    const scheduledSnap = await db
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
      let claimedAttemptCount =
        typeof rawData.attemptCount === 'number' && Number.isFinite(rawData.attemptCount)
          ? rawData.attemptCount + 1
          : 1;

      try {
        if (quietNow && rawData.urgent !== true) {
          const deferred = await db.runTransaction(async (tx) => {
            const freshSnap = await tx.get(logRef);
            if (!freshSnap.exists || freshSnap.data()?.deliveryState !== 'scheduled') return false;
            tx.update(logRef, {
              scheduledForMs: nextMorningMs,
              scheduledFor: AdminTimestamp.fromMillis(nextMorningMs),
              deferredCount: FieldValue.increment(1),
              lastDeferredReason: 'ISTANBUL_QUIET_HOURS',
              updatedAt: FieldValue.serverTimestamp(),
            });
            return true;
          });
          if (deferred) summary.deferredQuietHours += 1;
          continue;
        }

        const claimResult = await db.runTransaction(async (tx) => {
          const freshSnap = await tx.get(logRef);
          if (!freshSnap.exists) return null;
          const freshData = freshSnap.data() ?? {};
          const freshSchedMs = toMsSafe(freshData.scheduledForMs) || toMsSafe(freshData.scheduledFor);
          if (freshData.deliveryState !== 'scheduled' || freshSchedMs > nowMs) {
            return null;
          }
          const nextAttempt =
            typeof freshData.attemptCount === 'number' && Number.isFinite(freshData.attemptCount)
              ? freshData.attemptCount + 1
              : 1;
          tx.update(logRef, {
            deliveryState: 'processing' satisfies NotificationDeliveryState,
            claimedAt: FieldValue.serverTimestamp(),
            attemptCount: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          });
          return { data: freshData, nextAttempt };
        });

        if (!claimResult) continue;
        const logData = claimResult.data;
        claimedAttemptCount = claimResult.nextAttempt;

        const targetUserId = typeof logData.targetUserId === 'string' ? logData.targetUserId.trim() : '';
        if (!targetUserId) {
          await logRef.update({
            deliveryState: 'cancelled' satisfies NotificationDeliveryState,
            failureReason: 'TARGET_USER_MISSING',
            updatedAt: FieldValue.serverTimestamp(),
          });
          summary.cancelledInactive += 1;
          continue;
        }

        const targetUserSnap = await db.collection('users').doc(targetUserId).get();
        const targetUserData = targetUserSnap.exists ? targetUserSnap.data() : undefined;
        if (!targetUserSnap.exists || !isUserActive(targetUserData)) {
          await logRef.update({
            deliveryState: 'cancelled' satisfies NotificationDeliveryState,
            failureReason: 'TARGET_USER_INACTIVE',
            updatedAt: FieldValue.serverTimestamp(),
          });
          summary.cancelledInactive += 1;
          continue;
        }

        const notifPrefs = (targetUserData?.notificationPreferences ?? {}) as Record<string, unknown>;
        const canSendPush = notifPrefs.pushEnabled !== false;

        const title = typeof logData.title === 'string' ? logData.title : 'Bildirim';
        const body = typeof logData.body === 'string' ? logData.body : '';
        const category =
          typeof logData.category === 'string' && ALLOWED_CATEGORIES.has(logData.category as NotificationCategory)
            ? (logData.category as NotificationCategory)
            : 'reminder';
        const urgent = logData.urgent === true;
        let safeActionUrl: string | null = null;
        try {
          safeActionUrl = sanitizeSafeInternalActionUrl(logData.actionUrl);
        } catch {
          safeActionUrl = null;
        }

        const notificationId = `notif_log_${docSnap.id}`;
        await db.collection(NOTIFICATIONS_COLLECTION).doc(notificationId).set(
          {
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
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            expiresAt: buildTtlTimestamp(90),
          },
          { merge: true }
        );

        let pushAttemptedCount = 0;
        let pushSuccessCount = 0;
        let pushFailureCount = 0;
        let deactivatedDeviceCount = 0;

        if (canSendPush) {
          const devicesSnap = await db
            .collection(USER_DEVICES_COLLECTION)
            .where('userId', '==', targetUserId)
            .limit(25)
            .get();

          const activeDevices = devicesSnap.docs
            .map((d) => {
              const dev = d.data();
              const rawToken =
                typeof dev.fcmToken === 'string'
                  ? dev.fcmToken
                  : (typeof dev.token === 'string' ? dev.token : '');
              return { ref: d.ref, isActive: dev.isActive === true, token: rawToken.trim() };
            })
            .filter(
              (entry) =>
                entry.isActive &&
                entry.token.length >= 20 &&
                !entry.token.startsWith(TURNSTILE_CARD_PREFIX)
            );

          if (activeDevices.length > 0) {
            pushAttemptedCount = activeDevices.length;
            const multicastResponse = await getMessaging(adminApp).sendEachForMulticast({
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

            const staleRefs: Array<{ ref: FirebaseFirestore.DocumentReference; reason: string }> = [];
            multicastResponse.responses.forEach((resp, idx) => {
              const errCode = resp.error?.code;
              if (!resp.success && errCode && STALE_FCM_ERROR_CODES.has(errCode)) {
                const targetDevice = activeDevices[idx];
                if (targetDevice) staleRefs.push({ ref: targetDevice.ref, reason: errCode });
              }
            });

            if (staleRefs.length > 0) {
              const staleBatch = db.batch();
              for (const item of staleRefs) {
                staleBatch.update(item.ref, {
                  isActive: false,
                  deactivatedReason: item.reason,
                  deactivatedAt: FieldValue.serverTimestamp(),
                  updatedAt: FieldValue.serverTimestamp(),
                });
              }
              await staleBatch.commit();
              deactivatedDeviceCount = staleRefs.length;
              summary.deactivatedDevices += staleRefs.length;
            }
          }
        }

        await logRef.update({
          deliveryState: 'sent' satisfies NotificationDeliveryState,
          sentAt: FieldValue.serverTimestamp(),
          inAppNotificationId: notificationId,
          pushAttemptedCount,
          pushSuccessCount,
          pushFailureCount,
          deactivatedDeviceCount,
          lastErrorMessage: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
        summary.sent += 1;
      } catch (err) {
        const sanitizedError = sanitizeOptionalText(
          err instanceof Error ? err.message : String(err),
          400
        ) ?? 'UNKNOWN_DELIVERY_ERROR';

        try {
          if (claimedAttemptCount >= MAX_DELIVERY_ATTEMPTS) {
            await logRef.update({
              deliveryState: 'failed' satisfies NotificationDeliveryState,
              failedAt: FieldValue.serverTimestamp(),
              lastErrorMessage: sanitizedError,
              updatedAt: FieldValue.serverTimestamp(),
            });
            summary.failed += 1;
          } else {
            const retryAtMs = nowMs + 10 * 60_000;
            await logRef.update({
              deliveryState: 'scheduled' satisfies NotificationDeliveryState,
              scheduledForMs: retryAtMs,
              scheduledFor: AdminTimestamp.fromMillis(retryAtMs),
              lastErrorMessage: sanitizedError,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        } catch (recoveryErr) {
          console.error('processDelayedNotificationsCron recovery error:', docSnap.id, recoveryErr);
        }
      }
    }

    console.info('processDelayedNotificationsCron summary:', JSON.stringify(summary));
  }
);
