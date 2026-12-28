// FILE: functions/src/program/nightly-streak-rules.ts
/** Saf gece 23:00 seri, %85 ağırlıklı eşik, seri dondurma ve 5-gün sonuçsuz deneme ceza karar motoru. */

export const NIGHTLY_STREAK_THRESHOLD_PERCENT = 85;
export const OVERDUE_EXAM_PENALTY_DAYS = 5;
export const MAX_STREAK_FREEZE_COUNT = 3;
export const STREAK_FREEZE_EARN_INTERVAL_DAYS = 7;

export type NightlyStreakOutcome =
  | 'already_evaluated' | 'rest_day' | 'streak_incremented' | 'freeze_consumed'
  | 'streak_broken' | 'no_streak' | 'exam_penalty_applied';

export interface StudentStreakState {
  currentStreak: number; longestStreak: number; streakFreezeCount: number;
  lastEvaluatedDateIso: string | null; lastOutcome: NightlyStreakOutcome | null;
  lastWeightedPercent: number; totalExamPenalties: number;
}
export interface ExamAwaitingCandidate {
  programId: string; weekStartIso: string; blockId: string; title: string; status: string;
  awaitingResultSinceIso: string | null; linkedExamResultId: string | null; examPenaltyAppliedAtIso: string | null;
}
export interface OverdueExamPenaltyCandidate {
  programId: string; weekStartIso: string; blockId: string; title: string;
  awaitingResultSinceIso: string; daysWaiting: number;
}
export interface NightlyStreakEvaluationInput {
  todayIstanbulIso: string; previousState: StudentStreakState; hasActiveTasksToday: boolean;
  weightedCompletionPercentToday: number; overdueUnpenalizedExams: readonly OverdueExamPenaltyCandidate[];
  streakThresholdPercent?: number;
}
export interface NightlyStreakEvaluationResult {
  shouldPersist: boolean; outcome: NightlyStreakOutcome; nextState: StudentStreakState;
  earnedFreezeToday: boolean; consumedFreezeToday: boolean;
  penalizedExams: readonly OverdueExamPenaltyCandidate[]; streakBefore: number; streakAfter: number;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const VALID_OUTCOMES = new Set<NightlyStreakOutcome>([
  'already_evaluated', 'rest_day', 'streak_incremented', 'freeze_consumed',
  'streak_broken', 'no_streak', 'exam_penalty_applied',
]);

const isPlainRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

function parseValidIsoToUtcNoonMs(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = ISO_DATE_RE.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt.getTime() : null;
}

function clampNonNegInt(value: unknown, max?: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : 0;
  if (!Number.isFinite(n) || n <= 0) return 0;
  const floored = Math.trunc(n);
  return max !== undefined ? Math.min(max, floored) : floored;
}

function clampPercent1Decimal(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : 0;
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 10) / 10)) : 0;
}

/** Eksik veya bozuk seri nesnesini güvenli ve tutarlı varsayılanlara normalize eder. */
export function normalizeStudentStreakState(raw: unknown): StudentStreakState {
  if (!isPlainRecord(raw)) {
    return {
      currentStreak: 0, longestStreak: 0, streakFreezeCount: 0,
      lastEvaluatedDateIso: null, lastOutcome: null, lastWeightedPercent: 0, totalExamPenalties: 0,
    };
  }
  const currentStreak = clampNonNegInt(raw.currentStreak, 10_000);
  const longestStreak = Math.max(currentStreak, clampNonNegInt(raw.longestStreak, 10_000));
  const streakFreezeCount = clampNonNegInt(raw.streakFreezeCount, MAX_STREAK_FREEZE_COUNT);
  const lastEvaluatedDateIso =
    typeof raw.lastEvaluatedDateIso === 'string' && parseValidIsoToUtcNoonMs(raw.lastEvaluatedDateIso) !== null
      ? raw.lastEvaluatedDateIso.trim() : null;
  const lastOutcome =
    typeof raw.lastOutcome === 'string' && VALID_OUTCOMES.has(raw.lastOutcome as NightlyStreakOutcome)
      ? (raw.lastOutcome as NightlyStreakOutcome) : null;
  return {
    currentStreak, longestStreak, streakFreezeCount, lastEvaluatedDateIso, lastOutcome,
    lastWeightedPercent: clampPercent1Decimal(raw.lastWeightedPercent),
    totalExamPenalties: clampNonNegInt(raw.totalExamPenalties, 10_000),
  };
}

/** İki `YYYY-MM-DD` tarihi arasındaki kesin tam takvim günü farkını UTC öğlen bazlı (DST-bağımsız) hesaplar. */
export function computeCalendarDaysBetweenIso(fromIso: string, toIso: string): number | null {
  const [fromMs, toMs] = [parseValidIsoToUtcNoonMs(fromIso), parseValidIsoToUtcNoonMs(toIso)];
  return fromMs === null || toMs === null ? null : Math.round((toMs - fromMs) / MS_PER_DAY);
}

/** 5+ gündür `awaiting_result` durumunda bekleyen, sonuçsuz ve henüz ceza mührü yememiş deneme bloklarını tespit eder. */
export function findOverdueUnpenalizedExamBlocks(params: {
  candidates: readonly ExamAwaitingCandidate[];
  todayIstanbulIso: string;
  penaltyThresholdDays?: number;
}): OverdueExamPenaltyCandidate[] {
  if (parseValidIsoToUtcNoonMs(params.todayIstanbulIso) === null) return [];
  const threshold =
    typeof params.penaltyThresholdDays === 'number' && Number.isFinite(params.penaltyThresholdDays) && params.penaltyThresholdDays > 0
      ? Math.trunc(params.penaltyThresholdDays) : OVERDUE_EXAM_PENALTY_DAYS;

  const overdue: OverdueExamPenaltyCandidate[] = [];
  for (const item of params.candidates) {
    if (item.status !== 'awaiting_result') continue;
    if (typeof item.linkedExamResultId === 'string' && item.linkedExamResultId.trim().length > 0) continue;
    if (typeof item.examPenaltyAppliedAtIso === 'string' && item.examPenaltyAppliedAtIso.trim().length > 0) continue;
    if (!item.awaitingResultSinceIso) continue;
    const daysWaiting = computeCalendarDaysBetweenIso(item.awaitingResultSinceIso, params.todayIstanbulIso);
    if (daysWaiting === null || daysWaiting < threshold) continue;
    overdue.push({
      programId: item.programId, weekStartIso: item.weekStartIso, blockId: item.blockId,
      title: item.title, awaitingResultSinceIso: item.awaitingResultSinceIso.trim(), daysWaiting,
    });
  }
  return overdue;
}

/** Gece 23:00 öğrenci seri, %85 ağırlıklı eşik, dondurma ve 5-gün deneme ceza kararını saf biçimde üretir. */
export function evaluateStudentNightlyStreak(input: NightlyStreakEvaluationInput): NightlyStreakEvaluationResult {
  const prev = normalizeStudentStreakState(input.previousState);
  const todayIso = input.todayIstanbulIso.trim();
  const pct = clampPercent1Decimal(input.weightedCompletionPercentToday);
  const threshold =
    typeof input.streakThresholdPercent === 'number' && Number.isFinite(input.streakThresholdPercent)
      ? input.streakThresholdPercent : NIGHTLY_STREAK_THRESHOLD_PERCENT;

  if (prev.lastEvaluatedDateIso === todayIso) {
    return {
      shouldPersist: false, outcome: 'already_evaluated', nextState: prev,
      earnedFreezeToday: false, consumedFreezeToday: false, penalizedExams: [],
      streakBefore: prev.currentStreak, streakAfter: prev.currentStreak,
    };
  }

  if (input.overdueUnpenalizedExams.length > 0) {
    const penalizedExams = [...input.overdueUnpenalizedExams];
    const nextState: StudentStreakState = {
      currentStreak: 0, longestStreak: prev.longestStreak, streakFreezeCount: prev.streakFreezeCount,
      lastEvaluatedDateIso: todayIso, lastOutcome: 'exam_penalty_applied', lastWeightedPercent: pct,
      totalExamPenalties: prev.totalExamPenalties + penalizedExams.length,
    };
    return {
      shouldPersist: true, outcome: 'exam_penalty_applied', nextState,
      earnedFreezeToday: false, consumedFreezeToday: false, penalizedExams,
      streakBefore: prev.currentStreak, streakAfter: 0,
    };
  }

  if (!input.hasActiveTasksToday) {
    return {
      shouldPersist: true, outcome: 'rest_day',
      nextState: { ...prev, lastEvaluatedDateIso: todayIso, lastOutcome: 'rest_day', lastWeightedPercent: pct },
      earnedFreezeToday: false, consumedFreezeToday: false, penalizedExams: [],
      streakBefore: prev.currentStreak, streakAfter: prev.currentStreak,
    };
  }

  if (pct >= threshold) {
    const nextStreak = prev.currentStreak + 1;
    const earnedFreezeToday =
      nextStreak % STREAK_FREEZE_EARN_INTERVAL_DAYS === 0 && prev.streakFreezeCount < MAX_STREAK_FREEZE_COUNT;
    const nextState: StudentStreakState = {
      currentStreak: nextStreak, longestStreak: Math.max(prev.longestStreak, nextStreak),
      streakFreezeCount: earnedFreezeToday ? prev.streakFreezeCount + 1 : prev.streakFreezeCount,
      lastEvaluatedDateIso: todayIso, lastOutcome: 'streak_incremented', lastWeightedPercent: pct,
      totalExamPenalties: prev.totalExamPenalties,
    };
    return {
      shouldPersist: true, outcome: 'streak_incremented', nextState,
      earnedFreezeToday, consumedFreezeToday: false, penalizedExams: [],
      streakBefore: prev.currentStreak, streakAfter: nextStreak,
    };
  }

  if (prev.currentStreak > 0 && prev.streakFreezeCount > 0) {
    const nextState: StudentStreakState = {
      currentStreak: prev.currentStreak, longestStreak: prev.longestStreak,
      streakFreezeCount: prev.streakFreezeCount - 1, lastEvaluatedDateIso: todayIso,
      lastOutcome: 'freeze_consumed', lastWeightedPercent: pct, totalExamPenalties: prev.totalExamPenalties,
    };
    return {
      shouldPersist: true, outcome: 'freeze_consumed', nextState,
      earnedFreezeToday: false, consumedFreezeToday: true, penalizedExams: [],
      streakBefore: prev.currentStreak, streakAfter: prev.currentStreak,
    };
  }

  const outcome: NightlyStreakOutcome = prev.currentStreak > 0 ? 'streak_broken' : 'no_streak';
  const nextState: StudentStreakState = {
    currentStreak: 0, longestStreak: prev.longestStreak, streakFreezeCount: prev.streakFreezeCount,
    lastEvaluatedDateIso: todayIso, lastOutcome: outcome, lastWeightedPercent: pct,
    totalExamPenalties: prev.totalExamPenalties,
  };
  return {
    shouldPersist: true, outcome, nextState,
    earnedFreezeToday: false, consumedFreezeToday: false, penalizedExams: [],
    streakBefore: prev.currentStreak, streakAfter: 0,
  };
}
