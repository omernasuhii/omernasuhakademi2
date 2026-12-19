// FILE: src/pages/coach/student/components/CoachMonthlyGoalsEditor.tsx
import React from 'react';
import { CheckCircle2, Trash2 } from 'lucide-react';
import { Badge, Button, Card, Input, Textarea } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { computeMonthlyGoalSummary } from '@/lib/services/monthly-goals.service';
import type {
  BookGoal,
  CurriculumSubjectDoc,
  TopicGoal,
} from '@/lib/types/domains/academic';

export interface CoachMonthlyGoalsEditorProps {
  monthKey: string;
  bookGoals: BookGoal[];
  topicGoals: TopicGoal[];
  questionTargetStr: string;
  coachNoteDraft: string;
  subjects: readonly CurriculumSubjectDoc[];
  isFrozen: boolean;
  isSaving: boolean;
  onBookGoalsChange: (next: BookGoal[]) => void;
  onTopicGoalsChange: (next: TopicGoal[]) => void;
  onQuestionTargetChange: (val: string) => void;
  onCoachNoteChange: (val: string) => void;
  onPersist: (nextBooks?: BookGoal[], nextTopics?: TopicGoal[]) => void;
}

export const CoachMonthlyGoalsEditor: React.FC<CoachMonthlyGoalsEditorProps> = ({
  monthKey,
  bookGoals,
  topicGoals,
  questionTargetStr,
  coachNoteDraft,
  subjects,
  isFrozen,
  isSaving,
  onBookGoalsChange,
  onTopicGoalsChange,
  onQuestionTargetChange,
  onCoachNoteChange,
  onPersist,
}) => {
  const { t } = useI18nStore();

  const summary = computeMonthlyGoalSummary({
    bookGoals,
    topicGoals,
    questionTarget:
      Number(questionTargetStr) > 0 ? Number(questionTargetStr) : null,
  });

  const subjectNameById = new Map<string, string>();
  for (const s of subjects) subjectNameById.set(s.id, s.name);

  return (
    <Card className="lg:col-span-2 p-4 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {t('coachStudentGoals.goalsListTitle')} ({monthKey})
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {summary.completedItems}/{summary.totalItems}{' '}
            {t('studentCoaching.goalsAchievedUnit')} • %{summary.averageProgressPct}
          </p>
        </div>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={isFrozen}
          isSubmitting={isSaving}
          onClick={() => onPersist()}
        >
          {t('common.save')}
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label={t('coachStudentGoals.monthlyQuestionTargetLabel')}
          type="number"
          min={0}
          disabled={isFrozen}
          value={questionTargetStr}
          onChange={(e) => onQuestionTargetChange(e.target.value)}
          placeholder="2500"
        />
        <Textarea
          label={t('coachStudentGoals.coachMonthlyNoteLabel')}
          rows={2}
          disabled={isFrozen}
          value={coachNoteDraft}
          onChange={(e) => onCoachNoteChange(e.target.value)}
          placeholder={t('coachStudentGoals.coachMonthlyNotePlaceholder')}
        />
      </div>

      {summary.totalItems === 0 ? (
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-8 text-center text-xs text-[var(--text-muted)]">
          {t('coachStudentGoals.emptyMonthGoalsText')}
        </div>
      ) : (
        <div className="space-y-4">
          {bookGoals.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t('studentCoaching.bookGoalsSectionTitle')}
              </h4>
              {bookGoals.map((bg) => {
                const pct =
                  bg.targetCompletionPercent > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (bg.currentCompletionPercent /
                            bg.targetCompletionPercent) *
                            100
                        )
                      )
                    : 0;
                return (
                  <div
                    key={bg.resourceId}
                    className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                        {bg.isDone && (
                          <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
                        )}
                        {bg.title ?? bg.resourceId}
                      </span>
                      {!isFrozen && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            const nextBooks = bookGoals.filter(
                              (item) => item.resourceId !== bg.resourceId
                            );
                            onBookGoalsChange(nextBooks);
                            onPersist(nextBooks, topicGoals);
                          }}
                          aria-label={t('common.delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                        </Button>
                      )}
                    </div>
                    <progress
                      value={pct}
                      max={100}
                      className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)] accent-[var(--accent-primary)]"
                    />
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <Input
                        label={t('studentCoaching.currentPercentLabel')}
                        type="number"
                        min={0}
                        max={100}
                        disabled={isFrozen}
                        value={String(bg.currentCompletionPercent)}
                        onChange={(e) => {
                          const val = Math.min(
                            100,
                            Math.max(0, Number(e.target.value) || 0)
                          );
                          onBookGoalsChange(
                            bookGoals.map((item) =>
                              item.resourceId === bg.resourceId
                                ? {
                                    ...item,
                                    currentCompletionPercent: val,
                                    isDone: val >= item.targetCompletionPercent,
                                  }
                                : item
                            )
                          );
                        }}
                      />
                      <Input
                        label={t('studentCoaching.targetPercentLabel')}
                        type="number"
                        min={1}
                        max={100}
                        disabled={isFrozen}
                        value={String(bg.targetCompletionPercent)}
                        onChange={(e) => {
                          const val = Math.min(
                            100,
                            Math.max(1, Number(e.target.value) || 1)
                          );
                          onBookGoalsChange(
                            bookGoals.map((item) =>
                              item.resourceId === bg.resourceId
                                ? {
                                    ...item,
                                    targetCompletionPercent: val,
                                    isDone: item.currentCompletionPercent >= val,
                                  }
                                : item
                            )
                          );
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {topicGoals.length > 0 && (
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t('studentCoaching.topicGoalsSectionTitle')}
              </h4>
              {topicGoals.map((tg) => {
                const subName = subjectNameById.get(tg.subjectId);
                const pct =
                  tg.targetQuestions > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (tg.solvedQuestions / tg.targetQuestions) * 100
                        )
                      )
                    : 0;
                return (
                  <div
                    key={`${tg.subjectId}_${tg.topicId}`}
                    className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {tg.isDone && (
                          <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
                        )}
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          {tg.topicName ?? tg.topicId}
                        </span>
                        {subName && <Badge tone="neutral">{subName}</Badge>}
                      </div>
                      {!isFrozen && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            const nextTopics = topicGoals.filter(
                              (item) =>
                                !(
                                  item.subjectId === tg.subjectId &&
                                  item.topicId === tg.topicId
                                )
                            );
                            onTopicGoalsChange(nextTopics);
                            onPersist(bookGoals, nextTopics);
                          }}
                          aria-label={t('common.delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                        </Button>
                      )}
                    </div>
                    <progress
                      value={pct}
                      max={100}
                      className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)] accent-[var(--accent-primary)]"
                    />
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <Input
                        label={t('academic.solvedQuestionsShort')}
                        type="number"
                        min={0}
                        disabled={isFrozen}
                        value={String(tg.solvedQuestions)}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          onTopicGoalsChange(
                            topicGoals.map((item) =>
                              item.subjectId === tg.subjectId &&
                              item.topicId === tg.topicId
                                ? {
                                    ...item,
                                    solvedQuestions: val,
                                    isDone: val >= item.targetQuestions,
                                  }
                                : item
                            )
                          );
                        }}
                      />
                      <Input
                        label={t('studentCoaching.targetQuestionsLabel')}
                        type="number"
                        min={1}
                        disabled={isFrozen}
                        value={String(tg.targetQuestions)}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 1);
                          onTopicGoalsChange(
                            topicGoals.map((item) =>
                              item.subjectId === tg.subjectId &&
                              item.topicId === tg.topicId
                                ? {
                                    ...item,
                                    targetQuestions: val,
                                    isDone: item.solvedQuestions >= val,
                                  }
                                : item
                            )
                          );
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Card>
  );
};
