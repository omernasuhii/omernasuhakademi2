// FILE: src/components/academic/BookTopicProgressDrawer.tsx
import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Plus } from 'lucide-react';
import { Badge, Button, Drawer, Input, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CurriculumTopicDoc } from '@/lib/types/domains/academic';
import {
  computeBookStatsFromMaps,
  type EnrichedStudentBook,
} from '@/lib/services/student-books.service';

export interface BookTopicProgressDrawerProps {
  open: boolean;
  onClose: () => void;
  enrichedBook: EnrichedStudentBook | null;
  availableTopics: readonly CurriculumTopicDoc[];
  onSaveProgress: (params: {
    bookId: string;
    solvedCountsByTopic: Record<string, number>;
    completedTopicIds: string[];
    topicQuestionCounts?: Record<string, number>;
  }) => Promise<void>;
  readOnly?: boolean;
}

export const BookTopicProgressDrawer: React.FC<BookTopicProgressDrawerProps> = ({
  open,
  onClose,
  enrichedBook,
  availableTopics,
  onSaveProgress,
  readOnly = false,
}) => {
  const { t } = useI18nStore();

  const [solvedCounts, setSolvedCounts] = useState<Record<string, number>>({});
  const [completedSet, setCompletedSet] = useState<Set<string>>(new Set());
  const [selectedNewTopicId, setSelectedNewTopicId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!enrichedBook || !open) return;
    const baseCounts: Record<string, number> = {
      ...(enrichedBook.book.solvedCountsByTopic ?? {}),
    };
    const covered = enrichedBook.resource?.coveredTopicIds ?? [];
    for (const tid of covered) {
      if (baseCounts[tid] === undefined) {
        baseCounts[tid] = 0;
      }
    }
    if (Object.keys(baseCounts).length === 0 && availableTopics.length > 0) {
      for (const tp of availableTopics.slice(0, 8)) {
        baseCounts[tp.id] = 0;
      }
    }
    setSolvedCounts(baseCounts);
    setCompletedSet(new Set(enrichedBook.book.completedTopicIds ?? []));
  }, [enrichedBook, open, availableTopics]);

  if (!enrichedBook) return null;

  const topicNameById = new Map<string, string>();
  for (const tp of availableTopics) {
    topicNameById.set(tp.id, tp.name);
  }

  const topicQuestionCounts = enrichedBook.resource?.topicQuestionCounts ?? {};
  const topicIds = Object.keys(solvedCounts);

  const liveStats = computeBookStatsFromMaps({
    solvedCountsByTopic: solvedCounts,
    completedTopicIds: Array.from(completedSet),
    topicQuestionCounts,
    coveredTopicIds: topicIds,
  });

  const handleToggleCompleted = (topicId: string) => {
    if (readOnly) return;
    setCompletedSet((prev) => {
      const next = new Set(prev);
      if (next.has(topicId)) {
        next.delete(topicId);
      } else {
        next.add(topicId);
      }
      return next;
    });
  };

  const handleSolvedCountChange = (topicId: string, count: number) => {
    const safeCount = Math.max(0, Math.round(count || 0));
    setSolvedCounts((prev) => ({ ...prev, [topicId]: safeCount }));
    const targetQ = topicQuestionCounts[topicId];
    if (typeof targetQ === 'number' && targetQ > 0 && safeCount >= targetQ) {
      setCompletedSet((prev) => new Set(prev).add(topicId));
    }
  };

  const handleAddTopicRow = () => {
    if (!selectedNewTopicId) return;
    setSolvedCounts((prev) => ({
      ...prev,
      [selectedNewTopicId]: prev[selectedNewTopicId] ?? 0,
    }));
    setSelectedNewTopicId('');
  };

  const handleSave = async () => {
    setIsSubmitting(true);
    try {
      await onSaveProgress({
        bookId: enrichedBook.book.id,
        solvedCountsByTopic: solvedCounts,
        completedTopicIds: Array.from(completedSet),
        topicQuestionCounts,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const unassignedTopics = availableTopics.filter(
    (tp) => solvedCounts[tp.id] === undefined
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={enrichedBook.title}
      description={t('academic.bookTopicDrawerDefaultSubtitle')}
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[var(--accent-primary)]" />
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {t('academic.overallBookCompletionLabel')}
              </span>
            </div>
            <Badge
              tone={
                liveStats.completionPercentage >= 100 ? 'success' : 'accent'
              }
            >
              %{liveStats.completionPercentage}
            </Badge>
          </div>
          <progress
            value={Math.min(100, liveStats.completionPercentage)}
            max={100}
            aria-label={t('academic.overallBookCompletionLabel')}
            className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)] accent-[var(--accent-primary)]"
          />
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-mono tabular-nums">
            <span>
              {liveStats.solvedQuestions}{' '}
              {liveStats.totalQuestions > 0
                ? `/ ${liveStats.totalQuestions}`
                : ''}{' '}
              {t('academic.questionsUnit')}
            </span>
            <span>
              {completedSet.size}/{topicIds.length}{' '}
              {t('academic.completedTopicsUnit')}
            </span>
          </div>
        </div>

        {!readOnly && unassignedTopics.length > 0 && (
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex items-end gap-2">
            <div className="flex-1">
              <Select
                label={t('academic.addTopicToBookTitle')}
                value={selectedNewTopicId}
                onChange={(e) => setSelectedNewTopicId(e.target.value)}
                options={[
                  { value: '', label: t('academic.selectTopicPrompt') },
                  ...unassignedTopics.map((tp) => ({
                    value: tp.id,
                    label: tp.name,
                  })),
                ]}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleAddTopicRow}
              disabled={!selectedNewTopicId}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        )}

        <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
          {topicIds.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
              {t('academic.noBookTopicsEmpty')}
            </div>
          ) : (
            topicIds.map((tid) => {
              const label = topicNameById.get(tid) ?? tid;
              const isDone = completedSet.has(tid);
              const catalogTotal = topicQuestionCounts[tid];

              return (
                <div
                  key={tid}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => handleToggleCompleted(tid)}
                        className="text-left inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2
                          className={`h-4 w-4 shrink-0 ${
                            isDone
                              ? 'text-[var(--status-success)]'
                              : 'text-[var(--text-muted)]/50'
                          }`}
                        />
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {label}
                        </span>
                      </button>
                    </div>
                    {catalogTotal && (
                      <p className="text-[11px] text-[var(--text-muted)] font-mono mt-0.5">
                        {t('academic.totalQuestionsShort')}: {catalogTotal}
                      </p>
                    )}
                  </div>

                  <div className="w-28 shrink-0">
                    <Input
                      aria-label={t('academic.solvedQuestionsShort')}
                      type="number"
                      min={0}
                      disabled={readOnly}
                      value={String(solvedCounts[tid] ?? 0)}
                      onChange={(e) =>
                        handleSolvedCountChange(tid, Number(e.target.value))
                      }
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={isSubmitting}
          >
            {t('common.close')}
          </Button>
          {!readOnly && (
            <Button
              type="button"
              variant="primary"
              isSubmitting={isSubmitting}
              onClick={handleSave}
            >
              {t('common.save')}
            </Button>
          )}
        </div>
      </div>
    </Drawer>
  );
};
