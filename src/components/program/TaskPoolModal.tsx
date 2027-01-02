// FILE: src/components/program/TaskPoolModal.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  Loader2,
  Minus,
  PlayCircle,
  Plus,
  Repeat,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { ResponsiveTabs, type ResponsiveTabItem } from '@/components/ui/ResponsiveTabs';
import {
  filterSubjectsForStudentTrack,
  getDynamicCurriculumLevels,
  getDynamicCurriculumSubjects,
  getDynamicCurriculumTopics,
  listDynamicYoutubeResources,
} from '@/lib/services/dynamic-catalog.service';
import type {
  AiPoolDistributionResponse,
  PersistentTaskPoolItem,
} from '@/lib/services/program-studio-extras.service';
import type { StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  NormalizedCurriculumLevel,
  NormalizedCurriculumSubject,
  NormalizedCurriculumTopic,
} from '@/lib/utils/legacy-curriculum-normalizer';
import type { NormalizedCuratedYoutubeResource } from '@/lib/utils/legacy-youtube-tercih-normalizer';
import {
  DEFAULT_PROGRAM_TASK_TYPES,
  type DynamicProgramTaskTypeConfig,
  type DynamicSubjectMultiplierSummary,
  type ExtendedWeeklyProgramBlock,
} from '@/lib/utils/program-calculations';
import {
  buildVirtualBookOption,
  type SpacedRepetitionModel,
  VIRTUAL_BOOK_TIERS,
} from '@/lib/utils/program-spaced-repetition';
import {
  getDayOfWeekFromIsoDate,
  PROGRAM_DAYS_OF_WEEK,
  type IstanbulWeekDescriptor,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';
import type { ProgramBlockEditorDraftValue } from './ProgramBlockEditorModal';
import { TaskPoolAiPanel } from './TaskPoolAiPanel';

export interface TaskPoolInsertOptions {
  replaceSelectedDays?: ProgramDayOfWeek[];
  replaceResourceIdOnDays?: {
    resourceId: string;
    days: readonly ProgramDayOfWeek[];
  };
  clearPoolAfterInsert?: boolean;
  keepPanelOpen?: boolean;
}

export interface TaskPoolModalProps {
  isOpen: boolean;
  defaultDayOfWeek: ProgramDayOfWeek;
  weekDescriptor: IstanbulWeekDescriptor;
  coachUid: string | null;
  studentDisplayName: string;
  existingWeekBlocks: readonly ExtendedWeeklyProgramBlock[];
  existingDayLoadMinutes: Readonly<Record<number, number>>;
  subjectMultipliers?: DynamicSubjectMultiplierSummary | null;
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
  studentActiveBooks: readonly StudentActiveBookOption[];
  studentTrackId?: string | null;
  canLockBlocks: boolean;
  repetitionModel?: SpacedRepetitionModel;
  stagedItems: readonly PersistentTaskPoolItem[];
  onChangeStagedItems: (next: PersistentTaskPoolItem[]) => void;
  onClose: () => void;
  onInsertBlocks: (
    blocks: readonly ProgramBlockEditorDraftValue[],
    options?: TaskPoolInsertOptions
  ) => void;
}

type PoolTabId = 'curriculum' | 'books_resources' | 'quick_routines' | 'pool_ai';

const VALID_TYPES = new Set<string>([
  'study', 'question_practice', 'mock_exam', 'video_lesson', 'book_reading', 'revision', 'private_lesson', 'break',
]);
const WEEKDAYS: readonly ProgramDayOfWeek[] = [1, 2, 3, 4, 5];
const INPUT_CLS =
  'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none';
const CARD_ACTIVE = 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]';
const CARD_IDLE = 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 hover:border-[var(--border-strong)]';
const EMPTY_CLS = 'rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] py-6 text-center text-xs text-[var(--text-muted)]';

const toBlockType = (id: string): ProgramBlockType => (VALID_TYPES.has(id) ? (id as ProgramBlockType) : 'study');

const makeStaged = (
  partial: Pick<PersistentTaskPoolItem, 'key' | 'title' | 'blockType' | 'taskTypeId'> & Partial<PersistentTaskPoolItem>
): PersistentTaskPoolItem => ({
  levelId: null,
  subjectId: null,
  subjectTitle: null,
  topicId: null,
  topicTitle: null,
  subtopicIds: [],
  bookId: null,
  bookTitle: null,
  resourceId: null,
  resourceTitle: null,
  suggestedMinutes: null,
  suggestedQuestions: null,
  splitMode: 'auto',
  splitDays: 1,
  ...partial,
});

function routineDefaults(cfg: DynamicProgramTaskTypeConfig): { minutes: number; questions: number } {
  if (cfg.id === 'mock_exam' || cfg.requiresExamResultOnComplete) return { minutes: 135, questions: 0 };
  if (cfg.id === 'question_practice' || cfg.numericUnit === 'questions') return { minutes: 60, questions: 40 };
  if (cfg.id === 'study') return { minutes: 50, questions: 0 };
  if (cfg.id === 'book_reading' || cfg.id === 'revision') return { minutes: 30, questions: 0 };
  return { minutes: 45, questions: cfg.measurementMode === 'numeric' ? 25 : 0 };
}

const PoolSelectableRow: React.FC<{ title: string; subtitle: string; checked: boolean; onToggle: () => void }> = ({
  title,
  subtitle,
  checked,
  onToggle,
}) => (
  <button
    type="button"
    aria-pressed={checked}
    onClick={onToggle}
    className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-2 text-left transition-colors ${
      checked ? CARD_ACTIVE : CARD_IDLE
    }`}
  >
    <div className="min-w-0">
      <p className="truncate text-xs font-medium text-[var(--text-primary)]">{title}</p>
      <p className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">{subtitle}</p>
    </div>
    <span
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border ${
        checked
          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
          : 'border-[var(--border-strong)] text-transparent'
      }`}
    >
      <Check className="h-3 w-3" aria-hidden="true" />
    </span>
  </button>
);

export const TaskPoolModal: React.FC<TaskPoolModalProps> = ({
  isOpen,
  defaultDayOfWeek,
  weekDescriptor,
  coachUid,
  studentDisplayName,
  existingWeekBlocks,
  existingDayLoadMinutes,
  subjectMultipliers,
  availableTaskTypes,
  studentActiveBooks,
  studentTrackId,
  canLockBlocks,
  repetitionModel = 'daily_1_3_7_14_30',
  stagedItems,
  onChangeStagedItems,
  onClose,
  onInsertBlocks,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const [activeTab, setActiveTab] = useState<PoolTabId>('curriculum');
  const [levels, setLevels] = useState<NormalizedCurriculumLevel[]>([]);
  const [subjects, setSubjects] = useState<NormalizedCurriculumSubject[]>([]);
  const [topics, setTopics] = useState<NormalizedCurriculumTopic[]>([]);
  const [expandedTopicIds, setExpandedTopicIds] = useState<Record<string, boolean>>({});
  const [resources, setResources] = useState<NormalizedCuratedYoutubeResource[]>([]);
  const [selectedLevelId, setSelectedLevelId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [showAllTrackSubjects, setShowAllTrackSubjects] = useState(false);
  const [topicQuery, setTopicQuery] = useState('');
  const [resourceQuery, setResourceQuery] = useState('');
  const [loading, setLoading] = useState({ topics: false, resources: false });
  const [routineSeq, setRoutineSeq] = useState(1);
  const [taskTypeOverride, setTaskTypeOverride] = useState<string>('auto');
  const [defaultMinutes, setDefaultMinutes] = useState(45);
  const [defaultQuestions, setDefaultQuestions] = useState(30);
  const [lockBlocks, setLockBlocks] = useState(canLockBlocks);
  const [enableSpacedRep, setEnableSpacedRep] = useState(false);
  const [distributionMode, setDistributionMode] = useState<'single_day' | 'spread_balanced' | 'ai_distribute'>('spread_balanced');
  const [singleDay, setSingleDay] = useState<ProgramDayOfWeek>(defaultDayOfWeek);
  const [selectedDays, setSelectedDays] = useState<ProgramDayOfWeek[]>([...WEEKDAYS]);
  const [aiPreview, setAiPreview] = useState<AiPoolDistributionResponse | null>(null);
  const [aiApplyMode, setAiApplyMode] = useState<'merge' | 'replace_selected_days'>('merge');
  const [customTitle, setCustomTitle] = useState('');
  const [customTaskTypeId, setCustomTaskTypeId] = useState('question_practice');
  const [customMinutes, setCustomMinutes] = useState(45);
  const [customQuestions, setCustomQuestions] = useState(30);

  const taskTypeList = useMemo(
    () => (availableTaskTypes.length > 0 ? availableTaskTypes : Object.values(DEFAULT_PROGRAM_TASK_TYPES)),
    [availableTaskTypes]
  );
  const taskTypeById = useMemo(() => new Map(taskTypeList.map((c) => [c.id, c])), [taskTypeList]);
  const routineTaskTypes = useMemo(() => taskTypeList.filter((c) => c.countsTowardStreak !== false), [taskTypeList]);

  useEffect(() => {
    if (!isOpen) return;
    setLockBlocks(canLockBlocks);
    setSingleDay(defaultDayOfWeek);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, defaultDayOfWeek, canLockBlocks, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getDynamicCurriculumLevels()
      .then((list) => {
        if (cancelled) return;
        setLevels(list);
        setSelectedLevelId((p) => (p && list.some((l) => l.id === p) ? p : (list[0]?.id ?? '')));
      })
      .catch(() => !cancelled && setLevels([]));
    return () => { cancelled = true; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !selectedLevelId) { setSubjects([]); setSelectedSubjectId(''); return; }
    let cancelled = false;
    getDynamicCurriculumSubjects(selectedLevelId)
      .then((list) => {
        if (cancelled) return;
        const visible = studentTrackId && !showAllTrackSubjects ? filterSubjectsForStudentTrack(list, { trackId: studentTrackId }) : list;
        const finalList = visible.length > 0 ? visible : list;
        setSubjects(finalList);
        setSelectedSubjectId((p) => (p && finalList.some((s) => s.id === p) ? p : (finalList[0]?.id ?? '')));
      })
      .catch(() => !cancelled && setSubjects([]));
    return () => { cancelled = true; };
  }, [isOpen, selectedLevelId, studentTrackId, showAllTrackSubjects]);

  useEffect(() => {
    if (!isOpen || !selectedSubjectId) { setTopics([]); return; }
    let cancelled = false;
    setLoading((p) => ({ ...p, topics: true }));
    getDynamicCurriculumTopics(selectedSubjectId, { levelId: selectedLevelId || null })
      .then((list) => !cancelled && setTopics(list))
      .catch(() => !cancelled && setTopics([]))
      .finally(() => !cancelled && setLoading((p) => ({ ...p, topics: false })));
    return () => { cancelled = true; };
  }, [isOpen, selectedLevelId, selectedSubjectId]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'books_resources') return;
    let cancelled = false;
    setLoading((p) => ({ ...p, resources: true }));
    listDynamicYoutubeResources({ queryText: resourceQuery.trim() || null, limit: 40 })
      .then((list) => !cancelled && setResources(list))
      .catch(() => !cancelled && setResources([]))
      .finally(() => !cancelled && setLoading((p) => ({ ...p, resources: false })));
    return () => { cancelled = true; };
  }, [isOpen, activeTab, resourceQuery]);

  const stagedKeys = useMemo(() => new Set(stagedItems.map((i) => i.key)), [stagedItems]);
  const selectedSubject = useMemo(() => subjects.find((s) => s.id === selectedSubjectId) ?? null, [subjects, selectedSubjectId]);
  const filteredTopics = useMemo(() => {
    const q = topicQuery.trim().toLocaleLowerCase('tr-TR');
    return !q
      ? topics
      : topics.filter(
          (tp) =>
            tp.title.toLocaleLowerCase('tr-TR').includes(q) ||
            tp.subtopics.some((st) => st.title.toLocaleLowerCase('tr-TR').includes(q))
        );
  }, [topics, topicQuery]);

  const tabs = useMemo<ResponsiveTabItem<PoolTabId>[]>(() => [
    { id: 'curriculum', label: t('weeklyProgram.taskPool.tabCurriculum') },
    { id: 'books_resources', label: t('weeklyProgram.taskPool.tabBooksResources'), badge: studentActiveBooks.length > 0 ? studentActiveBooks.length : undefined },
    { id: 'quick_routines', label: t('weeklyProgram.taskPool.tabQuickRoutines') },
    { id: 'pool_ai', label: 'Havuz & AI Dağıtım', badge: stagedItems.length > 0 ? stagedItems.length : undefined },
  ], [t, studentActiveBooks.length, stagedItems.length]);

  const toggleUnique = (item: PersistentTaskPoolItem) => {
    setAiPreview(null);
    onChangeStagedItems(
      stagedItems.some((x) => x.key === item.key)
        ? stagedItems.filter((x) => x.key !== item.key)
        : [...stagedItems, item]
    );
  };

  const addRoutine = (cfg: DynamicProgramTaskTypeConfig) => {
    const d = routineDefaults(cfg);
    const seq = routineSeq;
    setRoutineSeq((n) => n + 1);
    setAiPreview(null);
    onChangeStagedItems([
      ...stagedItems,
      makeStaged({
        key: `routine:${cfg.id}:${seq}:${Date.now()}`,
        routineId: cfg.id,
        title: cfg.labelTr,
        blockType: toBlockType(cfg.id),
        taskTypeId: cfg.id,
        suggestedMinutes: d.minutes,
        suggestedQuestions: d.questions,
      }),
    ]);
  };

  const removeLastRoutine = (cfgId: string) => {
    const revIdx = [...stagedItems].reverse().findIndex((i) => i.routineId === cfgId);
    if (revIdx === -1) return;
    setAiPreview(null);
    onChangeStagedItems(stagedItems.filter((_, i) => i !== stagedItems.length - 1 - revIdx));
  };

  const handleAddCustomTask = (e: React.FormEvent) => {
    e.preventDefault();
    const title = customTitle.trim();
    if (!title) return;
    const cfg = taskTypeById.get(customTaskTypeId) ?? DEFAULT_PROGRAM_TASK_TYPES.question_practice;
    setAiPreview(null);
    onChangeStagedItems([
      ...stagedItems,
      makeStaged({
        key: `custom:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
        title,
        blockType: toBlockType(cfg.id),
        taskTypeId: cfg.id,
        suggestedMinutes: customMinutes,
        suggestedQuestions: customQuestions,
      }),
    ]);
    setCustomTitle('');
  };

  const toggleSpreadDay = (d: ProgramDayOfWeek) =>
    setSelectedDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)));

  const estimatedTotalMinutes = useMemo(
    () => stagedItems.reduce((sum, i) => sum + (i.suggestedMinutes ?? defaultMinutes), 0),
    [stagedItems, defaultMinutes]
  );

  if (!isOpen) return null;

  const isAiMode = distributionMode === 'ai_distribute' || (activeTab === 'pool_ai' && aiPreview !== null);
  const canInsert =
    stagedItems.length > 0 &&
    (isAiMode
      ? Boolean(aiPreview && aiPreview.assignments.length > 0)
      : distributionMode === 'single_day' || selectedDays.length > 0);

  const buildDraftFromItem = (
    item: PersistentTaskPoolItem,
    targetDay: ProgramDayOfWeek,
    override?: { title?: string; plannedMinutes?: number; targetQuestions?: number; coachNote?: string | null }
  ): ProgramBlockEditorDraftValue => {
    const cfg =
      taskTypeById.get(taskTypeOverride === 'auto' ? item.taskTypeId : taskTypeOverride) ??
      DEFAULT_PROGRAM_TASK_TYPES[item.blockType] ??
      DEFAULT_PROGRAM_TASK_TYPES.study;
    const blockType = toBlockType(cfg.id);
    const isBreak = blockType === 'break';
    const plannedMinutes = Math.min(360, Math.max(5, Math.trunc(override?.plannedMinutes ?? item.suggestedMinutes ?? defaultMinutes)));
    const targetQuestions =
      isBreak || cfg.measurementMode === 'boolean'
        ? 0
        : Math.min(500, Math.max(0, Math.trunc(override?.targetQuestions ?? item.suggestedQuestions ?? defaultQuestions)));
    return {
      dayOfWeek: targetDay,
      blockType,
      taskTypeId: cfg.id,
      measurementMode: cfg.measurementMode,
      weight: isBreak ? 0 : cfg.defaultWeight,
      requiresExamResultOnComplete: !isBreak && cfg.requiresExamResultOnComplete,
      title: override?.title ?? item.title,
      levelId: item.levelId,
      subjectId: item.subjectId,
      subjectTitle: item.subjectTitle,
      topicId: item.topicId,
      topicTitle: item.topicTitle,
      subtopicIds: item.subtopicIds,
      bookId: item.bookId,
      bookTitle: item.bookTitle,
      resourceId: item.resourceId,
      resourceTitle: item.resourceTitle,
      startTime: null,
      endTime: null,
      plannedMinutes,
      targetQuestions,
      lockedByCoach: canLockBlocks ? lockBlocks : false,
      spacedRepetitionEnabled: canLockBlocks && !isBreak ? enableSpacedRep : false,
      coachNote: override?.coachNote ?? null,
    };
  };

  const handleConfirmInsert = () => {
    if (!canInsert) return;

    if (isAiMode && aiPreview) {
      const itemMap = new Map(stagedItems.map((it) => [it.key, it]));
      const drafts: ProgramBlockEditorDraftValue[] = [];
      for (const a of aiPreview.assignments) {
        const src = itemMap.get(a.itemId);
        if (!src) continue;
        const title = a.totalParts > 1 ? `${src.title} (${a.partIndex}/${a.totalParts})` : src.title;
        drafts.push(
          buildDraftFromItem(src, a.dayOfWeek, {
            title,
            plannedMinutes: a.plannedMinutes,
            targetQuestions: a.targetQuestions,
            coachNote: a.note ?? null,
          })
        );
      }
      onInsertBlocks(drafts, {
        replaceSelectedDays: aiApplyMode === 'replace_selected_days' ? [...selectedDays] : undefined,
        clearPoolAfterInsert: true,
      });
      setAiPreview(null);
      return;
    }

    const dayLoads = new Map<ProgramDayOfWeek, number>(PROGRAM_DAYS_OF_WEEK.map((d) => [d, 0]));
    for (const blk of existingWeekBlocks) {
      if (blk.blockType !== 'break' && blk.status !== 'carried_over') {
        dayLoads.set(blk.dayOfWeek, (dayLoads.get(blk.dayOfWeek) ?? 0) + Math.max(0, blk.plannedMinutes));
      }
    }
    const spreadPool = [...selectedDays].sort((a, b) => a - b);
    const drafts: ProgramBlockEditorDraftValue[] = [];

    for (const item of stagedItems) {
      const splitCount =
        distributionMode === 'spread_balanced' && item.splitMode === 'manual' && item.splitDays > 1 && spreadPool.length > 1
          ? Math.min(item.splitDays, spreadPool.length)
          : 1;

      if (splitCount > 1) {
        const totalMin = Math.max(splitCount * 10, item.suggestedMinutes ?? defaultMinutes);
        const totalQ = Math.max(0, item.suggestedQuestions ?? defaultQuestions);
        const baseM = Math.max(10, Math.floor(totalMin / splitCount));
        const remM = totalMin - baseM * splitCount;
        const baseQ = Math.floor(totalQ / splitCount);
        const remQ = totalQ % splitCount;

        const chosenDays = [...spreadPool]
          .sort((a, b) => (dayLoads.get(a) ?? 0) - (dayLoads.get(b) ?? 0))
          .slice(0, splitCount)
          .sort((a, b) => a - b);

        chosenDays.forEach((dow, idx) => {
          const partMin = baseM + (idx < remM ? 1 : 0);
          const partQ = totalQ > 0 ? baseQ + (idx < remQ ? 1 : 0) : 0;
          dayLoads.set(dow, (dayLoads.get(dow) ?? 0) + partMin);
          drafts.push(
            buildDraftFromItem(item, dow, {
              title: `${item.title} (${idx + 1}/${splitCount})`,
              plannedMinutes: partMin,
              targetQuestions: partQ,
            })
          );
        });
      } else {
        const targetDay =
          distributionMode === 'spread_balanced' && spreadPool.length > 0
            ? spreadPool.reduce((best, cand) => ((dayLoads.get(cand) ?? 0) < (dayLoads.get(best) ?? 0) ? cand : best), spreadPool[0])
            : singleDay;
        const mins = item.suggestedMinutes ?? defaultMinutes;
        dayLoads.set(targetDay, (dayLoads.get(targetDay) ?? 0) + mins);
        drafts.push(buildDraftFromItem(item, targetDay));
      }
    }

    onInsertBlocks(drafts, { clearPoolAfterInsert: true });
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-2.5 sm:p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 id={headingId} className="truncate text-base font-semibold text-[var(--text-primary)]">
              {t('weeklyProgram.taskPool.title')}
            </h2>
            {stagedItems.length > 0 && (
              <span className="rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
                {stagedItems.length} görev havuzda
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('weeklyProgram.editor.closeAria')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="border-b border-[var(--border-subtle)] px-5 py-2.5">
          <ResponsiveTabs
            tabs={tabs}
            activeTab={activeTab}
            onChange={(tab) => {
              setActiveTab(tab);
              if (tab === 'pool_ai') setDistributionMode('ai_distribute');
            }}
            ariaLabel={t('weeklyProgram.taskPool.title')}
            variant="pills"
            mobileMode="scroll"
            size="sm"
            idPrefix="wp-task-pool"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3.5 min-w-0">
          {activeTab === 'curriculum' && (
            <div className="flex flex-col gap-3 min-w-0">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select value={selectedLevelId} onChange={(e) => setSelectedLevelId(e.target.value)} className={INPUT_CLS}>
                  {levels.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
                </select>
                <select value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)} className={INPUT_CLS}>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                </select>
                <div className="relative min-w-0">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  <input
                    type="text"
                    value={topicQuery}
                    onChange={(e) => setTopicQuery(e.target.value)}
                    placeholder={t('weeklyProgram.taskPool.searchPlaceholder')}
                    className={`${INPUT_CLS} pl-8`}
                  />
                </div>
              </div>
              {studentTrackId && (
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer self-start">
                  <input
                    type="checkbox"
                    checked={showAllTrackSubjects}
                    onChange={(e) => setShowAllTrackSubjects(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                  />
                  <span>{t('weeklyProgram.taskPool.allTrackSubjectsToggle')}</span>
                </label>
              )}
              {loading.topics ? (
                <div className="flex items-center justify-center py-8 text-xs text-[var(--text-muted)] gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{t('weeklyProgram.board.loadingAria')}</span>
                </div>
              ) : filteredTopics.length === 0 ? (
                <p className={EMPTY_CLS}>{t('weeklyProgram.taskPool.emptyTopics')}</p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {filteredTopics.map((tp) => {
                    const isTopicChecked = stagedKeys.has(`topic:${tp.id}`);
                    const hasSubtopics = tp.subtopics.length > 0;
                    const isExpanded = Boolean(expandedTopicIds[tp.id]);
                    return (
                      <div key={tp.id} className="flex flex-col gap-1 min-w-0">
                        <div className="flex items-stretch gap-1">
                          <div className="min-w-0 flex-1">
                            <PoolSelectableRow
                              title={tp.title}
                              subtitle={`${tp.estimatedMinutes ?? defaultMinutes} dk${hasSubtopics ? ` · ${tp.subtopics.length} alt konu` : ''}`}
                              checked={isTopicChecked}
                              onToggle={() =>
                                toggleUnique(
                                  makeStaged({
                                    key: `topic:${tp.id}`,
                                    title: selectedSubject ? `${selectedSubject.title} • ${tp.title}` : tp.title,
                                    blockType: 'study',
                                    taskTypeId: 'study',
                                    levelId: selectedLevelId || null,
                                    subjectId: selectedSubject?.id ?? null,
                                    subjectTitle: selectedSubject?.title ?? null,
                                    topicId: tp.id,
                                    topicTitle: tp.title,
                                    suggestedMinutes: tp.estimatedMinutes,
                                  })
                                )
                              }
                            />
                          </div>
                          {hasSubtopics && (
                            <button
                              type="button"
                              onClick={() => setExpandedTopicIds((prev) => ({ ...prev, [tp.id]: !prev[tp.id] }))}
                              aria-label="Alt konuları aç/kapat"
                              className="inline-flex w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                            >
                              {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            </button>
                          )}
                        </div>
                        {hasSubtopics && isExpanded && (
                          <div className="ml-3 flex flex-col gap-1 border-l border-[var(--border-subtle)] pl-2.5">
                            {tp.subtopics.map((st) => {
                              const stKey = `subtopic:${tp.id}:${st.id}`;
                              const checked = stagedKeys.has(stKey);
                              return (
                                <PoolSelectableRow
                                  key={st.id}
                                  title={st.title}
                                  subtitle={`Alt konu · ${tp.title}`}
                                  checked={checked}
                                  onToggle={() =>
                                    toggleUnique(
                                      makeStaged({
                                        key: stKey,
                                        title: selectedSubject ? `${selectedSubject.title} • ${st.title}` : st.title,
                                        blockType: 'study',
                                        taskTypeId: 'study',
                                        levelId: selectedLevelId || null,
                                        subjectId: selectedSubject?.id ?? null,
                                        subjectTitle: selectedSubject?.title ?? null,
                                        topicId: tp.id,
                                        topicTitle: tp.title,
                                        subtopicIds: [st.id],
                                        suggestedMinutes: 35,
                                      })
                                    )
                                  }
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'books_resources' && (
            <div className="flex flex-col gap-4 min-w-0">
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <BookMarked className="h-3.5 w-3.5 text-[var(--accent-warm)]" />
                  <span>{t('weeklyProgram.taskPool.booksSectionTitle')}</span>
                </h3>
                {studentActiveBooks.length === 0 ? (
                  <p className={EMPTY_CLS}>{t('weeklyProgram.taskPool.emptyBooks')}</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {studentActiveBooks.map((bk) => (
                      <PoolSelectableRow
                        key={bk.id}
                        title={bk.title}
                        subtitle={[bk.subjectTitle, bk.publisher, typeof bk.progressPercent === 'number' ? `%${Math.round(bk.progressPercent)}` : null].filter(Boolean).join(' · ')}
                        checked={stagedKeys.has(`book:${bk.id}`)}
                        onToggle={() =>
                          toggleUnique(
                            makeStaged({
                              key: `book:${bk.id}`,
                              title: bk.subjectTitle ? `${bk.subjectTitle} • ${bk.title}` : bk.title,
                              blockType: 'question_practice',
                              taskTypeId: 'question_practice',
                              subjectId: bk.subjectId,
                              subjectTitle: bk.subjectTitle,
                              bookId: bk.id,
                              bookTitle: bk.title,
                            })
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Sanal / Planlanan Kitaplar */}
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>Sanal / Planlanan Kitaplar (Henüz Satın Alınmamış Kaynaklar)</span>
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {VIRTUAL_BOOK_TIERS.map((tier) => {
                    const vb = buildVirtualBookOption(tier.tier, selectedSubject?.title ?? null);
                    const vKey = `vbook:${vb.id}:${selectedSubject?.id ?? 'genel'}`;
                    return (
                      <PoolSelectableRow
                        key={vKey}
                        title={vb.title}
                        subtitle="Sanal kitap — fiziksel kitap takibine yazılmaz, tekrar planında yer tutar"
                        checked={stagedKeys.has(vKey)}
                        onToggle={() =>
                          toggleUnique(
                            makeStaged({
                              key: vKey,
                              title: selectedSubject ? `${selectedSubject.title} • ${vb.title}` : vb.title,
                              blockType: 'question_practice',
                              taskTypeId: 'question_practice',
                              subjectId: selectedSubject?.id ?? null,
                              subjectTitle: selectedSubject?.title ?? null,
                              bookId: vb.id,
                              bookTitle: vb.title,
                              suggestedMinutes: 50,
                              suggestedQuestions: 40,
                            })
                          )
                        }
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <PlayCircle className="h-3.5 w-3.5 text-[var(--status-info)]" />
                    <span>{t('weeklyProgram.taskPool.youtubeSectionTitle')}</span>
                  </h3>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={resourceQuery}
                      onChange={(e) => setResourceQuery(e.target.value)}
                      placeholder={t('weeklyProgram.taskPool.searchPlaceholder')}
                      className={`${INPUT_CLS} pl-8`}
                    />
                  </div>
                </div>
                {loading.resources ? (
                  <div className="flex items-center justify-center py-6 text-xs text-[var(--text-muted)] gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t('weeklyProgram.board.loadingAria')}</span>
                  </div>
                ) : resources.length === 0 ? (
                  <p className={EMPTY_CLS}>{t('weeklyProgram.taskPool.emptyResources')}</p>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {resources.map((res) => {
                      const full = `${res.channelName} — ${res.title}`;
                      return (
                        <PoolSelectableRow
                          key={res.id}
                          title={res.title}
                          subtitle={[res.channelName, res.subjectTitle, res.videoCount ? `${res.videoCount} video` : null].filter(Boolean).join(' · ')}
                          checked={stagedKeys.has(`yt:${res.id}`)}
                          onToggle={() =>
                            toggleUnique(
                              makeStaged({
                                key: `yt:${res.id}`,
                                title: full,
                                blockType: 'video_lesson',
                                taskTypeId: 'video_lesson',
                                subjectId: res.subjectId,
                                subjectTitle: res.subjectTitle,
                                resourceId: res.id,
                                resourceTitle: full,
                                suggestedMinutes: 45,
                                suggestedQuestions: 0,
                              })
                            )
                          }
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'quick_routines' && (
            <div className="flex flex-col gap-4 min-w-0">
              <form onSubmit={handleAddCustomTask} className="grid grid-cols-1 gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 p-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">Özel Görev Başlığı</label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="Örn: TYT Matematik Deneme Analizi"
                    className={INPUT_CLS}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">Görev Türü</label>
                  <select value={customTaskTypeId} onChange={(e) => setCustomTaskTypeId(e.target.value)} className={INPUT_CLS}>
                    {taskTypeList.map((c) => <option key={c.id} value={c.id}>{c.labelTr}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-1">
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">dk</label>
                  <input type="number" min={5} max={360} value={customMinutes} onChange={(e) => setCustomMinutes(Math.max(5, Number(e.target.value) || 45))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
                <div className="sm:col-span-1">
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">soru</label>
                  <input type="number" min={0} max={500} value={customQuestions} onChange={(e) => setCustomQuestions(Math.max(0, Number(e.target.value) || 0))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
                <div className="flex items-end sm:col-span-2">
                  <button type="submit" disabled={!customTitle.trim()} className="inline-flex h-8 w-full items-center justify-center gap-1 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50">
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Havuza Ekle</span>
                  </button>
                </div>
              </form>

              <p className="text-xs text-[var(--text-muted)]">{t('weeklyProgram.taskPool.routinesHint')}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {routineTaskTypes.map((cfg) => {
                  const def = routineDefaults(cfg);
                  const count = stagedItems.filter((i) => i.routineId === cfg.id).length;
                  return (
                    <div key={cfg.id} className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 ${count > 0 ? CARD_ACTIVE : CARD_IDLE}`}>
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                          {cfg.requiresExamResultOnComplete ? (
                            <Sparkles className="h-3.5 w-3.5 text-[var(--accent-warm)] shrink-0" />
                          ) : (
                            <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                          )}
                          <span className="truncate">{cfg.labelTr}</span>
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {def.minutes} dk{def.questions > 0 ? ` · ${def.questions} soru` : ''} · {cfg.defaultWeight.toFixed(1)}x
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {count > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => removeLastRoutine(cfg.id)}
                              aria-label={t('weeklyProgram.taskPool.clearSelection')}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-semibold text-[var(--accent-primary)] tabular-nums">{count}</span>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => addRoutine(cfg)}
                          className="inline-flex h-7 items-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'pool_ai' && (
            <TaskPoolAiPanel
              coachUid={coachUid}
              studentDisplayName={studentDisplayName}
              weekDescriptor={weekDescriptor}
              existingDayLoadMinutes={existingDayLoadMinutes}
              subjectMultipliers={subjectMultipliers}
              stagedItems={stagedItems}
              selectedDays={selectedDays}
              defaultMinutes={defaultMinutes}
              defaultQuestions={defaultQuestions}
              aiPreview={aiPreview}
              aiApplyMode={aiApplyMode}
              onChangeAiPreview={setAiPreview}
              onChangeAiApplyMode={setAiApplyMode}
              onUpdateItem={(key, patch) =>
                onChangeStagedItems(stagedItems.map((it) => (it.key === key ? { ...it, ...patch } : it)))
              }
              onRemoveItem={(key) => onChangeStagedItems(stagedItems.filter((it) => it.key !== key))}
              onToggleTargetDay={toggleSpreadDay}
            />
          )}
        </div>

        <section className="flex flex-col gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/55 px-5 py-3 min-w-0">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                {t('weeklyProgram.taskPool.batchSettingsTitle')}
              </label>
              <select value={taskTypeOverride} onChange={(e) => setTaskTypeOverride(e.target.value)} className={INPUT_CLS}>
                <option value="auto">{t('weeklyProgram.taskPool.taskTypeAuto')}</option>
                {taskTypeList.map((c) => <option key={c.id} value={c.id}>{c.labelTr}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  {t('weeklyProgram.taskPool.defaultMinutesLabel')}
                </label>
                <input
                  type="number"
                  min={5}
                  max={360}
                  value={defaultMinutes}
                  onChange={(e) => setDefaultMinutes(Math.min(360, Math.max(5, Number(e.target.value) || 45)))}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  {t('weeklyProgram.taskPool.defaultQuestionsLabel')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={defaultQuestions}
                  onChange={(e) => setDefaultQuestions(Math.min(500, Math.max(0, Number(e.target.value) || 0)))}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
            </div>
            {canLockBlocks && (
              <div className="flex flex-col justify-center gap-1.5 text-xs text-[var(--text-primary)]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={lockBlocks} onChange={(e) => setLockBlocks(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" />
                  <span>{t('weeklyProgram.editor.lockByCoachLabel')}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={enableSpacedRep} onChange={(e) => setEnableSpacedRep(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" />
                  <Repeat className="h-3 w-3 text-[var(--accent-primary)]" />
                  <span>
                    {repetitionModel === 'milestone_4w_12w'
                      ? 'Tekrar Planı (4. & 12. Hafta)'
                      : t('weeklyProgram.block.spacedRepetitionEnabledBadge')}
                  </span>
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">{t('weeklyProgram.taskPool.distributionLabel')}:</span>
              <button
                type="button"
                onClick={() => setDistributionMode('single_day')}
                className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium ${
                  distributionMode === 'single_day'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {t('weeklyProgram.taskPool.modeSingleDay')}
              </button>
              <button
                type="button"
                onClick={() => setDistributionMode('spread_balanced')}
                className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium ${
                  distributionMode === 'spread_balanced'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {t('weeklyProgram.taskPool.modeSpreadBalanced')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDistributionMode('ai_distribute');
                  setActiveTab('pool_ai');
                }}
                className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium ${
                  distributionMode === 'ai_distribute'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Yapay Zekâ (AI) Dağıt</span>
              </button>
            </div>

            {distributionMode !== 'ai_distribute' && (
              <div className="flex flex-wrap items-center gap-1" aria-label={t('weeklyProgram.taskPool.selectTargetDaysLabel')}>
                {weekDescriptor.days.map((d) => {
                  const realDow = getDayOfWeekFromIsoDate(d.dateIso);
                  const active = distributionMode === 'single_day' ? singleDay === d.dayOfWeek : selectedDays.includes(d.dayOfWeek);
                  return (
                    <button
                      key={d.dayOfWeek}
                      type="button"
                      aria-pressed={active}
                      onClick={() => (distributionMode === 'single_day' ? setSingleDay(d.dayOfWeek) : toggleSpreadDay(d.dayOfWeek))}
                      className={`h-7 rounded-[var(--radius-sm)] border px-2 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {t(`weeklyProgram.daysShort.${realDow}`)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-5 py-3">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="font-medium text-[var(--text-primary)] tabular-nums">
              {t('weeklyProgram.taskPool.selectedCount', { count: stagedItems.length, minutes: estimatedTotalMinutes })}
            </span>
            {stagedItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChangeStagedItems([]);
                  setAiPreview(null);
                }}
                className="text-xs font-medium text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
              >
                Havuzu Temizle
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Sakla ve Kapat
            </button>
            <button
              type="button"
              disabled={!canInsert}
              onClick={handleConfirmInsert}
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isAiMode
                  ? `Program Tahtasına Uygula (${aiPreview?.assignments.length ?? 0})`
                  : t('weeklyProgram.taskPool.insertButton', { count: stagedItems.length })}
              </span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
