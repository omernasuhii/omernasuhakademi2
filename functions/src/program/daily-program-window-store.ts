// FILE: functions/src/program/daily-program-window-store.ts
import type { DocumentData, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { db, FieldValue } from '../infra/firebase-admin.js';
import {
  addDaysIsoServer, cleanTextField, computeServerProgramContentHash, isPlainRecord,
  sanitizeServerProgramBlock, sortServerProgramBlocks, stripUndefinedDeepServer,
  type ServerProgramDayOfWeek, type ServerWeeklyProgramBlock,
} from './weekly-program-server-helpers.js';

/** Şema kilidi: yalnızca `daily_programs` (`{studentId}_{YYYY-MM-DD}`) kullanılır. */
export const DAILY_PROGRAMS_COLLECTION = 'daily_programs' as const;
export const PROGRAM_WINDOW_DAYS = 7 as const;
const MAX_TASKS_PER_DAY = 100;
const MAX_PARTICIPANTS = 20;
const COACH_NOTE_ROLE = 'coach' as const;

export interface WindowDayRef { dateIso: string; slot: ServerProgramDayOfWeek; ref: DocumentReference; }
export interface WindowDayState extends WindowDayRef { exists: boolean; data: DocumentData | undefined; }

export interface WindowState {
  studentUid: string;
  startIso: string;
  days: WindowDayState[];
  exists: boolean;
  hasDraft: boolean;
  isPublished: boolean;
  mainBlocks: ServerWeeklyProgramBlock[];
  draftBlocks: ServerWeeklyProgramBlock[];
  goalNote: string | null;
  draftGoalNote: string | null;
  mainContentHash: string;
  draftContentHash: string;
}

export type WindowWriteTarget = 'main' | 'draft' | 'publish';

export interface WindowWriteParams {
  target: WindowWriteTarget;
  blocks: readonly ServerWeeklyProgramBlock[];
  /** `undefined` = mevcut notu koru, `null` = temizle. */
  goalNote?: string | null;
  actorUid: string;
  participantProviderIds: readonly string[];
  participantOrgIds: readonly string[];
}

export const buildDailyProgramDocId = (studentUid: string, dateIso: string): string => `${studentUid.trim()}_${dateIso}`;

export function getWindowDayRefs(studentUid: string, startIso: string): WindowDayRef[] {
  const out: WindowDayRef[] = [];
  for (let i = 0; i < PROGRAM_WINDOW_DAYS; i += 1) {
    const dateIso = addDaysIsoServer(startIso, i);
    out.push({ dateIso, slot: (i + 1) as ServerProgramDayOfWeek, ref: db.collection(DAILY_PROGRAMS_COLLECTION).doc(buildDailyProgramDocId(studentUid, dateIso)) });
  }
  return out;
}

function parseTaskList(raw: unknown, slot: ServerProgramDayOfWeek, actorUid: string): ServerWeeklyProgramBlock[] {
  if (!Array.isArray(raw)) return [];
  const out: ServerWeeklyProgramBlock[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    try { out.push({ ...sanitizeServerProgramBlock(raw[i], actorUid, i), dayOfWeek: slot }); } catch { /* bozuk eski satır atlanır */ }
  }
  return out;
}

const WEEKLY_GOAL_NOTE_ROLE = 'coach_weekly_goal' as const;

function readNoteFromDay(data: DocumentData | undefined, field: 'note' | 'draftNote'): string | null {
  const notes = data?.providerNotes;
  if (!isPlainRecord(notes)) return null;
  // Önce haftalık hedef notu için ayrılmış anahtarı oku (1. gün koç notu ile çakışmayı önler)
  for (const [key, entry] of Object.entries(notes)) {
    if ((key.startsWith('weekly_goal_') || (isPlainRecord(entry) && entry.role === WEEKLY_GOAL_NOTE_ROLE)) && isPlainRecord(entry)) {
      const v = cleanTextField(entry[field], 600);
      if (v) return v;
    }
  }
  // Geriye dönük uyumluluk: eski kayıtlarda role === 'coach' altında saklanan notu yedek olarak oku
  for (const entry of Object.values(notes)) {
    if (isPlainRecord(entry) && entry.role === COACH_NOTE_ROLE) {
      const v = cleanTextField(entry[field], 600);
      if (v) return v;
    }
  }
  return null;
}

/** Transaction içinde 7 günlük pencereyi okur; ana + taslak blokları pencere-slotlarına çözer. */
export async function txReadWindow(tx: Transaction, studentUid: string, startIso: string, actorUid: string): Promise<WindowState> {
  const refs = getWindowDayRefs(studentUid, startIso);
  const snaps = await Promise.all(refs.map((r) => tx.get(r.ref)));
  return buildWindowState(studentUid, startIso, actorUid, refs.map((r, i) => ({ ...r, exists: snaps[i].exists, data: snaps[i].exists ? snaps[i].data() : undefined })));
}

/** Transaction dışı salt-okunur pencere okuması (kopyalama kaynağı vb.). */
export async function readWindow(studentUid: string, startIso: string, actorUid: string): Promise<WindowState> {
  const refs = getWindowDayRefs(studentUid, startIso);
  const snaps = await Promise.all(refs.map((r) => r.ref.get()));
  return buildWindowState(studentUid, startIso, actorUid, refs.map((r, i) => ({ ...r, exists: snaps[i].exists, data: snaps[i].exists ? snaps[i].data() : undefined })));
}

function buildWindowState(studentUid: string, startIso: string, actorUid: string, days: WindowDayState[]): WindowState {
  const mainBlocks: ServerWeeklyProgramBlock[] = [];
  const draftBlocks: ServerWeeklyProgramBlock[] = [];
  let hasDraft = false;
  let isPublished = false;
  for (const day of days) {
    mainBlocks.push(...parseTaskList(day.data?.tasks, day.slot, actorUid));
    if (day.data?.hasDraft === true) { hasDraft = true; draftBlocks.push(...parseTaskList(day.data?.draftTasks, day.slot, actorUid)); }
    if (day.data?.isPublished === true) isPublished = true;
  }
  const sortedMain = sortServerProgramBlocks(mainBlocks);
  const sortedDraft = sortServerProgramBlocks(draftBlocks);
  return {
    studentUid, startIso, days, exists: days.some((d) => d.exists), hasDraft, isPublished,
    mainBlocks: sortedMain, draftBlocks: sortedDraft,
    goalNote: readNoteFromDay(days[0]?.data, 'note'), draftGoalNote: readNoteFromDay(days[0]?.data, 'draftNote'),
    mainContentHash: computeServerProgramContentHash(startIso, sortedMain),
    draftContentHash: computeServerProgramContentHash(startIso, sortedDraft),
  };
}

function toStoredTask(block: ServerWeeklyProgramBlock, dateIso: string): Record<string, unknown> {
  return stripUndefinedDeepServer({ ...block, dateIso }) as Record<string, unknown>;
}

/** Pencereyi 7 günlük dokümana böler; yalnızca şemadaki alanları yazar. */
export function txWriteWindow(tx: Transaction, state: WindowState, p: WindowWriteParams): void {
  const providerIds = Array.from(new Set(p.participantProviderIds.filter((v) => v.length > 0))).slice(0, MAX_PARTICIPANTS);
  const orgIds = Array.from(new Set(p.participantOrgIds.filter((v) => v.length > 0))).slice(0, MAX_PARTICIPANTS);
  for (const day of state.days) {
    const dayBlocks = p.blocks.filter((b) => b.dayOfWeek === day.slot);
    if (dayBlocks.length > MAX_TASKS_PER_DAY) throw new Error('MAX_TASKS_PER_DAY_EXCEEDED');
    const isAnchor = day.slot === 1;
    if (!day.exists && dayBlocks.length === 0 && !isAnchor) continue;
    const stored = dayBlocks.map((b) => toStoredTask(b, day.dateIso));
    const existingProviders = Array.isArray(day.data?.participantProviderIds) ? (day.data?.participantProviderIds as string[]) : [];
    const existingOrgs = Array.isArray(day.data?.participantOrgIds) ? (day.data?.participantOrgIds as string[]) : [];
    const base: Record<string, unknown> = {
      id: day.ref.id, studentId: state.studentUid, programDate: day.dateIso,
      participantProviderIds: Array.from(new Set([...existingProviders, ...providerIds])).slice(0, MAX_PARTICIPANTS),
      participantOrgIds: Array.from(new Set([...existingOrgs, ...orgIds])).slice(0, MAX_PARTICIPANTS),
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (!day.exists) Object.assign(base, { studentNote: null, tasks: [], draftTasks: [], hasDraft: false, isPublished: false, publishedAt: null, providerNotes: {} });
    if (p.target === 'main') base.tasks = stored;
    if (p.target === 'draft') { base.draftTasks = stored; base.hasDraft = true; }
    if (p.target === 'publish') { base.tasks = stored; base.draftTasks = []; base.hasDraft = false; base.isPublished = true; base.publishedAt = FieldValue.serverTimestamp(); }
    if (isAnchor && p.goalNote !== undefined) {
      const field = p.target === 'draft' ? 'draftNote' : 'note';
      const goalKey = `weekly_goal_${p.actorUid}`;
      base.providerNotes = { [goalKey]: { role: WEEKLY_GOAL_NOTE_ROLE, [field]: p.goalNote } };
    }
    tx.set(day.ref, stripUndefinedDeepServer(base), { merge: true });
  }
}

/** Tek bir günün ana görev listesini (aralıklı tekrar vb.) transaction içinde okur. */
export async function txReadDayTasks(tx: Transaction, studentUid: string, dateIso: string, actorUid: string): Promise<{ ref: DocumentReference; exists: boolean; data: DocumentData | undefined; blocks: ServerWeeklyProgramBlock[] }> {
  const ref = db.collection(DAILY_PROGRAMS_COLLECTION).doc(buildDailyProgramDocId(studentUid, dateIso));
  const snap = await tx.get(ref);
  const data = snap.exists ? snap.data() : undefined;
  return { ref, exists: snap.exists, data, blocks: parseTaskList(data?.tasks, 1, actorUid) };
}

export function txWriteDayTasks(
  tx: Transaction, day: { ref: DocumentReference; exists: boolean }, studentUid: string, dateIso: string,
  blocks: readonly ServerWeeklyProgramBlock[], providerIds: readonly string[], orgIds: readonly string[]
): void {
  const base: Record<string, unknown> = {
    id: day.ref.id, studentId: studentUid, programDate: dateIso,
    participantProviderIds: Array.from(new Set(providerIds)).slice(0, MAX_PARTICIPANTS),
    participantOrgIds: Array.from(new Set(orgIds)).slice(0, MAX_PARTICIPANTS),
    tasks: blocks.map((b) => toStoredTask(b, dateIso)), updatedAt: FieldValue.serverTimestamp(),
  };
  if (!day.exists) Object.assign(base, { studentNote: null, draftTasks: [], hasDraft: false, isPublished: true, publishedAt: FieldValue.serverTimestamp(), providerNotes: {} });
  tx.set(day.ref, stripUndefinedDeepServer(base), { merge: true });
}
