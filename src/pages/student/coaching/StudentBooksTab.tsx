// FILE: src/pages/student/coaching/StudentBooksTab.tsx
import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Layers, ScanBarcode } from 'lucide-react';
import {
  Button,
  Card,
  Modal,
  Select,
  toast,
} from '@/components/ui';
import { BookTopicProgressDrawer } from '@/components/academic';
import { BarcodeScannerModal } from '@/components/academic/BarcodeScannerModal';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  assignCatalogBookToStudent,
  enrichStudentBook,
  updateStudentBookTopicProgress,
  type EnrichedStudentBook,
} from '@/lib/services/student-books.service';
import type {
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import { BOOK_RESOURCE_TYPE_LABELS } from '@/lib/utils/book-question-consensus';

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
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isCatalogModalOpen, setIsCatalogModalOpen] = useState(false);
  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [isCreatingBook, setIsCreatingBook] = useState(false);
  const [extraCatalogMap, setExtraCatalogMap] = useState<Record<string, ResourceCatalogDoc>>({});

  const catalogById = useMemo(() => {
    const map = new Map<string, ResourceCatalogDoc>();
    for (const r of catalogResources) map.set(r.id, r);
    for (const b of books) {
      if (b.resource) map.set(b.resource.id, b.resource);
    }
    for (const r of Object.values(extraCatalogMap)) map.set(r.id, r);
    return map;
  }, [catalogResources, books, extraCatalogMap]);

  const subjectOptions = useMemo(
    () => subjects.map((s) => ({ id: s.id, title: s.name })),
    [subjects]
  );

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

  const assignResourceToStudent = async (resource: ResourceCatalogDoc) => {
    setIsCreatingBook(true);
    try {
      const saved = await assignCatalogBookToStudent({
        studentId,
        assignedByProviderId: null,
        orgId,
        resource,
        actorId: studentId,
      });
      const nextMap = new Map(catalogById);
      nextMap.set(resource.id, resource);
      setExtraCatalogMap((prev) => ({ ...prev, [resource.id]: resource }));

      const enriched = enrichStudentBook(saved, nextMap);
      onBooksChange([
        enriched,
        ...books.filter((b) => b.book.id !== enriched.book.id),
      ]);
      setIsCatalogModalOpen(false);
      setSelectedCatalogId('');
      toast.success(
        resource.verificationStatus === 'pending'
          ? 'Barkodlu kitap eklendi (yönetici onayı bekleniyor, hemen kullanabilirsiniz).'
          : t('studentCoaching.personalBookAddedSuccess')
      );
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

  const handleAssignSelectedCatalog = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedResource = catalogResources.find(
      (r) => r.id === selectedCatalogId
    );
    if (!selectedResource) return;
    await assignResourceToStudent(selectedResource);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t('studentCoaching.myBooksSectionTitle')}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Barkod numarasıyla eklenen kitaplar ortak soru havuzuna bağlanır ve konu bazlı kalan
            soru takibini otomatik günceller.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setIsCatalogModalOpen(true)}
          >
            <BookOpen className="h-4 w-4 mr-1.5" />
            Katalogdan Seç
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setIsScannerOpen(true)}
          >
            <ScanBarcode className="h-4 w-4 mr-1.5" />
            Barkodla Kitap Ekle
          </Button>
        </div>
      </div>

      {books.length === 0 ? (
        <Card className="p-8 text-center space-y-3">
          <BookOpen className="h-8 w-8 mx-auto text-[var(--text-muted)]" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {t('studentCoaching.emptyBooksTitle')}
          </p>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            Kitabınızın arkasındaki barkodu tarayarak veya ISBN numarasını girerek ilk kaynağınızı
            ekleyin.
          </p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setIsScannerOpen(true)}
          >
            <ScanBarcode className="h-4 w-4 mr-1.5" />
            Barkodla İlk Kitabını Ekle
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {books.map((item) => {
            const subName = subjects.find((s) => s.id === item.subjectId)?.name;
            const isAssignedByCoach = Boolean(item.book.assignedByProviderId);
            const isbn = item.resource?.isbn ?? null;
            const resourceTypeLabel = item.resource?.resourceType
              ? BOOK_RESOURCE_TYPE_LABELS[item.resource.resourceType] ?? null
              : null;

            return (
              <Card
                key={item.book.id}
                className="p-4 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      <span>
                        {isAssignedByCoach
                          ? t('studentCoaching.coachAssignedBookBadge')
                          : t('studentCoaching.personalBookBadge')}
                      </span>
                      {subName ? <span> · {subName}</span> : null}
                      {resourceTypeLabel ? <span> · {resourceTypeLabel}</span> : null}
                    </p>
                    {item.isCompleted && (
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-success)] shrink-0" />
                    )}
                  </div>

                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {item.title}
                  </h3>

                  {(isbn || item.resource?.verificationStatus === 'pending') && (
                    <p className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                      {isbn ? `ISBN ${isbn}` : ''}
                      {isbn && item.resource?.verificationStatus === 'pending' ? ' · ' : ''}
                      {item.resource?.verificationStatus === 'pending' ? (
                        <span className="font-sans text-[var(--status-warning)]">
                          Barkod onay bekliyor
                        </span>
                      ) : null}
                    </p>
                  )}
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

      <BarcodeScannerModal
        isOpen={isScannerOpen}
        isSubmitting={isCreatingBook}
        actorUid={studentId}
        subjects={subjectOptions}
        onClose={() => setIsScannerOpen(false)}
        onSelectCatalogBook={assignResourceToStudent}
        onCreatedCommunityBook={assignResourceToStudent}
      />

      <Modal
        open={isCatalogModalOpen}
        onClose={() => setIsCatalogModalOpen(false)}
        title="Onaylı Katalogdan Kitap Seç"
      >
        <form onSubmit={(e) => void handleAssignSelectedCatalog(e)} className="space-y-4">
          <Select
            label={t('coachStudentBooks.selectCatalogResourceLabel')}
            value={selectedCatalogId}
            onChange={(e) => setSelectedCatalogId(e.target.value)}
            options={[
              { value: '', label: 'Katalogdan kitap seçin...' },
              ...catalogResources.map((r) => ({
                value: r.id,
                label: r.isbn ? `${r.title} (ISBN: ${r.isbn})` : r.title,
              })),
            ]}
          />
          <p className="text-[11px] text-[var(--text-muted)]">
            Aradığınız kitap listede yoksa{' '}
            <button
              type="button"
              onClick={() => {
                setIsCatalogModalOpen(false);
                setIsScannerOpen(true);
              }}
              className="font-semibold text-[var(--accent-primary)] hover:underline"
            >
              Barkodla Kitap Ekle
            </button>{' '}
            ekranından ekleyebilirsiniz.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsCatalogModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isSubmitting={isCreatingBook}
              disabled={!selectedCatalogId}
            >
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
