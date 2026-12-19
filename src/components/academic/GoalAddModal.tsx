// FILE: src/components/academic/GoalAddModal.tsx
import React, { useEffect, useState } from 'react';
import { Button, Input, Modal, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { curriculumService } from '@/lib/services/curriculum.service';
import type { EnrichedStudentBook } from '@/lib/services/student-books.service';
import type {
  BookGoal,
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
  TopicGoal,
} from '@/lib/types/domains/academic';

export interface GoalAddModalProps {
  open: boolean;
  goalKind: 'book' | 'topic';
  onClose: () => void;
  subjects: readonly CurriculumSubjectDoc[];
  studentBooks: readonly EnrichedStudentBook[];
  isSaving: boolean;
  onAddBookGoal: (goal: BookGoal) => Promise<void>;
  onAddTopicGoal: (goal: TopicGoal) => Promise<void>;
}

export const GoalAddModal: React.FC<GoalAddModalProps> = ({
  open,
  goalKind,
  onClose,
  subjects,
  studentBooks,
  isSaving,
  onAddBookGoal,
  onAddTopicGoal,
}) => {
  const { t } = useI18nStore();

  const [selectedBookId, setSelectedBookId] = useState('');
  const [targetPctStr, setTargetPctStr] = useState('100');

  const [subjectId, setSubjectId] = useState('');
  const [topics, setTopics] = useState<CurriculumTopicDoc[]>([]);
  const [topicId, setTopicId] = useState('');
  const [customTopicName, setCustomTopicName] = useState('');
  const [targetQuestionsStr, setTargetQuestionsStr] = useState('250');

  useEffect(() => {
    if (!open) return;
    setSelectedBookId(studentBooks[0]?.book.resourceId ?? '');
    setTargetPctStr('100');
    setSubjectId(subjects[0]?.id ?? '');
    setTopicId('');
    setCustomTopicName('');
    setTargetQuestionsStr('250');
  }, [open, studentBooks, subjects]);

  useEffect(() => {
    if (!open || goalKind !== 'topic' || !subjectId) return;
    const sub = subjects.find((s) => s.id === subjectId);
    const levelId = sub?.levelIds[0] ?? '';
    if (!levelId) {
      setTopics([]);
      return;
    }
    let cancelled = false;
    void curriculumService
      .listTopicsPaginated({
        levelId,
        subjectId,
        activeOnly: true,
        limit: 100,
      })
      .then((res) => {
        if (!cancelled) setTopics(res.items);
      })
      .catch(() => {
        if (!cancelled) setTopics([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, goalKind, subjectId, subjects]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (goalKind === 'book') {
      const book = studentBooks.find((b) => b.book.resourceId === selectedBookId);
      if (!book) return;
      const targetPct = Math.min(
        100,
        Math.max(1, Math.round(Number(targetPctStr) || 100))
      );
      await onAddBookGoal({
        resourceId: book.book.resourceId,
        title: book.title,
        targetCompletionPercent: targetPct,
        currentCompletionPercent: book.completionPercentage,
        isDone: book.completionPercentage >= targetPct,
      });
      onClose();
      return;
    }

    if (!subjectId) return;
    const pickedTopic = topics.find((tp) => tp.id === topicId);
    const resolvedTopicName = pickedTopic?.name ?? customTopicName.trim();
    const resolvedTopicId =
      pickedTopic?.id ??
      (resolvedTopicName
        ? `custom_${resolvedTopicName
            .toLowerCase()
            .replace(/[^a-z0-9]+/gi, '_')
            .slice(0, 40)}`
        : '');
    if (!resolvedTopicId) return;

    const targetQ = Math.max(1, Math.round(Number(targetQuestionsStr) || 100));
    await onAddTopicGoal({
      subjectId,
      topicId: resolvedTopicId,
      topicName: resolvedTopicName || resolvedTopicId,
      targetQuestions: targetQ,
      solvedQuestions: 0,
      isDone: false,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        goalKind === 'book'
          ? t('studentCoaching.addBookGoalModalTitle')
          : t('studentCoaching.addTopicGoalModalTitle')
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {goalKind === 'book' ? (
          <>
            <Select
              label={t('academic.bookResourceLabel')}
              value={selectedBookId}
              onChange={(e) => setSelectedBookId(e.target.value)}
              options={
                studentBooks.length === 0
                  ? [{ value: '', label: t('studentCoaching.emptyBooksTitle') }]
                  : studentBooks.map((b) => ({
                      value: b.book.resourceId,
                      label: `${b.title} (%${b.completionPercentage})`,
                    }))
              }
            />
            <Input
              label={t('studentCoaching.targetPercentLabel')}
              type="number"
              min={1}
              max={100}
              required
              value={targetPctStr}
              onChange={(e) => setTargetPctStr(e.target.value)}
            />
          </>
        ) : (
          <>
            <Select
              label={t('academic.subjectLabel')}
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setTopicId('');
              }}
              options={[
                { value: '', label: t('academic.optionalNone') },
                ...subjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <Select
              label={t('academic.topicLabel')}
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              disabled={!subjectId}
              options={[
                { value: '', label: t('academic.selectTopicPrompt') },
                ...topics.map((tp) => ({ value: tp.id, label: tp.name })),
              ]}
            />
            {!topicId && (
              <Input
                label={t('studentCoaching.goalTitleLabel')}
                value={customTopicName}
                onChange={(e) => setCustomTopicName(e.target.value)}
                placeholder="Ör: Problemler Genel Tekrar"
              />
            )}
            <Input
              label={t('studentCoaching.targetQuestionsLabel')}
              type="number"
              min={1}
              required
              value={targetQuestionsStr}
              onChange={(e) => setTargetQuestionsStr(e.target.value)}
            />
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            isSubmitting={isSaving}
            disabled={
              goalKind === 'book'
                ? !selectedBookId
                : !subjectId || (!topicId && !customTopicName.trim())
            }
          >
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
