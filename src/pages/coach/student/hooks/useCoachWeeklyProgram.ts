// FILE: src/pages/coach/student/hooks/useCoachWeeklyProgram.ts
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from '@/components/ui';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  coachPortfolioService,
  type CoachStudent360Bundle,
} from '@/lib/services/coach-portfolio.service';
import {
  copyPreviousWeekToDraft,
  extractCoachNoteFromProgram,
  formatIsoDateKey,
  getMondayOfWeek,
  getWeekDailyPrograms,
  getWeekDateKeys,
  publishWeekProgram,
  saveCoachDraftDay,
  shiftWeekMonday,
} from '@/lib/services/daily-program.service';
import { curriculumService } from '@/lib/services/curriculum.service';
import {
  listEnrichedStudentBooks,
  type EnrichedStudentBook,
} from '@/lib/services/student-books.service';
import { PROVIDER_ROLES } from '@/lib/types/constants';
import type {
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
  CurriculumTopicDoc,
  DailyProgramDoc,
  DailyProgramTask,
} from '@/lib/types/domains/academic';

export function useCoachWeeklyProgram(studentId: string) {
  const { t } = useI18nStore();
  const { firebaseUser, profile, claims } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [mondayKey, setMondayKey] = useState<string>(() => getMondayOfWeek(new Date()));
  const weekDateKeys = useMemo(() => getWeekDateKeys(mondayKey), [mondayKey]);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() =>
    formatIsoDateKey(new Date())
  );
  const [programsByDate, setProgramsByDate] = useState<
    Record<string, DailyProgramDoc | null>
  >({});

  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [topicsBySubject, setTopicsBySubject] = useState<
    Record<string, CurriculumTopicDoc[]>
  >({});
  const [taskTypes, setTaskTypes] = useState<CurriculumTaskTypeDoc[]>([]);
  const [studentBooks, setStudentBooks] = useState<EnrichedStudentBook[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [coachNoteDraft, setCoachNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isCopying, setIsCopying] = useState(false);

  const loadEditorData = useCallback(async () => {
    if (!coachId || !studentId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const summary = await coachPortfolioService.getCoachStudent360Summary(
        coachId,
        studentId,
        claims.isSuperAdmin
      );
      setBundle(summary);
      if (!summary.access.allowed) {
        setIsLoading(false);
        return;
      }

      const [weekMap, fetchedSubjects, fetchedTaskTypes, booksData] =
        await Promise.all([
          getWeekDailyPrograms(studentId, weekDateKeys),
          curriculumService.listSubjects({ activeOnly: true }),
          curriculumService.listTaskTypes({ activeOnly: true }),
          listEnrichedStudentBooks(studentId),
        ]);

      setProgramsByDate(weekMap);
      setSubjects(fetchedSubjects);
      setTaskTypes(fetchedTaskTypes);
      setStudentBooks(booksData.enrichedBooks);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('coachWeeklyProgram.loadFailedError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, weekDateKeys, t]);

  useEffect(() => {
    void loadEditorData();
  }, [loadEditorData]);

  const activeDayDoc = programsByDate[selectedDateKey] ?? null;
  const activeDraftTasks: DailyProgramTask[] = useMemo(() => {
    if (!activeDayDoc) return [];
    if (activeDayDoc.hasDraft || !activeDayDoc.isPublished) {
      return activeDayDoc.draftTasks ?? [];
    }
    return activeDayDoc.draftTasks?.length
      ? activeDayDoc.draftTasks
      : activeDayDoc.tasks;
  }, [activeDayDoc]);

  useEffect(() => {
    setCoachNoteDraft(extractCoachNoteFromProgram(activeDayDoc, true));
  }, [activeDayDoc, selectedDateKey]);

  const isFrozen = Boolean(bundle?.access.isFrozen);
  const activeOrgId = bundle?.access.primaryLink?.orgId ?? null;
  const activeLinkId = bundle?.access.primaryLink?.id ?? null;

  const dayTaskCounts = useMemo(() => {
    const counts: Record<string, { total: number; done: number }> = {};
    for (const dateKey of weekDateKeys) {
      const doc = programsByDate[dateKey];
      const drafts =
        doc?.draftTasks && doc.draftTasks.length > 0
          ? doc.draftTasks
          : (doc?.tasks ?? []);
      counts[dateKey] = {
        total: drafts.length,
        done: (doc?.tasks ?? []).filter((i) => i.isDone).length,
      };
    }
    return counts;
  }, [programsByDate, weekDateKeys]);

  const handleLoadTopicsForSubject = useCallback(
    async (subjectId: string) => {
      if (topicsBySubject[subjectId]) return;
      const subject = subjects.find((s) => s.id === subjectId);
      const levelId = subject?.levelIds[0] ?? '';
      if (!levelId) return;
      const page = await curriculumService.listTopicsPaginated({
        levelId,
        subjectId,
        activeOnly: true,
        limit: 100,
      });
      setTopicsBySubject((prev) => ({ ...prev, [subjectId]: page.items }));
    },
    [subjects, topicsBySubject]
  );

  const handleSaveTaskInDraft = async (taskDraft: {
    id?: string;
    type: string;
    metricType?: string;
    taskTypeCode?: string;
    inputMode?: 'numeric' | 'boolean';
    unitLabel?: string;
    subjectId: string | null;
    topicId: string | null;
    resourceId: string | null;
    targetCount: number;
  }) => {
    const existingList = [...activeDraftTasks];
    const nextList: DailyProgramTask[] = taskDraft.id
      ? existingList.map((item) =>
          item.id === taskDraft.id
            ? {
                ...item,
                type: taskDraft.type,
                ...(taskDraft.metricType ? { metricType: taskDraft.metricType } : {}),
                ...(taskDraft.taskTypeCode
                  ? { taskTypeCode: taskDraft.taskTypeCode }
                  : {}),
                ...(taskDraft.inputMode ? { inputMode: taskDraft.inputMode } : {}),
                ...(taskDraft.unitLabel ? { unitLabel: taskDraft.unitLabel } : {}),
                subjectId: taskDraft.subjectId,
                topicId: taskDraft.topicId,
                resourceId: taskDraft.resourceId,
                targetCount:
                  taskDraft.inputMode === 'boolean' ? 1 : taskDraft.targetCount,
              }
            : item
        )
      : [
          ...existingList,
          {
            id: `coach_${selectedDateKey.replace(/-/g, '')}_${Date.now()}`,
            linkId: activeLinkId,
            orgId: activeOrgId,
            assignedById: coachId,
            assignedByRole: PROVIDER_ROLES.COACH,
            type: taskDraft.type,
            ...(taskDraft.metricType ? { metricType: taskDraft.metricType } : {}),
            ...(taskDraft.taskTypeCode
              ? { taskTypeCode: taskDraft.taskTypeCode }
              : {}),
            ...(taskDraft.inputMode ? { inputMode: taskDraft.inputMode } : {}),
            ...(taskDraft.unitLabel ? { unitLabel: taskDraft.unitLabel } : {}),
            subjectId: taskDraft.subjectId,
            topicId: taskDraft.topicId,
            resourceId: taskDraft.resourceId,
            targetCount:
              taskDraft.inputMode === 'boolean' ? 1 : taskDraft.targetCount,
            completedCount: 0,
            isDone: false,
          },
        ];

    const saved = await saveCoachDraftDay({
      studentId,
      coachId,
      orgId: activeOrgId,
      dateKey: selectedDateKey,
      draftTasks: nextList,
    });
    setProgramsByDate((prev) => ({ ...prev, [selectedDateKey]: saved }));
    toast.success(t('coachWeeklyProgram.draftTaskSavedSuccess'));
  };

  const handleRemoveDraftTask = async (taskId: string) => {
    if (isFrozen) return;
    const nextList = activeDraftTasks.filter((tItem) => tItem.id !== taskId);
    try {
      const saved = await saveCoachDraftDay({
        studentId,
        coachId,
        orgId: activeOrgId,
        dateKey: selectedDateKey,
        draftTasks: nextList,
      });
      setProgramsByDate((prev) => ({ ...prev, [selectedDateKey]: saved }));
      toast.success(t('coachWeeklyProgram.draftTaskRemovedSuccess'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('coachWeeklyProgram.draftSaveFailed'));
    }
  };

  const handleSaveCoachNote = async () => {
    if (isFrozen) return;
    setIsSavingNote(true);
    try {
      const saved = await saveCoachDraftDay({
        studentId,
        coachId,
        orgId: activeOrgId,
        dateKey: selectedDateKey,
        draftTasks: activeDraftTasks,
        coachDraftNote: coachNoteDraft.trim(),
      });
      setProgramsByDate((prev) => ({ ...prev, [selectedDateKey]: saved }));
      toast.success(t('coachWeeklyProgram.coachNoteSavedSuccess'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('coachWeeklyProgram.coachNoteSaveFailed'));
    } finally {
      setIsSavingNote(false);
    }
  };

  const handlePublishWeek = async (): Promise<boolean> => {
    setIsPublishing(true);
    try {
      const coachDisplayName = profile
        ? `${profile.firstName} ${profile.lastName}`.trim()
        : null;
      const publishedMap = await publishWeekProgram({
        studentId,
        coachId,
        orgId: activeOrgId,
        weekDateKeys,
        coachDisplayName,
      });
      setProgramsByDate((prev) => ({ ...prev, ...publishedMap }));
      toast.success(t('coachWeeklyProgram.weekPublishedSuccess'));
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('coachWeeklyProgram.weekPublishFailed'));
      return false;
    } finally {
      setIsPublishing(false);
    }
  };

  const handleCopyPreviousWeek = async (): Promise<boolean> => {
    setIsCopying(true);
    try {
      const prevMonday = shiftWeekMonday(mondayKey, -1);
      const prevWeekKeys = getWeekDateKeys(prevMonday);
      const copiedMap = await copyPreviousWeekToDraft({
        studentId,
        coachId,
        orgId: activeOrgId,
        sourceWeekDateKeys: prevWeekKeys,
        targetWeekDateKeys: weekDateKeys,
      });
      setProgramsByDate((prev) => ({ ...prev, ...copiedMap }));
      toast.success(t('coachWeeklyProgram.prevWeekCopiedSuccess'));
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('coachWeeklyProgram.prevWeekCopyFailed'));
      return false;
    } finally {
      setIsCopying(false);
    }
  };

  return {
    bundle,
    mondayKey,
    setMondayKey,
    weekDateKeys,
    selectedDateKey,
    setSelectedDateKey,
    activeDayDoc,
    activeDraftTasks,
    subjects,
    topicsBySubject,
    taskTypes,
    studentBooks,
    isLoading,
    loadError,
    loadEditorData,
    coachNoteDraft,
    setCoachNoteDraft,
    isSavingNote,
    isPublishing,
    isCopying,
    isFrozen,
    dayTaskCounts,
    handleLoadTopicsForSubject,
    handleSaveTaskInDraft,
    handleRemoveDraftTask,
    handleSaveCoachNote,
    handlePublishWeek,
    handleCopyPreviousWeek,
  };
}
