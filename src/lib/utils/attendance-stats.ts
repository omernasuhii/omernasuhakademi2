// FILE: src/lib/utils/attendance-stats.ts
import type { TurnstileLogDoc } from '@/lib/types/domains/institution-publisher';
import type { FirestoreTimestamp } from '@/lib/types/primitives';

export interface TurnstileOrgBreakdown {
  orgId: string | null;
  entryCount: number;
  exitCount: number;
  totalMinutes: number;
  visitDaysCount: number;
}

export interface TurnstileAttendanceSummary {
  totalLogs: number;
  totalEntries: number;
  totalExits: number;
  lateEntryCount: number;
  weeklyVisitDays: number;
  monthlyVisitDays: number;
  totalMinutesLast7Days: number;
  totalMinutesLast30Days: number;
  averageStayMinutes: number;
  currentlyInside: boolean;
  lastEventAtMs: number | null;
  lastEventDirection: 'in' | 'out' | null;
  lastEventOrgId: string | null;
  orgBreakdown: TurnstileOrgBreakdown[];
}

/**
 * Maksimum tek oturum süresi (14 saat = 840 dk):
 * Çıkış turnikesinden okutmayı unutan öğrencide astronomik süre oluşmasını engeller.
 */
const MAX_PAIRED_STAY_MINUTES = 840;

/**
 * Öğrencinin "Şu An Kurumda" kabul edileceği maksimum son giriş penceresi (12 saat).
 */
const CURRENTLY_INSIDE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function extractTimestampMs(
  ts: FirestoreTimestamp | Date | number | string | null | undefined
): number | null {
  if (ts === null || ts === undefined) return null;
  if (typeof ts === 'number') {
    return Number.isFinite(ts) ? ts : null;
  }
  if (ts instanceof Date) {
    const ms = ts.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof ts === 'string') {
    const ms = Date.parse(ts);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof ts === 'object') {
    const candidate = ts as {
      toMillis?: () => number;
      seconds?: number;
      _seconds?: number;
    };
    if (typeof candidate.toMillis === 'function') {
      const ms = candidate.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof candidate.seconds === 'number') {
      return candidate.seconds * 1000;
    }
    if (typeof candidate._seconds === 'number') {
      return candidate._seconds * 1000;
    }
  }
  return null;
}

function toUtcDateKey(ms: number): string {
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatMinutesToHoursText(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe < 60) {
    return `${safe} dk`;
  }
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hours} sa ${mins} dk` : `${hours} sa`;
}

/**
 * Saf Fonksiyon: `turnstile_logs` kayıtlarından veli gözlem ekranı için
 * haftalık/aylık devam günlerini, eşleştirilmiş kurumda kalış dakikalarını,
 * geç kalma sayısını ve anlık içeride/dışarıda durumunu hesaplar.
 */
export function computeTurnstileAttendanceSummary(
  logs: ReadonlyArray<
    Pick<TurnstileLogDoc, 'direction' | 'occurredAt' | 'orgId' | 'isLate'>
  >,
  nowMs: number = Date.now()
): TurnstileAttendanceSummary {
  if (logs.length === 0) {
    return {
      totalLogs: 0,
      totalEntries: 0,
      totalExits: 0,
      lateEntryCount: 0,
      weeklyVisitDays: 0,
      monthlyVisitDays: 0,
      totalMinutesLast7Days: 0,
      totalMinutesLast30Days: 0,
      averageStayMinutes: 0,
      currentlyInside: false,
      lastEventAtMs: null,
      lastEventDirection: null,
      lastEventOrgId: null,
      orgBreakdown: [],
    };
  }

  const normalized = logs
    .map((log) => ({
      direction: log.direction,
      orgId: log.orgId ?? null,
      isLate: Boolean(log.isLate),
      atMs: extractTimestampMs(log.occurredAt),
    }))
    .filter(
      (
        item
      ): item is {
        direction: 'in' | 'out';
        orgId: string | null;
        isLate: boolean;
        atMs: number;
      } => item.atMs !== null
    )
    .sort((a, b) => a.atMs - b.atMs);

  if (normalized.length === 0) {
    return {
      totalLogs: logs.length,
      totalEntries: 0,
      totalExits: 0,
      lateEntryCount: 0,
      weeklyVisitDays: 0,
      monthlyVisitDays: 0,
      totalMinutesLast7Days: 0,
      totalMinutesLast30Days: 0,
      averageStayMinutes: 0,
      currentlyInside: false,
      lastEventAtMs: null,
      lastEventDirection: null,
      lastEventOrgId: null,
      orgBreakdown: [],
    };
  }

  const last7CutoffMs = nowMs - 7 * 86_400_000;
  const last30CutoffMs = nowMs - 30 * 86_400_000;

  const weeklyDays = new Set<string>();
  const monthlyDays = new Set<string>();

  interface OrgAcc {
    orgId: string | null;
    entryCount: number;
    exitCount: number;
    totalMinutes: number;
    days: Set<string>;
    openEntryAtMs: number | null;
  }

  const orgMap = new Map<string, OrgAcc>();

  let totalEntries = 0;
  let totalExits = 0;
  let lateEntryCount = 0;
  let totalMinutesLast7Days = 0;
  let totalMinutesLast30Days = 0;
  let pairedSessionCount = 0;
  let pairedTotalMinutes = 0;

  const getOrgAcc = (orgId: string | null): OrgAcc => {
    const key = orgId ?? '__unassigned__';
    const existing = orgMap.get(key);
    if (existing) return existing;
    const created: OrgAcc = {
      orgId,
      entryCount: 0,
      exitCount: 0,
      totalMinutes: 0,
      days: new Set<string>(),
      openEntryAtMs: null,
    };
    orgMap.set(key, created);
    return created;
  };

  for (const item of normalized) {
    const acc = getOrgAcc(item.orgId);
    const dayKey = toUtcDateKey(item.atMs);

    if (item.direction === 'in') {
      totalEntries += 1;
      acc.entryCount += 1;
      if (item.isLate) {
        lateEntryCount += 1;
      }
      acc.days.add(dayKey);
      if (item.atMs >= last7CutoffMs) {
        weeklyDays.add(dayKey);
      }
      if (item.atMs >= last30CutoffMs) {
        monthlyDays.add(dayKey);
      }
      acc.openEntryAtMs = item.atMs;
    } else if (item.direction === 'out') {
      totalExits += 1;
      acc.exitCount += 1;

      if (acc.openEntryAtMs !== null && item.atMs > acc.openEntryAtMs) {
        const diffMin = Math.round((item.atMs - acc.openEntryAtMs) / 60_000);
        if (diffMin > 0 && diffMin <= MAX_PAIRED_STAY_MINUTES) {
          acc.totalMinutes += diffMin;
          pairedSessionCount += 1;
          pairedTotalMinutes += diffMin;
          if (item.atMs >= last7CutoffMs) {
            totalMinutesLast7Days += diffMin;
          }
          if (item.atMs >= last30CutoffMs) {
            totalMinutesLast30Days += diffMin;
          }
        }
        acc.openEntryAtMs = null;
      }
    }
  }

  const lastEvent = normalized[normalized.length - 1] ?? null;
  const currentlyInside =
    lastEvent !== null &&
    lastEvent.direction === 'in' &&
    nowMs - lastEvent.atMs >= 0 &&
    nowMs - lastEvent.atMs <= CURRENTLY_INSIDE_MAX_AGE_MS;

  const orgBreakdown: TurnstileOrgBreakdown[] = Array.from(orgMap.values())
    .map((acc) => ({
      orgId: acc.orgId,
      entryCount: acc.entryCount,
      exitCount: acc.exitCount,
      totalMinutes: acc.totalMinutes,
      visitDaysCount: acc.days.size,
    }))
    .sort((a, b) => b.entryCount - a.entryCount);

  return {
    totalLogs: normalized.length,
    totalEntries,
    totalExits,
    lateEntryCount,
    weeklyVisitDays: weeklyDays.size,
    monthlyVisitDays: monthlyDays.size,
    totalMinutesLast7Days,
    totalMinutesLast30Days,
    averageStayMinutes:
      pairedSessionCount > 0
        ? Math.round(pairedTotalMinutes / pairedSessionCount)
        : 0,
    currentlyInside,
    lastEventAtMs: lastEvent?.atMs ?? null,
    lastEventDirection: lastEvent?.direction ?? null,
    lastEventOrgId: lastEvent?.orgId ?? null,
    orgBreakdown,
  };
}
