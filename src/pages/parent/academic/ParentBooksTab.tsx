// FILE: src/pages/parent/academic/ParentBooksTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Eye, Layers, Sparkles } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Drawer,
  Select,
  type ColumnDef,
} from '@/components/ui';
import {
  parentAcademicService,
  type ParentBooksPaginatedBundle,
} from '@/lib/services/parent-academic.service';
import type { EnrichedStudentBook } from '@/lib/services/student-books.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';

export interface ParentBooksTabProps {
  familyLink: FamilyLinkDoc;
}

export function ParentBooksTab({ familyLink }: ParentBooksTabProps) {
  const { t, formatNumber } = useI18nStore();
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'active' | 'completed'
  >('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [bundle, setBundle] = useState<ParentBooksPaginatedBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);
  const [selectedBook, setSelectedBook] =
    useState<EnrichedStudentBook | null>(null);

  const loadBooks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await parentAcademicService.listParentStudentBooksPaginated(
        familyLink,
        {
          status: statusFilter,
          subjectId: subjectFilter,
          limit: 25,
        }
      );
      setBundle(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink, statusFilter, subjectFilter]);

  useEffect(() => {
    void loadBooks();
  }, [loadBooks]);

  const handleLoadMore = async (): Promise<void> => {
    if (!bundle?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await parentAcademicService.listParentStudentBooksPaginated(
        familyLink,
        {
          status: statusFilter,
          subjectId: subjectFilter,
          cursor: bundle.nextCursor,
          limit: 25,
        }
      );
      setBundle((prev) =>
        prev
          ? {
              ...next,
              items: [...prev.items, ...next.items],
            }
          : next
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const subjectsById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of bundle?.subjects ?? []) {
      map[s.id] = s.name;
    }
    return map;
  }, [bundle?.subjects]);

  const levelsById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const l of bundle?.levels ?? []) {
      map[l.id] = l.shortName || l.name;
    }
    return map;
  }, [bundle?.levels]);

  const columns = useMemo<ColumnDef<EnrichedStudentBook>[]>(
    () => [
      {
        key: 'title',
        label: t('parentAcademic.colBookTitle'),
        render: (row) => (
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-8 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] overflow-hidden flex items-center justify-center">
              {row.coverImageUrl ? (
                <img
                  src={row.coverImageUrl}
                  alt={row.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <BookOpen
                  className="h-4 w-4 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-[var(--text-primary)] truncate">
                {row.title}
              </p>
              <div className="flex flex-wrap items-center gap-1 mt-0.5">
                {row.subjectId && (
                  <Badge tone="info">
                    {subjectsById[row.subjectId] ?? row.subjectId}
                  </Badge>
                )}
                {row.levelId && (
                  <Badge tone="neutral">
                    {levelsById[row.levelId] ?? row.levelId}
                  </Badge>
                )}
              </div>
            </div>
          </div>
        ),
      },
      {
        key: 'progress',
        label: t('parentAcademic.colBookProgress'),
        render: (row) => (
          <div className="min-w-[150px] space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] font-mono tabular-nums">
              <span className="font-semibold text-[var(--text-primary)]">
                %{row.completionPercentage}
              </span>
              <span className="text-[var(--text-muted)]">
                {formatNumber(row.solvedQuestions)}
                {row.totalQuestions > 0
                  ? ` / ${formatNumber(row.totalQuestions)}`
                  : ''}
              </span>
            </div>
            <progress
              value={row.completionPercentage}
              max={100}
              className="h-1.5 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--bg-surface-elevated)] [&::-webkit-progress-value]:bg-[var(--accent-primary)] [&::-moz-progress-bar]:bg-[var(--accent-primary)]"
            />
          </div>
        ),
      },
      {
        key: 'status',
        label: t('parentAcademic.colStatus'),
        render: (row) => (
          <Badge tone={row.isCompleted ? 'success' : 'info'} dot>
            {row.isCompleted
              ? t('parentAcademic.bookCompletedBadge')
              : t('parentAcademic.bookActiveBadge')}
          </Badge>
        ),
      },
      {
        key: 'actions',
        label: t('common.actions'),
        align: 'right',
        render: (row) => (
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<Eye className="h-3.5 w-3.5" />}
            onClick={() => setSelectedBook(row)}
          >
            {t('parentAcademic.viewTopicBreakdownCta')}
          </Button>
        ),
      },
    ],
    [t, formatNumber, subjectsById, levelsById]
  );

  const selectedBookTopics = useMemo(() => {
    if (!selectedBook) return [];
    const topicIds = new Set<string>([
      ...(selectedBook.resource?.coveredTopicIds ?? []),
      ...Object.keys(selectedBook.book.solvedCountsByTopic ?? {}),
      ...(selectedBook.book.completedTopicIds ?? []),
    ]);
    const completedSet = new Set(selectedBook.book.completedTopicIds ?? []);
    return Array.from(topicIds).map((topicId) => {
      const solved = selectedBook.book.solvedCountsByTopic?.[topicId] ?? 0;
      const target = selectedBook.resource?.topicQuestionCounts?.[topicId] ?? 0;
      const isDone = completedSet.has(topicId);
      const pct =
        target > 0
          ? Math.min(100, Math.round((solved / target) * 100))
          : isDone
            ? 100
            : 0;
      return { topicId, solved, target, isDone, pct };
    });
  }, [selectedBook]);

  return (
    <div className="space-y-5">
      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!bundle}
        onRetry={() => void loadBooks()}
      >
        {bundle && (
          <div className="space-y-5">
            <section
              aria-label={t('parentAcademic.booksKpiAria')}
              className="grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentAcademic.kpiActiveBooks')}
                  </span>
                  <BookOpen
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.stats.activeCount}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentAcademic.completedBooksCountMeta', {
                    count: bundle.stats.completedCount,
                  })}
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentAcademic.kpiAvgBookProgress')}
                  </span>
                  <Layers
                    className="h-4 w-4 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  %{bundle.stats.avgProgressPercent}
                </p>
                <progress
                  value={bundle.stats.avgProgressPercent}
                  max={100}
                  className="h-1.5 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--bg-surface-elevated)] [&::-webkit-progress-value]:bg-[var(--status-success)] [&::-moz-progress-bar]:bg-[var(--status-success)]"
                />
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentAcademic.kpiTotalBookQuestions')}
                  </span>
                  <Sparkles
                    className="h-4 w-4 text-[var(--status-warning)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {formatNumber(bundle.stats.totalSolvedQuestions)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentAcademic.solvedFromBooksMeta')}
                </p>
              </Card>
            </section>

            <Card className="p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('parentAcademic.booksTableTitle')}
                </h2>
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="w-44">
                    <Select
                      aria-label={t('parentAcademic.filterStatusAria')}
                      value={statusFilter}
                      onChange={(e) =>
                        setStatusFilter(
                          e.target.value as 'all' | 'active' | 'completed'
                        )
                      }
                      options={[
                        {
                          value: 'all',
                          label: t('parentAcademic.filterStatusAll'),
                        },
                        {
                          value: 'active',
                          label: t('parentAcademic.bookActiveBadge'),
                        },
                        {
                          value: 'completed',
                          label: t('parentAcademic.bookCompletedBadge'),
                        },
                      ]}
                    />
                  </div>
                  <div className="w-48">
                    <Select
                      aria-label={t('parentAcademic.filterSubjectAria')}
                      value={subjectFilter}
                      onChange={(e) => setSubjectFilter(e.target.value)}
                      options={[
                        {
                          value: 'all',
                          label: t('parentAcademic.filterAllSubjects'),
                        },
                        ...bundle.subjects.map((s) => ({
                          value: s.id,
                          label: s.name,
                        })),
                      ]}
                    />
                  </div>
                </div>
              </div>

              <DataTable
                columns={columns}
                data={bundle.items}
                getRowKey={(row) => row.book.id}
                ariaLabel={t('parentAcademic.booksTableAria')}
                emptyTitle={t('parentAcademic.emptyBooksTitle')}
                emptyDescription={t('parentAcademic.emptyBooksDesc')}
                hasMore={bundle.hasMore}
                isLoadingMore={loadingMore}
                onLoadMore={() => void handleLoadMore()}
              />
            </Card>
          </div>
        )}
      </DataStateBoundary>

      <Drawer
        open={selectedBook !== null}
        onClose={() => setSelectedBook(null)}
        title={selectedBook?.title ?? t('parentAcademic.topicDrawerTitle')}
        description={t('parentAcademic.topicDrawerReadOnlySubtitle')}
        widthClassName="max-w-lg"
      >
        {selectedBook && (
          <div className="space-y-4">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 flex items-center justify-between">
              <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)]">
                {t('academic.overallBookCompletionLabel')}
              </span>
              <span className="text-[length:var(--text-lg)] font-bold font-mono tabular-nums text-[var(--accent-primary)]">
                %{selectedBook.completionPercentage}
              </span>
            </div>

            {selectedBookTopics.length === 0 ? (
              <p className="text-[length:var(--text-sm)] text-[var(--text-muted)] text-center py-6">
                {t('parentAcademic.noTopicBreakdownDesc')}
              </p>
            ) : (
              <ul className="space-y-2.5">
                {selectedBookTopics.map((topic) => (
                  <li
                    key={topic.topicId}
                    className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                        {topic.topicId}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                          {formatNumber(topic.solved)}
                          {topic.target > 0
                            ? ` / ${formatNumber(topic.target)}`
                            : ` ${t('academic.questionsUnit')}`}
                        </span>
                        {topic.isDone && (
                          <CheckCircle2
                            className="h-4 w-4 text-[var(--status-success)]"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>
                    <progress
                      value={topic.pct}
                      max={100}
                      className="h-1.5 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--bg-surface-elevated)] [&::-webkit-progress-value]:bg-[var(--accent-primary)] [&::-moz-progress-bar]:bg-[var(--accent-primary)]"
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
