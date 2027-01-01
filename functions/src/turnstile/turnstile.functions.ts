// FILE: functions/src/turnstile/turnstile.functions.ts
import type { Firestore, Timestamp as FirestoreTimestampType } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { isHqOrSuperAdminActor } from '../auth/staff-permissions.js';
import { db, Timestamp } from '../infra/firebase-admin.js';
import { assertValidSegment, buildTtlTimestamp } from '../utils/link-guards.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

const ANTI_PASSBACK_MS = 20_000;
const INSIDE_WINDOW_MS = 14 * 60 * 60 * 1000;
const CARD_UID_RE = /^[A-Z0-9:-]{4,64}$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const ALLOWED_TURNSTILE_ROLES = [
  'turnstile_desk',
  'institution_admin',
  'library_admin',
] as const;

export type TurnstilePassOutcome = 'granted' | 'denied' | 'debounce';
export type TurnstileDirectionOption = 'auto' | 'in' | 'out';
export type TurnstileAccessMethodInput = 'qr' | 'card' | 'manual';
export type TurnstileEntryCategoryValue =
  | 'institution_attendance'
  | 'library_seat_checkin'
  | 'event_ticket_checkin'
  | 'visitor_pass';

export interface VerifiedTurnstileOperator {
  orgId: string;
  orgData: Record<string, unknown>;
  isAdminBypass: boolean;
}

function requireAuthUid(auth?: { uid?: string } | null): string {
  const uid = auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Bu işlem için oturum açmanız gerekir.');
  }
  return uid;
}

function getTodayIsoInIstanbul(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getCurrentTimeHHMMInIstanbul(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Istanbul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

function normalizeCardUid(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9:-]/g, '');
  if (!CARD_UID_RE.test(cleaned)) {
    throw new HttpsError(
      'invalid-argument',
      'Geçersiz kart UID formatı (en az 4 alfanümerik karakter gerekir).'
    );
  }
  return cleaned;
}

function sanitizeCardDocId(normalizedUid: string): string {
  return `card_${normalizedUid.replace(/[^A-Z0-9_-]/g, '_')}`;
}

function extractMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
    if (typeof obj._seconds === 'number') return obj._seconds * 1000;
  }
  return 0;
}

function normalizeAccessMethod(raw: unknown): TurnstileAccessMethodInput {
  if (raw === 'qr' || raw === 'card' || raw === 'manual') return raw;
  if (raw === 'rfid' || raw === 'nfc') return 'card';
  return 'manual';
}

function formatUserDisplayName(data: Record<string, unknown> | undefined, fallback: string): string {
  if (!data) return fallback;
  const full = `${typeof data.firstName === 'string' ? data.firstName : ''} ${
    typeof data.lastName === 'string' ? data.lastName : ''
  }`.trim();
  return full || (typeof data.email === 'string' ? data.email : fallback);
}

/**
 * Ortak Yetki & Kiracı Muhafızı:
 * `super_admin` / `hq_admin` bypass veya `memberships/{orgId}_{actorUid}` üzerinde
 * aktif `turnstile_desk` / `institution_admin` / `library_admin` rolü ya da `turnstile.scan` izni gerektirir.
 */
export async function assertTurnstileOperator(
  firestoreDb: Firestore,
  actorUid: string,
  actorClaims: Record<string, unknown> | undefined,
  orgId: string
): Promise<VerifiedTurnstileOperator> {
  const cleanOrgId = assertValidSegment(orgId, 'orgId');
  const claims = actorClaims ?? {};

  const orgRef = firestoreDb.collection('organizations').doc(cleanOrgId);
  const membershipRef = firestoreDb
    .collection('memberships')
    .doc(`${cleanOrgId}_${actorUid}`);

  const [orgSnap, membershipSnap] = await Promise.all([orgRef.get(), membershipRef.get()]);

  if (!orgSnap.exists) {
    throw new HttpsError('not-found', 'Seçili kurum veya kütüphane bulunamadı.');
  }
  const orgData = orgSnap.data() ?? {};
  if (orgData.isDeleted === true) {
    throw new HttpsError('not-found', 'Kurum kaydı silinmiş.');
  }
  if (orgData.status !== 'active' && orgData.status !== 'trial') {
    throw new HttpsError(
      'failed-precondition',
      'ORG_SUSPENDED: Kurum hesabı şu anda askıda veya aktif değil.'
    );
  }

  const actorAdmin = await isHqOrSuperAdminActor(firestoreDb, actorUid, claims);
  if (actorAdmin.isSuperAdmin || actorAdmin.isHqAdmin) {
    return { orgId: cleanOrgId, orgData, isAdminBypass: true };
  }

  if (!membershipSnap.exists) {
    throw new HttpsError(
      'permission-denied',
      'TURNSTILE_OPERATOR_REQUIRED: Bu kurumda aktif danışma/turnike üyeliğiniz bulunmuyor.'
    );
  }

  const mem = membershipSnap.data() ?? {};
  const primaryRole = typeof mem.roleId === 'string' ? mem.roleId : '';
  const secondaryRoles = Array.isArray(mem.secondaryRoleIds)
    ? mem.secondaryRoleIds.filter((r): r is string => typeof r === 'string')
    : [];
  const overrides = (mem.permissionOverrides ?? {}) as {
    grant?: unknown[];
    revoke?: unknown[];
  };
  const granted = Array.isArray(overrides.grant)
    ? overrides.grant.filter((g): g is string => typeof g === 'string')
    : [];
  const revoked = Array.isArray(overrides.revoke)
    ? overrides.revoke.filter((r): r is string => typeof r === 'string')
    : [];

  const hasAllowedRole =
    ALLOWED_TURNSTILE_ROLES.includes(
      primaryRole as (typeof ALLOWED_TURNSTILE_ROLES)[number]
    ) ||
    secondaryRoles.some((r) =>
      ALLOWED_TURNSTILE_ROLES.includes(r as (typeof ALLOWED_TURNSTILE_ROLES)[number])
    );
  const hasExplicitGrant =
    granted.includes('turnstile.scan') || granted.includes('turnstile.*');
  const isRevoked =
    revoked.includes('turnstile.scan') && !granted.includes('turnstile.*');

  if (
    mem.isDeleted === true ||
    mem.status !== 'active' ||
    isRevoked ||
    (!hasAllowedRole && !hasExplicitGrant)
  ) {
    throw new HttpsError(
      'permission-denied',
      'TURNSTILE_OPERATOR_REQUIRED: Turnike okutma işlemi için Danışma veya Kurum/Kütüphane Yöneticisi yetkisi gerekir.'
    );
  }

  return { orgId: cleanOrgId, orgData, isAdminBypass: false };
}

async function recordDeniedAuditLog(params: {
  orgId: string;
  actorUid: string;
  reasonCode: string;
  accessMethod: TurnstileAccessMethodInput;
  gateId: string;
  rawCode: string;
}): Promise<void> {
  const now = Timestamp.now();
  const auditRef = db.collection('audit_logs').doc();
  const masked =
    params.rawCode.length > 16
      ? `${params.rawCode.slice(0, 8)}...${params.rawCode.slice(-4)}`
      : params.rawCode || null;

  await auditRef.set({
    id: auditRef.id,
    orgId: params.orgId,
    performedBy: params.actorUid,
    actionType: 'turnstile_denied',
    targetCollection: 'turnstile_logs',
    targetDocId: `${params.orgId}_${Date.now()}`,
    changesDiff: {
      status: { from: null, to: 'denied' },
      reasonCode: { from: null, to: params.reasonCode },
      accessMethod: { from: null, to: params.accessMethod },
      gateId: { from: null, to: params.gateId },
      rawCodeMasked: { from: null, to: masked },
    },
    expiresAt: buildTtlTimestamp(365),
    createdAt: now,
  });
}

async function notifyVerifiedParentsForTurnstile(params: {
  studentUserId: string;
  studentName: string;
  orgId: string;
  orgName: string;
  direction: 'in' | 'out';
  entryCategory: TurnstileEntryCategoryValue;
  isLate: boolean;
  now: FirestoreTimestampType;
}): Promise<boolean> {
  const familySnap = await db
    .collection('family_links')
    .where('studentUserId', '==', params.studentUserId)
    .where('status', '==', 'active')
    .where('isDeleted', '==', false)
    .limit(10)
    .get();

  if (familySnap.empty) return false;

  const parentIds: string[] = [];
  for (const docSnap of familySnap.docs) {
    const d = docSnap.data();
    const consent = (d.kvkkConsent ?? {}) as { accepted?: unknown };
    const perms = (d.permissions ?? {}) as { canViewTurnstileLogs?: unknown };
    if (
      consent.accepted === true &&
      perms.canViewTurnstileLogs !== false &&
      typeof d.parentUserId === 'string' &&
      d.parentUserId.trim()
    ) {
      parentIds.push(d.parentUserId.trim());
    }
  }

  if (parentIds.length === 0) return false;

  const timeLabel = getCurrentTimeHHMMInIstanbul();
  const categoryLabel =
    params.entryCategory === 'library_seat_checkin'
      ? 'Kütüphane Masa'
      : params.entryCategory === 'event_ticket_checkin'
        ? 'Etkinlik'
        : 'Kurum Yoklama';
  const dirLabel = params.direction === 'in' ? 'Giriş Yaptı' : 'Çıkış Yaptı';
  const lateNote = params.isLate ? ' (Geç Giriş)' : '';

  const batch = db.batch();
  for (const parentUid of parentIds) {
    const notifRef = db.collection('notifications').doc();
    batch.set(notifRef, {
      id: notifRef.id,
      userId: parentUid,
      orgId: params.orgId,
      notifType: 'turnstile_pass',
      title: `${params.studentName} — ${params.orgName} ${dirLabel}`,
      message: `${timeLabel} itibarıyla ${categoryLabel} kapısından ${dirLabel.toLowerCase()}${lateNote}.`,
      actionLink: '/veli/devam-turnike',
      isRead: false,
      expiresAt: buildTtlTimestamp(90),
      createdAt: params.now,
    });
  }
  await batch.commit();
  return true;
}

export interface RecordTurnstilePassInput {
  orgId: string;
  scanCode?: string | null;
  accessMethod?: TurnstileAccessMethodInput | 'rfid' | 'nfc';
  direction?: TurnstileDirectionOption;
  gateId?: string | null;
  visitorName?: string | null;
  lateThresholdHHMM?: string | null;
}

export interface RecordTurnstilePassResult {
  result: TurnstilePassOutcome;
  reasonCode: string;
  message: string;
  logId: string | null;
  orgId: string;
  entryCategory: TurnstileEntryCategoryValue | null;
  direction: 'in' | 'out' | null;
  accessMethod: TurnstileAccessMethodInput;
  userId: string | null;
  displayName: string;
  avatarUrl: string | null;
  isLate: boolean;
  parentNotified: boolean;
  referenceId: string | null;
  detailLabel: string | null;
  occurredAtMs: number;
}

/**
 * Evrensel Turnike Geçiş Motoru:
 * - `EVT-...`: Etkinlik bileti doğrulama + `event_registrations` (`attended`)
 * - `RES-...`: Kütüphane masa rezervasyonu doğrulama + `library_reservations` & `library_seats` senkronizasyonu
 * - `visitorName` / `VIS-...`: Ziyaretçi giriş-çıkış kaydı
 * - `FOC-...` / E-posta / Kayıtlı RFID-NFC Kart UID (`user_devices/card_...`): Üye yoklama / rezervasyon geçişi
 * - 20 saniye Anti-Passback koruması (`DUPLICATE_SCAN_DEBOUNCE`)
 * - KVKK onaylı velilere otomatik `notifications` bildirimi
 */
export const recordTurnstilePass = onCall(
  FUNCTION_OPTIONS,
  async (request): Promise<RecordTurnstilePassResult> => {
    const actorUid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {}) as Record<string, unknown>;
    const raw = (request.data ?? {}) as Record<string, unknown>;

    const { orgId, orgData } = await assertTurnstileOperator(
      db,
      actorUid,
      claims,
      typeof raw.orgId === 'string' ? raw.orgId : ''
    );

    const orgName = typeof orgData.name === 'string' ? orgData.name : 'Kurum';
    const accessMethod = normalizeAccessMethod(raw.accessMethod);
    const gateId =
      typeof raw.gateId === 'string' && raw.gateId.trim()
        ? raw.gateId.trim().slice(0, 64)
        : 'Ana Turnike';
    const requestedDirection: TurnstileDirectionOption =
      raw.direction === 'in' || raw.direction === 'out' ? raw.direction : 'auto';
    const rawScanCode =
      typeof raw.scanCode === 'string' ? raw.scanCode.trim().slice(0, 128) : '';
    const rawVisitorName =
      typeof raw.visitorName === 'string' ? raw.visitorName.trim().slice(0, 120) : '';
    const lateThreshold =
      typeof raw.lateThresholdHHMM === 'string' &&
      TIME_HHMM_RE.test(raw.lateThresholdHHMM.trim())
        ? raw.lateThresholdHHMM.trim()
        : '09:15';

    const now = Timestamp.now();
    const nowMs = now.toMillis();
    const todayIso = getTodayIsoInIstanbul();
    const nowHHMM = getCurrentTimeHHMMInIstanbul();

    if (!rawScanCode && !rawVisitorName) {
      throw new HttpsError(
        'invalid-argument',
        'Lütfen bir QR kod, kart UID, üye kodu veya ziyaretçi adı giriniz.'
      );
    }

    // Kurumun son 30 geçiş logunu tek sorguda çek (Anti-Passback + Auto Yön Tayini)
    const recentLogsSnap = await db
      .collection('turnstile_logs')
      .where('orgId', '==', orgId)
      .orderBy('occurredAt', 'desc')
      .limit(40)
      .get();

    const recentLogs: Array<Record<string, unknown> & { id: string }> =
      recentLogsSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Record<string, unknown>),
      }));

    // 1) ZİYARETÇİ PASS
    if (rawVisitorName && !rawScanCode) {
      const normalizedVisitor = rawVisitorName.toLowerCase();
      const matchingVisitorLogs = recentLogs.filter(
        (item) =>
          item.entryCategory === 'visitor_pass' &&
          typeof item.visitorName === 'string' &&
          item.visitorName.trim().toLowerCase() === normalizedVisitor
      );
      const lastVisitorLog = matchingVisitorLogs[0] ?? null;
      const lastMs = extractMs(lastVisitorLog?.occurredAt);
      if (lastVisitorLog && nowMs - lastMs < ANTI_PASSBACK_MS) {
        return {
          result: 'debounce',
          reasonCode: 'DUPLICATE_SCAN_DEBOUNCE',
          message: 'Aynı ziyaretçi için 20 saniye içinde mükerrer kayıt engellendi.',
          logId: null,
          orgId,
          entryCategory: 'visitor_pass',
          direction: null,
          accessMethod,
          userId: null,
          displayName: rawVisitorName,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: null,
          detailLabel: gateId,
          occurredAtMs: nowMs,
        };
      }

      const direction: 'in' | 'out' =
        requestedDirection !== 'auto'
          ? requestedDirection
          : lastVisitorLog?.direction === 'in'
            ? 'out'
            : 'in';

      const logRef = db.collection('turnstile_logs').doc();
      const auditRef = db.collection('audit_logs').doc();
      const batch = db.batch();

      batch.set(logRef, {
        id: logRef.id,
        orgId,
        branchId: null,
        gateId,
        entryCategory: 'visitor_pass',
        referenceType: 'none',
        referenceId: null,
        qrTokenUsed: null,
        userId: null,
        visitorName: rawVisitorName,
        direction,
        accessMethod: 'manual',
        scannedByUserId: actorUid,
        isLate: false,
        parentNotified: false,
        occurredAt: now,
        expiresAt: buildTtlTimestamp(180),
      });

      batch.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: actorUid,
        actionType: 'create',
        targetCollection: 'turnstile_logs',
        targetDocId: logRef.id,
        changesDiff: {
          entryCategory: { from: null, to: 'visitor_pass' },
          direction: { from: null, to: direction },
          visitorName: { from: null, to: rawVisitorName },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      await batch.commit();

      return {
        result: 'granted',
        reasonCode: 'VISITOR_PASS_RECORDED',
        message: `${rawVisitorName} için ziyaretçi ${direction === 'in' ? 'girişi' : 'çıkışı'} kaydedildi.`,
        logId: logRef.id,
        orgId,
        entryCategory: 'visitor_pass',
        direction,
        accessMethod: 'manual',
        userId: null,
        displayName: rawVisitorName,
        avatarUrl: null,
        isLate: false,
        parentNotified: false,
        referenceId: null,
        detailLabel: 'Ziyaretçi Defteri',
        occurredAtMs: nowMs,
      };
    }

    const actorAdmin = await isHqOrSuperAdminActor(db, actorUid, claims);
    const isAdminActorBypass = actorAdmin.isSuperAdmin || actorAdmin.isHqAdmin;
    const upperCode = rawScanCode.toUpperCase();

    // 2) ETKİNLİK BİLETİ (EVT-...)
    if (upperCode.startsWith('EVT-')) {
      const regSnap = await db
        .collection('event_registrations')
        .where('ticketCode', '==', upperCode)
        .limit(2)
        .get();

      if (regSnap.empty) {
        await recordDeniedAuditLog({
          orgId,
          actorUid,
          reasonCode: 'INVALID_OR_CANCELLED_TICKET',
          accessMethod,
          gateId,
          rawCode: upperCode,
        });
        return {
          result: 'denied',
          reasonCode: 'INVALID_OR_CANCELLED_TICKET',
          message: 'Etkinlik bilet kodu sistemde bulunamadı.',
          logId: null,
          orgId,
          entryCategory: 'event_ticket_checkin',
          direction: null,
          accessMethod,
          userId: null,
          displayName: upperCode,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: null,
          detailLabel: null,
          occurredAtMs: nowMs,
        };
      }

      const regDoc = regSnap.docs[0];
      const regData = regDoc.data();
      const eventId = typeof regData.eventId === 'string' ? regData.eventId : '';
      const eventSnap = eventId
        ? await db.collection('academy_events').doc(eventId).get()
        : null;
      const eventData = eventSnap?.exists ? eventSnap.data() ?? {} : {};
      const eventOrgId =
        typeof regData.orgId === 'string' && regData.orgId
          ? regData.orgId
          : typeof eventData.orgId === 'string'
            ? eventData.orgId
            : null;

      if (eventOrgId && eventOrgId !== orgId && !isAdminActorBypass) {
        await recordDeniedAuditLog({
          orgId,
          actorUid,
          reasonCode: 'NO_ACTIVE_ORG_ACCESS',
          accessMethod,
          gateId,
          rawCode: upperCode,
        });
        return {
          result: 'denied',
          reasonCode: 'NO_ACTIVE_ORG_ACCESS',
          message: 'Bu etkinlik bileti başka bir kuruma aittir.',
          logId: null,
          orgId,
          entryCategory: 'event_ticket_checkin',
          direction: null,
          accessMethod,
          userId: typeof regData.userId === 'string' ? regData.userId : null,
          displayName: upperCode,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: regDoc.id,
          detailLabel: null,
          occurredAtMs: nowMs,
        };
      }

      if (regData.rsvpStatus === 'cancelled' || eventData.status === 'cancelled') {
        await recordDeniedAuditLog({
          orgId,
          actorUid,
          reasonCode: 'INVALID_OR_CANCELLED_TICKET',
          accessMethod,
          gateId,
          rawCode: upperCode,
        });
        return {
          result: 'denied',
          reasonCode: 'INVALID_OR_CANCELLED_TICKET',
          message: 'Etkinlik bileti veya etkinlik iptal edilmiş.',
          logId: null,
          orgId,
          entryCategory: 'event_ticket_checkin',
          direction: null,
          accessMethod,
          userId: typeof regData.userId === 'string' ? regData.userId : null,
          displayName: upperCode,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: regDoc.id,
          detailLabel: typeof eventData.title === 'string' ? eventData.title : null,
          occurredAtMs: nowMs,
        };
      }

      const attendeeUid = typeof regData.userId === 'string' ? regData.userId : '';
      const lastTicketLog =
        recentLogs.find(
          (l) =>
            l.qrTokenUsed === upperCode ||
            (attendeeUid && l.userId === attendeeUid && l.referenceId === regDoc.id)
        ) ?? null;

      if (lastTicketLog && nowMs - extractMs(lastTicketLog.occurredAt) < ANTI_PASSBACK_MS) {
        return {
          result: 'debounce',
          reasonCode: 'DUPLICATE_SCAN_DEBOUNCE',
          message: 'Aynı bilet 20 saniye içinde tekrar okutuldu.',
          logId: null,
          orgId,
          entryCategory: 'event_ticket_checkin',
          direction: null,
          accessMethod,
          userId: attendeeUid || null,
          displayName: upperCode,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: regDoc.id,
          detailLabel: typeof eventData.title === 'string' ? eventData.title : null,
          occurredAtMs: nowMs,
        };
      }

      const direction: 'in' | 'out' =
        requestedDirection !== 'auto'
          ? requestedDirection
          : lastTicketLog?.direction === 'in'
            ? 'out'
            : 'in';

      const userSnap = attendeeUid
        ? await db.collection('users').doc(attendeeUid).get()
        : null;
      const userData = userSnap?.exists ? userSnap.data() : undefined;
      const displayName = formatUserDisplayName(userData, 'Etkinlik Katılımcısı');
      const avatarUrl =
        typeof userData?.avatarUrl === 'string' ? userData.avatarUrl : null;
      const eventTitle =
        typeof eventData.title === 'string' ? eventData.title : 'Etkinlik Girişi';

      const logRef = db.collection('turnstile_logs').doc();
      const auditRef = db.collection('audit_logs').doc();
      const batch = db.batch();

      batch.set(logRef, {
        id: logRef.id,
        orgId,
        branchId: null,
        gateId,
        entryCategory: 'event_ticket_checkin',
        referenceType: 'event_registration',
        referenceId: regDoc.id,
        qrTokenUsed: upperCode,
        userId: attendeeUid || null,
        visitorName: null,
        direction,
        accessMethod,
        scannedByUserId: actorUid,
        isLate: false,
        parentNotified: false,
        occurredAt: now,
        expiresAt: buildTtlTimestamp(180),
      });

      if (direction === 'in' && regData.rsvpStatus !== 'attended') {
        batch.update(regDoc.ref, {
          rsvpStatus: 'attended',
          checkedInAt: now,
        });
      }

      batch.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: actorUid,
        actionType: 'update',
        targetCollection: 'event_registrations',
        targetDocId: regDoc.id,
        changesDiff: {
          rsvpStatus: { from: regData.rsvpStatus ?? 'registered', to: direction === 'in' ? 'attended' : regData.rsvpStatus },
          direction: { from: null, to: direction },
          ticketCode: { from: null, to: upperCode },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      await batch.commit();

      const parentNotified = attendeeUid
        ? await notifyVerifiedParentsForTurnstile({
            studentUserId: attendeeUid,
            studentName: displayName,
            orgId,
            orgName,
            direction,
            entryCategory: 'event_ticket_checkin',
            isLate: false,
            now,
          })
        : false;

      if (parentNotified) {
        await logRef.update({ parentNotified: true });
      }

      return {
        result: 'granted',
        reasonCode: 'EVENT_TICKET_GRANTED',
        message: `${eventTitle} — Bilet doğrulandı (${direction === 'in' ? 'Giriş' : 'Çıkış'}).`,
        logId: logRef.id,
        orgId,
        entryCategory: 'event_ticket_checkin',
        direction,
        accessMethod,
        userId: attendeeUid || null,
        displayName,
        avatarUrl,
        isLate: false,
        parentNotified,
        referenceId: regDoc.id,
        detailLabel: `${eventTitle} · ${upperCode}`,
        occurredAtMs: nowMs,
      };
    }

    // 3) KÜTÜPHANE MASA REZERVASYONU (RES-...)
    if (upperCode.startsWith('RES-')) {
      const resSnap = await db
        .collection('library_reservations')
        .where('qrToken', '==', upperCode)
        .limit(2)
        .get();

      if (resSnap.empty) {
        await recordDeniedAuditLog({
          orgId,
          actorUid,
          reasonCode: 'INVALID_OR_EXPIRED_RESERVATION',
          accessMethod,
          gateId,
          rawCode: upperCode,
        });
        return {
          result: 'denied',
          reasonCode: 'INVALID_OR_EXPIRED_RESERVATION',
          message: 'Masa rezervasyon kodu bulunamadı.',
          logId: null,
          orgId,
          entryCategory: 'library_seat_checkin',
          direction: null,
          accessMethod,
          userId: null,
          displayName: upperCode,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: null,
          detailLabel: null,
          occurredAtMs: nowMs,
        };
      }

      const resDoc = resSnap.docs[0];
      const resData = resDoc.data();

      if (resData.orgId !== orgId && !isAdminActorBypass) {
        await recordDeniedAuditLog({
          orgId,
          actorUid,
          reasonCode: 'NO_ACTIVE_ORG_ACCESS',
          accessMethod,
          gateId,
          rawCode: upperCode,
        });
        return {
          result: 'denied',
          reasonCode: 'NO_ACTIVE_ORG_ACCESS',
          message: 'Bu masa rezervasyonu başka bir kütüphaneye aittir.',
          logId: null,
          orgId,
          entryCategory: 'library_seat_checkin',
          direction: null,
          accessMethod,
          userId: typeof resData.studentId === 'string' ? resData.studentId : null,
          displayName: upperCode,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: resDoc.id,
          detailLabel: null,
          occurredAtMs: nowMs,
        };
      }

      const resStatus = typeof resData.status === 'string' ? resData.status : '';
      const resDate =
        typeof resData.reservationDate === 'string' ? resData.reservationDate : '';
      if (
        (resStatus !== 'confirmed' && resStatus !== 'checked_in') ||
        resDate !== todayIso
      ) {
        await recordDeniedAuditLog({
          orgId,
          actorUid,
          reasonCode: 'INVALID_OR_EXPIRED_RESERVATION',
          accessMethod,
          gateId,
          rawCode: upperCode,
        });
        return {
          result: 'denied',
          reasonCode: 'INVALID_OR_EXPIRED_RESERVATION',
          message:
            resDate !== todayIso
              ? `Rezervasyon bugün (${todayIso}) için geçerli değil (Kayıt tarihi: ${resDate}).`
              : `Rezervasyon durumu giriş için uygun değil (${resStatus}).`,
          logId: null,
          orgId,
          entryCategory: 'library_seat_checkin',
          direction: null,
          accessMethod,
          userId: typeof resData.studentId === 'string' ? resData.studentId : null,
          displayName: upperCode,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: resDoc.id,
          detailLabel: null,
          occurredAtMs: nowMs,
        };
      }

      const studentId =
        typeof resData.studentId === 'string' ? resData.studentId : '';
      const lastResLog =
        recentLogs.find(
          (l) =>
            l.qrTokenUsed === upperCode ||
            (studentId && l.userId === studentId && l.referenceId === resDoc.id)
        ) ?? null;

      if (lastResLog && nowMs - extractMs(lastResLog.occurredAt) < ANTI_PASSBACK_MS) {
        return {
          result: 'debounce',
          reasonCode: 'DUPLICATE_SCAN_DEBOUNCE',
          message: 'Aynı rezervasyon kodu 20 saniye içinde tekrar okutuldu.',
          logId: null,
          orgId,
          entryCategory: 'library_seat_checkin',
          direction: null,
          accessMethod,
          userId: studentId || null,
          displayName: upperCode,
          avatarUrl: null,
          isLate: false,
          parentNotified: false,
          referenceId: resDoc.id,
          detailLabel: null,
          occurredAtMs: nowMs,
        };
      }

      const direction: 'in' | 'out' =
        requestedDirection !== 'auto'
          ? requestedDirection
          : resStatus === 'checked_in'
            ? 'out'
            : 'in';

      const seatId = typeof resData.seatId === 'string' ? resData.seatId : '';
      const [userSnap, seatSnap] = await Promise.all([
        studentId ? db.collection('users').doc(studentId).get() : Promise.resolve(null),
        seatId ? db.collection('library_seats').doc(seatId).get() : Promise.resolve(null),
      ]);
      const userData = userSnap?.exists ? userSnap.data() : undefined;
      const seatData = seatSnap?.exists ? seatSnap.data() : undefined;
      const displayName = formatUserDisplayName(userData, 'Kütüphane Öğrencisi');
      const avatarUrl =
        typeof userData?.avatarUrl === 'string' ? userData.avatarUrl : null;
      const seatCode =
        typeof seatData?.seatCode === 'string' ? seatData.seatCode : seatId || 'Masa';
      const zoneName =
        typeof seatData?.zoneName === 'string' ? seatData.zoneName : '';

      const nextResStatus = direction === 'in' ? 'checked_in' : 'completed';
      const logRef = db.collection('turnstile_logs').doc();
      const auditRef = db.collection('audit_logs').doc();
      const batch = db.batch();

      batch.set(logRef, {
        id: logRef.id,
        orgId,
        branchId:
          typeof seatData?.branchId === 'string' ? seatData.branchId : null,
        gateId,
        entryCategory: 'library_seat_checkin',
        referenceType: 'library_reservation',
        referenceId: resDoc.id,
        qrTokenUsed: upperCode,
        userId: studentId || null,
        visitorName: null,
        direction,
        accessMethod,
        scannedByUserId: actorUid,
        isLate: false,
        parentNotified: false,
        occurredAt: now,
        expiresAt: buildTtlTimestamp(180),
      });

      batch.update(resDoc.ref, {
        status: nextResStatus,
        updatedAt: now,
      });

      if (seatSnap?.exists && seatData?.currentStatus !== 'maintenance') {
        batch.update(seatSnap.ref, {
          currentStatus: direction === 'in' ? 'occupied' : 'available',
          updatedAt: now,
        });
      }

      batch.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: actorUid,
        actionType: 'update',
        targetCollection: 'library_reservations',
        targetDocId: resDoc.id,
        changesDiff: {
          status: { from: resStatus, to: nextResStatus },
          seatCode: { from: null, to: seatCode },
          direction: { from: null, to: direction },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      if (studentId) {
        const studentNotifRef = db.collection('notifications').doc();
        batch.set(studentNotifRef, {
          id: studentNotifRef.id,
          userId: studentId,
          orgId,
          notifType: `library_reservation_${nextResStatus}`,
          title:
            direction === 'in'
              ? `${orgName} — ${seatCode} Girişi Onaylandı`
              : `${orgName} — Masa Seansı Tamamlandı`,
          message:
            direction === 'in'
              ? `${seatCode}${zoneName ? ` (${zoneName})` : ''} için turnike girişiniz alındı (${String(resData.startTime ?? '')}–${String(resData.endTime ?? '')}).`
              : `${seatCode} çalışma seansınız turnike çıkışıyla tamamlandı.`,
          actionLink: '/ogrenci/masa-rezervasyonu',
          isRead: false,
          expiresAt: buildTtlTimestamp(30),
          createdAt: now,
        });
      }

      await batch.commit();

      const parentNotified = studentId
        ? await notifyVerifiedParentsForTurnstile({
            studentUserId: studentId,
            studentName: displayName,
            orgId,
            orgName,
            direction,
            entryCategory: 'library_seat_checkin',
            isLate: false,
            now,
          })
        : false;

      if (parentNotified) {
        await logRef.update({ parentNotified: true });
      }

      return {
        result: 'granted',
        reasonCode: 'LIBRARY_RESERVATION_GRANTED',
        message: `${seatCode}${zoneName ? ` (${zoneName})` : ''} — ${direction === 'in' ? 'Masa Girişi Onaylandı' : 'Seans Çıkışı Tamamlandı'}.`,
        logId: logRef.id,
        orgId,
        entryCategory: 'library_seat_checkin',
        direction,
        accessMethod,
        userId: studentId || null,
        displayName,
        avatarUrl,
        isLate: false,
        parentNotified,
        referenceId: resDoc.id,
        detailLabel: `${seatCode} · ${String(resData.startTime ?? '')}-${String(resData.endTime ?? '')}`,
        occurredAtMs: nowMs,
      };
    }

    // 4) KİŞİSEL KART UID (RFID/NFC), FOC- DAVET KODU, E-POSTA VEYA USER ID
    let targetUserId: string | null = null;
    let userData: Record<string, unknown> | undefined;
    let resolvedViaCard = false;

    if (rawScanCode.includes('@')) {
      const userSnap = await db
        .collection('users')
        .where('email', '==', rawScanCode.toLowerCase())
        .where('isDeleted', '==', false)
        .limit(1)
        .get();
      if (!userSnap.empty) {
        targetUserId = userSnap.docs[0].id;
        userData = userSnap.docs[0].data();
      }
    } else if (upperCode.startsWith('FOC-')) {
      const userSnap = await db
        .collection('users')
        .where('referralCode', '==', upperCode)
        .where('isDeleted', '==', false)
        .limit(1)
        .get();
      if (!userSnap.empty) {
        targetUserId = userSnap.docs[0].id;
        userData = userSnap.docs[0].data();
      }
    } else {
      // Önce RFID/NFC Kart bağını kontrol et (`user_devices/card_<UID>`)
      const cleanedUid = upperCode.replace(/[^A-Z0-9:-]/g, '');
      if (CARD_UID_RE.test(cleanedUid)) {
        const cardDocId = sanitizeCardDocId(cleanedUid);
        const cardSnap = await db.collection('user_devices').doc(cardDocId).get();
        if (cardSnap.exists) {
          const cardData = cardSnap.data() ?? {};
          const fcmToken =
            typeof cardData.fcmToken === 'string' ? cardData.fcmToken : '';
          if (
            cardData.isActive === true &&
            fcmToken.startsWith('turnstile_card:') &&
            typeof cardData.userId === 'string'
          ) {
            targetUserId = cardData.userId;
            resolvedViaCard = true;
            const userSnap = await db.collection('users').doc(targetUserId).get();
            if (userSnap.exists) {
              userData = userSnap.data();
            }
          }
        }
      }

      // Doğrudan UID fallback (manuel ID girilmişse)
      if (!targetUserId && !resolvedViaCard && /^[a-zA-Z0-9_-]{10,128}$/.test(rawScanCode)) {
        const directUserSnap = await db.collection('users').doc(rawScanCode).get();
        if (directUserSnap.exists && directUserSnap.data()?.isDeleted !== true) {
          targetUserId = directUserSnap.id;
          userData = directUserSnap.data();
        }
      }
    }

    if (!targetUserId || !userData || userData.isDeleted === true) {
      await recordDeniedAuditLog({
        orgId,
        actorUid,
        reasonCode: 'UNKNOWN_CARD_OR_CODE',
        accessMethod,
        gateId,
        rawCode: upperCode,
      });
      return {
        result: 'denied',
        reasonCode: 'UNKNOWN_CARD_OR_CODE',
        message: 'Tanımsız kart, kod veya kullanıcı kaydı.',
        logId: null,
        orgId,
        entryCategory: null,
        direction: null,
        accessMethod,
        userId: null,
        displayName: upperCode,
        avatarUrl: null,
        isLate: false,
        parentNotified: false,
        referenceId: null,
        detailLabel: null,
        occurredAtMs: nowMs,
      };
    }

    const displayName = formatUserDisplayName(userData, 'Öğrenci / Üye');
    const avatarUrl =
      typeof userData.avatarUrl === 'string' ? userData.avatarUrl : null;

    // Kurum üyeliği veya aynı gün aktif kütüphane rezervasyonu kontrolü
    const [memSnap, todayLibResSnap] = await Promise.all([
      db.collection('memberships').doc(`${orgId}_${targetUserId}`).get(),
      orgData.orgType === 'library'
        ? db
            .collection('library_reservations')
            .where('orgId', '==', orgId)
            .where('studentId', '==', targetUserId)
            .where('reservationDate', '==', todayIso)
            .where('status', 'in', ['confirmed', 'checked_in'])
            .limit(2)
            .get()
        : Promise.resolve(null),
    ]);

    const hasActiveOrgMembership =
      memSnap.exists &&
      memSnap.data()?.isDeleted !== true &&
      memSnap.data()?.status === 'active';
    const matchingLibRes =
      todayLibResSnap && !todayLibResSnap.empty ? todayLibResSnap.docs[0] : null;

    if (!hasActiveOrgMembership && !matchingLibRes) {
      await recordDeniedAuditLog({
        orgId,
        actorUid,
        reasonCode: 'NO_ACTIVE_ORG_ACCESS',
        accessMethod,
        gateId,
        rawCode: upperCode,
      });
      return {
        result: 'denied',
        reasonCode: 'NO_ACTIVE_ORG_ACCESS',
        message: `${displayName} için bu kurumda aktif üyelik veya bugüne ait masa rezervasyonu yok.`,
        logId: null,
        orgId,
        entryCategory: null,
        direction: null,
        accessMethod,
        userId: targetUserId,
        displayName,
        avatarUrl,
        isLate: false,
        parentNotified: false,
        referenceId: null,
        detailLabel: null,
        occurredAtMs: nowMs,
      };
    }

    // 20 Saniye Anti-Passback Koruması
    const lastUserLog = recentLogs.find((l) => l.userId === targetUserId) ?? null;
    if (lastUserLog && nowMs - extractMs(lastUserLog.occurredAt) < ANTI_PASSBACK_MS) {
      return {
        result: 'debounce',
        reasonCode: 'DUPLICATE_SCAN_DEBOUNCE',
        message: `${displayName} için 20 saniye içinde mükerrer okutma engellendi.`,
        logId: null,
        orgId,
        entryCategory:
          (lastUserLog.entryCategory as TurnstileEntryCategoryValue) ??
          'institution_attendance',
        direction: null,
        accessMethod,
        userId: targetUserId,
        displayName,
        avatarUrl,
        isLate: false,
        parentNotified: false,
        referenceId: null,
        detailLabel: 'Anti-Passback (20 sn)',
        occurredAtMs: nowMs,
      };
    }

    const lastLogMs = extractMs(lastUserLog?.occurredAt);
    const wasInsideRecently =
      lastUserLog !== null &&
      lastUserLog.direction === 'in' &&
      nowMs - lastLogMs <= INSIDE_WINDOW_MS;

    const direction: 'in' | 'out' =
      requestedDirection !== 'auto'
        ? requestedDirection
        : wasInsideRecently
          ? 'out'
          : 'in';

    const entryCategory: TurnstileEntryCategoryValue = matchingLibRes
      ? 'library_seat_checkin'
      : 'institution_attendance';
    const referenceType = matchingLibRes ? 'library_reservation' : 'membership';
    const referenceId = matchingLibRes ? matchingLibRes.id : `${orgId}_${targetUserId}`;
    const isLate =
      entryCategory === 'institution_attendance' &&
      direction === 'in' &&
      nowHHMM > lateThreshold;

    const branchId =
      typeof memSnap.data()?.branchId === 'string'
        ? (memSnap.data()?.branchId as string)
        : null;

    const logRef = db.collection('turnstile_logs').doc();
    const auditRef = db.collection('audit_logs').doc();
    const batch = db.batch();

    batch.set(logRef, {
      id: logRef.id,
      orgId,
      branchId,
      gateId,
      entryCategory,
      referenceType,
      referenceId,
      qrTokenUsed: upperCode,
      userId: targetUserId,
      visitorName: null,
      direction,
      accessMethod: resolvedViaCard ? 'card' : accessMethod,
      scannedByUserId: actorUid,
      isLate,
      parentNotified: false,
      occurredAt: now,
      expiresAt: buildTtlTimestamp(180),
    });

    let detailLabel =
      entryCategory === 'institution_attendance'
        ? isLate
          ? `Kurum Yoklaması (Geç Giriş · ${nowHHMM})`
          : `Kurum Yoklaması (${nowHHMM})`
        : 'Kütüphane Rezervasyon Geçişi';

    if (matchingLibRes) {
      const libData = matchingLibRes.data();
      const seatId = typeof libData.seatId === 'string' ? libData.seatId : '';
      const nextLibStatus = direction === 'in' ? 'checked_in' : 'completed';
      batch.update(matchingLibRes.ref, {
        status: nextLibStatus,
        updatedAt: now,
      });
      if (seatId) {
        const seatSnap = await db.collection('library_seats').doc(seatId).get();
        if (seatSnap.exists && seatSnap.data()?.currentStatus !== 'maintenance') {
          batch.update(seatSnap.ref, {
            currentStatus: direction === 'in' ? 'occupied' : 'available',
            updatedAt: now,
          });
          detailLabel = `Masa ${String(seatSnap.data()?.seatCode ?? seatId)} · ${String(libData.startTime ?? '')}-${String(libData.endTime ?? '')}`;
        }
      }
    }

    batch.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: actorUid,
      actionType: 'create',
      targetCollection: 'turnstile_logs',
      targetDocId: logRef.id,
      changesDiff: {
        userId: { from: null, to: targetUserId },
        direction: { from: null, to: direction },
        entryCategory: { from: null, to: entryCategory },
        accessMethod: { from: null, to: resolvedViaCard ? 'card' : accessMethod },
        isLate: { from: null, to: isLate },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: now,
    });

    await batch.commit();

    const parentNotified = await notifyVerifiedParentsForTurnstile({
      studentUserId: targetUserId,
      studentName: displayName,
      orgId,
      orgName,
      direction,
      entryCategory,
      isLate,
      now,
    });

    if (parentNotified) {
      await logRef.update({ parentNotified: true });
    }

    return {
      result: 'granted',
      reasonCode: 'ACCESS_GRANTED',
      message: `${displayName} — ${direction === 'in' ? 'Giriş Onaylandı' : 'Çıkış Kaydedildi'}${isLate ? ' (Geç Giriş)' : ''}.`,
      logId: logRef.id,
      orgId,
      entryCategory,
      direction,
      accessMethod: resolvedViaCard ? 'card' : accessMethod,
      userId: targetUserId,
      displayName,
      avatarUrl,
      isLate,
      parentNotified,
      referenceId,
      detailLabel,
      occurredAtMs: nowMs,
    };
  }
);

export interface BindAccessCardInput {
  orgId: string;
  targetUserId: string;
  cardUid: string;
  cardType: 'rfid' | 'nfc';
  cardLabel?: string | null;
}

export interface BindAccessCardResult {
  cardDocId: string;
  cardUid: string;
  targetUserId: string;
  cardType: 'rfid' | 'nfc';
  deviceName: string;
}

/**
 * RFID / NFC Kart Tanımlama (`user_devices/card_<UID>`):
 * - Aynı kart UID başka bir kullanıcıda aktifse `CARD_UID_ALREADY_ASSIGNED` hatası fırlatır.
 * - `veritabani_2.json` / `veritabani.sql` locked `user_devices` şemasına %100 sadıktır.
 */
export const bindAccessCardToUser = onCall(
  FUNCTION_OPTIONS,
  async (request): Promise<BindAccessCardResult> => {
    const actorUid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {}) as Record<string, unknown>;
    const raw = (request.data ?? {}) as Record<string, unknown>;

    const { orgId } = await assertTurnstileOperator(
      db,
      actorUid,
      claims,
      typeof raw.orgId === 'string' ? raw.orgId : ''
    );
    const targetUserId = assertValidSegment(raw.targetUserId, 'targetUserId');
    const cardUid = normalizeCardUid(
      typeof raw.cardUid === 'string' ? raw.cardUid : ''
    );
    const cardType: 'rfid' | 'nfc' = raw.cardType === 'nfc' ? 'nfc' : 'rfid';
    const cardLabel =
      typeof raw.cardLabel === 'string' && raw.cardLabel.trim()
        ? raw.cardLabel.trim().slice(0, 64)
        : 'Kampüs Kartı';

    const cardDocId = sanitizeCardDocId(cardUid);
    const deviceName = `${cardType.toUpperCase()} Kart · ${cardLabel}`.slice(0, 120);
    const tokenValue = `turnstile_card:${orgId}:${cardType}:${cardUid}`;

    const userRef = db.collection('users').doc(targetUserId);
    const memRef = db.collection('memberships').doc(`${orgId}_${targetUserId}`);
    const cardRef = db.collection('user_devices').doc(cardDocId);

    return db.runTransaction(async (tx) => {
      const [userSnap, memSnap, cardSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(memRef),
        tx.get(cardRef),
      ]);

      if (!userSnap.exists || userSnap.data()?.isDeleted === true) {
        throw new HttpsError('not-found', 'Hedef kullanıcı hesabı bulunamadı.');
      }
      if (
        !memSnap.exists ||
        memSnap.data()?.isDeleted === true ||
        memSnap.data()?.status !== 'active'
      ) {
        throw new HttpsError(
          'failed-precondition',
          'NO_ACTIVE_ORG_ACCESS: Kart tanımlamak için kullanıcının bu kurumda aktif üyeliği olmalıdır.'
        );
      }

      if (cardSnap.exists) {
        const existing = cardSnap.data() ?? {};
        if (existing.isActive === true && existing.userId !== targetUserId) {
          throw new HttpsError(
            'already-exists',
            'CARD_UID_ALREADY_ASSIGNED: Bu kart UID başka bir öğrenciye/üyeye aktif olarak tanımlıdır.'
          );
        }
      }

      const now = Timestamp.now();
      tx.set(cardRef, {
        id: cardDocId,
        userId: targetUserId,
        fcmToken: tokenValue,
        platform: null,
        deviceName,
        isActive: true,
        updatedAt: now,
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: actorUid,
        actionType: cardSnap.exists ? 'update' : 'create',
        targetCollection: 'user_devices',
        targetDocId: cardDocId,
        changesDiff: {
          userId: {
            from: cardSnap.exists ? (cardSnap.data()?.userId ?? null) : null,
            to: targetUserId,
          },
          isActive: {
            from: cardSnap.exists ? (cardSnap.data()?.isActive ?? null) : null,
            to: true,
          },
          cardType: { from: null, to: cardType },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      return {
        cardDocId,
        cardUid,
        targetUserId,
        cardType,
        deviceName,
      };
    });
  }
);

export interface RevokeAccessCardInput {
  orgId: string;
  cardDocId: string;
  reason?: string | null;
}

export interface RevokeAccessCardResult {
  cardDocId: string;
  isActive: false;
}

/**
 * Kayıp/Çalıntı Kart İptali (Soft Disable — deleteDoc yasak).
 */
export const revokeAccessCard = onCall(
  FUNCTION_OPTIONS,
  async (request): Promise<RevokeAccessCardResult> => {
    const actorUid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {}) as Record<string, unknown>;
    const raw = (request.data ?? {}) as Record<string, unknown>;

    const { orgId, isAdminBypass } = await assertTurnstileOperator(
      db,
      actorUid,
      claims,
      typeof raw.orgId === 'string' ? raw.orgId : ''
    );
    const cardDocId = assertValidSegment(raw.cardDocId, 'cardDocId');
    const reason =
      typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 200) : '';

    const cardRef = db.collection('user_devices').doc(cardDocId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(cardRef);
      if (!snap.exists) {
        throw new HttpsError('not-found', 'Kart kaydı bulunamadı.');
      }
      const data = snap.data() ?? {};
      const token = typeof data.fcmToken === 'string' ? data.fcmToken : '';
      if (!token.startsWith('turnstile_card:')) {
        throw new HttpsError(
          'failed-precondition',
          'Bu cihaz kaydı bir turnike kartı değildir.'
        );
      }
      const tokenOrgId = token.split(':')[1] ?? '';
      if (!isAdminBypass && tokenOrgId !== orgId) {
        throw new HttpsError(
          'permission-denied',
          'Başka bir kuruma ait turnike kartını iptal edemezsiniz.'
        );
      }

      const now = Timestamp.now();
      tx.update(cardRef, {
        isActive: false,
        updatedAt: now,
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: actorUid,
        actionType: 'soft_delete',
        targetCollection: 'user_devices',
        targetDocId: cardDocId,
        changesDiff: {
          isActive: { from: data.isActive ?? true, to: false },
          reason: { from: null, to: reason || 'Kayıp / İptal' },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      return {
        cardDocId,
        isActive: false,
      };
    });
  }
);

export interface ManualBulkCheckoutInput {
  orgId: string;
  userIds?: string[];
  gateId?: string | null;
  note?: string | null;
}

export interface ManualBulkCheckoutResult {
  checkedOutCount: number;
  closedReservationsCount: number;
  parentNotifiedCount: number;
}

/**
 * Tekli veya Gün Sonu Toplu Çıkış Motoru:
 * Şu an içeride görünen (son geçişi `in` olan) üyeler için `out` turnike kaydı üretir,
 * açık `checked_in` kütüphane rezervasyonlarını `completed` yapar ve velilere çıkış bildirimi gönderir.
 */
export const manualBulkCheckoutOpenEntries = onCall(
  FUNCTION_OPTIONS,
  async (request): Promise<ManualBulkCheckoutResult> => {
    const actorUid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {}) as Record<string, unknown>;
    const raw = (request.data ?? {}) as Record<string, unknown>;

    const { orgId, orgData } = await assertTurnstileOperator(
      db,
      actorUid,
      claims,
      typeof raw.orgId === 'string' ? raw.orgId : ''
    );

    const orgName = typeof orgData.name === 'string' ? orgData.name : 'Kurum';
    const gateId =
      typeof raw.gateId === 'string' && raw.gateId.trim()
        ? raw.gateId.trim().slice(0, 64)
        : 'Danışma Çıkışı';
    const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 200) : '';
    const requestedIds = Array.isArray(raw.userIds)
      ? raw.userIds
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim())
      : null;

    const now = Timestamp.now();
    const nowMs = now.toMillis();
    const todayIso = getTodayIsoInIstanbul();

    const logsSnap = await db
      .collection('turnstile_logs')
      .where('orgId', '==', orgId)
      .orderBy('occurredAt', 'desc')
      .limit(400)
      .get();

    const latestByUser = new Map<string, Record<string, unknown>>();
    for (const docSnap of logsSnap.docs) {
      const d = docSnap.data() as Record<string, unknown>;
      const uid = typeof d.userId === 'string' ? d.userId : '';
      if (!uid || latestByUser.has(uid)) continue;
      latestByUser.set(uid, d);
    }

    const insideTargets: Array<{ userId: string; lastLog: Record<string, unknown> }> = [];
    for (const [uid, lastLog] of latestByUser.entries()) {
      if (requestedIds && requestedIds.length > 0 && !requestedIds.includes(uid)) {
        continue;
      }
      const atMs = extractMs(lastLog.occurredAt);
      if (lastLog.direction === 'in' && nowMs - atMs <= INSIDE_WINDOW_MS) {
        insideTargets.push({ userId: uid, lastLog });
      }
    }

    if (insideTargets.length === 0) {
      return {
        checkedOutCount: 0,
        closedReservationsCount: 0,
        parentNotifiedCount: 0,
      };
    }

    // Açık checked_in kütüphane rezervasyonlarını tek sorguda çek
    const openResSnap =
      orgData.orgType === 'library'
        ? await db
            .collection('library_reservations')
            .where('orgId', '==', orgId)
            .where('reservationDate', '==', todayIso)
            .where('status', '==', 'checked_in')
            .limit(200)
            .get()
        : null;

    const openResByStudent = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    if (openResSnap) {
      for (const rDoc of openResSnap.docs) {
        const sId = typeof rDoc.data().studentId === 'string' ? rDoc.data().studentId : '';
        if (sId) openResByStudent.set(sId, rDoc);
      }
    }

    const batch = db.batch();
    let closedReservationsCount = 0;

    for (const target of insideTargets.slice(0, 120)) {
      const logRef = db.collection('turnstile_logs').doc();
      const entryCategory =
        typeof target.lastLog.entryCategory === 'string'
          ? (target.lastLog.entryCategory as TurnstileEntryCategoryValue)
          : 'institution_attendance';
      const referenceType =
        typeof target.lastLog.referenceType === 'string'
          ? target.lastLog.referenceType
          : 'membership';
      const referenceId =
        typeof target.lastLog.referenceId === 'string'
          ? target.lastLog.referenceId
          : `${orgId}_${target.userId}`;

      batch.set(logRef, {
        id: logRef.id,
        orgId,
        branchId:
          typeof target.lastLog.branchId === 'string' ? target.lastLog.branchId : null,
        gateId,
        entryCategory,
        referenceType,
        referenceId,
        qrTokenUsed: null,
        userId: target.userId,
        visitorName: null,
        direction: 'out',
        accessMethod: 'manual',
        scannedByUserId: actorUid,
        isLate: false,
        parentNotified: false,
        occurredAt: now,
        expiresAt: buildTtlTimestamp(180),
      });

      const resDoc = openResByStudent.get(target.userId);
      if (resDoc) {
        const resData = resDoc.data();
        batch.update(resDoc.ref, { status: 'completed', updatedAt: now });
        closedReservationsCount += 1;
        if (typeof resData.seatId === 'string' && resData.seatId) {
          batch.update(db.collection('library_seats').doc(resData.seatId), {
            currentStatus: 'available',
            updatedAt: now,
          });
        }
      }
    }

    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: actorUid,
      actionType: 'update',
      targetCollection: 'turnstile_logs',
      targetDocId: `${orgId}_bulk_checkout_${nowMs}`,
      changesDiff: {
        checkedOutCount: { from: 0, to: insideTargets.length },
        closedReservationsCount: { from: 0, to: closedReservationsCount },
        note: { from: null, to: note || 'Toplu / Manuel Çıkış' },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: now,
    });

    await batch.commit();

    // KVKK onaylı velilere çıkış bildirimi gönder
    let parentNotifiedCount = 0;
    for (const target of insideTargets.slice(0, 40)) {
      const userSnap = await db.collection('users').doc(target.userId).get();
      const displayName = formatUserDisplayName(
        userSnap.exists ? userSnap.data() : undefined,
        'Öğrenci'
      );
      const sent = await notifyVerifiedParentsForTurnstile({
        studentUserId: target.userId,
        studentName: displayName,
        orgId,
        orgName,
        direction: 'out',
        entryCategory:
          (target.lastLog.entryCategory as TurnstileEntryCategoryValue) ??
          'institution_attendance',
        isLate: false,
        now,
      });
      if (sent) parentNotifiedCount += 1;
    }

    return {
      checkedOutCount: Math.min(insideTargets.length, 120),
      closedReservationsCount,
      parentNotifiedCount,
    };
  }
);
