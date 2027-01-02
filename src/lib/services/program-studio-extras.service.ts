// FILE: src/lib/services/program-studio-extras.service.ts
import { doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import { errorService } from '@/lib/services/error.service';
import { callAiDistributeTaskPool } from '@/lib/services/functions-client.service';
import { computeBookStatsFromMaps } from '@/lib/services/student-books.service';
import {
  WEEKLY_PROGRAM_COLLECTIONS,
  type LiveWeeklyProgramBlock,
  type StudentActiveBookOption,
} from '@/lib/services/weekly-program.service';
import { PROVIDER_ROLES } from '@/lib/types/constants';
import { addDaysToIsoDate, stripUndefinedDeep } from '@/lib/utils/firestore-safe';
import { buildDailyProgramId } from '@/lib/utils/ids';
import type { DynamicDailyRoutineItem } from '@/lib/utils/program-routines';
import {
  buildMilestoneRepetitionSchedule,
  isVirtualBookId,
} from '@/lib/utils/program-spaced-repetition';
import type { ProgramDayOfWeek } from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';

export interface PersistentTaskPoolItem {
  key: string;
  routineId?: string;
  title: string;
  blockType: ProgramBlockType;
  taskTypeId: string;
  levelId: string | null;
  subjectId: string | null;
  subjectTitle: string | null;
  topicId: string | null;
  topicTitle: string | null;
  subtopicIds: string[];
  bookId: string | null;
  bookTitle: string | null;
  resourceId: string | null;
  resourceTitle: string | null;
  suggestedMinutes: number | null;
  suggestedQuestions: number | null;
  splitMode: 'auto' | 'manual';
  splitDays: number;
  videoId?: string | null;
  videoUrl?: string | null;
  channelTitle?: string | null;
}

export interface CoachAiPromptPreset {
  id: string;
  label: string;
  instruction: string;
}

export interface AiPoolDistributionAssignment {
  itemId: string;
  dayOfWeek: ProgramDayOfWeek;
  partIndex: number;
  totalParts: number;
  plannedMinutes: number;
  targetQuestions: number;
  note: string | null;
}

export interface AiPoolDistributionResponse {
  strategySummary: string;
  assignments: AiPoolDistributionAssignment[];
  modelUsed: string;
}

const DEFAULT_COACH_AI_PRESETS: readonly CoachAiPromptPreset[] = [
  {
    id: 'preset_balanced',
    label: 'Dengeli Hafta',
    instruction: 'Sayısal ve sözel dersleri aynı güne dengeli dağıt, ağır konuları hafta başına al.',
  },
  {
    id: 'preset_weekend_exam',
    label: 'Hafta Sonu Deneme Odaklı',
    instruction: 'Denemeleri Cuma veya Cumartesi günlerine yerleştir, Pazar gününü daha hafif ve tekrar odaklı bırak.',
  },
  {
    id: 'preset_school_light',
    label: 'Okul/Kurs Günleri Hafif',
    instruction: 'Hafta içi günleri dengeli ve yormayacak biçimde tut, yoğun soru çözüm bloklarını hafta sonuna kaydır.',
  },
];

function taskPoolStorageKey(coachUid: string, studentUid: string): string {
  return `focuson_task_pool_v2:${coachUid}:${studentUid}`;
}

function promptPresetsStorageKey(coachUid: string): string {
  return `focuson_coach_ai_presets_v1:${coachUid}`;
}

export function readPersistedTaskPool(coachUid: string | null, studentUid: string | null): PersistentTaskPoolItem[] {
  if (typeof window === 'undefined' || !coachUid || !studentUid) return [];
  try {
    const raw = window.localStorage.getItem(taskPoolStorageKey(coachUid, studentUid));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
      .map((item) => ({
        key: String(item.key ?? ''),
        routineId: typeof item.routineId === 'string' ? item.routineId : undefined,
        title: String(item.title ?? ''),
        blockType: (typeof item.blockType === 'string' ? item.blockType : 'study') as ProgramBlockType,
        taskTypeId: String(item.taskTypeId ?? 'study'),
        levelId: typeof item.levelId === 'string' ? item.levelId : null,
        subjectId: typeof item.subjectId === 'string' ? item.subjectId : null,
        subjectTitle: typeof item.subjectTitle === 'string' ? item.subjectTitle : null,
        topicId: typeof item.topicId === 'string' ? item.topicId : null,
        topicTitle: typeof item.topicTitle === 'string' ? item.topicTitle : null,
        subtopicIds: Array.isArray(item.subtopicIds) ? item.subtopicIds.map(String) : [],
        bookId: typeof item.bookId === 'string' ? item.bookId : null,
        bookTitle: typeof item.bookTitle === 'string' ? item.bookTitle : null,
        resourceId: typeof item.resourceId === 'string' ? item.resourceId : null,
        resourceTitle: typeof item.resourceTitle === 'string' ? item.resourceTitle : null,
        suggestedMinutes: typeof item.suggestedMinutes === 'number' ? item.suggestedMinutes : null,
        suggestedQuestions: typeof item.suggestedQuestions === 'number' ? item.suggestedQuestions : null,
        splitMode: (item.splitMode === 'manual' ? 'manual' : 'auto') as 'auto' | 'manual',
        splitDays: Math.min(7, Math.max(1, Math.trunc(Number(item.splitDays) || 1))),
      }))
      .filter((item) => item.key.length > 0 && item.title.length > 0);
  } catch {
    return [];
  }
}

export function writePersistedTaskPool(
  coachUid: string | null,
  studentUid: string | null,
  items: readonly PersistentTaskPoolItem[]
): void {
  if (typeof window === 'undefined' || !coachUid || !studentUid) return;
  try {
    window.localStorage.setItem(taskPoolStorageKey(coachUid, studentUid), JSON.stringify(items));
  } catch {
    // Storage quota full — ignore silently without breaking workflow
  }
}

export function readCoachAiPromptPresets(coachUid: string | null): CoachAiPromptPreset[] {
  if (typeof window === 'undefined' || !coachUid) return [...DEFAULT_COACH_AI_PRESETS];
  try {
    const raw = window.localStorage.getItem(promptPresetsStorageKey(coachUid));
    if (!raw) return [...DEFAULT_COACH_AI_PRESETS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return [...DEFAULT_COACH_AI_PRESETS];
    const clean = parsed
      .filter((p): p is Record<string, unknown> => p !== null && typeof p === 'object')
      .map((p) => ({
        id: String(p.id ?? ''),
        label: String(p.label ?? '').trim(),
        instruction: String(p.instruction ?? '').trim(),
      }))
      .filter((p) => p.id && p.label && p.instruction);
    return clean.length > 0 ? clean : [...DEFAULT_COACH_AI_PRESETS];
  } catch {
    return [...DEFAULT_COACH_AI_PRESETS];
  }
}

export function writeCoachAiPromptPresets(coachUid: string | null, presets: readonly CoachAiPromptPreset[]): void {
  if (typeof window === 'undefined' || !coachUid) return;
  try {
    window.localStorage.setItem(promptPresetsStorageKey(coachUid), JSON.stringify(presets));
  } catch {
    // Ignore storage error
  }
}

/**
 * Kilitli `users.studentProfile.routines` JSONB alanından öğrencinin dinamik günlük rutinlerini okur.
 */
export async function loadStudentProfileDailyRoutines(studentUid: string): Promise<{
  gradeId: string | null;
  branchCode: string | null;
  dailyRoutines: DynamicDailyRoutineItem[] | null;
}> {
  try {
    const snap = await getDoc(doc(db, 'users', studentUid));
    if (!snap.exists()) return { gradeId: null, branchCode: null, dailyRoutines: null };
    const data = snap.data() as Record<string, unknown>;
    const sp = (data.studentProfile ?? {}) as Record<string, unknown>;
    const routines = (sp.routines ?? {}) as Record<string, unknown>;
    const rawList = Array.isArray(routines.dailyRoutines) ? routines.dailyRoutines : null;
    const parsedList = rawList
      ? rawList
          .filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object')
          .map((r, idx) => ({
            id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `rt_${idx + 1}`,
            title: typeof r.title === 'string' ? r.title.trim() : '',
            taskTypeId: typeof r.taskTypeId === 'string' ? r.taskTypeId.trim() : 'question_practice',
            blockType: (typeof r.blockType === 'string' ? r.blockType : 'question_practice') as ProgramBlockType,
            subjectTitle: typeof r.subjectTitle === 'string' && r.subjectTitle.trim() ? r.subjectTitle.trim() : null,
            targetCount: Math.max(0, Math.trunc(Number(r.targetCount) || 0)),
            plannedMinutes: Math.max(5, Math.trunc(Number(r.plannedMinutes) || 25)),
            unit: (r.unit === 'minutes' || r.unit === 'pages' || r.unit === 'videos' ? r.unit : 'questions') as DynamicDailyRoutineItem['unit'],
            enabled: r.enabled !== false,
          }))
          .filter((r) => r.title.length > 0)
      : null;

    return {
      gradeId: typeof sp.gradeId === 'string' ? sp.gradeId : null,
      branchCode: typeof sp.branchCode === 'string' ? sp.branchCode : null,
      dailyRoutines: parsedList && parsedList.length > 0 ? parsedList : null,
    };
  } catch (err) {
    errorService.capture(err, { source: 'client', collection: 'users', docId: studentUid, operation: 'loadStudentProfileDailyRoutines' });
    return { gradeId: null, branchCode: null, dailyRoutines: null };
  }
}

/**
 * Öğrencinin dinamik günlük rutinlerini mevcut `users.studentProfile.routines` içine kaydeder (mevcut uyku/hedef alanlarını korur).
 */
export async function saveStudentProfileDailyRoutines(
  studentUid: string,
  dailyRoutines: readonly DynamicDailyRoutineItem[]
): Promise<boolean> {
  try {
    const ref = doc(db, 'users', studentUid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    const data = snap.data() as Record<string, unknown>;
    const prevProfile = (data.studentProfile ?? {}) as Record<string, unknown>;
    const prevRoutines = (prevProfile.routines ?? {}) as Record<string, unknown>;
    await updateDoc(ref, {
      studentProfile: stripUndefinedDeep({
        ...prevProfile,
        routines: {
          ...prevRoutines,
          dailyRoutines: dailyRoutines.map((r) => ({ ...r })),
        },
      }),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    errorService.capture(err, { source: 'client', collection: 'users', docId: studentUid, operation: 'saveStudentProfileDailyRoutines' });
    return false;
  }
}

/**
 * Kilitli `daily_programs/{studentId}_{YYYY-MM-DD}.providerNotes` alanına gün bazlı koç taslak/yayın notlarını yazar.
 * Yalnızca değişen günleri günceller (gereksiz yazma yapmaz).
 */
export async function savePerDayCoachNotes(params: {
  studentUid: string;
  coachUid: string;
  orgId: string | null;
  weekStartIso: string;
  mode: 'draft' | 'publish';
  notesByDay: Partial<Record<ProgramDayOfWeek, string>>;
  previousNotesByDay: Partial<Record<ProgramDayOfWeek, string>>;
}): Promise<number> {
  let updatedCount = 0;
  const now = Timestamp.now();

  for (let slot = 1; slot <= 7; slot += 1) {
    const dow = slot as ProgramDayOfWeek;
    const nextVal = (params.notesByDay[dow] ?? '').trim();
    const prevVal = (params.previousNotesByDay[dow] ?? '').trim();
    if (params.mode === 'draft' && nextVal === prevVal) continue;
    if (params.mode === 'publish' && nextVal === '' && prevVal === '') continue;

    const dateIso = addDaysToIsoDate(params.weekStartIso, dow - 1);
    const docId = buildDailyProgramId(params.studentUid, dateIso);
    const ref = doc(db, WEEKLY_PROGRAM_COLLECTIONS.programs, docId);

    try {
      const snap = await getDoc(ref);
      const existing = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      const prevProviderNotes =
        existing && existing.providerNotes && typeof existing.providerNotes === 'object'
          ? { ...(existing.providerNotes as Record<string, Record<string, unknown>>) }
          : {};
      const prevCoachEntry = prevProviderNotes[params.coachUid] ?? { role: PROVIDER_ROLES.COACH };

      prevProviderNotes[params.coachUid] =
        params.mode === 'publish'
          ? {
              ...prevCoachEntry,
              role: PROVIDER_ROLES.COACH,
              note: nextVal,
              draftNote: nextVal,
            }
          : {
              ...prevCoachEntry,
              role: PROVIDER_ROLES.COACH,
              draftNote: nextVal,
            };

      if (!existing) {
        await setDoc(ref, {
          studentId: params.studentUid,
          programDate: dateIso,
          participantProviderIds: [params.coachUid],
          participantOrgIds: params.orgId ? [params.orgId] : [],
          providerNotes: prevProviderNotes,
          studentNote: null,
          tasks: [],
          draftTasks: [],
          hasDraft: params.mode === 'draft',
          isPublished: params.mode === 'publish',
          publishedAt: params.mode === 'publish' ? now : null,
          updatedAt: now,
        });
      } else {
        await updateDoc(ref, {
          providerNotes: prevProviderNotes,
          updatedAt: now,
        });
      }
      updatedCount += 1;
    } catch (err) {
      errorService.capture(err, {
        source: 'client',
        collection: WEEKLY_PROGRAM_COLLECTIONS.programs,
        docId,
        operation: 'savePerDayCoachNotes',
      });
    }
  }
  return updatedCount;
}

/**
 * Kilitli `daily_programs/{studentId}_{YYYY-MM-DD}.studentNote` alanına öğrencinin gün bazlı notunu kaydeder.
 */
export async function savePerDayStudentNote(params: {
  studentUid: string;
  orgId: string | null;
  dateIso: string;
  note: string;
}): Promise<boolean> {
  const docId = buildDailyProgramId(params.studentUid, params.dateIso);
  const ref = doc(db, WEEKLY_PROGRAM_COLLECTIONS.programs, docId);
  const cleanNote = params.note.trim() || null;
  const now = Timestamp.now();

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        studentId: params.studentUid,
        programDate: params.dateIso,
        participantProviderIds: [],
        participantOrgIds: params.orgId ? [params.orgId] : [],
        providerNotes: {},
        studentNote: cleanNote,
        tasks: [],
        draftTasks: [],
        hasDraft: false,
        isPublished: true,
        publishedAt: now,
        updatedAt: now,
      });
    } else {
      await updateDoc(ref, {
        studentNote: cleanNote,
        updatedAt: now,
      });
    }
    return true;
  } catch (err) {
    errorService.capture(err, {
      source: 'client',
      collection: WEEKLY_PROGRAM_COLLECTIONS.programs,
      docId,
      operation: 'savePerDayStudentNote',
    });
    return false;
  }
}

/**
 * Yayınlanan program bloklarındaki gerçek kitap konularını öğrencinin `student_books` kayıtlarına otomatik işler.
 * Sanal kitaplar (`virtual_book_*`) fiziksel kitap takibine yazılmaz.
 */
export async function syncPublishedBlocksToStudentBooks(params: {
  studentUid: string;
  blocks: readonly LiveWeeklyProgramBlock[];
}): Promise<number> {
  const groupedByBook = new Map<string, { topicIds: Set<string>; questionsByTopic: Map<string, number> }>();

  for (const blk of params.blocks) {
    if (!blk.bookId || isVirtualBookId(blk.bookId) || !blk.topicId) continue;
    const isCompleted = blk.status === 'completed';
    const solvedDelta = isCompleted
      ? Math.max(Math.trunc(blk.completedQuestions || 0), Math.trunc(blk.targetQuestions || 0))
      : Math.trunc(blk.completedQuestions || 0);
    if (!isCompleted && solvedDelta <= 0) continue;

    const entry = groupedByBook.get(blk.bookId) ?? {
      topicIds: new Set<string>(),
      questionsByTopic: new Map<string, number>(),
    };
    if (isCompleted) {
      entry.topicIds.add(blk.topicId);
    }
    if (solvedDelta > 0) {
      entry.questionsByTopic.set(
        blk.topicId,
        (entry.questionsByTopic.get(blk.topicId) ?? 0) + solvedDelta
      );
    }
    groupedByBook.set(blk.bookId, entry);
  }

  let syncedBookCount = 0;
  for (const [bookId, delta] of groupedByBook.entries()) {
    try {
      const bookRef = doc(db, WEEKLY_PROGRAM_COLLECTIONS.studentBooks, bookId);
      const snap = await getDoc(bookRef);
      if (!snap.exists()) continue;
      const data = snap.data() as Record<string, unknown>;
      if (data.studentId && data.studentId !== params.studentUid) continue;

      const existingCompleted = Array.isArray(data.completedTopicIds)
        ? data.completedTopicIds.map(String)
        : [];
      const mergedCompleted = Array.from(new Set([...existingCompleted, ...delta.topicIds]));
      const existingSolved: Record<string, number> =
        data.solvedCountsByTopic && typeof data.solvedCountsByTopic === 'object'
          ? { ...(data.solvedCountsByTopic as Record<string, number>) }
          : {};

      for (const [topicId, qCount] of delta.questionsByTopic.entries()) {
        existingSolved[topicId] = Math.max(existingSolved[topicId] ?? 0, qCount);
      }

      const stats = computeBookStatsFromMaps({
        solvedCountsByTopic: existingSolved,
        completedTopicIds: mergedCompleted,
      });

      await updateDoc(bookRef, {
        completedTopicIds: mergedCompleted,
        solvedCountsByTopic: existingSolved,
        completionPercentage: stats.completionPercentage,
        updatedAt: Timestamp.now(),
      });
      syncedBookCount += 1;
    } catch (err) {
      errorService.capture(err, {
        source: 'client',
        collection: WEEKLY_PROGRAM_COLLECTIONS.studentBooks,
        docId: bookId,
        operation: 'syncPublishedBlocksToStudentBooks',
      });
    }
  }

  return syncedBookCount;
}

/**
 * 3 kademeli (4. Hafta -> 12. Hafta) tekrar bloklarını gelecek tarihli `daily_programs` dokümanlarına idempotent yazar.
 */
export async function applyMilestoneRepetitionsOnPublish(params: {
  studentUid: string;
  coachUid: string;
  orgId: string | null;
  weekStartIso: string;
  blocks: readonly LiveWeeklyProgramBlock[];
  studentActiveBooks: readonly StudentActiveBookOption[];
  startingRepeatLevel?: 'level1' | 'level2' | 'level3';
  allowVirtualBooks?: boolean;
}): Promise<number> {
  const sourceBlocks = params.blocks.filter(
    (b) => b.spacedRepetitionEnabled && b.blockType !== 'break' && !b.spacedRepetitionSourceBlockId
  );
  if (sourceBlocks.length === 0) return 0;

  let createdCount = 0;
  const now = Timestamp.now();

  for (const src of sourceBlocks) {
    const subjectBooks = params.studentActiveBooks
      .filter((bk) => !src.subjectId || bk.subjectId === src.subjectId)
      .map((bk) => ({ id: bk.id, title: bk.title }));

    const schedule = buildMilestoneRepetitionSchedule({
      sourceWeekStartIso: params.weekStartIso,
      sourceBlock: src,
      actorUid: params.coachUid,
      studentBooksForSubject: subjectBooks,
      lockGeneratedBlocks: src.lockedByCoach,
      startingRepeatLevel: src.repetitionStartStep ?? params.startingRepeatLevel,
      allowVirtualBooks: typeof src.allowVirtualBooks === 'boolean' ? src.allowVirtualBooks : params.allowVirtualBooks,
    });

    for (const item of schedule.items) {
      const docId = buildDailyProgramId(params.studentUid, item.targetDateIso);
      const ref = doc(db, WEEKLY_PROGRAM_COLLECTIONS.programs, docId);
      try {
        const snap = await getDoc(ref);
        const existing = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
        const existingTasks = Array.isArray(existing?.tasks)
          ? (existing.tasks as Array<Record<string, unknown>>)
          : [];
        const existingDrafts = Array.isArray(existing?.draftTasks)
          ? (existing.draftTasks as Array<Record<string, unknown>>)
          : [];

        const alreadyPresent = [...existingTasks, ...existingDrafts].some(
          (t) =>
            t.id === item.block.id ||
            (t.spacedRepetitionSourceBlockId === src.id &&
              t.spacedRepetitionOffsetDays === item.offsetDays)
        );
        if (alreadyPresent) continue;

        const blockPayload = stripUndefinedDeep(item.block);
        if (!existing) {
          await setDoc(ref, {
            studentId: params.studentUid,
            programDate: item.targetDateIso,
            participantProviderIds: [params.coachUid],
            participantOrgIds: params.orgId ? [params.orgId] : [],
            providerNotes: {},
            studentNote: null,
            tasks: [blockPayload],
            draftTasks: [blockPayload],
            hasDraft: false,
            isPublished: true,
            publishedAt: now,
            updatedAt: now,
          });
        } else {
          await updateDoc(ref, {
            tasks: [...existingTasks, blockPayload],
            draftTasks: existing.hasDraft ? [...existingDrafts, blockPayload] : [...existingTasks, blockPayload],
            updatedAt: now,
          });
        }
        createdCount += 1;
      } catch (err) {
        errorService.capture(err, {
          source: 'client',
          collection: WEEKLY_PROGRAM_COLLECTIONS.programs,
          docId,
          operation: 'applyMilestoneRepetitionsOnPublish',
        });
      }
    }
  }
  return createdCount;
}

/**
 * Sunucu tarafı `aiDistributeTaskPool` Firebase Cloud Function uç noktasını çağırır.
 */
export async function requestAiTaskPoolDistribution(params: {
  studentLabel: string;
  selectedDays: readonly ProgramDayOfWeek[];
  dayLabels: Record<number, string>;
  existingDayLoadMinutes: Record<number, number>;
  idealTasksPerDay: number;
  preserveVideoOrder: boolean;
  prioritizeMockExams: boolean;
  prioritizeWeakSubjects?: boolean;
  subjectMultipliers?: Record<string, number>;
  coachInstruction: string;
  items: readonly PersistentTaskPoolItem[];
  defaultMinutes: number;
  defaultQuestions: number;
}): Promise<AiPoolDistributionResponse> {
  if (!auth.currentUser) {
    throw new Error('Yapay zekâ dağıtımı için aktif oturum gereklidir.');
  }

  const data = await callAiDistributeTaskPool({
    studentLabel: params.studentLabel,
    selectedDays: params.selectedDays,
    dayLabels: params.dayLabels,
    existingDayLoadMinutes: params.existingDayLoadMinutes,
    idealTasksPerDay: params.idealTasksPerDay,
    preserveVideoOrder: params.preserveVideoOrder,
    prioritizeMockExams: params.prioritizeMockExams,
    prioritizeWeakSubjects: params.prioritizeWeakSubjects,
    subjectMultipliers: params.subjectMultipliers,
    coachInstruction: params.coachInstruction,
    items: params.items.map((it) => ({
      id: it.key,
      title: it.title,
      taskTypeId: it.taskTypeId,
      subjectTitle: it.subjectTitle ?? 'Genel',
      plannedMinutes: it.suggestedMinutes ?? params.defaultMinutes,
      targetQuestions: it.suggestedQuestions ?? params.defaultQuestions,
      splitMode: it.splitMode,
      splitDays: it.splitDays,
      isVideo: it.blockType === 'video_lesson' || it.taskTypeId === 'video_lesson',
      isExam: it.blockType === 'mock_exam' || it.taskTypeId === 'mock_exam',
    })),
  });

  return {
    strategySummary: data.strategySummary || '',
    assignments: Array.isArray(data.assignments)
      ? (data.assignments as AiPoolDistributionAssignment[])
      : [],
    modelUsed: data.modelUsed || 'gemini-helium',
  };
}
