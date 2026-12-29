// FILE: src/lib/utils/program-calculations.ts
import { toFiniteNumber } from './firestore-safe';
import { resolveRollingWindowDescriptor, type ProgramDayOfWeek } from './weekly-program-calendar';
import type { ProgramBlockStatus, ProgramBlockType, WeeklyProgramBlock } from './weekly-program-engine';

export type TaskMeasurementMode = 'numeric' | 'boolean';
export type TaskNumericUnit = 'questions' | 'minutes' | 'pages' | 'videos';
export type ExtendedProgramBlockStatus = ProgramBlockStatus | 'awaiting_result';

export interface DynamicProgramTaskTypeConfig {
  id: string;
  labelTr: string;
  measurementMode: TaskMeasurementMode;
  numericUnit?: TaskNumericUnit | null;
  defaultWeight: number;
  requiresExamResultOnComplete: boolean;
  countsTowardStreak: boolean;
}

export interface ExtendedWeeklyProgramBlock extends Omit<WeeklyProgramBlock, 'status'> {
  status: ExtendedProgramBlockStatus;
  taskTypeId?: string | null;
  measurementMode?: TaskMeasurementMode | null;
  weight?: number | null;
  bookId?: string | null;
  bookTitle?: string | null;
  spacedRepetitionEnabled?: boolean;
  spacedRepetitionSourceBlockId?: string | null;
  spacedRepetitionOffsetDays?: number | null;
  awaitingResultSinceIso?: string | null;
  linkedExamResultId?: string | null;
}

export const DEFAULT_PROGRAM_TASK_TYPES: Readonly<Record<ProgramBlockType, DynamicProgramTaskTypeConfig>> = {
  study: { id: 'study', labelTr: 'Konu Çalışması', measurementMode: 'numeric', numericUnit: 'minutes', defaultWeight: 1.2, requiresExamResultOnComplete: false, countsTowardStreak: true },
  question_practice: { id: 'question_practice', labelTr: 'Soru Çözümü', measurementMode: 'numeric', numericUnit: 'questions', defaultWeight: 1.5, requiresExamResultOnComplete: false, countsTowardStreak: true },
  mock_exam: { id: 'mock_exam', labelTr: 'Deneme Sınavı', measurementMode: 'boolean', numericUnit: null, defaultWeight: 2.0, requiresExamResultOnComplete: true, countsTowardStreak: true },
  video_lesson: { id: 'video_lesson', labelTr: 'Video Ders', measurementMode: 'numeric', numericUnit: 'minutes', defaultWeight: 1.0, requiresExamResultOnComplete: false, countsTowardStreak: true },
  book_reading: { id: 'book_reading', labelTr: 'Kitap Okuma', measurementMode: 'numeric', numericUnit: 'minutes', defaultWeight: 0.8, requiresExamResultOnComplete: false, countsTowardStreak: true },
  revision: { id: 'revision', labelTr: 'Tekrar', measurementMode: 'boolean', numericUnit: null, defaultWeight: 1.0, requiresExamResultOnComplete: false, countsTowardStreak: true },
  private_lesson: { id: 'private_lesson', labelTr: 'Özel Ders', measurementMode: 'boolean', numericUnit: null, defaultWeight: 1.5, requiresExamResultOnComplete: false, countsTowardStreak: true },
  break: { id: 'break', labelTr: 'Mola', measurementMode: 'boolean', numericUnit: null, defaultWeight: 0, requiresExamResultOnComplete: false, countsTowardStreak: false },
};

export const NIGHTLY_STREAK_COMPLETION_THRESHOLD = 85;

export interface WeightedDayMetrics {
  dayOfWeek: ProgramDayOfWeek;
  dateIso: string;
  activeTaskCount: number;
  completedTaskCount: number;
  awaitingResultCount: number;
  totalWeight: number;
  earnedWeight: number;
  weightedCompletionPercent: number;
  hasActiveTasks: boolean;
  meetsStreakThreshold: boolean;
  plannedMinutes: number;
  actualMinutes: number;
  targetQuestions: number;
  completedQuestions: number;
}

export interface TaskTypeAggregateRow {
  taskTypeId: string;
  labelTr: string;
  measurementMode: TaskMeasurementMode;
  blockCount: number;
  completedCount: number;
  plannedMinutes: number;
  actualMinutes: number;
  targetQuestions: number;
  completedQuestions: number;
  totalWeight: number;
  earnedWeight: number;
  weightedCompletionPercent: number;
}

export interface WeightedWeeklyProgramMetrics {
  weekStartIso: string;
  weekEndIso: string;
  isoWeekKey: string;
  totalWeight: number;
  earnedWeight: number;
  weeklyWeightedCompletionPercent: number;
  streakQualifiedDaysCount: number;
  totalActiveDaysCount: number;
  awaitingResultBlocksCount: number;
  plannedMinutes: number;
  actualMinutes: number;
  targetQuestions: number;
  completedQuestions: number;
  byDay: WeightedDayMetrics[];
  totalsByTaskType: TaskTypeAggregateRow[];
  targetsGap: { remainingMinutes: number; remainingQuestions: number };
}

type CustomTaskTypeLookup =
  | readonly DynamicProgramTaskTypeConfig[]
  | Readonly<Record<string, DynamicProgramTaskTypeConfig>>;

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);
const roundWeight = (value: number): number => Math.round(toFiniteNumber(value, 0) * 1000) / 1000;
const computeWeightedPercent = (earned: number, total: number): number =>
  !Number.isFinite(total) || total <= 0 ? 0 : Math.min(100, Math.max(0, Math.round((earned / total) * 1000) / 10));

function findCustomTaskType(taskTypeId: string, customTaskTypes?: CustomTaskTypeLookup): DynamicProgramTaskTypeConfig | null {
  if (!customTaskTypes) return null;
  if (Array.isArray(customTaskTypes)) return customTaskTypes.find((item) => item.id === taskTypeId) ?? null;
  const map = customTaskTypes as Readonly<Record<string, DynamicProgramTaskTypeConfig>>;
  return map[taskTypeId] ?? null;
}

function resolveBooleanRatio(status: ExtendedProgramBlockStatus): number {
  if (status === 'completed') return 1;
  if (status === 'partial') return 0.5;
  if (status === 'in_progress') return 0.25;
  return 0;
}

/** Blok üzerindeki dinamik `taskTypeId`, özel `measurementMode` ve `weight` ayarlarını çözümleyerek etkin konfigürasyonu döndürür. */
export function resolveTaskTypeConfig(
  block: Pick<ExtendedWeeklyProgramBlock, 'blockType' | 'taskTypeId' | 'measurementMode' | 'weight'>,
  customTaskTypes?: CustomTaskTypeLookup
): DynamicProgramTaskTypeConfig {
  const customId = typeof block.taskTypeId === 'string' ? block.taskTypeId.trim() : '';
  const base =
    (customId ? findCustomTaskType(customId, customTaskTypes) : null) ??
    DEFAULT_PROGRAM_TASK_TYPES[block.blockType] ??
    DEFAULT_PROGRAM_TASK_TYPES.study;

  const measurementMode: TaskMeasurementMode =
    block.measurementMode === 'numeric' || block.measurementMode === 'boolean'
      ? block.measurementMode
      : base.measurementMode;

  const hasValidBlockWeight = typeof block.weight === 'number' && Number.isFinite(block.weight) && block.weight > 0;
  const defaultWeight =
    !base.countsTowardStreak || block.blockType === 'break'
      ? 0
      : hasValidBlockWeight
        ? roundWeight(block.weight!)
        : Math.max(0, roundWeight(base.defaultWeight));

  return { ...base, measurementMode, defaultWeight };
}

/** Tek bir çalışma bloğu için `0..1` aralığında tamamlanma oranını hesaplar (`awaiting_result` = `0.5`). */
export function computeSingleTaskCompletionRatio(
  block: ExtendedWeeklyProgramBlock,
  taskType: DynamicProgramTaskTypeConfig
): number {
  if (!taskType.countsTowardStreak || block.blockType === 'break') return 0;
  if (block.status === 'carried_over' || block.status === 'missed') return 0;
  if (block.status === 'awaiting_result') return 0.5;
  if (taskType.measurementMode === 'boolean') return resolveBooleanRatio(block.status);
  if (block.status === 'completed') return 1;
  if (taskType.numericUnit === 'questions' && block.targetQuestions > 0) {
    return clamp01(block.completedQuestions / block.targetQuestions);
  }
  if (block.plannedMinutes > 0) return clamp01(block.actualMinutes / block.plannedMinutes);
  return resolveBooleanRatio(block.status);
}

/** Tek bir gün için ağırlıklı tamamlanma yüzdesi ve `%85` seri eşiğini hesaplar. */
export function computeWeightedDayCompletion(params: {
  dayOfWeek: ProgramDayOfWeek;
  dateIso: string;
  blocks: readonly ExtendedWeeklyProgramBlock[];
  customTaskTypes?: readonly DynamicProgramTaskTypeConfig[];
  streakThresholdPercent?: number;
}): WeightedDayMetrics {
  const threshold =
    typeof params.streakThresholdPercent === 'number' && Number.isFinite(params.streakThresholdPercent)
      ? params.streakThresholdPercent
      : NIGHTLY_STREAK_COMPLETION_THRESHOLD;

  let activeTaskCount = 0; let completedTaskCount = 0; let awaitingResultCount = 0;
  let totalWeightRaw = 0; let earnedWeightRaw = 0;
  let plannedMinutes = 0; let actualMinutes = 0; let targetQuestions = 0; let completedQuestions = 0;

  for (const block of params.blocks) {
    const taskType = resolveTaskTypeConfig(block, params.customTaskTypes);
    if (!taskType.countsTowardStreak || block.blockType === 'break') continue;
    plannedMinutes += Math.max(0, toFiniteNumber(block.plannedMinutes, 0));
    actualMinutes += Math.max(0, toFiniteNumber(block.actualMinutes, 0));
    targetQuestions += Math.max(0, toFiniteNumber(block.targetQuestions, 0));
    completedQuestions += Math.max(0, toFiniteNumber(block.completedQuestions, 0));
    if (block.status === 'carried_over' || taskType.defaultWeight <= 0) continue;

    const ratio = computeSingleTaskCompletionRatio(block, taskType);
    activeTaskCount += 1;
    if (block.status === 'completed') completedTaskCount += 1;
    if (block.status === 'awaiting_result') awaitingResultCount += 1;
    totalWeightRaw += taskType.defaultWeight;
    earnedWeightRaw += taskType.defaultWeight * ratio;
  }

  const totalWeight = roundWeight(totalWeightRaw);
  const earnedWeight = roundWeight(earnedWeightRaw);
  const weightedCompletionPercent = computeWeightedPercent(earnedWeight, totalWeight);
  const hasActiveTasks = activeTaskCount > 0 && totalWeight > 0;

  return {
    dayOfWeek: params.dayOfWeek, dateIso: params.dateIso, activeTaskCount, completedTaskCount,
    awaitingResultCount, totalWeight, earnedWeight, weightedCompletionPercent, hasActiveTasks,
    meetsStreakThreshold: hasActiveTasks && weightedCompletionPercent >= threshold,
    plannedMinutes, actualMinutes, targetQuestions, completedQuestions,
  };
}

/** Haftanın 7 günü ve tüm dinamik görev türleri için ağırlıklı performans metriklerini hesaplar. */
export function computeWeightedWeeklyProgramMetrics(params: {
  weekStartIso: string;
  blocks: readonly ExtendedWeeklyProgramBlock[];
  customTaskTypes?: readonly DynamicProgramTaskTypeConfig[];
  streakThresholdPercent?: number;
}): WeightedWeeklyProgramMetrics {
  const week = resolveRollingWindowDescriptor(params.weekStartIso);
  const blocksByDay = new Map<ProgramDayOfWeek, ExtendedWeeklyProgramBlock[]>();
  for (const d of week.days) blocksByDay.set(d.dayOfWeek, []);
  for (const block of params.blocks) blocksByDay.get(block.dayOfWeek)?.push(block);

  const byDay = week.days.map((d) =>
    computeWeightedDayCompletion({
      dayOfWeek: d.dayOfWeek, dateIso: d.dateIso, blocks: blocksByDay.get(d.dayOfWeek) ?? [],
      customTaskTypes: params.customTaskTypes, streakThresholdPercent: params.streakThresholdPercent,
    })
  );

  const typeMap = new Map<string, TaskTypeAggregateRow>();
  for (const block of params.blocks) {
    const taskType = resolveTaskTypeConfig(block, params.customTaskTypes);
    if (!taskType.countsTowardStreak || block.blockType === 'break') continue;
    const row = typeMap.get(taskType.id) ?? {
      taskTypeId: taskType.id, labelTr: taskType.labelTr, measurementMode: taskType.measurementMode,
      blockCount: 0, completedCount: 0, plannedMinutes: 0, actualMinutes: 0,
      targetQuestions: 0, completedQuestions: 0, totalWeight: 0, earnedWeight: 0, weightedCompletionPercent: 0,
    };
    const isActive = block.status !== 'carried_over' && taskType.defaultWeight > 0;
    const ratio = isActive ? computeSingleTaskCompletionRatio(block, taskType) : 0;
    row.blockCount += 1;
    if (block.status === 'completed') row.completedCount += 1;
    row.plannedMinutes += Math.max(0, toFiniteNumber(block.plannedMinutes, 0));
    row.actualMinutes += Math.max(0, toFiniteNumber(block.actualMinutes, 0));
    row.targetQuestions += Math.max(0, toFiniteNumber(block.targetQuestions, 0));
    row.completedQuestions += Math.max(0, toFiniteNumber(block.completedQuestions, 0));
    if (isActive) {
      row.totalWeight = roundWeight(row.totalWeight + taskType.defaultWeight);
      row.earnedWeight = roundWeight(row.earnedWeight + taskType.defaultWeight * ratio);
    }
    row.weightedCompletionPercent = computeWeightedPercent(row.earnedWeight, row.totalWeight);
    typeMap.set(taskType.id, row);
  }

  const totalWeight = roundWeight(byDay.reduce((sum, d) => sum + d.totalWeight, 0));
  const earnedWeight = roundWeight(byDay.reduce((sum, d) => sum + d.earnedWeight, 0));
  const plannedMinutes = byDay.reduce((sum, d) => sum + d.plannedMinutes, 0);
  const actualMinutes = byDay.reduce((sum, d) => sum + d.actualMinutes, 0);
  const targetQuestions = byDay.reduce((sum, d) => sum + d.targetQuestions, 0);
  const completedQuestions = byDay.reduce((sum, d) => sum + d.completedQuestions, 0);

  const totalsByTaskType = Array.from(typeMap.values()).sort(
    (a, b) => b.plannedMinutes - a.plannedMinutes || b.totalWeight - a.totalWeight || a.taskTypeId.localeCompare(b.taskTypeId)
  );

  return {
    weekStartIso: week.weekStartIso, weekEndIso: week.weekEndIso, isoWeekKey: week.isoWeekKey,
    totalWeight, earnedWeight,
    weeklyWeightedCompletionPercent: computeWeightedPercent(earnedWeight, totalWeight),
    streakQualifiedDaysCount: byDay.filter((d) => d.meetsStreakThreshold).length,
    totalActiveDaysCount: byDay.filter((d) => d.hasActiveTasks).length,
    awaitingResultBlocksCount: byDay.reduce((sum, d) => sum + d.awaitingResultCount, 0),
    plannedMinutes, actualMinutes, targetQuestions, completedQuestions, byDay, totalsByTaskType,
    targetsGap: {
      remainingMinutes: Math.max(0, plannedMinutes - actualMinutes),
      remainingQuestions: Math.max(0, targetQuestions - completedQuestions),
    },
  };
}
