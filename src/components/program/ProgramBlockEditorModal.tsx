// FILE: src/components/program/ProgramBlockEditorModal.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  BookPlus,
  Clock,
  Info,
  Lock,
  Repeat,
  X,
} from 'lucide-react';
import { GoogleDriveAttachButton } from '@/components/google/GoogleDriveAttachButton';
import {
  filterSubjectsForStudentTrack,
  getDynamicCurriculumLevels,
  getDynamicCurriculumSubjects,
  getDynamicCurriculumTopics,
} from '@/lib/services/dynamic-catalog.service';
import type { LiveWeeklyProgramBlock, StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { slugifyTurkishKey } from '@/lib/utils/catalog-key-utils';
import { addDaysToIsoDate } from '@/lib/utils/firestore-safe';
import type {
  NormalizedCurriculumLevel,
  NormalizedCurriculumSubject,
  NormalizedCurriculumTopic,
} from '@/lib/utils/legacy-curriculum-normalizer';
import {
  DEFAULT_PROGRAM_TASK_TYPES,
  type DynamicProgramTaskTypeConfig,
  type TaskMeasurementMode,
} from '@/lib/utils/program-calculations';
import {
  buildVirtualBookOption,
  MILESTONE_REPETITION_OFFSETS_DAYS,
  SPACED_REPETITION_OFFSETS_DAYS,
  type SpacedRepetitionModel,
} from '@/lib/utils/program-spaced-repetition';
import {
  detectDayTimeConflicts,
  getDayOfWeekFromIsoDate,
  isValidIsoDateString,
  parseClockTimeToMinutes,
  PROGRAM_DAYS_OF_WEEK,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type {
  ProgramBlockType,
  WeeklyProgramBlock,
  WeeklyProgramPermissionSet,
} from '@/lib/utils/weekly-program-engine';
import type { ResourceType } from '@/lib/types/constants';
import {
  BOOK_RESOURCE_TYPE_LABELS,
  mapTaskTypeToPreferredResourceType,
  resolveBookTopicQuestionState,
  SELECTABLE_BOOK_RESOURCE_TYPES,
} from '@/lib/utils/book-question-consensus';
import { BookTopicQuestionPanel } from './guided/BookTopicQuestionPanel';
import { InlineQuickBookAdd } from './guided/InlineQuickBookAdd';
import {
  YoutubeChannelPlaylistPicker,
  type SelectedYoutubeVideoPayload,
} from './guided/YoutubeChannelPlaylistPicker';

export interface ProgramBlockEditorDraftValue {
  dayOfWeek: ProgramDayOfWeek;
  blockType: ProgramBlockType;
  title: string;
  taskTypeId: string | null;
  measurementMode: TaskMeasurementMode;
  weight: number;
  requiresExamResultOnComplete: boolean;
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
  startTime: string | null;
  endTime: string | null;
  plannedMinutes: number;
  targetQuestions: number;
  lockedByCoach: boolean;
  spacedRepetitionEnabled: boolean;
  repetitionModel?: 'daily_1_3_7_14_30' | 'milestone_4w_12w' | null;
  repetitionStartStep?: 'level1' | 'level2' | 'level3' | null;
  allowVirtualBooks?: boolean;
  coachNote: string | null;
  isExtra?: boolean;
  videoId?: string | null;
  videoUrl?: string | null;
  channelTitle?: string | null;
  splitIndex?: number | null;
  totalSplits?: number | null;
}

export interface ProgramBlockEditorModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialDayOfWeek: ProgramDayOfWeek;
  editingBlock: LiveWeeklyProgramBlock | WeeklyProgramBlock | null;
  existingWeekBlocks: readonly (LiveWeeklyProgramBlock | WeeklyProgramBlock)[];
  permissions: WeeklyProgramPermissionSet;
  actorRoleId: string | null | undefined;
  actorUid?: string | null;
  studentUid?: string | null;
  orgId?: string | null;
  studentTrackId?: string | null;
  studentGradeLabel?: string | null;
  weekStartIso?: string | null;
  availableTaskTypes?: readonly DynamicProgramTaskTypeConfig[];
  studentActiveBooks?: readonly StudentActiveBookOption[];
  repetitionModel?: SpacedRepetitionModel;
  onBookAdded?: (book: StudentActiveBookOption) => void;
  onClose: () => void;
  onSubmit: (value: ProgramBlockEditorDraftValue) => void;
  onSubmitMultiple?: (values: readonly ProgramBlockEditorDraftValue[]) => void;
}

interface EditorFormState {
  dayOfWeek: ProgramDayOfWeek;
  blockType: ProgramBlockType;
  taskTypeId: string;
  measurementMode: TaskMeasurementMode;
  weight: number;
  requiresExamResultOnComplete: boolean;
  title: string;
  isTitleManual: boolean;
  levelId: string;
  subjectId: string;
  subjectTitle: string;
  topicId: string;
  topicTitle: string;
  subtopicIds: string[];
  bookId: string;
  bookTitle: string;
  resourceId: string;
  resourceTitle: string;
  startTime: string;
  endTime: string;
  plannedMinutes: number;
  targetQuestions: number;
  lockedByCoach: boolean;
  spacedRepetitionEnabled: boolean;
  coachNote: string;
}

const VALID_BLOCK_TYPES = new Set<string>([
  'study',
  'question_practice',
  'mock_exam',
  'video_lesson',
  'book_reading',
  'revision',
  'private_lesson',
  'break',
]);
const DEFAULT_TASK_TYPE_LIST = Object.values(DEFAULT_PROGRAM_TASK_TYPES);
const SHORT_DAY_FMT = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const INPUT_CLS =
  'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60';
const LABEL_CLS = 'block text-xs font-medium text-[var(--text-secondary)] mb-1';

function formatShortTrDate(isoDate: string): string {
  const parts = isoDate.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  return SHORT_DAY_FMT.format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0)));
}

function mapTaskTypeToBlockType(taskTypeId: string): ProgramBlockType {
  return VALID_BLOCK_TYPES.has(taskTypeId) ? (taskTypeId as ProgramBlockType) : 'study';
}

function defaultTargetsForBlockType(cfg: DynamicProgramTaskTypeConfig): {
  minutes: number;
  questions: number;
} {
  if (cfg.id === 'mock_exam' || cfg.requiresExamResultOnComplete) return { minutes: 135, questions: 0 };
  if (cfg.id === 'question_practice' || cfg.numericUnit === 'questions') return { minutes: 45, questions: 30 };
  if (cfg.id === 'video_lesson') return { minutes: 40, questions: 0 };
  if (cfg.id === 'revision' || cfg.id === 'book_reading') return { minutes: 30, questions: 0 };
  if (cfg.id === 'break') return { minutes: 15, questions: 0 };
  return { minutes: 45, questions: 0 };
}

function matchDefaultLevelId(
  levels: readonly NormalizedCurriculumLevel[],
  gradeLabel?: string | null
): string {
  if (levels.length === 0) return '';
  if (gradeLabel?.trim()) {
    const slug = slugifyTurkishKey(gradeLabel);
    const exact = levels.find(
      (l) =>
        slugifyTurkishKey(l.code) === slug ||
        slugifyTurkishKey(l.title).includes(slug) ||
        slug.includes(slugifyTurkishKey(l.code))
    );
    if (exact) return exact.id;
  }
  return levels[0]?.id ?? '';
}

function buildInitialForm(
  mode: 'create' | 'edit',
  editingBlock: LiveWeeklyProgramBlock | WeeklyProgramBlock | null,
  initialDayOfWeek: ProgramDayOfWeek,
  isTutorLocked: boolean,
  permissions: WeeklyProgramPermissionSet,
  taskTypes: readonly DynamicProgramTaskTypeConfig[]
): EditorFormState {
  const src = mode === 'edit' ? (editingBlock as Partial<LiveWeeklyProgramBlock> | null) : null;
  const resolvedBlockType: ProgramBlockType = isTutorLocked
    ? 'private_lesson'
    : (src?.blockType ?? 'question_practice');
  const resolvedTaskTypeId = isTutorLocked
    ? 'private_lesson'
    : (src?.taskTypeId?.trim() || resolvedBlockType);
  const matchedCfg =
    taskTypes.find((cfg) => cfg.id === resolvedTaskTypeId) ??
    DEFAULT_PROGRAM_TASK_TYPES[resolvedBlockType] ??
    DEFAULT_PROGRAM_TASK_TYPES.study;
  const def = defaultTargetsForBlockType(matchedCfg);

  return {
    dayOfWeek: src?.dayOfWeek ?? initialDayOfWeek,
    blockType: resolvedBlockType,
    taskTypeId: matchedCfg.id,
    measurementMode: src?.measurementMode ?? matchedCfg.measurementMode,
    weight: typeof src?.weight === 'number' && Number.isFinite(src.weight) ? src.weight : matchedCfg.defaultWeight,
    requiresExamResultOnComplete: Boolean(
      src?.requiresExamResultOnComplete ?? matchedCfg.requiresExamResultOnComplete
    ),
    title: src?.title ?? '',
    isTitleManual: Boolean(src?.title),
    levelId: src?.levelId ?? '',
    subjectId: src?.subjectId ?? '',
    subjectTitle: src?.subjectTitle ?? '',
    topicId: src?.topicId ?? '',
    topicTitle: src?.topicTitle ?? '',
    subtopicIds: src?.subtopicIds ? [...src.subtopicIds] : [],
    bookId: src?.bookId ?? '',
    bookTitle: src?.bookTitle ?? '',
    resourceId: src?.resourceId ?? '',
    resourceTitle: src?.resourceTitle ?? '',
    startTime: src?.startTime ?? '',
    endTime: src?.endTime ?? '',
    plannedMinutes: src?.plannedMinutes ?? def.minutes,
    targetQuestions: src?.targetQuestions ?? def.questions,
    lockedByCoach: permissions.canLockBlocks ? Boolean(src?.lockedByCoach ?? true) : false,
    spacedRepetitionEnabled: permissions.canLockBlocks ? Boolean(src?.spacedRepetitionEnabled) : false,
    coachNote: permissions.canWriteCoachNotes ? (src?.coachNote ?? '') : '',
  };
}

export const ProgramBlockEditorModal: React.FC<ProgramBlockEditorModalProps> = ({
  isOpen,
  mode,
  initialDayOfWeek,
  editingBlock,
  existingWeekBlocks,
  permissions,
  actorUid,
  studentUid,
  orgId,
  studentTrackId,
  studentGradeLabel,
  weekStartIso,
  availableTaskTypes,
  studentActiveBooks,
  repetitionModel = 'daily_1_3_7_14_30',
  onBookAdded,
  onClose,
  onSubmit,
  onSubmitMultiple,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const isTutorLocked = permissions.canManageOwnPrivateLessonsOnly && !permissions.canManagePlan;
  const taskTypeList = useMemo(
    () => (availableTaskTypes && availableTaskTypes.length > 0 ? availableTaskTypes : DEFAULT_TASK_TYPE_LIST),
    [availableTaskTypes]
  );

  const [form, setForm] = useState<EditorFormState>(() =>
    buildInitialForm(mode, editingBlock, initialDayOfWeek, isTutorLocked, permissions, taskTypeList)
  );
  const [levels, setLevels] = useState<NormalizedCurriculumLevel[]>([]);
  const [subjects, setSubjects] = useState<NormalizedCurriculumSubject[]>([]);
  const [topics, setTopics] = useState<NormalizedCurriculumTopic[]>([]);
  const [catalogError, setCatalogError] = useState(false);

  const [localBooks, setLocalBooks] = useState<StudentActiveBookOption[]>([]);
  const [isQuickBookOpen, setIsQuickBookOpen] = useState(false);
  const [resourceTypeFilter, setResourceTypeFilter] = useState<ResourceType | 'all'>('all');
  const [selectedYoutubeVideos, setSelectedYoutubeVideos] = useState<SelectedYoutubeVideoPayload[]>([]);

  const patchForm = (partial: Partial<EditorFormState>) =>
    setForm((prev) => ({ ...prev, ...partial }));

  useEffect(() => {
    if (!isOpen) return;
    const init = buildInitialForm(
      mode,
      editingBlock,
      initialDayOfWeek,
      isTutorLocked,
      permissions,
      taskTypeList
    );
    setForm(init);
    setCatalogError(false);
    setIsQuickBookOpen(false);
    setResourceTypeFilter('all');
    setSelectedYoutubeVideos([]);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, mode, editingBlock, initialDayOfWeek, isTutorLocked, permissions, taskTypeList, onClose]);

  useEffect(() => {
    if (!isOpen || form.blockType === 'break') return;
    let cancelled = false;
    getDynamicCurriculumLevels()
      .then((list) => {
        if (cancelled) return;
        setLevels(list);
        setCatalogError(false);
        if (mode === 'create') {
          setForm((prev) =>
            prev.levelId
              ? prev
              : { ...prev, levelId: matchDefaultLevelId(list, studentGradeLabel) }
          );
        }
      })
      .catch(() => {
        if (!cancelled) setCatalogError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, form.blockType, mode, studentGradeLabel]);

  useEffect(() => {
    if (!isOpen || form.blockType === 'break' || !form.levelId) {
      setSubjects([]);
      return;
    }
    let cancelled = false;
    getDynamicCurriculumSubjects(form.levelId)
      .then((list) => {
        if (cancelled) return;
        if (studentTrackId) {
          const trackIds = new Set(
            filterSubjectsForStudentTrack(list, { trackId: studentTrackId }).map((s) => s.id)
          );
          setSubjects(
            [...list].sort((a, b) => Number(trackIds.has(b.id)) - Number(trackIds.has(a.id)))
          );
        } else {
          setSubjects(list);
        }
      })
      .catch(() => {
        if (!cancelled) setCatalogError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, form.blockType, form.levelId, studentTrackId]);

  useEffect(() => {
    if (!isOpen || form.blockType === 'break' || !form.subjectId) {
      setTopics([]);
      return;
    }
    let cancelled = false;
    getDynamicCurriculumTopics(form.subjectId, { levelId: form.levelId || null })
      .then((topicList) => {
        if (!cancelled) setTopics(topicList);
      })
      .catch(() => {
        if (!cancelled) setCatalogError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, form.blockType, form.levelId, form.subjectId]);

  const selectedLevel = useMemo(
    () => levels.find((l) => l.id === form.levelId) ?? null,
    [levels, form.levelId]
  );
  const selectedTopic = useMemo(
    () => topics.find((item) => item.id === form.topicId) ?? null,
    [topics, form.topicId]
  );

  const mergedStudentBooks = useMemo(() => {
    const map = new Map<string, StudentActiveBookOption>();
    for (const bk of studentActiveBooks ?? []) map.set(bk.id, bk);
    for (const bk of localBooks) map.set(bk.id, bk);
    const list = Array.from(map.values());
    if (!form.subjectId) return list;
    return list.sort(
      (a, b) => Number(b.subjectId === form.subjectId) - Number(a.subjectId === form.subjectId)
    );
  }, [studentActiveBooks, localBooks, form.subjectId]);

  const filteredStudentBooks = useMemo(() => {
    if (resourceTypeFilter === 'all') return mergedStudentBooks;
    const typed = mergedStudentBooks.filter(
      (b) => (b.resourceType ?? 'question_bank') === resourceTypeFilter
    );
    return typed;
  }, [mergedStudentBooks, resourceTypeFilter]);

  const selectedBook = useMemo(
    () => mergedStudentBooks.find((b) => b.id === form.bookId) ?? null,
    [mergedStudentBooks, form.bookId]
  );

  const subjectMatchedBookCount = useMemo(() => {
    if (!form.subjectId) return filteredStudentBooks.length;
    return filteredStudentBooks.filter(
      (b) =>
        b.subjectId === form.subjectId ||
        (form.subjectTitle &&
          b.subjectTitle &&
          slugifyTurkishKey(b.subjectTitle) === slugifyTurkishKey(form.subjectTitle))
    ).length;
  }, [filteredStudentBooks, form.subjectId, form.subjectTitle]);

  const virtualBookOptions = useMemo(
    () => [
      buildVirtualBookOption(2, form.subjectId || null, form.subjectTitle || null),
      buildVirtualBookOption(3, form.subjectId || null, form.subjectTitle || null),
    ],
    [form.subjectId, form.subjectTitle]
  );

  const spacedRepDates = useMemo(() => {
    if (!form.spacedRepetitionEnabled || !weekStartIso || !isValidIsoDateString(weekStartIso)) {
      return [];
    }
    const baseIso = addDaysToIsoDate(weekStartIso, form.dayOfWeek - 1);
    const offsets =
      repetitionModel === 'milestone_4w_12w'
        ? MILESTONE_REPETITION_OFFSETS_DAYS
        : SPACED_REPETITION_OFFSETS_DAYS;
    return offsets.map((offset) => ({
      offset,
      badge:
        repetitionModel === 'milestone_4w_12w'
          ? offset === 28
            ? '4. Hafta (2. Kitap)'
            : '12. Hafta (3. Kitap)'
          : `+${offset}g`,
      label: formatShortTrDate(addDaysToIsoDate(baseIso, offset)),
    }));
  }, [form.spacedRepetitionEnabled, weekStartIso, form.dayOfWeek, repetitionModel]);

  const startMin = parseClockTimeToMinutes(form.startTime);
  const endMin = parseClockTimeToMinutes(form.endTime);
  const hasInvalidTimeRange = startMin !== null && endMin !== null && endMin <= startMin;

  useEffect(() => {
    if (startMin !== null && endMin !== null && endMin > startMin) {
      setForm((prev) => ({
        ...prev,
        plannedMinutes: Math.min(720, Math.max(5, endMin - startMin)),
      }));
    }
  }, [startMin, endMin]);

  const candidateConflict = useMemo(() => {
    if (startMin === null || hasInvalidTimeRange) return null;
    const candidateId = '__editor_candidate__';
    const peers = existingWeekBlocks.filter((b) => b.id !== editingBlock?.id);
    const conflicts = detectDayTimeConflicts([
      ...peers.map((b) => ({
        id: b.id,
        dayOfWeek: b.dayOfWeek,
        startTime: b.startTime,
        endTime: b.endTime,
        durationMinutes: b.plannedMinutes,
      })),
      {
        id: candidateId,
        dayOfWeek: form.dayOfWeek,
        startTime: form.startTime,
        endTime: form.endTime || null,
        durationMinutes: form.plannedMinutes,
      },
    ]);
    const match = conflicts.find(
      (c) => c.blockIdA === candidateId || c.blockIdB === candidateId
    );
    if (!match) return null;
    const otherId = match.blockIdA === candidateId ? match.blockIdB : match.blockIdA;
    return {
      otherTitle: peers.find((b) => b.id === otherId)?.title ?? otherId,
      overlapMinutes: match.overlapMinutes,
    };
  }, [
    existingWeekBlocks,
    editingBlock?.id,
    form.dayOfWeek,
    form.startTime,
    form.endTime,
    form.plannedMinutes,
    startMin,
    hasInvalidTimeRange,
  ]);

  const computeSuggestedTitle = (
    nextSubject: string,
    nextTopic: string,
    nextBook: string,
    nextTypeLabel: string,
    curTitle: string,
    isManual: boolean
  ): string => {
    if (isManual) return curTitle;
    if (nextTopic && nextSubject) return `${nextSubject} • ${nextTopic}`;
    if (nextBook && nextSubject) return `${nextSubject} • ${nextBook}`;
    if (nextTopic) return `${nextTopic} — ${nextTypeLabel}`;
    if (nextSubject) return `${nextSubject} — ${nextTypeLabel}`;
    return curTitle;
  };

  if (!isOpen) return null;

  const isBreak = form.blockType === 'break';
  const isYoutubeTask = form.blockType === 'video_lesson';
  const isBookCapableTask =
    form.blockType === 'question_practice' ||
    form.blockType === 'study' ||
    form.blockType === 'revision' ||
    form.blockType === 'book_reading' ||
    form.blockType === 'mock_exam';
  const requiresCascadingLevelSubject =
    mode === 'create' &&
    !isBreak &&
    form.blockType !== 'private_lesson' &&
    form.blockType !== 'book_reading';
  const missingLevelSelection =
    requiresCascadingLevelSubject && levels.length > 0 && !form.levelId;
  const missingSubjectSelection =
    requiresCascadingLevelSubject && !form.subjectId && !form.subjectTitle.trim();
  const preferredBookResourceType = mapTaskTypeToPreferredResourceType(
    form.taskTypeId,
    form.blockType
  );
  const activeTaskTypeCfg =
    taskTypeList.find((c) => c.id === form.taskTypeId) ?? DEFAULT_PROGRAM_TASK_TYPES[form.blockType];
  const hasMultiYoutubeSelected =
    mode === 'create' && isYoutubeTask && selectedYoutubeVideos.length > 1;
  const totalSelectedYoutubeMinutes = selectedYoutubeVideos.reduce(
    (sum, item) => sum + item.video.durationMinutes,
    0
  );

  const canSubmit =
    !hasInvalidTimeRange &&
    !missingLevelSelection &&
    !missingSubjectSelection &&
    (hasMultiYoutubeSelected ||
      (form.title.trim().length > 0 && form.plannedMinutes >= 5 && form.plannedMinutes <= 720));

  const handleTaskTypeChange = (nextId: string) => {
    if (isTutorLocked) return;
    const cfg = taskTypeList.find((c) => c.id === nextId) ?? DEFAULT_PROGRAM_TASK_TYPES.study;
    const nextBlockType = mapTaskTypeToBlockType(cfg.id);
    const def = defaultTargetsForBlockType(cfg);
    const nextPreferred = mapTaskTypeToPreferredResourceType(cfg.id, nextBlockType);
    const hasBooksForPreferred =
      nextPreferred !== 'all' &&
      mergedStudentBooks.some((b) => (b.resourceType ?? 'question_bank') === nextPreferred);
    setResourceTypeFilter(hasBooksForPreferred ? nextPreferred : 'all');
    setSelectedYoutubeVideos([]);
    setIsQuickBookOpen(false);
    patchForm({
      taskTypeId: cfg.id,
      blockType: nextBlockType,
      measurementMode: cfg.measurementMode,
      weight: cfg.defaultWeight,
      requiresExamResultOnComplete: cfg.requiresExamResultOnComplete,
      plannedMinutes: mode === 'create' ? def.minutes : form.plannedMinutes,
      targetQuestions: mode === 'create' ? def.questions : form.targetQuestions,
      bookId: nextBlockType === 'video_lesson' ? '' : form.bookId,
      bookTitle: nextBlockType === 'video_lesson' ? '' : form.bookTitle,
      resourceId: nextBlockType !== 'video_lesson' && !form.resourceId.startsWith('gdrive:') ? '' : form.resourceId,
      resourceTitle: nextBlockType !== 'video_lesson' && !form.resourceId.startsWith('gdrive:') ? '' : form.resourceTitle,
      spacedRepetitionEnabled: nextBlockType === 'break' ? false : form.spacedRepetitionEnabled,
      title: computeSuggestedTitle(
        form.subjectTitle,
        form.topicTitle,
        nextBlockType === 'video_lesson' ? '' : form.bookTitle,
        cfg.labelTr,
        form.title,
        form.isTitleManual
      ),
    });
  };

  const handleYoutubeSelectionChange = (selected: SelectedYoutubeVideoPayload[]) => {
    setSelectedYoutubeVideos(selected);
    if (selected.length === 1) {
      const { entry, video } = selected[0];
      const fullTitle = `${entry.channelName} • ${video.title}`;
      patchForm({
        resourceId: entry.id,
        resourceTitle: `${entry.channelName} — ${entry.title}`,
        plannedMinutes: Math.min(720, Math.max(5, video.durationMinutes)),
        targetQuestions: 0,
        title: form.isTitleManual ? form.title : fullTitle.slice(0, 140),
      });
    } else if (selected.length > 1) {
      const first = selected[0];
      patchForm({
        resourceId: first.entry.id,
        resourceTitle: `${first.entry.channelName} — ${first.entry.title}`,
        plannedMinutes: Math.min(720, Math.max(5, totalSelectedYoutubeMinutes || first.video.durationMinutes)),
        targetQuestions: 0,
        title: form.isTitleManual
          ? form.title
          : `${first.entry.channelName} • ${selected.length} Video (${first.entry.title})`.slice(0, 140),
      });
    }
  };

  const buildBaseDraft = (
    overrides?: Partial<ProgramBlockEditorDraftValue>
  ): ProgramBlockEditorDraftValue => ({
    dayOfWeek: form.dayOfWeek,
    blockType: isTutorLocked ? 'private_lesson' : form.blockType,
    taskTypeId: isTutorLocked ? 'private_lesson' : form.taskTypeId,
    measurementMode: form.measurementMode,
    weight: isBreak ? 0 : form.weight,
    requiresExamResultOnComplete: isBreak ? false : form.requiresExamResultOnComplete,
    title: form.title.trim(),
    levelId: isBreak ? null : form.levelId || null,
    subjectId: isBreak ? null : form.subjectId || null,
    subjectTitle: isBreak ? null : form.subjectTitle.trim() || null,
    topicId: isBreak ? null : form.topicId || null,
    topicTitle: isBreak ? null : form.topicTitle.trim() || null,
    subtopicIds: isBreak ? [] : form.subtopicIds,
    bookId: isBreak ? null : form.bookId || null,
    bookTitle: isBreak ? null : form.bookTitle.trim() || null,
    resourceId: isBreak ? null : form.resourceId || null,
    resourceTitle: isBreak ? null : form.resourceTitle.trim() || null,
    startTime: startMin !== null ? form.startTime : null,
    endTime: startMin !== null && endMin !== null && endMin > startMin ? form.endTime : null,
    plannedMinutes: Math.min(720, Math.max(5, Math.trunc(form.plannedMinutes))),
    targetQuestions: isBreak ? 0 : Math.min(1000, Math.max(0, Math.trunc(form.targetQuestions))),
    lockedByCoach: permissions.canLockBlocks ? form.lockedByCoach : false,
    spacedRepetitionEnabled:
      permissions.canLockBlocks && !isBreak ? form.spacedRepetitionEnabled : false,
    coachNote: permissions.canWriteCoachNotes ? form.coachNote.trim() || null : null,
    videoId: isBreak
      ? null
      : (editingBlock && 'videoId' in editingBlock ? (editingBlock.videoId ?? null) : null),
    videoUrl: isBreak
      ? null
      : (editingBlock && 'videoUrl' in editingBlock ? (editingBlock.videoUrl ?? null) : null),
    channelTitle: isBreak
      ? null
      : (editingBlock && 'channelTitle' in editingBlock ? (editingBlock.channelTitle ?? null) : null),
    ...overrides,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    if (hasMultiYoutubeSelected) {
      const drafts = selectedYoutubeVideos.map(({ entry, video }) =>
        buildBaseDraft({
          title: `${entry.channelName} • ${video.title}`.slice(0, 140),
          resourceId: entry.id,
          resourceTitle: `${entry.channelName} — ${entry.title}`,
          videoId: video.id,
          videoUrl: video.videoUrl,
          channelTitle: entry.channelName,
          plannedMinutes: Math.min(720, Math.max(5, video.durationMinutes)),
          targetQuestions: 0,
          startTime: null,
          endTime: null,
        })
      );
      if (onSubmitMultiple) {
        onSubmitMultiple(drafts);
      } else {
        for (const d of drafts) onSubmit(d);
      }
      return;
    }

    if (mode === 'create' && isYoutubeTask && selectedYoutubeVideos.length === 1) {
      const { entry, video } = selectedYoutubeVideos[0];
      onSubmit(
        buildBaseDraft({
          videoId: video.id,
          videoUrl: video.videoUrl,
          channelTitle: entry.channelName,
        })
      );
      return;
    }

    onSubmit(buildBaseDraft());
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-3 sm:p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5 shrink-0">
          <div className="min-w-0">
            <h2 id={headingId} className="text-base font-semibold text-[var(--text-primary)] truncate">
              {mode === 'edit'
                ? t('weeklyProgram.editor.editTitle')
                : t('weeklyProgram.editor.createTitle')}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Çalışma Türü → Dinamik Seviye → Ders → Barkodlu Kaynak / Video → Konu ve Kalan Soru
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('weeklyProgram.editor.closeAria')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 min-w-0">
          {/* ADIM 1: Gün & Görev Türü */}
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                1. Görev Türü ve Hedef Gün
              </span>
              <select
                aria-label={t('weeklyProgram.editor.dayLabel')}
                value={form.dayOfWeek}
                onChange={(e) => patchForm({ dayOfWeek: Number(e.target.value) as ProgramDayOfWeek })}
                className="h-8 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
              >
                {PROGRAM_DAYS_OF_WEEK.map((slot) => {
                  const slotDateIso =
                    weekStartIso && isValidIsoDateString(weekStartIso)
                      ? addDaysToIsoDate(weekStartIso, slot - 1)
                      : null;
                  const realDow = slotDateIso ? getDayOfWeekFromIsoDate(slotDateIso) : slot;
                  const dayLabel = t(`weeklyProgram.days.${realDow}`);
                  return (
                    <option key={slot} value={slot}>
                      {slotDateIso ? `${dayLabel} (${slotDateIso.slice(5)})` : dayLabel}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('weeklyProgram.editor.taskTypeLabel')}>
              {taskTypeList.map((cfg) => {
                const active = (isTutorLocked ? 'private_lesson' : form.taskTypeId) === cfg.id;
                const disabled = isTutorLocked && cfg.id !== 'private_lesson';
                return (
                  <button
                    key={cfg.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => handleTaskTypeChange(cfg.id)}
                    className={`h-8 rounded-[var(--radius-md)] border px-3 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-40 ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {cfg.labelTr}
                  </button>
                );
              })}
            </div>

            {isTutorLocked && (
              <p className="text-[11px] text-[var(--text-muted)]">
                {t('weeklyProgram.editor.tutorTypeLockedHint')}
              </p>
            )}

            {form.requiresExamResultOnComplete && !isBreak && (
              <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/35 bg-[var(--accent-primary-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
                <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t('weeklyProgram.editor.examResultLockInfo')}</span>
              </div>
            )}
          </div>

          {/* ADIM 2: Seviye & Ders */}
          {!isBreak && (
            <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-3 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>2. Seviye ve Ders Seçimi</span>
              </div>

              {catalogError && (
                <p className="text-[11px] text-[var(--status-warning)]">
                  {t('weeklyProgram.editor.catalogLoadFallback')}
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
                <div className="min-w-0">
                  <label className={LABEL_CLS}>Seviye / Sınav (9., 10., TYT, AYT, YDT)</label>
                  <select
                    value={form.levelId}
                    onChange={(e) => {
                      setSelectedYoutubeVideos([]);
                      patchForm({
                        levelId: e.target.value,
                        subjectId: '',
                        subjectTitle: '',
                        topicId: '',
                        topicTitle: '',
                        subtopicIds: [],
                        resourceId: '',
                        resourceTitle: '',
                      });
                    }}
                    className={INPUT_CLS}
                  >
                    <option value="">{t('weeklyProgram.editor.levelPlaceholder')}</option>
                    {levels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label className={LABEL_CLS}>{t('weeklyProgram.editor.subjectLabel')}</label>
                  {subjects.length > 0 ? (
                    <select
                      value={form.subjectId}
                      onChange={(e) => {
                        const chosen = subjects.find((s) => s.id === e.target.value);
                        setSelectedYoutubeVideos([]);
                        patchForm({
                          subjectId: chosen?.id ?? '',
                          subjectTitle: chosen?.title ?? '',
                          topicId: '',
                          topicTitle: '',
                          subtopicIds: [],
                          resourceId: '',
                          resourceTitle: '',
                          title: chosen
                            ? computeSuggestedTitle(
                                chosen.title,
                                '',
                                form.bookTitle,
                                activeTaskTypeCfg.labelTr,
                                form.title,
                                form.isTitleManual
                              )
                            : form.title,
                        });
                      }}
                      className={INPUT_CLS}
                    >
                      <option value="">{t('weeklyProgram.editor.subjectPlaceholder')}</option>
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      maxLength={80}
                      value={form.subjectTitle}
                      onChange={(e) =>
                        patchForm({
                          subjectId: '',
                          subjectTitle: e.target.value,
                          title: computeSuggestedTitle(
                            e.target.value,
                            form.topicTitle,
                            form.bookTitle,
                            activeTaskTypeCfg.labelTr,
                            form.title,
                            form.isTitleManual
                          ),
                        })
                      }
                      placeholder={t('weeklyProgram.editor.manualSubjectPlaceholder')}
                      className={INPUT_CLS}
                    />
                  )}
                </div>
              </div>

              {/* ADIM 3A: YouTube Kanal → Playlist → Videolar */}
              {isYoutubeTask && (
                <YoutubeChannelPlaylistPicker
                  actorUid={actorUid ?? null}
                  levelId={form.levelId || null}
                  levelCode={selectedLevel?.code ?? null}
                  subjectId={form.subjectId || null}
                  subjectTitle={form.subjectTitle || null}
                  allowMultiSelect={mode === 'create'}
                  selectedVideoIds={selectedYoutubeVideos.map((v) => v.video.id)}
                  onChangeSelection={handleYoutubeSelectionChange}
                />
              )}

              {/* ADIM 3B: Kitap & Konu Seçimi (YouTube dışındaki çalışma türleri) */}
              {!isYoutubeTask && (
                <div className="flex flex-col gap-3 min-w-0">
                  {isBookCapableTask && (
                    <div className="flex flex-col gap-2 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                          <BookMarked className="h-3.5 w-3.5 text-[var(--accent-warm)]" aria-hidden="true" />
                          <span>3. Kaynak Türü ve Barkodlu Kitap</span>
                        </label>
                        {studentUid && actorUid && (
                          <button
                            type="button"
                            onClick={() => setIsQuickBookOpen((prev) => !prev)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0"
                          >
                            <BookPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isQuickBookOpen ? 'Kapat' : 'Barkodla Kitap Ekle'}</span>
                          </button>
                        )}
                      </div>

                      {/* Kaynak Türü Filtresi */}
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setResourceTypeFilter('all')}
                          className={`h-6 rounded-[var(--radius-sm)] border px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                            resourceTypeFilter === 'all'
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          Tümü ({mergedStudentBooks.length})
                        </button>
                        {SELECTABLE_BOOK_RESOURCE_TYPES.map((rt) => {
                          const count = mergedStudentBooks.filter(
                            (b) => (b.resourceType ?? 'question_bank') === rt.value
                          ).length;
                          if (count === 0 && resourceTypeFilter !== rt.value) return null;
                          const active = resourceTypeFilter === rt.value;
                          return (
                            <button
                              key={rt.value}
                              type="button"
                              onClick={() => setResourceTypeFilter(rt.value)}
                              className={`h-6 rounded-[var(--radius-sm)] border px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                                active
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {rt.label} ({count})
                            </button>
                          );
                        })}
                      </div>

                      <select
                        value={form.bookId}
                        onChange={(e) => {
                          const val = e.target.value;
                          const chosenReal = mergedStudentBooks.find((b) => b.id === val);
                          if (chosenReal) {
                            const nextTopicState = form.topicId
                              ? resolveBookTopicQuestionState({
                                  topicId: form.topicId,
                                  topicQuestionCounts: chosenReal.topicQuestionCounts,
                                  topicQuestionProposals: chosenReal.topicQuestionProposals,
                                  topicQuestionMeta: chosenReal.topicQuestionMeta,
                                  solvedCountsByTopic: chosenReal.solvedCountsByTopic,
                                  bookVerificationStatus: chosenReal.verificationStatus,
                                  actorUid,
                                })
                              : null;
                            const nextTargetQuestions =
                              mode === 'create' &&
                              nextTopicState &&
                              nextTopicState.remainingQuestions > 0 &&
                              form.blockType === 'question_practice'
                                ? Math.min(form.targetQuestions || 30, nextTopicState.remainingQuestions)
                                : form.targetQuestions;
                            patchForm({
                              bookId: chosenReal.id,
                              bookTitle: chosenReal.title,
                              targetQuestions: nextTargetQuestions,
                              title: computeSuggestedTitle(
                                form.subjectTitle,
                                form.topicTitle,
                                chosenReal.title,
                                activeTaskTypeCfg.labelTr,
                                form.title,
                                form.isTitleManual
                              ),
                            });
                            return;
                          }
                          const chosenVirtual = virtualBookOptions.find((v) => v.id === val);
                          if (chosenVirtual) {
                            patchForm({ bookId: chosenVirtual.id, bookTitle: chosenVirtual.title });
                            return;
                          }
                          patchForm({ bookId: '', bookTitle: '' });
                        }}
                        className={INPUT_CLS}
                      >
                        <option value="">Kitapsız devam et</option>
                        {filteredStudentBooks.length > 0 && (
                          <optgroup label="Kayıtlı Barkodlu Kitaplar">
                            {filteredStudentBooks.map((b) => {
                              const typeLbl = b.resourceType
                                ? BOOK_RESOURCE_TYPE_LABELS[b.resourceType]
                                : null;
                              const metaParts = [
                                b.subjectTitle,
                                typeLbl,
                                b.isbn ? `ISBN ${b.isbn}` : null,
                                typeof b.progressPercent === 'number' ? `%${b.progressPercent}` : null,
                              ].filter(Boolean);
                              return (
                                <option key={b.id} value={b.id}>
                                  {metaParts.length > 0
                                    ? `${b.title} (${metaParts.join(' · ')})`
                                    : b.title}
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                        {permissions.canLockBlocks && (
                          <optgroup label="Sanal / Planlanan Kitaplar (Koç)">
                            {virtualBookOptions.map((vb) => (
                              <option key={vb.id} value={vb.id}>
                                {vb.title}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>

                      {form.subjectId && subjectMatchedBookCount === 0 && !isQuickBookOpen && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
                          <span>
                            {form.subjectTitle || 'Bu ders'} için kayıtlı barkodlu kitap yok — kitapsız devam edebilir veya barkodla hemen ekleyebilirsiniz.
                          </span>
                          {studentUid && actorUid && (
                            <button
                              type="button"
                              onClick={() => setIsQuickBookOpen(true)}
                              className="font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0"
                            >
                              + Barkodla Kitap Ekle
                            </button>
                          )}
                        </div>
                      )}

                      {isQuickBookOpen && studentUid && actorUid && (
                        <InlineQuickBookAdd
                          studentId={studentUid}
                          actorUid={actorUid}
                          orgId={orgId ?? null}
                          assignedByProviderId={permissions.canLockBlocks ? actorUid : null}
                          levelId={form.levelId || null}
                          subjectId={form.subjectId || null}
                          subjectTitle={form.subjectTitle || null}
                          defaultResourceType={
                            preferredBookResourceType === 'all'
                              ? 'question_bank'
                              : preferredBookResourceType
                          }
                          onCancel={() => setIsQuickBookOpen(false)}
                          onBookCreated={(created) => {
                            setLocalBooks((prev) => [
                              created,
                              ...prev.filter((b) => b.id !== created.id),
                            ]);
                            setResourceTypeFilter('all');
                            patchForm({
                              bookId: created.id,
                              bookTitle: created.title,
                              title: computeSuggestedTitle(
                                form.subjectTitle,
                                form.topicTitle,
                                created.title,
                                activeTaskTypeCfg.labelTr,
                                form.title,
                                form.isTitleManual
                              ),
                            });
                            setIsQuickBookOpen(false);
                            onBookAdded?.(created);
                          }}
                        />
                      )}
                    </div>
                  )}

                  {/* Konu & Kalan Soru Durumu */}
                  <div className="min-w-0">
                    <label className={LABEL_CLS}>
                      {isBookCapableTask
                        ? '4. Konu ve Kalan Soru Seçimi'
                        : t('weeklyProgram.editor.topicLabel')}
                    </label>
                    {topics.length > 0 ? (
                      <select
                        value={form.topicId}
                        onChange={(e) => {
                          const chosen = topics.find((tp) => tp.id === e.target.value);
                          const topicState =
                            chosen && selectedBook
                              ? resolveBookTopicQuestionState({
                                  topicId: chosen.id,
                                  topicQuestionCounts: selectedBook.topicQuestionCounts,
                                  topicQuestionProposals: selectedBook.topicQuestionProposals,
                                  topicQuestionMeta: selectedBook.topicQuestionMeta,
                                  solvedCountsByTopic: selectedBook.solvedCountsByTopic,
                                  bookVerificationStatus: selectedBook.verificationStatus,
                                  actorUid,
                                })
                              : null;
                          const nextTargetQuestions =
                            mode === 'create' &&
                            topicState &&
                            topicState.remainingQuestions > 0 &&
                            form.blockType === 'question_practice'
                              ? Math.min(form.targetQuestions || 30, topicState.remainingQuestions)
                              : form.targetQuestions;
                          patchForm({
                            topicId: chosen?.id ?? '',
                            topicTitle: chosen?.title ?? '',
                            subtopicIds: [],
                            targetQuestions: nextTargetQuestions,
                            title: chosen
                              ? computeSuggestedTitle(
                                  form.subjectTitle,
                                  chosen.title,
                                  form.bookTitle,
                                  activeTaskTypeCfg.labelTr,
                                  form.title,
                                  form.isTitleManual
                                )
                              : form.title,
                          });
                        }}
                        className={INPUT_CLS}
                      >
                        <option value="">{t('weeklyProgram.editor.topicPlaceholder')}</option>
                        {topics.map((tp) => {
                          if (!selectedBook) {
                            return (
                              <option key={tp.id} value={tp.id}>
                                {tp.title}
                              </option>
                            );
                          }
                          const st = resolveBookTopicQuestionState({
                            topicId: tp.id,
                            topicQuestionCounts: selectedBook.topicQuestionCounts,
                            topicQuestionProposals: selectedBook.topicQuestionProposals,
                            topicQuestionMeta: selectedBook.topicQuestionMeta,
                            solvedCountsByTopic: selectedBook.solvedCountsByTopic,
                            bookVerificationStatus: selectedBook.verificationStatus,
                            actorUid,
                          });
                          const suffix =
                            st.totalQuestions > 0
                              ? ` — ${st.remainingQuestions}/${st.totalQuestions} kalan soru`
                              : ' — soru sayısı girilmemiş';
                          return (
                            <option key={tp.id} value={tp.id}>
                              {tp.title}
                              {suffix}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <input
                        type="text"
                        maxLength={100}
                        value={form.topicTitle}
                        onChange={(e) =>
                          patchForm({
                            topicId: '',
                            topicTitle: e.target.value,
                            title: computeSuggestedTitle(
                              form.subjectTitle,
                              e.target.value,
                              form.bookTitle,
                              activeTaskTypeCfg.labelTr,
                              form.title,
                              form.isTitleManual
                            ),
                          })
                        }
                        placeholder={t('weeklyProgram.editor.manualTopicPlaceholder')}
                        className={INPUT_CLS}
                      />
                    )}
                  </div>

                  {/* Seçili Kitap + Konu Kalan Soru & 3 Kullanıcı Uzlaşı Paneli */}
                  {isBookCapableTask && selectedBook && form.topicId && (
                    <BookTopicQuestionPanel
                      book={selectedBook}
                      topicId={form.topicId}
                      topicTitle={form.topicTitle || selectedTopic?.title || form.topicId}
                      actorUid={actorUid ?? null}
                      currentTargetQuestions={form.targetQuestions}
                      onSelectTargetQuestions={(count) =>
                        patchForm({ targetQuestions: count })
                      }
                      onBookUpdated={(updatedBook) => {
                        setLocalBooks((prev) => [
                          updatedBook,
                          ...prev.filter((b) => b.id !== updatedBook.id),
                        ]);
                        onBookAdded?.(updatedBook);
                      }}
                    />
                  )}

                  {selectedTopic && selectedTopic.subtopics.length > 0 && (
                    <div className="min-w-0">
                      <span className={LABEL_CLS}>{t('weeklyProgram.editor.subtopicsLabel')}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedTopic.subtopics.map((sub) => {
                          const active = form.subtopicIds.includes(sub.id);
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                patchForm({
                                  subtopicIds: active
                                    ? form.subtopicIds.filter((id) => id !== sub.id)
                                    : [...form.subtopicIds, sub.id],
                                })
                              }
                              className={`rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] font-medium transition-colors ${
                                active
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              {sub.title}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {permissions.canLockBlocks && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                      <div className="min-w-0 text-[11px] text-[var(--text-secondary)] truncate">
                        {form.resourceId.startsWith('gdrive:') ? (
                          <span>
                            Drive Materyali:{' '}
                            <strong className="text-[var(--text-primary)]">{form.resourceTitle}</strong>
                          </span>
                        ) : (
                          <span>Ders notu, PDF veya çalışma dokümanı ekleyin (Google Drive)</span>
                        )}
                      </div>
                      <GoogleDriveAttachButton
                        label="Drive Materyal Ekle"
                        onSelected={(file) => {
                          patchForm({
                            resourceId: `gdrive:${file.id}`,
                            resourceTitle: file.title,
                            coachNote: permissions.canWriteCoachNotes
                              ? form.coachNote.includes(file.url)
                                ? form.coachNote
                                : `${form.coachNote ? `${form.coachNote}\n` : ''}Drive Materyal (${file.title}): ${file.url}`
                              : form.coachNote,
                          });
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ADIM 4: Görev Başlığı & Süre / Hedef */}
          <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-3 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Clock className="h-3.5 w-3.5 text-[var(--accent-secondary)]" aria-hidden="true" />
              <span>{isBreak ? 'Süre ve Başlık' : '5. Başlık, Süre ve Hedef'}</span>
            </div>

            {hasMultiYoutubeSelected ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--accent-primary)]/35 bg-[var(--accent-primary-soft)]/50 px-3 py-2 text-xs text-[var(--text-primary)] tabular-nums">
                <strong>{selectedYoutubeVideos.length} YouTube videosu</strong> seçildi (toplam{' '}
                <strong>{totalSelectedYoutubeMinutes} dk</strong>). Kaydettiğinizde her video kendi gerçek süresiyle ayrı blok olarak eklenecektir.
              </div>
            ) : (
              <>
                <div className="min-w-0">
                  <label className={LABEL_CLS}>{t('weeklyProgram.editor.titleLabel')}</label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={form.title}
                    onChange={(e) =>
                      patchForm({
                        title: e.target.value,
                        isTitleManual: e.target.value.trim().length > 0,
                      })
                    }
                    placeholder={t('weeklyProgram.editor.titlePlaceholder')}
                    className={INPUT_CLS}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 min-w-0">
                  <div>
                    <label className={LABEL_CLS}>{t('weeklyProgram.editor.plannedMinutesLabel')}</label>
                    <input
                      type="number"
                      min={5}
                      max={720}
                      value={form.plannedMinutes}
                      onChange={(e) => patchForm({ plannedMinutes: Number(e.target.value) || 0 })}
                      className={`${INPUT_CLS} tabular-nums`}
                    />
                  </div>
                  {!isBreak && !isYoutubeTask && (
                    <div>
                      <label className={LABEL_CLS}>{t('weeklyProgram.editor.targetQuestionsLabel')}</label>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        value={form.targetQuestions}
                        onChange={(e) =>
                          patchForm({ targetQuestions: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className={`${INPUT_CLS} tabular-nums`}
                      />
                    </div>
                  )}
                  <div>
                    <label className={LABEL_CLS}>{t('weeklyProgram.editor.startTimeLabel')}</label>
                    <input
                      type="time"
                      value={form.startTime}
                      onChange={(e) => patchForm({ startTime: e.target.value })}
                      className={`${INPUT_CLS} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>{t('weeklyProgram.editor.endTimeLabel')}</label>
                    <input
                      type="time"
                      value={form.endTime}
                      onChange={(e) => patchForm({ endTime: e.target.value })}
                      className={`${INPUT_CLS} tabular-nums`}
                    />
                  </div>
                </div>
              </>
            )}

            {hasInvalidTimeRange && (
              <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
                {t('weeklyProgram.editor.invalidTimeRange')}
              </p>
            )}
            {candidateConflict && !hasMultiYoutubeSelected && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--status-warning)]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {t('weeklyProgram.editor.conflictWarning', {
                    title: candidateConflict.otherTitle,
                    minutes: candidateConflict.overlapMinutes,
                  })}
                </span>
              </div>
            )}
          </div>

          {/* KOÇ AYARLARI (Yalnızca Koç Modunda) */}
          {(permissions.canLockBlocks || permissions.canWriteCoachNotes) && (
            <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-3 min-w-0">
              {permissions.canLockBlocks && !isBreak && (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 p-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.spacedRepetitionEnabled}
                      onChange={(e) => patchForm({ spacedRepetitionEnabled: e.target.checked })}
                      className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]"
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                        <Repeat className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                        {t('weeklyProgram.editor.spacedRepetitionLabel')}
                      </span>
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        {t('weeklyProgram.editor.spacedRepetitionHint')}
                      </span>
                    </span>
                  </label>
                  {form.spacedRepetitionEnabled && spacedRepDates.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 pl-6">
                      {spacedRepDates.map((item) => (
                        <span
                          key={item.offset}
                          className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] tabular-nums"
                        >
                          {item.badge} · {item.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {permissions.canLockBlocks && (
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.lockedByCoach}
                    onChange={(e) => patchForm({ lockedByCoach: e.target.checked })}
                    className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 text-xs font-medium text-[var(--text-primary)]">
                      <Lock className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
                      {t('weeklyProgram.editor.lockByCoachLabel')}
                    </span>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {t('weeklyProgram.editor.lockByCoachHint')}
                    </span>
                  </span>
                </label>
              )}
              {permissions.canWriteCoachNotes && (
                <div>
                  <label className={LABEL_CLS}>{t('weeklyProgram.editor.coachNoteLabel')}</label>
                  <textarea
                    rows={2}
                    maxLength={600}
                    value={form.coachNote}
                    onChange={(e) => patchForm({ coachNote: e.target.value })}
                    placeholder={t('weeklyProgram.editor.coachNotePlaceholder')}
                    className={`${INPUT_CLS} resize-none`}
                  />
                </div>
              )}
            </div>
          )}

          {(missingLevelSelection || missingSubjectSelection) && (
            <p role="status" className="text-[11px] font-medium text-[var(--status-warning)]">
              Görev eklemeden önce lütfen{' '}
              {missingLevelSelection ? 'seviye ve ders' : 'ders'} seçiminizi tamamlayın.
            </p>
          )}

          <footer className="mt-1 flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {t('weeklyProgram.editor.cancelButton')}
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {hasMultiYoutubeSelected
                ? `${selectedYoutubeVideos.length} Videoyu Programa Ekle`
                : mode === 'edit'
                  ? t('weeklyProgram.editor.saveButton')
                  : t('weeklyProgram.editor.addButton')}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
};
