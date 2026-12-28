// FILE: src/lib/utils/firestore-safe.ts

/**
 * Türkiye / İstanbul sabit IANA saat dilimi sabiti.
 * Tüm tarih sınırları, günlük seri hesapları ve takvim anahtarları bu saat dilimine göre hizalanır.
 */
export const ISTANBUL_TIME_ZONE = 'Europe/Istanbul' as const;

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

const WEEKDAY_TO_ISO: Readonly<Record<string, 1 | 2 | 3 | 4 | 5 | 6 | 7>> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

const ISTANBUL_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: ISTANBUL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

/**
 * `stripUndefinedDeep` için opsiyonel temizlik davranış ayarları.
 */
export interface StripUndefinedOptions {
  /** `true` ise `NaN`, `Infinity` ve `-Infinity` sayısal değerlerini `null` yapar. Varsayılan: `false`. */
  replaceNonFiniteNumbersWithNull?: boolean;
  /** `true` ise tüm metin değerlerine `.trim()` uygular. Varsayılan: `false`. */
  trimStrings?: boolean;
}

/**
 * `Europe/Istanbul` saat diliminde ayrıştırılmış takvim ve saat bileşenleri.
 */
export interface IstanbulTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  isoDate: string;
  dayOfWeekIso: 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

/**
 * Sayısal veya tarih sıralama yönü.
 */
export type SortDirection = 'asc' | 'desc';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function normalizeNegativeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function parseIsoDateTuple(isoDate: string): [number, number, number] | null {
  const match = ISO_DATE_PATTERN.exec(isoDate);
  if (!match) return null;

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const checkDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return null;
  }

  return [year, month, day];
}

/**
 * Bir değerin düz (plain) JavaScript nesnesi olup olmadığını yapısal olarak doğrular.
 * `Date`, `RegExp`, `Map`, `Set`, `Uint8Array`, Firestore `Timestamp`, `FieldValue`,
 * `GeoPoint` ve `DocumentReference` gibi sınıf örnekleri düz nesne sayılmaz ve korunur.
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  if ('_methodName' in record || typeof record['toMillis'] === 'function') {
    return false;
  }

  return true;
}

function stripUndefinedInternal(
  value: unknown,
  options: StripUndefinedOptions | undefined,
  activeAncestors: WeakSet<object>
): unknown {
  if (typeof value === 'number') {
    if (options?.replaceNonFiniteNumbersWithNull === true && !Number.isFinite(value)) {
      return null;
    }
    return value;
  }

  if (typeof value === 'string') {
    return options?.trimStrings === true ? value.trim() : value;
  }

  if (Array.isArray(value)) {
    if (activeAncestors.has(value)) {
      return value;
    }
    activeAncestors.add(value);
    try {
      const cleanedList: unknown[] = [];
      for (const item of value) {
        if (item === undefined) {
          continue;
        }
        cleanedList.push(stripUndefinedInternal(item, options, activeAncestors));
      }
      return cleanedList;
    } finally {
      activeAncestors.delete(value);
    }
  }

  if (isPlainObject(value)) {
    if (activeAncestors.has(value)) {
      return value;
    }
    activeAncestors.add(value);
    try {
      const cleanedObject: Record<string, unknown> = {};
      for (const [key, entryValue] of Object.entries(value)) {
        if (entryValue === undefined) {
          continue;
        }
        cleanedObject[key] = stripUndefinedInternal(
          entryValue,
          options,
          activeAncestors
        );
      }
      return cleanedObject;
    } finally {
      activeAncestors.delete(value);
    }
  }

  return value;
}

/**
 * Firestore yazımı öncesi iç içe nesne ve dizilerdeki tüm `undefined` alanları temizler.
 * Orijinal girdiyi mutasyona uğratmaz; `null`, `0`, `false`, `""`, `Date`, `Timestamp`,
 * `FieldValue` ve ikili tampon nesnelerini bozmadan korur; döngüsel referanslara dayanıklıdır.
 */
export function stripUndefinedDeep<T>(
  value: T,
  options?: StripUndefinedOptions
): T {
  const activeAncestors = new WeakSet<object>();
  return stripUndefinedInternal(value, options, activeAncestors) as T;
}

/**
 * Farklı tarih/zaman damgası biçimlerini (`Timestamp`, `Date`, ISO string, `YYYY-MM-DD`,
 * milisaniye sayı veya serileştirilmiş `{ seconds, nanoseconds }` / `{ _seconds, _nanoseconds }`)
 * güvenli biçimde epoch milisaniyesine çevirir. Asla `NaN`, `Infinity` veya hata üretmez.
 */
export function safeTimestampToMs(value: unknown, fallbackMs = 0): number {
  if (value === null || value === undefined) {
    return fallbackMs;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallbackMs;
  }

  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : fallbackMs;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return fallbackMs;
    }

    if (ISO_DATE_PATTERN.test(trimmed)) {
      if (!isValidIsoDateString(trimmed)) {
        return fallbackMs;
      }
      const parsedIsoDay = Date.parse(`${trimmed}T00:00:00+03:00`);
      return Number.isFinite(parsedIsoDay) ? parsedIsoDay : fallbackMs;
    }

    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : fallbackMs;
  }

  if (typeof value === 'object') {
    const candidate = value as Record<string, unknown>;

    if (typeof candidate['toMillis'] === 'function') {
      try {
        const ms = (candidate['toMillis'] as () => unknown)();
        if (typeof ms === 'number' && Number.isFinite(ms)) {
          return ms;
        }
      } catch {
        // Yapısal olarak uyumsuz nesnede sonraki çözücüye geç
      }
    }

    if (typeof candidate['toDate'] === 'function') {
      try {
        const dt = (candidate['toDate'] as () => unknown)();
        if (dt instanceof Date) {
          const ms = dt.getTime();
          if (Number.isFinite(ms)) {
            return ms;
          }
        }
      } catch {
        // Yapısal olarak uyumsuz nesnede sonraki çözücüye geç
      }
    }

    const rawSeconds =
      typeof candidate['seconds'] === 'number'
        ? candidate['seconds']
        : typeof candidate['_seconds'] === 'number'
          ? candidate['_seconds']
          : null;

    if (rawSeconds !== null && Number.isFinite(rawSeconds)) {
      const rawNanos =
        typeof candidate['nanoseconds'] === 'number' &&
        Number.isFinite(candidate['nanoseconds'])
          ? candidate['nanoseconds']
          : typeof candidate['_nanoseconds'] === 'number' &&
              Number.isFinite(candidate['_nanoseconds'])
            ? candidate['_nanoseconds']
            : 0;
      const computed = Math.round(rawSeconds * 1000 + rawNanos / 1_000_000);
      return Number.isFinite(computed) ? computed : fallbackMs;
    }
  }

  return fallbackMs;
}

/**
 * Koleksiyonu tarih alanına göre yeniden eskiye (azalan) kararlı biçimde sıralar.
 * Orijinal diziyi değiştirmez; eksik veya geçersiz tarihli kayıtları daima en sona yerleştirir.
 */
export function safeSortByDateDesc<T>(
  items: readonly T[],
  selector: (item: T) => unknown
): T[] {
  return [...items].sort((a, b) => {
    const aMs = safeTimestampToMs(selector(a), Number.NEGATIVE_INFINITY);
    const bMs = safeTimestampToMs(selector(b), Number.NEGATIVE_INFINITY);

    if (aMs === bMs) {
      return 0;
    }
    if (aMs === Number.NEGATIVE_INFINITY) {
      return 1;
    }
    if (bMs === Number.NEGATIVE_INFINITY) {
      return -1;
    }
    return bMs - aMs;
  });
}

/**
 * Koleksiyonu tarih alanına göre eskiden yeniye (artan) kararlı biçimde sıralar.
 * Orijinal diziyi değiştirmez; eksik veya geçersiz tarihli kayıtları daima en sona yerleştirir.
 */
export function safeSortByDateAsc<T>(
  items: readonly T[],
  selector: (item: T) => unknown
): T[] {
  return [...items].sort((a, b) => {
    const aMs = safeTimestampToMs(selector(a), Number.POSITIVE_INFINITY);
    const bMs = safeTimestampToMs(selector(b), Number.POSITIVE_INFINITY);

    if (aMs === bMs) {
      return 0;
    }
    if (aMs === Number.POSITIVE_INFINITY) {
      return 1;
    }
    if (bMs === Number.POSITIVE_INFINITY) {
      return -1;
    }
    return aMs - bMs;
  });
}

/**
 * Koleksiyonu sonlu sayısal alana göre artan veya azalan biçimde sıralar.
 * Orijinal diziyi değiştirmez; `NaN`, `Infinity`, `null`, `undefined` veya sayı olmayan
 * değerleri her iki sıralama yönünde de listenin en sonuna iter.
 */
export function safeSortByNumber<T>(
  items: readonly T[],
  selector: (item: T) => unknown,
  direction: SortDirection = 'asc'
): T[] {
  return [...items].sort((a, b) => {
    const rawA = selector(a);
    const rawB = selector(b);
    const validA = typeof rawA === 'number' && Number.isFinite(rawA);
    const validB = typeof rawB === 'number' && Number.isFinite(rawB);

    if (!validA && !validB) {
      return 0;
    }
    if (!validA) {
      return 1;
    }
    if (!validB) {
      return -1;
    }
    if (rawA === rawB) {
      return 0;
    }
    return direction === 'asc' ? rawA - rawB : rawB - rawA;
  });
}

/**
 * Bilinmeyen bir değeri güvenli biçimde sonlu sayıya dönüştürür; geçersizse `fallback` döndürür.
 * `-0` değerini `0` olarak normalize eder.
 */
export function toFiniteNumber(value: unknown, fallback = 0): number {
  const safeFallback = Number.isFinite(fallback)
    ? normalizeNegativeZero(fallback)
    : 0;

  if (typeof value === 'number') {
    return Number.isFinite(value) ? normalizeNegativeZero(value) : safeFallback;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return safeFallback;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? normalizeNegativeZero(parsed) : safeFallback;
  }

  return safeFallback;
}

/**
 * Yalnızca sonlu sayı elemanlarının ortalamasını hesaplar; boş veya geçersiz dizilerde
 * `NaN` yerine kesinlikle `0` döndürür.
 */
export function safeNumericAverage(
  values: readonly unknown[],
  precision = 2
): number {
  let sum = 0;
  let count = 0;

  for (const entry of values) {
    if (typeof entry === 'number' && Number.isFinite(entry)) {
      sum += entry;
      count += 1;
    }
  }

  if (count === 0) {
    return 0;
  }

  const safePrecision = Math.max(
    0,
    Math.min(6, Math.trunc(Number.isFinite(precision) ? precision : 2))
  );
  const rounded = Number((sum / count).toFixed(safePrecision));
  return normalizeNegativeZero(rounded);
}

/**
 * Tamamlanan / toplam oranından sıfıra bölme ve `NaN` korumalı yüzde hesaplar.
 * Varsayılan olarak `0..100` aralığına sabitler (`clamp: true`) ve tam sayıya yuvarlar (`precision: 0`).
 */
export function safePercentage(
  completed: number,
  total: number,
  options?: { precision?: number; clamp?: boolean }
): number {
  if (!Number.isFinite(completed) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }

  const rawPercent = (completed / total) * 100;
  const shouldClamp = options?.clamp ?? true;
  const bounded = shouldClamp
    ? Math.min(100, Math.max(0, rawPercent))
    : rawPercent;

  const rawPrecision = options?.precision ?? 0;
  const safePrecision = Math.max(
    0,
    Math.min(6, Math.trunc(Number.isFinite(rawPrecision) ? rawPrecision : 0))
  );
  const rounded = Number(bounded.toFixed(safePrecision));
  return normalizeNegativeZero(rounded);
}

/**
 * Verilen tarih/zaman damgasını `Europe/Istanbul` saat dilimindeki kesin takvim ve saat
 * bileşenlerine ayrıştırır. Gece yarısı `hour === 24` uç durumunu `0` olarak normalize eder.
 */
export function getIstanbulTimeParts(
  input?: Date | number | string | unknown
): IstanbulTimeParts {
  const targetDate =
    input === undefined
      ? new Date()
      : new Date(safeTimestampToMs(input, Date.now()));

  const parts = ISTANBUL_PARTS_FORMATTER.formatToParts(targetDate);

  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let dayOfWeekIso: 1 | 2 | 3 | 4 | 5 | 6 | 7 = 1;

  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number.parseInt(part.value, 10);
        break;
      case 'month':
        month = Number.parseInt(part.value, 10);
        break;
      case 'day':
        day = Number.parseInt(part.value, 10);
        break;
      case 'hour': {
        const parsedHour = Number.parseInt(part.value, 10);
        hour = parsedHour === 24 ? 0 : parsedHour;
        break;
      }
      case 'minute':
        minute = Number.parseInt(part.value, 10);
        break;
      case 'second':
        second = Number.parseInt(part.value, 10);
        break;
      case 'weekday': {
        const mapped = WEEKDAY_TO_ISO[part.value];
        if (mapped !== undefined) {
          dayOfWeekIso = mapped;
        }
        break;
      }
      default:
        break;
    }
  }

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
    dayOfWeekIso,
  };
}

/**
 * Verilen zaman damgasını `Europe/Istanbul` saat diliminde `YYYY-MM-DD` biçiminde döndürür.
 */
export function formatIstanbulDateIso(
  input?: Date | number | string | unknown
): string {
  return getIstanbulTimeParts(input).isoDate;
}

/**
 * Bir değerin hem `YYYY-MM-DD` formatında hem de gerçek bir Gregoryen takvim tarihi
 * (ör. `2024-02-29` geçerli, `2026-02-30` geçersiz) olduğunu doğrular.
 */
export function isValidIsoDateString(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  return parseIsoDateTuple(value) !== null;
}

/**
 * `YYYY-MM-DD` biçimindeki bir tarihe belirtilen gün farkını (`deltaDays`) öğlen UTC
 * aritmetiğiyle (DST/saat kayması sıfır) ekler veya çıkarır. Geçersiz girdide `RangeError` fırlatır.
 */
export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const tuple = parseIsoDateTuple(isoDate);
  if (!tuple || !Number.isFinite(deltaDays)) {
    throw new RangeError(
      `Invalid ISO date or deltaDays: ${isoDate}, ${deltaDays}`
    );
  }

  const [year, month, day] = tuple;
  const shifted = new Date(
    Date.UTC(year, month - 1, day + Math.trunc(deltaDays), 12, 0, 0)
  );

  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/**
 * İki `YYYY-MM-DD` tarihi arasındaki tam gün farkını (`laterIso - earlierIso`)
 * öğlen UTC üzerinden DST kayması olmadan hesaplar. Geçersiz tarihte `RangeError` fırlatır.
 */
export function diffIsoDays(laterIso: string, earlierIso: string): number {
  const laterTuple = parseIsoDateTuple(laterIso);
  const earlierTuple = parseIsoDateTuple(earlierIso);

  if (!laterTuple || !earlierTuple) {
    throw new RangeError(
      `Invalid ISO date comparison: ${laterIso}, ${earlierIso}`
    );
  }

  const laterMs = Date.UTC(laterTuple[0], laterTuple[1] - 1, laterTuple[2], 12, 0, 0);
  const earlierMs = Date.UTC(
    earlierTuple[0],
    earlierTuple[1] - 1,
    earlierTuple[2],
    12,
    0,
    0
  );

  return normalizeNegativeZero(Math.round((laterMs - earlierMs) / MS_PER_DAY));
}
