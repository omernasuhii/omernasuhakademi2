// FILE: src/lib/utils/weekly-program-calendar.ts
import {
  addDaysToIsoDate,
  formatIstanbulDateIso,
  isValidIsoDateString as isValidGregorianIsoDate,
} from './firestore-safe';

/** ISO-8601 haftanın günü: 1 = Pazartesi ... 7 = Pazar. */
export type ProgramDayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const PROGRAM_DAYS_OF_WEEK: readonly ProgramDayOfWeek[] = [1, 2, 3, 4, 5, 6, 7] as const;

export interface IstanbulWeekDescriptor {
  weekStartIso: string;
  weekEndIso: string;
  isoWeekKey: string;
  days: ReadonlyArray<{ dayOfWeek: ProgramDayOfWeek; dateIso: string }>;
}

export interface TimeSlotComparable {
  id: string;
  dayOfWeek: ProgramDayOfWeek;
  startTime?: string | null;
  endTime?: string | null;
  durationMinutes?: number | null;
}

export interface DayTimeConflict {
  dayOfWeek: ProgramDayOfWeek;
  blockIdA: string;
  blockIdB: string;
  overlapStartMinute: number;
  overlapEndMinute: number;
  overlapMinutes: number;
}

const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MS_PER_DAY = 86_400_000;

function parseIsoParts(isoDate: string): [number, number, number] {
  const [y, m, d] = isoDate.split('-').map((part) => Number.parseInt(part, 10));
  return [y, m, d];
}

function isoDateToUtcNoonMs(isoDate: string): number {
  const [year, month, day] = parseIsoParts(isoDate);
  return Date.UTC(year, month - 1, day, 12, 0, 0);
}

/** Değerin geçerli bir `'YYYY-MM-DD'` Gregoryen takvim tarihi olduğunu doğrular. */
export function isValidIsoDateString(value: unknown): value is string {
  return isValidGregorianIsoDate(value);
}

/** `'YYYY-MM-DD'` tarihinden DST/saat dilimi kayması olmadan ISO-8601 gün numarası (`1..7`) döndürür. */
export function getDayOfWeekFromIsoDate(isoDate: string): ProgramDayOfWeek {
  if (!isValidIsoDateString(isoDate)) {
    throw new RangeError(`Invalid ISO date string: ${isoDate}`);
  }
  const utcDay = new Date(isoDateToUtcNoonMs(isoDate)).getUTCDay();
  return (utcDay === 0 ? 7 : utcDay) as ProgramDayOfWeek;
}

function computeIsoWeekKey(weekStartIso: string): string {
  // ISO-8601 kuralı: Haftanın Perşembe gününün bulunduğu yıl o haftanın ISO yılıdır.
  const thursdayIso = addDaysToIsoDate(weekStartIso, 3);
  const isoYear = Number.parseInt(thursdayIso.slice(0, 4), 10);
  const jan4Iso = `${isoYear}-01-04`;
  const jan4Dow = getDayOfWeekFromIsoDate(jan4Iso);
  const week1MondayIso = addDaysToIsoDate(jan4Iso, -(jan4Dow - 1));
  const diffDays = Math.round(
    (isoDateToUtcNoonMs(weekStartIso) - isoDateToUtcNoonMs(week1MondayIso)) / MS_PER_DAY
  );
  const isoWeek = Math.floor(diffDays / 7) + 1;
  return `${isoYear}-W${String(isoWeek).padStart(2, '0')}`;
}

/**
 * Verilen tarih/zaman damgasını Pazartesiye sabitlemeden (kayan 7 günlük pencere)
 * `Europe/Istanbul` saat diliminde başlangıç günü olarak çözümler.
 * `days[i].dayOfWeek` pencere içi slot numarası (`1..7`), gerçek haftanın günü
 * `getDayOfWeekFromIsoDate(d.dateIso)` ile elde edilir.
 */
export function resolveRollingWindowDescriptor(
  input?: Date | number | string | null
): IstanbulWeekDescriptor {
  const weekStartIso =
    typeof input === 'string' && isValidIsoDateString(input.trim())
      ? input.trim()
      : formatIstanbulDateIso(input ?? Date.now());

  const weekEndIso = addDaysToIsoDate(weekStartIso, 6);
  const isoWeekKey = computeIsoWeekKey(weekStartIso);
  const days = PROGRAM_DAYS_OF_WEEK.map((slot) => ({
    dayOfWeek: slot,
    dateIso: addDaysToIsoDate(weekStartIso, slot - 1),
  }));

  return { weekStartIso, weekEndIso, isoWeekKey, days };
}

/** Kayan 7 günlük pencere başlangıcını `deltaDays` gün ileri veya geri kaydırır. */
export function shiftRollingWindow(
  windowStartIso: string,
  deltaDays: number
): IstanbulWeekDescriptor {
  const normalizedStart = resolveRollingWindowDescriptor(windowStartIso).weekStartIso;
  const safeDelta = Number.isFinite(deltaDays) ? Math.trunc(deltaDays) : 0;
  return resolveRollingWindowDescriptor(addDaysToIsoDate(normalizedStart, safeDelta));
}

/** `daily_programs` koleksiyonu için deterministik doküman kimliği (`{studentId}_{YYYY-MM-DD}`) üretir. */
export function buildDailyProgramDocId(studentUid: string, dateIso: string): string {
  const cleanUid = studentUid.trim();
  const normalizedDate = resolveRollingWindowDescriptor(dateIso).weekStartIso;
  return `${cleanUid}_${normalizedDate}`;
}

/**
 * Verilen tarih/zaman damgasını `Europe/Istanbul` saat dilimine göre Pazartesi başlangıçlı
 * 7 günlük hafta tanımına ve ISO-8601 hafta anahtarına (`YYYY-Www`) çözümler.
 */
export function resolveIstanbulWeekDescriptor(
  input?: Date | number | string | null
): IstanbulWeekDescriptor {
  const anchorIso =
    typeof input === 'string' && isValidIsoDateString(input.trim())
      ? input.trim()
      : formatIstanbulDateIso(input ?? Date.now());

  const dayOfWeek = getDayOfWeekFromIsoDate(anchorIso);
  const weekStartIso = addDaysToIsoDate(anchorIso, -(dayOfWeek - 1));
  const weekEndIso = addDaysToIsoDate(weekStartIso, 6);
  const isoWeekKey = computeIsoWeekKey(weekStartIso);
  const days = PROGRAM_DAYS_OF_WEEK.map((dow) => ({
    dayOfWeek: dow,
    dateIso: addDaysToIsoDate(weekStartIso, dow - 1),
  }));

  return { weekStartIso, weekEndIso, isoWeekKey, days };
}

/** Verilen hafta tarihini Pazartesiye hizalayıp `deltaWeeks` hafta ileri veya geri kaydırır. */
export function shiftIstanbulWeek(
  weekStartIso: string,
  deltaWeeks: number
): IstanbulWeekDescriptor {
  const normalizedStart = resolveIstanbulWeekDescriptor(weekStartIso).weekStartIso;
  const safeDelta = Number.isFinite(deltaWeeks) ? Math.trunc(deltaWeeks) : 0;
  return resolveIstanbulWeekDescriptor(addDaysToIsoDate(normalizedStart, safeDelta * 7));
}

/** Öğrenci UID ve kayan pencere başlangıç tarihinden deterministik pencere kimliği üretir. */
export function buildWeeklyProgramDocId(studentUid: string, weekStartIso: string): string {
  return buildDailyProgramDocId(studentUid, weekStartIso);
}

/** `'00:00'`..`'23:59'` biçimindeki saat dizesini gün içi dakikaya (`0..1439`) çevirir. */
export function parseClockTimeToMinutes(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const match = CLOCK_TIME_PATTERN.exec(raw.trim());
  if (!match) return null;
  const hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  return hour * 60 + minute;
}

/** Gün içi dakika değerini `0..1439` aralığına sabitleyip `'HH:mm'` biçiminde döndürür. */
export function formatMinutesToClockTime(totalMinutes: number): string {
  const safeMinutes = Number.isFinite(totalMinutes) ? Math.trunc(totalMinutes) : 0;
  const clamped = Math.min(1439, Math.max(0, safeMinutes));
  const hour = Math.floor(clamped / 60);
  const minute = clamped % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Bir bloğun geçerli gün içi saat aralığını hesaplar.
 * Saatsiz (esnek) bloklar için `null` döner; `endTime` yoksa pozitif `durationMinutes` ile üretir.
 */
export function resolveBlockTimeRange(
  block: Pick<TimeSlotComparable, 'startTime' | 'endTime' | 'durationMinutes'>
): { startMinute: number; endMinute: number; durationMinutes: number } | null {
  const startMinute = parseClockTimeToMinutes(block.startTime);
  if (startMinute === null) return null;

  const parsedEnd = parseClockTimeToMinutes(block.endTime);
  if (parsedEnd !== null && parsedEnd > startMinute) {
    return { startMinute, endMinute: parsedEnd, durationMinutes: parsedEnd - startMinute };
  }

  if (
    typeof block.durationMinutes === 'number' &&
    Number.isFinite(block.durationMinutes) &&
    Math.trunc(block.durationMinutes) > 0
  ) {
    const endMinute = Math.min(1440, startMinute + Math.trunc(block.durationMinutes));
    if (endMinute > startMinute) {
      return { startMinute, endMinute, durationMinutes: endMinute - startMinute };
    }
  }

  return null;
}

/**
 * Aynı güne ait geçerli saat aralıklı bloklar arasındaki gerçek örtüşmeleri tespit eder.
 * Bitişik bloklar (`endMinute === next.startMinute`) çakışma sayılmaz.
 */
export function detectDayTimeConflicts(
  blocks: readonly TimeSlotComparable[]
): DayTimeConflict[] {
  const byDay = new Map<
    ProgramDayOfWeek,
    Array<{ id: string; startMinute: number; endMinute: number }>
  >();

  for (const block of blocks) {
    const range = resolveBlockTimeRange(block);
    if (!range) continue;
    const list = byDay.get(block.dayOfWeek) ?? [];
    list.push({ id: block.id, startMinute: range.startMinute, endMinute: range.endMinute });
    byDay.set(block.dayOfWeek, list);
  }

  const conflicts: DayTimeConflict[] = [];
  for (const day of PROGRAM_DAYS_OF_WEEK) {
    const slots = byDay.get(day);
    if (!slots || slots.length < 2) continue;
    slots.sort(
      (a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute || a.id.localeCompare(b.id)
    );

    for (let i = 0; i < slots.length; i += 1) {
      const a = slots[i];
      for (let j = i + 1; j < slots.length; j += 1) {
        const b = slots[j];
        if (b.startMinute >= a.endMinute) break;
        const overlapStart = Math.max(a.startMinute, b.startMinute);
        const overlapEnd = Math.min(a.endMinute, b.endMinute);
        if (overlapStart < overlapEnd) {
          conflicts.push({
            dayOfWeek: day,
            blockIdA: a.id,
            blockIdB: b.id,
            overlapStartMinute: overlapStart,
            overlapEndMinute: overlapEnd,
            overlapMinutes: overlapEnd - overlapStart,
          });
        }
      }
    }
  }

  return conflicts;
}
