// FILE: src/pages/coach/student/CoachStudentBooksPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Lock, Plus, ScanBarcode } from 'lucide-react';
import {
  Button,
  Card,
  DataStateBoundary,
  LockedState,
  toast,
} from '@/components/ui';
import { CoachStudentContextBar } from '@/components/coaching/CoachStudentContextBar';
import { BookTopicProgressDrawer } from '@/components/academic';
import { BarcodeScannerModal } from '@/components/academic/BarcodeScannerModal';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  coachPortfolioService,
  type CoachStudent360Bundle,
} from '@/lib/services/coach-portfolio.service';
import {
  assignCatalogBookToStudent,
  assignCustomBookToStudent,
  enrichStudentBook,
  listEnrichedStudentBooks,
  updateStudentBookTopicProgress,
  type EnrichedStudentBook,
} from '@/lib/services/student-books.service';
import { curriculumService } from '@/lib/services/curriculum.service';
import type {
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import { CoachAssignBookModals } from './components/CoachAssignBookModals';
import { CoachBookCard } from './components/CoachBookCard';

export const CoachStudentBooksPage: React.FC<PageComponentProps> = ({
  params,
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser, claims } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [books, setBooks] = useState<EnrichedStudentBook[]>([]);
  const [catalogResources, setCatalogResources] = useState<
    ResourceCatalogDoc[]
  >([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [topicsBySubject, setTopicsBySubject] = useState<
    Record<string, CurriculumTopicDoc[]>
  >({});

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedBook, setSelectedBook] =
    useState<EnrichedStudentBook | null>(null);
  const [drawerTopics, setDrawerTopics] = useState<CurriculumTopicDoc[]>([]);

  const [isCatalogModalOpen, setIsCatalogModalOpen] = useState(false);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);

  const loadBooksData = useCallback(async () => {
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

      const [booksData, fetchedSubjects] = await Promise.all([
        listEnrichedStudentBooks(studentId),
        curriculumService.listSubjects({ activeOnly: true }),
      ]);

      setBooks(booksData.enrichedBooks);
      setCatalogResources(booksData.catalogResources);
      setSubjects(fetchedSubjects);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : t('coachStudentBooks.loadFailedError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, t]);

  useEffect(() => {
    void loadBooksData();
  }, [loadBooksData]);

  const catalogById = useMemo(() => {
    const map = new Map<string, ResourceCatalogDoc>();
    for (const r of catalogResources) map.set(r.id, r);
    return map;
  }, [catalogResources]);

  const isFrozen = Boolean(bundle?.access.isFrozen);
  const activeOrgId = bundle?.access.primaryLink?.orgId ?? null;

  const fetchTopicsForSubject = async (
    subjectId: string
  ): Promise<CurriculumTopicDoc[]> => {
    if (topicsBySubject[subjectId]) return topicsBySubject[subjectId];
    const sub = subjects.find((s) => s.id === subjectId);
    const levelId = sub?.levelIds[0] ?? '';
    if (!levelId) return [];
    const page = await curriculumService.listTopicsPaginated({
      levelId,
      subjectId,
      activeOnly: true,
      limit: 100,
    });
    setTopicsBySubject((prev) => ({ ...prev, [subjectId]: page.items }));
    return page.items;
  };

  const handleOpenDrawer = async (item: EnrichedStudentBook) => {
    setSelectedBook(item);
    if (item.subjectId) {
      const topics = await fetchTopicsForSubject(item.subjectId);
      setDrawerTopics(topics);
    } else if (subjects[0]) {
      const topics = await fetchTopicsForSubject(subjects[0].id);
      setDrawerTopics(topics);
    } else {
      setDrawerTopics([]);
    }
  };

  const handleAssignFromCatalog = async (res: ResourceCatalogDoc) => {
    setIsAssigning(true);
    try {
      const created = await assignCatalogBookToStudent({
        studentId,
        assignedByProviderId: coachId,
        orgId: activeOrgId,
        resource: res,
        actorId: coachId,
      });
      const enriched = enrichStudentBook(created, catalogById);
      setBooks((prev) => [
        enriched,
        ...prev.filter((b) => b.book.id !== enriched.book.id),
      ]);
      setIsCatalogModalOpen(false);
      toast.success(t('coachStudentBooks.catalogBookAssignedSuccess'));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('coachStudentBooks.assignBookFailed')
      );
    } finally {
      setIsAssigning(false);
    }
  };

  const handleAssignCustom = async (input: {
    customTitle: string;
    subjectId: string | null;
  }) => {
    setIsAssigning(true);
    try {
      const created = await assignCustomBookToStudent({
        studentId,
        assignedByProviderId: coachId,
        orgId: activeOrgId,
        customTitle: input.customTitle,
        subjectId: input.subjectId,
        actorId: coachId,
      });
      const enriched = enrichStudentBook(created, catalogById);
      setBooks((prev) => [
        enriched,
        ...prev.filter((b) => b.book.id !== enriched.book.id),
      ]);
      setIsManualModalOpen(false);
      toast.success(t('coachStudentBooks.manualBookAssignedSuccess'));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('coachStudentBooks.assignBookFailed')
      );
    } finally {
      setIsAssigning(false);
    }
  };

  const handleSaveTopicProgress = async (progressInput: {
    bookId: string;
    solvedCountsByTopic: Record<string, number>;
    completedTopicIds: string[];
    topicQuestionCounts?: Record<string, number>;
  }) => {
    const updatedDoc = await updateStudentBookTopicProgress({
      bookId: progressInput.bookId,
      actorId: coachId,
      orgId: activeOrgId,
      solvedCountsByTopic: progressInput.solvedCountsByTopic,
      completedTopicIds: progressInput.completedTopicIds,
      topicQuestionCounts: progressInput.topicQuestionCounts,
    });
    const updatedEnriched = enrichStudentBook(updatedDoc, catalogById);
    setBooks((prev) =>
      prev.map((b) =>
        b.book.id === progressInput.bookId ? updatedEnriched : b
      )
    );
    toast.success(t('coachStudentBooks.progressSavedSuccess'));
  };

  const studentFullName = bundle?.student
    ? `${bundle.student.firstName} ${bundle.student.lastName}`.trim()
    : bundle?.access.primaryLink?.studentSnapshot?.fullName ?? 'Öğrenci';

  return (
    <DataStateBoundary
      loading={isLoading}
      error={loadError}
      onRetry={loadBooksData}
      isEmpty={!bundle}
    >
      {bundle && !bundle.access.allowed ? (
        <LockedState
          decision={{ allowed: false, reason: 'role_denied' }}
          title={t('coachStudent360.accessDeniedTitle')}
          actionLabel={t('coachStudent360.backToPortfolio')}
          onAction={() => onNavigate('/koc/ogrencilerim')}
        />
      ) : bundle ? (
        <div className="space-y-6">
          <CoachStudentContextBar
            studentId={studentId}
            studentName={studentFullName}
            studentAvatarUrl={bundle.student?.avatarUrl ?? null}
            link={bundle.access.primaryLink}
            currentRoutePattern="/koc/ogrenciler/:studentId/kitap-takibi"
            onNavigate={onNavigate}
          />

          {isFrozen && (
            <Card className="p-4 border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                <Lock className="h-4 w-4 text-[var(--status-warning)]" />
                <span>{t('coachStudentBooks.frozenReadonlyBanner')}</span>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => onNavigate(`/koc/ogrenciler/${studentId}/cuzdan`)}
              >
                {t('coachWeeklyProgram.goToStudentWalletCta')}
              </Button>
            </Card>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">
                {t('coachStudentBooks.pageTitle')}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {t('coachStudentBooks.pageSubtitle')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isFrozen}
                onClick={() => setIsScannerOpen(true)}
              >
                <ScanBarcode className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {t('coachDataEntry.scanIsbnBtn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isFrozen}
                onClick={() => setIsManualModalOpen(true)}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t('coachStudentBooks.assignManualBookBtn')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isFrozen}
                onClick={() => setIsCatalogModalOpen(true)}
              >
                <BookOpen className="h-4 w-4 mr-1.5" />
                {t('coachStudentBooks.assignFromCatalogBtn')}
              </Button>
            </div>
          </div>

          {books.length === 0 ? (
            <Card className="p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {t('coachStudentBooks.emptyBooksTitle')}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t('coachStudentBooks.emptyBooksSubtitle')}
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {books.map((item) => {
                const subName = subjects.find(
                  (s) => s.id === item.subjectId
                )?.name;
                return (
                  <CoachBookCard
                    key={item.book.id}
                    item={item}
                    subjectName={subName}
                    onOpenTopics={(target) => void handleOpenDrawer(target)}
                  />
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
            readOnly={isFrozen}
          />

          <CoachAssignBookModals
            isCatalogModalOpen={isCatalogModalOpen}
            onCloseCatalogModal={() => setIsCatalogModalOpen(false)}
            isManualModalOpen={isManualModalOpen}
            onCloseManualModal={() => setIsManualModalOpen(false)}
            catalogResources={catalogResources}
            subjects={subjects}
            isAssigning={isAssigning}
            onAssignCatalog={handleAssignFromCatalog}
            onAssignCustom={handleAssignCustom}
          />

          <BarcodeScannerModal
            isOpen={isScannerOpen}
            isSubmitting={isAssigning}
            onClose={() => setIsScannerOpen(false)}
            onSelectCatalogBook={handleAssignFromCatalog}
            onFallbackCustomBook={async (isbn, customTitle) => {
              await handleAssignCustom({
                customTitle: `${customTitle} (ISBN: ${isbn})`,
                subjectId: null,
              });
            }}
          />
        </div>
      ) : null}
    </DataStateBoundary>
  );
};

export default CoachStudentBooksPage;
