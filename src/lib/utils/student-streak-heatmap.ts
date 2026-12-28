// FILE: src/lib/utils/student-streak-heatmap.ts
import type { DailyProgramDoc, DailyProgramTask } from '@/lib/types/domains/academic';
import type { SecretStreakStatus, StreakInfo } from '@/lib/types/domains/identity';
import type { ISODateString } from '@/lib/types/primitives';

export const STREAK_MIN_COMPLETION_PERCENT = 85;
export const STREAK_FREEZE_EARN_INTERVAL_DAYS = 7;
export const STREAK_MAX_FREEZE_COUNT = 3;
export const EXAM_RESULT_PENALTY_DAYS = 5;

const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface IstanbulDateParts {
  todayIso: ISODateString;
  yesterdayIso: ISODateString;
  tomorrowIso: ISODateString;
  weekStartIso: ISODateString;
  weekEndIso: ISODateString;
  istanbulHour: number;
}

export interface AcademicYearBounds {
  startIso: ISODateString;
  endIso: ISODateString;
  startYear: number;
  endYear: number;
  label: string;
}

export type DailyHeatmapStatus = 'completed' | 'frozen' | 'missed' | 'rest' | 'future';
export type HeatmapIntensity = 0 | 1 | 2 | 3 | 4;

export interface DailyActivitySummary {
  completionPercent: number;
  completedTasks: number;
  totalTasks: number;
  status?: 'completed' | 'frozen' | 'missed' | 'rest';
}

export interface ContributionGridCell {
  dateIso: ISODateString;
  weekdayIndex: number; // 0 = Pzt .. 6 = Paz
  intensity: HeatmapIntensity;
  completionPercent: number;
  completedTasks: number;
  totalTasks: number;
  status: DailyHeatmapStatus;
  inAcademicYear: boolean;
}

export interface ContributionMonthLabel {
  monthIndex: number; // 0..11
  label: string;
  weekColumnIndex: number;
}

export interface AcademicContributionGrid {
  bounds: AcademicYearBounds;
  weeks: ContributionGridCell[][];
  monthLabels: ContributionMonthLabel[];
  totalActiveDays: number;
  totalFrozenDays: number;
  totalCompletedTasks: number;
}

export interface PendingExamTaskItem {
  programId: string;
  programDate: ISODateString;
  taskId: string;
  title: string;
  subjectId: string | null;
  resourceId: string | null;
  daysElapsed: number;
  isOverduePenalty: boolean;
}

export interface PendingExamEvaluation {
  warningPendingExams: PendingExamTaskItem[];
  overduePenaltyExams: PendingExamTaskItem[];
}

export interface EnteredExamLookup {
  taskIds?: ReadonlySet<string> | readonly string[];
  examResultIds?: ReadonlySet<string> | readonly string[];
  examDates?: ReadonlySet<string> | readonly string[];
  resourceDateKeys?: ReadonlySet<string> | readonly string[];
}

export type TodayTaskBadgeState = 'normal' | 'completed' | 'awaiting_result';

export interface TodayTaskDisplayItem {
  task: DailyProgramTask;
  badgeState: TodayTaskBadgeState;
  isExamTask: boolean;
}

export interface TodayTaskSummary {
  isPublished: boolean;
  completedCount: number;
  totalCount: number;
  successRatePercent: number;
  items: TodayTaskDisplayItem[];
}

export interface StreakDayInput {
  dateIso: ISODateString;
  totalTasks: number;
  completedTasks: number;
  completionPercent: number;
}

export interface StreakProgressionInput {
  initialStreak: number;
  initialLongestStreak: number;
  initialFreezeCount: number;
  initialFrozenDates?: readonly ISODateString[];
  days: readonly StreakDayInput[];
  hasOverdueExamPenalty?: boolean;
}

export interface StreakProgressionResult {
  currentStreak: number;
  longestStreak: number;
  freezeCount: number;
  frozenDates: ISODateString[];
  lastProcessedDate: ISODateString | null;
  streakResetByExamPenalty: boolean;
}

export interface XpRuleItem {
  key: string;
  label: string;
  xpText: string;
  description: string;
}

export const DEFAULT_XP_RULES: readonly XpRuleItem[] = [
  {
    key: 'general_exam_analysis',
    label: 'Genel Deneme Analizi',
    xpText: '+150 XP',
    description: 'Genel deneme sonucunu girip eksiklerini analiz ettiğinde kazanılır.',
  },
  {
    key: 'branch_exam_analysis',
    label: 'Branş Deneme Analizi',
    xpText: '+40 XP',
    description: 'Ders bazlı branş denemesi sonucunu kaydettiğinde kazanılır.',
  },
  {
    key: 'question_bank_task',
    label: 'Soru Bankası Çalışması',
    xpText: '+10–20 XP',
    description: 'Kitap ve soru bankası test hedeflerini tamamladığında kazanılır.',
  },
  {
    key: 'daily_task_completion',
    label: 'Günlük Görev Tamamlama',
    xpText: '+15 XP',
    description: 'Programındaki günlük çalışma görevlerini bitirdiğinde kazanılır.',
  },
  {
    key: 'ai_assistant_chat',
    label: 'AI Asistan Sohbeti',
    xpText: '+2 XP',
    description: 'Yapay zekâ çalışma koçuna soru sorduğunda ve aktif çalıştığında kazanılır.',
  },
];

const TURKISH_SHORT_MONTHS = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
] as const;

export function parseIsoDateToUtcMs(iso: string): number {
  const parts = iso.slice(0, 10).split('-').map((n) => Number(n));
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return Date.UTC(y, m - 1, d);
}

export function formatUtcMsToIsoDate(utcMs: number): ISODateString {
  return new Date(utcMs).toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, deltaDays: number): ISODateString {
  return formatUtcMsToIsoDate(parseIsoDateToUtcMs(iso) + deltaDays * DAY_MS);
}

export function diffDaysIso(earlierIso: string, laterIso: string): number {
  return Math.round(
    (parseIsoDateToUtcMs(laterIso) - parseIsoDateToUtcMs(earlierIso)) / DAY_MS
  );
}

/**
 * Europe/Istanbul (kalıcı UTC+3) saat dilimine göre gün/hafta sınırlarını üretir.
 */
export function getIstanbulDateParts(nowMs = Date.now()): IstanbulDateParts {
  const istanbulDate = new Date(nowMs + ISTANBUL_OFFSET_MS);
  const todayIso = istanbulDate.toISOString().slice(0, 10);
  const istanbulHour = istanbulDate.getUTCHours();
  const jsDay = istanbulDate.getUTCDay(); // 0=Paz, 1=Pzt..6=Cmt
  const mondayOffset = jsDay === 0 ? 6 : jsDay - 1;
  const weekStartIso = addDaysIso(todayIso, -mondayOffset);
  const weekEndIso = addDaysIso(weekStartIso, 6);

  return {
    todayIso,
    yesterdayIso: addDaysIso(todayIso, -1),
    tomorrowIso: addDaysIso(todayIso, 1),
    weekStartIso,
    weekEndIso,
    istanbulHour,
  };
}

/**
 * Aktif akademik yıl sınırlarını her zaman 1 Temmuz – 30 Haziran olarak hesaplar.
 */
export function getAcademicYearBounds(referenceDate: Date | string = new Date()): AcademicYearBounds {
  let year: number;
  let month1To12: number;

  if (typeof referenceDate === 'string') {
    const clean = referenceDate.slice(0, 10);
    const parts = clean.split('-').map(Number);
    year = parts[0] || new Date().getUTCFullYear();
    month1To12 = parts[1] || 7;
  } else {
    const ist = new Date(referenceDate.getTime() + ISTANBUL_OFFSET_MS);
    year = ist.getUTCFullYear();
    month1To12 = ist.getUTCMonth() + 1;
  }

  const startYear = month1To12 >= 7 ? year : year - 1;
  const endYear = startYear + 1;

  return {
    startIso: `${startYear}-07-01`,
    endIso: `${endYear}-06-30`,
    startYear,
    endYear,
    label: `${startYear}–${endYear} Akademik Yılı`,
  };
}

export function resolveHeatmapIntensity(completionPercent: number): HeatmapIntensity {
  if (!Number.isFinite(completionPercent) || completionPercent <= 0) {
    return 0;
  }
  if (completionPercent < 40) return 1;
  if (completionPercent < 70) return 2;
  if (completionPercent < STREAK_MIN_COMPLETION_PERCENT) return 3;
  return 4;
}

/**
 * 1 Temmuz – 30 Haziran tam akademik yıl katkı ızgarasını (Pzt–Paz haftalık sütunlar) üretir.
 */
export function buildAcademicContributionGrid(
  dailyActivityMap: Record<string, DailyActivitySummary>,
  bounds: AcademicYearBounds = getAcademicYearBounds(),
  todayIso: ISODateString = getIstanbulDateParts().todayIso
): AcademicContributionGrid {
  const startMs = parseIsoDateToUtcMs(bounds.startIso);
  const endMs = parseIsoDateToUtcMs(bounds.endIso);

  const startDate = new Date(startMs);
  const startJsDay = startDate.getUTCDay(); // 0=Paz..6=Cmt
  const startMondayOffset = startJsDay === 0 ? 6 : startJsDay - 1;
  const gridStartMs = startMs - startMondayOffset * DAY_MS;

  const endDate = new Date(endMs);
  const endJsDay = endDate.getUTCDay();
  const endSundayPadding = endJsDay === 0 ? 0 : 7 - endJsDay;
  const gridEndMs = endMs + endSundayPadding * DAY_MS;

  const weeks: ContributionGridCell[][] = [];
  const monthLabels: ContributionMonthLabel[] = [];
  const seenMonthKeys = new Set<string>();

  let totalActiveDays = 0;
  let totalFrozenDays = 0;
  let totalCompletedTasks = 0;

  let cursorMs = gridStartMs;
  let weekIdx = 0;

  while (cursorMs <= gridEndMs) {
    const weekCells: ContributionGridCell[] = [];
    for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
      const cellMs = cursorMs + dayOfWeek * DAY_MS;
      const dateIso = formatUtcMsToIsoDate(cellMs);
      const inAcademicYear = cellMs >= startMs && cellMs <= endMs;

      if (inAcademicYear) {
        const monthKey = dateIso.slice(0, 7);
        if (!seenMonthKeys.has(monthKey)) {
          seenMonthKeys.add(monthKey);
          const monthIdx = Number(dateIso.slice(5, 7)) - 1;
          monthLabels.push({
            monthIndex: monthIdx,
            label: TURKISH_SHORT_MONTHS[monthIdx] ?? '',
            weekColumnIndex: weekIdx,
          });
        }
      }

      const entry = inAcademicYear ? dailyActivityMap[dateIso] : undefined;
      let status: DailyHeatmapStatus = 'rest';
      let completionPercent = 0;
      let completedTasks = 0;
      let totalTasks = 0;
      let intensity: HeatmapIntensity = 0;

      if (!inAcademicYear) {
        status = 'rest';
      } else if (dateIso > todayIso) {
        status = 'future';
      } else if (entry) {
        completionPercent = Math.max(0, Math.min(100, Math.round(entry.completionPercent)));
        completedTasks = Math.max(0, Math.round(entry.completedTasks));
        totalTasks = Math.max(0, Math.round(entry.totalTasks));
        totalCompletedTasks += completedTasks;

        if (entry.status === 'frozen') {
          status = 'frozen';
          totalFrozenDays += 1;
          intensity = resolveHeatmapIntensity(completionPercent);
        } else if (totalTasks === 0) {
          status = 'rest';
          intensity = 0;
        } else if (completionPercent >= STREAK_MIN_COMPLETION_PERCENT) {
          status = 'completed';
          totalActiveDays += 1;
          intensity = 4;
        } else if (completedTasks > 0) {
          status = entry.status ?? 'missed';
          totalActiveDays += 1;
          intensity = resolveHeatmapIntensity(completionPercent);
        } else {
          status = 'missed';
          intensity = 0;
        }
      }

      weekCells.push({
        dateIso,
        weekdayIndex: dayOfWeek,
        intensity,
        completionPercent,
        completedTasks,
        totalTasks,
        status,
        inAcademicYear,
      });
    }

    weeks.push(weekCells);
    cursorMs += 7 * DAY_MS;
    weekIdx += 1;
  }

  return {
    bounds,
    weeks,
    monthLabels,
    totalActiveDays,
    totalFrozenDays,
    totalCompletedTasks,
  };
}

export function isExamDailyTask(task: Pick<DailyProgramTask, 'type' | 'taskTypeCode' | 'metricType'>): boolean {
  const tokens = [task.type, task.taskTypeCode, task.metricType]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  return tokens.some(
    (t) =>
      t === 'exam' ||
      t === 'mock_exam' ||
      t === 'branch_exam' ||
      t === 'general_exam' ||
      t.includes('deneme') ||
      t.includes('exam')
  );
}

function toStringSet(input?: ReadonlySet<string> | readonly string[]): Set<string> {
  if (!input) return new Set<string>();
  return input instanceof Set ? new Set(input) : new Set(input);
}

function hasMatchingExamResult(
  programDate: ISODateString,
  task: DailyProgramTask,
  taskIds: Set<string>,
  resultIds: Set<string>,
  examDates: Set<string>,
  resourceDateKeys: Set<string>
): boolean {
  if (task.id && taskIds.has(task.id)) return true;
  if (task.examResultId && resultIds.has(task.examResultId)) return true;
  if (task.resourceId && resourceDateKeys.has(`${task.resourceId}_${programDate}`)) {
    return true;
  }
  if (examDates.has(programDate)) return true;

  // Öğrenci deneme sonucunu 1..5 gün sonra girmiş olabilir; aynı penceredeki tarihi kontrol et
  for (let offset = 1; offset <= EXAM_RESULT_PENALTY_DAYS; offset += 1) {
    const checkDate = addDaysIso(programDate, offset);
    if (task.resourceId && resourceDateKeys.has(`${task.resourceId}_${checkDate}`)) {
      return true;
    }
    if (examDates.has(checkDate)) {
      return true;
    }
  }
  return false;
}

/**
 * Sonuç bekleyen deneme görevlerini 1..5 gün (Sarı Uyarı) ve >5 gün (Kırmızı Ceza) kovalarına ayırır.
 */
export function evaluatePendingExamTasks(
  programs: readonly Pick<DailyProgramDoc, 'id' | 'programDate' | 'isPublished' | 'tasks'>[],
  enteredLookup: EnteredExamLookup | readonly string[],
  todayIso: ISODateString = getIstanbulDateParts().todayIso
): PendingExamEvaluation {
  const normalizedLookup: EnteredExamLookup = Array.isArray(enteredLookup)
    ? { taskIds: enteredLookup, examDates: enteredLookup }
    : (enteredLookup as EnteredExamLookup);

  const taskIds = toStringSet(normalizedLookup.taskIds);
  const resultIds = toStringSet(normalizedLookup.examResultIds);
  const examDates = toStringSet(normalizedLookup.examDates);
  const resourceDateKeys = toStringSet(normalizedLookup.resourceDateKeys);

  const warningPendingExams: PendingExamTaskItem[] = [];
  const overduePenaltyExams: PendingExamTaskItem[] = [];

  for (const prog of programs) {
    if (!prog || !prog.isPublished || !prog.programDate) continue;
    const daysElapsed = diffDaysIso(prog.programDate, todayIso);
    if (daysElapsed < 1) continue;

    const tasks = Array.isArray(prog.tasks) ? prog.tasks : [];
    for (const task of tasks) {
      if (!isExamDailyTask(task)) continue;

      const hasResult = hasMatchingExamResult(
        prog.programDate,
        task,
        taskIds,
        resultIds,
        examDates,
        resourceDateKeys
      );
      if (hasResult) continue;

      const item: PendingExamTaskItem = {
        programId: prog.id,
        programDate: prog.programDate,
        taskId: task.id,
        title: task.title?.trim() || 'Deneme Sınavı',
        subjectId: task.subjectId ?? null,
        resourceId: task.resourceId ?? null,
        daysElapsed,
        isOverduePenalty: daysElapsed > EXAM_RESULT_PENALTY_DAYS,
      };

      if (daysElapsed > EXAM_RESULT_PENALTY_DAYS) {
        overduePenaltyExams.push(item);
      } else {
        warningPendingExams.push(item);
      }
    }
  }

  return {
    warningPendingExams,
    overduePenaltyExams,
  };
}

/**
 * Saf Seri, Dondurma Hakkı (her 7 günde 1, tavan 3) ve >5 gün deneme cezası hesaplayıcısı.
 */
export function evaluateStreakProgression(
  input: StreakProgressionInput
): StreakProgressionResult {
  let currentStreak = Math.max(0, Math.floor(input.initialStreak));
  let longestStreak = Math.max(currentStreak, Math.floor(input.initialLongestStreak));
  let freezeCount = Math.max(
    0,
    Math.min(STREAK_MAX_FREEZE_COUNT, Math.floor(input.initialFreezeCount))
  );
  const frozenDatesSet = new Set<ISODateString>(input.initialFrozenDates ?? []);
  let lastProcessedDate: ISODateString | null = null;

  const sortedDays = [...input.days].sort((a, b) => a.dateIso.localeCompare(b.dateIso));

  for (const day of sortedDays) {
    lastProcessedDate = day.dateIso;
    if (day.totalTasks <= 0) {
      // Görev atanmamış dinlenme gününde seri bozulmaz
      continue;
    }

    if (day.completionPercent >= STREAK_MIN_COMPLETION_PERCENT) {
      currentStreak += 1;
      if (currentStreak > longestStreak) {
        longestStreak = currentStreak;
      }
      if (currentStreak % STREAK_FREEZE_EARN_INTERVAL_DAYS === 0) {
        freezeCount = Math.min(STREAK_MAX_FREEZE_COUNT, freezeCount + 1);
      }
    } else if (freezeCount > 0) {
      freezeCount -= 1;
      frozenDatesSet.add(day.dateIso);
    } else {
      currentStreak = 0;
    }
  }

  let streakResetByExamPenalty = false;
  if (input.hasOverdueExamPenalty) {
    if (currentStreak > 0) {
      streakResetByExamPenalty = true;
    }
    currentStreak = 0;
  }

  return {
    currentStreak,
    longestStreak,
    freezeCount,
    frozenDates: Array.from(frozenDatesSet).sort(),
    lastProcessedDate,
    streakResetByExamPenalty,
  };
}

export function evaluateSecretStreak(
  weeklyExamCount: number,
  weeklyAiQuestionCount: number,
  weekStartIso?: ISODateString
): SecretStreakStatus {
  const safeExams = Math.max(0, Math.floor(weeklyExamCount));
  const safeAi = Math.max(0, Math.floor(weeklyAiQuestionCount));
  return {
    isActive: safeExams >= 1 && safeAi >= 1,
    weeklyExamCount: safeExams,
    weeklyAiQuestionCount: safeAi,
    weekStartIso,
  };
}

/**
 * Bugünün görevlerini ve her görev için durum rozetini hesaplar.
 */
export function computeTodayTaskSummary(
  todayProgram: DailyProgramDoc | null | undefined,
  enteredLookup?: EnteredExamLookup
): TodayTaskSummary {
  if (!todayProgram || !todayProgram.isPublished) {
    return {
      isPublished: false,
      completedCount: 0,
      totalCount: 0,
      successRatePercent: 0,
      items: [],
    };
  }

  const tasks = Array.isArray(todayProgram.tasks) ? todayProgram.tasks : [];
  const taskIds = toStringSet(enteredLookup?.taskIds);
  const resultIds = toStringSet(enteredLookup?.examResultIds);
  const examDates = toStringSet(enteredLookup?.examDates);
  const resourceDateKeys = toStringSet(enteredLookup?.resourceDateKeys);

  let completedCount = 0;
  const items: TodayTaskDisplayItem[] = tasks.map((task) => {
    const examFlag = isExamDailyTask(task);
    const hasResult = examFlag
      ? hasMatchingExamResult(
          todayProgram.programDate,
          task,
          taskIds,
          resultIds,
          examDates,
          resourceDateKeys
        )
      : true;

    let badgeState: TodayTaskBadgeState = 'normal';
    if (task.status === 'missed_no_result') {
      badgeState = 'normal';
    } else if (examFlag && task.isDone && !hasResult) {
      badgeState = 'awaiting_result';
    } else if (task.isDone) {
      badgeState = 'completed';
    }

    if (task.isDone && task.status !== 'missed_no_result') {
      completedCount += 1;
    }

    return {
      task,
      badgeState,
      isExamTask: examFlag,
    };
  });

  const totalCount = items.length;
  const successRatePercent =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return {
    isPublished: true,
    completedCount,
    totalCount,
    successRatePercent,
    items,
  };
}

export function normalizeStreakInfo(raw?: StreakInfo | null): {
  currentStreak: number;
  longestStreak: number;
  freezeCount: number;
  lastStreakCalculatedDate: ISODateString | null;
  frozenDates: ISODateString[];
  secretStreak: SecretStreakStatus;
} {
  const currentStreak = Math.max(
    0,
    Math.floor(raw?.currentStreak ?? raw?.count ?? 0)
  );
  const longestStreak = Math.max(
    currentStreak,
    Math.floor(raw?.longestStreak ?? currentStreak)
  );
  const freezeCount = Math.max(
    0,
    Math.min(
      STREAK_MAX_FREEZE_COUNT,
      Math.floor(raw?.freezeCount ?? raw?.freezeRights ?? 0)
    )
  );
  const lastStreakCalculatedDate =
    raw?.lastStreakCalculatedDate ?? raw?.lastActivityDate ?? null;
  const frozenDates = Array.isArray(raw?.frozenDates)
    ? raw.frozenDates.filter((d): d is string => typeof d === 'string')
    : [];
  const secretStreak = raw?.secretStreak
    ? evaluateSecretStreak(
        raw.secretStreak.weeklyExamCount,
        raw.secretStreak.weeklyAiQuestionCount,
        raw.secretStreak.weekStartIso
      )
    : evaluateSecretStreak(0, 0);

  return {
    currentStreak,
    longestStreak,
    freezeCount,
    lastStreakCalculatedDate,
    frozenDates,
    secretStreak,
  };
}
