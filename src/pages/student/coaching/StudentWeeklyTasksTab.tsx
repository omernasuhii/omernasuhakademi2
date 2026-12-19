// FILE: src/pages/student/coaching/StudentWeeklyTasksTab.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, MessageSquare, Plus, RefreshCw } from 'lucide-react';
import { Badge, Button, Card, Textarea, toast } from '@/components/ui';
import { TaskFormModal, WeekNavigator } from '@/components/academic';
import { StudentTaskCard } from './StudentTaskCard';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  addStudentSelfTask,
  computeDayProgressSummary,
  extractCoachNoteFromProgram,
  formatIsoDateKey,
  getMondayOfWeek,
  getWeekDailyPrograms,
  getWeekDateKeys,
  shiftWeekMonday,
  toggleStudentTaskDone,
  updateStudentDayNote,
} from '@/lib/services/daily-program.service';
import type { EnrichedStudentBook } from '@/lib/services/student-books.service';
import { syncDayTasksToGoogleTasks } from '@/lib/services/google-tasks-sync.service';
import type {
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
  CurriculumTopicDoc,
  DailyProgramDoc,
  DailyProgramTask,
} from '@/lib/types/domains/academic';

export interface StudentWeeklyTasksTabProps {
  studentId: string;
  orgId: string | null;
  isCoachingFrozen: boolean;
  subjects: readonly CurriculumSubjectDoc[];
  topicsBySubject: Record<string, readonly CurriculumTopicDoc[]>;
  onLoadTopicsForSubject: (subjectId: string) => Promise<void>;
  taskTypes: readonly CurriculumTaskTypeDoc[];
  studentBooks: readonly EnrichedStudentBook[];
}

export const StudentWeeklyTasksTab: React.FC<StudentWeeklyTasksTabProps> = ({
  studentId,
  orgId,
  isCoachingFrozen,
  subjects,
  topicsBySubject,
  onLoadTopicsForSubject,
  taskTypes,
  studentBooks,
}) => {
  const { t } = useI18nStore();

  const [mondayKey, setMondayKey] = useState<string>(() => getMondayOfWeek(new Date()));
  const weekDateKeys = useMemo(() => getWeekDateKeys(mondayKey), [mondayKey]);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => formatIsoDateKey(new Date()));
  const [programsByDate, setProgramsByDate] = useState<Record<string, DailyProgramDoc | null>>({});
  const [isLoadingWeek, setIsLoadingWeek] = useState(false);
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [studentNoteDraft, setStudentNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isSyncingGoogle, setIsSyncingGoogle] = useState(false);
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);

  const loadWeek = useCallback(async () => {
    if (!studentId) return;
    setIsLoadingWeek(true);
    try {
      const map = await getWeekDailyPrograms(studentId, weekDateKeys);
      setProgramsByDate(map);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('studentCoaching.weekLoadFailedError'));
    } finally {
      setIsLoadingWeek(false);
    }
  }, [studentId, weekDateKeys, t]);

  useEffect(() => {
    void loadWeek();
  }, [loadWeek]);

  const activeDayProgram = programsByDate[selectedDateKey] ?? null;

  useEffect(() => {
    setStudentNoteDraft(activeDayProgram?.studentNote ?? '');
  }, [activeDayProgram, selectedDateKey]);

  const visibleTasks: DailyProgramTask[] = useMemo(() => {
    if (!activeDayProgram) return [];
    if (activeDayProgram.isPublished) {
      return activeDayProgram.tasks;
    }
    return activeDayProgram.tasks.filter(
      (item) => item.assignedByRole === 'student'
    );
  }, [activeDayProgram]);

  const daySummary = useMemo(
    () => computeDayProgressSummary(visibleTasks),
    [visibleTasks]
  );

  const dayTaskCounts = useMemo(() => {
    const counts: Record<string, { total: number; done: number }> = {};
    for (const dateKey of weekDateKeys) {
      const doc = programsByDate[dateKey];
      const list = doc?.isPublished
        ? doc.tasks
        : (doc?.tasks ?? []).filter((i) => i.assignedByRole === 'student');
      counts[dateKey] = {
        total: list.length,
        done: list.filter((i) => i.isDone).length,
      };
    }
    return counts;
  }, [programsByDate, weekDateKeys]);

  const subjectNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of subjects) map.set(s.id, s.name);
    return map;
  }, [subjects]);

  const handleToggleDone = async (
    task: DailyProgramTask,
    nextDone: boolean,
    completedCount?: number
  ) => {
    setTogglingTaskId(task.id);
    try {
      const updated = await toggleStudentTaskDone({
        studentId,
        dateKey: selectedDateKey,
        taskId: task.id,
        isDone: nextDone,
        completedCount,
      });
      setProgramsByDate((prev) => ({ ...prev, [selectedDateKey]: updated }));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentCoaching.toggleTaskFailed')
      );
    } finally {
      setTogglingTaskId(null);
    }
  };

  const handleAddSelfTask = async (taskDraft: {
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
    const updated = await addStudentSelfTask({
      studentId,
      orgId,
      dateKey: selectedDateKey,
      task: taskDraft,
    });
    setProgramsByDate((prev) => ({ ...prev, [selectedDateKey]: updated }));
    toast.success(t('studentCoaching.selfTaskAddedSuccess'));
  };

  const handleSaveStudentNote = async () => {
    setIsSavingNote(true);
    try {
      const updated = await updateStudentDayNote({
        studentId,
        orgId,
        dateKey: selectedDateKey,
        studentNote: studentNoteDraft.trim() || null,
      });
      setProgramsByDate((prev) => ({ ...prev, [selectedDateKey]: updated }));
      toast.success(t('studentCoaching.dailyNoteSavedSuccess'));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentCoaching.dailyNoteSaveFailed')
      );
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleGoogleTasksSync = async () => {
    if (visibleTasks.length === 0) {
      toast.warning(t('googleTasks.noTasksToSyncWarning'));
      return;
    }
    setIsSyncingGoogle(true);
    try {
      const result = await syncDayTasksToGoogleTasks({
        dateKey: selectedDateKey,
        tasks: visibleTasks,
      });
      toast.success(
        t('googleTasks.syncSuccessMessage', { count: result.syncedCount })
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('googleTasks.syncFailedError')
      );
    } finally {
      setIsSyncingGoogle(false);
    }
  };

  const publishedCoachNote = extractCoachNoteFromProgram(
    activeDayProgram,
    false
  );

  return (
    <div className="space-y-4">
      <WeekNavigator
        mondayDateKey={mondayKey}
        weekDateKeys={weekDateKeys}
        selectedDateKey={selectedDateKey}
        onSelectDateKey={setSelectedDateKey}
        onPrevWeek={() => {
          const prevMonday = shiftWeekMonday(mondayKey, -1);
          setMondayKey(prevMonday);
          setSelectedDateKey(prevMonday);
        }}
        onNextWeek={() => {
          const nextMonday = shiftWeekMonday(mondayKey, 1);
          setMondayKey(nextMonday);
          setSelectedDateKey(nextMonday);
        }}
        onResetCurrentWeek={() => {
          const curMonday = getMondayOfWeek(new Date());
          setMondayKey(curMonday);
          setSelectedDateKey(formatIsoDateKey(new Date()));
        }}
        dayTaskCounts={dayTaskCounts}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t('studentCoaching.selectedDayTasksTitle')} ({selectedDateKey})
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {daySummary.doneCount}/{daySummary.totalCount}{' '}
                {t('studentCoaching.completedLabel')} •{' '}
                {daySummary.totalCompletedCount}/{daySummary.totalTargetCount}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isSubmitting={isSyncingGoogle}
                onClick={handleGoogleTasksSync}
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                {t('googleTasks.syncToGoogleTasksBtn')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setIsTaskModalOpen(true)}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t('studentCoaching.addSelfTaskBtn')}
              </Button>
            </div>
          </div>

          {isLoadingWeek ? (
            <div className="space-y-2 py-4">
              <div className="h-14 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-canvas)]" />
              <div className="h-14 animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-canvas)]" />
            </div>
          ) : visibleTasks.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-8 text-center space-y-2">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t('studentCoaching.emptyDayTasksTitle')}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t('studentCoaching.emptyDayTasksSubtitle')}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleTasks.map((task) => (
                <StudentTaskCard
                  key={task.id}
                  task={task}
                  subjectName={
                    task.subjectId
                      ? (subjectNameById.get(task.subjectId) ?? null)
                      : null
                  }
                  isToggling={togglingTaskId === task.id}
                  onToggle={(targetTask, nextDone, completedCount) =>
                    void handleToggleDone(targetTask, nextDone, completedCount)
                  }
                />
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <MessageSquare className="h-4 w-4 text-[var(--accent-primary)]" />
                {t('studentCoaching.coachDailyNoteTitle')}
              </h3>
              {isCoachingFrozen && (
                <Badge tone="warning">
                  <Lock className="h-3 w-3 mr-1" />
                  {t('studentCoaching.frozenReadonlyBadge')}
                </Badge>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed rounded-[var(--radius-md)] bg-[var(--bg-canvas)] p-3">
              {publishedCoachNote || t('studentCoaching.noCoachDailyNoteEmpty')}
            </p>
          </Card>

          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('studentCoaching.studentDailyNoteTitle')}
            </h3>
            <Textarea
              label={t('studentCoaching.studentDailyNoteLabel')}
              rows={3}
              value={studentNoteDraft}
              onChange={(e) => setStudentNoteDraft(e.target.value)}
              placeholder={t('studentCoaching.studentDailyNotePlaceholder')}
            />
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isSubmitting={isSavingNote}
                onClick={handleSaveStudentNote}
              >
                {t('common.save')}
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <TaskFormModal
        open={isTaskModalOpen}
        onClose={() => setIsTaskModalOpen(false)}
        onSave={handleAddSelfTask}
        dateKey={selectedDateKey}
        subjects={subjects}
        topicsBySubject={topicsBySubject}
        onLoadTopicsForSubject={onLoadTopicsForSubject}
        taskTypes={taskTypes}
        studentBooks={studentBooks}
        mode="student_self"
      />
    </div>
  );
};
