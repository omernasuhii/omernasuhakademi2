// FILE: src/lib/utils/program-spaced-repetition.ts
import { buildDeterministicCatalogId } from './catalog-key-utils';
import { addDaysToIsoDate, stripUndefinedDeep } from './firestore-safe';
import {
  formatMinutesToClockTime, getDayOfWeekFromIsoDate, isValidIsoDateString,
  parseClockTimeToMinutes, resolveIstanbulWeekDescriptor, resolveRollingWindowDescriptor, type ProgramDayOfWeek,
} from './weekly-program-calendar';
import { sortDayProgramBlocks, type WeeklyProgramBlock } from './weekly-program-engine';
import type { ExtendedProgramBlockStatus, ExtendedWeeklyProgramBlock } from './program-calculations';

export const SPACED_REPETITION_OFFSETS_DAYS = [1, 3, 7, 14, 30] as const;

export interface SpacedRepetitionScheduleInput {
  sourceWeekStartIso: string;
  sourceBlock: ExtendedWeeklyProgramBlock;
  actorUid: string;
  offsetsDays?: readonly number[];
  reviewDurationMinutes?: number;
  existingBlocksByWeekStartIso?: Readonly<Record<string, readonly ExtendedWeeklyProgramBlock[]>>;
  lockGeneratedBlocks?: boolean;
}

export interface SpacedRepetitionGeneratedItem {
  offsetDays: number;
  targetDateIso: string;
  targetWeekStartIso: string;
  targetDayOfWeek: ProgramDayOfWeek;
  block: ExtendedWeeklyProgramBlock;
}

export interface SpacedRepetitionScheduleResult {
  sourceDateIso: string;
  items: SpacedRepetitionGeneratedItem[];
  blocksByWeekStartIso: Record<string, ExtendedWeeklyProgramBlock[]>;
  skippedOffsets: number[];
}

const PROTECTED_COPY_STATUSES = new Set<ExtendedProgramBlockStatus>([
  'completed', 'partial', 'in_progress', 'awaiting_result',
]);

function normalizeOffsetsDays(rawOffsets?: readonly number[]): number[] {
  if (rawOffsets === undefined) return [...SPACED_REPETITION_OFFSETS_DAYS];
  const unique = new Set<number>();
  for (const val of rawOffsets) {
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const intVal = Math.trunc(val);
    if (intVal >= 1 && intVal <= 180) unique.add(intVal);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

function sortExtendedBlocks(blocks: readonly ExtendedWeeklyProgramBlock[]): ExtendedWeeklyProgramBlock[] {
  const byKey = new Map<string, ExtendedWeeklyProgramBlock>();
  const projections: WeeklyProgramBlock[] = blocks.map((block, index) => {
    const key = `${block.id}__${index}`;
    byKey.set(key, block);
    return { ...block, id: key, status: block.status === 'awaiting_result' ? 'in_progress' : block.status };
  });
  return sortDayProgramBlocks(projections).map((proj) => byKey.get(proj.id)!);
}

/**
 * Bir çalışma bloğu için `1 - 3 - 7 - 14 - 30` gün sonrasına deterministik,
 * yıl-geçişine dayanıklı ve idempotent aralıklı tekrar blokları üretir.
 */
export function buildSpacedRepetitionSchedule(
  input: SpacedRepetitionScheduleInput
): SpacedRepetitionScheduleResult {
  const sourceWeek = resolveIstanbulWeekDescriptor(input.sourceWeekStartIso);
  const sourceDateIso = addDaysToIsoDate(sourceWeek.weekStartIso, input.sourceBlock.dayOfWeek - 1);

  if (input.sourceBlock.blockType === 'break') {
    return { sourceDateIso, items: [], blocksByWeekStartIso: {}, skippedOffsets: [] };
  }

  const offsets = normalizeOffsetsDays(input.offsetsDays);
  const safeReviewDuration =
    typeof input.reviewDurationMinutes === 'number' &&
    Number.isFinite(input.reviewDurationMinutes) &&
    input.reviewDurationMinutes > 0
      ? Math.min(240, Math.max(5, Math.trunc(input.reviewDurationMinutes)))
      : Math.max(15, Math.min(45, Math.round(input.sourceBlock.plannedMinutes * 0.4)));

  const lockGeneratedBlocks = input.lockGeneratedBlocks ?? input.sourceBlock.lockedByCoach;
  const baseTitle = (input.sourceBlock.topicTitle?.trim() || input.sourceBlock.title.trim()).trim();
  const actorUid = input.actorUid.trim();

  const items: SpacedRepetitionGeneratedItem[] = [];
  const blocksByWeekStartIso: Record<string, ExtendedWeeklyProgramBlock[]> = {};
  const skippedOffsets: number[] = [];

  for (const offsetDays of offsets) {
    const targetDateIso = addDaysToIsoDate(sourceDateIso, offsetDays);
    const targetWeek = resolveIstanbulWeekDescriptor(targetDateIso);
    const targetDayOfWeek = getDayOfWeekFromIsoDate(targetDateIso);
    const deterministicId = buildDeterministicCatalogId('blk_sr', [input.sourceBlock.id, `d${offsetDays}`]);

    const existingWeekBlocks = input.existingBlocksByWeekStartIso?.[targetWeek.weekStartIso] ?? [];
    const alreadyExists = existingWeekBlocks.some(
      (existing) =>
        existing.id === deterministicId ||
        (existing.spacedRepetitionSourceBlockId === input.sourceBlock.id &&
          existing.spacedRepetitionOffsetDays === offsetDays)
    );
    if (alreadyExists) { skippedOffsets.push(offsetDays); continue; }

    const reviewBlock = stripUndefinedDeep<ExtendedWeeklyProgramBlock>({
      id: deterministicId, dayOfWeek: targetDayOfWeek, orderIndex: 100 + offsetDays,
      blockType: 'revision', taskTypeId: 'revision', measurementMode: 'boolean', weight: 1.0,
      title: `${baseTitle} — ${offsetDays}. Gün Tekrarı`,
      levelId: input.sourceBlock.levelId, subjectId: input.sourceBlock.subjectId,
      subjectTitle: input.sourceBlock.subjectTitle, topicId: input.sourceBlock.topicId,
      topicTitle: input.sourceBlock.topicTitle, subtopicIds: [...input.sourceBlock.subtopicIds],
      bookId: input.sourceBlock.bookId ?? null, bookTitle: input.sourceBlock.bookTitle ?? null,
      resourceId: input.sourceBlock.resourceId, resourceTitle: input.sourceBlock.resourceTitle,
      startTime: null, endTime: null, plannedMinutes: safeReviewDuration,
      actualMinutes: 0, targetQuestions: 0, completedQuestions: 0,
      correctCount: null, wrongCount: null, blankCount: null,
      status: 'planned', origin: 'coach', lockedByCoach: lockGeneratedBlocks,
      coachNote: input.sourceBlock.coachNote, studentReflection: null, createdByUid: actorUid,
      carriedFromWeekStartIso: null, carriedFromBlockId: null,
      spacedRepetitionEnabled: false, spacedRepetitionSourceBlockId: input.sourceBlock.id,
      spacedRepetitionOffsetDays: offsetDays, awaitingResultSinceIso: null, linkedExamResultId: null,
    });

    items.push({ offsetDays, targetDateIso, targetWeekStartIso: targetWeek.weekStartIso, targetDayOfWeek, block: reviewBlock });
    const weekBucket = blocksByWeekStartIso[targetWeek.weekStartIso] ?? [];
    weekBucket.push(reviewBlock);
    blocksByWeekStartIso[targetWeek.weekStartIso] = weekBucket;
  }

  for (const weekKey of Object.keys(blocksByWeekStartIso)) {
    blocksByWeekStartIso[weekKey] = sortExtendedBlocks(blocksByWeekStartIso[weekKey]);
  }
  return { sourceDateIso, items, blocksByWeekStartIso, skippedOffsets };
}

/**
 * Bir haftanın programını hedef haftaya yürütme verileri sıfırlanmış ve tamamlanmış
 * hedef blokları kayıpsız korunarak kopyalar.
 */
export function buildCopiedWeekBlocks(params: {
  sourceWeekStartIso: string;
  targetWeekStartIso: string;
  sourceBlocks: readonly ExtendedWeeklyProgramBlock[];
  targetExistingBlocks?: readonly ExtendedWeeklyProgramBlock[];
  mode: 'replace_planned' | 'merge_append';
  actorUid: string;
  includeSpacedRepetitionBlocks?: boolean;
  lockCopiedBlocks?: boolean;
}): {
  targetWeekStartIso: string;
  mergedBlocks: ExtendedWeeklyProgramBlock[];
  copiedCount: number;
  replacedCount: number;
  preservedCompletedCount: number;
} {
  const sourceWeek = resolveIstanbulWeekDescriptor(params.sourceWeekStartIso);
  const targetWeek = resolveIstanbulWeekDescriptor(params.targetWeekStartIso);
  const existingTarget = [...(params.targetExistingBlocks ?? [])];

  if (sourceWeek.weekStartIso === targetWeek.weekStartIso) {
    return {
      targetWeekStartIso: targetWeek.weekStartIso,
      mergedBlocks: sortExtendedBlocks(existingTarget),
      copiedCount: 0, replacedCount: 0, preservedCompletedCount: 0,
    };
  }

  const protectedExisting = existingTarget.filter((b) => PROTECTED_COPY_STATUSES.has(b.status));
  const keptExisting = params.mode === 'replace_planned' ? protectedExisting : existingTarget;
  const preservedCompletedCount = protectedExisting.length;
  const replacedCount = params.mode === 'replace_planned' ? existingTarget.length - keptExisting.length : 0;

  const eligibleSource = params.sourceBlocks.filter((src) =>
    params.includeSpacedRepetitionBlocks === true ? true : src.spacedRepetitionSourceBlockId == null
  );

  const actorUid = params.actorUid.trim();
  const copiedBlocks: ExtendedWeeklyProgramBlock[] = eligibleSource.map((src, idx) =>
    stripUndefinedDeep<ExtendedWeeklyProgramBlock>({
      ...src,
      id: buildDeterministicCatalogId('blk_cp', [targetWeek.weekStartIso, src.id, String(idx)]),
      subtopicIds: [...src.subtopicIds],
      status: 'planned', actualMinutes: 0, completedQuestions: 0,
      correctCount: null, wrongCount: null, blankCount: null,
      studentReflection: null, awaitingResultSinceIso: null, linkedExamResultId: null,
      carriedFromWeekStartIso: null, carriedFromBlockId: null,
      lockedByCoach: params.lockCopiedBlocks ?? src.lockedByCoach,
      createdByUid: actorUid,
    })
  );

  return {
    targetWeekStartIso: targetWeek.weekStartIso,
    mergedBlocks: sortExtendedBlocks([...keptExisting, ...copiedBlocks]),
    copiedCount: copiedBlocks.length,
    replacedCount,
    preservedCompletedCount,
  };
}

/** Tek bir bloğu orijinal nesneyi mutasyona uğratmadan herhangi bir hedef ISO tarihine taşır. */
export function shiftSingleBlockToDate(params: {
  block: ExtendedWeeklyProgramBlock;
  targetDateIso: string;
  targetStartTime?: string | null;
  targetEndTime?: string | null;
}): {
  targetWeekStartIso: string;
  targetDayOfWeek: ProgramDayOfWeek;
  movedBlock: ExtendedWeeklyProgramBlock;
} {
  if (!isValidIsoDateString(params.targetDateIso)) {
    throw new RangeError(`Invalid target ISO date string: ${params.targetDateIso}`);
  }
  const targetWeek = resolveIstanbulWeekDescriptor(params.targetDateIso);
  const targetDayOfWeek = getDayOfWeekFromIsoDate(params.targetDateIso);

  const rawStart = params.targetStartTime !== undefined ? params.targetStartTime : params.block.startTime;
  const rawEnd = params.targetEndTime !== undefined ? params.targetEndTime : params.block.endTime;
  const startMin = parseClockTimeToMinutes(rawStart);
  const endMin = parseClockTimeToMinutes(rawEnd);
  const startTime = startMin !== null ? formatMinutesToClockTime(startMin) : null;
  const endTime = startMin !== null && endMin !== null && endMin > startMin ? formatMinutesToClockTime(endMin) : null;

  const movedBlock = stripUndefinedDeep<ExtendedWeeklyProgramBlock>({
    ...params.block,
    dayOfWeek: targetDayOfWeek,
    subtopicIds: [...params.block.subtopicIds],
    startTime,
    endTime,
  });

  return { targetWeekStartIso: targetWeek.weekStartIso, targetDayOfWeek, movedBlock };
}

export type SpacedRepetitionModel = 'daily_1_3_7_14_30' | 'milestone_4w_12w';

export const MILESTONE_REPETITION_OFFSETS_DAYS = [28, 84] as const;

export const VIRTUAL_BOOK_TIERS = [
  { tier: 2, idPrefix: 'virtual_book_2', labelTr: '2. Planlanan Kitap (Sanal)' },
  { tier: 3, idPrefix: 'virtual_book_3', labelTr: '3. Planlanan Kitap (Sanal)' },
] as const;

export function buildVirtualBookOption(tier: 2 | 3, subjectId?: string | null, subjectTitle?: string | null): {
  id: string;
  title: string;
  subjectId: string | null;
  subjectTitle: string | null;
  isVirtual: true;
  tier: 2 | 3;
} {
  const cleanSubjectId = subjectId?.trim() || 'genel';
  const cleanSubjectTitle = subjectTitle?.trim() || null;
  const baseLabel = tier === 2 ? '2. Planlanan Kitap' : '3. Planlanan Kitap';
  return {
    id: `virtual_book_${tier}_${cleanSubjectId}`,
    title: cleanSubjectTitle ? `${cleanSubjectTitle} — ${baseLabel}` : baseLabel,
    subjectId: subjectId?.trim() || null,
    subjectTitle: cleanSubjectTitle,
    isVirtual: true,
    tier,
  };
}

export function isVirtualBookId(bookId?: string | null): boolean {
  return typeof bookId === 'string' && bookId.startsWith('virtual_book_');
}

export interface MilestoneRepetitionScheduleInput {
  sourceWeekStartIso: string;
  sourceBlock: ExtendedWeeklyProgramBlock;
  actorUid: string;
  studentBooksForSubject?: readonly { id: string; title: string }[];
  existingBlocksByWeekStartIso?: Readonly<Record<string, readonly ExtendedWeeklyProgramBlock[]>>;
  lockGeneratedBlocks?: boolean;
}

/**
 * 3 kademeli kaynak tekrar planlayıcısı (1. Çalışma -> 4. Hafta -> 12. Hafta).
 * 4. hafta için öğrencinin sıradaki gerçek veya 2. Planlanan (Sanal) kitabını,
 * 12. hafta için 3. gerçek veya 3. Planlanan (Sanal) kitabını deterministik olarak atar.
 */
export function buildMilestoneRepetitionSchedule(
  input: MilestoneRepetitionScheduleInput
): SpacedRepetitionScheduleResult {
  const sourceWeek = resolveRollingWindowDescriptor(input.sourceWeekStartIso);
  const sourceDateIso = addDaysToIsoDate(sourceWeek.weekStartIso, input.sourceBlock.dayOfWeek - 1);

  if (input.sourceBlock.blockType === 'break') {
    return { sourceDateIso, items: [], blocksByWeekStartIso: {}, skippedOffsets: [] };
  }

  const realBooks = (input.studentBooksForSubject ?? []).filter(
    (b) => b.id !== input.sourceBlock.bookId && !isVirtualBookId(b.id)
  );
  const tier2Book =
    realBooks[0] ?? buildVirtualBookOption(2, input.sourceBlock.subjectId, input.sourceBlock.subjectTitle);
  const tier3Book =
    realBooks[1] ?? buildVirtualBookOption(3, input.sourceBlock.subjectId, input.sourceBlock.subjectTitle);

  const milestones: ReadonlyArray<{ offsetDays: number; weekLabel: string; book: { id: string; title: string } }> = [
    { offsetDays: 28, weekLabel: '4. Hafta Tekrarı', book: tier2Book },
    { offsetDays: 84, weekLabel: '12. Hafta Tekrarı', book: tier3Book },
  ];

  const baseTitle = (input.sourceBlock.topicTitle?.trim() || input.sourceBlock.title.trim()).trim();
  const actorUid = input.actorUid.trim();
  const lockGeneratedBlocks = input.lockGeneratedBlocks ?? input.sourceBlock.lockedByCoach;
  const targetQuestions = input.sourceBlock.targetQuestions > 0 ? input.sourceBlock.targetQuestions : 30;
  const plannedMinutes = Math.max(25, Math.min(90, input.sourceBlock.plannedMinutes || 45));

  const items: SpacedRepetitionGeneratedItem[] = [];
  const blocksByWeekStartIso: Record<string, ExtendedWeeklyProgramBlock[]> = {};
  const skippedOffsets: number[] = [];

  for (const m of milestones) {
    const targetDateIso = addDaysToIsoDate(sourceDateIso, m.offsetDays);
    const targetWeek = resolveIstanbulWeekDescriptor(targetDateIso);
    const targetDayOfWeek = getDayOfWeekFromIsoDate(targetDateIso);
    const deterministicId = buildDeterministicCatalogId('blk_ms', [input.sourceBlock.id, `d${m.offsetDays}`]);

    const existingWeekBlocks = input.existingBlocksByWeekStartIso?.[targetWeek.weekStartIso] ?? [];
    const alreadyExists = existingWeekBlocks.some(
      (existing) =>
        existing.id === deterministicId ||
        (existing.spacedRepetitionSourceBlockId === input.sourceBlock.id &&
          existing.spacedRepetitionOffsetDays === m.offsetDays)
    );
    if (alreadyExists) {
      skippedOffsets.push(m.offsetDays);
      continue;
    }

    const reviewBlock = stripUndefinedDeep<ExtendedWeeklyProgramBlock>({
      id: deterministicId,
      dayOfWeek: targetDayOfWeek,
      orderIndex: 100 + m.offsetDays,
      blockType: targetQuestions > 0 ? 'question_practice' : 'revision',
      taskTypeId: targetQuestions > 0 ? 'question_practice' : 'revision',
      measurementMode: targetQuestions > 0 ? 'numeric' : 'boolean',
      weight: 1.0,
      title: `${baseTitle} — ${m.weekLabel}`,
      levelId: input.sourceBlock.levelId,
      subjectId: input.sourceBlock.subjectId,
      subjectTitle: input.sourceBlock.subjectTitle,
      topicId: input.sourceBlock.topicId,
      topicTitle: input.sourceBlock.topicTitle,
      subtopicIds: [...input.sourceBlock.subtopicIds],
      bookId: m.book.id,
      bookTitle: m.book.title,
      resourceId: input.sourceBlock.resourceId,
      resourceTitle: input.sourceBlock.resourceTitle,
      startTime: null,
      endTime: null,
      plannedMinutes,
      actualMinutes: 0,
      targetQuestions,
      completedQuestions: 0,
      correctCount: null,
      wrongCount: null,
      blankCount: null,
      status: 'planned',
      origin: 'coach',
      lockedByCoach: lockGeneratedBlocks,
      coachNote: input.sourceBlock.coachNote,
      studentReflection: null,
      createdByUid: actorUid,
      carriedFromWeekStartIso: null,
      carriedFromBlockId: null,
      spacedRepetitionEnabled: false,
      spacedRepetitionSourceBlockId: input.sourceBlock.id,
      spacedRepetitionOffsetDays: m.offsetDays,
      awaitingResultSinceIso: null,
      linkedExamResultId: null,
    });

    items.push({
      offsetDays: m.offsetDays,
      targetDateIso,
      targetWeekStartIso: targetWeek.weekStartIso,
      targetDayOfWeek,
      block: reviewBlock,
    });
    const weekBucket = blocksByWeekStartIso[targetWeek.weekStartIso] ?? [];
    weekBucket.push(reviewBlock);
    blocksByWeekStartIso[targetWeek.weekStartIso] = weekBucket;
  }

  for (const weekKey of Object.keys(blocksByWeekStartIso)) {
    blocksByWeekStartIso[weekKey] = sortExtendedBlocks(blocksByWeekStartIso[weekKey]);
  }
  return { sourceDateIso, items, blocksByWeekStartIso, skippedOffsets };
}

