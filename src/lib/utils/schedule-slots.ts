// FILE: src/lib/utils/schedule-slots.ts
import type { ContextType } from '@/lib/types/constants';
import type {
  AppointmentDoc,
  ProviderScheduleDoc,
  TimeRange,
} from '@/lib/types/domains/engagement';
import type { ISODateString, TimeHHMM } from '@/lib/types/primitives';

export const WEEKDAY_KEYS_ORDERED = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

export type WeekdayKeyName = (typeof WEEKDAY_KEYS_ORDERED)[number];

export interface ComputedTimeSlot {
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  label: string;
  isAvailable: boolean;
  conflictReason?: 'appointment' | 'past_cutoff';
}

export interface ComputeAvailableSlotsParams {
  date: ISODateString;
  durationMinutes: number;
  bufferMinutes?: number;
  schedules: readonly ProviderScheduleDoc[];
  targetContextType?: ContextType;
  targetOrgId?: string | null;
  existingAppointments: readonly Pick<
    AppointmentDoc,
    'appointmentDate' | 'startTime' | 'endTime' | 'status'
  >[];
  nowMs?: number;
  minLeadMinutes?: number;
  includeUnavailable?: boolean;
}

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_DATE_REGEX = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function parseTimeHHMMToMinutes(time: TimeHHMM): number {
  const match = TIME_HHMM_REGEX.exec(time.trim());
  if (!match) {
    return -1;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutesToTimeHHMM(totalMinutes: number): TimeHHMM {
  const safe = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hours = String(Math.floor(safe / 60)).padStart(2, '0');
  const minutes = String(safe % 60).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function getWeekdayKeyFromIsoDate(
  isoDate: ISODateString
): WeekdayKeyName | null {
  const match = ISO_DATE_REGEX.exec(isoDate.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const localDate = new Date(year, month - 1, day);
  return WEEKDAY_KEYS_ORDERED[localDate.getDay()] ?? null;
}

export function buildLocalTimestampMs(
  isoDate: ISODateString,
  time: TimeHHMM
): number {
  const dateMatch = ISO_DATE_REGEX.exec(isoDate.trim());
  const minutes = parseTimeHHMMToMinutes(time);
  if (!dateMatch || minutes < 0) {
    return Number.NaN;
  }
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return new Date(year, month - 1, day, hours, mins, 0, 0).getTime();
}

export function toLocalIsoDateTimeString(
  isoDate: ISODateString,
  time: TimeHHMM
): string {
  const ms = buildLocalTimestampMs(isoDate, time);
  if (Number.isNaN(ms)) {
    return `${isoDate}T${time}:00`;
  }
  return new Date(ms).toISOString();
}

/**
 * İki saat aralığının tampon süre (bufferMinutes) dahil çakışıp çakışmadığını denetler.
 */
export function hasTimeRangeOverlap(
  startA: TimeHHMM,
  endA: TimeHHMM,
  startB: TimeHHMM,
  endB: TimeHHMM,
  bufferMinutes = 0
): boolean {
  const aStart = parseTimeHHMMToMinutes(startA);
  const aEnd = parseTimeHHMMToMinutes(endA);
  const bStart = parseTimeHHMMToMinutes(startB);
  const bEnd = parseTimeHHMMToMinutes(endB);

  if (aStart < 0 || aEnd <= aStart || bStart < 0 || bEnd <= bStart) {
    return false;
  }

  const safeBuffer = Math.max(0, Math.round(bufferMinutes || 0));
  return aStart < bEnd + safeBuffer && aEnd + safeBuffer > bStart;
}

/**
 * Tek İnsan = Tek Takvim: Koçun herhangi bir çalışma takviminde (bağımsız veya kurumsal)
 * ilgili tarih kapalı (blockedDates) ise true döner.
 */
export function isDateBlockedInSchedules(
  isoDate: ISODateString,
  schedules: readonly Pick<ProviderScheduleDoc, 'blockedDates'>[]
): boolean {
  const cleanDate = isoDate.trim();
  return schedules.some(
    (s) => Array.isArray(s.blockedDates) && s.blockedDates.includes(cleanDate)
  );
}

function resolveRangesForWeekday(
  schedules: readonly ProviderScheduleDoc[],
  weekdayKey: WeekdayKeyName,
  targetContextType?: ContextType,
  targetOrgId?: string | null
): TimeRange[] {
  if (schedules.length === 0) {
    return [];
  }

  if (targetContextType === 'organization' && targetOrgId) {
    const orgSchedule = schedules.find(
      (s) => s.contextType === 'organization' && s.orgId === targetOrgId
    );
    if (orgSchedule) {
      return orgSchedule.weeklyHours?.[weekdayKey] ?? [];
    }
  }

  if (targetContextType === 'independent' || !targetOrgId) {
    const indSchedule = schedules.find(
      (s) => s.contextType === 'independent' || !s.orgId
    );
    if (indSchedule) {
      return indSchedule.weeklyHours?.[weekdayKey] ?? [];
    }
  }

  const combined: TimeRange[] = [];
  for (const sched of schedules) {
    const ranges = sched.weeklyHours?.[weekdayKey] ?? [];
    for (const r of ranges) {
      combined.push(r);
    }
  }
  return combined;
}

/**
 * Koçun haftalık çalışma saatlerinden, tüm bağlamlardaki aktif randevular ve 15 dk güvenlik eşiği
 * düşülerek müsait randevu slotlarını hesaplar.
 */
export function computeAvailableSlotsForDate(
  params: ComputeAvailableSlotsParams
): ComputedTimeSlot[] {
  const weekdayKey = getWeekdayKeyFromIsoDate(params.date);
  if (!weekdayKey) {
    return [];
  }

  const duration = Math.round(Number(params.durationMinutes) || 0);
  if (duration < 10 || duration > 240) {
    return [];
  }

  const buffer = Math.max(0, Math.round(Number(params.bufferMinutes) || 0));
  if (isDateBlockedInSchedules(params.date, params.schedules)) {
    return [];
  }

  const dayRanges = resolveRangesForWeekday(
    params.schedules,
    weekdayKey,
    params.targetContextType,
    params.targetOrgId
  );

  if (dayRanges.length === 0) {
    return [];
  }

  const activeDayAppointments = params.existingAppointments.filter(
    (appt) =>
      appt.appointmentDate === params.date &&
      (appt.status === 'pending' || appt.status === 'confirmed')
  );

  const nowMs = params.nowMs ?? Date.now();
  const minLeadMinutes = params.minLeadMinutes ?? 15;
  const cutoffMs = nowMs + minLeadMinutes * 60_000;
  const step = duration + buffer;

  const sortedRanges = [...dayRanges]
    .map((r) => ({
      startMin: parseTimeHHMMToMinutes(r.start),
      endMin: parseTimeHHMMToMinutes(r.end),
    }))
    .filter((r) => r.startMin >= 0 && r.endMin > r.startMin)
    .sort((a, b) => a.startMin - b.startMin);

  const slots: ComputedTimeSlot[] = [];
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

      const endTime = formatMinutesToTimeHHMM(cursorMin + duration);
      const startMs = buildLocalTimestampMs(params.date, startTime);
      const isPastCutoff = Number.isNaN(startMs) || startMs <= cutoffMs;
      const isOverlappingAppointment = activeDayAppointments.some((appt) =>
        hasTimeRangeOverlap(
          startTime,
          endTime,
          appt.startTime,
          appt.endTime,
          buffer
        )
      );

      if (isPastCutoff || isOverlappingAppointment) {
        if (params.includeUnavailable) {
          slots.push({
            startTime,
            endTime,
            label: `${startTime} – ${endTime}`,
            isAvailable: false,
            conflictReason: isPastCutoff ? 'past_cutoff' : 'appointment',
          });
        }
        continue;
      }

      slots.push({
        startTime,
        endTime,
        label: `${startTime} – ${endTime}`,
        isAvailable: true,
      });
    }
  }

  return slots;
}

/**
 * Etkinlik kaydı için Turnike/Danışma uyumlu deterministik bilet kodu üretir: EVT-XXXX-XXXX
 */
export function generateEventTicketCode(eventId: string, userId: string): string {
  const input = `${eventId.trim()}:${userId.trim()}`;
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    hashA ^= ch;
    hashA = Math.imul(hashA, 0x01000193) >>> 0;
    hashB ^= ch + ((i + 1) * 31);
    hashB = Math.imul(hashB, 0x85ebca6b) >>> 0;
  }

  const partA = hashA.toString(36).toUpperCase().padStart(4, '0').slice(-4);
  const partB = hashB.toString(36).toUpperCase().padStart(4, '0').slice(-4);
  return `EVT-${partA}-${partB}`;
}
