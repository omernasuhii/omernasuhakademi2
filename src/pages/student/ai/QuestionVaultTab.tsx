// FILE: src/pages/student/ai/QuestionVaultTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Play,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataTable,
  ErrorState,
  Input,
  Select,
  SkeletonLoader,
  toast,
  type BadgeTone,
  type ColumnDef,
} from '@/components/ui';
import {
  studentAiVaultService,
  type ExamFlaggedVaultCandidate,
  type StudentCurriculumOptions,
  type VaultReviewStatus,
} from '@/lib/services/student-ai-vault.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { QuestionVaultDoc } from '@/lib/types/domains/ai-crm-media';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import { VaultPracticeDrawer } from './VaultPracticeDrawer';

interface QuestionVaultTabProps {
  studentId: string;
  curriculum: StudentCurriculumOptions;
  refreshSignal: number;
  onVaultStatsChange: (stats: { total: number; needsReview: number }) => void;
  onTransferToPhotoSolver: (payload: {
    subjectId: string;
    topicId: string;
    studentNote: string;
  }) => void;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  needs_review: 'warning',
  practiced: 'info',
  mastered: 'success',
};

function formatDate(ts: FirestoreTimestamp | null | undefined): string {
  if (!ts) return '—';
  const date =
    typeof (ts as { toDate?: () => Date }).toDate === 'function'
      ? (ts as { toDate: () => Date }).toDate()
      : new Date(String(ts));
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short' }).format(date);
}

export function QuestionVaultTab({
  studentId,
  curriculum,
  refreshSignal,
  onVaultStatsChange,
  onTransferToPhotoSolver,
}: QuestionVaultTabProps) {
  const { t } = useI18nStore();

  const [subjectFilter, setSubjectFilter] = useState('all');
  const [topicFilter, setTopicFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | VaultReviewStatus>(
    'all'
  );
  const [searchTerm, setSearchTerm] = useState('');

  const [items, setItems] = useState<QuestionVaultDoc[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [examCandidates, setExamCandidates] = useState<
    ExamFlaggedVaultCandidate[]
  >([]);
  const [showCandidatesPanel, setShowCandidatesPanel] = useState(false);

  const [practiceItem, setPracticeItem] = useState<QuestionVaultDoc | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<QuestionVaultDoc | null>(
    null
  );
  const [isArchiving, setIsArchiving] = useState(false);

  const loadVault = useCallback(async () => {
    if (!studentId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [page, candidates] = await Promise.all([
        studentAiVaultService.listQuestionVaultPaginated(studentId, {
          subjectId: subjectFilter,
          topicId: topicFilter,
          reviewStatus: statusFilter,
          search: searchTerm,
          limit: 20,
        }),
        studentAiVaultService
          .listExamFlaggedVaultCandidates(studentId, 12)
          .catch(() => []),
      ]);

      setItems(page.items);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
      setExamCandidates(candidates);

      if (subjectFilter === 'all' && topicFilter === 'all' && statusFilter === 'all' && !searchTerm) {
        onVaultStatsChange({
          total: page.items.length,
          needsReview: page.items.filter((i) => i.status === 'needs_review')
            .length,
        });
      }
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoading(false);
    }
  }, [
    onVaultStatsChange,
    searchTerm,
    statusFilter,
    studentId,
    subjectFilter,
    topicFilter,
  ]);

  useEffect(() => {
    void loadVault();
  }, [loadVault, refreshSignal]);

  const handleLoadMore = async () => {
    if (!hasMore || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const page = await studentAiVaultService.listQuestionVaultPaginated(
        studentId,
        {
          subjectId: subjectFilter,
          topicId: topicFilter,
          reviewStatus: statusFilter,
          search: searchTerm,
          cursor: lastCursor,
          limit: 20,
        }
      );
      setItems((prev) => [...prev, ...page.items]);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('questionVault.loadMoreError')
      );
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!deleteTarget || isArchiving) return;
    setIsArchiving(true);
    try {
      await studentAiVaultService.removeVaultItemSafe(deleteTarget.id);
      toast.success(t('questionVault.archivedSuccess'));
      setDeleteTarget(null);
      await loadVault();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('questionVault.archiveError')
      );
    } finally {
      setIsArchiving(false);
    }
  };

  const filteredTopics = useMemo(() => {
    if (subjectFilter === 'all') return curriculum.topics;
    return curriculum.topics.filter((topic) => topic.subjectId === subjectFilter);
  }, [curriculum.topics, subjectFilter]);

  const columns: readonly ColumnDef<QuestionVaultDoc>[] = useMemo(
    () => [
      {
        key: 'preview',
        label: t('questionVault.colQuestion'),
        render: (row) => (
          <div className="flex items-center gap-3 min-w-0">
            {row.questionImageUrl ? (
              <img
                src={row.questionImageUrl}
                alt=""
                className="h-12 w-12 rounded-[var(--radius-sm)] object-cover border border-[var(--border-subtle)] shrink-0"
              />
            ) : (
              <div className="h-12 w-12 rounded-[var(--radius-sm)] bg-[var(--bg-surface-muted)] flex items-center justify-center shrink-0">
                <Camera className="h-4 w-4 text-[var(--text-muted)]" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] line-clamp-2">
                {row.questionText || t('questionVault.defaultQuestionTitle')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {(row.subjectId && curriculum.subjectNameMap[row.subjectId]) ||
                  t('questionVault.generalSubject')}
                {row.topicId && curriculum.topicNameMap[row.topicId]
                  ? ` · ${curriculum.topicNameMap[row.topicId]}`
                  : ''}
              </p>
            </div>
          </div>
        ),
      },
      {
        key: 'status',
        label: t('questionVault.colStatus'),
        render: (row) => (
          <Badge dot tone={STATUS_TONE[row.status] ?? 'neutral'}>
            {t(`questionVault.status_${row.status}`)}
          </Badge>
        ),
      },
      {
        key: 'updatedAt',
        label: t('questionVault.colLastUpdated'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {formatDate(row.updatedAt ?? row.createdAt)}
          </span>
        ),
      },
      {
        key: 'actions',
        label: '',
        align: 'right',
        render: (row) => (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Play className="h-3.5 w-3.5" />}
              onClick={(e) => {
                e.stopPropagation();
                setPracticeItem(row);
              }}
            >
              {t('questionVault.practiceCta')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(row);
              }}
            >
              {t('common.remove')}
            </Button>
          </div>
        ),
      },
    ],
    [curriculum.subjectNameMap, curriculum.topicNameMap, t]
  );

  if (isLoading) {
    return <SkeletonLoader variant="table" count={4} />;
  }

  if (loadError) {
    return <ErrorState error={loadError} onRetry={() => void loadVault()} />;
  }

  return (
    <div className="space-y-4">
      {examCandidates.length > 0 && (
        <Card padding="sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge tone="warning">{examCandidates.length}</Badge>
              <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                {t('questionVault.examCandidatesBanner')}
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              rightIcon={
                showCandidatesPanel ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )
              }
              onClick={() => setShowCandidatesPanel((prev) => !prev)}
            >
              {showCandidatesPanel ? t('common.hide') : t('common.show')}
            </Button>
          </div>

          {showCandidatesPanel && (
            <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {examCandidates.map((cand) => (
                <div
                  key={`${cand.examAnalysisId}_${cand.itemKey}`}
                  className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)] truncate">
                      {curriculum.subjectNameMap[cand.subjectId] ?? cand.subjectId}
                      {cand.topicId
                        ? ` · ${curriculum.topicNameMap[cand.topicId] ?? cand.topicId}`
                        : ''}
                    </p>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                      {cand.note || cand.errorReason}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Camera className="h-3.5 w-3.5" />}
                    onClick={() =>
                      onTransferToPhotoSolver({
                        subjectId: cand.subjectId,
                        topicId: cand.topicId,
                        studentNote: cand.note
                          ? `Deneme hatası: ${cand.note}`
                          : `Deneme hatası (${cand.errorReason})`,
                      })
                    }
                  >
                    {t('questionVault.solvePhotoCta')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <DataTable
        columns={columns}
        data={items}
        getRowKey={(row) => row.id}
        onRowClick={(row) => setPracticeItem(row)}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={() => void handleLoadMore()}
        emptyTitle={t('questionVault.emptyTitle')}
        emptyDescription={t('questionVault.emptyDesc')}
        toolbar={
          <div className="flex flex-wrap items-end justify-between gap-3 w-full">
            <div className="flex flex-wrap items-end gap-3 flex-1">
              <div className="w-44">
                <Select
                  label={t('studentAi.contextSubjectLabel')}
                  options={[
                    { value: 'all', label: t('questionVault.allSubjects') },
                    ...curriculum.subjects.map((s) => ({
                      value: s.id,
                      label: s.name,
                    })),
                  ]}
                  value={subjectFilter}
                  onChange={(e) => {
                    setSubjectFilter(e.target.value);
                    setTopicFilter('all');
                  }}
                />
              </div>
              <div className="w-44">
                <Select
                  label={t('studentAi.contextTopicLabel')}
                  options={[
                    { value: 'all', label: t('questionVault.allTopics') },
                    ...filteredTopics.map((topic) => ({
                      value: topic.id,
                      label: topic.name,
                    })),
                  ]}
                  value={topicFilter}
                  onChange={(e) => setTopicFilter(e.target.value)}
                />
              </div>
              <div className="w-44">
                <Select
                  label={t('questionVault.colStatus')}
                  options={[
                    { value: 'all', label: t('questionVault.allStatuses') },
                    {
                      value: 'needs_review',
                      label: t('questionVault.status_needs_review'),
                    },
                    {
                      value: 'practiced',
                      label: t('questionVault.status_practiced'),
                    },
                    {
                      value: 'mastered',
                      label: t('questionVault.status_mastered'),
                    },
                  ]}
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'all' | VaultReviewStatus)
                  }
                />
              </div>
              <div className="flex-1 min-w-[180px] max-w-xs">
                <Input
                  label={t('common.search')}
                  placeholder={t('questionVault.searchPlaceholder')}
                  leftAddon={<Search className="h-4 w-4" />}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
            </div>

            <Button
              variant="secondary"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadVault()}
            >
              {t('common.refresh')}
            </Button>
          </div>
        }
      />

      <VaultPracticeDrawer
        item={practiceItem}
        subjectName={
          (practiceItem?.subjectId &&
            curriculum.subjectNameMap[practiceItem.subjectId]) ||
          t('questionVault.generalSubject')
        }
        topicName={
          (practiceItem?.topicId &&
            curriculum.topicNameMap[practiceItem.topicId]) ||
          ''
        }
        onClose={() => setPracticeItem(null)}
        onUpdated={() => void loadVault()}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmArchive()}
        isSubmitting={isArchiving}
        tone="danger"
        title={t('questionVault.confirmArchiveTitle')}
        description={t('questionVault.confirmArchiveDesc')}
        confirmLabel={t('common.remove')}
      />
    </div>
  );
}
