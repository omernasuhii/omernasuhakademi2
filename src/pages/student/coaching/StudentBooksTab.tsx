// FILE: src/pages/student/coaching/StudentBooksTab.tsx
import React, { useState } from 'react';
import { BookOpen, CheckCircle2, Layers, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
  toast,
} from '@/components/ui';
import { BookTopicProgressDrawer } from '@/components/academic';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  assignCatalogBookToStudent,
  assignCustomBookToStudent,
  enrichStudentBook,
  updateStudentBookTopicProgress,
  type EnrichedStudentBook,
} from '@/lib/services/student-books.service';
import type {
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';

export interface StudentBooksTabProps {
  studentId: string;
  orgId: string | null;
  books: readonly EnrichedStudentBook[];
  catalogResources: readonly ResourceCatalogDoc[];
  onBooksChange: (nextBooks: EnrichedStudentBook[]) => void;
  subjects: readonly CurriculumSubjectDoc[];
  topicsBySubject: Record<string, readonly CurriculumTopicDoc[]>;
  onLoadTopicsForSubject: (
    subjectId: string
  ) => Promise<readonly CurriculumTopicDoc[]>;
}

export const StudentBooksTab: React.FC<StudentBooksTabProps> = ({
  studentId,
  orgId,
  books,
  catalogResources,
  onBooksChange,
  subjects,
  topicsBySubject,
  onLoadTopicsForSubject,
}) => {
  const { t } = useI18nStore();

  const [selectedBook, setSelectedBook] =
    useState<EnrichedStudentBook | null>(null);
  const [drawerTopics, setDrawerTopics] = useState<
    readonly CurriculumTopicDoc[]
  >([]);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [isCreatingBook, setIsCreatingBook] = useState(false);

  const catalogById = React.useMemo(() => {
    const map = new Map<string, ResourceCatalogDoc>();
    for (const r of catalogResources) map.set(r.id, r);
    return map;
  }, [catalogResources]);

  const handleOpenBookDrawer = async (item: EnrichedStudentBook) => {
    setSelectedBook(item);
    if (item.subjectId) {
      const existing = topicsBySubject[item.subjectId];
      if (existing) {
        setDrawerTopics(existing);
      } else {
        const loaded = await onLoadTopicsForSubject(item.subjectId);
        setDrawerTopics(loaded);
      }
    } else if (subjects[0]) {
      const loaded = await onLoadTopicsForSubject(subjects[0].id);
      setDrawerTopics(loaded);
    } else {
      setDrawerTopics([]);
    }
  };

  const handleSaveTopicProgress = async (params: {
    bookId: string;
    solvedCountsByTopic: Record<string, number>;
    completedTopicIds: string[];
    topicQuestionCounts?: Record<string, number>;
  }) => {
    try {
      const updatedDoc = await updateStudentBookTopicProgress({
        bookId: params.bookId,
        actorId: studentId,
        orgId,
        solvedCountsByTopic: params.solvedCountsByTopic,
        completedTopicIds: params.completedTopicIds,
        topicQuestionCounts: params.topicQuestionCounts,
      });
      const updatedEnriched = enrichStudentBook(updatedDoc, catalogById);
      onBooksChange(
        books.map((b) => (b.book.id === params.bookId ? updatedEnriched : b))
      );
      toast.success(t('studentCoaching.bookProgressSavedSuccess'));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentCoaching.bookProgressSaveFailed')
      );
      throw err;
    }
  };

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreatingBook(true);
    try {
      const selectedResource = catalogResources.find(
        (r) => r.id === selectedCatalogId
      );
      if (selectedResource) {
        const saved = await assignCatalogBookToStudent({
          studentId,
          assignedByProviderId: null,
          orgId,
          resource: selectedResource,
          actorId: studentId,
        });
        const enriched = enrichStudentBook(saved, catalogById);
        onBooksChange([
          enriched,
          ...books.filter((b) => b.book.id !== enriched.book.id),
        ]);
      } else if (customTitle.trim()) {
        const saved = await assignCustomBookToStudent({
          studentId,
          assignedByProviderId: null,
          orgId,
          customTitle: customTitle.trim(),
          actorId: studentId,
        });
        const enriched = enrichStudentBook(saved, catalogById);
        onBooksChange([
          enriched,
          ...books.filter((b) => b.book.id !== enriched.book.id),
        ]);
      } else {
        return;
      }

      setIsAddModalOpen(false);
      setCustomTitle('');
      setSelectedCatalogId('');
      toast.success(t('studentCoaching.personalBookAddedSuccess'));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentCoaching.personalBookAddFailed')
      );
    } finally {
      setIsCreatingBook(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t('studentCoaching.myBooksSectionTitle')}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            {t('studentCoaching.myBooksSectionSubtitle')}
          </p>
        </div>
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => setIsAddModalOpen(true)}
        >
          <Plus className="h-4 w-4 mr-1" />
          {t('studentCoaching.addPersonalBookBtn')}
        </Button>
      </div>

      {books.length === 0 ? (
        <Card className="p-8 text-center space-y-3">
          <BookOpen className="h-8 w-8 mx-auto text-[var(--text-muted)]" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {t('studentCoaching.emptyBooksTitle')}
          </p>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            {t('studentCoaching.emptyBooksSubtitle')}
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setIsAddModalOpen(true)}
          >
            {t('studentCoaching.addFirstBookCta')}
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {books.map((item) => {
            const subName = subjects.find((s) => s.id === item.subjectId)?.name;
            const isAssignedByCoach = Boolean(item.book.assignedByProviderId);

            return (
              <Card
                key={item.book.id}
                className="p-4 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={isAssignedByCoach ? 'accent' : 'neutral'}>
                        {isAssignedByCoach
                          ? t('studentCoaching.coachAssignedBookBadge')
                          : t('studentCoaching.personalBookBadge')}
                      </Badge>
                      {subName && <Badge tone="neutral">{subName}</Badge>}
                    </div>
                    {item.isCompleted && (
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-success)] shrink-0" />
                    )}
                  </div>

                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-[var(--text-muted)]">
                        {item.solvedQuestions}{' '}
                        {item.totalQuestions > 0
                          ? `/ ${item.totalQuestions}`
                          : ''}{' '}
                        {t('academic.questionsUnit')}
                      </span>
                      <span className="font-semibold text-[var(--text-primary)]">
                        %{item.completionPercentage}
                      </span>
                    </div>
                    <progress
                      value={Math.min(100, item.completionPercentage)}
                      max={100}
                      aria-label={item.title}
                      className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)] accent-[var(--accent-primary)]"
                    />
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={() => void handleOpenBookDrawer(item)}
                  >
                    <Layers className="h-3.5 w-3.5 mr-1.5" />
                    {t('studentCoaching.updateTopicProgressBtn')}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <BookTopicProgressDrawer
        open={Boolean(selectedBook)}
        onClose={() => setSelectedBook(null)}
        enrichedBook={selectedBook}
        availableTopics={drawerTopics}
        onSaveProgress={handleSaveTopicProgress}
      />

      <Modal
        open={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title={t('studentCoaching.addPersonalBookModalTitle')}
      >
        <form onSubmit={handleAddBook} className="space-y-4">
          <Select
            label={t('coachStudentBooks.selectCatalogResourceLabel')}
            value={selectedCatalogId}
            onChange={(e) => setSelectedCatalogId(e.target.value)}
            options={[
              { value: '', label: t('academic.optionalNone') },
              ...catalogResources.map((r) => ({
                value: r.id,
                label: r.title,
              })),
            ]}
          />
          <Input
            label={t('studentCoaching.bookTitleLabel')}
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Ör: 3D TYT Matematik Soru Bankası"
            disabled={Boolean(selectedCatalogId)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsAddModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isSubmitting={isCreatingBook}
              disabled={!selectedCatalogId && !customTitle.trim()}
            >
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
