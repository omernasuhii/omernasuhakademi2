// FILE: src/components/program/ProgramBlockEditorModal.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, BookMarked, BookOpen, Clock, Info, Lock, Repeat, X } from 'lucide-react';
import { GoogleDriveAttachButton } from '@/components/google/GoogleDriveAttachButton';
import {
  filterSubjectsForStudentTrack, getDynamicCurriculumLevels, getDynamicCurriculumSubjects,
  getDynamicCurriculumTopics, listDynamicYoutubeResources,
} from '@/lib/services/dynamic-catalog.service';
import type { LiveWeeklyProgramBlock, StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { addDaysToIsoDate } from '@/lib/utils/firestore-safe';
import type {
  NormalizedCurriculumLevel, NormalizedCurriculumSubject, NormalizedCurriculumTopic,
} from '@/lib/utils/legacy-curriculum-normalizer';
import type { NormalizedCuratedYoutubeResource } from '@/lib/utils/legacy-youtube-tercih-normalizer';
import {
  DEFAULT_PROGRAM_TASK_TYPES, type DynamicProgramTaskTypeConfig, type TaskMeasurementMode,
} from '@/lib/utils/program-calculations';
import {
  buildVirtualBookOption,
  MILESTONE_REPETITION_OFFSETS_DAYS,
  SPACED_REPETITION_OFFSETS_DAYS,
  type SpacedRepetitionModel,
} from '@/lib/utils/program-spaced-repetition';
import {
  detectDayTimeConflicts, getDayOfWeekFromIsoDate, isValidIsoDateString, parseClockTimeToMinutes,
  PROGRAM_DAYS_OF_WEEK, type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type {
  ProgramBlockType, WeeklyProgramBlock, WeeklyProgramPermissionSet,
} from '@/lib/utils/weekly-program-engine';

export interface ProgramBlockEditorDraftValue {
  dayOfWeek: ProgramDayOfWeek; blockType: ProgramBlockType; title: string;
  taskTypeId: string | null; measurementMode: TaskMeasurementMode; weight: number;
  requiresExamResultOnComplete: boolean;
  levelId: string | null; subjectId: string | null; subjectTitle: string | null;
  topicId: string | null; topicTitle: string | null; subtopicIds: string[];
  bookId: string | null; bookTitle: string | null;
  resourceId: string | null; resourceTitle: string | null;
  startTime: string | null; endTime: string | null;
  plannedMinutes: number; targetQuestions: number;
  lockedByCoach: boolean; spacedRepetitionEnabled: boolean; coachNote: string | null;
}

export interface ProgramBlockEditorModalProps {
  isOpen: boolean; mode: 'create' | 'edit'; initialDayOfWeek: ProgramDayOfWeek;
  editingBlock: LiveWeeklyProgramBlock | WeeklyProgramBlock | null;
  existingWeekBlocks: readonly (LiveWeeklyProgramBlock | WeeklyProgramBlock)[];
  permissions: WeeklyProgramPermissionSet; actorRoleId: string | null | undefined;
  studentTrackId?: string | null;
  weekStartIso?: string | null;
  availableTaskTypes?: readonly DynamicProgramTaskTypeConfig[];
  studentActiveBooks?: readonly StudentActiveBookOption[];
  repetitionModel?: SpacedRepetitionModel;
  onClose: () => void;
  onSubmit: (value: ProgramBlockEditorDraftValue) => void;
}

interface EditorFormState {
  dayOfWeek: ProgramDayOfWeek; blockType: ProgramBlockType; taskTypeId: string;
  measurementMode: TaskMeasurementMode; weight: number; requiresExamResultOnComplete: boolean;
  title: string; isTitleManual: boolean;
  levelId: string; subjectId: string; subjectTitle: string; topicId: string; topicTitle: string;
  subtopicIds: string[]; bookId: string; bookTitle: string; resourceId: string; resourceTitle: string;
  startTime: string; endTime: string; plannedMinutes: number; targetQuestions: number;
  lockedByCoach: boolean; spacedRepetitionEnabled: boolean; coachNote: string;
}

const VALID_BLOCK_TYPES = new Set<string>([
  'study', 'question_practice', 'mock_exam', 'video_lesson', 'book_reading', 'revision', 'private_lesson', 'break',
]);
const DEFAULT_TASK_TYPE_LIST = Object.values(DEFAULT_PROGRAM_TASK_TYPES);
const SHORT_DAY_FMT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const INPUT_CLS = 'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60';
const LABEL_CLS = 'block text-xs font-medium text-[var(--text-secondary)] mb-1';

function formatShortTrDate(isoDate: string): string {
  const parts = isoDate.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  return SHORT_DAY_FMT.format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0)));
}

function mapTaskTypeToBlockType(taskTypeId: string): ProgramBlockType {
  return VALID_BLOCK_TYPES.has(taskTypeId) ? (taskTypeId as ProgramBlockType) : 'study';
}

function buildInitialForm(
  mode: 'create' | 'edit', editingBlock: LiveWeeklyProgramBlock | WeeklyProgramBlock | null,
  initialDayOfWeek: ProgramDayOfWeek, isTutorLocked: boolean,
  permissions: WeeklyProgramPermissionSet, taskTypes: readonly DynamicProgramTaskTypeConfig[]
): EditorFormState {
  const src = mode === 'edit' ? (editingBlock as Partial<LiveWeeklyProgramBlock> | null) : null;
  const resolvedBlockType: ProgramBlockType = isTutorLocked ? 'private_lesson' : (src?.blockType ?? 'study');
  const resolvedTaskTypeId = isTutorLocked ? 'private_lesson' : (src?.taskTypeId?.trim() || resolvedBlockType);
  const matchedCfg = taskTypes.find((cfg) => cfg.id === resolvedTaskTypeId)
    ?? DEFAULT_PROGRAM_TASK_TYPES[resolvedBlockType]
    ?? DEFAULT_PROGRAM_TASK_TYPES.study;

  return {
    dayOfWeek: src?.dayOfWeek ?? initialDayOfWeek,
    blockType: resolvedBlockType,
    taskTypeId: matchedCfg.id,
    measurementMode: src?.measurementMode ?? matchedCfg.measurementMode,
    weight: typeof src?.weight === 'number' && Number.isFinite(src.weight) ? src.weight : matchedCfg.defaultWeight,
    requiresExamResultOnComplete: Boolean(src?.requiresExamResultOnComplete ?? matchedCfg.requiresExamResultOnComplete),
    title: src?.title ?? '', isTitleManual: Boolean(src?.title),
    levelId: src?.levelId ?? '', subjectId: src?.subjectId ?? '', subjectTitle: src?.subjectTitle ?? '',
    topicId: src?.topicId ?? '', topicTitle: src?.topicTitle ?? '',
    subtopicIds: src?.subtopicIds ? [...src.subtopicIds] : [],
    bookId: src?.bookId ?? '', bookTitle: src?.bookTitle ?? '',
    resourceId: src?.resourceId ?? '', resourceTitle: src?.resourceTitle ?? '',
    startTime: src?.startTime ?? '', endTime: src?.endTime ?? '',
    plannedMinutes: src?.plannedMinutes ?? 45, targetQuestions: src?.targetQuestions ?? 0,
    lockedByCoach: permissions.canLockBlocks ? Boolean(src?.lockedByCoach) : false,
    spacedRepetitionEnabled: permissions.canLockBlocks ? Boolean(src?.spacedRepetitionEnabled) : false,
    coachNote: permissions.canWriteCoachNotes ? (src?.coachNote ?? '') : '',
  };
}

export const ProgramBlockEditorModal: React.FC<ProgramBlockEditorModalProps> = ({
  isOpen, mode, initialDayOfWeek, editingBlock, existingWeekBlocks, permissions,
  studentTrackId, weekStartIso, availableTaskTypes, studentActiveBooks,
  repetitionModel = 'daily_1_3_7_14_30', onClose, onSubmit,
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
  const [resources, setResources] = useState<NormalizedCuratedYoutubeResource[]>([]);
  const [catalogError, setCatalogError] = useState(false);

  const patchForm = (partial: Partial<EditorFormState>) => setForm((prev) => ({ ...prev, ...partial }));

  useEffect(() => {
    if (!isOpen) return;
    setForm(buildInitialForm(mode, editingBlock, initialDayOfWeek, isTutorLocked, permissions, taskTypeList));
    setCatalogError(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, mode, editingBlock, initialDayOfWeek, isTutorLocked, permissions, taskTypeList, onClose]);

  useEffect(() => {
    if (!isOpen || form.blockType === 'break') return;
    let cancelled = false;
    getDynamicCurriculumLevels()
      .then((list) => { if (!cancelled) { setLevels(list); setCatalogError(false); } })
      .catch(() => { if (!cancelled) setCatalogError(true); });
    return () => { cancelled = true; };
  }, [isOpen, form.blockType]);

  useEffect(() => {
    if (!isOpen || form.blockType === 'break' || !form.levelId) { setSubjects([]); return; }
    let cancelled = false;
    getDynamicCurriculumSubjects(form.levelId)
      .then((list) => {
        if (cancelled) return;
        if (studentTrackId) {
          const trackIds = new Set(filterSubjectsForStudentTrack(list, { trackId: studentTrackId }).map((s) => s.id));
          setSubjects([...list].sort((a, b) => Number(trackIds.has(b.id)) - Number(trackIds.has(a.id))));
        } else setSubjects(list);
      })
      .catch(() => { if (!cancelled) setCatalogError(true); });
    return () => { cancelled = true; };
  }, [isOpen, form.blockType, form.levelId, studentTrackId]);

  useEffect(() => {
    if (!isOpen || form.blockType === 'break' || !form.subjectId) { setTopics([]); setResources([]); return; }
    let cancelled = false;
    Promise.all([
      getDynamicCurriculumTopics(form.subjectId, { levelId: form.levelId || null }),
      listDynamicYoutubeResources({ subjectId: form.subjectId, limit: 40 }),
    ])
      .then(([topicList, resList]) => { if (!cancelled) { setTopics(topicList); setResources(resList); } })
      .catch(() => { if (!cancelled) setCatalogError(true); });
    return () => { cancelled = true; };
  }, [isOpen, form.blockType, form.levelId, form.subjectId]);

  const selectedTopic = useMemo(() => topics.find((item) => item.id === form.topicId) ?? null, [topics, form.topicId]);
  const sortedBooks = useMemo(() => {
    const books = studentActiveBooks ?? [];
    if (!form.subjectId || books.length === 0) return books;
    return [...books].sort((a, b) => Number(b.subjectId === form.subjectId) - Number(a.subjectId === form.subjectId));
  }, [studentActiveBooks, form.subjectId]);

  const virtualBookOptions = useMemo(
    () => [
      buildVirtualBookOption(2, form.subjectId || null, form.subjectTitle || null),
      buildVirtualBookOption(3, form.subjectId || null, form.subjectTitle || null),
    ],
    [form.subjectId, form.subjectTitle]
  );

  const spacedRepDates = useMemo(() => {
    if (!form.spacedRepetitionEnabled || !weekStartIso || !isValidIsoDateString(weekStartIso)) return [];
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
      setForm((prev) => ({ ...prev, plannedMinutes: Math.min(720, Math.max(5, endMin - startMin)) }));
    }
  }, [startMin, endMin]);

  const candidateConflict = useMemo(() => {
    if (startMin === null || hasInvalidTimeRange) return null;
    const candidateId = '__editor_candidate__';
    const peers = existingWeekBlocks.filter((b) => b.id !== editingBlock?.id);
    const conflicts = detectDayTimeConflicts([
      ...peers.map((b) => ({ id: b.id, dayOfWeek: b.dayOfWeek, startTime: b.startTime, endTime: b.endTime, durationMinutes: b.plannedMinutes })),
      { id: candidateId, dayOfWeek: form.dayOfWeek, startTime: form.startTime, endTime: form.endTime || null, durationMinutes: form.plannedMinutes },
    ]);
    const match = conflicts.find((c) => c.blockIdA === candidateId || c.blockIdB === candidateId);
    if (!match) return null;
    const otherId = match.blockIdA === candidateId ? match.blockIdB : match.blockIdA;
    return { otherTitle: peers.find((b) => b.id === otherId)?.title ?? otherId, overlapMinutes: match.overlapMinutes };
  }, [existingWeekBlocks, editingBlock?.id, form.dayOfWeek, form.startTime, form.endTime, form.plannedMinutes, startMin, hasInvalidTimeRange]);

  const computeSuggestedTitle = (nextSubject: string, nextTopic: string, nextTypeLabel: string, curTitle: string, isManual: boolean): string => {
    if (isManual) return curTitle;
    if (nextTopic && nextSubject) return `${nextSubject} • ${nextTopic}`;
    if (nextTopic) return `${nextTopic} — ${nextTypeLabel}`;
    if (nextSubject) return `${nextSubject} — ${nextTypeLabel}`;
    return curTitle;
  };

  if (!isOpen) return null;
  const isBreak = form.blockType === 'break';
  const activeTaskTypeCfg = taskTypeList.find((c) => c.id === form.taskTypeId) ?? DEFAULT_PROGRAM_TASK_TYPES[form.blockType];
  const canSubmit = form.title.trim().length > 0 && !hasInvalidTimeRange && form.plannedMinutes >= 5 && form.plannedMinutes <= 720;

  const handleTaskTypeChange = (nextId: string) => {
    const cfg = taskTypeList.find((c) => c.id === nextId) ?? DEFAULT_PROGRAM_TASK_TYPES.study;
    const nextBlockType = mapTaskTypeToBlockType(cfg.id);
    patchForm({
      taskTypeId: cfg.id,
      blockType: nextBlockType,
      measurementMode: cfg.measurementMode,
      weight: cfg.defaultWeight,
      requiresExamResultOnComplete: cfg.requiresExamResultOnComplete,
      spacedRepetitionEnabled: nextBlockType === 'break' ? false : form.spacedRepetitionEnabled,
      title: computeSuggestedTitle(form.subjectTitle, form.topicTitle, cfg.labelTr, form.title, form.isTitleManual),
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit({
      dayOfWeek: form.dayOfWeek,
      blockType: isTutorLocked ? 'private_lesson' : form.blockType,
      taskTypeId: isTutorLocked ? 'private_lesson' : form.taskTypeId,
      measurementMode: form.measurementMode,
      weight: isBreak ? 0 : form.weight,
      requiresExamResultOnComplete: isBreak ? false : form.requiresExamResultOnComplete,
      title: form.title.trim(),
      levelId: isBreak ? null : (form.levelId || null),
      subjectId: isBreak ? null : (form.subjectId || null),
      subjectTitle: isBreak ? null : (form.subjectTitle.trim() || null),
      topicId: isBreak ? null : (form.topicId || null),
      topicTitle: isBreak ? null : (form.topicTitle.trim() || null),
      subtopicIds: isBreak ? [] : form.subtopicIds,
      bookId: isBreak ? null : (form.bookId || null),
      bookTitle: isBreak ? null : (form.bookTitle.trim() || null),
      resourceId: isBreak ? null : (form.resourceId || null),
      resourceTitle: isBreak ? null : (form.resourceTitle.trim() || null),
      startTime: startMin !== null ? form.startTime : null,
      endTime: startMin !== null && endMin !== null && endMin > startMin ? form.endTime : null,
      plannedMinutes: Math.min(720, Math.max(5, Math.trunc(form.plannedMinutes))),
      targetQuestions: isBreak ? 0 : Math.min(1000, Math.max(0, Math.trunc(form.targetQuestions))),
      lockedByCoach: permissions.canLockBlocks ? form.lockedByCoach : false,
      spacedRepetitionEnabled: permissions.canLockBlocks && !isBreak ? form.spacedRepetitionEnabled : false,
      coachNote: permissions.canWriteCoachNotes ? (form.coachNote.trim() || null) : null,
    });
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-3 sm:p-4 backdrop-blur-[2px]">
      <div role="dialog" aria-modal="true" aria-labelledby={headingId} className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <h2 id={headingId} className="text-base font-semibold text-[var(--text-primary)]">
            {mode === 'edit' ? t('weeklyProgram.editor.editTitle') : t('weeklyProgram.editor.createTitle')}
          </h2>
          <button type="button" onClick={onClose} aria-label={t('weeklyProgram.editor.closeAria')} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 min-w-0">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
            <div className="min-w-0">
              <label className={LABEL_CLS}>{t('weeklyProgram.editor.dayLabel')}</label>
              <select value={form.dayOfWeek} onChange={(e) => patchForm({ dayOfWeek: Number(e.target.value) as ProgramDayOfWeek })} className={INPUT_CLS}>
                {PROGRAM_DAYS_OF_WEEK.map((slot) => {
                  const slotDateIso = weekStartIso && isValidIsoDateString(weekStartIso)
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
            <div className="min-w-0">
              <label className={LABEL_CLS}>{t('weeklyProgram.editor.taskTypeLabel')}</label>
              <select
                value={isTutorLocked ? 'private_lesson' : form.taskTypeId}
                disabled={isTutorLocked}
                onChange={(e) => handleTaskTypeChange(e.target.value)}
                className={INPUT_CLS}
              >
                {taskTypeList.map((cfg) => <option key={cfg.id} value={cfg.id}>{cfg.labelTr}</option>)}
              </select>
              <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                {t('weeklyProgram.editor.taskTypeMeta', {
                  mode: t(`weeklyProgram.editor.measurementMode.${form.measurementMode}`),
                  weight: form.weight.toFixed(1),
                })}
              </p>
              {isTutorLocked && <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.editor.tutorTypeLockedHint')}</p>}
            </div>
            {form.requiresExamResultOnComplete && !isBreak && (
              <div className="sm:col-span-2 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/35 bg-[var(--accent-primary-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
                <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t('weeklyProgram.editor.examResultLockInfo')}</span>
              </div>
            )}
            <div className="sm:col-span-2 min-w-0">
              <label className={LABEL_CLS}>{t('weeklyProgram.editor.titleLabel')}</label>
              <input type="text" required maxLength={140} value={form.title} onChange={(e) => patchForm({ title: e.target.value, isTitleManual: e.target.value.trim().length > 0 })} placeholder={t('weeklyProgram.editor.titlePlaceholder')} className={INPUT_CLS} />
            </div>
          </div>

          {!isBreak && (
            <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50 p-3.5 min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t('weeklyProgram.editor.catalogSectionTitle')}</span>
              </div>
              {catalogError && <p className="text-[11px] text-[var(--status-warning)]">{t('weeklyProgram.editor.catalogLoadFallback')}</p>}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 min-w-0">
                <div className="min-w-0">
                  <label className={LABEL_CLS}>{t('weeklyProgram.editor.levelLabel')}</label>
                  <select value={form.levelId} onChange={(e) => patchForm({ levelId: e.target.value, subjectId: '', subjectTitle: '', topicId: '', topicTitle: '', subtopicIds: [], resourceId: '', resourceTitle: '' })} className={INPUT_CLS}>
                    <option value="">{t('weeklyProgram.editor.levelPlaceholder')}</option>
                    {levels.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className={LABEL_CLS}>{t('weeklyProgram.editor.subjectLabel')}</label>
                  {subjects.length > 0 ? (
                    <select value={form.subjectId} onChange={(e) => {
                      const chosen = subjects.find((s) => s.id === e.target.value);
                      patchForm({ subjectId: chosen?.id ?? '', subjectTitle: chosen?.title ?? '', topicId: '', topicTitle: '', subtopicIds: [], resourceId: '', resourceTitle: '', title: chosen ? computeSuggestedTitle(chosen.title, '', activeTaskTypeCfg.labelTr, form.title, form.isTitleManual) : form.title });
                    }} className={INPUT_CLS}>
                      <option value="">{t('weeklyProgram.editor.subjectPlaceholder')}</option>
                      {subjects.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                    </select>
                  ) : (
                    <input type="text" maxLength={80} value={form.subjectTitle} onChange={(e) => patchForm({ subjectId: '', subjectTitle: e.target.value, title: computeSuggestedTitle(e.target.value, form.topicTitle, activeTaskTypeCfg.labelTr, form.title, form.isTitleManual) })} placeholder={t('weeklyProgram.editor.manualSubjectPlaceholder')} className={INPUT_CLS} />
                  )}
                </div>
                <div className="min-w-0">
                  <label className={LABEL_CLS}>{t('weeklyProgram.editor.topicLabel')}</label>
                  {topics.length > 0 ? (
                    <select value={form.topicId} onChange={(e) => {
                      const chosen = topics.find((tp) => tp.id === e.target.value);
                      patchForm({ topicId: chosen?.id ?? '', topicTitle: chosen?.title ?? '', subtopicIds: [], title: chosen ? computeSuggestedTitle(form.subjectTitle, chosen.title, activeTaskTypeCfg.labelTr, form.title, form.isTitleManual) : form.title });
                    }} className={INPUT_CLS}>
                      <option value="">{t('weeklyProgram.editor.topicPlaceholder')}</option>
                      {topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.title}</option>)}
                    </select>
                  ) : (
                    <input type="text" maxLength={100} value={form.topicTitle} onChange={(e) => patchForm({ topicId: '', topicTitle: e.target.value, title: computeSuggestedTitle(form.subjectTitle, e.target.value, activeTaskTypeCfg.labelTr, form.title, form.isTitleManual) })} placeholder={t('weeklyProgram.editor.manualTopicPlaceholder')} className={INPUT_CLS} />
                  )}
                </div>
              </div>
              {selectedTopic && selectedTopic.subtopics.length > 0 && (
                <div className="min-w-0">
                  <span className={LABEL_CLS}>{t('weeklyProgram.editor.subtopicsLabel')}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTopic.subtopics.map((sub) => {
                      const active = form.subtopicIds.includes(sub.id);
                      return (
                        <button key={sub.id} type="button" aria-pressed={active} onClick={() => patchForm({ subtopicIds: active ? form.subtopicIds.filter((id) => id !== sub.id) : [...form.subtopicIds, sub.id] })} className={`rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] font-medium transition-colors ${active ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'}`}>{sub.title}</button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
                <div className="min-w-0">
                  <label className={LABEL_CLS}>
                    <span className="inline-flex items-center gap-1"><BookMarked className="h-3 w-3 text-[var(--accent-warm)]" aria-hidden="true" />{t('weeklyProgram.editor.bookLabel')}</span>
                  </label>
                    <select value={form.bookId} onChange={(e) => {
                      const val = e.target.value;
                      const chosenReal = sortedBooks.find((b) => b.id === val);
                      if (chosenReal) {
                        patchForm({ bookId: chosenReal.id, bookTitle: chosenReal.title });
                        return;
                      }
                      const chosenVirtual = virtualBookOptions.find((v) => v.id === val);
                      if (chosenVirtual) {
                        patchForm({ bookId: chosenVirtual.id, bookTitle: chosenVirtual.title });
                        return;
                      }
                      patchForm({ bookId: '', bookTitle: '' });
                    }} className={INPUT_CLS}>
                      <option value="">{t('weeklyProgram.editor.bookPlaceholder')}</option>
                      {sortedBooks.length > 0 && (
                        <optgroup label="Öğrencinin Aktif Kitapları">
                          {sortedBooks.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.subjectTitle ? `${b.title} (${b.subjectTitle})` : b.title}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Sanal / Planlanan Kitaplar">
                        {virtualBookOptions.map((vb) => (
                          <option key={vb.id} value={vb.id}>
                            {vb.title}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                </div>
                {resources.length > 0 && (
                  <div className="min-w-0">
                    <label className={LABEL_CLS}>{t('weeklyProgram.editor.resourceLabel')}</label>
                    <select value={form.resourceId} onChange={(e) => { const c = resources.find((r) => r.id === e.target.value); patchForm({ resourceId: c?.id ?? '', resourceTitle: c ? `${c.channelName} — ${c.title}` : '' }); }} className={INPUT_CLS}>
                      <option value="">{t('weeklyProgram.editor.resourcePlaceholder')}</option>
                      {resources.map((r) => <option key={r.id} value={r.id}>{r.channelName} — {r.title}</option>)}
                    </select>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                <div className="min-w-0 text-[11px] text-[var(--text-secondary)] truncate">
                  {form.resourceId.startsWith('gdrive:') ? (
                    <span>
                      Drive Materyali: <strong className="text-[var(--text-primary)]">{form.resourceTitle}</strong>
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
            </div>
          )}

          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]"><Clock className="h-3.5 w-3.5 text-[var(--accent-secondary)]" aria-hidden="true" /><span>{t('weeklyProgram.editor.timeSectionTitle')}</span></div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 min-w-0">
              <div><label className={LABEL_CLS}>{t('weeklyProgram.editor.startTimeLabel')}</label><input type="time" value={form.startTime} onChange={(e) => patchForm({ startTime: e.target.value })} className={`${INPUT_CLS} tabular-nums`} /></div>
              <div><label className={LABEL_CLS}>{t('weeklyProgram.editor.endTimeLabel')}</label><input type="time" value={form.endTime} onChange={(e) => patchForm({ endTime: e.target.value })} className={`${INPUT_CLS} tabular-nums`} /></div>
              <div><label className={LABEL_CLS}>{t('weeklyProgram.editor.plannedMinutesLabel')}</label><input type="number" min={5} max={720} value={form.plannedMinutes} onChange={(e) => patchForm({ plannedMinutes: Number(e.target.value) || 0 })} className={`${INPUT_CLS} tabular-nums`} /></div>
              {!isBreak && <div><label className={LABEL_CLS}>{t('weeklyProgram.editor.targetQuestionsLabel')}</label><input type="number" min={0} max={1000} value={form.targetQuestions} onChange={(e) => patchForm({ targetQuestions: Math.max(0, Number(e.target.value) || 0) })} className={`${INPUT_CLS} tabular-nums`} /></div>}
            </div>
            {hasInvalidTimeRange && <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">{t('weeklyProgram.editor.invalidTimeRange')}</p>}
            {candidateConflict && (
              <div role="alert" className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--status-warning)]">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /><span>{t('weeklyProgram.editor.conflictWarning', { title: candidateConflict.otherTitle, minutes: candidateConflict.overlapMinutes })}</span>
              </div>
            )}
          </div>

          {(permissions.canLockBlocks || permissions.canWriteCoachNotes) && (
            <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-3 min-w-0">
              {permissions.canLockBlocks && !isBreak && (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 p-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input type="checkbox" checked={form.spacedRepetitionEnabled} onChange={(e) => patchForm({ spacedRepetitionEnabled: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                        <Repeat className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                        {t('weeklyProgram.editor.spacedRepetitionLabel')}
                      </span>
                      <span className="block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.editor.spacedRepetitionHint')}</span>
                    </span>
                  </label>
                  {form.spacedRepetitionEnabled && spacedRepDates.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 pl-6">
                      {spacedRepDates.map((item) => (
                        <span key={item.offset} className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] tabular-nums">
                          {item.badge} · {item.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {permissions.canLockBlocks && (
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input type="checkbox" checked={form.lockedByCoach} onChange={(e) => patchForm({ lockedByCoach: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]" />
                  <span className="min-w-0"><span className="flex items-center gap-1 text-xs font-medium text-[var(--text-primary)]"><Lock className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />{t('weeklyProgram.editor.lockByCoachLabel')}</span><span className="block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.editor.lockByCoachHint')}</span></span>
                </label>
              )}
              {permissions.canWriteCoachNotes && (
                <div><label className={LABEL_CLS}>{t('weeklyProgram.editor.coachNoteLabel')}</label><textarea rows={2} maxLength={600} value={form.coachNote} onChange={(e) => patchForm({ coachNote: e.target.value })} placeholder={t('weeklyProgram.editor.coachNotePlaceholder')} className={`${INPUT_CLS} resize-none`} /></div>
              )}
            </div>
          )}

          <footer className="mt-1 flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
            <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">{t('weeklyProgram.editor.cancelButton')}</button>
            <button type="submit" disabled={!canSubmit} className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55">{mode === 'edit' ? t('weeklyProgram.editor.saveButton') : t('weeklyProgram.editor.addButton')}</button>
          </footer>
        </form>
      </div>
    </div>
  );
};
