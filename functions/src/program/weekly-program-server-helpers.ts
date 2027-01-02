// FILE: functions/src/program/weekly-program-server-helpers.ts
import { createHash } from 'node:crypto';
import type { DocumentData, Firestore } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { isSuperAdminActor } from '../auth/staff-permissions.js';

export const USERS_COLLECTION = 'users' as const;
export const STUDENT_PROVIDER_LINKS_COLLECTION = 'student_provider_links' as const;
export const FAMILY_LINKS_COLLECTION = 'family_links' as const;
export const MEMBERSHIPS_COLLECTION = 'memberships' as const;
export const AUDIT_LOGS_COLLECTION = 'audit_logs' as const;
export const MAX_BLOCKS_PER_WEEK = 140;
export const MAX_TEMPLATE_BLOCKS = 120;

export type ServerProgramDayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type ServerProgramBlockType = 'study' | 'question_practice' | 'mock_exam' | 'video_lesson' | 'book_reading' | 'revision' | 'private_lesson' | 'break';
export type ServerProgramBlockStatus = 'planned' | 'in_progress' | 'completed' | 'partial' | 'missed' | 'carried_over' | 'awaiting_result';
export type ServerProgramBlockOrigin = 'coach' | 'student' | 'private_tutor' | 'template' | 'carry_over';
export type ServerTaskMeasurementMode = 'numeric' | 'boolean';
export const ALLOWED_BLOCK_TYPES = new Set<ServerProgramBlockType>(['study', 'question_practice', 'mock_exam', 'video_lesson', 'book_reading', 'revision', 'private_lesson', 'break']);
export const ALLOWED_BLOCK_STATUSES = new Set<ServerProgramBlockStatus>(['planned', 'in_progress', 'completed', 'partial', 'missed', 'carried_over', 'awaiting_result']);
export const ALLOWED_BLOCK_ORIGINS = new Set<ServerProgramBlockOrigin>(['coach', 'student', 'private_tutor', 'template', 'carry_over']);

export type ServerRepetitionModel = 'daily_1_3_7_14_30' | 'milestone_4w_12w';
export type ServerRepetitionStartStep = 'level1' | 'level2' | 'level3';
export interface ServerIstanbulWeekDescriptor { weekStartIso: string; weekEndIso: string; isoWeekKey: string; days: ReadonlyArray<{ dayOfWeek: ServerProgramDayOfWeek; dateIso: string }>; }
export interface ServerWeeklyProgramBlock {
  id: string; dayOfWeek: ServerProgramDayOfWeek; orderIndex: number; blockType: ServerProgramBlockType; title: string;
  levelId: string | null; subjectId: string | null; subjectTitle: string | null; topicId: string | null; topicTitle: string | null;
  subtopicIds: string[]; resourceId: string | null; resourceTitle: string | null; startTime: string | null; endTime: string | null;
  plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number;
  correctCount: number | null; wrongCount: number | null; blankCount: number | null;
  status: ServerProgramBlockStatus; origin: ServerProgramBlockOrigin; lockedByCoach: boolean;
  coachNote: string | null; studentReflection: string | null; createdByUid: string;
  carriedFromWeekStartIso: string | null; carriedFromBlockId: string | null;
  taskTypeId: string | null; measurementMode: ServerTaskMeasurementMode | null; weight: number | null;
  bookId: string | null; bookTitle: string | null;
  spacedRepetitionEnabled: boolean; spacedRepetitionSourceBlockId: string | null; spacedRepetitionOffsetDays: number | null;
  repetitionModel?: ServerRepetitionModel | null; repetitionStartStep?: ServerRepetitionStartStep | null; allowVirtualBooks?: boolean;
  awaitingResultSinceIso: string | null; linkedExamResultId: string | null; examPenaltyAppliedAtIso: string | null;
  requiresExamResultOnComplete: boolean; stopwatchSecondsTotal: number; stopwatchSessionCount: number; lastStopwatchAtMs: number | null;
  isExtra?: boolean; videoId?: string | null; videoUrl?: string | null; channelTitle?: string | null;
  splitIndex?: number | null; totalSplits?: number | null;
}
export interface ServerDayTimeConflict { dayOfWeek: ServerProgramDayOfWeek; blockIdA: string; blockIdB: string; overlapStartMinute: number; overlapEndMinute: number; overlapMinutes: number; }
export interface ServerWeeklyProgramSummary {
  weekStartIso: string; weekEndIso: string; isoWeekKey: string;
  totalBlocks: number; breakBlocksCount: number; completedBlocks: number; partialBlocks: number;
  inProgressBlocks: number; plannedBlocks: number; missedBlocks: number; carriedOverBlocks: number;
  awaitingResultBlocksCount: number; overdueUnfinishedBlocks: number;
  plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number;
  blockCompletionPercent: number; weightedCompletionPercent: number; minuteCompletionPercent: number; questionCompletionPercent: number;
  conflictCount: number; conflicts: ServerDayTimeConflict[];
  byDay: Array<{ dayOfWeek: ServerProgramDayOfWeek; dateIso: string; totalBlocks: number; completedBlocks: number; partialBlocks: number; pendingBlocks: number; missedBlocks: number; plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number; completionPercent: number }>;
  bySubject: Array<{ subjectKey: string; subjectTitle: string; blockCount: number; completedBlockCount: number; plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number; completionPercent: number }>;
}
export interface ServerSingleDayWeightedMetrics {
  activeTaskCount: number; completedTaskCount: number; awaitingResultCount: number;
  totalWeight: number; earnedWeight: number; weightedCompletionPercent: number;
  hasActiveTasks: boolean; meetsStreakThreshold: boolean;
}
export interface ServerProgramAccessContext {
  actorUid: string; actorRoleId: string; roleKind: 'super_admin' | 'student' | 'coach' | 'private_tutor' | 'parent';
  isSuperAdmin: boolean; canView: boolean; canManagePlan: boolean; canLockBlocks: boolean;
  canLogExecution: boolean; canWriteCoachNotes: boolean; canManageOwnPrivateLessonsOnly: boolean; actorOrgIds: string[];
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,120}$/;
const MS_PER_DAY = 86_400_000;
const DAYS_ORDER: readonly ServerProgramDayOfWeek[] = [1, 2, 3, 4, 5, 6, 7];
const OVERDUE_STATUSES = new Set<ServerProgramBlockStatus>(['planned', 'in_progress', 'partial', 'missed', 'awaiting_result']);
const DEFAULT_BLOCK_WEIGHTS: Readonly<Record<ServerProgramBlockType, number>> = {
  study: 1.2, question_practice: 1.5, mock_exam: 2.0, video_lesson: 1.0,
  book_reading: 0.8, revision: 1.0, private_lesson: 1.5, break: 0,
};
const DEFAULT_BLOCK_MODES: Readonly<Record<ServerProgramBlockType, ServerTaskMeasurementMode>> = {
  study: 'numeric', question_practice: 'numeric', mock_exam: 'boolean', video_lesson: 'numeric',
  book_reading: 'numeric', revision: 'boolean', private_lesson: 'boolean', break: 'boolean',
};
const TR_MAP: Readonly<Record<string, string>> = { İ: 'i', I: 'i', ı: 'i', Ğ: 'g', ğ: 'g', Ü: 'u', ü: 'u', Ş: 's', ş: 's', Ö: 'o', ö: 'o', Ç: 'c', ç: 'c' };
const ISTANBUL_ISO_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });

export const isPlainRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad2 = (n: number): string => String(n).padStart(2, '0');
const clampPercent = (num: number, den: number): number => (den <= 0 ? 0 : Math.min(100, Math.max(0, Math.round((num / den) * 100))));

export function stripUndefinedDeepServer<T>(value: T): T {
  if (Array.isArray(value)) return value.filter((x) => x !== undefined).map((x) => stripUndefinedDeepServer(x)) as unknown as T;
  if (isPlainRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = stripUndefinedDeepServer(v);
    return out as T;
  }
  return value;
}
export function slugifyTrServer(input: string): string {
  let mapped = '';
  for (const ch of input.normalize('NFC').trim()) mapped += TR_MAP[ch] ?? ch;
  return mapped.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
export function buildDeterministicServerId(prefix: string, parts: readonly string[], maxLen = 96): string {
  const cleanPrefix = slugifyTrServer(prefix).replace(/-/g, '_') || 'blk';
  const slugs = parts.map((p) => slugifyTrServer(p)).filter(Boolean);
  const raw = [cleanPrefix, ...(slugs.length > 0 ? slugs : [createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 12)])].join('_');
  if (raw.length <= maxLen) return raw;
  const suffix = `_${createHash('sha256').update(raw).digest('hex').slice(0, 8)}`;
  return `${raw.slice(0, maxLen - suffix.length).replace(/[_-]+$/g, '')}${suffix}`;
}
export function cleanTextField(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  let out = '';
  for (let i = 0; i < raw.length; i += 1) { const c = raw.charCodeAt(i); if ((c >= 0x20 && c !== 0x7f) || c === 0x0a || c === 0x09) out += raw[i]; }
  const trimmed = out.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}
export function isValidServerIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = ISO_DATE_RE.exec(value.trim());
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
const isoToNoonMs = (iso: string): number => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d, 12, 0, 0); };
export const addDaysIsoServer = (iso: string, delta: number): string => { const dt = new Date(isoToNoonMs(iso) + Math.trunc(delta) * MS_PER_DAY); return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`; };
export const getServerDayOfWeekFromIsoDate = (iso: string): ServerProgramDayOfWeek => ((new Date(isoToNoonMs(iso)).getUTCDay() || 7) as ServerProgramDayOfWeek);
const addDaysIso = addDaysIsoServer;
const dowFromIso = getServerDayOfWeekFromIsoDate;
export function getServerIstanbulTodayIso(nowDate: Date = new Date()): string {
  return ISTANBUL_ISO_FMT.format(nowDate);
}
export function isExamResultLockedBlock(
  block: Pick<ServerWeeklyProgramBlock, 'blockType' | 'taskTypeId' | 'requiresExamResultOnComplete'>
): boolean {
  return block.blockType === 'mock_exam' || block.taskTypeId === 'mock_exam' || block.requiresExamResultOnComplete === true;
}

export function resolveServerIstanbulWeek(inputDateIso: unknown): ServerIstanbulWeekDescriptor {
  if (typeof inputDateIso !== 'string' || !isValidServerIsoDate(inputDateIso.trim())) throw new HttpsError('invalid-argument', 'INVALID_WEEK_DATE');
  const anchor = inputDateIso.trim();
  const weekStartIso = addDaysIso(anchor, -(dowFromIso(anchor) - 1));
  const isoYear = Number(addDaysIso(weekStartIso, 3).slice(0, 4));
  const w1Mon = addDaysIso(`${isoYear}-01-04`, -(dowFromIso(`${isoYear}-01-04`) - 1));
  const isoWeek = Math.floor(Math.round((isoToNoonMs(weekStartIso) - isoToNoonMs(w1Mon)) / MS_PER_DAY) / 7) + 1;
  return { weekStartIso, weekEndIso: addDaysIso(weekStartIso, 6), isoWeekKey: `${isoYear}-W${pad2(isoWeek)}`, days: DAYS_ORDER.map((dayOfWeek) => ({ dayOfWeek, dateIso: addDaysIso(weekStartIso, dayOfWeek - 1) })) };
}
/** Kayan 7 günlük pencere: başlangıç herhangi bir gün olabilir (Pazartesi kilidi yok). Slot 1..7 = başlangıç + (slot-1). */
export function resolveServerRollingWindow(startDateIso: unknown): ServerIstanbulWeekDescriptor {
  if (typeof startDateIso !== 'string' || !isValidServerIsoDate(startDateIso.trim())) throw new HttpsError('invalid-argument', 'INVALID_WEEK_DATE');
  const weekStartIso = startDateIso.trim();
  return { weekStartIso, weekEndIso: addDaysIso(weekStartIso, 6), isoWeekKey: resolveServerIstanbulWeek(weekStartIso).isoWeekKey, days: DAYS_ORDER.map((dayOfWeek) => ({ dayOfWeek, dateIso: addDaysIso(weekStartIso, dayOfWeek - 1) })) };
}
export const shiftServerIstanbulWeek = (weekStartIso: string, deltaWeeks: number): ServerIstanbulWeekDescriptor => resolveServerIstanbulWeek(addDaysIso(resolveServerIstanbulWeek(weekStartIso).weekStartIso, Math.trunc(deltaWeeks) * 7));
export const buildServerWeeklyProgramDocId = (studentUid: string, weekStartIso: string): string => `wp_${studentUid.trim()}_${resolveServerIstanbulWeek(weekStartIso).weekStartIso}`;
export const parseClockTimeToMinutes = (raw: unknown): number | null => { if (typeof raw !== 'string') return null; const m = CLOCK_RE.exec(raw.trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
export const formatMinutesToClockTime = (totalMinutes: number): string => { const c = Math.min(1439, Math.max(0, Number.isFinite(totalMinutes) ? Math.trunc(totalMinutes) : 0)); return `${pad2(Math.floor(c / 60))}:${pad2(c % 60)}`; };
export const clampInt = (v: unknown, min: number, max: number, fallback: number): number => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : fallback; return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback; };
export const nullableClampInt = (v: unknown, max: number): number | null => { if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null; const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.trunc(n))) : null; };

export function sanitizeServerProgramBlock(raw: unknown, actorUid: string, index: number): ServerWeeklyProgramBlock {
  if (!isPlainRecord(raw)) throw new HttpsError('invalid-argument', `INVALID_BLOCK_AT_${index}`);
  const dowRaw = Number(raw.dayOfWeek);
  if (!Number.isInteger(dowRaw) || dowRaw < 1 || dowRaw > 7) throw new HttpsError('invalid-argument', 'INVALID_BLOCK_DAY');
  const dayOfWeek = dowRaw as ServerProgramDayOfWeek;
  const title = cleanTextField(raw.title, 160);
  if (!title) throw new HttpsError('invalid-argument', 'INVALID_BLOCK_TITLE');
  const blockType = typeof raw.blockType === 'string' && ALLOWED_BLOCK_TYPES.has(raw.blockType as ServerProgramBlockType) ? (raw.blockType as ServerProgramBlockType) : 'study';
  const status = typeof raw.status === 'string' && ALLOWED_BLOCK_STATUSES.has(raw.status as ServerProgramBlockStatus) ? (raw.status as ServerProgramBlockStatus) : 'planned';
  const origin = typeof raw.origin === 'string' && ALLOWED_BLOCK_ORIGINS.has(raw.origin as ServerProgramBlockOrigin) ? (raw.origin as ServerProgramBlockOrigin) : 'coach';
  const [startMin, endMin] = [parseClockTimeToMinutes(raw.startTime), parseClockTimeToMinutes(raw.endTime)];
  if (startMin !== null && endMin !== null && endMin <= startMin) throw new HttpsError('invalid-argument', 'INVALID_BLOCK_TIME_RANGE');
  const startTime = startMin !== null ? formatMinutesToClockTime(startMin) : null;
  const endTime = startMin !== null && endMin !== null ? formatMinutesToClockTime(endMin) : null;
  const hasExplicitPlan = typeof raw.plannedMinutes === 'number' && Number.isFinite(raw.plannedMinutes) && raw.plannedMinutes > 0;
  const plannedMinutes = clampInt(hasExplicitPlan ? raw.plannedMinutes : startMin !== null && endMin !== null ? endMin - startMin : 45, 5, 720, 45);
  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  const id = SAFE_ID_RE.test(rawId) ? rawId : buildDeterministicServerId('blk', [String(dayOfWeek), title, startTime ?? `flex_${index}`]);
  const subtopicIds = Array.isArray(raw.subtopicIds) ? Array.from(new Set(raw.subtopicIds.map((s) => cleanTextField(s, 120)).filter((s): s is string => s !== null))).slice(0, 30) : [];
  const measurementMode: ServerTaskMeasurementMode | null = raw.measurementMode === 'numeric' || raw.measurementMode === 'boolean' ? raw.measurementMode : null;
  const rawWeight = typeof raw.weight === 'number' ? raw.weight : typeof raw.weight === 'string' && raw.weight.trim() !== '' ? Number(raw.weight) : null;
  const weight = rawWeight !== null && Number.isFinite(rawWeight) && rawWeight >= 0 && rawWeight <= 10 ? Math.round(rawWeight * 1000) / 1000 : null;
  const srOffset = nullableClampInt(raw.spacedRepetitionOffsetDays, 180);
  const taskTypeId = cleanTextField(raw.taskTypeId, 64);
  const requiresExamResultOnComplete =
    typeof raw.requiresExamResultOnComplete === 'boolean'
      ? raw.requiresExamResultOnComplete
      : blockType === 'mock_exam' || taskTypeId === 'mock_exam';
  const rawLastSw = typeof raw.lastStopwatchAtMs === 'number' ? raw.lastStopwatchAtMs : typeof raw.lastStopwatchAtMs === 'string' && raw.lastStopwatchAtMs.trim() !== '' ? Number(raw.lastStopwatchAtMs) : null;
  const lastStopwatchAtMs = rawLastSw !== null && Number.isFinite(rawLastSw) && rawLastSw > 0 ? Math.trunc(rawLastSw) : null;
  return stripUndefinedDeepServer<ServerWeeklyProgramBlock>({
    id, dayOfWeek, orderIndex: clampInt(raw.orderIndex, 0, 1000, index), blockType, title,
    levelId: cleanTextField(raw.levelId, 120), subjectId: cleanTextField(raw.subjectId, 120), subjectTitle: cleanTextField(raw.subjectTitle, 140),
    topicId: cleanTextField(raw.topicId, 120), topicTitle: cleanTextField(raw.topicTitle, 160), subtopicIds,
    resourceId: cleanTextField(raw.resourceId, 120), resourceTitle: cleanTextField(raw.resourceTitle, 160),
    startTime, endTime, plannedMinutes, actualMinutes: clampInt(raw.actualMinutes, 0, 1440, 0),
    targetQuestions: clampInt(raw.targetQuestions, 0, 1000, 0), completedQuestions: clampInt(raw.completedQuestions, 0, 1000, 0),
    correctCount: nullableClampInt(raw.correctCount, 1000), wrongCount: nullableClampInt(raw.wrongCount, 1000), blankCount: nullableClampInt(raw.blankCount, 1000),
    status, origin, lockedByCoach: raw.lockedByCoach === true, coachNote: cleanTextField(raw.coachNote, 600),
    studentReflection: cleanTextField(raw.studentReflection, 600), createdByUid: cleanTextField(raw.createdByUid, 128) ?? actorUid,
    carriedFromWeekStartIso: isValidServerIsoDate(raw.carriedFromWeekStartIso) ? raw.carriedFromWeekStartIso.trim() : null,
    carriedFromBlockId: cleanTextField(raw.carriedFromBlockId, 120),
    taskTypeId, measurementMode, weight,
    bookId: cleanTextField(raw.bookId, 120), bookTitle: cleanTextField(raw.bookTitle, 160),
    spacedRepetitionEnabled: blockType === 'break' ? false : raw.spacedRepetitionEnabled === true,
    spacedRepetitionSourceBlockId: cleanTextField(raw.spacedRepetitionSourceBlockId, 120),
    spacedRepetitionOffsetDays: srOffset !== null && srOffset > 0 ? srOffset : null,
    repetitionModel:
      raw.repetitionModel === 'daily_1_3_7_14_30' || raw.repetitionModel === 'milestone_4w_12w'
        ? raw.repetitionModel
        : undefined,
    repetitionStartStep:
      raw.repetitionStartStep === 'level1' || raw.repetitionStartStep === 'level2' || raw.repetitionStartStep === 'level3'
        ? raw.repetitionStartStep
        : undefined,
    allowVirtualBooks: typeof raw.allowVirtualBooks === 'boolean' ? raw.allowVirtualBooks : undefined,
    awaitingResultSinceIso: isValidServerIsoDate(raw.awaitingResultSinceIso) ? raw.awaitingResultSinceIso.trim() : null,
    linkedExamResultId: cleanTextField(raw.linkedExamResultId, 120),
    examPenaltyAppliedAtIso: isValidServerIsoDate(raw.examPenaltyAppliedAtIso) ? raw.examPenaltyAppliedAtIso.trim() : null,
    requiresExamResultOnComplete,
    stopwatchSecondsTotal: clampInt(raw.stopwatchSecondsTotal, 0, 10_000_000, 0),
    stopwatchSessionCount: clampInt(raw.stopwatchSessionCount, 0, 100_000, 0),
    lastStopwatchAtMs,
    isExtra: raw.isExtra === true ? true : undefined,
    videoId: cleanTextField(raw.videoId, 64) ?? undefined,
    videoUrl: cleanTextField(raw.videoUrl, 300) ?? undefined,
    channelTitle: cleanTextField(raw.channelTitle, 140) ?? undefined,
    splitIndex: nullableClampInt(raw.splitIndex, 14) ?? undefined,
    totalSplits: nullableClampInt(raw.totalSplits, 14) ?? undefined,
  });
}

export const sortServerProgramBlocks = (blocks: readonly ServerWeeklyProgramBlock[]): ServerWeeklyProgramBlock[] =>
  [...blocks].sort((a, b) => {
    if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
    const [as, bs] = [parseClockTimeToMinutes(a.startTime), parseClockTimeToMinutes(b.startTime)];
    if (as !== null && bs !== null && as !== bs) return as - bs;
    if (as !== null && bs === null) return -1;
    if (as === null && bs !== null) return 1;
    return a.orderIndex - b.orderIndex || a.id.localeCompare(b.id);
  });

function stableStringifyServer(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(Object.is(value, -0) ? 0 : value) : 'null';
  if (Array.isArray(value)) return `[${value.map((x) => (x === undefined ? 'null' : stableStringifyServer(x))).join(',')}]`;
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec).sort().filter((k) => rec[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringifyServer(rec[k])}`).join(',')}}`;
  }
  return 'null';
}
export const computeServerProgramContentHash = (weekStartIso: string, blocks: readonly ServerWeeklyProgramBlock[]): string =>
  createHash('sha256').update(stableStringifyServer({ weekStartIso: resolveServerRollingWindow(weekStartIso).weekStartIso, blocks: sortServerProgramBlocks(blocks) })).digest('hex');

function resolveServerBlockWeightAndRatio(b: ServerWeeklyProgramBlock): { weight: number; ratio: number } {
  if (b.blockType === 'break' || b.status === 'carried_over') return { weight: 0, ratio: 0 };
  const rawW = typeof b.weight === 'number' && Number.isFinite(b.weight) && b.weight > 0 ? b.weight : DEFAULT_BLOCK_WEIGHTS[b.blockType];
  const weight = Math.round(Math.max(0, rawW) * 1000) / 1000;
  if (weight <= 0) return { weight: 0, ratio: 0 };
  if (b.status === 'missed') return { weight, ratio: 0 };
  if (b.status === 'awaiting_result') return { weight, ratio: 0.5 };
  const mode = b.measurementMode ?? DEFAULT_BLOCK_MODES[b.blockType];
  if (mode === 'boolean') {
    const ratio = b.status === 'completed' ? 1 : b.status === 'partial' ? 0.5 : b.status === 'in_progress' ? 0.25 : 0;
    return { weight, ratio };
  }
  if (b.status === 'completed') return { weight, ratio: 1 };
  if (b.blockType === 'question_practice' && b.targetQuestions > 0) return { weight, ratio: Math.min(1, Math.max(0, b.completedQuestions / b.targetQuestions)) };
  if (b.plannedMinutes > 0) return { weight, ratio: Math.min(1, Math.max(0, b.actualMinutes / b.plannedMinutes)) };
  return { weight, ratio: b.status === 'partial' ? 0.5 : b.status === 'in_progress' ? 0.25 : 0 };
}

export function computeServerSingleDayWeightedMetrics(params: {
  dayOfWeek: number;
  blocks: readonly ServerWeeklyProgramBlock[];
  streakThresholdPercent?: number;
}): ServerSingleDayWeightedMetrics {
  const threshold = typeof params.streakThresholdPercent === 'number' && Number.isFinite(params.streakThresholdPercent) ? params.streakThresholdPercent : 85;
  let activeTaskCount = 0; let completedTaskCount = 0; let awaitingResultCount = 0;
  let totalWeightRaw = 0; let earnedWeightRaw = 0;
  for (const b of params.blocks) {
    if (b.dayOfWeek !== params.dayOfWeek) continue;
    const { weight, ratio } = resolveServerBlockWeightAndRatio(b);
    if (weight <= 0) continue;
    activeTaskCount += 1;
    if (b.status === 'completed') completedTaskCount += 1;
    if (b.status === 'awaiting_result') awaitingResultCount += 1;
    if (b.isExtra !== true) {
      totalWeightRaw += weight;
    }
    earnedWeightRaw += weight * ratio;
  }
  const totalWeight = Math.round(totalWeightRaw * 1000) / 1000;
  const earnedWeight = Math.round(earnedWeightRaw * 1000) / 1000;
  const weightedCompletionPercent = totalWeight > 0 ? Math.min(100, Math.max(0, Math.round((earnedWeight / totalWeight) * 1000) / 10)) : (earnedWeight > 0 ? 100 : 0);
  const hasActiveTasks = activeTaskCount > 0 && (totalWeight > 0 || earnedWeight > 0);
  return { activeTaskCount, completedTaskCount, awaitingResultCount, totalWeight, earnedWeight, weightedCompletionPercent, hasActiveTasks, meetsStreakThreshold: hasActiveTasks && weightedCompletionPercent >= threshold };
}

export function computeServerWeeklySummary(weekStartIso: string, blocks: readonly ServerWeeklyProgramBlock[]): ServerWeeklyProgramSummary {
  const week = resolveServerRollingWindow(weekStartIso);
  const todayIso = getServerIstanbulTodayIso();
  const slotsByDay = new Map<ServerProgramDayOfWeek, Array<{ id: string; s: number; e: number }>>();
  for (const b of blocks) {
    const s = parseClockTimeToMinutes(b.startTime);
    if (s === null) continue;
    const eParsed = parseClockTimeToMinutes(b.endTime);
    const e = eParsed !== null && eParsed > s ? eParsed : Math.min(1440, s + Math.max(1, b.plannedMinutes));
    if (e > s) { const arr = slotsByDay.get(b.dayOfWeek) ?? []; arr.push({ id: b.id, s, e }); slotsByDay.set(b.dayOfWeek, arr); }
  }
  const conflicts: ServerDayTimeConflict[] = [];
  for (const day of DAYS_ORDER) {
    const slots = slotsByDay.get(day);
    if (!slots || slots.length < 2) continue;
    slots.sort((a, b) => a.s - b.s || a.e - b.e || a.id.localeCompare(b.id));
    for (let i = 0; i < slots.length; i += 1) {
      for (let j = i + 1; j < slots.length && slots[j].s < slots[i].e; j += 1) {
        const [os, oe] = [Math.max(slots[i].s, slots[j].s), Math.min(slots[i].e, slots[j].e)];
        if (os < oe) conflicts.push({ dayOfWeek: day, blockIdA: slots[i].id, blockIdB: slots[j].id, overlapStartMinute: os, overlapEndMinute: oe, overlapMinutes: oe - os });
      }
    }
  }
  const dayMap = new Map(week.days.map((d) => [d.dayOfWeek, { dayOfWeek: d.dayOfWeek, dateIso: d.dateIso, totalBlocks: 0, completedBlocks: 0, partialBlocks: 0, pendingBlocks: 0, missedBlocks: 0, plannedMinutes: 0, actualMinutes: 0, targetQuestions: 0, completedQuestions: 0, completionPercent: 0 }]));
  const subMap = new Map<string, { subjectKey: string; subjectTitle: string; blockCount: number; completedBlockCount: number; partialBlockCount: number; plannedMinutes: number; actualMinutes: number; targetQuestions: number; completedQuestions: number }>();
  let totalBlocks = 0, breakBlocksCount = 0, completedBlocks = 0, partialBlocks = 0, inProgressBlocks = 0, plannedBlocks = 0, missedBlocks = 0, carriedOverBlocks = 0, awaitingResultBlocksCount = 0, overdueUnfinishedBlocks = 0, plannedMinutes = 0, actualMinutes = 0, targetQuestions = 0, completedQuestions = 0;
  let totalWeight = 0, earnedWeight = 0;
  for (const b of blocks) {
    if (b.blockType === 'break') { breakBlocksCount += 1; continue; }
    totalBlocks += 1; plannedMinutes += b.plannedMinutes; actualMinutes += b.actualMinutes; targetQuestions += b.targetQuestions; completedQuestions += b.completedQuestions;
    const dAcc = dayMap.get(b.dayOfWeek)!;
    dAcc.totalBlocks += 1; dAcc.plannedMinutes += b.plannedMinutes; dAcc.actualMinutes += b.actualMinutes; dAcc.targetQuestions += b.targetQuestions; dAcc.completedQuestions += b.completedQuestions;
    if (b.status === 'completed') { completedBlocks += 1; dAcc.completedBlocks += 1; }
    else if (b.status === 'partial') { partialBlocks += 1; dAcc.partialBlocks += 1; }
    else if (b.status === 'in_progress') { inProgressBlocks += 1; dAcc.pendingBlocks += 1; }
    else if (b.status === 'planned') { plannedBlocks += 1; dAcc.pendingBlocks += 1; }
    else if (b.status === 'missed') { missedBlocks += 1; dAcc.missedBlocks += 1; }
    else if (b.status === 'carried_over') carriedOverBlocks += 1;
    else if (b.status === 'awaiting_result') { awaitingResultBlocksCount += 1; dAcc.pendingBlocks += 1; }
    if (dAcc.dateIso < todayIso && OVERDUE_STATUSES.has(b.status)) overdueUnfinishedBlocks += 1;
    const { weight, ratio } = resolveServerBlockWeightAndRatio(b);
    if (weight > 0) { totalWeight += weight; earnedWeight += weight * ratio; }
    const subjectKey = b.subjectId ?? (slugifyTrServer(b.subjectTitle ?? '') || 'genel');
    const sAcc = subMap.get(subjectKey) ?? { subjectKey, subjectTitle: b.subjectTitle ?? b.subjectId ?? 'Genel', blockCount: 0, completedBlockCount: 0, partialBlockCount: 0, plannedMinutes: 0, actualMinutes: 0, targetQuestions: 0, completedQuestions: 0 };
    sAcc.blockCount += 1;
    if (b.status === 'completed') sAcc.completedBlockCount += 1; else if (b.status === 'partial' || b.status === 'awaiting_result') sAcc.partialBlockCount += 1;
    sAcc.plannedMinutes += b.plannedMinutes; sAcc.actualMinutes += b.actualMinutes; sAcc.targetQuestions += b.targetQuestions; sAcc.completedQuestions += b.completedQuestions;
    subMap.set(subjectKey, sAcc);
  }
  const weightedCompletionPercent = totalWeight <= 0 ? 0 : Math.min(100, Math.max(0, Math.round((earnedWeight / totalWeight) * 1000) / 10));
  return {
    weekStartIso: week.weekStartIso, weekEndIso: week.weekEndIso, isoWeekKey: week.isoWeekKey,
    totalBlocks, breakBlocksCount, completedBlocks, partialBlocks, inProgressBlocks, plannedBlocks, missedBlocks, carriedOverBlocks, awaitingResultBlocksCount, overdueUnfinishedBlocks,
    plannedMinutes, actualMinutes, targetQuestions, completedQuestions,
    blockCompletionPercent: clampPercent(completedBlocks + (partialBlocks + awaitingResultBlocksCount) * 0.5, totalBlocks),
    weightedCompletionPercent,
    minuteCompletionPercent: clampPercent(actualMinutes, plannedMinutes), questionCompletionPercent: clampPercent(completedQuestions, targetQuestions),
    conflictCount: conflicts.length, conflicts,
    byDay: Array.from(dayMap.values()).map((d) => ({ ...d, completionPercent: clampPercent(d.completedBlocks + d.partialBlocks * 0.5, d.totalBlocks) })),
    bySubject: Array.from(subMap.values()).map(({ partialBlockCount, ...rest }) => ({ ...rest, completionPercent: clampPercent(rest.completedBlockCount + partialBlockCount * 0.5, rest.blockCount) })).sort((a, b) => b.plannedMinutes - a.plannedMinutes || b.blockCount - a.blockCount || a.subjectTitle.localeCompare(b.subjectTitle, 'tr')),
  };
}

const isProviderActive = (d: DocumentData): boolean => d.isDeleted !== true && (d.accessStatus === 'active' || d.accessStatus === 'grace_period' || d.status === 'active');
const isFamilyActive = (d: DocumentData): boolean => d.isDeleted !== true && d.status === 'active' && (isPlainRecord(d.kvkkConsent) ? d.kvkkConsent.accepted === true : d.kvkkApproved !== false);
const linkStudentUid = (d: DocumentData): string => cleanTextField(d.studentId, 128) ?? cleanTextField(d.studentUid, 128) ?? '';
const linkProviderUid = (d: DocumentData): string => cleanTextField(d.providerId, 128) ?? cleanTextField(d.providerUid, 128) ?? '';
const linkProviderKind = (d: DocumentData): 'coach' | 'private_tutor' => (cleanTextField(d.providerRole, 40) ?? cleanTextField(d.providerType, 40)) === 'private_tutor' ? 'private_tutor' : 'coach';
const familyParentUid = (d: DocumentData): string => cleanTextField(d.parentUserId, 128) ?? cleanTextField(d.parentUid, 128) ?? '';
const familyStudentUid = (d: DocumentData): string => cleanTextField(d.studentUserId, 128) ?? cleanTextField(d.studentUid, 128) ?? '';
const makeAccess = (actorUid: string, roleKind: ServerProgramAccessContext['roleKind'], actorOrgIds: string[]): ServerProgramAccessContext => ({
  actorUid, actorRoleId: roleKind, roleKind, actorOrgIds, isSuperAdmin: roleKind === 'super_admin', canView: true,
  canManagePlan: roleKind === 'super_admin' || roleKind === 'coach' || roleKind === 'student',
  canLockBlocks: roleKind === 'super_admin' || roleKind === 'coach',
  canLogExecution: roleKind === 'super_admin' || roleKind === 'coach' || roleKind === 'student',
  canWriteCoachNotes: roleKind === 'super_admin' || roleKind === 'coach', canManageOwnPrivateLessonsOnly: roleKind === 'private_tutor',
});

export async function resolveActorProgramAccess(db: Firestore, auth: CallableRequest<unknown>['auth'], targetStudentUid: string): Promise<ServerProgramAccessContext> {
  if (!auth?.uid) throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  const actorUid = auth.uid;
  const studentUid = cleanTextField(targetStudentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  const studentSnap = await db.collection(USERS_COLLECTION).doc(studentUid).get();
  if (!studentSnap.exists || studentSnap.data()?.isDeleted === true) throw new HttpsError('not-found', 'TARGET_STUDENT_NOT_FOUND');
  const claims = (auth.token ?? {}) as Record<string, unknown>;
  const memSnap = await db.collection(MEMBERSHIPS_COLLECTION).where('userId', '==', actorUid).limit(20).get();
  const actorOrgIds = Array.from(new Set(memSnap.docs.filter((doc) => doc.data().isDeleted !== true && doc.data().status === 'active').map((doc) => cleanTextField(doc.data().orgId, 128)).filter((x): x is string => x !== null)));
  if (await isSuperAdminActor(db, actorUid, claims)) return makeAccess(actorUid, 'super_admin', actorOrgIds);
  if (actorUid === studentUid) return makeAccess(actorUid, 'student', actorOrgIds);
  const [pA, pB, fA, fB] = await Promise.all([
    db.collection(STUDENT_PROVIDER_LINKS_COLLECTION).where('providerId', '==', actorUid).limit(100).get(),
    db.collection(STUDENT_PROVIDER_LINKS_COLLECTION).where('providerUid', '==', actorUid).limit(100).get(),
    db.collection(FAMILY_LINKS_COLLECTION).where('parentUserId', '==', actorUid).limit(20).get(),
    db.collection(FAMILY_LINKS_COLLECTION).where('parentUid', '==', actorUid).limit(20).get(),
  ]);
  let hasTutorLink = false;
  for (const doc of [...pA.docs, ...pB.docs]) {
    if (!isProviderActive(doc.data()) || linkStudentUid(doc.data()) !== studentUid) continue;
    if (linkProviderKind(doc.data()) === 'coach') return makeAccess(actorUid, 'coach', actorOrgIds);
    hasTutorLink = true;
  }
  if (hasTutorLink) return makeAccess(actorUid, 'private_tutor', actorOrgIds);
  for (const doc of [...fA.docs, ...fB.docs]) if (isFamilyActive(doc.data()) && familyStudentUid(doc.data()) === studentUid) return makeAccess(actorUid, 'parent', actorOrgIds);
  throw new HttpsError('permission-denied', 'WEEKLY_PROGRAM_ACCESS_DENIED');
}

export async function collectAuthorizedViewerUidsAndOrgIds(
  db: Firestore, targetStudentUid: string
): Promise<{ authorizedViewerUids: string[]; authorizedCoachUids: string[]; orgIds: string[] }> {
  const [pA, pB, fA, fB, memSnap] = await Promise.all([
    db.collection(STUDENT_PROVIDER_LINKS_COLLECTION).where('studentId', '==', targetStudentUid).limit(50).get(),
    db.collection(STUDENT_PROVIDER_LINKS_COLLECTION).where('studentUid', '==', targetStudentUid).limit(50).get(),
    db.collection(FAMILY_LINKS_COLLECTION).where('studentUserId', '==', targetStudentUid).limit(20).get(),
    db.collection(FAMILY_LINKS_COLLECTION).where('studentUid', '==', targetStudentUid).limit(20).get(),
    db.collection(MEMBERSHIPS_COLLECTION).where('userId', '==', targetStudentUid).limit(20).get(),
  ]);
  const viewers = new Set<string>([targetStudentUid]);
  const coaches = new Set<string>();
  for (const doc of [...pA.docs, ...pB.docs]) {
    if (!isProviderActive(doc.data())) continue;
    const u = linkProviderUid(doc.data());
    if (!u) continue;
    viewers.add(u);
    if (linkProviderKind(doc.data()) === 'coach') coaches.add(u);
  }
  for (const doc of [...fA.docs, ...fB.docs]) if (isFamilyActive(doc.data())) { const u = familyParentUid(doc.data()); if (u) viewers.add(u); }
  const orgs = new Set<string>();
  for (const doc of memSnap.docs) if (doc.data().isDeleted !== true && doc.data().status === 'active') { const o = cleanTextField(doc.data().orgId, 128); if (o) orgs.add(o); }
  return {
    authorizedViewerUids: Array.from(viewers).sort(),
    authorizedCoachUids: Array.from(coaches).sort(),
    orgIds: Array.from(orgs).sort(),
  };
}

const sameImmutablePlanFields = (a: ServerWeeklyProgramBlock, b: ServerWeeklyProgramBlock): boolean =>
  a.dayOfWeek === b.dayOfWeek && a.blockType === b.blockType && a.title === b.title && a.levelId === b.levelId && a.subjectId === b.subjectId && a.subjectTitle === b.subjectTitle && a.topicId === b.topicId && a.topicTitle === b.topicTitle && a.resourceId === b.resourceId && a.resourceTitle === b.resourceTitle && a.startTime === b.startTime && a.endTime === b.endTime && a.plannedMinutes === b.plannedMinutes && a.targetQuestions === b.targetQuestions && a.lockedByCoach === b.lockedByCoach && a.coachNote === b.coachNote && a.createdByUid === b.createdByUid && a.origin === b.origin && a.carriedFromWeekStartIso === b.carriedFromWeekStartIso && a.carriedFromBlockId === b.carriedFromBlockId && JSON.stringify(a.subtopicIds) === JSON.stringify(b.subtopicIds);

export function enforceBlockMutationGuard(params: { access: ServerProgramAccessContext; existingBlocks: readonly ServerWeeklyProgramBlock[]; incomingBlocks: readonly ServerWeeklyProgramBlock[]; actorUid: string }): ServerWeeklyProgramBlock[] {
  const { access, existingBlocks, incomingBlocks, actorUid } = params;
  if (access.roleKind === 'parent') throw new HttpsError('permission-denied', 'PARENT_READ_ONLY');
  if (access.canLockBlocks) return sortServerProgramBlocks(incomingBlocks);
  const existingById = new Map(existingBlocks.map((b) => [b.id, b]));
  const incomingById = new Map(incomingBlocks.map((b) => [b.id, b]));
  if (access.roleKind === 'student') {
    for (const prev of existingBlocks) if ((prev.lockedByCoach || prev.blockType === 'private_lesson') && (!incomingById.get(prev.id) || !sameImmutablePlanFields(prev, incomingById.get(prev.id)!))) throw new HttpsError('permission-denied', 'COACH_LOCKED_BLOCK_MODIFICATION_FORBIDDEN');
    return sortServerProgramBlocks(incomingBlocks.map((blk) => {
      const prev = existingById.get(blk.id);
      if (prev && (prev.lockedByCoach || prev.blockType === 'private_lesson')) return blk;
      if (blk.blockType === 'private_lesson') throw new HttpsError('permission-denied', 'COACH_LOCKED_BLOCK_MODIFICATION_FORBIDDEN');
      return { ...blk, lockedByCoach: false, coachNote: null, origin: prev ? prev.origin : 'student', createdByUid: prev ? prev.createdByUid : actorUid };
    }));
  }
  if (access.roleKind === 'private_tutor') {
    for (const prev of existingBlocks) if ((prev.blockType !== 'private_lesson' || prev.createdByUid !== actorUid) && (!incomingById.get(prev.id) || stableStringifyServer(prev) !== stableStringifyServer(incomingById.get(prev.id)!))) throw new HttpsError('permission-denied', 'TUTOR_PRIVATE_LESSON_ONLY');
    for (const blk of incomingBlocks) {
      const prev = existingById.get(blk.id);
      if ((!prev || (prev.blockType === 'private_lesson' && prev.createdByUid === actorUid)) && blk.blockType !== 'private_lesson') throw new HttpsError('permission-denied', 'TUTOR_PRIVATE_LESSON_ONLY');
    }
    return sortServerProgramBlocks(incomingBlocks.map((blk) => {
      const prev = existingById.get(blk.id);
      return prev && (prev.blockType !== 'private_lesson' || prev.createdByUid !== actorUid) ? blk : { ...blk, blockType: 'private_lesson', origin: 'private_tutor', lockedByCoach: false, createdByUid: actorUid };
    }));
  }
  throw new HttpsError('permission-denied', 'WEEKLY_PROGRAM_ACCESS_DENIED');
}

export const STUDENT_BOOKS_COLLECTION = 'student_books' as const;
const SERVER_DAILY_SR_OFFSETS = [1, 3, 7, 14, 30] as const;

export interface ServerStudentBookBrief {
  id: string;
  title: string;
  subjectId: string | null;
  subjectTitle: string | null;
  resourceType: string | null;
}

export async function loadStudentBooksBySubjectServer(
  db: Firestore,
  studentUid: string
): Promise<ServerStudentBookBrief[]> {
  try {
    const snap = await db
      .collection(STUDENT_BOOKS_COLLECTION)
      .where('studentId', '==', studentUid)
      .limit(120)
      .get();
    const out: ServerStudentBookBrief[] = [];
    for (const docSnap of snap.docs) {
      const d = docSnap.data() as Record<string, unknown>;
      if (d.isDeleted === true || d.status === 'archived') continue;
      const title = cleanTextField(d.bookTitle ?? d.title ?? d.customTitle, 160);
      if (!title) continue;
      out.push({
        id: docSnap.id,
        title,
        subjectId: cleanTextField(d.subjectId, 120),
        subjectTitle: cleanTextField(d.subjectTitle ?? d.subjectName, 140),
        resourceType: cleanTextField(d.resourceType, 48),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function diffDaysIsoServer(fromIso: string, toIso: string): number {
  return Math.round((isoToNoonMs(toIso) - isoToNoonMs(fromIso)) / MS_PER_DAY);
}

function buildVirtualServerBook(
  tier: 2 | 3,
  subjectId: string | null,
  subjectTitle: string | null
): { id: string; title: string } {
  const cleanSubjId = subjectId?.trim() || (subjectTitle ? slugifyTrServer(subjectTitle) : 'genel') || 'genel';
  const baseLabel = tier === 2 ? '2. Planlanan Kitap' : '3. Planlanan Kitap';
  return {
    id: `virtual_book_${tier}_${cleanSubjId}`,
    title: subjectTitle ? `${subjectTitle} — ${baseLabel}` : baseLabel,
  };
}

function isVirtualServerBookId(bookId: string | null | undefined): boolean {
  return typeof bookId === 'string' && bookId.startsWith('virtual_book_');
}

function findMatchingRealBooksForBlock(
  src: ServerWeeklyProgramBlock,
  studentBooks: readonly ServerStudentBookBrief[]
): ServerStudentBookBrief[] {
  const srcSubjSlug = src.subjectTitle ? slugifyTrServer(src.subjectTitle) : '';
  return studentBooks.filter((b) => {
    if (b.id === src.bookId || isVirtualServerBookId(b.id)) return false;
    const rt = (b.resourceType ?? '').toLowerCase();
    if (rt.includes('youtube') || rt.includes('deneme') || rt.includes('exam')) return false;
    if (src.subjectId && b.subjectId && b.subjectId === src.subjectId) return true;
    if (srcSubjSlug && b.subjectTitle && slugifyTrServer(b.subjectTitle) === srcSubjSlug) return true;
    return false;
  });
}

export function buildServerSpacedRepetitionBuckets(params: {
  weekStartIso: string;
  blocks: readonly ServerWeeklyProgramBlock[];
  actorUid: string;
  defaultRepetitionModel?: ServerRepetitionModel;
  defaultStartingRepeatLevel?: ServerRepetitionStartStep;
  defaultAllowVirtualBooks?: boolean;
  studentBooks?: readonly ServerStudentBookBrief[];
}): { sameWeekBlocks: ServerWeeklyProgramBlock[]; futureDayBuckets: Map<string, ServerWeeklyProgramBlock[]> } {
  const { weekStartIso, blocks, actorUid } = params;
  const fallbackModel: ServerRepetitionModel = params.defaultRepetitionModel ?? 'daily_1_3_7_14_30';
  const fallbackStep: ServerRepetitionStartStep = params.defaultStartingRepeatLevel ?? 'level1';
  const fallbackVirtual = params.defaultAllowVirtualBooks !== false;
  const studentBooks = params.studentBooks ?? [];

  const sameWeekBlocks: ServerWeeklyProgramBlock[] = [];
  const futureDayBuckets = new Map<string, ServerWeeklyProgramBlock[]>();

  for (const src of blocks) {
    if (!src.spacedRepetitionEnabled || src.blockType === 'break') continue;
    const sourceDateIso = addDaysIsoServer(weekStartIso, src.dayOfWeek - 1);
    const baseTitle = src.topicTitle ?? src.title;
    const model: ServerRepetitionModel = src.repetitionModel ?? fallbackModel;

    if (model === 'milestone_4w_12w') {
      const startStep: ServerRepetitionStartStep = src.repetitionStartStep ?? fallbackStep;
      if (startStep === 'level3') continue;
      const allowVirtual = typeof src.allowVirtualBooks === 'boolean' ? src.allowVirtualBooks : fallbackVirtual;
      const realBooks = findMatchingRealBooksForBlock(src, studentBooks);

      const tier2Book =
        realBooks[0] ?? (allowVirtual ? buildVirtualServerBook(2, src.subjectId, src.subjectTitle) : null);
      const tier3Book =
        (startStep === 'level2' ? realBooks[0] : realBooks[1]) ??
        (allowVirtual ? buildVirtualServerBook(3, src.subjectId, src.subjectTitle) : null);

      const milestones: Array<{
        offsetDays: number;
        weekLabel: string;
        coachNoteLabel: string;
        book: { id: string; title: string };
      }> = [];
      if (startStep === 'level1') {
        if (tier2Book) {
          milestones.push({
            offsetDays: 28,
            weekLabel: '4. Hafta Tekrarı',
            coachNoteLabel: 'Aralıklı Tekrar: 1. Ay (4. Hafta)',
            book: tier2Book,
          });
        }
        if (tier3Book) {
          milestones.push({
            offsetDays: 84,
            weekLabel: '12. Hafta Tekrarı',
            coachNoteLabel: 'Aralıklı Tekrar: 3. Ay (12. Hafta)',
            book: tier3Book,
          });
        }
      } else if (startStep === 'level2' && tier3Book) {
        milestones.push({
          offsetDays: 56,
          weekLabel: '12. Hafta Tekrarı',
          coachNoteLabel: 'Aralıklı Tekrar: 3. Ay (12. Hafta)',
          book: tier3Book,
        });
      }

      const targetQuestions = src.targetQuestions > 0 ? src.targetQuestions : 30;
      const plannedMinutes = Math.max(25, Math.min(90, src.plannedMinutes || 45));

      for (const m of milestones) {
        const targetDateIso = addDaysIsoServer(sourceDateIso, m.offsetDays);
        const slotIndex = diffDaysIsoServer(weekStartIso, targetDateIso);
        const inWindow = slotIndex >= 0 && slotIndex < 7;
        const mergedCoachNote =
          [m.coachNoteLabel, src.coachNote?.trim()].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i).join(' · ') || null;
        const reviewBlock = sanitizeServerProgramBlock(
          {
            id: buildDeterministicServerId('blk_ms', [src.id, `d${m.offsetDays}`]),
            dayOfWeek: inWindow ? slotIndex + 1 : 1,
            orderIndex: 100 + m.offsetDays,
            blockType: targetQuestions > 0 ? 'question_practice' : 'revision',
            taskTypeId: targetQuestions > 0 ? 'question_practice' : 'revision',
            measurementMode: targetQuestions > 0 ? 'numeric' : 'boolean',
            weight: 1.0,
            title: `${baseTitle} — ${m.weekLabel}`,
            levelId: src.levelId,
            subjectId: src.subjectId,
            subjectTitle: src.subjectTitle,
            topicId: src.topicId,
            topicTitle: src.topicTitle,
            subtopicIds: [...src.subtopicIds],
            bookId: m.book.id,
            bookTitle: m.book.title,
            resourceId: src.resourceId,
            resourceTitle: src.resourceTitle,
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
            lockedByCoach: src.lockedByCoach,
            coachNote: mergedCoachNote,
            studentReflection: null,
            createdByUid: actorUid,
            carriedFromWeekStartIso: null,
            carriedFromBlockId: null,
            spacedRepetitionEnabled: false,
            spacedRepetitionSourceBlockId: src.id,
            spacedRepetitionOffsetDays: m.offsetDays,
            awaitingResultSinceIso: null,
            linkedExamResultId: null,
          },
          actorUid,
          100 + m.offsetDays
        );
        if (inWindow) sameWeekBlocks.push(reviewBlock);
        else futureDayBuckets.set(targetDateIso, [...(futureDayBuckets.get(targetDateIso) ?? []), reviewBlock]);
      }
      continue;
    }

    // Varsayılan: 1-3-7-14-30 günlük aralıklı tekrar
    const reviewMinutes = Math.max(15, Math.min(45, Math.round(src.plannedMinutes * 0.4)));
    for (const offset of SERVER_DAILY_SR_OFFSETS) {
      const targetDateIso = addDaysIsoServer(sourceDateIso, offset);
      const slotIndex = diffDaysIsoServer(weekStartIso, targetDateIso);
      const inWindow = slotIndex >= 0 && slotIndex < 7;
      const reviewBlock = sanitizeServerProgramBlock(
        {
          id: buildDeterministicServerId('blk_sr', [src.id, `d${offset}`]),
          dayOfWeek: inWindow ? slotIndex + 1 : 1,
          orderIndex: 100 + offset,
          blockType: 'revision',
          taskTypeId: 'revision',
          measurementMode: 'boolean',
          weight: 1.0,
          title: `${baseTitle} — ${offset}. Gün Tekrarı`,
          levelId: src.levelId,
          subjectId: src.subjectId,
          subjectTitle: src.subjectTitle,
          topicId: src.topicId,
          topicTitle: src.topicTitle,
          subtopicIds: [...src.subtopicIds],
          bookId: src.bookId,
          bookTitle: src.bookTitle,
          resourceId: src.resourceId,
          resourceTitle: src.resourceTitle,
          startTime: null,
          endTime: null,
          plannedMinutes: reviewMinutes,
          actualMinutes: 0,
          targetQuestions: 0,
          completedQuestions: 0,
          correctCount: null,
          wrongCount: null,
          blankCount: null,
          status: 'planned',
          origin: 'coach',
          lockedByCoach: src.lockedByCoach,
          coachNote: src.coachNote,
          studentReflection: null,
          createdByUid: actorUid,
          carriedFromWeekStartIso: null,
          carriedFromBlockId: null,
          spacedRepetitionEnabled: false,
          spacedRepetitionSourceBlockId: src.id,
          spacedRepetitionOffsetDays: offset,
          awaitingResultSinceIso: null,
          linkedExamResultId: null,
        },
        actorUid,
        100 + offset
      );
      if (inWindow) sameWeekBlocks.push(reviewBlock);
      else futureDayBuckets.set(targetDateIso, [...(futureDayBuckets.get(targetDateIso) ?? []), reviewBlock]);
    }
  }

  return { sameWeekBlocks, futureDayBuckets };
}

export function mergeIdempotentServerSrBlocks(
  existing: readonly ServerWeeklyProgramBlock[],
  candidates: readonly ServerWeeklyProgramBlock[]
): { merged: ServerWeeklyProgramBlock[]; createdCount: number } {
  const result = [...existing];
  let createdCount = 0;
  for (const cand of candidates) {
    if (result.length >= MAX_BLOCKS_PER_WEEK) break;
    const dup = result.some(
      (b) =>
        b.id === cand.id ||
        (b.spacedRepetitionSourceBlockId !== null &&
          b.spacedRepetitionSourceBlockId === cand.spacedRepetitionSourceBlockId &&
          b.spacedRepetitionOffsetDays === cand.spacedRepetitionOffsetDays)
    );
    if (!dup) {
      result.push(cand);
      createdCount += 1;
    }
  }
  return { merged: sortServerProgramBlocks(result), createdCount };
}

