// FILE: src/lib/utils/weekly-program-engine.ts
import { buildDeterministicCatalogId, computeCanonicalSha256, slugifyTurkishKey } from './catalog-key-utils';
import { formatIstanbulDateIso, stripUndefinedDeep, toFiniteNumber } from './firestore-safe';
import {
  detectDayTimeConflicts, formatMinutesToClockTime, isValidIsoDateString, parseClockTimeToMinutes,
  resolveRollingWindowDescriptor, shiftRollingWindow, type DayTimeConflict, type ProgramDayOfWeek,
} from './weekly-program-calendar';

export type ProgramBlockType = 'study' | 'question_practice' | 'mock_exam' | 'video_lesson' | 'book_reading' | 'revision' | 'private_lesson' | 'break';
export type ProgramBlockStatus = 'planned' | 'in_progress' | 'completed' | 'partial' | 'missed' | 'carried_over';
export type ProgramBlockOrigin = 'coach' | 'student' | 'private_tutor' | 'template' | 'carry_over';

export interface WeeklyProgramBlock {
  id: string; dayOfWeek: ProgramDayOfWeek; orderIndex: number; blockType: ProgramBlockType; title: string;
  levelId: string | null; subjectId: string | null; subjectTitle: string | null;
  topicId: string | null; topicTitle: string | null; subtopicIds: string[];
  resourceId: string | null; resourceTitle: string | null;
  startTime: string | null; endTime: string | null;
  plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number;
  correctCount: number | null; wrongCount: number | null; blankCount: number | null;
  status: ProgramBlockStatus; origin: ProgramBlockOrigin; lockedByCoach: boolean;
  coachNote: string | null; studentReflection: string | null; createdByUid: string;
  carriedFromWeekStartIso: string | null; carriedFromBlockId: string | null;
}

export type WeeklyProgramTemplateBlock = Pick<
  WeeklyProgramBlock,
  | 'id' | 'dayOfWeek' | 'orderIndex' | 'blockType' | 'title'
  | 'levelId' | 'subjectId' | 'subjectTitle' | 'topicId' | 'topicTitle'
  | 'subtopicIds' | 'resourceId' | 'resourceTitle' | 'startTime' | 'endTime'
  | 'plannedMinutes' | 'targetQuestions' | 'lockedByCoach' | 'coachNote'
>;

export interface WeeklyProgramDaySummary {
  dayOfWeek: ProgramDayOfWeek; dateIso: string;
  totalBlocks: number; completedBlocks: number; partialBlocks: number; pendingBlocks: number; missedBlocks: number;
  plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number;
  completionPercent: number;
}

export interface WeeklyProgramSubjectBreakdown {
  subjectKey: string; subjectTitle: string; blockCount: number; completedBlockCount: number;
  plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number;
  completionPercent: number;
}

export interface WeeklyProgramSummary {
  weekStartIso: string; weekEndIso: string; isoWeekKey: string;
  totalBlocks: number; breakBlocksCount: number;
  completedBlocks: number; partialBlocks: number; inProgressBlocks: number;
  plannedBlocks: number; missedBlocks: number; carriedOverBlocks: number; overdueUnfinishedBlocks: number;
  plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number;
  blockCompletionPercent: number; minuteCompletionPercent: number; questionCompletionPercent: number;
  conflictCount: number; conflicts: DayTimeConflict[];
  byDay: WeeklyProgramDaySummary[]; bySubject: WeeklyProgramSubjectBreakdown[];
}

export interface WeeklyProgramPermissionSet {
  canView: boolean; canManagePlan: boolean; canLockBlocks: boolean; canLogExecution: boolean;
  canWriteCoachNotes: boolean; canManageOwnPrivateLessonsOnly: boolean; isReadOnly: boolean;
}

const VALID_BLOCK_TYPES = new Set<ProgramBlockType>(['study', 'question_practice', 'mock_exam', 'video_lesson', 'book_reading', 'revision', 'private_lesson', 'break']);
const VALID_STATUSES = new Set<ProgramBlockStatus>(['planned', 'in_progress', 'completed', 'partial', 'missed', 'carried_over']);
const VALID_ORIGINS = new Set<ProgramBlockOrigin>(['coach', 'student', 'private_tutor', 'template', 'carry_over']);
const OVERDUE_UNFINISHED_STATUSES = new Set<ProgramBlockStatus>(['planned', 'in_progress', 'partial', 'missed']);
const PROTECTED_TEMPLATE_STATUSES = new Set<ProgramBlockStatus>(['completed', 'partial', 'in_progress']);
const DEFAULT_CARRY_OVER_STATUSES: readonly ProgramBlockStatus[] = ['planned', 'partial', 'missed'];

const trimNullable = (val: string | null | undefined): string | null => (typeof val === 'string' && val.trim().length > 0 ? val.trim() : null);
const nonNegInt = (val: unknown, fallback = 0): number => Math.max(0, Math.trunc(toFiniteNumber(val, fallback)));
const nullableNonNegInt = (val: unknown): number | null => {
  if (val === null || val === undefined || (typeof val === 'string' && val.trim() === '')) return null;
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? Math.max(0, Math.trunc(num)) : null;
};
const clampPercent = (numerator: number, denominator: number): number =>
  denominator <= 0 ? 0 : Math.min(100, Math.max(0, Math.round((numerator / denominator) * 100)));

/** Ham blok girdisini tip-güvenli, deterministik ve sınırları doğrulanmış `WeeklyProgramBlock` nesnesine dönüştürür. */
export function normalizeProgramBlock(
  raw: Partial<WeeklyProgramBlock> & { id?: string; title: string; dayOfWeek: ProgramDayOfWeek; createdByUid: string }
): WeeklyProgramBlock {
  const dayOfWeek = Math.min(7, Math.max(1, Math.trunc(toFiniteNumber(raw.dayOfWeek, 1)))) as ProgramDayOfWeek;
  const title = raw.title.trim();
  const startMinute = parseClockTimeToMinutes(raw.startTime);
  const startTime = startMinute !== null ? formatMinutesToClockTime(startMinute) : null;
  const parsedEnd = parseClockTimeToMinutes(raw.endTime);
  const endTime = startMinute !== null && parsedEnd !== null && parsedEnd > startMinute ? formatMinutesToClockTime(parsedEnd) : null;

  const hasExplicitMinutes = typeof raw.plannedMinutes === 'number' && Number.isFinite(raw.plannedMinutes) && raw.plannedMinutes > 0;
  const derivedMinutes = startMinute !== null && parsedEnd !== null && parsedEnd > startMinute ? parsedEnd - startMinute : 45;
  const plannedMinutes = Math.min(720, Math.max(5, Math.trunc(hasExplicitMinutes ? raw.plannedMinutes! : derivedMinutes)));

  const subtopicIds = Array.isArray(raw.subtopicIds)
    ? Array.from(new Set(raw.subtopicIds.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)))
    : [];

  const blockType: ProgramBlockType = raw.blockType && VALID_BLOCK_TYPES.has(raw.blockType) ? raw.blockType : 'study';
  const status: ProgramBlockStatus = raw.status && VALID_STATUSES.has(raw.status) ? raw.status : 'planned';
  const origin: ProgramBlockOrigin = raw.origin && VALID_ORIGINS.has(raw.origin) ? raw.origin : 'coach';
  const id = trimNullable(raw.id) ?? buildDeterministicCatalogId('blk', [String(dayOfWeek), title, startTime ?? 'flex']);

  return stripUndefinedDeep<WeeklyProgramBlock>({
    id, dayOfWeek, orderIndex: nonNegInt(raw.orderIndex, 0), blockType, title,
    levelId: trimNullable(raw.levelId), subjectId: trimNullable(raw.subjectId), subjectTitle: trimNullable(raw.subjectTitle),
    topicId: trimNullable(raw.topicId), topicTitle: trimNullable(raw.topicTitle), subtopicIds,
    resourceId: trimNullable(raw.resourceId), resourceTitle: trimNullable(raw.resourceTitle),
    startTime, endTime, plannedMinutes,
    actualMinutes: nonNegInt(raw.actualMinutes, 0), targetQuestions: nonNegInt(raw.targetQuestions, 0),
    completedQuestions: nonNegInt(raw.completedQuestions, 0),
    correctCount: nullableNonNegInt(raw.correctCount), wrongCount: nullableNonNegInt(raw.wrongCount), blankCount: nullableNonNegInt(raw.blankCount),
    status, origin, lockedByCoach: Boolean(raw.lockedByCoach),
    coachNote: trimNullable(raw.coachNote), studentReflection: trimNullable(raw.studentReflection),
    createdByUid: raw.createdByUid.trim(),
    carriedFromWeekStartIso: raw.carriedFromWeekStartIso && isValidIsoDateString(raw.carriedFromWeekStartIso) ? raw.carriedFromWeekStartIso : null,
    carriedFromBlockId: trimNullable(raw.carriedFromBlockId),
  });
}

/** Blokları önce gün (`1..7`), aynı günde saatli bloklar önce (`startTime`), saatsiz bloklar sonra `orderIndex` sırasıyla dizer. */
export function sortDayProgramBlocks(blocks: readonly WeeklyProgramBlock[]): WeeklyProgramBlock[] {
  return [...blocks].sort((a, b) => {
    if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
    const aStart = parseClockTimeToMinutes(a.startTime);
    const bStart = parseClockTimeToMinutes(b.startTime);
    if (aStart !== null && bStart !== null && aStart !== bStart) return aStart - bStart;
    if (aStart !== null && bStart === null) return -1;
    if (aStart === null && bStart !== null) return 1;
    if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
    return a.id.localeCompare(b.id);
  });
}

/** Haftalık program için çalışma KPI'ları, gün/ders kırılımları, gecikmiş blok ve saat çakışma özetini hesaplar. */
export function computeWeeklyProgramSummary(params: {
  weekStartIso: string; blocks: readonly WeeklyProgramBlock[]; todayIstanbulIso?: string;
}): WeeklyProgramSummary {
  const week = resolveRollingWindowDescriptor(params.weekStartIso);
  const todayIso = params.todayIstanbulIso && isValidIsoDateString(params.todayIstanbulIso)
    ? params.todayIstanbulIso : formatIstanbulDateIso(Date.now());

  const conflicts = detectDayTimeConflicts(
    params.blocks.map((b) => ({ id: b.id, dayOfWeek: b.dayOfWeek, startTime: b.startTime, endTime: b.endTime, durationMinutes: b.plannedMinutes }))
  );

  const dayMap = new Map<ProgramDayOfWeek, WeeklyProgramDaySummary>();
  for (const d of week.days) {
    dayMap.set(d.dayOfWeek, {
      dayOfWeek: d.dayOfWeek, dateIso: d.dateIso, totalBlocks: 0, completedBlocks: 0, partialBlocks: 0,
      pendingBlocks: 0, missedBlocks: 0, plannedMinutes: 0, actualMinutes: 0,
      targetQuestions: 0, completedQuestions: 0, completionPercent: 0,
    });
  }

  const subjectMap = new Map<string, WeeklyProgramSubjectBreakdown & { partialBlockCount: number }>();
  let totalBlocks = 0; let breakBlocksCount = 0; let completedBlocks = 0; let partialBlocks = 0;
  let inProgressBlocks = 0; let plannedBlocks = 0; let missedBlocks = 0; let carriedOverBlocks = 0;
  let overdueUnfinishedBlocks = 0; let plannedMinutes = 0; let actualMinutes = 0;
  let targetQuestions = 0; let completedQuestions = 0;

  for (const block of params.blocks) {
    if (block.blockType === 'break') { breakBlocksCount += 1; continue; }
    totalBlocks += 1;
    plannedMinutes += block.plannedMinutes; actualMinutes += block.actualMinutes;
    targetQuestions += block.targetQuestions; completedQuestions += block.completedQuestions;

    const dayAcc = dayMap.get(block.dayOfWeek)!;
    dayAcc.totalBlocks += 1;
    dayAcc.plannedMinutes += block.plannedMinutes; dayAcc.actualMinutes += block.actualMinutes;
    dayAcc.targetQuestions += block.targetQuestions; dayAcc.completedQuestions += block.completedQuestions;

    if (block.status === 'completed') { completedBlocks += 1; dayAcc.completedBlocks += 1; }
    else if (block.status === 'partial') { partialBlocks += 1; dayAcc.partialBlocks += 1; }
    else if (block.status === 'in_progress') { inProgressBlocks += 1; dayAcc.pendingBlocks += 1; }
    else if (block.status === 'planned') { plannedBlocks += 1; dayAcc.pendingBlocks += 1; }
    else if (block.status === 'missed') { missedBlocks += 1; dayAcc.missedBlocks += 1; }
    else if (block.status === 'carried_over') { carriedOverBlocks += 1; }

    if (dayAcc.dateIso < todayIso && OVERDUE_UNFINISHED_STATUSES.has(block.status)) overdueUnfinishedBlocks += 1;

    const subjectKey = block.subjectId ?? (slugifyTurkishKey(block.subjectTitle ?? '') || 'genel');
    const subjectTitle = block.subjectTitle ?? block.subjectId ?? 'Genel';
    const subAcc = subjectMap.get(subjectKey) ?? {
      subjectKey, subjectTitle, blockCount: 0, completedBlockCount: 0, partialBlockCount: 0,
      plannedMinutes: 0, actualMinutes: 0, targetQuestions: 0, completedQuestions: 0, completionPercent: 0,
    };
    subAcc.blockCount += 1;
    if (block.status === 'completed') subAcc.completedBlockCount += 1;
    else if (block.status === 'partial') subAcc.partialBlockCount += 1;
    subAcc.plannedMinutes += block.plannedMinutes; subAcc.actualMinutes += block.actualMinutes;
    subAcc.targetQuestions += block.targetQuestions; subAcc.completedQuestions += block.completedQuestions;
    subjectMap.set(subjectKey, subAcc);
  }

  const byDay = Array.from(dayMap.values()).map((d) => ({
    ...d, completionPercent: clampPercent(d.completedBlocks + d.partialBlocks * 0.5, d.totalBlocks),
  }));
  const bySubject: WeeklyProgramSubjectBreakdown[] = Array.from(subjectMap.values())
    .map(({ partialBlockCount, ...rest }) => ({
      ...rest, completionPercent: clampPercent(rest.completedBlockCount + partialBlockCount * 0.5, rest.blockCount),
    }))
    .sort((a, b) => b.plannedMinutes - a.plannedMinutes || b.blockCount - a.blockCount || a.subjectTitle.localeCompare(b.subjectTitle, 'tr'));

  return {
    weekStartIso: week.weekStartIso, weekEndIso: week.weekEndIso, isoWeekKey: week.isoWeekKey,
    totalBlocks, breakBlocksCount, completedBlocks, partialBlocks, inProgressBlocks, plannedBlocks,
    missedBlocks, carriedOverBlocks, overdueUnfinishedBlocks, plannedMinutes, actualMinutes,
    targetQuestions, completedQuestions,
    blockCompletionPercent: clampPercent(completedBlocks + partialBlocks * 0.5, totalBlocks),
    minuteCompletionPercent: clampPercent(actualMinutes, plannedMinutes),
    questionCompletionPercent: clampPercent(completedQuestions, targetQuestions),
    conflictCount: conflicts.length, conflicts, byDay, bySubject,
  };
}

/** Haftalık program içeriğinin gereksiz yazımları engelleyen deterministik SHA-256 özetini üretir. */
export function computeWeeklyProgramContentHash(weekStartIso: string, blocks: readonly WeeklyProgramBlock[]): string {
  return computeCanonicalSha256({
    weekStartIso: resolveRollingWindowDescriptor(weekStartIso).weekStartIso,
    blocks: sortDayProgramBlocks(blocks),
  });
}

/** Tamamlanmamış çalışma bloklarını sonraki 7 günlük pencereye mükerrer oluşturmadan (idempotent) devreder. */
export function buildCarryOverBlocksForNextWeek(params: {
  sourceWeekStartIso: string; sourceBlocks: readonly WeeklyProgramBlock[];
  targetWeekExistingBlocks?: readonly WeeklyProgramBlock[]; actorUid: string;
  includeStatuses?: readonly ProgramBlockStatus[]; targetDayStrategy?: 'preserve_day' | 'start_of_week';
}): { targetWeekStartIso: string; createdBlocks: WeeklyProgramBlock[]; skippedAlreadyCarriedIds: string[]; markedSourceBlockIds: string[] } {
  const sourceWeek = resolveRollingWindowDescriptor(params.sourceWeekStartIso).weekStartIso;
  const targetWeekStartIso = shiftRollingWindow(sourceWeek, 7).weekStartIso;
  const includeSet = new Set<ProgramBlockStatus>(params.includeStatuses ?? DEFAULT_CARRY_OVER_STATUSES);
  const existingCarriedIds = new Set<string>();
  for (const existing of params.targetWeekExistingBlocks ?? []) {
    if (existing.carriedFromWeekStartIso === sourceWeek && existing.carriedFromBlockId) existingCarriedIds.add(existing.carriedFromBlockId);
  }

  const createdBlocks: WeeklyProgramBlock[] = [];
  const skippedAlreadyCarriedIds: string[] = [];
  const markedSourceBlockIds: string[] = [];

  for (const src of sortDayProgramBlocks(params.sourceBlocks)) {
    if (src.blockType === 'break' || !includeSet.has(src.status)) continue;
    if (existingCarriedIds.has(src.id)) { skippedAlreadyCarriedIds.push(src.id); continue; }

    const isPartial = src.status === 'partial';
    const nextPlannedMinutes = isPartial ? Math.max(15, Math.min(720, src.plannedMinutes - src.actualMinutes)) : src.plannedMinutes;
    const nextTargetQuestions = isPartial ? Math.max(0, src.targetQuestions - src.completedQuestions) : src.targetQuestions;
    const startMin = parseClockTimeToMinutes(src.startTime);
    const nextEndTime = isPartial && startMin !== null && startMin + nextPlannedMinutes <= 1439
      ? formatMinutesToClockTime(startMin + nextPlannedMinutes)
      : isPartial ? null : src.endTime;

    createdBlocks.push(normalizeProgramBlock({
      ...src,
      id: buildDeterministicCatalogId('blk_co', [targetWeekStartIso, src.id]),
      dayOfWeek: params.targetDayStrategy === 'start_of_week' ? 1 : src.dayOfWeek,
      endTime: nextEndTime, plannedMinutes: nextPlannedMinutes, targetQuestions: nextTargetQuestions,
      actualMinutes: 0, completedQuestions: 0, correctCount: null, wrongCount: null, blankCount: null,
      status: 'planned', origin: 'carry_over', studentReflection: null,
      createdByUid: params.actorUid, carriedFromWeekStartIso: sourceWeek, carriedFromBlockId: src.id,
    }));
    markedSourceBlockIds.push(src.id);
  }

  return { targetWeekStartIso, createdBlocks, skippedAlreadyCarriedIds, markedSourceBlockIds };
}

/** Şablon bloklarını hedef 7 günlük pencereye uygular; `replace_planned` modunda tamamlanan/kısmi/süren öğrenci bloklarını korur. */
export function applyTemplateToWeek(params: {
  targetWeekStartIso: string; templateBlocks: readonly WeeklyProgramTemplateBlock[];
  existingBlocks: readonly WeeklyProgramBlock[]; mode: 'replace_planned' | 'merge_append';
  actorUid: string; lockAppliedBlocks?: boolean;
}): { mergedBlocks: WeeklyProgramBlock[]; addedCount: number; replacedCount: number; preservedCompletedCount: number } {
  const targetWeek = resolveRollingWindowDescriptor(params.targetWeekStartIso).weekStartIso;
  const protectedExisting = params.existingBlocks.filter((b) => PROTECTED_TEMPLATE_STATUSES.has(b.status));
  const keptBlocks = params.mode === 'replace_planned' ? protectedExisting : [...params.existingBlocks];
  const replacedCount = params.mode === 'replace_planned' ? params.existingBlocks.length - keptBlocks.length : 0;

  const addedBlocks = params.templateBlocks.map((tpl, index) => normalizeProgramBlock({
    ...tpl,
    id: buildDeterministicCatalogId('blk_tpl', [targetWeek, tpl.id, String(index)]),
    status: 'planned', origin: 'template', actualMinutes: 0, completedQuestions: 0,
    correctCount: null, wrongCount: null, blankCount: null, studentReflection: null,
    lockedByCoach: params.lockAppliedBlocks ?? tpl.lockedByCoach,
    createdByUid: params.actorUid, carriedFromWeekStartIso: null, carriedFromBlockId: null,
  }));

  return {
    mergedBlocks: sortDayProgramBlocks([...keptBlocks, ...addedBlocks]),
    addedCount: addedBlocks.length, replacedCount, preservedCompletedCount: protectedExisting.length,
  };
}

/** 5 ana rol + süper yönetici/kurum bağlamı için haftalık program yetki matrisini deterministik çözümler. */
export function resolveWeeklyProgramPermissions(params: {
  actorRoleId: string | null | undefined; actorUid: string | null | undefined; targetStudentUid: string;
  isSuperAdmin?: boolean; hasActiveCoachLink?: boolean; hasActiveTutorLink?: boolean;
  hasApprovedParentLink?: boolean; sameInstitution?: boolean;
  studentSelfProgramAllowed?: boolean;
}): WeeklyProgramPermissionSet {
  const denied: WeeklyProgramPermissionSet = {
    canView: false, canManagePlan: false, canLockBlocks: false, canLogExecution: false,
    canWriteCoachNotes: false, canManageOwnPrivateLessonsOnly: false, isReadOnly: true,
  };
  if (params.isSuperAdmin === true) {
    return { canView: true, canManagePlan: true, canLockBlocks: true, canLogExecution: true, canWriteCoachNotes: true, canManageOwnPrivateLessonsOnly: false, isReadOnly: false };
  }
  const role = params.actorRoleId ?? '';
  const actorUid = params.actorUid?.trim() ?? '';
  const targetUid = params.targetStudentUid.trim();
  if (!actorUid || !targetUid) return denied;

  if (role === 'student' && actorUid === targetUid) {
    const canSelfManage = params.studentSelfProgramAllowed !== false;
    return {
      canView: true,
      canManagePlan: canSelfManage,
      canLockBlocks: false,
      canLogExecution: true,
      canWriteCoachNotes: false,
      canManageOwnPrivateLessonsOnly: false,
      isReadOnly: false,
    };
  }
  if (role === 'coach' && params.hasActiveCoachLink === true) {
    return { canView: true, canManagePlan: true, canLockBlocks: true, canLogExecution: true, canWriteCoachNotes: true, canManageOwnPrivateLessonsOnly: false, isReadOnly: false };
  }
  if (role === 'parent' && params.hasApprovedParentLink === true) return { ...denied, canView: true };
  if (role === 'private_tutor' && params.hasActiveTutorLink === true) {
    return { ...denied, canView: true, canManageOwnPrivateLessonsOnly: true, isReadOnly: false };
  }
  if ((role === 'institution_admin' || role === 'exam_coordinator') && params.sameInstitution === true) {
    return { ...denied, canView: true };
  }
  return denied;
}

/** Kullanıcının belirli bir program bloğunu düzenleme veya silme yetkisini `lockedByCoach` ve `private_lesson` kurallarıyla doğrular. */
export function canActorEditOrDeleteBlock(params: {
  permissions: WeeklyProgramPermissionSet; actorRoleId: string | null | undefined;
  actorUid: string | null | undefined; block: Pick<WeeklyProgramBlock, 'blockType' | 'lockedByCoach' | 'createdByUid'>;
}): boolean {
  if (params.permissions.canLockBlocks) return true;
  if (params.actorRoleId === 'student' && params.permissions.canManagePlan) {
    return params.block.lockedByCoach !== true && params.block.blockType !== 'private_lesson';
  }
  if (params.permissions.canManageOwnPrivateLessonsOnly) {
    return params.block.blockType === 'private_lesson' && Boolean(params.actorUid) && params.block.createdByUid === params.actorUid;
  }
  return false;
}
