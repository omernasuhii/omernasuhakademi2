// FILE: src/lib/utils/study-time.ts
import { STUDY_TOOL_TYPES, type StudyToolType } from '@/lib/types/constants';
import type { StudySessionDoc } from '@/lib/types/domains/academic';
import type { StreakInfo } from '@/lib/types/domains/identity';

export type ExamMetronomePresetKey =
  | 'tyt'
  | 'ayt'
  | 'ydt'
  | 'lgs_sozel'
  | 'lgs_sayisal'
  | 'custom';

export interface ExamMetronomePreset {
  key: ExamMetronomePresetKey;
  totalMinutes: number;
  paceSeconds: number;
  blockMinutes: number;
  totalQuestions: number;
}

export const EXAM_METRONOME_PRESETS: Record<
  ExamMetronomePresetKey,
  ExamMetronomePreset
> = {
  tyt: {
    key: 'tyt',
    totalMinutes: 165,
    paceSeconds: 75,
    blockMinutes: 20,
    totalQuestions: 120,
  },
  ayt: {
    key: 'ayt',
    totalMinutes: 180,
    paceSeconds: 135,
    blockMinutes: 20,
    totalQuestions: 80,
  },
  ydt: {
    key: 'ydt',
    totalMinutes: 120,
    paceSeconds: 90,
    blockMinutes: 20,
    totalQuestions: 80,
  },
  lgs_sozel: {
    key: 'lgs_sozel',
    totalMinutes: 75,
    paceSeconds: 90,
    blockMinutes: 20,
    totalQuestions: 50,
  },
  lgs_sayisal: {
    key: 'lgs_sayisal',
    totalMinutes: 80,
    paceSeconds: 120,
    blockMinutes: 20,
    totalQuestions: 40,
  },
  custom: {
    key: 'custom',
    totalMinutes: 60,
    paceSeconds: 90,
    blockMinutes: 20,
    totalQuestions: 40,
  },
};

export interface ComputeFocusScoreParams {
  toolType: StudyToolType;
  plannedMinutes: number;
  actualSeconds: number;
  distractionCount: number;
}

export interface StudyStatsAggregate {
  todayFocusMinutes: number;
  weeklyFocusMinutes: number;
  distractionCountTotal: number;
  avgFocusScore: number;
  totalSessionsCount: number;
  byToolType: Record<StudyToolType, { count: number; minutes: number }>;
}

export function computeFocusScore(params: ComputeFocusScoreParams): number {
  const safeActualSeconds = Math.max(0, Math.round(params.actualSeconds));
  const safeDistractions = Math.max(0, Math.round(params.distractionCount));
  const safePlannedMinutes = Math.max(0, Math.round(params.plannedMinutes));
  const penalty = safeDistractions * 8;

  let baseScore = 100;
  if (params.toolType !== STUDY_TOOL_TYPES.STOPWATCH && safePlannedMinutes > 0) {
    const actualMinutes = safeActualSeconds / 60;
    const adherenceRatio = Math.min(1, actualMinutes / safePlannedMinutes);
    baseScore = 40 + 60 * adherenceRatio;
  }

  return Math.max(0, Math.min(100, Math.round(baseScore - penalty)));
}

export function computeEarnedXp(
  actualSeconds: number,
  focusScore: number
): number {
  if (!Number.isFinite(actualSeconds) || actualSeconds < 300) {
    return 0;
  }
  const safeScore = Math.max(0, Math.min(100, focusScore));
  const raw = Math.round((actualSeconds / 60) * (safeScore / 100));
  return Math.min(150, Math.max(5, raw));
}

function getPreviousIsoDate(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00`);
  d.setDate(d.getDate() - 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getIsoDateDaysAgo(isoDate: string, daysAgo: number): string {
  const d = new Date(`${isoDate}T12:00:00`);
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeNextStreakInfo(
  current: StreakInfo | null | undefined,
  todayIsoDate: string
): StreakInfo {
  const prevCount = Math.max(0, Math.round(current?.count ?? 0));
  const freezeRights = Math.max(0, Math.round(current?.freezeRights ?? 1));
  const lastActivityDate = current?.lastActivityDate ?? null;

  if (lastActivityDate === todayIsoDate) {
    return {
      count: Math.max(1, prevCount),
      freezeRights,
      lastActivityDate: todayIsoDate,
    };
  }

  const yesterdayIso = getPreviousIsoDate(todayIsoDate);
  if (lastActivityDate === yesterdayIso) {
    return {
      count: prevCount + 1,
      freezeRights,
      lastActivityDate: todayIsoDate,
    };
  }

  return {
    count: 1,
    freezeRights,
    lastActivityDate: todayIsoDate,
  };
}

export function extractSessionMetadataNumbers(
  metadata: Record<string, unknown> | undefined | null
): {
  plannedMinutes: number;
  distractionCount: number;
  dailyTaskId: string | null;
} {
  const safeMeta = metadata ?? {};
  const rawPlanned = Number(safeMeta.plannedMinutes);
  const rawDistraction = Number(safeMeta.distractionCount);
  const rawTaskId =
    typeof safeMeta.dailyTaskId === 'string' && safeMeta.dailyTaskId.trim()
      ? safeMeta.dailyTaskId.trim()
      : null;

  return {
    plannedMinutes:
      Number.isFinite(rawPlanned) && rawPlanned > 0 ? Math.round(rawPlanned) : 0,
    distractionCount:
      Number.isFinite(rawDistraction) && rawDistraction > 0
        ? Math.round(rawDistraction)
        : 0,
    dailyTaskId: rawTaskId,
  };
}

export function aggregateStudyStats(
  sessions: readonly StudySessionDoc[],
  todayIsoDate: string
): StudyStatsAggregate {
  const weekStartIso = getIsoDateDaysAgo(todayIsoDate, 6);
  let todaySeconds = 0;
  let weeklySeconds = 0;
  let distractionCountTotal = 0;
  let focusScoreSum = 0;
  let focusScoreCount = 0;

  const byToolType: Record<StudyToolType, { count: number; minutes: number }> = {
    [STUDY_TOOL_TYPES.POMODORO]: { count: 0, minutes: 0 },
    [STUDY_TOOL_TYPES.STOPWATCH]: { count: 0, minutes: 0 },
    [STUDY_TOOL_TYPES.EXAM_METRONOME]: { count: 0, minutes: 0 },
  };

  for (const session of sessions) {
    const secs = Math.max(0, Math.round(session.durationSeconds || 0));
    const dateKey = session.sessionDate || '';

    if (dateKey === todayIsoDate) {
      todaySeconds += secs;
    }
    if (dateKey >= weekStartIso && dateKey <= todayIsoDate) {
      weeklySeconds += secs;
    }

    const meta = extractSessionMetadataNumbers(session.metadata);
    distractionCountTotal += meta.distractionCount;

    if (typeof session.focusScore === 'number' && Number.isFinite(session.focusScore)) {
      focusScoreSum += session.focusScore;
      focusScoreCount += 1;
    }

    const bucket = byToolType[session.toolType];
    if (bucket) {
      bucket.count += 1;
      bucket.minutes += Math.round(secs / 60);
    }
  }

  return {
    todayFocusMinutes: Math.round(todaySeconds / 60),
    weeklyFocusMinutes: Math.round(weeklySeconds / 60),
    distractionCountTotal,
    avgFocusScore:
      focusScoreCount > 0 ? Math.round(focusScoreSum / focusScoreCount) : 0,
    totalSessionsCount: sessions.length,
    byToolType,
  };
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}
