// FILE: src/lib/services/daily-program.service.ts
import { Timestamp } from 'firebase/firestore';
import { firestoreService } from '@/lib/services/firestore.service';
import { auditService } from '@/lib/services/audit.service';
import { errorService } from '@/lib/services/error.service';
import { buildDailyProgramId } from '@/lib/utils/ids';
import { PROVIDER_ROLES, TTL_DAYS } from '@/lib/types/constants';
import type {
  DailyProgramDoc,
  DailyProgramTask,
  ProviderDayNote,
} from '@/lib/types/domains/academic';

export interface SaveCoachDraftDayInput {
  studentId: string;
  coachId: string;
  orgId: string | null;
  dateKey: string;
  draftTasks: DailyProgramTask[];
  coachDraftNote?: string;
}

export interface PublishWeekProgramInput {
  studentId: string;
  coachId: string;
  orgId: string | null;
  weekDateKeys: readonly string[];
  coachDisplayName?: string | null;
}

export interface CopyPreviousWeekToDraftInput {
  studentId: string;
  coachId: string;
  orgId: string | null;
  sourceWeekDateKeys: readonly string[];
  targetWeekDateKeys: readonly string[];
}

export interface AddStudentSelfTaskInput {
  studentId: string;
  orgId: string | null;
  dateKey: string;
  task: {
    id?: string;
    type: string;
    metricType?: string;
    taskTypeCode?: string;
    inputMode?: 'numeric' | 'boolean';
    unitLabel?: string;
    subjectId?: string | null;
    topicId?: string | null;
    resourceId?: string | null;
    targetCount: number;
  };
}

export interface ToggleStudentTaskDoneInput {
  studentId: string;
  dateKey: string;
  taskId: string;
  isDone: boolean;
  completedCount?: number;
}

export function formatIsoDateKey(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMondayOfWeek(referenceDate: Date | string): string {
  const d =
    typeof referenceDate === 'string'
      ? new Date(`${referenceDate}T12:00:00`)
      : new Date(referenceDate.getTime());
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return formatIsoDateKey(d);
}

export function getWeekDateKeys(mondayDateKey: string): string[] {
  const base = new Date(`${mondayDateKey}T12:00:00`);
  const keys: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const cur = new Date(base.getTime());
    cur.setDate(base.getDate() + i);
    keys.push(formatIsoDateKey(cur));
  }
  return keys;
}

export function shiftWeekMonday(
  mondayDateKey: string,
  deltaWeeks: number
): string {
  const base = new Date(`${mondayDateKey}T12:00:00`);
  base.setDate(base.getDate() + deltaWeeks * 7);
  return formatIsoDateKey(base);
}

export function computeDayProgressSummary(
  tasks: readonly DailyProgramTask[]
): {
  totalCount: number;
  doneCount: number;
  completionPct: number;
  totalTargetCount: number;
  totalCompletedCount: number;
} {
  const totalCount = tasks.length;
  let doneCount = 0;
  let totalTargetCount = 0;
  let totalCompletedCount = 0;
  for (const t of tasks) {
    if (t.isDone) doneCount += 1;
    totalTargetCount += Math.max(0, t.targetCount || 0);
    totalCompletedCount += Math.max(0, t.completedCount || 0);
  }
  const completionPct =
    totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  return {
    totalCount,
    doneCount,
    completionPct,
    totalTargetCount,
    totalCompletedCount,
  };
}

export function extractCoachNoteFromProgram(
  doc: DailyProgramDoc | null,
  preferDraft = false
): string {
  if (!doc || !doc.providerNotes) return '';
  const entries = Object.values(doc.providerNotes);
  const first = entries[0];
  if (!first) return '';
  if (preferDraft) {
    return first.draftNote ?? first.note ?? '';
  }
  return first.note ?? '';
}

function mergePublishedAndDraftTasks(
  existingTasks: readonly DailyProgramTask[],
  draftTasks: readonly DailyProgramTask[]
): DailyProgramTask[] {
  const existingById = new Map<string, DailyProgramTask>();
  for (const t of existingTasks) {
    existingById.set(t.id, t);
  }
  const mergedDrafts: DailyProgramTask[] = draftTasks.map((draft) => {
    const prev = existingById.get(draft.id);
    return {
      ...draft,
      isDone: prev ? prev.isDone : Boolean(draft.isDone),
      completedCount: prev ? prev.completedCount : (draft.completedCount ?? 0),
    };
  });
  const draftIds = new Set(mergedDrafts.map((t) => t.id));
  const studentSelfTasks = existingTasks.filter(
    (t) => t.assignedByRole === 'student' && !draftIds.has(t.id)
  );
  return [...mergedDrafts, ...studentSelfTasks];
}

export async function getWeekDailyPrograms(
  studentId: string,
  weekDateKeys: readonly string[]
): Promise<Record<string, DailyProgramDoc | null>> {
  const results = await Promise.all(
    weekDateKeys.map(async (dateKey) => {
      const programId = buildDailyProgramId(studentId, dateKey);
      const docSnap = await firestoreService
        .getById('daily_programs', programId)
        .catch(() => null);
      return [dateKey, docSnap] as const;
    })
  );
  const map: Record<string, DailyProgramDoc | null> = {};
  for (const [dateKey, prog] of results) {
    map[dateKey] = prog;
  }
  return map;
}

export async function saveCoachDraftDay(
  input: SaveCoachDraftDayInput
): Promise<DailyProgramDoc> {
  const programId = buildDailyProgramId(input.studentId, input.dateKey);
  const existing = await firestoreService
    .getById('daily_programs', programId)
    .catch(() => null);
  const now = Timestamp.now();

  const prevNotes: Record<string, ProviderDayNote> = {
    ...(existing?.providerNotes ?? {}),
  };
  const currentCoachNote = prevNotes[input.coachId] ?? {
    role: PROVIDER_ROLES.COACH,
  };
  if (input.coachDraftNote !== undefined) {
    prevNotes[input.coachId] = {
      ...currentCoachNote,
      role: PROVIDER_ROLES.COACH,
      draftNote: input.coachDraftNote,
    };
  }

  const participantProviderIds = Array.from(
    new Set([...(existing?.participantProviderIds ?? []), input.coachId])
  );
  const participantOrgIds = input.orgId
    ? Array.from(new Set([...(existing?.participantOrgIds ?? []), input.orgId]))
    : (existing?.participantOrgIds ?? []);

  if (!existing) {
    await firestoreService.setWithId('daily_programs', programId, {
      studentId: input.studentId,
      programDate: input.dateKey,
      participantProviderIds,
      participantOrgIds,
      providerNotes: prevNotes,
      studentNote: null,
      tasks: [],
      draftTasks: input.draftTasks,
      hasDraft: true,
      isPublished: false,
      publishedAt: null,
      updatedAt: now,
    });
  } else {
    await firestoreService.update('daily_programs', programId, {
      participantProviderIds,
      participantOrgIds,
      providerNotes: prevNotes,
      draftTasks: input.draftTasks,
      hasDraft: true,
      updatedAt: now,
    });
  }

  const saved = await firestoreService.getById('daily_programs', programId);
  if (!saved) throw new Error('Taslak program kaydedilemedi.');
  return saved;
}

export async function publishWeekProgram(
  input: PublishWeekProgramInput
): Promise<Record<string, DailyProgramDoc>> {
  const now = Timestamp.now();
  const publishedByDate: Record<string, DailyProgramDoc> = {};
  let totalPublishedTasks = 0;

  for (const dateKey of input.weekDateKeys) {
    const programId = buildDailyProgramId(input.studentId, dateKey);
    const existing = await firestoreService
      .getById('daily_programs', programId)
      .catch(() => null);
    const draftTasks = existing?.hasDraft
      ? existing.draftTasks
      : (existing?.draftTasks?.length ? existing.draftTasks : (existing?.tasks ?? []));
    const mergedTasks = mergePublishedAndDraftTasks(
      existing?.tasks ?? [],
      draftTasks
    );
    totalPublishedTasks += mergedTasks.length;

    const nextNotes: Record<string, ProviderDayNote> = {
      ...(existing?.providerNotes ?? {}),
    };
    const coachEntry = nextNotes[input.coachId];
    if (coachEntry) {
      nextNotes[input.coachId] = {
        role: coachEntry.role || PROVIDER_ROLES.COACH,
        note:
          coachEntry.draftNote !== undefined
            ? coachEntry.draftNote
            : coachEntry.note,
        draftNote: coachEntry.draftNote,
      };
    }

    const participantProviderIds = Array.from(
      new Set([...(existing?.participantProviderIds ?? []), input.coachId])
    );
    const participantOrgIds = input.orgId
      ? Array.from(new Set([...(existing?.participantOrgIds ?? []), input.orgId]))
      : (existing?.participantOrgIds ?? []);

    if (!existing) {
      await firestoreService.setWithId('daily_programs', programId, {
        studentId: input.studentId,
        programDate: dateKey,
        participantProviderIds,
        participantOrgIds,
        providerNotes: nextNotes,
        studentNote: null,
        tasks: mergedTasks,
        draftTasks: mergedTasks,
        hasDraft: false,
        isPublished: true,
        publishedAt: now,
        updatedAt: now,
      });
    } else {
      await firestoreService.update('daily_programs', programId, {
        participantProviderIds,
        participantOrgIds,
        providerNotes: nextNotes,
        tasks: mergedTasks,
        draftTasks: mergedTasks,
        hasDraft: false,
        isPublished: true,
        publishedAt: now,
        updatedAt: now,
      });
    }
    const saved = await firestoreService.getById('daily_programs', programId);
    if (saved) publishedByDate[dateKey] = saved;
  }

  try {
    const expiresAt = Timestamp.fromMillis(
      Date.now() + TTL_DAYS.notifications * 86_400_000
    );
    await firestoreService.create('notifications', {
      userId: input.studentId,
      orgId: input.orgId,
      notifType: 'daily_program_published',
      title: 'Haftalık Programın Yayınlandı',
      message: `${input.coachDisplayName ? `${input.coachDisplayName} tarafından ` : ''}${input.weekDateKeys[0]} haftası çalışma programın (${totalPublishedTasks} görev) yayınlandı.`,
      actionLink: '/ogrenci/kocluk',
      isRead: false,
      createdAt: now,
      expiresAt,
    });
  } catch (error) {
    void errorService.capture(error, {
      source: 'client',
      operation: 'publishWeekProgram.notification',
    });
  }

  await auditService.record({
    orgId: input.orgId,
    performedBy: input.coachId,
    actionType: 'update',
    targetCollection: 'daily_programs',
    targetDocId: `${input.studentId}_${input.weekDateKeys[0]}`,
    changesDiff: {
      isPublished: {
        from: false,
        to: true,
        before: false,
        after: totalPublishedTasks,
      },
    },
  });

  return publishedByDate;
}

export async function copyPreviousWeekToDraft(
  input: CopyPreviousWeekToDraftInput
): Promise<Record<string, DailyProgramDoc>> {
  const sourceMap = await getWeekDailyPrograms(
    input.studentId,
    input.sourceWeekDateKeys
  );
  const updatedByDate: Record<string, DailyProgramDoc> = {};

  for (let i = 0; i < input.targetWeekDateKeys.length; i += 1) {
    const sourceKey = input.sourceWeekDateKeys[i];
    const targetKey = input.targetWeekDateKeys[i];
    if (!sourceKey || !targetKey) continue;

    const sourceDoc = sourceMap[sourceKey];
    const sourceList =
      sourceDoc?.draftTasks && sourceDoc.draftTasks.length > 0
        ? sourceDoc.draftTasks
        : (sourceDoc?.tasks ?? []);

    const clonedDrafts: DailyProgramTask[] = sourceList.map((item, idx) => ({
      ...item,
      id: `coach_${targetKey.replace(/-/g, '')}_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
      assignedById: input.coachId,
      assignedByRole: PROVIDER_ROLES.COACH,
      completedCount: 0,
      isDone: false,
    }));

    updatedByDate[targetKey] = await saveCoachDraftDay({
      studentId: input.studentId,
      coachId: input.coachId,
      orgId: input.orgId,
      dateKey: targetKey,
      draftTasks: clonedDrafts,
      coachDraftNote: extractCoachNoteFromProgram(sourceDoc, true) || undefined,
    });
  }
  return updatedByDate;
}

export async function addStudentSelfTask(
  input: AddStudentSelfTaskInput
): Promise<DailyProgramDoc> {
  const programId = buildDailyProgramId(input.studentId, input.dateKey);
  const existing = await firestoreService
    .getById('daily_programs', programId)
    .catch(() => null);
  const now = Timestamp.now();

  const nextTask: DailyProgramTask = {
    id:
      input.task.id ??
      `self_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    orgId: input.orgId,
    assignedById: input.studentId,
    assignedByRole: 'student',
    type: input.task.type.trim(),
    ...(input.task.metricType ? { metricType: input.task.metricType } : {}),
    ...(input.task.taskTypeCode ? { taskTypeCode: input.task.taskTypeCode } : {}),
    ...(input.task.inputMode ? { inputMode: input.task.inputMode } : {}),
    ...(input.task.unitLabel ? { unitLabel: input.task.unitLabel } : {}),
    subjectId: input.task.subjectId ?? null,
    topicId: input.task.topicId ?? null,
    resourceId: input.task.resourceId ?? null,
    targetCount:
      input.task.inputMode === 'boolean'
        ? 1
        : Math.max(1, Math.round(input.task.targetCount || 1)),
    completedCount: 0,
    isDone: false,
  };

  if (!existing) {
    await firestoreService.setWithId('daily_programs', programId, {
      studentId: input.studentId,
      programDate: input.dateKey,
      participantProviderIds: [],
      participantOrgIds: input.orgId ? [input.orgId] : [],
      providerNotes: {},
      studentNote: null,
      tasks: [nextTask],
      draftTasks: [],
      hasDraft: false,
      isPublished: true,
      publishedAt: now,
      updatedAt: now,
    });
  } else {
    await firestoreService.update('daily_programs', programId, {
      tasks: [...existing.tasks, nextTask],
      updatedAt: now,
    });
  }

  const saved = await firestoreService.getById('daily_programs', programId);
  if (!saved) throw new Error('Öğrenci görevi kaydedilemedi.');
  return saved;
}

export async function toggleStudentTaskDone(
  input: ToggleStudentTaskDoneInput
): Promise<DailyProgramDoc> {
  const programId = buildDailyProgramId(input.studentId, input.dateKey);
  const existing = await firestoreService.getById('daily_programs', programId);
  if (!existing) throw new Error('Seçili güne ait program kaydı bulunamadı.');

  const updatedTasks = existing.tasks.map((item) => {
    if (item.id !== input.taskId) return item;
    const nextCompleted =
      input.completedCount !== undefined
        ? Math.max(0, input.completedCount)
        : input.isDone
          ? item.targetCount
          : 0;
    return {
      ...item,
      isDone: input.isDone,
      completedCount: nextCompleted,
    };
  });

  await firestoreService.update('daily_programs', programId, {
    tasks: updatedTasks,
    updatedAt: Timestamp.now(),
  });
  const saved = await firestoreService.getById('daily_programs', programId);
  if (!saved) throw new Error('Görev durumu güncellenemedi.');
  return saved;
}

export async function updateStudentDayNote(params: {
  studentId: string;
  orgId: string | null;
  dateKey: string;
  studentNote: string | null;
}): Promise<DailyProgramDoc> {
  const programId = buildDailyProgramId(params.studentId, params.dateKey);
  const existing = await firestoreService
    .getById('daily_programs', programId)
    .catch(() => null);
  const now = Timestamp.now();

  if (!existing) {
    await firestoreService.setWithId('daily_programs', programId, {
      studentId: params.studentId,
      programDate: params.dateKey,
      participantProviderIds: [],
      participantOrgIds: params.orgId ? [params.orgId] : [],
      providerNotes: {},
      studentNote: params.studentNote,
      tasks: [],
      draftTasks: [],
      hasDraft: false,
      isPublished: true,
      publishedAt: now,
      updatedAt: now,
    });
  } else {
    await firestoreService.update('daily_programs', programId, {
      studentNote: params.studentNote,
      updatedAt: now,
    });
  }
  const saved = await firestoreService.getById('daily_programs', programId);
  if (!saved) throw new Error('Öğrenci günlük notu kaydedilemedi.');
  return saved;
}
