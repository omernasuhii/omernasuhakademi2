// FILE: src/components/program/task-pool/useTaskPoolController.ts
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import type {
  NormalizedCurriculumLevel,
  NormalizedCurriculumSubject,
  NormalizedCurriculumTopic,
} from '@/lib/utils/legacy-curriculum-normalizer';
import type { NormalizedCuratedYoutubeResource } from '@/lib/utils/legacy-youtube-tercih-normalizer';
import {
  DEFAULT_PROGRAM_TASK_TYPES,
  type DynamicProgramTaskTypeConfig,
  type ExtendedWeeklyProgramBlock,
} from '@/lib/utils/program-calculations';
import {
  PROGRAM_DAYS_OF_WEEK,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';
import type { ProgramBlockEditorDraftValue } from '../ProgramBlockEditorModal';
import type { TaskPoolInsertOptions } from '../TaskPoolModal';

export type TaskPoolTabId = 'curriculum' | 'books_resources' | 'quick_routines' | 'pool_ai';
export type TaskPoolDistributionMode = 'single_day' | 'spread_balanced' | 'ai_distribute';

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

const DEFAULT_WEEKDAYS: readonly ProgramDayOfWeek[] = [1, 2, 3, 4, 5];

export function toProgramBlockType(id: string): ProgramBlockType {
  return VALID_BLOCK_TYPES.has(id) ? (id as ProgramBlockType) : 'study';
}

export function createStagedTaskItem(
  partial: Pick<PersistentTaskPoolItem, 'key' | 'title' | 'blockType' | 'taskTypeId'> &
    Partial<PersistentTaskPoolItem>
): PersistentTaskPoolItem {
  return {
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
  };
}

export function getRoutineDefaultTargets(cfg: DynamicProgramTaskTypeConfig): {
  minutes: number;
  questions: number;
} {
  if (cfg.id === 'mock_exam' || cfg.requiresExamResultOnComplete) {
    return { minutes: 135, questions: 0 };
  }
  if (cfg.id === 'question_practice' || cfg.numericUnit === 'questions') {
    return { minutes: 60, questions: 40 };
  }
  if (cfg.id === 'study') {
    return { minutes: 50, questions: 0 };
  }
  if (cfg.id === 'book_reading' || cfg.id === 'revision') {
    return { minutes: 30, questions: 0 };
  }
  return { minutes: 45, questions: cfg.measurementMode === 'numeric' ? 25 : 0 };
}

export interface UseTaskPoolControllerArgs {
  isActive: boolean;
  defaultDayOfWeek: ProgramDayOfWeek;
  existingWeekBlocks: readonly ExtendedWeeklyProgramBlock[];
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
  studentTrackId?: string | null;
  canLockBlocks: boolean;
  stagedItems: readonly PersistentTaskPoolItem[];
  onChangeStagedItems: (next: PersistentTaskPoolItem[]) => void;
  onInsertBlocks: (
    blocks: readonly ProgramBlockEditorDraftValue[],
    options?: TaskPoolInsertOptions
  ) => void;
  keepPanelOpenOnInsert?: boolean;
}

export function useTaskPoolController({
  isActive,
  defaultDayOfWeek,
  existingWeekBlocks,
  availableTaskTypes,
  studentTrackId,
  canLockBlocks,
  stagedItems,
  onChangeStagedItems,
  onInsertBlocks,
  keepPanelOpenOnInsert = false,
}: UseTaskPoolControllerArgs) {
  const [activeTab, setActiveTab] = useState<TaskPoolTabId>('curriculum');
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
  const [distributionMode, setDistributionMode] = useState<TaskPoolDistributionMode>('spread_balanced');
  const [singleDay, setSingleDay] = useState<ProgramDayOfWeek>(defaultDayOfWeek);
  const [selectedDays, setSelectedDays] = useState<ProgramDayOfWeek[]>([...DEFAULT_WEEKDAYS]);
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
  const routineTaskTypes = useMemo(
    () => taskTypeList.filter((c) => c.countsTowardStreak !== false),
    [taskTypeList]
  );

  useEffect(() => {
    setLockBlocks(canLockBlocks);
  }, [canLockBlocks]);

  useEffect(() => {
    if (!isActive) return;
    let cancelled = false;
    getDynamicCurriculumLevels()
      .then((list) => {
        if (cancelled) return;
        setLevels(list);
        setSelectedLevelId((prev) => (prev && list.some((l) => l.id === prev) ? prev : (list[0]?.id ?? '')));
      })
      .catch(() => {
        if (!cancelled) setLevels([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isActive]);

  useEffect(() => {
    if (!isActive || !selectedLevelId) {
      setSubjects([]);
      setSelectedSubjectId('');
      return;
    }
    let cancelled = false;
    getDynamicCurriculumSubjects(selectedLevelId)
      .then((list) => {
        if (cancelled) return;
        const visible =
          studentTrackId && !showAllTrackSubjects
            ? filterSubjectsForStudentTrack(list, { trackId: studentTrackId })
            : list;
        const finalList = visible.length > 0 ? visible : list;
        setSubjects(finalList);
        setSelectedSubjectId((prev) =>
          prev && finalList.some((s) => s.id === prev) ? prev : (finalList[0]?.id ?? '')
        );
      })
      .catch(() => {
        if (!cancelled) setSubjects([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isActive, selectedLevelId, studentTrackId, showAllTrackSubjects]);

  useEffect(() => {
    if (!isActive || !selectedSubjectId) {
      setTopics([]);
      return;
    }
    let cancelled = false;
    setLoading((prev) => ({ ...prev, topics: true }));
    getDynamicCurriculumTopics(selectedSubjectId, { levelId: selectedLevelId || null })
      .then((list) => {
        if (!cancelled) setTopics(list);
      })
      .catch(() => {
        if (!cancelled) setTopics([]);
      })
      .finally(() => {
        if (!cancelled) setLoading((prev) => ({ ...prev, topics: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [isActive, selectedLevelId, selectedSubjectId]);

  useEffect(() => {
    if (!isActive || activeTab !== 'books_resources') return;
    let cancelled = false;
    setLoading((prev) => ({ ...prev, resources: true }));
    listDynamicYoutubeResources({ queryText: resourceQuery.trim() || null, limit: 40 })
      .then((list) => {
        if (!cancelled) setResources(list);
      })
      .catch(() => {
        if (!cancelled) setResources([]);
      })
      .finally(() => {
        if (!cancelled) setLoading((prev) => ({ ...prev, resources: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [isActive, activeTab, resourceQuery]);

  const stagedKeys = useMemo(() => new Set(stagedItems.map((i) => i.key)), [stagedItems]);
  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) ?? null,
    [subjects, selectedSubjectId]
  );

  const filteredTopics = useMemo(() => {
    const q = topicQuery.trim().toLocaleLowerCase('tr-TR');
    if (!q) return topics;
    return topics.filter(
      (tp) =>
        tp.title.toLocaleLowerCase('tr-TR').includes(q) ||
        tp.subtopics.some((st) => st.title.toLocaleLowerCase('tr-TR').includes(q))
    );
  }, [topics, topicQuery]);

  const estimatedTotalMinutes = useMemo(
    () => stagedItems.reduce((sum, i) => sum + (i.suggestedMinutes ?? defaultMinutes), 0),
    [stagedItems, defaultMinutes]
  );

  const toggleTopicExpanded = useCallback((topicId: string) => {
    setExpandedTopicIds((prev) => ({ ...prev, [topicId]: !prev[topicId] }));
  }, []);

  const toggleUnique = useCallback(
    (item: PersistentTaskPoolItem) => {
      setAiPreview(null);
      onChangeStagedItems(
        stagedItems.some((x) => x.key === item.key)
          ? stagedItems.filter((x) => x.key !== item.key)
          : [...stagedItems, item]
      );
    },
    [stagedItems, onChangeStagedItems]
  );

  const buildRoutineStagedItem = useCallback(
    (cfg: DynamicProgramTaskTypeConfig): PersistentTaskPoolItem => {
      const defaults = getRoutineDefaultTargets(cfg);
      const seq = routineSeq;
      setRoutineSeq((n) => n + 1);
      return createStagedTaskItem({
        key: `routine:${cfg.id}:${seq}:${Date.now()}`,
        routineId: cfg.id,
        title: cfg.labelTr,
        blockType: toProgramBlockType(cfg.id),
        taskTypeId: cfg.id,
        suggestedMinutes: defaults.minutes,
        suggestedQuestions: defaults.questions,
      });
    },
    [routineSeq]
  );

  const addRoutine = useCallback(
    (cfg: DynamicProgramTaskTypeConfig) => {
      const item = buildRoutineStagedItem(cfg);
      setAiPreview(null);
      onChangeStagedItems([...stagedItems, item]);
    },
    [buildRoutineStagedItem, stagedItems, onChangeStagedItems]
  );

  const removeLastRoutine = useCallback(
    (cfgId: string) => {
      const revIdx = [...stagedItems].reverse().findIndex((i) => i.routineId === cfgId);
      if (revIdx === -1) return;
      setAiPreview(null);
      onChangeStagedItems(stagedItems.filter((_, i) => i !== stagedItems.length - 1 - revIdx));
    },
    [stagedItems, onChangeStagedItems]
  );

  const buildCustomStagedItem = useCallback((): PersistentTaskPoolItem | null => {
    const title = customTitle.trim();
    if (!title) return null;
    const cfg = taskTypeById.get(customTaskTypeId) ?? DEFAULT_PROGRAM_TASK_TYPES.question_practice;
    return createStagedTaskItem({
      key: `custom:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
      title,
      blockType: toProgramBlockType(cfg.id),
      taskTypeId: cfg.id,
      suggestedMinutes: customMinutes,
      suggestedQuestions: customQuestions,
    });
  }, [customTitle, customTaskTypeId, customMinutes, customQuestions, taskTypeById]);

  const handleAddCustomTask = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const item = buildCustomStagedItem();
      if (!item) return;
      setAiPreview(null);
      onChangeStagedItems([...stagedItems, item]);
      setCustomTitle('');
    },
    [buildCustomStagedItem, stagedItems, onChangeStagedItems]
  );

  const toggleSpreadDay = useCallback((d: ProgramDayOfWeek) => {
    setSelectedDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)
    );
  }, []);

  const buildDraftFromItem = useCallback(
    (
      item: PersistentTaskPoolItem,
      targetDay: ProgramDayOfWeek,
      override?: {
        title?: string;
        plannedMinutes?: number;
        targetQuestions?: number;
        coachNote?: string | null;
        splitIndex?: number | null;
        totalSplits?: number | null;
      }
    ): ProgramBlockEditorDraftValue => {
      const cfg =
        taskTypeById.get(taskTypeOverride === 'auto' ? item.taskTypeId : taskTypeOverride) ??
        DEFAULT_PROGRAM_TASK_TYPES[item.blockType] ??
        DEFAULT_PROGRAM_TASK_TYPES.study;
      const blockType = toProgramBlockType(cfg.id);
      const isBreak = blockType === 'break';
      const plannedMinutes = Math.min(
        360,
        Math.max(5, Math.trunc(override?.plannedMinutes ?? item.suggestedMinutes ?? defaultMinutes))
      );
      const targetQuestions =
        isBreak || cfg.measurementMode === 'boolean'
          ? 0
          : Math.min(
              500,
              Math.max(0, Math.trunc(override?.targetQuestions ?? item.suggestedQuestions ?? defaultQuestions))
            );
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
        videoId: item.videoId ?? null,
        videoUrl: item.videoUrl ?? null,
        channelTitle: item.channelTitle ?? null,
        splitIndex: override?.splitIndex ?? null,
        totalSplits: override?.totalSplits ?? null,
        startTime: null,
        endTime: null,
        plannedMinutes,
        targetQuestions,
        lockedByCoach: canLockBlocks ? lockBlocks : false,
        spacedRepetitionEnabled: canLockBlocks && !isBreak ? enableSpacedRep : false,
        coachNote: override?.coachNote ?? null,
      };
    },
    [taskTypeById, taskTypeOverride, defaultMinutes, defaultQuestions, canLockBlocks, lockBlocks, enableSpacedRep]
  );

  const handleQuickInsertItem = useCallback(
    (item: PersistentTaskPoolItem, targetDay?: ProgramDayOfWeek) => {
      const day = targetDay ?? singleDay;
      const draft = buildDraftFromItem(item, day);
      onInsertBlocks([draft], {
        clearPoolAfterInsert: false,
        keepPanelOpen: keepPanelOpenOnInsert,
      });
    },
    [singleDay, buildDraftFromItem, onInsertBlocks, keepPanelOpenOnInsert]
  );

  const handleQuickInsertCustomTask = useCallback(
    (targetDay?: ProgramDayOfWeek) => {
      const item = buildCustomStagedItem();
      if (!item) return;
      handleQuickInsertItem(item, targetDay);
      setCustomTitle('');
    },
    [buildCustomStagedItem, handleQuickInsertItem]
  );

  const isAiMode = distributionMode === 'ai_distribute' || (activeTab === 'pool_ai' && aiPreview !== null);
  const canInsert =
    stagedItems.length > 0 &&
    (isAiMode
      ? Boolean(aiPreview && aiPreview.assignments.length > 0)
      : distributionMode === 'single_day' || selectedDays.length > 0);

  const handleConfirmInsert = useCallback(() => {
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
            splitIndex: a.totalParts > 1 ? a.partIndex : null,
            totalSplits: a.totalParts > 1 ? a.totalParts : null,
          })
        );
      }
      onInsertBlocks(drafts, {
        replaceSelectedDays: aiApplyMode === 'replace_selected_days' ? [...selectedDays] : undefined,
        clearPoolAfterInsert: true,
        keepPanelOpen: keepPanelOpenOnInsert,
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
        distributionMode === 'spread_balanced' &&
        item.splitMode === 'manual' &&
        item.splitDays > 1 &&
        spreadPool.length > 1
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
              splitIndex: idx + 1,
              totalSplits: splitCount,
            })
          );
        });
      } else {
        const targetDay =
          distributionMode === 'spread_balanced' && spreadPool.length > 0
            ? spreadPool.reduce(
                (best, cand) => ((dayLoads.get(cand) ?? 0) < (dayLoads.get(best) ?? 0) ? cand : best),
                spreadPool[0]
              )
            : singleDay;
        const mins = item.suggestedMinutes ?? defaultMinutes;
        dayLoads.set(targetDay, (dayLoads.get(targetDay) ?? 0) + mins);
        drafts.push(buildDraftFromItem(item, targetDay));
      }
    }

    onInsertBlocks(drafts, {
      clearPoolAfterInsert: true,
      keepPanelOpen: keepPanelOpenOnInsert,
    });
  }, [
    canInsert,
    isAiMode,
    aiPreview,
    stagedItems,
    buildDraftFromItem,
    onInsertBlocks,
    aiApplyMode,
    selectedDays,
    keepPanelOpenOnInsert,
    existingWeekBlocks,
    distributionMode,
    defaultMinutes,
    defaultQuestions,
    singleDay,
  ]);

  const clearPool = useCallback(() => {
    onChangeStagedItems([]);
    setAiPreview(null);
  }, [onChangeStagedItems]);

  return {
    activeTab,
    setActiveTab,
    levels,
    subjects,
    topics,
    filteredTopics,
    expandedTopicIds,
    toggleTopicExpanded,
    resources,
    selectedLevelId,
    setSelectedLevelId,
    selectedSubjectId,
    setSelectedSubjectId,
    selectedSubject,
    showAllTrackSubjects,
    setShowAllTrackSubjects,
    topicQuery,
    setTopicQuery,
    resourceQuery,
    setResourceQuery,
    loading,
    taskTypeList,
    routineTaskTypes,
    taskTypeOverride,
    setTaskTypeOverride,
    defaultMinutes,
    setDefaultMinutes,
    defaultQuestions,
    setDefaultQuestions,
    lockBlocks,
    setLockBlocks,
    enableSpacedRep,
    setEnableSpacedRep,
    distributionMode,
    setDistributionMode,
    singleDay,
    setSingleDay,
    selectedDays,
    toggleSpreadDay,
    aiPreview,
    setAiPreview,
    aiApplyMode,
    setAiApplyMode,
    customTitle,
    setCustomTitle,
    customTaskTypeId,
    setCustomTaskTypeId,
    customMinutes,
    setCustomMinutes,
    customQuestions,
    setCustomQuestions,
    stagedKeys,
    estimatedTotalMinutes,
    isAiMode,
    canInsert,
    toggleUnique,
    buildRoutineStagedItem,
    addRoutine,
    removeLastRoutine,
    handleAddCustomTask,
    handleQuickInsertItem,
    handleQuickInsertCustomTask,
    handleConfirmInsert,
    clearPool,
  };
}

export type TaskPoolControllerState = ReturnType<typeof useTaskPoolController>;
