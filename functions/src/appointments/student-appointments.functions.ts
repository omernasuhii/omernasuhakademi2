// FILE: functions/src/appointments/student-appointments.functions.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { isSubscriptionActiveMillis } from '../billing/pricing-engine.js';
import { dispatchMultiChannelNotification } from '../comms/dispatch.service.js';
import { db, FieldValue, Timestamp } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

const REGION = 'europe-west1';
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const DEFAULT_CHANGE_WINDOW_HOURS = 24;
const DEFAULT_DURATION_MINUTES = 45;
const DEFAULT_BUFFER_MINUTES = 15;
const MIN_LEAD_MINUTES = 15;

const ISO_DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const BLOCKED_WINDOW_RE =
  /^(\d{4}-\d{2}-\d{2})\s+([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

const WEEKDAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

type ProviderRoleInput = 'coach' | 'private_tutor';
type DeliveryModeInput = 'online' | 'in_person';
type SlotUnavailableReason =
  | 'past'
  | 'blocked_date'
  | 'provider_busy'
  | 'student_busy';

interface TimeRangeItem {
  start: string;
  end: string;
}

interface BusyInterval {
  startMs: number;
  endMs: number;
  startTime: string;
  endTime: string;
  bufferMinutes: number;
}

interface ResolvedServiceConfig {
  serviceId: string;
  title: string;
  durationMinutes: number;
  bufferMinutes: number;
  deliveryMode: 'online' | 'in_person' | 'hybrid';
  isOnlineAvailable: boolean;
  maxParticipants: number;
  requiresApproval: boolean;
  roomId: string | null;
  roomName: string | null;
  subjectName: string | null;
}

interface EligibilityContext {
  studentUid: string;
  studentName: string;
  providerId: string;
  providerRole: ProviderRoleInput;
  providerName: string;
  linkId: string;
  orgId: string | null;
  contextType: 'independent' | 'organization';
  schedulingMode: 'slotted' | 'flexible';
  subjectName: string | null;
}

export interface ServerDynamicSlot {
  startTime: string;
  endTime: string;
  startsAtMs: number;
  endsAtMs: number;
  available: boolean;
  unavailableReason?: SlotUnavailableReason;
}

export interface GetDynamicProviderSlotsResponse {
  isoDate: string;
  schedulingMode: 'slotted' | 'flexible';
  changeWindowHours: number;
  isBlockedDate: boolean;
  slots: ServerDynamicSlot[];
  providerBusyRanges: Array<{ startTime: string; endTime: string }>;
  studentBusyRanges: Array<{ startTime: string; endTime: string }>;
  serviceSummary: ResolvedServiceConfig;
}

function parseMinutes(hhmm: string): number {
  const m = TIME_HHMM_RE.exec(hhmm.trim());
  if (!m) return -1;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formatMinutes(totalMin: number): string {
  const safe = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
  const hh = String(Math.floor(safe / 60)).padStart(2, '0');
  const mm = String(safe % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildIstanbulMs(isoDate: string, timeHHMM: string): number {
  const dm = ISO_DATE_RE.exec(isoDate.trim());
  const mins = parseMinutes(timeHHMM);
  if (!dm || mins < 0) return Number.NaN;
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  return (
    Date.UTC(year, month - 1, day, Math.floor(mins / 60), mins % 60, 0, 0) -
    ISTANBUL_OFFSET_MS
  );
}

function formatIstanbulParts(epochMs: number): {
  isoDate: string;
  timeHHMM: string;
} {
  const shifted = new Date(epochMs + ISTANBUL_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return { isoDate: `${y}-${m}-${d}`, timeHHMM: `${hh}:${mm}` };
}

function getWeekdayKey(isoDate: string): (typeof WEEKDAY_KEYS)[number] | null {
  const dm = ISO_DATE_RE.exec(isoDate.trim());
  if (!dm) return null;
  const utc = new Date(Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3])));
  return WEEKDAY_KEYS[utc.getUTCDay()] ?? null;
}

function toSafeMillis(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function resolveDocStartsAtMs(data: DocumentData): number {
  const ts = toSafeMillis(data.startsAt);
  if (ts !== null) return ts;
  const dateStr = typeof data.appointmentDate === 'string' ? data.appointmentDate : '';
  const startStr = typeof data.startTime === 'string' ? data.startTime : '';
  const built = buildIstanbulMs(dateStr, startStr);
  return Number.isFinite(built) ? built : 0;
}

function resolveDocEndsAtMs(data: DocumentData): number {
  const ts = toSafeMillis(data.endsAt);
  if (ts !== null) return ts;
  const dateStr = typeof data.appointmentDate === 'string' ? data.appointmentDate : '';
  const endStr = typeof data.endTime === 'string' ? data.endTime : '';
  const built = buildIstanbulMs(dateStr, endStr);
  if (Number.isFinite(built)) return built;
  const startMs = resolveDocStartsAtMs(data);
  const duration =
    typeof data.durationMinutes === 'number' && data.durationMinutes > 0
      ? data.durationMinutes
      : DEFAULT_DURATION_MINUTES;
  return startMs + duration * 60_000;
}

function intervalsOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number,
  bufferMinutes = 0
): boolean {
  if (endA <= startA || endB <= startB) return false;
  const bufMs = Math.max(0, Math.round(bufferMinutes)) * 60_000;
  return startA < endB + bufMs && endA + bufMs > startB;
}

function isParentAppointmentData(data: DocumentData): boolean {
  if (data.isParentMeeting === true) return true;
  if (data.bookedByRole === 'parent') return true;
  if (
    !data.bookedByRole &&
    typeof data.requesterId === 'string' &&
    typeof data.studentId === 'string' &&
    typeof data.providerId === 'string' &&
    data.requesterId !== data.studentId &&
    data.requesterId !== data.providerId
  ) {
    return true;
  }
  return false;
}

function resolveDisplayName(data: DocumentData | undefined, fallback: string): string {
  if (!data) return fallback;
  const full = [data.firstName, data.lastName]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .trim();
  if (full) return full;
  if (typeof data.displayName === 'string' && data.displayName.trim()) {
    return data.displayName.trim();
  }
  return fallback;
}

function normalizeProviderRole(raw: unknown): ProviderRoleInput {
  if (raw === 'coach' || raw === 'private_tutor') {
    return raw;
  }
  throw new HttpsError(
    'invalid-argument',
    'Geçersiz eğitmen rolü. Yalnızca coach veya private_tutor seçilebilir.'
  );
}

function normalizeDeliveryMode(raw: unknown): DeliveryModeInput {
  if (raw === 'online' || raw === 'in_person') {
    return raw;
  }
  throw new HttpsError(
    'invalid-argument',
    'Görüşme şekli online veya in_person olmalıdır.'
  );
}

function extractBlockedInfo(
  isoDate: string,
  schedules: readonly DocumentData[]
): { fullDayBlocked: boolean; windows: Array<{ startMin: number; endMin: number }> } {
  const windows: Array<{ startMin: number; endMin: number }> = [];
  for (const sched of schedules) {
    const rawBlocked = Array.isArray(sched.blockedDates) ? sched.blockedDates : [];
    for (const entry of rawBlocked) {
      if (typeof entry === 'string') {
        const clean = entry.trim();
        if (clean === isoDate) {
          return { fullDayBlocked: true, windows: [] };
        }
        const m = BLOCKED_WINDOW_RE.exec(clean);
        if (m && m[1] === isoDate) {
          const sMin = Number(m[2]) * 60 + Number(m[3]);
          const eMin = Number(m[4]) * 60 + Number(m[5]);
          if (eMin > sMin) windows.push({ startMin: sMin, endMin: eMin });
        }
      } else if (entry && typeof entry === 'object') {
        const obj = entry as { date?: unknown; start?: unknown; end?: unknown };
        if (typeof obj.date === 'string' && obj.date.trim() === isoDate) {
          if (typeof obj.start !== 'string' || typeof obj.end !== 'string') {
            return { fullDayBlocked: true, windows: [] };
          }
          const sMin = parseMinutes(obj.start);
          const eMin = parseMinutes(obj.end);
          if (sMin >= 0 && eMin > sMin) {
            windows.push({ startMin: sMin, endMin: eMin });
          }
        }
      }
    }
  }
  return { fullDayBlocked: false, windows };
}

function extractChangeWindowHours(
  schedules: readonly DocumentData[],
  orgId: string | null
): number {
  const preferred =
    schedules.find((s) => (orgId ? s.orgId === orgId : !s.orgId)) ?? schedules[0];
  if (
    preferred &&
    typeof preferred.changeWindowHours === 'number' &&
    Number.isFinite(preferred.changeWindowHours) &&
    preferred.changeWindowHours >= 0
  ) {
    return Math.min(168, Math.round(preferred.changeWindowHours));
  }
  return DEFAULT_CHANGE_WINDOW_HOURS;
}

function extractWeeklyHoursForContext(
  schedules: readonly DocumentData[],
  orgId: string | null
): Record<string, TimeRangeItem[]> {
  const target =
    schedules.find((s) =>
      orgId ? s.contextType === 'organization' && s.orgId === orgId : !s.orgId
    ) ?? schedules[0];

  if (!target || !target.weeklyHours || typeof target.weeklyHours !== 'object') {
    return {};
  }
  return target.weeklyHours as Record<string, TimeRangeItem[]>;
}

/**
 * Ortak Zero-Trust Uygunluk Doğrulayıcı:
 * - Öğrencinin seçilen eğitmen + rol ile aktif/grace_period bağlantısı olduğunu doğrular.
 * - Koçluk randevusunda bireysel öğrenci için aktif abonelik şartını doğrular (kurum öğrencisi muaf).
 * - Özel ders hocası randevusu koçluk aboneliğinden bağımsız her zaman çalışır.
 * - Eğitmenin users ve provider_profiles kayıtlarının silinmemiş olduğunu doğrular.
 */
async function assertStudentProviderBookingEligible(params: {
  studentUid: string;
  providerId: string;
  providerRole: ProviderRoleInput;
}): Promise<EligibilityContext> {
  const cleanProviderId = params.providerId.trim();
  if (!cleanProviderId) {
    throw new HttpsError('invalid-argument', 'Eğitmen kimliği zorunludur.');
  }

  const [linksSnap, studentSnap, providerUserSnap, providerProfileSnap] =
    await Promise.all([
      db
        .collection('student_provider_links')
        .where('studentId', '==', params.studentUid)
        .where('providerId', '==', cleanProviderId)
        .limit(10)
        .get(),
      db.collection('users').doc(params.studentUid).get(),
      db.collection('users').doc(cleanProviderId).get(),
      db.collection('provider_profiles').doc(cleanProviderId).get(),
    ]);

  const studentData = studentSnap.data();
  if (!studentSnap.exists || !studentData || studentData.isDeleted === true) {
    throw new HttpsError('permission-denied', 'Öğrenci hesabı aktif değil.');
  }

  const providerUserData = providerUserSnap.data();
  if (
    !providerUserSnap.exists ||
    !providerUserData ||
    providerUserData.isDeleted === true
  ) {
    throw new HttpsError(
      'failed-precondition',
      'Seçilen eğitmen hesabı şu anda aktif değil.'
    );
  }

  const providerProfileData = providerProfileSnap.data();
  if (providerProfileSnap.exists && providerProfileData?.isDeleted === true) {
    throw new HttpsError(
      'failed-precondition',
      'Seçilen eğitmen profili arşivlendiği için randevu alınamıyor.'
    );
  }

  const matchingLink = linksSnap.docs.find((d) => {
    const ld = d.data();
    return (
      ld.isDeleted !== true &&
      ld.providerRole === params.providerRole &&
      (ld.accessStatus === 'active' || ld.accessStatus === 'grace_period')
    );
  });

  if (!matchingLink) {
    throw new HttpsError(
      'permission-denied',
      'Bu eğitmen ile aktif bağlantınız bulunmadığı için randevu oluşturulamıyor.'
    );
  }

  const linkData = matchingLink.data();
  const linkOrgId =
    typeof linkData.orgId === 'string' && linkData.orgId.trim()
      ? linkData.orgId.trim()
      : null;
  const studentCoachOrgId =
    typeof studentData.activeCoachOrgId === 'string' &&
    studentData.activeCoachOrgId.trim()
      ? studentData.activeCoachOrgId.trim()
      : null;

  // Koçluk randevusu: Bireysel koçluk öğrencisinde aktif abonelik/deneme şartı (kurumsal koçluk öğrencisi hariç)
  if (params.providerRole === 'coach' && !studentCoachOrgId && !linkOrgId) {
    const subActive = isSubscriptionActiveMillis(
      studentData.subscriptionStatus,
      studentData.subscriptionEndDate
    );
    const linkGraceOrPaid =
      linkData.billingModel === 'org_quota' ||
      linkData.billingModel === 'org_seat_license' ||
      linkData.accessStatus === 'grace_period';

    if (!subActive && !linkGraceOrPaid) {
      throw new HttpsError(
        'failed-precondition',
        'SUBSCRIPTION_REQUIRED_FOR_COACHING: Koçluk görüşmesi planlayabilmek için aktif 28 günlük aboneliğiniz veya 7 günlük deneme süreniz bulunmalıdır.'
      );
    }
  }

  const rawSchedulingMode = providerProfileData?.schedulingMode;
  const schedulingMode: 'slotted' | 'flexible' =
    rawSchedulingMode === 'slots' || rawSchedulingMode === 'slotted'
      ? 'slotted'
      : 'flexible';

  const snapshot = linkData.providerSnapshot as
    | { fullName?: string; firstName?: string; lastName?: string; branchName?: string }
    | undefined;
  const providerName =
    snapshot?.fullName?.trim() ||
    resolveDisplayName(providerUserData, 'Eğitimci');

  const subjectName =
    typeof snapshot?.branchName === 'string' && snapshot.branchName.trim()
      ? snapshot.branchName.trim()
      : null;

  return {
    studentUid: params.studentUid,
    studentName: resolveDisplayName(studentData, 'Öğrenci'),
    providerId: cleanProviderId,
    providerRole: params.providerRole,
    providerName,
    linkId: matchingLink.id,
    orgId: linkOrgId,
    contextType: linkOrgId ? 'organization' : 'independent',
    schedulingMode,
    subjectName,
  };
}

async function resolveServiceForBooking(params: {
  providerId: string;
  providerRole: ProviderRoleInput;
  serviceId?: string | null;
}): Promise<ResolvedServiceConfig> {
  const cleanId = params.serviceId?.trim() ?? '';
  if (cleanId && cleanId !== 'default_one_on_one' && cleanId !== 'default_coaching_session') {
    const svcSnap = await db.collection('services').doc(cleanId).get();
    if (svcSnap.exists) {
      const s = svcSnap.data() ?? {};
      const assigned = Array.isArray(s.assignedProviderIds)
        ? (s.assignedProviderIds as unknown[])
        : [];
      const belongsToProvider =
        s.ownerProviderId === params.providerId ||
        assigned.includes(params.providerId);
      if (s.isActive === true && belongsToProvider) {
        const duration = Math.max(
          15,
          Math.min(240, Math.round(Number(s.durationMinutes) || DEFAULT_DURATION_MINUTES))
        );
        const buffer = Math.max(
          0,
          Math.min(60, Math.round(Number(s.bufferMinutes) || 0))
        );
        const rawMode = s.deliveryMode;
        const deliveryMode: 'online' | 'in_person' | 'hybrid' =
          rawMode === 'online' || rawMode === 'in_person' || rawMode === 'hybrid'
            ? rawMode
            : s.isOnlineAvailable === false
              ? 'in_person'
              : 'hybrid';

        return {
          serviceId: svcSnap.id,
          title:
            typeof s.title === 'string' && s.title.trim()
              ? s.title.trim()
              : 'Birebir Görüşme',
          durationMinutes: duration,
          bufferMinutes: buffer,
          deliveryMode,
          isOnlineAvailable: deliveryMode !== 'in_person',
          maxParticipants: Math.max(1, Math.round(Number(s.maxParticipants) || 1)),
          requiresApproval: s.requiresApproval !== false,
          roomId: typeof s.roomId === 'string' && s.roomId.trim() ? s.roomId.trim() : null,
          roomName:
            typeof s.roomName === 'string' && s.roomName.trim()
              ? s.roomName.trim()
              : null,
          subjectName: null,
        };
      }
    }
  }

  // Fallback: system_settings/appointments şablonu veya güvenli 45+15 varsayılanı
  const settingsSnap = await db
    .collection('system_settings')
    .doc('appointments')
    .get()
    .catch(() => null);
  const cfg = settingsSnap?.exists ? settingsSnap.data() : null;
  const defaultDuration = Math.max(
    15,
    Math.min(240, Math.round(Number(cfg?.defaultDurationMinutes) || DEFAULT_DURATION_MINUTES))
  );
  const defaultBuffer = Math.max(
    0,
    Math.min(60, Math.round(Number(cfg?.defaultBufferMinutes) || DEFAULT_BUFFER_MINUTES))
  );

  return {
    serviceId: 'default_one_on_one',
    title:
      typeof cfg?.defaultServiceTitle === 'string' && cfg.defaultServiceTitle.trim()
        ? cfg.defaultServiceTitle.trim()
        : params.providerRole === 'private_tutor'
          ? 'Birebir Özel Ders'
          : 'Birebir Görüşme',
    durationMinutes: defaultDuration,
    bufferMinutes: defaultBuffer,
    deliveryMode: 'hybrid',
    isOnlineAvailable: true,
    maxParticipants: 1,
    requiresApproval: cfg?.defaultRequiresApproval !== false,
    roomId: null,
    roomName: null,
    subjectName: null,
  };
}

function mapDocsToBusyIntervals(
  docs: readonly QueryDocumentSnapshot<DocumentData>[],
  excludeAppointmentId?: string | null
): BusyInterval[] {
  const result: BusyInterval[] = [];
  for (const d of docs) {
    if (excludeAppointmentId && d.id === excludeAppointmentId) {
      continue;
    }
    const data = d.data();
    if (data.status !== 'pending' && data.status !== 'confirmed') {
      continue;
    }
    const startMs = resolveDocStartsAtMs(data);
    const endMs = resolveDocEndsAtMs(data);
    if (endMs <= startMs) continue;
    const startParts = formatIstanbulParts(startMs);
    const endParts = formatIstanbulParts(endMs);
    result.push({
      startMs,
      endMs,
      startTime:
        typeof data.startTime === 'string' && TIME_HHMM_RE.test(data.startTime)
          ? data.startTime
          : startParts.timeHHMM,
      endTime:
        typeof data.endTime === 'string' && TIME_HHMM_RE.test(data.endTime)
          ? data.endTime
          : endParts.timeHHMM,
      bufferMinutes: Math.max(0, Math.round(Number(data.bufferMinutes) || 0)),
    });
  }
  return result;
}

async function safeNotifyProvider(params: {
  providerId: string;
  providerRole: string;
  orgId: string | null;
  referenceId: string;
  title: string;
  body: string;
}): Promise<void> {
  try {
    const providerSnap = await db.collection('users').doc(params.providerId).get();
    if (!providerSnap.exists || providerSnap.data()?.isDeleted === true) {
      return;
    }
    await dispatchMultiChannelNotification(db, {
      eventType: 'system_announcement',
      recipientUid: params.providerId,
      orgId: params.orgId,
      referenceId: params.referenceId,
      channels: ['in_app', 'push'],
      variables: { message: params.body },
      customTitle: params.title,
      customBody: params.body,
      actionLink:
        params.providerRole === 'private_tutor'
          ? '/ogretmen/takvim'
          : '/koc/randevular',
      bypassQuietHours: true,
    });
  } catch (err) {
    console.warn('[student-appointments] provider notification skipped:', err);
  }
}

// ============================================================================
// 1. syncStudentPastAppointments (İdempotent — Sayfa Açılışında Çalışır)
// ============================================================================
export const syncStudentPastAppointments = onCall(
  { region: REGION },
  async (request): Promise<{ updatedCount: number }> => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }

    const nowMs = Date.now();
    const snap = await db
      .collection('appointments')
      .where('studentId', '==', uid)
      .orderBy('appointmentDate', 'desc')
      .limit(50)
      .get();

    const expiredDocs = snap.docs.filter((d) => {
      const data = d.data();
      if (data.status !== 'confirmed') return false;
      if (isParentAppointmentData(data)) return false;
      const endsAtMs = resolveDocEndsAtMs(data);
      return endsAtMs > 0 && endsAtMs <= nowMs;
    });

    if (expiredDocs.length === 0) {
      return { updatedCount: 0 };
    }

    const batch = db.batch();
    const completedIds: string[] = [];

    for (const apptDoc of expiredDocs) {
      completedIds.push(apptDoc.id);
      batch.update(apptDoc.ref, {
        status: 'completed',
        completedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: uid,
      actionType: 'auto_complete_past_appointments',
      targetCollection: 'appointments',
      targetDocId: completedIds[0] ?? uid,
      changesDiff: {
        updatedCount: completedIds.length,
        appointmentIds: completedIds.slice(0, 20),
      },
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: buildTtlTimestamp(180),
    });

    await batch.commit();
    return { updatedCount: completedIds.length };
  }
);

// ============================================================================
// 2. getDynamicProviderSlotsForStudent (Zero-PII Güvenli Slot Okuyucu)
// ============================================================================
export const getDynamicProviderSlotsForStudent = onCall(
  { region: REGION },
  async (request): Promise<GetDynamicProviderSlotsResponse> => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }

    const raw = (request.data ?? {}) as Record<string, unknown>;
    const providerId = String(raw.providerId ?? '').trim();
    const providerRole = normalizeProviderRole(raw.providerRole);
    const serviceId =
      typeof raw.serviceId === 'string' && raw.serviceId.trim()
        ? raw.serviceId.trim()
        : null;
    const isoDate = String(raw.isoDate ?? '').trim();
    const excludeAppointmentId =
      typeof raw.excludeAppointmentId === 'string' &&
      raw.excludeAppointmentId.trim()
        ? raw.excludeAppointmentId.trim()
        : null;

    if (!ISO_DATE_RE.test(isoDate)) {
      throw new HttpsError(
        'invalid-argument',
        'Tarih YYYY-MM-DD biçiminde olmalıdır.'
      );
    }

    const eligibility = await assertStudentProviderBookingEligible({
      studentUid: uid,
      providerId,
      providerRole,
    });

    const [serviceConfig, schedulesSnap, providerDaySnap, studentDaySnap] =
      await Promise.all([
        resolveServiceForBooking({ providerId, providerRole, serviceId }),
        db
          .collection('provider_schedules')
          .where('providerId', '==', providerId)
          .limit(10)
          .get(),
        db
          .collection('appointments')
          .where('providerId', '==', providerId)
          .where('appointmentDate', '==', isoDate)
          .limit(60)
          .get(),
        db
          .collection('appointments')
          .where('studentId', '==', uid)
          .where('appointmentDate', '==', isoDate)
          .limit(60)
          .get(),
      ]);

    const schedules = schedulesSnap.docs.map((d) => d.data());
    const changeWindowHours = extractChangeWindowHours(schedules, eligibility.orgId);
    const blocked = extractBlockedInfo(isoDate, schedules);
    const weeklyHours = extractWeeklyHoursForContext(schedules, eligibility.orgId);

    const providerBusy = mapDocsToBusyIntervals(
      providerDaySnap.docs,
      excludeAppointmentId
    );
    const studentBusy = mapDocsToBusyIntervals(
      studentDaySnap.docs,
      excludeAppointmentId
    );

    const weekdayKey = getWeekdayKey(isoDate);
    const dayRanges: TimeRangeItem[] =
      weekdayKey && Array.isArray(weeklyHours[weekdayKey])
        ? weeklyHours[weekdayKey]
        : [];

    const nowMs = Date.now();
    const cutoffMs = nowMs + MIN_LEAD_MINUTES * 60_000;
    const duration = serviceConfig.durationMinutes;
    const buffer = serviceConfig.bufferMinutes;
    const step = duration + buffer;

    const slots: ServerDynamicSlot[] = [];
    if (eligibility.schedulingMode === 'slotted' && dayRanges.length > 0 && step > 0) {
      const sortedRanges = dayRanges
        .map((r) => ({
          startMin: parseMinutes(String(r.start ?? '')),
          endMin: parseMinutes(String(r.end ?? '')),
        }))
        .filter((r) => r.startMin >= 0 && r.endMin > r.startMin)
        .sort((a, b) => a.startMin - b.startMin);

      const seenStarts = new Set<string>();
      for (const range of sortedRanges) {
        for (
          let cursorMin = range.startMin;
          cursorMin + duration <= range.endMin;
          cursorMin += step
        ) {
          const startTime = formatMinutes(cursorMin);
          if (seenStarts.has(startTime)) continue;
          seenStarts.add(startTime);

          const endMin = cursorMin + duration;
          const endTime = formatMinutes(endMin);
          const startsAtMs = buildIstanbulMs(isoDate, startTime);
          const endsAtMs = startsAtMs + duration * 60_000;

          if (!Number.isFinite(startsAtMs) || startsAtMs <= cutoffMs) {
            slots.push({
              startTime,
              endTime,
              startsAtMs: Number.isFinite(startsAtMs) ? startsAtMs : 0,
              endsAtMs: Number.isFinite(endsAtMs) ? endsAtMs : 0,
              available: false,
              unavailableReason: 'past',
            });
            continue;
          }

          const isBlockedWindow =
            blocked.fullDayBlocked ||
            blocked.windows.some((w) => cursorMin < w.endMin && endMin > w.startMin);
          if (isBlockedWindow) {
            slots.push({
              startTime,
              endTime,
              startsAtMs,
              endsAtMs,
              available: false,
              unavailableReason: 'blocked_date',
            });
            continue;
          }

          const isProviderBusy = providerBusy.some((b) =>
            intervalsOverlap(
              startsAtMs,
              endsAtMs,
              b.startMs,
              b.endMs,
              Math.max(buffer, b.bufferMinutes)
            )
          );
          if (isProviderBusy) {
            slots.push({
              startTime,
              endTime,
              startsAtMs,
              endsAtMs,
              available: false,
              unavailableReason: 'provider_busy',
            });
            continue;
          }

          const isStudentBusy = studentBusy.some((b) =>
            intervalsOverlap(startsAtMs, endsAtMs, b.startMs, b.endMs, 0)
          );
          if (isStudentBusy) {
            slots.push({
              startTime,
              endTime,
              startsAtMs,
              endsAtMs,
              available: false,
              unavailableReason: 'student_busy',
            });
            continue;
          }

          slots.push({
            startTime,
            endTime,
            startsAtMs,
            endsAtMs,
            available: true,
          });
        }
      }
    }

    return {
      isoDate,
      schedulingMode: eligibility.schedulingMode,
      changeWindowHours,
      isBlockedDate: blocked.fullDayBlocked,
      slots,
      providerBusyRanges: providerBusy.map((b) => ({
        startTime: b.startTime,
        endTime: b.endTime,
      })),
      studentBusyRanges: studentBusy.map((b) => ({
        startTime: b.startTime,
        endTime: b.endTime,
      })),
      serviceSummary: serviceConfig,
    };
  }
);

// ============================================================================
// 3. bookStudentAppointment (Atomik db.runTransaction — Çift Yönlü Çakışma)
// ============================================================================
export const bookStudentAppointment = onCall(
  { region: REGION },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }

    const raw = (request.data ?? {}) as Record<string, unknown>;
    const providerId = String(raw.providerId ?? '').trim();
    const providerRole = normalizeProviderRole(raw.providerRole);
    const serviceId =
      typeof raw.serviceId === 'string' && raw.serviceId.trim()
        ? raw.serviceId.trim()
        : null;
    const startsAtMs = Number(raw.startsAtMs);
    const deliveryMode = normalizeDeliveryMode(raw.deliveryMode);
    const studentNote =
      typeof raw.studentNote === 'string' && raw.studentNote.trim()
        ? raw.studentNote.trim().slice(0, 600)
        : null;

    if (!Number.isFinite(startsAtMs) || startsAtMs <= Date.now() + 5 * 60_000) {
      throw new HttpsError(
        'invalid-argument',
        'Randevu başlangıç zamanı gelecekte olmalıdır.'
      );
    }

    const eligibility = await assertStudentProviderBookingEligible({
      studentUid: uid,
      providerId,
      providerRole,
    });

    const serviceConfig = await resolveServiceForBooking({
      providerId,
      providerRole,
      serviceId,
    });

    if (serviceConfig.deliveryMode === 'online' && deliveryMode !== 'online') {
      throw new HttpsError(
        'invalid-argument',
        'Bu hizmet yalnızca online görüşme olarak sunulmaktadır.'
      );
    }
    if (
      serviceConfig.deliveryMode === 'in_person' &&
      deliveryMode !== 'in_person'
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Bu hizmet yalnızca yüz yüze görüşme olarak sunulmaktadır.'
      );
    }

    const endsAtMs = startsAtMs + serviceConfig.durationMinutes * 60_000;
    const startParts = formatIstanbulParts(startsAtMs);
    const endParts = formatIstanbulParts(endsAtMs);
    const isoDate = startParts.isoDate;

    const schedulesSnap = await db
      .collection('provider_schedules')
      .where('providerId', '==', providerId)
      .limit(10)
      .get();
    const schedules = schedulesSnap.docs.map((d) => d.data());
    const blocked = extractBlockedInfo(isoDate, schedules);
    const startMin = parseMinutes(startParts.timeHHMM);
    const endMin = parseMinutes(endParts.timeHHMM);

    if (
      blocked.fullDayBlocked ||
      blocked.windows.some((w) => startMin < w.endMin && endMin > w.startMin)
    ) {
      throw new HttpsError(
        'failed-precondition',
        'PROVIDER_SLOT_CONFLICT: Eğitmen seçilen tarih veya saat aralığında izinli/kapalıdır.'
      );
    }

    const appointmentRef = db.collection('appointments').doc();
    const initialStatus =
      serviceConfig.requiresApproval === false ? 'confirmed' : 'pending';

    await db.runTransaction(async (tx) => {
      const providerDayQuery = db
        .collection('appointments')
        .where('providerId', '==', providerId)
        .where('appointmentDate', '==', isoDate)
        .limit(60);
      const studentDayQuery = db
        .collection('appointments')
        .where('studentId', '==', uid)
        .where('appointmentDate', '==', isoDate)
        .limit(60);

      const [providerSnap, studentSnap] = await Promise.all([
        tx.get(providerDayQuery),
        tx.get(studentDayQuery),
      ]);

      const providerBusy = mapDocsToBusyIntervals(providerSnap.docs);
      const hasProviderConflict = providerBusy.some((b) =>
        intervalsOverlap(
          startsAtMs,
          endsAtMs,
          b.startMs,
          b.endMs,
          Math.max(serviceConfig.bufferMinutes, b.bufferMinutes)
        )
      );
      if (hasProviderConflict) {
        throw new HttpsError(
          'already-exists',
          'PROVIDER_SLOT_CONFLICT: Seçilen saat diliminde eğitmenin başka bir görüşmesi bulunuyor.'
        );
      }

      const studentBusy = mapDocsToBusyIntervals(studentSnap.docs);
      const hasStudentConflict = studentBusy.some((b) =>
        intervalsOverlap(startsAtMs, endsAtMs, b.startMs, b.endMs, 0)
      );
      if (hasStudentConflict) {
        throw new HttpsError(
          'already-exists',
          'STUDENT_SLOT_CONFLICT: Bu saat aralığında zaten başka bir randevunuz bulunuyor.'
        );
      }

      tx.set(appointmentRef, {
        id: appointmentRef.id,
        orgId: eligibility.orgId,
        contextType: eligibility.contextType,
        linkId: eligibility.linkId,
        serviceId: serviceConfig.serviceId,
        serviceTitle: serviceConfig.title,
        studentId: uid,
        providerId,
        providerName: eligibility.providerName,
        providerRole,
        subjectName: eligibility.subjectName,
        requesterId: uid,
        bookedByRole: 'student',
        isParentMeeting: false,
        appointmentDate: isoDate,
        startTime: startParts.timeHHMM,
        endTime: endParts.timeHHMM,
        startsAt: Timestamp.fromMillis(startsAtMs),
        endsAt: Timestamp.fromMillis(endsAtMs),
        durationMinutes: serviceConfig.durationMinutes,
        bufferMinutes: serviceConfig.bufferMinutes,
        isOnline: deliveryMode === 'online',
        deliveryMode,
        meetingUrl: null,
        roomId: deliveryMode === 'in_person' ? serviceConfig.roomId : null,
        roomName: deliveryMode === 'in_person' ? serviceConfig.roomName : null,
        participantCount: 1,
        sessionNotes: null,
        studentNote,
        status: initialStatus,
        paymentStatus: 'included_in_28d',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId: eligibility.orgId,
        performedBy: uid,
        actionType: 'student_book_appointment',
        targetCollection: 'appointments',
        targetDocId: appointmentRef.id,
        changesDiff: {
          providerId,
          providerRole,
          serviceId: serviceConfig.serviceId,
          appointmentDate: isoDate,
          startTime: startParts.timeHHMM,
          endTime: endParts.timeHHMM,
          status: initialStatus,
        },
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: buildTtlTimestamp(180),
      });
    });

    await safeNotifyProvider({
      providerId,
      providerRole,
      orgId: eligibility.orgId,
      referenceId: `appt_book_${appointmentRef.id}`,
      title:
        initialStatus === 'confirmed'
          ? 'Yeni Randevu Onaylandı'
          : 'Yeni Öğrenci Randevu Talebi',
      body: `${eligibility.studentName}, ${isoDate} saat ${startParts.timeHHMM}–${endParts.timeHHMM} için ${serviceConfig.title} randevusu oluşturdu.`,
    });

    return {
      appointmentId: appointmentRef.id,
      status: initialStatus,
      appointmentDate: isoDate,
      startTime: startParts.timeHHMM,
      endTime: endParts.timeHHMM,
      startsAtMs,
      endsAtMs,
    };
  }
);

// ============================================================================
// 4. rescheduleStudentAppointment (Atomik db.runTransaction + changeWindowHours)
// ============================================================================
export const rescheduleStudentAppointment = onCall(
  { region: REGION },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }

    const raw = (request.data ?? {}) as Record<string, unknown>;
    const appointmentId = String(raw.appointmentId ?? '').trim();
    const newStartsAtMs = Number(raw.newStartsAtMs);
    const optionalDelivery =
      raw.deliveryMode === 'online' || raw.deliveryMode === 'in_person'
        ? raw.deliveryMode
        : undefined;
    const studentNote =
      typeof raw.studentNote === 'string'
        ? raw.studentNote.trim().slice(0, 600) || null
        : undefined;

    if (!appointmentId) {
      throw new HttpsError('invalid-argument', 'Randevu kimliği zorunludur.');
    }
    if (!Number.isFinite(newStartsAtMs) || newStartsAtMs <= Date.now() + 5 * 60_000) {
      throw new HttpsError(
        'invalid-argument',
        'Yeni randevu zamanı gelecekte olmalıdır.'
      );
    }

    const apptRef = db.collection('appointments').doc(appointmentId);
    const preSnap = await apptRef.get();
    if (!preSnap.exists) {
      throw new HttpsError('not-found', 'Randevu kaydı bulunamadı.');
    }
    const preData = preSnap.data() ?? {};
    const providerId = String(preData.providerId ?? '');
    const providerRole =
      preData.providerRole === 'private_tutor' ? 'private_tutor' : 'coach';

    const [schedulesSnap, serviceConfig, studentSnap] = await Promise.all([
      db
        .collection('provider_schedules')
        .where('providerId', '==', providerId)
        .limit(10)
        .get(),
      resolveServiceForBooking({
        providerId,
        providerRole,
        serviceId:
          typeof preData.serviceId === 'string' ? preData.serviceId : null,
      }),
      db.collection('users').doc(uid).get(),
    ]);

    const schedules = schedulesSnap.docs.map((d) => d.data());
    const changeWindowHours = extractChangeWindowHours(
      schedules,
      typeof preData.orgId === 'string' ? preData.orgId : null
    );
    const durationMinutes =
      typeof preData.durationMinutes === 'number' && preData.durationMinutes >= 15
        ? preData.durationMinutes
        : serviceConfig.durationMinutes;
    const bufferMinutes =
      typeof preData.bufferMinutes === 'number' && preData.bufferMinutes >= 0
        ? preData.bufferMinutes
        : serviceConfig.bufferMinutes;

    const newEndsAtMs = newStartsAtMs + durationMinutes * 60_000;
    const newStartParts = formatIstanbulParts(newStartsAtMs);
    const newEndParts = formatIstanbulParts(newEndsAtMs);
    const newIsoDate = newStartParts.isoDate;

    const blocked = extractBlockedInfo(newIsoDate, schedules);
    const startMin = parseMinutes(newStartParts.timeHHMM);
    const endMin = parseMinutes(newEndParts.timeHHMM);
    if (
      blocked.fullDayBlocked ||
      blocked.windows.some((w) => startMin < w.endMin && endMin > w.startMin)
    ) {
      throw new HttpsError(
        'failed-precondition',
        'PROVIDER_SLOT_CONFLICT: Eğitmen seçilen tarih veya saat aralığında kapalıdır.'
      );
    }

    const nextStatus =
      serviceConfig.requiresApproval === false ? 'confirmed' : 'pending';

    const isSuperAdmin = await isSuperAdminActor(
      db,
      uid,
      (request.auth?.token ?? {}) as Record<string, unknown>
    );

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(apptRef);
      if (!snap.exists) {
        throw new HttpsError('not-found', 'Randevu kaydı bulunamadı.');
      }
      const data = snap.data() ?? {};
      if (!isSuperAdmin && (data.studentId !== uid || isParentAppointmentData(data))) {
        throw new HttpsError(
          'permission-denied',
          'Bu randevuyu değiştirme yetkiniz yok.'
        );
      }
      if (data.status !== 'pending' && data.status !== 'confirmed') {
        throw new HttpsError(
          'failed-precondition',
          'Yalnızca bekleyen veya onaylı randevuların tarihi değiştirilebilir.'
        );
      }

      const currentStartsAtMs = resolveDocStartsAtMs(data);
      const nowMs = Date.now();
      if (
        changeWindowHours > 0 &&
        currentStartsAtMs - nowMs < changeWindowHours * 3_600_000
      ) {
        throw new HttpsError(
          'failed-precondition',
          `CHANGE_WINDOW_EXPIRED: Randevuya ${changeWindowHours} saatten az kaldığı için tarih değişikliği yapılamaz.`
        );
      }

      const [providerDaySnap, studentDaySnap] = await Promise.all([
        tx.get(
          db
            .collection('appointments')
            .where('providerId', '==', providerId)
            .where('appointmentDate', '==', newIsoDate)
            .limit(60)
        ),
        tx.get(
          db
            .collection('appointments')
            .where('studentId', '==', uid)
            .where('appointmentDate', '==', newIsoDate)
            .limit(60)
        ),
      ]);

      const providerBusy = mapDocsToBusyIntervals(
        providerDaySnap.docs,
        appointmentId
      );
      if (
        providerBusy.some((b) =>
          intervalsOverlap(
            newStartsAtMs,
            newEndsAtMs,
            b.startMs,
            b.endMs,
            Math.max(bufferMinutes, b.bufferMinutes)
          )
        )
      ) {
        throw new HttpsError(
          'already-exists',
          'PROVIDER_SLOT_CONFLICT: Seçilen yeni saat diliminde eğitmenin başka bir görüşmesi bulunuyor.'
        );
      }

      const studentBusy = mapDocsToBusyIntervals(
        studentDaySnap.docs,
        appointmentId
      );
      if (
        studentBusy.some((b) =>
          intervalsOverlap(newStartsAtMs, newEndsAtMs, b.startMs, b.endMs, 0)
        )
      ) {
        throw new HttpsError(
          'already-exists',
          'STUDENT_SLOT_CONFLICT: Yeni saat aralığında başka bir randevunuz bulunuyor.'
        );
      }

      const finalDeliveryMode: DeliveryModeInput =
        optionalDelivery ??
        (data.deliveryMode === 'in_person' || data.isOnline === false
          ? 'in_person'
          : 'online');

      const updatePatch: Record<string, unknown> = {
        appointmentDate: newIsoDate,
        startTime: newStartParts.timeHHMM,
        endTime: newEndParts.timeHHMM,
        startsAt: Timestamp.fromMillis(newStartsAtMs),
        endsAt: Timestamp.fromMillis(newEndsAtMs),
        isOnline: finalDeliveryMode === 'online',
        deliveryMode: finalDeliveryMode,
        status: nextStatus,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (studentNote !== undefined) {
        updatePatch.studentNote = studentNote;
      }

      tx.update(apptRef, updatePatch);

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId: typeof data.orgId === 'string' ? data.orgId : null,
        performedBy: uid,
        actionType: 'student_reschedule_appointment',
        targetCollection: 'appointments',
        targetDocId: appointmentId,
        changesDiff: {
          previousDate: data.appointmentDate ?? null,
          previousStartTime: data.startTime ?? null,
          newDate: newIsoDate,
          newStartTime: newStartParts.timeHHMM,
          status: nextStatus,
        },
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: buildTtlTimestamp(180),
      });
    });

    const studentName = resolveDisplayName(studentSnap.data(), 'Öğrenci');
    await safeNotifyProvider({
      providerId,
      providerRole,
      orgId: typeof preData.orgId === 'string' ? preData.orgId : null,
      referenceId: `appt_reschedule_${appointmentId}_${newStartsAtMs}`,
      title: 'Randevu Tarihi Güncellendi',
      body: `${studentName}, randevusunu ${newIsoDate} saat ${newStartParts.timeHHMM}–${newEndParts.timeHHMM} olarak güncelledi.`,
    });

    return {
      appointmentId,
      status: nextStatus,
      appointmentDate: newIsoDate,
      startTime: newStartParts.timeHHMM,
      endTime: newEndParts.timeHHMM,
      startsAtMs: newStartsAtMs,
      endsAtMs: newEndsAtMs,
    };
  }
);

// ============================================================================
// 5. cancelStudentAppointment (Atomik db.runTransaction + changeWindowHours)
// ============================================================================
export const cancelStudentAppointment = onCall(
  { region: REGION },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }

    const raw = (request.data ?? {}) as Record<string, unknown>;
    const appointmentId = String(raw.appointmentId ?? '').trim();
    const reason =
      typeof raw.reason === 'string' && raw.reason.trim()
        ? raw.reason.trim().slice(0, 400)
        : null;

    if (!appointmentId) {
      throw new HttpsError('invalid-argument', 'Randevu kimliği zorunludur.');
    }

    const apptRef = db.collection('appointments').doc(appointmentId);
    const preSnap = await apptRef.get();
    if (!preSnap.exists) {
      throw new HttpsError('not-found', 'Randevu kaydı bulunamadı.');
    }
    const preData = preSnap.data() ?? {};
    const providerId = String(preData.providerId ?? '');
    const providerRole =
      preData.providerRole === 'private_tutor' ? 'private_tutor' : 'coach';

    const [schedulesSnap, studentSnap] = await Promise.all([
      db
        .collection('provider_schedules')
        .where('providerId', '==', providerId)
        .limit(10)
        .get(),
      db.collection('users').doc(uid).get(),
    ]);

    const schedules = schedulesSnap.docs.map((d) => d.data());
    const changeWindowHours = extractChangeWindowHours(
      schedules,
      typeof preData.orgId === 'string' ? preData.orgId : null
    );

    const isSuperAdmin = await isSuperAdminActor(
      db,
      uid,
      (request.auth?.token ?? {}) as Record<string, unknown>
    );

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(apptRef);
      if (!snap.exists) {
        throw new HttpsError('not-found', 'Randevu kaydı bulunamadı.');
      }
      const data = snap.data() ?? {};
      if (!isSuperAdmin && (data.studentId !== uid || isParentAppointmentData(data))) {
        throw new HttpsError(
          'permission-denied',
          'Bu randevuyu iptal etme yetkiniz yok.'
        );
      }
      if (data.status !== 'pending' && data.status !== 'confirmed') {
        throw new HttpsError(
          'failed-precondition',
          'Yalnızca bekleyen veya onaylı randevular iptal edilebilir.'
        );
      }

      const currentStartsAtMs = resolveDocStartsAtMs(data);
      const nowMs = Date.now();
      if (
        changeWindowHours > 0 &&
        currentStartsAtMs - nowMs < changeWindowHours * 3_600_000
      ) {
        throw new HttpsError(
          'failed-precondition',
          `CHANGE_WINDOW_EXPIRED: Randevuya ${changeWindowHours} saatten az kaldığı için iptal işlemi yapılamaz.`
        );
      }

      tx.update(apptRef, {
        status: 'cancelled',
        cancelledBy: uid,
        cancellationReason: reason,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId: typeof data.orgId === 'string' ? data.orgId : null,
        performedBy: uid,
        actionType: 'student_cancel_appointment',
        targetCollection: 'appointments',
        targetDocId: appointmentId,
        changesDiff: {
          previousStatus: data.status,
          status: 'cancelled',
          cancellationReason: reason,
        },
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: buildTtlTimestamp(180),
      });
    });

    const studentName = resolveDisplayName(studentSnap.data(), 'Öğrenci');
    await safeNotifyProvider({
      providerId,
      providerRole,
      orgId: typeof preData.orgId === 'string' ? preData.orgId : null,
      referenceId: `appt_cancel_${appointmentId}`,
      title: 'Öğrenci Randevusunu İptal Etti',
      body: `${studentName}, ${String(preData.appointmentDate ?? '')} saat ${String(
        preData.startTime ?? ''
      )} tarihli görüşmeyi iptal etti.${reason ? ` Sebep: ${reason}` : ''}`,
    });

    return {
      appointmentId,
      status: 'cancelled' as const,
    };
  }
);
