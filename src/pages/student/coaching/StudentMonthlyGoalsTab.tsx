// FILE: src/pages/student/coaching/StudentMonthlyGoalsTab.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Plus,
  Target,
} from 'lucide-react';
import { Badge, Button, Card, toast } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { EnrichedStudentBook } from '@/lib/services/student-books.service';
import type {
  BookGoal,
  CurriculumSubjectDoc,
  MonthlyGoalDoc,
  TopicGoal,
} from '@/lib/types/domains/academic';
import {
  computeMonthlyGoalSummary,
  getCurrentMonthKey,
  getStudentMonthlyGoal,
  saveStudentMonthlyGoal,
  shiftMonthKey,
} from '@/lib/services/monthly-goals.service';
import { StudentGoalAddModal } from './StudentGoalAddModal';
import { StudentGoalListSections } from './StudentGoalListSections';

export interface StudentMonthlyGoalsTabProps {
  studentId: string;
  coachId: string | null;
  orgId: string | null;
  subjects: readonly CurriculumSubjectDoc[];
  studentBooks: readonly EnrichedStudentBook[];
}

export const StudentMonthlyGoalsTab: React.FC<StudentMonthlyGoalsTabProps> = ({
  studentId,
  coachId,
  orgId,
  subjects,
  studentBooks,
}) => {
  const { t } = useI18nStore();

  const [monthKey, setMonthKey] = useState<string>(() => getCurrentMonthKey());
  const [goalDoc, setGoalDoc] = useState<MonthlyGoalDoc | null>(null);
  const [bookGoals, setBookGoals] = useState<BookGoal[]>([]);
  const [topicGoals, setTopicGoals] = useState<TopicGoal[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [addKind, setAddKind] = useState<'book' | 'topic' | null>(null);

  const loadMonthGoal = useCallback(async () => {
    if (!studentId) return;
    setIsLoading(true);
    try {
      const doc = await getStudentMonthlyGoal(studentId, monthKey);
      setGoalDoc(doc);
      setBookGoals(doc?.bookGoals ?? []);
      setTopicGoals(doc?.topicGoals ?? []);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentCoaching.monthlyGoalLoadFailed')
      );
    } finally {
      setIsLoading(false);
    }
  }, [studentId, monthKey, t]);

  useEffect(() => {
    void loadMonthGoal();
  }, [loadMonthGoal]);

  const subjectNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of subjects) map.set(s.id, s.name);
    return map;
  }, [subjects]);

  const summary = useMemo(
    () =>
      computeMonthlyGoalSummary({
        bookGoals,
        topicGoals,
        questionTarget: goalDoc?.questionTarget ?? null,
      }),
    [bookGoals, topicGoals, goalDoc?.questionTarget]
  );

  const handlePersist = async (
    nextBooks: BookGoal[],
    nextTopics: TopicGoal[]
  ) => {
    setIsSaving(true);
    try {
      const saved = await saveStudentMonthlyGoal({
        studentId,
        createdByProviderId: goalDoc?.createdByProviderId ?? coachId,
        orgId: goalDoc?.orgId ?? orgId,
        monthKey,
        bookGoals: nextBooks,
        topicGoals: nextTopics,
        actorId: studentId,
      });
      setGoalDoc(saved);
      setBookGoals(saved.bookGoals);
      setTopicGoals(saved.topicGoals);
      toast.success(t('studentCoaching.monthlyGoalsSavedSuccess'));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentCoaching.monthlyGoalsSaveFailed')
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]">
            <Target className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-[var(--text-muted)]">
              {t('studentCoaching.activeMonthLabel')}
            </p>
            <p className="text-base font-bold text-[var(--text-primary)] font-mono">
              {monthKey}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setMonthKey(shiftMonthKey(monthKey, -1))}
            aria-label={t('academic.prevMonthAria')}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setMonthKey(shiftMonthKey(monthKey, 1))}
            aria-label={t('academic.nextMonthAria')}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setAddKind('book')}
          >
            <BookOpen className="h-3.5 w-3.5 mr-1" />
            {t('studentCoaching.addBookGoalBtn')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setAddKind('topic')}
          >
            <Plus className="h-4 w-4 mr-1" />
            {t('studentCoaching.addTopicGoalBtn')}
          </Button>
        </div>
      </Card>

      {goalDoc?.coachNote && (
        <Card className="p-4 space-y-1.5 border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/5">
          <p className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            {t('studentCoaching.coachMonthlyNoteTitle')}
          </p>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            {goalDoc.coachNote}
          </p>
        </Card>
      )}

      {isLoading ? (
        <div className="h-32 animate-pulse rounded-[var(--radius-lg)] bg-[var(--bg-surface)]" />
      ) : summary.totalItems === 0 && !goalDoc?.questionTarget ? (
        <Card className="p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {t('studentCoaching.emptyMonthlyGoalsTitle')}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {t('studentCoaching.emptyMonthlyGoalsSubtitle')}
          </p>
        </Card>
      ) : (
        <Card className="p-4 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t('studentCoaching.monthlyGoalProgressTitle')}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {summary.completedItems}/{summary.totalItems}{' '}
                {t('studentCoaching.goalsAchievedUnit')}
                {summary.totalTargetQuestions > 0
                  ? ` • ${summary.totalSolvedQuestions}/${summary.totalTargetQuestions} ${t('academic.questionsUnit')}`
                  : ''}
              </p>
            </div>
            <Badge
              tone={summary.averageProgressPct >= 100 ? 'success' : 'accent'}
            >
              %{summary.averageProgressPct}
            </Badge>
          </div>

          <StudentGoalListSections
            bookGoals={bookGoals}
            topicGoals={topicGoals}
            subjectNameById={subjectNameById}
            isSaving={isSaving}
            onUpdateBookPercent={(resourceId, val) =>
              setBookGoals((prev) =>
                prev.map((item) =>
                  item.resourceId === resourceId
                    ? {
                        ...item,
                        currentCompletionPercent: val,
                        isDone: val >= item.targetCompletionPercent,
                      }
                    : item
                )
              )
            }
            onUpdateTopicSolved={(subjectId, topicId, val) =>
              setTopicGoals((prev) =>
                prev.map((item) =>
                  item.topicId === topicId && item.subjectId === subjectId
                    ? {
                        ...item,
                        solvedQuestions: val,
                        isDone: val >= item.targetQuestions,
                      }
                    : item
                )
              )
            }
            onPersist={() => void handlePersist(bookGoals, topicGoals)}
          />
        </Card>
      )}

      <StudentGoalAddModal
        open={addKind !== null}
        goalKind={addKind ?? 'topic'}
        onClose={() => setAddKind(null)}
        subjects={subjects}
        studentBooks={studentBooks}
        isSaving={isSaving}
        onAddBookGoal={async (bg) => {
          const nextBooks = [
            ...bookGoals.filter((item) => item.resourceId !== bg.resourceId),
            bg,
          ];
          setBookGoals(nextBooks);
          await handlePersist(nextBooks, topicGoals);
        }}
        onAddTopicGoal={async (tg) => {
          const nextTopics = [
            ...topicGoals.filter(
              (item) =>
                !(
                  item.subjectId === tg.subjectId && item.topicId === tg.topicId
                )
            ),
            tg,
          ];
          setTopicGoals(nextTopics);
          await handlePersist(bookGoals, nextTopics);
        }}
      />
    </div>
  );
};
