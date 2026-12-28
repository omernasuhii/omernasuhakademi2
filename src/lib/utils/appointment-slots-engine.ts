// FILE: src/lib/utils/appointment-slots-engine.ts
import type {
  AppointmentDoc,
  TimeRange,
  WeeklyHoursMap,
} from '@/lib/types/domains/engagement';
import type { ISODateString, TimeHHMM } from '@/lib/types/primitives';
import {
  formatMinutesToTimeHHMM,
  getWeekdayKeyFromIsoDate,
  parseTimeHHMMToMinutes,
} from './schedule-slots';

export const ISTANBUL_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
export const DEFAULT_CHANGE_WINDOW_HOURS = 24;
export const DEFAULT_SERVICE_DURATION_MINUTES = 45;
export const DEFAULT_SERVICE_BUFFER_MINUTES = 15;

export const DEFAULT_APPOINTMENT_SERVICE_TEMPLATE = {
  id: 'default_one_on_one',
  title: 'Birebir Görüşme',
  durationMinutes: DEFAULT_SERVICE_DURATION_MINUTES,
  bufferMinutes: DEFAULT_SERVICE_BUFFER_MINUTES,
  deliveryMode: 'hybrid' as const,
  isOnlineAvailable: true,
  maxParticipants: 1,
  requiresApproval: true,
  roomId: null as string | null,
  roomName: null as string | null,
};

export type DynamicSlotUnavailableReason =
  | 'past'
  | 'blocked_date'
  | 'provider_busy'
  | 'student_busy';

export interface BusyTimeInterval {
  startMs: number;
  endMs: number;
  bufferMinutes?: number;
}

export interface BlockedDateEntryObject {
  date: ISODateString;
  start?: TimeHHMM;
  end?: TimeHHMM;
}

export type BlockedDateInput = ISODateString | BlockedDateEntryObject;

export interface DynamicServiceSlot {
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  startsAtMs: number;
  endsAtMs: number;
  available: boolean;
  unavailableReason?: DynamicSlotUnavailableReason;
}

export interface GenerateDynamicSlotsParams {
  isoDate: ISODateString;
  weeklyHours: WeeklyHoursMap;
  blockedDates: readonly BlockedDateInput[];
  durationMinutes: number;
  bufferMinutes?: number;
  providerBusyIntervals: readonly BusyTimeInterval[];
  studentBusyIntervals: readonly BusyTimeInterval[];
  nowMs?: number;
  minLeadMinutes?: number;
}

export interface ChangeWindowEvaluation {
  canModify: boolean;
  remainingHours: number;
  windowHours: number;
}

export interface StudentAppointmentKpis {
  activeConfirmedCount: number;
  completedCount: number;
  pendingCount: number;
}

const ISO_DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const BLOCKED_WINDOW_RE =
  /^(\d{4}-\d{2}-\d{2})\s+([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Europe/Istanbul (UTC+3) tarih + HH:MM ikilisini deterministik epoch milisaniyesine çevirir.
 */
export function buildIstanbulTimestampMs(
  isoDate: ISODateString,
  time: TimeHHMM
): number {
  const dateMatch = ISO_DATE_RE.exec(isoDate.trim());
  const minutes = parseTimeHHMMToMinutes(time);
  if (!dateMatch || minutes < 0) {
    return Number.NaN;
  }
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return Date.UTC(year, month - 1, day, hours, mins, 0, 0) - ISTANBUL_UTC_OFFSET_MS;
}

/**
 * Epoch milisaniyesini Europe/Istanbul (UTC+3) YYYY-MM-DD ve HH:MM bileşenlerine ayırır.
 */
export function formatIstanbulPartsFromMs(epochMs: number): {
  isoDate: ISODateString;
  timeHHMM: TimeHHMM;
} {
  const shifted = new Date(epochMs + ISTANBUL_UTC_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return {
    isoDate: `${y}-${m}-${d}`,
    timeHHMM: `${hh}:${mm}`,
  };
}

/**
 * Timestamp / number / ISO string alanlarını güvenli epoch milisaniyesine çevirir.
 */
export function toSafeEpochMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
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

export function resolveAppointmentStartsAtMs(
  appt: Pick<AppointmentDoc, 'startsAt' | 'appointmentDate' | 'startTime'>
): number {
  const fromTs = toSafeEpochMs(appt.startsAt);
  if (fromTs !== null) {
    return fromTs;
  }
  const fromParts = buildIstanbulTimestampMs(appt.appointmentDate, appt.startTime);
  return Number.isFinite(fromParts) ? fromParts : 0;
}

export function resolveAppointmentEndsAtMs(
  appt: Pick<
    AppointmentDoc,
    'endsAt' | 'startsAt' | 'appointmentDate' | 'startTime' | 'endTime' | 'durationMinutes'
  >
): number {
  const fromTs = toSafeEpochMs(appt.endsAt);
  if (fromTs !== null) {
    return fromTs;
  }
  const fromParts = buildIstanbulTimestampMs(appt.appointmentDate, appt.endTime);
  if (Number.isFinite(fromParts)) {
    return fromParts;
  }
  const startMs = resolveAppointmentStartsAtMs(appt);
  const duration =
    typeof appt.durationMinutes === 'number' && appt.durationMinutes > 0
      ? appt.durationMinutes
      : DEFAULT_SERVICE_DURATION_MINUTES;
  return startMs + duration * 60_000;
}

interface ParsedBlockedForDate {
  fullDayBlocked: boolean;
  blockedWindows: Array<{ startMin: number; endMin: number }>;
}

function parseBlockedEntriesForDate(
  isoDate: ISODateString,
  blockedDates: readonly BlockedDateInput[]
): ParsedBlockedForDate {
  const cleanDate = isoDate.trim();
  const blockedWindows: Array<{ startMin: number; endMin: number }> = [];

  for (const entry of blockedDates) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (trimmed === cleanDate) {
        return { fullDayBlocked: true, blockedWindows: [] };
      }
      const winMatch = BLOCKED_WINDOW_RE.exec(trimmed);
      if (winMatch && winMatch[1] === cleanDate) {
        const sMin = Number(winMatch[2]) * 60 + Number(winMatch[3]);
        const eMin = Number(winMatch[4]) * 60 + Number(winMatch[5]);
        if (eMin > sMin) {
          blockedWindows.push({ startMin: sMin, endMin: eMin });
        }
      }
    } else if (entry && typeof entry === 'object' && entry.date?.trim() === cleanDate) {
      if (!entry.start || !entry.end) {
        return { fullDayBlocked: true, blockedWindows: [] };
      }
      const sMin = parseTimeHHMMToMinutes(entry.start);
      const eMin = parseTimeHHMMToMinutes(entry.end);
      if (sMin >= 0 && eMin > sMin) {
        blockedWindows.push({ startMin: sMin, endMin: eMin });
      }
    }
  }

  return { fullDayBlocked: false, blockedWindows };
}

export function intervalsOverlapMs(
  startA: number,
  endA: number,
  startB: number,
  endB: number,
  bufferMinutes = 0
): boolean {
  if (endA <= startA || endB <= startB) {
    return false;
  }
  const safeBufferMs = Math.max(0, Math.round(bufferMinutes || 0)) * 60_000;
  return startA < endB + safeBufferMs && endA + safeBufferMs > startB;
}

/**
 * Seçilen hizmetin (durationMinutes + bufferMinutes) adımına göre eğitmenin haftalık saatlerini
 * dilimler; geçmiş, izinli gün/saat, eğitmen meşguliyeti (Tek İnsan = Tek Takvim) ve öğrencinin
 * kendi eşzamanlı randevu çakışmalarını açık neden etiketiyle işaretler.
 */
export function generateDynamicSlotsForService(
  params: GenerateDynamicSlotsParams
): DynamicServiceSlot[] {
  const weekdayKey = getWeekdayKeyFromIsoDate(params.isoDate);
  if (!weekdayKey) {
    return [];
  }

  const duration = Math.round(Number(params.durationMinutes) || 0);
  if (duration < 10 || duration > 240) {
    return [];
  }

  const buffer = Math.max(0, Math.round(Number(params.bufferMinutes) || 0));
  const step = duration + buffer;
  if (step <= 0) {
    return [];
  }

  const rawRanges: readonly TimeRange[] = params.weeklyHours?.[weekdayKey] ?? [];
  if (rawRanges.length === 0) {
    return [];
  }

  const sortedRanges = rawRanges
    .map((r) => ({
      startMin: parseTimeHHMMToMinutes(r.start),
      endMin: parseTimeHHMMToMinutes(r.end),
    }))
    .filter((r) => r.startMin >= 0 && r.endMin > r.startMin)
    .sort((a, b) => a.startMin - b.startMin);

  if (sortedRanges.length === 0) {
    return [];
  }

  const blocked = parseBlockedEntriesForDate(params.isoDate, params.blockedDates ?? []);
  const nowMs = params.nowMs ?? Date.now();
  const minLeadMinutes = Math.max(0, params.minLeadMinutes ?? 15);
  const cutoffMs = nowMs + minLeadMinutes * 60_000;

  const slots: DynamicServiceSlot[] = [];
  const seenStarts = new Set<string>();

  for (const range of sortedRanges) {
    for (
      let cursorMin = range.startMin;
      cursorMin + duration <= range.endMin;
      cursorMin += step
    ) {
      const startTime = formatMinutesToTimeHHMM(cursorMin);
      if (seenStarts.has(startTime)) {
        continue;
      }
      seenStarts.add(startTime);

      const endMin = cursorMin + duration;
      const endTime = formatMinutesToTimeHHMM(endMin);
      const startsAtMs = buildIstanbulTimestampMs(params.isoDate, startTime);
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
        blocked.blockedWindows.some(
          (w) => cursorMin < w.endMin && endMin > w.startMin
        );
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

      const providerBusy = (params.providerBusyIntervals ?? []).some((busy) =>
        intervalsOverlapMs(
          startsAtMs,
          endsAtMs,
          busy.startMs,
          busy.endMs,
          Math.max(buffer, busy.bufferMinutes ?? 0)
        )
      );
      if (providerBusy) {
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

      const studentBusy = (params.studentBusyIntervals ?? []).some((busy) =>
        intervalsOverlapMs(startsAtMs, endsAtMs, busy.startMs, busy.endMs, 0)
      );
      if (studentBusy) {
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

  return slots;
}

/**
 * Eğitmenin changeWindowHours ayarına (varsayılan 24 saat, <= 0 ise sınırsız) göre
 * öğrencinin randevuyu değiştirip iptal edip edemeyeceğini değerlendirir.
 */
export function evaluateAppointmentChangeWindow(
  startsAtMs: number,
  nowMs: number = Date.now(),
  changeWindowHours: number = DEFAULT_CHANGE_WINDOW_HOURS
): ChangeWindowEvaluation {
  const safeWindow = Number.isFinite(changeWindowHours)
    ? Math.max(0, changeWindowHours)
    : DEFAULT_CHANGE_WINDOW_HOURS;
  const remainingMs = startsAtMs - nowMs;
  const remainingHours = Math.max(0, Math.round((remainingMs / 3_600_000) * 10) / 10);

  if (safeWindow <= 0) {
    return {
      canModify: remainingMs > 0,
      remainingHours,
      windowHours: 0,
    };
  }

  return {
    canModify: remainingMs >= safeWindow * 3_600_000,
    remainingHours,
    windowHours: safeWindow,
  };
}

/**
 * Veli görüşmelerini (isParentMeeting === true veya bookedByRole === 'parent' veya
 * eski kayıtlarda requesterId veli olanları) öğrenci görünümünden ayıklar.
 */
export function isStudentOwnVisibleAppointment(
  appointment: Pick<
    AppointmentDoc,
    'isParentMeeting' | 'bookedByRole' | 'serviceId' | 'studentId' | 'providerId' | 'requesterId'
  >
): boolean {
  if (appointment.isParentMeeting === true) {
    return false;
  }
  if (appointment.bookedByRole === 'parent') {
    return false;
  }
  // Geriye dönük güvenlik: Faz 3.2 veli randevularında requesterId ne studentId ne providerId'dir
  if (
    !appointment.bookedByRole &&
    appointment.requesterId &&
    appointment.studentId &&
    appointment.providerId &&
    appointment.requesterId !== appointment.studentId &&
    appointment.requesterId !== appointment.providerId
  ) {
    return false;
  }
  return true;
}

/**
 * Yalnızca öğrencinin kendi randevuları üzerinden 3 canlı özet sayacı hesaplar.
 * Veli görüşmeleri, iptal edilenler (cancelled) ve katılınmayanlar (no_show/missed) hariçtir.
 */
export function computeStudentAppointmentKpis(
  appointments: readonly Pick<
    AppointmentDoc,
    'status' | 'isParentMeeting' | 'bookedByRole' | 'serviceId' | 'studentId' | 'providerId' | 'requesterId'
  >[]
): StudentAppointmentKpis {
  let activeConfirmedCount = 0;
  let completedCount = 0;
  let pendingCount = 0;

  for (const appt of appointments) {
    if (!isStudentOwnVisibleAppointment(appt)) {
      continue;
    }
    if (appt.status === 'confirmed') {
      activeConfirmedCount += 1;
    } else if (appt.status === 'completed') {
      completedCount += 1;
    } else if (appt.status === 'pending') {
      pendingCount += 1;
    }
  }

  return {
    activeConfirmedCount,
    completedCount,
    pendingCount,
  };
}
