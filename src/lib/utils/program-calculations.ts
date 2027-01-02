// FILE: src/lib/utils/program-calculations.ts
import { slugifyTurkishKey } from './catalog-key-utils';
import { formatIstanbulDateIso, toFiniteNumber } from './firestore-safe';
import { resolveRollingWindowDescriptor, type ProgramDayOfWeek } from './weekly-program-calendar';
import type { ProgramBlockStatus, ProgramBlockType, WeeklyProgramBlock } from './weekly-program-engine';
import type { CurriculumLevelDoc, CurriculumSubjectDoc, ExamResultDoc } from '../types/domains/academic';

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

export type RepetitionStartStep = 'level1' | 'level2' | 'level3';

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
  repetitionModel?: 'daily_1_3_7_14_30' | 'milestone_4w_12w' | null;
  repetitionStartStep?: RepetitionStartStep | null;
  allowVirtualBooks?: boolean;
  awaitingResultSinceIso?: string | null;
  linkedExamResultId?: string | null;
  /** Öğrencinin eklediği bonus görevler hedef paydasına eklenmez, yalnızca kazanılan puana katkı sağlar. */
  isExtra?: boolean;
  videoId?: string | null;
  videoUrl?: string | null;
  channelTitle?: string | null;
  splitIndex?: number | null;
  totalSplits?: number | null;
}

export interface DynamicSubjectMultiplierEntry {
  subjectKey: string;
  subjectId: string | null;
  subjectTitle: string;
  multiplier: number;
  averageNet: number;
  maxQuestions: number;
  successRate: number;
  sampleExamCount: number;
  isWeakArea: boolean;
}

export interface DynamicSubjectMultiplierSummary {
  entries: DynamicSubjectMultiplierEntry[];
  byKey: Record<string, DynamicSubjectMultiplierEntry>;
  flatMultipliers: Record<string, number>;
  evaluatedExamCount: number;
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
export const WEAK_SUBJECT_MULTIPLIER_THRESHOLD = 1.05;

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
  /** Yalnızca bugüne kadar olan (`dateIso <= todayIstanbulIso`) aktif günlerin ağırlıklı başarı ortalaması. */
  toDateWeightedCompletionPercent: number;
  toDateActiveDaysCount: number;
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
  !Number.isFinite(total) || total <= 0 ? (earned > 0 ? 100 : 0) : Math.min(100, Math.max(0, Math.round((earned / total) * 1000) / 10));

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

/**
 * Bir deneme sonucunun genel deneme olup olmadığını belirler (branş/ders denemelerini hariç tutar).
 */
export function isGeneralExamResult(
  exam: Pick<ExamResultDoc, 'examType' | 'examName'> & { isBranch?: boolean; isBranchExam?: boolean }
): boolean {
  if (!exam) return false;
  if (exam.isBranch === true || exam.isBranchExam === true) return false;
  const typeUpper = String(exam.examType ?? '').toUpperCase().trim();
  if (typeUpper === 'BRANŞ' || typeUpper === 'BRANS' || typeUpper === 'DERS' || typeUpper === 'BRANCH') {
    return false;
  }
  const nameLower = String(exam.examName ?? '').toLocaleLowerCase('tr-TR');
  if (
    nameLower.includes('branş deneme') ||
    nameLower.includes('brans deneme') ||
    nameLower.includes('branş denemesi') ||
    nameLower.includes('brans denemesi')
  ) {
    return false;
  }
  return true;
}

/**
 * Öğrencinin son genel denemelerinden (varsayılan son 4) ve dinamik müfredat sınav kurallarından
 * ders bazlı zorluk/öncelik çarpanlarını (`1.00 .. 2.50`) sabit liste kullanmadan hesaplar.
 */
export function computeDynamicSubjectMultipliersFromExams(params: {
  exams: readonly (Pick<ExamResultDoc, 'examType' | 'examName' | 'examDate' | 'scores'> & {
    isBranch?: boolean;
    isBranchExam?: boolean;
  })[];
  levels?: readonly Pick<CurriculumLevelDoc, 'id' | 'name' | 'shortName' | 'examRules'>[];
  subjects?: readonly Pick<CurriculumSubjectDoc, 'id' | 'name' | 'applicableTrackIds'>[];
  studentTrackId?: string | null;
  maxRecentGeneralExams?: number;
}): DynamicSubjectMultiplierSummary {
  const maxExams = Math.max(1, Math.trunc(params.maxRecentGeneralExams ?? 4));
  const generalExams = params.exams
    .filter((exam) => exam != null && isGeneralExamResult(exam))
    .sort((a, b) => String(b.examDate ?? '').localeCompare(String(a.examDate ?? '')))
    .slice(0, maxExams);

  if (generalExams.length === 0) {
    return { entries: [], byKey: {}, flatMultipliers: {}, evaluatedExamCount: 0 };
  }

  const subjectLookupById = new Map<string, Pick<CurriculumSubjectDoc, 'id' | 'name' | 'applicableTrackIds'>>();
  const subjectLookupBySlug = new Map<string, Pick<CurriculumSubjectDoc, 'id' | 'name' | 'applicableTrackIds'>>();
  for (const subj of params.subjects ?? []) {
    subjectLookupById.set(subj.id, subj);
    const slug = slugifyTurkishKey(subj.name);
    if (slug && !subjectLookupBySlug.has(slug)) subjectLookupBySlug.set(slug, subj);
  }

  const levelLookupByKey = new Map<string, Pick<CurriculumLevelDoc, 'id' | 'name' | 'shortName' | 'examRules'>>();
  for (const lvl of params.levels ?? []) {
    levelLookupByKey.set(lvl.id.toLowerCase(), lvl);
    if (lvl.shortName) levelLookupByKey.set(lvl.shortName.trim().toLowerCase(), lvl);
    if (lvl.name) levelLookupByKey.set(lvl.name.trim().toLowerCase(), lvl);
    const slug = slugifyTurkishKey(lvl.shortName || lvl.name);
    if (slug) levelLookupByKey.set(slug, lvl);
  }

  const cleanTrack = params.studentTrackId?.trim().toUpperCase() || null;

  const totals = new Map<
    string,
    { subjectId: string | null; subjectTitle: string; totalNet: number; maxQuestionsSum: number; count: number }
  >();

  for (const exam of generalExams) {
    const scores = exam.scores && typeof exam.scores === 'object' ? exam.scores : {};
    const examTypeRaw = String(exam.examType ?? '').trim();
    const matchedLevel =
      levelLookupByKey.get(examTypeRaw.toLowerCase()) ??
      levelLookupByKey.get(slugifyTurkishKey(examTypeRaw)) ??
      null;
    const blueprintLimits = new Map<string, number>();

    if (matchedLevel?.examRules?.subjectQuestionLimits) {
      for (const [key, limit] of Object.entries(matchedLevel.examRules.subjectQuestionLimits)) {
        const safeLimit = toFiniteNumber(limit, 0);
        if (safeLimit > 0) blueprintLimits.set(key, safeLimit);
      }
    }
    if (Array.isArray(matchedLevel?.examRules?.subjectBlueprints)) {
      for (const bp of matchedLevel.examRules.subjectBlueprints) {
        if (
          cleanTrack &&
          Array.isArray(bp.applicableTrackIds) &&
          bp.applicableTrackIds.length > 0 &&
          !bp.applicableTrackIds.map((x) => x.toUpperCase()).includes(cleanTrack)
        ) {
          continue;
        }
        if (bp.questionCount > 0 && !blueprintLimits.has(bp.subjectId)) {
          blueprintLimits.set(bp.subjectId, bp.questionCount);
        }
      }
    }

    const evaluatedKeys = new Set<string>();

    for (const [rawSubjectKey, scoreObj] of Object.entries(scores)) {
      if (!scoreObj || typeof scoreObj !== 'object') continue;
      const net = Math.max(0, toFiniteNumber(scoreObj.net, 0));
      const observedTotal =
        Math.max(0, toFiniteNumber(scoreObj.correct, 0)) +
        Math.max(0, toFiniteNumber(scoreObj.wrong, 0)) +
        Math.max(0, toFiniteNumber(scoreObj.empty, 0));

      const matchedSubject =
        subjectLookupById.get(rawSubjectKey) ??
        subjectLookupBySlug.get(slugifyTurkishKey(rawSubjectKey)) ??
        null;

      const subjectId = matchedSubject?.id ?? null;
      const subjectTitle = matchedSubject?.name ?? rawSubjectKey.trim();
      const canonicalKey = subjectId ?? (slugifyTurkishKey(subjectTitle) || rawSubjectKey.trim().toLowerCase());
      if (!canonicalKey) continue;

      const blueprintMax =
        (subjectId ? blueprintLimits.get(subjectId) : undefined) ??
        blueprintLimits.get(rawSubjectKey) ??
        blueprintLimits.get(subjectTitle) ??
        0;
      const effectiveMax = blueprintMax > 0 ? blueprintMax : Math.max(observedTotal, net, 1);

      const acc = totals.get(canonicalKey) ?? {
        subjectId,
        subjectTitle,
        totalNet: 0,
        maxQuestionsSum: 0,
        count: 0,
      };
      acc.totalNet += net;
      acc.maxQuestionsSum += effectiveMax;
      acc.count += 1;
      totals.set(canonicalKey, acc);
      evaluatedKeys.add(canonicalKey);
    }

    // Genel denemede öğrencinin sorumlu olduğu ancak tamamen boş bıraktığı (0 net) dersleri de hesaba kat
    for (const [bpSubjectId, bpLimit] of blueprintLimits.entries()) {
      const matchedSubject =
        subjectLookupById.get(bpSubjectId) ??
        subjectLookupBySlug.get(slugifyTurkishKey(bpSubjectId)) ??
        null;
      if (
        cleanTrack &&
        matchedSubject?.applicableTrackIds &&
        matchedSubject.applicableTrackIds.length > 0 &&
        !matchedSubject.applicableTrackIds.map((x) => x.toUpperCase()).includes(cleanTrack)
      ) {
        continue;
      }
      const canonicalKey = matchedSubject?.id ?? (slugifyTurkishKey(bpSubjectId) || bpSubjectId.toLowerCase());
      if (!canonicalKey || evaluatedKeys.has(canonicalKey)) continue;
      const acc = totals.get(canonicalKey) ?? {
        subjectId: matchedSubject?.id ?? null,
        subjectTitle: matchedSubject?.name ?? bpSubjectId,
        totalNet: 0,
        maxQuestionsSum: 0,
        count: 0,
      };
      acc.totalNet += 0;
      acc.maxQuestionsSum += bpLimit;
      acc.count += 1;
      totals.set(canonicalKey, acc);
    }
  }

  const entries: DynamicSubjectMultiplierEntry[] = [];
  const byKey: Record<string, DynamicSubjectMultiplierEntry> = {};
  const flatMultipliers: Record<string, number> = {};

  for (const [subjectKey, acc] of totals.entries()) {
    if (acc.count <= 0) continue;
    const averageNet = Math.round((acc.totalNet / acc.count) * 100) / 100;
    const maxQuestions = Math.max(1, Math.round((acc.maxQuestionsSum / acc.count) * 10) / 10);
    const successRate = clamp01(averageNet / maxQuestions);
    const multiplier = Number((1 + (1 - successRate) * 1.5).toFixed(2));
    const entry: DynamicSubjectMultiplierEntry = {
      subjectKey,
      subjectId: acc.subjectId,
      subjectTitle: acc.subjectTitle,
      multiplier,
      averageNet,
      maxQuestions,
      successRate: Math.round(successRate * 1000) / 1000,
      sampleExamCount: acc.count,
      isWeakArea: multiplier > WEAK_SUBJECT_MULTIPLIER_THRESHOLD,
    };
    entries.push(entry);
    byKey[subjectKey] = entry;
    flatMultipliers[subjectKey] = multiplier;
    const titleSlug = slugifyTurkishKey(acc.subjectTitle);
    if (titleSlug) {
      byKey[titleSlug] = entry;
      flatMultipliers[titleSlug] = multiplier;
    }
    flatMultipliers[acc.subjectTitle] = multiplier;
  }

  entries.sort((a, b) => b.multiplier - a.multiplier || a.subjectTitle.localeCompare(b.subjectTitle, 'tr'));

  return {
    entries,
    byKey,
    flatMultipliers,
    evaluatedExamCount: generalExams.length,
  };
}

/**
 * Bir çalışma bloğu veya ders başlığı için hesaplanmış dinamik ders çarpanını çözümler (bulunamazsa `1.0`).
 */
export function resolveBlockSubjectMultiplier(
  block: Pick<ExtendedWeeklyProgramBlock, 'subjectId' | 'subjectTitle'>,
  multipliers?: Readonly<Record<string, number>> | null
): number {
  if (!multipliers) return 1.0;
  const keys = Object.keys(multipliers);
  if (keys.length === 0) return 1.0;

  const subjectId = block.subjectId?.trim() ?? '';
  if (subjectId && typeof multipliers[subjectId] === 'number' && Number.isFinite(multipliers[subjectId])) {
    return Math.max(1, multipliers[subjectId]);
  }
  const title = block.subjectTitle?.trim() ?? '';
  if (title && typeof multipliers[title] === 'number' && Number.isFinite(multipliers[title])) {
    return Math.max(1, multipliers[title]);
  }
  const slug = slugifyTurkishKey(title);
  if (slug && typeof multipliers[slug] === 'number' && Number.isFinite(multipliers[slug])) {
    return Math.max(1, multipliers[slug]);
  }
  if (slug) {
    for (const key of keys) {
      const keySlug = slugifyTurkishKey(key);
      if (keySlug && (keySlug === slug || keySlug.includes(slug) || slug.includes(keySlug))) {
        const val = multipliers[key];
        if (typeof val === 'number' && Number.isFinite(val)) return Math.max(1, val);
      }
    }
  }
  return 1.0;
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
  subjectMultipliers?: Readonly<Record<string, number>> | null;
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
    const subjectMult = resolveBlockSubjectMultiplier(block, params.subjectMultipliers);
    const effectiveWeight = taskType.defaultWeight * subjectMult;

    activeTaskCount += 1;
    if (block.status === 'completed') completedTaskCount += 1;
    if (block.status === 'awaiting_result') awaitingResultCount += 1;
    if (block.isExtra !== true) {
      totalWeightRaw += effectiveWeight;
    }
    earnedWeightRaw += effectiveWeight * ratio;
  }

  const totalWeight = roundWeight(totalWeightRaw);
  const earnedWeight = roundWeight(earnedWeightRaw);
  const weightedCompletionPercent = computeWeightedPercent(earnedWeight, totalWeight);
  const hasActiveTasks = activeTaskCount > 0 && (totalWeight > 0 || earnedWeight > 0);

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
  subjectMultipliers?: Readonly<Record<string, number>> | null;
  todayIstanbulIso?: string;
}): WeightedWeeklyProgramMetrics {
  const week = resolveRollingWindowDescriptor(params.weekStartIso);
  const todayIso = params.todayIstanbulIso?.trim() || formatIstanbulDateIso(Date.now());
  const blocksByDay = new Map<ProgramDayOfWeek, ExtendedWeeklyProgramBlock[]>();
  for (const d of week.days) blocksByDay.set(d.dayOfWeek, []);
  for (const block of params.blocks) blocksByDay.get(block.dayOfWeek)?.push(block);

  const byDay = week.days.map((d) =>
    computeWeightedDayCompletion({
      dayOfWeek: d.dayOfWeek, dateIso: d.dateIso, blocks: blocksByDay.get(d.dayOfWeek) ?? [],
      customTaskTypes: params.customTaskTypes, streakThresholdPercent: params.streakThresholdPercent,
      subjectMultipliers: params.subjectMultipliers,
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
    const subjectMult = resolveBlockSubjectMultiplier(block, params.subjectMultipliers);
    const effectiveWeight = taskType.defaultWeight * subjectMult;
    row.blockCount += 1;
    if (block.status === 'completed') row.completedCount += 1;
    row.plannedMinutes += Math.max(0, toFiniteNumber(block.plannedMinutes, 0));
    row.actualMinutes += Math.max(0, toFiniteNumber(block.actualMinutes, 0));
    row.targetQuestions += Math.max(0, toFiniteNumber(block.targetQuestions, 0));
    row.completedQuestions += Math.max(0, toFiniteNumber(block.completedQuestions, 0));
    if (isActive) {
      if (block.isExtra !== true) {
        row.totalWeight = roundWeight(row.totalWeight + effectiveWeight);
      }
      row.earnedWeight = roundWeight(row.earnedWeight + effectiveWeight * ratio);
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

  const toDateActiveDays = byDay.filter((d) => d.dateIso <= todayIso && d.hasActiveTasks);
  const toDateWeightedCompletionPercent =
    toDateActiveDays.length === 0
      ? 0
      : Math.round(
          (toDateActiveDays.reduce((sum, d) => sum + d.weightedCompletionPercent, 0) / toDateActiveDays.length) * 10
        ) / 10;

  const totalsByTaskType = Array.from(typeMap.values()).sort(
    (a, b) => b.plannedMinutes - a.plannedMinutes || b.totalWeight - a.totalWeight || a.taskTypeId.localeCompare(b.taskTypeId)
  );

  return {
    weekStartIso: week.weekStartIso, weekEndIso: week.weekEndIso, isoWeekKey: week.isoWeekKey,
    totalWeight, earnedWeight,
    weeklyWeightedCompletionPercent: computeWeightedPercent(earnedWeight, totalWeight),
    toDateWeightedCompletionPercent,
    toDateActiveDaysCount: toDateActiveDays.length,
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
