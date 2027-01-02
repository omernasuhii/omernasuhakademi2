// FILE: src/lib/services/weekly-program.service.ts
import {
  collection, doc, getDoc, getDocs, limit as firestoreLimit, onSnapshot, query, where,
  type DocumentData, type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { errorService } from '@/lib/services/error.service';
import { addDaysToIsoDate, formatIstanbulDateIso, safeTimestampToMs } from '@/lib/utils/firestore-safe';
import {
  computeDynamicSubjectMultipliersFromExams,
  DEFAULT_PROGRAM_TASK_TYPES,
  type DynamicProgramTaskTypeConfig,
  type DynamicSubjectMultiplierSummary,
  type ExtendedProgramBlockStatus,
  type ExtendedWeeklyProgramBlock,
  type TaskMeasurementMode,
  type TaskNumericUnit,
} from '@/lib/utils/program-calculations';
import type { CurriculumLevelDoc, CurriculumSubjectDoc, ExamResultDoc } from '@/lib/types/domains/academic';
import {
  buildDailyProgramDocId, buildWeeklyProgramDocId, resolveIstanbulWeekDescriptor,
  resolveRollingWindowDescriptor, type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import {
  computeWeeklyProgramContentHash, computeWeeklyProgramSummary, normalizeProgramBlock, sortDayProgramBlocks,
  type ProgramBlockStatus, type WeeklyProgramBlock, type WeeklyProgramSummary, type WeeklyProgramTemplateBlock,
} from '@/lib/utils/weekly-program-engine';
import type {
  TopicQuestionMetaMap,
  TopicQuestionProposalsMap,
} from '@/lib/utils/book-question-consensus';

export const WEEKLY_PROGRAM_COLLECTIONS = {
  programs: 'daily_programs',
  templates: 'program_templates',
  studentBooks: 'student_books',
  resourcesCatalog: 'resources_catalog',
  programTaskTypes: 'program_task_types',
  studySessions: 'study_sessions',
  examResults: 'exam_results',
  curriculumLevels: 'curriculum_levels',
  curriculumSubjects: 'curriculum_subjects',
} as const;

export type WeeklyProgramPublishState = 'draft' | 'published';

export interface LiveWeeklyProgramBlock extends ExtendedWeeklyProgramBlock {
  examPenaltyAppliedAtIso?: string | null;
  requiresExamResultOnComplete?: boolean;
  stopwatchSecondsTotal?: number;
  stopwatchSessionCount?: number;
  lastStopwatchAtMs?: number | null;
}

export interface LiveWeeklyProgramDocument {
  id: string; exists: boolean; studentUid: string; weekStartIso: string; weekEndIso: string; isoWeekKey: string;
  blocks: LiveWeeklyProgramBlock[]; summary: WeeklyProgramSummary; contentHash: string | null;
  coachWeeklyGoalNote: string | null; lastUpdatedByUid: string | null; lastUpdatedByRoleId: string | null; updatedAtMs: number;
  publishState: WeeklyProgramPublishState; hasPendingDraftRevision: boolean; publishVersion: number; publishedAtMs: number | null;
  dayCoachNotesByDay?: Partial<Record<ProgramDayOfWeek, string>>;
  dayStudentNotesByDay?: Partial<Record<ProgramDayOfWeek, string>>;
}

export interface LiveCoachDraftDocument {
  exists: boolean; programId: string; weekStartIso: string; blocks: LiveWeeklyProgramBlock[];
  contentHash: string | null; coachWeeklyGoalNote: string | null; isActiveDraft: boolean; updatedAtMs: number;
  dayCoachNotesByDay?: Partial<Record<ProgramDayOfWeek, string>>;
}

export interface StudentActiveBookOption {
  id: string; title: string; subjectId: string | null; subjectTitle: string | null;
  publisher: string | null; progressPercent: number | null;
  resourceId?: string | null;
  resourceType?: string | null;
  isbn?: string | null;
  levelId?: string | null;
  verificationStatus?: string | null;
  playlistUrlOrId?: string | null;
  completedTopicIds?: string[];
  topicQuestionCounts?: Record<string, number>;
  topicQuestionProposals?: TopicQuestionProposalsMap;
  topicQuestionMeta?: TopicQuestionMetaMap;
  solvedCountsByTopic?: Record<string, number>;
}

export interface StudentStreakSnapshot {
  currentStreak: number;
  longestStreak: number;
  streakFreezeCount: number;
  lastEvaluatedDateIso: string | null;
  lastOutcome: string | null;
  totalExamPenalties: number;
}

export interface WeeklyProgramTemplateItem {
  id: string; title: string; description: string | null; scope: 'personal' | 'institution' | 'system';
  ownerUid: string; orgId: string | null; examCategory: 'YKS' | 'LGS' | 'KPSS' | 'SCHOOL' | 'OTHER';
  trackId: string | null; tags: string[]; blocks: WeeklyProgramTemplateBlock[];
  totalPlannedMinutes: number; totalTargetQuestions: number; updatedAtMs: number;
}

export interface RecentWeeklyProgramMeta {
  id: string; weekStartIso: string; weekEndIso: string; isoWeekKey: string;
  totalBlocks: number; completedBlocks: number; blockCompletionPercent: number;
  plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number;
}

export type DraftBlockMutationAction =
  | { type: 'add'; block: Partial<LiveWeeklyProgramBlock> & { title: string; dayOfWeek: ProgramDayOfWeek; createdByUid: string } }
  | { type: 'update'; blockId: string; patch: Partial<LiveWeeklyProgramBlock> }
  | { type: 'delete'; blockId: string }
  | { type: 'move_day'; blockId: string; targetDayOfWeek: ProgramDayOfWeek; targetIndex?: number; targetStartTime?: string | null; targetEndTime?: string | null }
  | { type: 'reorder_day'; dayOfWeek: ProgramDayOfWeek; orderedBlockIds: readonly string[] };

export type WeeklyProgramStudioErrorCode =
  | 'CONCURRENT_MODIFICATION' | 'COACH_LOCKED_FORBIDDEN' | 'PARENT_READ_ONLY'
  | 'TUTOR_PRIVATE_LESSON_ONLY' | 'ACCESS_DENIED' | 'NOT_FOUND' | 'NOT_PUBLISHED' | 'EMPTY_SOURCE' | 'UNKNOWN';

const VALID_SCOPES = new Set<WeeklyProgramTemplateItem['scope']>(['personal', 'institution', 'system']);
const VALID_EXAM_CATEGORIES = new Set<WeeklyProgramTemplateItem['examCategory']>(['YKS', 'LGS', 'KPSS', 'SCHOOL', 'OTHER']);
const VALID_NUMERIC_UNITS = new Set<TaskNumericUnit>(['questions', 'minutes', 'pages', 'videos']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const trimOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim().length > 0 ? v.trim() : null);
const validIsoOrNull = (v: unknown): string | null => { const s = trimOrNull(v); return s && ISO_DATE_RE.test(s) ? s : null; };
const nonNegInt = (v: unknown, max: number, fallback = 0): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : fallback;
  return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.trunc(n))) : fallback;
};

/** Adım 3.7–3.10 genişletilmiş blok alanlarını kayıpsız normalize eder. */
export function normalizeExtendedBlockFields(
  raw: Partial<LiveWeeklyProgramBlock> & Record<string, unknown>,
  fallbackUid: string,
  fallbackOrderIndex = 1
): LiveWeeklyProgramBlock {
  const dowNum = Number(raw.dayOfWeek);
  const dayOfWeek = (Number.isInteger(dowNum) && dowNum >= 1 && dowNum <= 7 ? dowNum : 1) as ProgramDayOfWeek;
  const rawStatus = raw.status;
  const baseStatus: ProgramBlockStatus =
    rawStatus === 'awaiting_result' ? 'in_progress' : ((rawStatus as ProgramBlockStatus | undefined) ?? 'planned');
  const base = normalizeProgramBlock({
    ...(raw as Partial<WeeklyProgramBlock>),
    status: baseStatus,
    title: trimOrNull(raw.title) ?? 'Çalışma Bloğu',
    dayOfWeek,
    createdByUid: trimOrNull(raw.createdByUid) ?? fallbackUid,
    orderIndex: typeof raw.orderIndex === 'number' ? raw.orderIndex : fallbackOrderIndex,
  });

  const taskTypeId = trimOrNull(raw.taskTypeId);
  const measurementMode: TaskMeasurementMode | null =
    raw.measurementMode === 'numeric' || raw.measurementMode === 'boolean' ? raw.measurementMode : null;
  const rawWeightVal: unknown = raw.weight;
  const rawWeight =
    typeof rawWeightVal === 'number'
      ? rawWeightVal
      : typeof rawWeightVal === 'string' && rawWeightVal.trim() !== ''
        ? Number(rawWeightVal)
        : null;
  const weight = rawWeight !== null && Number.isFinite(rawWeight) && rawWeight >= 0 && rawWeight <= 10 ? Math.round(rawWeight * 1000) / 1000 : null;
  const rawOffset = typeof raw.spacedRepetitionOffsetDays === 'number' ? raw.spacedRepetitionOffsetDays : null;
  const spacedRepetitionOffsetDays = rawOffset !== null && Number.isFinite(rawOffset) && rawOffset > 0 ? Math.trunc(rawOffset) : null;
  const rawLastSw = typeof raw.lastStopwatchAtMs === 'number' ? raw.lastStopwatchAtMs : null;
  const lastStopwatchAtMs = rawLastSw !== null && Number.isFinite(rawLastSw) && rawLastSw > 0 ? Math.trunc(rawLastSw) : null;
  const requiresExamResultOnComplete =
    typeof raw.requiresExamResultOnComplete === 'boolean'
      ? raw.requiresExamResultOnComplete
      : base.blockType === 'mock_exam' || taskTypeId === 'mock_exam';

  return {
    ...base,
    status: rawStatus === 'awaiting_result' ? 'awaiting_result' : base.status,
    taskTypeId,
    measurementMode,
    weight,
    bookId: trimOrNull(raw.bookId),
    bookTitle: trimOrNull(raw.bookTitle),
    spacedRepetitionEnabled: base.blockType === 'break' ? false : raw.spacedRepetitionEnabled === true,
    spacedRepetitionSourceBlockId: trimOrNull(raw.spacedRepetitionSourceBlockId),
    spacedRepetitionOffsetDays,
    ...(raw.repetitionModel === 'daily_1_3_7_14_30' || raw.repetitionModel === 'milestone_4w_12w'
      ? { repetitionModel: raw.repetitionModel }
      : {}),
    ...(raw.repetitionStartStep === 'level1' || raw.repetitionStartStep === 'level2' || raw.repetitionStartStep === 'level3'
      ? { repetitionStartStep: raw.repetitionStartStep }
      : {}),
    ...(typeof raw.allowVirtualBooks === 'boolean' ? { allowVirtualBooks: raw.allowVirtualBooks } : {}),
    awaitingResultSinceIso: validIsoOrNull(raw.awaitingResultSinceIso),
    linkedExamResultId: trimOrNull(raw.linkedExamResultId),
    examPenaltyAppliedAtIso: validIsoOrNull(raw.examPenaltyAppliedAtIso),
    requiresExamResultOnComplete,
    stopwatchSecondsTotal: nonNegInt(raw.stopwatchSecondsTotal, 10_000_000, 0),
    stopwatchSessionCount: nonNegInt(raw.stopwatchSessionCount, 100_000, 0),
    lastStopwatchAtMs,
    ...(raw.isExtra === true ? { isExtra: true } : {}),
    ...(trimOrNull(raw.videoId) ? { videoId: trimOrNull(raw.videoId) } : {}),
    ...(trimOrNull(raw.videoUrl) ? { videoUrl: trimOrNull(raw.videoUrl) } : {}),
    ...(trimOrNull(raw.channelTitle) ? { channelTitle: trimOrNull(raw.channelTitle) } : {}),
    ...(typeof raw.splitIndex === 'number' && Number.isFinite(raw.splitIndex) && raw.splitIndex > 0 ? { splitIndex: Math.trunc(raw.splitIndex) } : {}),
    ...(typeof raw.totalSplits === 'number' && Number.isFinite(raw.totalSplits) && raw.totalSplits > 1 ? { totalSplits: Math.trunc(raw.totalSplits) } : {}),
  };
}

function toLegacyEngineBlocks(blocks: readonly LiveWeeklyProgramBlock[]): WeeklyProgramBlock[] {
  return blocks.map((b) =>
    b.status === 'awaiting_result' ? ({ ...b, status: 'in_progress' } as WeeklyProgramBlock) : (b as WeeklyProgramBlock)
  );
}

function sortExtendedBlocks(blocks: readonly LiveWeeklyProgramBlock[]): LiveWeeklyProgramBlock[] {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return sortDayProgramBlocks(toLegacyEngineBlocks(blocks)).map((b) => byId.get(b.id) ?? b);
}

function parseRawBlocks(rawBlocks: unknown, fallbackUid: string): LiveWeeklyProgramBlock[] {
  if (!Array.isArray(rawBlocks)) return [];
  const out: LiveWeeklyProgramBlock[] = [];
  for (let i = 0; i < rawBlocks.length; i += 1) {
    const entry = rawBlocks[i];
    if (!isRecord(entry) || !trimOrNull(entry.title)) continue;
    out.push(normalizeExtendedBlockFields(entry, fallbackUid, i + 1));
  }
  return sortExtendedBlocks(out);
}

function reindexDays(blocks: readonly LiveWeeklyProgramBlock[], daysToReindex: readonly ProgramDayOfWeek[]): LiveWeeklyProgramBlock[] {
  const targetSet = new Set(daysToReindex);
  const counters = new Map<ProgramDayOfWeek, number>();
  return blocks.map((blk) => {
    if (!targetSet.has(blk.dayOfWeek)) return blk;
    const nextOrder = (counters.get(blk.dayOfWeek) ?? 0) + 1;
    counters.set(blk.dayOfWeek, nextOrder);
    return blk.orderIndex === nextOrder ? blk : { ...blk, orderIndex: nextOrder };
  });
}

/** Henüz Firestore dokümanı bulunmayan bir 7 günlük pencere için boş canlı program nesnesi üretir. */
export function createEmptyWeeklyProgramDocument(studentUid: string, weekStartIso: string): LiveWeeklyProgramDocument {
  const cleanUid = studentUid.trim();
  const week = resolveRollingWindowDescriptor(weekStartIso);
  return {
    id: buildWeeklyProgramDocId(cleanUid, week.weekStartIso), exists: false, studentUid: cleanUid,
    weekStartIso: week.weekStartIso, weekEndIso: week.weekEndIso, isoWeekKey: week.isoWeekKey,
    blocks: [], summary: computeWeeklyProgramSummary({ weekStartIso: week.weekStartIso, blocks: [] }),
    contentHash: null, coachWeeklyGoalNote: null, lastUpdatedByUid: null, lastUpdatedByRoleId: null, updatedAtMs: 0,
    publishState: 'draft', hasPendingDraftRevision: false, publishVersion: 0, publishedAtMs: null,
  };
}

/** Henüz koç taslağı bulunmayan 7 günlük pencere için boş taslak nesnesi üretir. */
export function createEmptyCoachDraftDocument(studentUid: string, weekStartIso: string): LiveCoachDraftDocument {
  const week = resolveRollingWindowDescriptor(weekStartIso);
  return {
    exists: false, programId: buildWeeklyProgramDocId(studentUid.trim(), week.weekStartIso),
    weekStartIso: week.weekStartIso, blocks: [], contentHash: null, coachWeeklyGoalNote: null,
    isActiveDraft: false, updatedAtMs: 0,
  };
}

/** Ham Firestore snapshot verisini tip güvenli ve güncel KPI'lı `LiveWeeklyProgramDocument` nesnesine normalize eder. */
export function normalizeLiveWeeklyProgramSnapshot(params: {
  studentUid: string; weekStartIso: string; rawData: Record<string, unknown> | null | undefined;
}): LiveWeeklyProgramDocument {
  const { studentUid, weekStartIso, rawData } = params;
  if (!rawData || rawData.isDeleted === true) return createEmptyWeeklyProgramDocument(studentUid, weekStartIso);
  const cleanUid = studentUid.trim();
  const week = resolveRollingWindowDescriptor(trimOrNull(rawData.weekStartIso) ?? weekStartIso);
  const blocks = parseRawBlocks(rawData.blocks, trimOrNull(rawData.lastUpdatedByUid) ?? cleanUid);
  const engineBlocks = toLegacyEngineBlocks(blocks);
  const summary = computeWeeklyProgramSummary({ weekStartIso: week.weekStartIso, blocks: engineBlocks });
  const contentHash = trimOrNull(rawData.contentHash) ?? computeWeeklyProgramContentHash(week.weekStartIso, engineBlocks);
  const publishState: WeeklyProgramPublishState = rawData.publishState === 'draft' ? 'draft' : 'published';
  const publishedAtMs = rawData.publishedAt ? safeTimestampToMs(rawData.publishedAt, 0) || null : null;
  return {
    id: buildWeeklyProgramDocId(cleanUid, week.weekStartIso), exists: true, studentUid: cleanUid,
    weekStartIso: week.weekStartIso, weekEndIso: week.weekEndIso, isoWeekKey: week.isoWeekKey, blocks, summary, contentHash,
    coachWeeklyGoalNote: trimOrNull(rawData.coachWeeklyGoalNote), lastUpdatedByUid: trimOrNull(rawData.lastUpdatedByUid),
    lastUpdatedByRoleId: trimOrNull(rawData.lastUpdatedByRoleId), updatedAtMs: safeTimestampToMs(rawData.updatedAt ?? rawData.createdAt, 0),
    publishState, hasPendingDraftRevision: rawData.hasPendingDraftRevision === true,
    publishVersion: nonNegInt(rawData.publishVersion, 100_000, publishState === 'published' ? 1 : 0), publishedAtMs,
  };
}

/** Taslak blok dizisine immutability garantisiyle ve genişletilmiş alanları koruyarak mutasyon uygular. */
export function applyDraftBlockMutation(blocks: readonly LiveWeeklyProgramBlock[], action: DraftBlockMutationAction): LiveWeeklyProgramBlock[] {
  if (action.type === 'add') {
    const dayCount = blocks.filter((b) => b.dayOfWeek === action.block.dayOfWeek).length;
    const created = normalizeExtendedBlockFields({ ...action.block, orderIndex: dayCount + 1 }, action.block.createdByUid, dayCount + 1);
    return sortExtendedBlocks(reindexDays([...blocks, created], [created.dayOfWeek]));
  }
  if (action.type === 'update') {
    const prev = blocks.find((b) => b.id === action.blockId);
    if (!prev) return [...blocks];
    const updated = normalizeExtendedBlockFields({ ...prev, ...action.patch, id: prev.id }, prev.createdByUid, prev.orderIndex);
    const next = blocks.map((b) => (b.id === prev.id ? updated : b));
    return sortExtendedBlocks(reindexDays(next, prev.dayOfWeek === updated.dayOfWeek ? [prev.dayOfWeek] : [prev.dayOfWeek, updated.dayOfWeek]));
  }
  if (action.type === 'delete') {
    const prev = blocks.find((b) => b.id === action.blockId);
    if (!prev) return [...blocks];
    return sortExtendedBlocks(reindexDays(blocks.filter((b) => b.id !== action.blockId), [prev.dayOfWeek]));
  }
  if (action.type === 'move_day') {
    const prev = blocks.find((b) => b.id === action.blockId);
    if (!prev) return [...blocks];
    const nextStartTime = action.targetStartTime !== undefined ? action.targetStartTime : prev.startTime;
    const nextEndTime = action.targetEndTime !== undefined ? action.targetEndTime : (action.targetStartTime !== undefined ? null : prev.endTime);
    const remaining = blocks.filter((b) => b.id !== prev.id);
    const targetDayExisting = sortExtendedBlocks(remaining.filter((b) => b.dayOfWeek === action.targetDayOfWeek));
    const clampedIndex =
      typeof action.targetIndex === 'number' && Number.isFinite(action.targetIndex)
        ? Math.min(targetDayExisting.length, Math.max(0, Math.trunc(action.targetIndex)))
        : targetDayExisting.length;
    const moved = normalizeExtendedBlockFields(
      { ...prev, dayOfWeek: action.targetDayOfWeek, startTime: nextStartTime, endTime: nextEndTime, orderIndex: clampedIndex + 1 },
      prev.createdByUid, clampedIndex + 1
    );
    const nextTargetDay = [...targetDayExisting];
    nextTargetDay.splice(clampedIndex, 0, moved);
    const reorderedTarget = nextTargetDay.map((blk, idx) => ({ ...blk, orderIndex: idx + 1 }));
    const others = remaining.filter((b) => b.dayOfWeek !== action.targetDayOfWeek);
    return sortExtendedBlocks(reindexDays([...others, ...reorderedTarget], [prev.dayOfWeek]));
  }
  const dayBlocks = blocks.filter((b) => b.dayOfWeek === action.dayOfWeek);
  const byId = new Map(dayBlocks.map((b) => [b.id, b]));
  const ordered: LiveWeeklyProgramBlock[] = [];
  const seen = new Set<string>();
  for (const id of action.orderedBlockIds) { const found = byId.get(id); if (found && !seen.has(id)) { ordered.push(found); seen.add(id); } }
  for (const blk of dayBlocks) if (!seen.has(blk.id)) ordered.push(blk);
  const reorderedDay = ordered.map((blk, idx) => ({ ...blk, orderIndex: idx + 1 }));
  return sortExtendedBlocks([...blocks.filter((b) => b.dayOfWeek !== action.dayOfWeek), ...reorderedDay]);
}

/** Yalnızca eşleşen bloğun yürütme alanlarını günceller; plan/kilit/koç notu/genişletilmiş alanlara asla dokunmaz. */
export function applyOptimisticBlockExecution(
  blocks: readonly LiveWeeklyProgramBlock[],
  input: {
    blockId: string; status: ExtendedProgramBlockStatus; actualMinutes?: number; completedQuestions?: number;
    correctCount?: number | null; wrongCount?: number | null; blankCount?: number | null;
    studentReflection?: string | null; awaitingResultSinceIso?: string | null;
  }
): LiveWeeklyProgramBlock[] {
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Number.isFinite(v) ? Math.trunc(v) : 0));
  return blocks.map((blk) => blk.id !== input.blockId ? blk : {
    ...blk, status: input.status,
    actualMinutes: input.actualMinutes !== undefined ? clamp(input.actualMinutes, 1440) : blk.actualMinutes,
    completedQuestions: input.completedQuestions !== undefined ? clamp(input.completedQuestions, 1000) : blk.completedQuestions,
    correctCount: input.correctCount === undefined ? blk.correctCount : (input.correctCount === null ? null : clamp(input.correctCount, 1000)),
    wrongCount: input.wrongCount === undefined ? blk.wrongCount : (input.wrongCount === null ? null : clamp(input.wrongCount, 1000)),
    blankCount: input.blankCount === undefined ? blk.blankCount : (input.blankCount === null ? null : clamp(input.blankCount, 1000)),
    studentReflection: input.studentReflection === undefined ? blk.studentReflection : trimOrNull(input.studentReflection),
    awaitingResultSinceIso: input.awaitingResultSinceIso !== undefined ? input.awaitingResultSinceIso : blk.awaitingResultSinceIso,
  });
}

/** Sunucudan gelen yeni snapshot'ın yerel taslakla nasıl uzlaştırılacağını deterministik belirler. */
export function reconcileServerProgramWithDraft(params: {
  hasUnsavedChanges: boolean; baseContentHash: string | null; incomingServerHash: string | null;
}): 'sync_live' | 'mark_external_conflict' | 'noop' {
  if (!params.hasUnsavedChanges) return 'sync_live';
  return params.incomingServerHash !== params.baseContentHash ? 'mark_external_conflict' : 'noop';
}

/** Çoklu şablon kovalarını ID bazında tekilleştirir ve `updatedAtMs` azalan (eşitse Türkçe alfabetik) sıralar. */
export function dedupeAndSortTemplates(buckets: readonly (readonly WeeklyProgramTemplateItem[])[]): WeeklyProgramTemplateItem[] {
  const byId = new Map<string, WeeklyProgramTemplateItem>();
  for (const bucket of buckets) {
    for (const item of bucket) {
      const existing = byId.get(item.id);
      if (!existing || item.updatedAtMs >= existing.updatedAtMs) byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.title.localeCompare(b.title, 'tr'));
}

/** Cloud Functions / Firestore hata nesnelerini standart Stüdyo hata koduna sınıflandırır. */
export function classifyWeeklyProgramError(error: unknown): { code: WeeklyProgramStudioErrorCode; rawMessage: string } {
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const codeField = isRecord(error) && typeof error.code === 'string' ? error.code : '';
  const combined = `${codeField} ${rawMessage}`;
  if (combined.includes('WEEKLY_PROGRAM_CONCURRENT_MODIFICATION') || combined.includes('WEEKLY_DRAFT_CONCURRENT_MODIFICATION')) return { code: 'CONCURRENT_MODIFICATION', rawMessage };
  if (combined.includes('PROGRAM_NOT_PUBLISHED')) return { code: 'NOT_PUBLISHED', rawMessage };
  if (combined.includes('NO_DRAFT_TO_PUBLISH') || combined.includes('SOURCE_WEEK_EMPTY')) return { code: 'EMPTY_SOURCE', rawMessage };
  if (combined.includes('COACH_LOCKED_BLOCK_MODIFICATION_FORBIDDEN')) return { code: 'COACH_LOCKED_FORBIDDEN', rawMessage };
  if (combined.includes('PARENT_READ_ONLY')) return { code: 'PARENT_READ_ONLY', rawMessage };
  if (combined.includes('TUTOR_PRIVATE_LESSON_ONLY')) return { code: 'TUTOR_PRIVATE_LESSON_ONLY', rawMessage };
  if (combined.includes('COACH_PROGRAM_AUTHORITY_REQUIRED') || combined.includes('permission-denied') || combined.includes('ACCESS_DENIED') || combined.includes('FORBIDDEN')) return { code: 'ACCESS_DENIED', rawMessage };
  if (combined.includes('not-found') || combined.includes('NOT_FOUND')) return { code: 'NOT_FOUND', rawMessage };
  return { code: 'UNKNOWN', rawMessage };
}

function extractWeeklyGoalNoteFromDay1(
  day1Data: Record<string, unknown> | null,
  field: 'note' | 'draftNote'
): string | null {
  if (!day1Data || !isRecord(day1Data.providerNotes)) return null;
  for (const [key, val] of Object.entries(day1Data.providerNotes)) {
    if (!isRecord(val)) continue;
    if (key.startsWith('weekly_goal_') || val.role === 'coach_weekly_goal') {
      const candidate = field === 'draftNote'
        ? (trimOrNull(val.draftNote) ?? trimOrNull(val.note))
        : trimOrNull(val.note);
      if (candidate) return candidate;
    }
  }
  return null;
}

function extractDayCoachNote(
  dayData: Record<string, unknown> | null,
  field: 'note' | 'draftNote'
): string | null {
  if (!dayData || !isRecord(dayData.providerNotes)) return null;
  for (const [key, val] of Object.entries(dayData.providerNotes)) {
    if (key.startsWith('weekly_goal_') || !isRecord(val)) continue;
    if (val.role !== 'coach') continue;
    const candidate = field === 'draftNote'
      ? (trimOrNull(val.draftNote) ?? trimOrNull(val.note))
      : trimOrNull(val.note);
    if (candidate) return candidate;
  }
  return null;
}

function parseSlotBlocks(
  rawTasks: unknown,
  slot: ProgramDayOfWeek,
  fallbackUid: string
): LiveWeeklyProgramBlock[] {
  if (!Array.isArray(rawTasks)) return [];
  const out: LiveWeeklyProgramBlock[] = [];
  for (let i = 0; i < rawTasks.length; i += 1) {
    const entry = rawTasks[i];
    if (!isRecord(entry) || !trimOrNull(entry.title)) continue;
    out.push(normalizeExtendedBlockFields({ ...entry, dayOfWeek: slot }, fallbackUid, i + 1));
  }
  return out;
}

/** Kayan 7 günlük pencere için 7 adet `daily_programs/{studentId}_{YYYY-MM-DD}` dokümanına canlı abonelik açar (sıfır bileşik indeks). */
export function subscribeWeeklyProgram(params: {
  studentUid: string; weekStartIso: string; onData: (doc: LiveWeeklyProgramDocument) => void; onError: (error: Error) => void;
}): Unsubscribe {
  const cleanUid = params.studentUid.trim();
  if (!cleanUid) return () => {};
  const week = resolveRollingWindowDescriptor(params.weekStartIso);
  const slotDocs = new Map<ProgramDayOfWeek, Record<string, unknown> | null>();
  const initializedSlots = new Set<ProgramDayOfWeek>();
  let disposed = false;

  const emitCombined = () => {
    if (disposed || initializedSlots.size < week.days.length) return;
    let exists = false;
    let anyPublished = false;
    let anyHasDraft = false;
    let latestUpdatedAtMs = 0;
    let latestPublishedAtMs = 0;
    const combinedBlocks: LiveWeeklyProgramBlock[] = [];

    for (const day of week.days) {
      const data = slotDocs.get(day.dayOfWeek) ?? null;
      if (!data) continue;
      exists = true;
      const tasks = Array.isArray(data.tasks) ? data.tasks : [];
      if (data.isPublished === true || (tasks.length > 0 && data.isPublished !== false)) {
        anyPublished = true;
      }
      if (data.hasDraft === true) anyHasDraft = true;
      const upd = safeTimestampToMs(data.updatedAt, 0);
      if (upd > latestUpdatedAtMs) latestUpdatedAtMs = upd;
      const pub = safeTimestampToMs(data.publishedAt, 0);
      if (pub > latestPublishedAtMs) latestPublishedAtMs = pub;
      combinedBlocks.push(...parseSlotBlocks(tasks, day.dayOfWeek, cleanUid));
    }

    if (!exists) {
      params.onData(createEmptyWeeklyProgramDocument(cleanUid, week.weekStartIso));
      return;
    }

    const dayCoachNotesByDay: Partial<Record<ProgramDayOfWeek, string>> = {};
    const dayStudentNotesByDay: Partial<Record<ProgramDayOfWeek, string>> = {};
    for (const day of week.days) {
      const data = slotDocs.get(day.dayOfWeek) ?? null;
      if (!data) continue;
      const cn = extractDayCoachNote(data, 'note');
      if (cn) dayCoachNotesByDay[day.dayOfWeek] = cn;
      const sn = trimOrNull(data.studentNote);
      if (sn) dayStudentNotesByDay[day.dayOfWeek] = sn;
    }

    const sortedBlocks = sortExtendedBlocks(combinedBlocks);
    const engineBlocks = toLegacyEngineBlocks(sortedBlocks);
    const summary = computeWeeklyProgramSummary({ weekStartIso: week.weekStartIso, blocks: engineBlocks });
    const contentHash = computeWeeklyProgramContentHash(week.weekStartIso, engineBlocks);
    const day1Data = slotDocs.get(1) ?? null;
    const publishState: WeeklyProgramPublishState = anyPublished ? 'published' : 'draft';

    params.onData({
      id: buildDailyProgramDocId(cleanUid, week.weekStartIso),
      exists: true,
      studentUid: cleanUid,
      weekStartIso: week.weekStartIso,
      weekEndIso: week.weekEndIso,
      isoWeekKey: week.isoWeekKey,
      blocks: sortedBlocks,
      summary,
      contentHash,
      coachWeeklyGoalNote: extractWeeklyGoalNoteFromDay1(day1Data, 'note'),
      lastUpdatedByUid: null,
      lastUpdatedByRoleId: null,
      updatedAtMs: latestUpdatedAtMs,
      publishState,
      hasPendingDraftRevision: publishState === 'published' && anyHasDraft,
      publishVersion: publishState === 'published' ? 1 : 0,
      publishedAtMs: latestPublishedAtMs > 0 ? latestPublishedAtMs : null,
      dayCoachNotesByDay,
      dayStudentNotesByDay,
    });
  };

  const unsubscribers = week.days.map((day) => {
    const docId = buildDailyProgramDocId(cleanUid, day.dateIso);
    return onSnapshot(
      doc(db, WEEKLY_PROGRAM_COLLECTIONS.programs, docId),
      (snap) => {
        slotDocs.set(day.dayOfWeek, snap.exists() ? (snap.data() as Record<string, unknown>) : null);
        initializedSlots.add(day.dayOfWeek);
        emitCombined();
      },
      (err) => {
        errorService.capture(err, { source: 'client', collection: WEEKLY_PROGRAM_COLLECTIONS.programs, docId, operation: 'subscribeWeeklyProgram' });
        params.onError(err instanceof Error ? err : new Error(String(err)));
      }
    );
  });

  return () => {
    disposed = true;
    for (const unsub of unsubscribers) unsub();
  };
}

/** Koç / Super Admin için kayan 7 günlük `daily_programs` dokümanlarındaki `draftTasks` alanlarına canlı abonelik açar. */
export function subscribeCoachProgramDraft(params: {
  studentUid: string; weekStartIso: string; onData: (draft: LiveCoachDraftDocument) => void; onError: (error: Error) => void;
}): Unsubscribe {
  const cleanUid = params.studentUid.trim();
  if (!cleanUid) return () => {};
  const week = resolveRollingWindowDescriptor(params.weekStartIso);
  const programId = buildDailyProgramDocId(cleanUid, week.weekStartIso);
  const slotDocs = new Map<ProgramDayOfWeek, Record<string, unknown> | null>();
  const initializedSlots = new Set<ProgramDayOfWeek>();
  let disposed = false;

  const emitDraft = () => {
    if (disposed || initializedSlots.size < week.days.length) return;
    let anyHasDraft = false;
    let latestUpdatedAtMs = 0;

    for (const day of week.days) {
      const data = slotDocs.get(day.dayOfWeek) ?? null;
      if (!data) continue;
      if (data.hasDraft === true) anyHasDraft = true;
      const upd = safeTimestampToMs(data.updatedAt, 0);
      if (upd > latestUpdatedAtMs) latestUpdatedAtMs = upd;
    }

    if (!anyHasDraft) {
      params.onData(createEmptyCoachDraftDocument(cleanUid, week.weekStartIso));
      return;
    }

    const draftBlocks: LiveWeeklyProgramBlock[] = [];
    for (const day of week.days) {
      const data = slotDocs.get(day.dayOfWeek) ?? null;
      if (!data) continue;
      const sourceArr = data.hasDraft === true
        ? (Array.isArray(data.draftTasks) ? data.draftTasks : [])
        : (Array.isArray(data.tasks) ? data.tasks : []);
      draftBlocks.push(...parseSlotBlocks(sourceArr, day.dayOfWeek, cleanUid));
    }

    const dayCoachNotesByDay: Partial<Record<ProgramDayOfWeek, string>> = {};
    for (const day of week.days) {
      const data = slotDocs.get(day.dayOfWeek) ?? null;
      if (!data) continue;
      const cn = extractDayCoachNote(data, 'draftNote');
      if (cn) dayCoachNotesByDay[day.dayOfWeek] = cn;
    }

    const sortedBlocks = sortExtendedBlocks(draftBlocks);
    const contentHash = computeWeeklyProgramContentHash(week.weekStartIso, toLegacyEngineBlocks(sortedBlocks));
    const day1Data = slotDocs.get(1) ?? null;

    params.onData({
      exists: true,
      programId,
      weekStartIso: week.weekStartIso,
      blocks: sortedBlocks,
      contentHash,
      coachWeeklyGoalNote: extractWeeklyGoalNoteFromDay1(day1Data, 'draftNote'),
      isActiveDraft: true,
      updatedAtMs: latestUpdatedAtMs,
      dayCoachNotesByDay,
    });
  };

  const unsubscribers = week.days.map((day) => {
    const docId = buildDailyProgramDocId(cleanUid, day.dateIso);
    return onSnapshot(
      doc(db, WEEKLY_PROGRAM_COLLECTIONS.programs, docId),
      (snap) => {
        slotDocs.set(day.dayOfWeek, snap.exists() ? (snap.data() as Record<string, unknown>) : null);
        initializedSlots.add(day.dayOfWeek);
        emitDraft();
      },
      (err) => {
        errorService.capture(err, { source: 'client', collection: WEEKLY_PROGRAM_COLLECTIONS.programs, docId, operation: 'subscribeCoachProgramDraft' });
        params.onError(err instanceof Error ? err : new Error(String(err)));
      }
    );
  });

  return () => {
    disposed = true;
    for (const unsub of unsubscribers) unsub();
  };
}

/** Öğrencinin aktif kitaplarını tek-alanlı indeks-güvenli `student_books` sorgusuyla okur; hata halinde güvenli `[]` döner. */
export async function listStudentActiveBooks(studentUid: string): Promise<StudentActiveBookOption[]> {
  const cleanUid = studentUid.trim();
  if (!cleanUid) return [];
  try {
    const colRef = collection(db, WEEKLY_PROGRAM_COLLECTIONS.studentBooks);
    let snap = await getDocs(query(colRef, where('studentId', '==', cleanUid), firestoreLimit(60)));
    if (snap.empty) {
      snap = await getDocs(query(colRef, where('studentUid', '==', cleanUid), firestoreLimit(60)));
    }
    if (snap.empty) return [];

    const catalogById = new Map<
      string,
      {
        title: string;
        subjectId: string | null;
        subjectTitle: string | null;
        levelId: string | null;
        isbn: string | null;
        publisher: string | null;
        resourceType: string | null;
        verificationStatus: string | null;
        playlistUrlOrId: string | null;
        topicQuestionCounts: Record<string, number>;
        topicQuestionProposals: TopicQuestionProposalsMap;
        topicQuestionMeta: TopicQuestionMetaMap;
      }
    >();

    const parseNumMap = (raw: unknown): Record<string, number> => {
      if (!raw || typeof raw !== 'object') return {};
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          out[k] = Math.round(v);
        }
      }
      return out;
    };

    const parseProposals = (raw: unknown): TopicQuestionProposalsMap => {
      if (!raw || typeof raw !== 'object') return {};
      const out: TopicQuestionProposalsMap = {};
      for (const [tid, votes] of Object.entries(raw as Record<string, unknown>)) {
        if (!votes || typeof votes !== 'object') continue;
        const cleanVotes = parseNumMap(votes);
        if (Object.keys(cleanVotes).length > 0) out[tid] = cleanVotes;
      }
      return out;
    };

    const parseMeta = (raw: unknown): TopicQuestionMetaMap => {
      if (!raw || typeof raw !== 'object') return {};
      const out: TopicQuestionMetaMap = {};
      for (const [tid, entry] of Object.entries(raw as Record<string, unknown>)) {
        if (!entry || typeof entry !== 'object') continue;
        const e = entry as Record<string, unknown>;
        const status =
          e.status === 'admin_verified' || e.status === 'consensus_verified' || e.status === 'pending'
            ? e.status
            : 'pending';
        out[tid] = {
          status,
          confirmedCount: typeof e.confirmedCount === 'number' && Number.isFinite(e.confirmedCount) ? Math.round(e.confirmedCount) : 0,
          agreementCount: typeof e.agreementCount === 'number' && Number.isFinite(e.agreementCount) ? Math.round(e.agreementCount) : 0,
          updatedByUid: trimOrNull(e.updatedByUid),
          updatedAtMs: typeof e.updatedAtMs === 'number' && Number.isFinite(e.updatedAtMs) ? e.updatedAtMs : undefined,
        };
      }
      return out;
    };

    const registerCatalogDoc = (docId: string, rd: DocumentData) => {
      if (rd.isDeleted === true) return;
      const rTitle = trimOrNull(rd.title);
      if (!rTitle) return;
      catalogById.set(docId, {
        title: rTitle,
        subjectId: trimOrNull(rd.subjectId),
        subjectTitle: trimOrNull(rd.subjectTitle),
        levelId: trimOrNull(rd.levelId),
        isbn: trimOrNull(rd.isbn),
        publisher: trimOrNull(rd.publisher) ?? trimOrNull(rd.channelName),
        resourceType: trimOrNull(rd.resourceType) ?? trimOrNull(rd.type),
        verificationStatus: trimOrNull(rd.verificationStatus),
        playlistUrlOrId: trimOrNull(rd.playlistId) ?? trimOrNull(rd.url) ?? trimOrNull(rd.playlistUrl),
        topicQuestionCounts: parseNumMap(rd.topicQuestionCounts),
        topicQuestionProposals: parseProposals(rd.topicQuestionProposals),
        topicQuestionMeta: parseMeta(rd.topicQuestionMeta),
      });
    };

    const referencedResourceIds = Array.from(
      new Set(
        snap.docs
          .map((d) => trimOrNull(d.data().resourceId))
          .filter((rid): rid is string => Boolean(rid && !rid.startsWith('custom_')))
      )
    );

    if (referencedResourceIds.length > 0) {
      try {
        const resSnap = await getDocs(
          query(
            collection(db, WEEKLY_PROGRAM_COLLECTIONS.resourcesCatalog),
            where('verificationStatus', '==', 'verified'),
            firestoreLimit(120)
          )
        );
        for (const rDoc of resSnap.docs) {
          registerCatalogDoc(rDoc.id, rDoc.data());
        }
      } catch { /* katalog toplu okuma başarısız olursa tekil getDoc fallback çalışır */ }

      const missingIds = referencedResourceIds.filter((rid) => !catalogById.has(rid)).slice(0, 30);
      if (missingIds.length > 0) {
        await Promise.all(
          missingIds.map(async (rid) => {
            try {
              const singleSnap = await getDoc(doc(db, WEEKLY_PROGRAM_COLLECTIONS.resourcesCatalog, rid));
              if (singleSnap.exists()) {
                registerCatalogDoc(singleSnap.id, singleSnap.data());
              }
            } catch { /* yetkisiz veya silinmiş kaynak sessizce atlanır */ }
          })
        );
      }
    }

    const options: StudentActiveBookOption[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      if (data.isDeleted === true || data.status === 'archived' || data.status === 'completed') continue;
      const resourceId = trimOrNull(data.resourceId);
      const cat = resourceId ? catalogById.get(resourceId) : undefined;
      const fallbackTitle = resourceId?.startsWith('custom_')
        ? resourceId.replace(/^custom_/, '').replace(/_/g, ' ')
        : (resourceId ?? '');
      const title = trimOrNull(data.bookTitle) ?? trimOrNull(data.title) ?? trimOrNull(data.customTitle) ?? cat?.title ?? fallbackTitle;
      if (!title) continue;
      const rawPct = typeof data.completionPercentage === 'number' ? data.completionPercentage : typeof data.progressPercent === 'number' ? data.progressPercent : null;
      const completedTopicIds = Array.isArray(data.completedTopicIds)
        ? data.completedTopicIds.map(String).filter(Boolean)
        : Array.isArray(data.completedTopics)
          ? data.completedTopics.map(String).filter(Boolean)
          : [];
      const solvedCountsByTopic = parseNumMap(data.solvedCountsByTopic);
      options.push({
        id: d.id,
        title,
        subjectId: trimOrNull(data.subjectId) ?? cat?.subjectId ?? null,
        subjectTitle: trimOrNull(data.subjectTitle) ?? cat?.subjectTitle ?? null,
        publisher: trimOrNull(data.publisher) ?? cat?.publisher ?? null,
        progressPercent: rawPct !== null && Number.isFinite(rawPct) ? Math.min(100, Math.max(0, Math.round(rawPct))) : null,
        resourceId,
        resourceType: trimOrNull(data.resourceType) ?? cat?.resourceType ?? null,
        isbn: trimOrNull(data.isbn) ?? cat?.isbn ?? null,
        levelId: trimOrNull(data.levelId) ?? cat?.levelId ?? null,
        verificationStatus: cat?.verificationStatus ?? null,
        playlistUrlOrId: trimOrNull(data.playlistUrl) ?? trimOrNull(data.playlistId) ?? trimOrNull(data.url) ?? cat?.playlistUrlOrId ?? null,
        completedTopicIds,
        topicQuestionCounts: cat?.topicQuestionCounts ?? {},
        topicQuestionProposals: cat?.topicQuestionProposals ?? {},
        topicQuestionMeta: cat?.topicQuestionMeta ?? {},
        solvedCountsByTopic,
      });
    }
    return options.sort((a, b) => a.title.localeCompare(b.title, 'tr'));
  } catch {
    return [];
  }
}

/** Dinamik görev türlerini varsayılan 8 tür üzerine `program_task_types` koleksiyonundan birleştirir; hata halinde varsayılanları döner. */
export async function listDynamicProgramTaskTypes(): Promise<DynamicProgramTaskTypeConfig[]> {
  const byId = new Map<string, DynamicProgramTaskTypeConfig>(
    Object.values(DEFAULT_PROGRAM_TASK_TYPES).map((cfg) => [cfg.id, { ...cfg }])
  );
  try {
    const snap = await getDocs(query(collection(db, WEEKLY_PROGRAM_COLLECTIONS.programTaskTypes), firestoreLimit(40)));
    for (const d of snap.docs) {
      const data = d.data();
      if (data.isDeleted === true || data.isActive === false) continue;
      const id = trimOrNull(data.id) ?? d.id;
      const labelTr = trimOrNull(data.labelTr) ?? trimOrNull(data.label);
      if (!id || !labelTr) continue;
      const existing = byId.get(id);
      const measurementMode: TaskMeasurementMode =
        data.measurementMode === 'numeric' || data.measurementMode === 'boolean'
          ? data.measurementMode : (existing?.measurementMode ?? 'boolean');
      const numericUnit: TaskNumericUnit | null =
        typeof data.numericUnit === 'string' && VALID_NUMERIC_UNITS.has(data.numericUnit as TaskNumericUnit)
          ? (data.numericUnit as TaskNumericUnit) : (existing?.numericUnit ?? null);
      const rawW = typeof data.defaultWeight === 'number' && Number.isFinite(data.defaultWeight) && data.defaultWeight >= 0 && data.defaultWeight <= 10
        ? Math.round(data.defaultWeight * 1000) / 1000 : (existing?.defaultWeight ?? 1.0);
      byId.set(id, {
        id, labelTr, measurementMode, numericUnit, defaultWeight: rawW,
        requiresExamResultOnComplete: typeof data.requiresExamResultOnComplete === 'boolean' ? data.requiresExamResultOnComplete : (existing?.requiresExamResultOnComplete ?? false),
        countsTowardStreak: typeof data.countsTowardStreak === 'boolean' ? data.countsTowardStreak : (existing?.countsTowardStreak ?? id !== 'break'),
      });
    }
  } catch { /* sessizce varsayılan 8 görev türünü döndür */ }
  return Array.from(byId.values());
}

function deriveTemplateExamCategory(levelId: string | null): WeeklyProgramTemplateItem['examCategory'] {
  if (!levelId) return 'YKS';
  const low = levelId.toLowerCase();
  if (low.includes('lgs')) return 'LGS';
  if (low.includes('kpss')) return 'KPSS';
  if (low.includes('school') || low.includes('okul')) return 'SCHOOL';
  return 'YKS';
}

function mapTemplateDoc(docId: string, data: DocumentData): WeeklyProgramTemplateItem | null {
  if (data.isDeleted === true) return null;
  const title = trimOrNull(data.title);
  if (!title) return null;
  const ownerUid = trimOrNull(data.ownerUserId) ?? trimOrNull(data.ownerUid) ?? '';
  const orgId = trimOrNull(data.orgId);

  const rawBlocks: LiveWeeklyProgramBlock[] = [];
  if (Array.isArray(data.dayOffsetBlocks)) {
    for (const entry of data.dayOffsetBlocks) {
      if (!isRecord(entry)) continue;
      const offsetRaw = Number(entry.dayOffset);
      const slot = (Number.isInteger(offsetRaw) ? Math.min(6, Math.max(0, offsetRaw)) + 1 : 1) as ProgramDayOfWeek;
      rawBlocks.push(...parseSlotBlocks(entry.tasks, slot, ownerUid));
    }
  } else if (Array.isArray(data.blocks)) {
    rawBlocks.push(...parseRawBlocks(data.blocks, ownerUid));
  }

  const blocks: WeeklyProgramTemplateBlock[] = sortExtendedBlocks(rawBlocks).map((b) => ({
    id: b.id, dayOfWeek: b.dayOfWeek, orderIndex: b.orderIndex, blockType: b.blockType, title: b.title,
    levelId: b.levelId, subjectId: b.subjectId, subjectTitle: b.subjectTitle, topicId: b.topicId, topicTitle: b.topicTitle,
    subtopicIds: b.subtopicIds, resourceId: b.resourceId, resourceTitle: b.resourceTitle,
    startTime: b.startTime, endTime: b.endTime, plannedMinutes: b.plannedMinutes, targetQuestions: b.targetQuestions,
    lockedByCoach: b.lockedByCoach, coachNote: b.coachNote,
  }));
  const nonBreak = blocks.filter((b) => b.blockType !== 'break');

  let scope: WeeklyProgramTemplateItem['scope'] = 'personal';
  if (typeof data.scope === 'string' && VALID_SCOPES.has(data.scope as WeeklyProgramTemplateItem['scope'])) {
    scope = data.scope as WeeklyProgramTemplateItem['scope'];
  } else if (data.isSharedInOrg === true) {
    scope = orgId ? 'institution' : 'system';
  }

  const levelId = trimOrNull(data.levelId);
  const examCategory =
    typeof data.examCategory === 'string' && VALID_EXAM_CATEGORIES.has(data.examCategory as WeeklyProgramTemplateItem['examCategory'])
      ? (data.examCategory as WeeklyProgramTemplateItem['examCategory'])
      : deriveTemplateExamCategory(levelId);

  return {
    id: docId, title, description: trimOrNull(data.description), scope, ownerUid, orgId, examCategory, trackId: trimOrNull(data.trackId),
    tags: Array.isArray(data.tags) ? data.tags.map(trimOrNull).filter((t): t is string => t !== null) : [], blocks,
    totalPlannedMinutes: nonBreak.reduce((acc, b) => acc + b.plannedMinutes, 0),
    totalTargetQuestions: nonBreak.reduce((acc, b) => acc + b.targetQuestions, 0),
    updatedAtMs: safeTimestampToMs(data.updatedAt ?? data.createdAt, 0),
  };
}

/** Kullanıcının erişebildiği kişisel, sistem ve kurum şablonlarını `program_templates` koleksiyonundan tek-alanlı sorgularla çeker. */
export async function listAccessibleWeeklyTemplates(params: {
  actorUid: string; actorRoleId?: string | null; orgId?: string | null; isSuperAdmin?: boolean;
}): Promise<WeeklyProgramTemplateItem[]> {
  const actorUid = params.actorUid.trim();
  if (!actorUid) return [];
  const colRef = collection(db, WEEKLY_PROGRAM_COLLECTIONS.templates);
  const cleanOrgId = params.orgId?.trim() || null;
  const queries = [
    getDocs(query(colRef, where('ownerUserId', '==', actorUid), firestoreLimit(50))),
    getDocs(query(colRef, where('isSharedInOrg', '==', true), where('orgId', '==', null), firestoreLimit(50))),
    ...(cleanOrgId
      ? [getDocs(query(colRef, where('isSharedInOrg', '==', true), where('orgId', '==', cleanOrgId), firestoreLimit(50)))]
      : []),
  ];
  const settled = await Promise.allSettled(queries);
  const buckets: WeeklyProgramTemplateItem[][] = [];
  settled.forEach((res, idx) => {
    if (res.status !== 'fulfilled') return;
    const mapped = res.value.docs
      .map((d) => mapTemplateDoc(d.id, d.data()))
      .filter((item): item is WeeklyProgramTemplateItem => {
        if (item === null) return false;
        if (idx === 1) return item.scope === 'system' || (cleanOrgId !== null && item.orgId === cleanOrgId);
        if (idx === 2) return item.scope === 'institution';
        return true;
      });
    buckets.push(mapped);
  });
  return dedupeAndSortTemplates(buckets);
}

/**
 * Öğrencinin en güncel `maxWeeks` haftalık özet geçmişini deterministik `{studentId}_{YYYY-MM-DD}`
 * nokta okumalarıyla (sıfır bileşik indeks, 56+ dokümanda donma olmadan) toplar.
 */
export async function listRecentStudentWeeklySummaries(studentUid: string, maxWeeks = 8): Promise<RecentWeeklyProgramMeta[]> {
  const cleanUid = studentUid.trim();
  if (!cleanUid) return [];
  const safeMax = Math.max(1, Math.min(16, Math.trunc(maxWeeks)));
  const todayIso = formatIstanbulDateIso(Date.now());
  const currentMon = resolveIstanbulWeekDescriptor(todayIso).weekStartIso;
  const totalDays = safeMax * 7 + 7; // Gelecek 1 hafta + geçmiş (safeMax) hafta
  const oldestIso = addDaysToIsoDate(currentMon, -(safeMax - 1) * 7);

  const dateList: string[] = [];
  for (let i = 0; i < totalDays; i += 1) {
    dateList.push(addDaysToIsoDate(oldestIso, i));
  }

  const settled = await Promise.allSettled(
    dateList.map((dateIso) => getDoc(doc(db, WEEKLY_PROGRAM_COLLECTIONS.programs, buildDailyProgramDocId(cleanUid, dateIso))))
  );

  const groupedByWeek = new Map<string, LiveWeeklyProgramBlock[]>();
  for (const res of settled) {
    if (res.status !== 'fulfilled' || !res.value.exists()) continue;
    const d = res.value.data() as Record<string, unknown>;
    const programDate = validIsoOrNull(d.programDate);
    if (!programDate) continue;
    const week = resolveIstanbulWeekDescriptor(programDate);
    const dayEntry = week.days.find((entry) => entry.dateIso === programDate);
    const slot = dayEntry?.dayOfWeek ?? 1;
    const slotBlocks = parseSlotBlocks(d.tasks, slot, cleanUid);
    if (slotBlocks.length === 0) continue;
    const bucket = groupedByWeek.get(week.weekStartIso) ?? [];
    bucket.push(...slotBlocks);
    groupedByWeek.set(week.weekStartIso, bucket);
  }

  const items: RecentWeeklyProgramMeta[] = [];
  for (const [weekStartIso, blocks] of groupedByWeek.entries()) {
    const summary = computeWeeklyProgramSummary({
      weekStartIso,
      blocks: toLegacyEngineBlocks(sortExtendedBlocks(blocks)),
    });
    items.push({
      id: buildDailyProgramDocId(cleanUid, weekStartIso),
      weekStartIso: summary.weekStartIso,
      weekEndIso: summary.weekEndIso,
      isoWeekKey: summary.isoWeekKey,
      totalBlocks: summary.totalBlocks,
      completedBlocks: summary.completedBlocks,
      blockCompletionPercent: summary.blockCompletionPercent,
      plannedMinutes: summary.plannedMinutes,
      actualMinutes: summary.actualMinutes,
      targetQuestions: summary.targetQuestions,
      completedQuestions: summary.completedQuestions,
    });
  }
  return items.sort((a, b) => b.weekStartIso.localeCompare(a.weekStartIso)).slice(0, safeMax);
}

/**
 * Öğrencinin son genel denemelerinden ve dinamik müfredat sınav kurallarından
 * ders bazlı zorluk/öncelik çarpanlarını hesaplar (`1.00 .. 2.50`). Hata/izin durumunda boş özet döner.
 */
export async function loadStudentDynamicSubjectMultipliers(params: {
  studentUid: string;
  studentTrackId?: string | null;
  maxRecentGeneralExams?: number;
}): Promise<DynamicSubjectMultiplierSummary> {
  const cleanUid = params.studentUid.trim();
  const empty: DynamicSubjectMultiplierSummary = {
    entries: [],
    byKey: {},
    flatMultipliers: {},
    evaluatedExamCount: 0,
  };
  if (!cleanUid) return empty;
  try {
    const [examSnap, levelsSnap, subjectsSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, WEEKLY_PROGRAM_COLLECTIONS.examResults),
          where('studentId', '==', cleanUid),
          firestoreLimit(24)
        )
      ),
      getDocs(query(collection(db, WEEKLY_PROGRAM_COLLECTIONS.curriculumLevels), firestoreLimit(40))).catch(() => null),
      getDocs(query(collection(db, WEEKLY_PROGRAM_COLLECTIONS.curriculumSubjects), firestoreLimit(120))).catch(() => null),
    ]);

    if (examSnap.empty) return empty;

    const exams = examSnap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((d) => d.isDeleted !== true)
      .map((d) => ({
        examType: typeof d.examType === 'string' ? d.examType : '',
        examName: typeof d.examName === 'string' ? d.examName : '',
        examDate: typeof d.examDate === 'string' ? d.examDate : '',
        scores: isRecord(d.scores) ? (d.scores as ExamResultDoc['scores']) : {},
        isBranch: d.isBranch === true,
        isBranchExam: d.isBranchExam === true,
      }));

    const levels: Pick<CurriculumLevelDoc, 'id' | 'name' | 'shortName' | 'examRules'>[] = levelsSnap
      ? levelsSnap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            name: typeof data.name === 'string' ? data.name : d.id,
            shortName: typeof data.shortName === 'string' ? data.shortName : (typeof data.name === 'string' ? data.name : d.id),
            examRules: isRecord(data.examRules) ? (data.examRules as unknown as CurriculumLevelDoc['examRules']) : undefined,
          };
        })
      : [];

    const subjects: Pick<CurriculumSubjectDoc, 'id' | 'name' | 'applicableTrackIds'>[] = subjectsSnap
      ? subjectsSnap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            name: typeof data.name === 'string' ? data.name : d.id,
            applicableTrackIds: Array.isArray(data.applicableTrackIds) ? data.applicableTrackIds.map(String) : undefined,
          };
        })
      : [];

    return computeDynamicSubjectMultipliersFromExams({
      exams,
      levels,
      subjects,
      studentTrackId: params.studentTrackId,
      maxRecentGeneralExams: params.maxRecentGeneralExams ?? 4,
    });
  } catch {
    return empty;
  }
}

function toFiniteStreakInt(value: unknown, max: number, fallback = 0): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : fallback;
  return Number.isFinite(num) ? Math.min(max, Math.max(0, Math.trunc(num))) : fallback;
}

/** Öğrencinin seri, dondurma hakkı ve ceza özetini O(1) tek-doküman okumayla döner; izin hatasında sessizce `null` döndürür. */
export async function readStudentStreakSnapshot(studentUid: string): Promise<StudentStreakSnapshot | null> {
  const cleanUid = studentUid.trim();
  if (!cleanUid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', cleanUid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const nestedStreak = isRecord(data.streak) ? data.streak : null;
    const nestedInfo = isRecord(data.streakInfo) ? data.streakInfo : null;
    const currentRaw = nestedStreak?.currentStreak ?? data.currentStreak ?? nestedInfo?.currentStreak ?? nestedInfo?.count ?? 0;
    const longestRaw = nestedStreak?.longestStreak ?? data.longestStreak ?? nestedInfo?.longestStreak ?? currentRaw;
    const freezeRaw = nestedStreak?.streakFreezeCount ?? data.streakFreezeCount ?? nestedInfo?.freezeRights ?? nestedInfo?.freezeCount ?? 0;
    const lastEvalRaw = nestedStreak?.lastEvaluatedDateIso ?? data.lastEvaluatedDateIso ?? nestedInfo?.lastStreakCalculatedDate ?? nestedInfo?.lastActivityDate ?? null;
    const lastOutcomeRaw = nestedStreak?.lastOutcome ?? data.lastOutcome ?? null;
    const penaltiesRaw = nestedStreak?.totalExamPenalties ?? data.totalExamPenalties ?? 0;

    return {
      currentStreak: toFiniteStreakInt(currentRaw, 10_000, 0),
      longestStreak: Math.max(toFiniteStreakInt(currentRaw, 10_000, 0), toFiniteStreakInt(longestRaw, 10_000, 0)),
      streakFreezeCount: toFiniteStreakInt(freezeRaw, 3, 0),
      lastEvaluatedDateIso: validIsoOrNull(lastEvalRaw),
      lastOutcome: trimOrNull(lastOutcomeRaw),
      totalExamPenalties: toFiniteStreakInt(penaltiesRaw, 10_000, 0),
    };
  } catch {
    return null;
  }
}

