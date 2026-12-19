// FILE: src/lib/utils/library-layout.ts
import type { ServiceDoc } from '@/lib/types/domains/engagement';
import type { LibrarySeatDoc } from '@/lib/types/domains/library';
import type { TimeHHMM } from '@/lib/types/primitives';

export type DeskAvailabilityStatus =
  | 'available'
  | 'occupied'
  | 'mine'
  | 'maintenance';

export interface SeatAvailabilitySlotInput {
  seatId: string;
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  status: string;
  isMine?: boolean;
}

export interface ShiftTimeRange {
  startTime: TimeHHMM;
  endTime: TimeHHMM;
}

export interface LibraryZoneOccupancy {
  zoneName: string;
  totalActive: number;
  occupied: number;
  available: number;
  maintenance: number;
  occupancyPercent: number;
}

export interface LibraryOccupancyMetrics {
  totalActive: number;
  occupied: number;
  available: number;
  maintenance: number;
  occupancyPercent: number;
  byZone: LibraryZoneOccupancy[];
}

export interface LibrarySeatFeatureOption {
  key: string;
  label: string;
  shortLabel: string;
}

export const LIBRARY_SEAT_FEATURE_OPTIONS: ReadonlyArray<LibrarySeatFeatureOption> =
  [
    { key: 'power_outlet', label: 'Prizli Masa', shortLabel: 'Priz' },
    { key: 'silent_zone', label: 'Sessiz Bölge', shortLabel: 'Sessiz' },
    { key: 'individual_cabin', label: 'Bireysel Kabin', shortLabel: 'Kabin' },
    { key: 'reading_lamp', label: 'Çalışma Lambası', shortLabel: 'Lamba' },
    { key: 'wifi', label: 'Yüksek Hızlı Wi-Fi', shortLabel: 'Wi-Fi' },
    { key: 'group_table', label: 'Grup Çalışma Masası', shortLabel: 'Grup' },
  ];

export const ACTIVE_OCCUPANCY_STATUSES: ReadonlySet<string> = new Set([
  'confirmed',
  'checked_in',
]);

export function parseTimeToMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutesToDurationLabel(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return '0 dk';
  }
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs === 0) return `${mins} dk`;
  if (mins === 0) return `${hrs} sa`;
  return `${hrs} sa ${mins} dk`;
}

export function hasShiftTimeOverlap(
  a: ShiftTimeRange,
  b: ShiftTimeRange
): boolean {
  const aStart = parseTimeToMinutes(a.startTime);
  const aEnd = parseTimeToMinutes(a.endTime);
  const bStart = parseTimeToMinutes(b.startTime);
  const bEnd = parseTimeToMinutes(b.endTime);
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) {
    return false;
  }
  return aStart < bEnd && bStart < aEnd;
}

export function parseShiftWindowFromService(
  service: ServiceDoc
): ShiftTimeRange | null {
  for (const variation of service.pricingVariations ?? []) {
    const match = /^([01]\d|2[0-3]:[0-5]\d)\s*-\s*([01]\d|2[0-3]:[0-5]\d)$/.exec(
      (variation.label ?? '').trim()
    );
    if (match) {
      return {
        startTime: match[1] as TimeHHMM,
        endTime: match[2] as TimeHHMM,
      };
    }
  }
  const titleMatch =
    /([01]\d|2[0-3]:[0-5]\d)\s*-\s*([01]\d|2[0-3]:[0-5]\d)/.exec(
      `${service.title} ${service.description ?? ''}`
    );
  if (titleMatch) {
    return {
      startTime: titleMatch[1] as TimeHHMM,
      endTime: titleMatch[2] as TimeHHMM,
    };
  }
  return null;
}

export function buildDeskAvailabilityMap(
  desks: ReadonlyArray<LibrarySeatDoc>,
  slots: ReadonlyArray<SeatAvailabilitySlotInput>,
  selectedRange?: ShiftTimeRange | null
): Record<string, DeskAvailabilityStatus> {
  const result: Record<string, DeskAvailabilityStatus> = {};

  for (const desk of desks) {
    if (!desk.isActive || desk.currentStatus === 'maintenance') {
      result[desk.id] = 'maintenance';
    } else {
      result[desk.id] = 'available';
    }
  }

  for (const slot of slots) {
    if (!ACTIVE_OCCUPANCY_STATUSES.has(slot.status)) {
      continue;
    }
    if (
      selectedRange &&
      !hasShiftTimeOverlap(
        { startTime: slot.startTime, endTime: slot.endTime },
        selectedRange
      )
    ) {
      continue;
    }
    if (result[slot.seatId] === 'maintenance') {
      continue;
    }
    if (slot.isMine) {
      result[slot.seatId] = 'mine';
    } else if (result[slot.seatId] !== 'mine') {
      result[slot.seatId] = 'occupied';
    }
  }

  return result;
}

export function computeOccupancyMetrics(
  desks: ReadonlyArray<LibrarySeatDoc>,
  slots: ReadonlyArray<SeatAvailabilitySlotInput>,
  selectedRange?: ShiftTimeRange | null
): LibraryOccupancyMetrics {
  const availabilityMap = buildDeskAvailabilityMap(desks, slots, selectedRange);
  const zoneBuckets = new Map<
    string,
    { totalActive: number; occupied: number; available: number; maintenance: number }
  >();

  let totalActive = 0;
  let occupied = 0;
  let available = 0;
  let maintenance = 0;

  for (const desk of desks) {
    const zoneKey = desk.zoneName.trim() || 'Genel Salon';
    const bucket = zoneBuckets.get(zoneKey) ?? {
      totalActive: 0,
      occupied: 0,
      available: 0,
      maintenance: 0,
    };

    const status = availabilityMap[desk.id] ?? 'available';
    if (!desk.isActive || status === 'maintenance') {
      maintenance += 1;
      bucket.maintenance += 1;
    } else {
      totalActive += 1;
      bucket.totalActive += 1;
      if (status === 'occupied' || status === 'mine') {
        occupied += 1;
        bucket.occupied += 1;
      } else {
        available += 1;
        bucket.available += 1;
      }
    }

    zoneBuckets.set(zoneKey, bucket);
  }

  const byZone: LibraryZoneOccupancy[] = Array.from(zoneBuckets.entries())
    .map(([zoneName, counts]) => ({
      zoneName,
      ...counts,
      occupancyPercent:
        counts.totalActive > 0
          ? Math.min(
              100,
              Math.round((counts.occupied / counts.totalActive) * 100)
            )
          : 0,
    }))
    .sort((a, b) => a.zoneName.localeCompare(b.zoneName, 'tr'));

  const occupancyPercent =
    totalActive > 0
      ? Math.min(100, Math.round((occupied / totalActive) * 100))
      : 0;

  return {
    totalActive,
    occupied,
    available,
    maintenance,
    occupancyPercent,
    byZone,
  };
}

export function generateBulkDeskCodes(
  prefix: string,
  startNum: number,
  count: number,
  padDigits = 2
): string[] {
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  if (!cleanPrefix) {
    return [];
  }
  const safeStart = Math.max(1, Math.floor(Number.isFinite(startNum) ? startNum : 1));
  const safeCount = Math.max(
    1,
    Math.min(50, Math.floor(Number.isFinite(count) ? count : 1))
  );
  const safePad = Math.max(1, Math.min(4, Math.floor(padDigits)));
  const codes: string[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const numStr = String(safeStart + i).padStart(safePad, '0');
    const separator = cleanPrefix.endsWith('-') ? '' : '-';
    codes.push(`${cleanPrefix}${separator}${numStr}`);
  }
  return codes;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getFeatureLabel(featureKey: string): string {
  const found = LIBRARY_SEAT_FEATURE_OPTIONS.find((f) => f.key === featureKey);
  return found ? found.label : featureKey;
}

export function getFeatureShortLabel(featureKey: string): string {
  const found = LIBRARY_SEAT_FEATURE_OPTIONS.find((f) => f.key === featureKey);
  return found ? found.shortLabel : featureKey;
}
