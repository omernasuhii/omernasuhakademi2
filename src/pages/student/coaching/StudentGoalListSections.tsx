// FILE: src/pages/student/coaching/StudentGoalListSections.tsx
import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Badge, Button, Input } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { BookGoal, TopicGoal } from '@/lib/types/domains/academic';

export interface StudentGoalListSectionsProps {
  bookGoals: BookGoal[];
  topicGoals: TopicGoal[];
  subjectNameById: ReadonlyMap<string, string>;
  isSaving: boolean;
  onUpdateBookPercent: (resourceId: string, val: number) => void;
  onUpdateTopicSolved: (subjectId: string, topicId: string, val: number) => void;
  onPersist: () => void;
}

export const StudentGoalListSections: React.FC<
  StudentGoalListSectionsProps
> = ({
  bookGoals,
  topicGoals,
  subjectNameById,
  isSaving,
  onUpdateBookPercent,
  onUpdateTopicSolved,
  onPersist,
}) => {
  const { t } = useI18nStore();

  return (
    <>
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
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                    {bg.isDone && (
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
                    )}
                    {bg.title ?? bg.resourceId}
                  </span>
                  <Badge tone={bg.isDone ? 'success' : 'neutral'}>
                    %{bg.currentCompletionPercent} / %{bg.targetCompletionPercent}
                  </Badge>
                </div>
                <progress
                  value={pct}
                  max={100}
                  className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)] accent-[var(--accent-primary)]"
                />
                <div className="flex items-end justify-between gap-2 pt-1">
                  <div className="w-36">
                    <Input
                      label={t('studentCoaching.currentPercentLabel')}
                      type="number"
                      min={0}
                      max={100}
                      value={String(bg.currentCompletionPercent)}
                      onChange={(e) =>
                        onUpdateBookPercent(
                          bg.resourceId,
                          Math.min(100, Math.max(0, Number(e.target.value) || 0))
                        )
                      }
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isSubmitting={isSaving}
                    onClick={onPersist}
                  >
                    {t('studentCoaching.updateGoalProgressBtn')}
                  </Button>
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
                    Math.round((tg.solvedQuestions / tg.targetQuestions) * 100)
                  )
                : 0;
            return (
              <div
                key={`${tg.subjectId}_${tg.topicId}`}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {tg.isDone && (
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
                    )}
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {tg.topicName ?? tg.topicId}
                    </span>
                    {subName && <Badge tone="neutral">{subName}</Badge>}
                  </div>
                  <Badge tone={tg.isDone ? 'success' : 'neutral'}>
                    {tg.solvedQuestions} / {tg.targetQuestions}{' '}
                    {t('academic.questionsUnit')}
                  </Badge>
                </div>
                <progress
                  value={pct}
                  max={100}
                  className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)] accent-[var(--accent-primary)]"
                />
                <div className="flex items-end justify-between gap-2 pt-1">
                  <div className="w-36">
                    <Input
                      label={t('academic.solvedQuestionsShort')}
                      type="number"
                      min={0}
                      value={String(tg.solvedQuestions)}
                      onChange={(e) =>
                        onUpdateTopicSolved(
                          tg.subjectId,
                          tg.topicId,
                          Math.max(0, Number(e.target.value) || 0)
                        )
                      }
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isSubmitting={isSaving}
                    onClick={onPersist}
                  >
                    {t('studentCoaching.updateGoalProgressBtn')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};
