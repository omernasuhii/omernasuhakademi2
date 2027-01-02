// FILE: src/components/program/task-library/task-library-drag.ts
import type { PersistentTaskPoolItem } from '@/lib/services/program-studio-extras.service';
import {
  DEFAULT_PROGRAM_TASK_TYPES,
  type DynamicProgramTaskTypeConfig,
  type RepetitionStartStep,
} from '@/lib/utils/program-calculations';
import {
  resolvePrimaryRepetitionCoachNote,
} from '@/lib/utils/program-spaced-repetition';
import type { ProgramDayOfWeek } from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';
import type { ProgramBlockEditorDraftValue } from '../ProgramBlockEditorModal';

export const TASK_LIBRARY_DRAG_MIME = 'application/x-focuson-library-item';

export interface TaskLibraryRepetitionConfig {
  enabled: boolean;
  startingRepeatLevel: RepetitionStartStep;
  allowVirtualBooks: boolean;
}

export interface DraggableLibraryTaskPayload {
  key: string;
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
  videoId?: string | null;
  videoUrl?: string | null;
  channelTitle?: string | null;
  plannedMinutes: number;
  targetQuestions: number;
}

export function serializeLibraryDragPayload(payload: DraggableLibraryTaskPayload): string {
  return JSON.stringify(payload);
}

export function parseLibraryDragPayload(raw: string | null | undefined): DraggableLibraryTaskPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DraggableLibraryTaskPayload>;
    if (!parsed || typeof parsed.title !== 'string' || !parsed.title.trim()) return null;
    if (typeof parsed.blockType !== 'string') return null;
    return {
      key: typeof parsed.key === 'string' && parsed.key ? parsed.key : `lib:${Date.now()}`,
      title: parsed.title.trim(),
      blockType: parsed.blockType as ProgramBlockType,
      taskTypeId: typeof parsed.taskTypeId === 'string' ? parsed.taskTypeId : parsed.blockType,
      levelId: typeof parsed.levelId === 'string' ? parsed.levelId : null,
      subjectId: typeof parsed.subjectId === 'string' ? parsed.subjectId : null,
      subjectTitle: typeof parsed.subjectTitle === 'string' ? parsed.subjectTitle : null,
      topicId: typeof parsed.topicId === 'string' ? parsed.topicId : null,
      topicTitle: typeof parsed.topicTitle === 'string' ? parsed.topicTitle : null,
      subtopicIds: Array.isArray(parsed.subtopicIds) ? parsed.subtopicIds.map(String) : [],
      bookId: typeof parsed.bookId === 'string' ? parsed.bookId : null,
      bookTitle: typeof parsed.bookTitle === 'string' ? parsed.bookTitle : null,
      resourceId: typeof parsed.resourceId === 'string' ? parsed.resourceId : null,
      resourceTitle: typeof parsed.resourceTitle === 'string' ? parsed.resourceTitle : null,
      videoId: typeof parsed.videoId === 'string' ? parsed.videoId : null,
      videoUrl: typeof parsed.videoUrl === 'string' ? parsed.videoUrl : null,
      channelTitle: typeof parsed.channelTitle === 'string' ? parsed.channelTitle : null,
      plannedMinutes:
        typeof parsed.plannedMinutes === 'number' && Number.isFinite(parsed.plannedMinutes)
          ? Math.min(360, Math.max(5, Math.trunc(parsed.plannedMinutes)))
          : 45,
      targetQuestions:
        typeof parsed.targetQuestions === 'number' && Number.isFinite(parsed.targetQuestions)
          ? Math.min(500, Math.max(0, Math.trunc(parsed.targetQuestions)))
          : 0,
    };
  } catch {
    return null;
  }
}

export function buildDraftFromLibraryPayload(params: {
  payload: DraggableLibraryTaskPayload;
  targetDayOfWeek: ProgramDayOfWeek;
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
  repetitionConfig: TaskLibraryRepetitionConfig;
  canLockBlocks: boolean;
}): ProgramBlockEditorDraftValue {
  const { payload, targetDayOfWeek, availableTaskTypes, repetitionConfig, canLockBlocks } = params;
  const cfg =
    availableTaskTypes.find((c) => c.id === payload.taskTypeId) ??
    DEFAULT_PROGRAM_TASK_TYPES[payload.blockType] ??
    DEFAULT_PROGRAM_TASK_TYPES.study;

  const isBreak = payload.blockType === 'break';
  const isExam = payload.blockType === 'mock_exam' || cfg.requiresExamResultOnComplete;
  const isVideo = payload.blockType === 'video_lesson';
  const applyRep =
    canLockBlocks &&
    repetitionConfig.enabled &&
    !isBreak &&
    !isExam &&
    !isVideo;

  const primaryCoachNote = applyRep
    ? resolvePrimaryRepetitionCoachNote(repetitionConfig.startingRepeatLevel)
    : null;

  return {
    dayOfWeek: targetDayOfWeek,
    blockType: payload.blockType,
    taskTypeId: cfg.id,
    measurementMode: cfg.measurementMode,
    weight: isBreak ? 0 : cfg.defaultWeight,
    requiresExamResultOnComplete: !isBreak && (isExam || cfg.requiresExamResultOnComplete),
    title: payload.title,
    levelId: payload.levelId,
    subjectId: payload.subjectId,
    subjectTitle: payload.subjectTitle,
    topicId: payload.topicId,
    topicTitle: payload.topicTitle,
    subtopicIds: [...payload.subtopicIds],
    bookId: payload.bookId,
    bookTitle: payload.bookTitle,
    resourceId: payload.resourceId,
    resourceTitle: payload.resourceTitle,
    videoId: payload.videoId ?? null,
    videoUrl: payload.videoUrl ?? null,
    channelTitle: payload.channelTitle ?? null,
    startTime: null,
    endTime: null,
    plannedMinutes: Math.min(360, Math.max(5, Math.trunc(payload.plannedMinutes))),
    targetQuestions:
      isBreak || (cfg.measurementMode === 'boolean' && !isExam)
        ? 0
        : Math.min(500, Math.max(0, Math.trunc(payload.targetQuestions))),
    lockedByCoach: canLockBlocks,
    spacedRepetitionEnabled: applyRep,
    repetitionModel: applyRep ? 'milestone_4w_12w' : null,
    repetitionStartStep: applyRep ? repetitionConfig.startingRepeatLevel : null,
    allowVirtualBooks: applyRep ? repetitionConfig.allowVirtualBooks : undefined,
    coachNote: primaryCoachNote,
  };
}

export function buildPoolItemFromLibraryPayload(
  payload: DraggableLibraryTaskPayload
): PersistentTaskPoolItem {
  return {
    key: payload.key,
    title: payload.title,
    blockType: payload.blockType,
    taskTypeId: payload.taskTypeId,
    levelId: payload.levelId,
    subjectId: payload.subjectId,
    subjectTitle: payload.subjectTitle,
    topicId: payload.topicId,
    topicTitle: payload.topicTitle,
    subtopicIds: [...payload.subtopicIds],
    bookId: payload.bookId,
    bookTitle: payload.bookTitle,
    resourceId: payload.resourceId,
    resourceTitle: payload.resourceTitle,
    videoId: payload.videoId ?? null,
    videoUrl: payload.videoUrl ?? null,
    channelTitle: payload.channelTitle ?? null,
    suggestedMinutes: payload.plannedMinutes,
    suggestedQuestions: payload.targetQuestions,
    splitMode: 'auto',
    splitDays: 1,
  };
}
