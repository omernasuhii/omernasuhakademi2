// FILE: src/pages/parent/academic/ParentExamsView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Eye,
  FileSpreadsheet,
  TrendingUp,
} from 'lucide-react';
import { NetTrendChartCard } from '@/components/exams/NetTrendChartCard';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Select,
  type ColumnDef,
} from '@/components/ui';
import {
  parentAcademicService,
  type ParentExamsBundle,
} from '@/lib/services/parent-academic.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ExamResultDoc } from '@/lib/types/domains/academic';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import { summarizeExamScores } from '@/lib/utils/exam-analytics';
import { ParentExamDetailDrawer } from './ParentExamDetailDrawer';

export interface ParentExamsViewProps {
  familyLink: FamilyLinkDoc;
}

export function ParentExamsView({ familyLink }: ParentExamsViewProps) {
  const { t, formatNumber } = useI18nStore();
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [bundle, setBundle] = useState<ParentExamsBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);

  const loadExams = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await parentAcademicService.listParentExamsBundle(
        familyLink,
        {
          levelId: levelFilter,
          limit: 25,
        }
      );
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink, levelFilter]);

  useEffect(() => {
    void loadExams();
  }, [loadExams]);

  const handleLoadMore = async (): Promise<void> => {
    if (!bundle?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await parentAcademicService.listParentExamsBundle(
        familyLink,
        {
          levelId: levelFilter,
          cursor: bundle.nextCursor,
          limit: 25,
        }
      );
      setBundle((prev) =>
        prev
          ? {
              ...next,
              exams: [...prev.exams, ...next.exams],
            }
          : next
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const topReason = useMemo(() => {
    const first = bundle?.errorSummary.reasonBreakdown.find((r) => r.count > 0);
    return first ?? null;
  }, [bundle]);

  const columns = useMemo<ColumnDef<ExamResultDoc>[]>(
    () => [
      {
        key: 'examDate',
        label: t('exams.examDateLabel'),
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
            {row.examDate}
          </span>
        ),
      },
      {
        key: 'examName',
        label: t('exams.examNameLabel'),
        render: (row) => (
          <div className="min-w-0">
            <p className="font-semibold text-[var(--text-primary)] truncate">
              {row.examName}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t(`exams.type_${row.examType}`)}
            </p>
          </div>
        ),
      },
      {
        key: 'source',
        label: t('parentExams.colSource'),
        render: (row) => (
          <Badge tone={row.orgId ? 'info' : 'neutral'}>
            {row.orgId ? t('exams.orgMockBadge') : t('exams.individualBadge')}
          </Badge>
        ),
      },
      {
        key: 'dyb',
        label: t('exams.dybSummaryColumn'),
        align: 'right',
        render: (row) => {
          const totals = summarizeExamScores(row.scores);
          return (
            <span className="font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
              {totals.totalCorrect}D / {totals.totalWrong}Y / {totals.totalEmpty}
              B
            </span>
          );
        },
      },
      {
        key: 'totalNet',
        label: t('exams.totalNetLabel'),
        align: 'right',
        render: (row) => (
          <span className="font-mono text-[length:var(--text-sm)] font-bold tabular-nums text-[var(--accent-primary)]">
            {formatNumber(row.totalNet)}
          </span>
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
            onClick={() => setSelectedExamId(row.id)}
          >
            {t('parentExams.inspectDetailCta')}
          </Button>
        ),
      },
    ],
    [t, formatNumber]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Badge tone="neutral">{t('parentOverview.readOnlyModeBadge')}</Badge>
        <div className="w-56">
          <Select
            aria-label={t('exams.examTypeLabel')}
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            options={[
              { value: 'all', label: t('exams.filterAllTypes') },
              { value: 'tyt', label: 'TYT' },
              { value: 'ayt', label: 'AYT' },
              { value: 'lgs', label: 'LGS' },
              { value: 'ydt', label: 'YDT' },
              { value: 'kpss', label: 'KPSS' },
            ]}
          />
        </div>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!bundle}
        onRetry={() => void loadExams()}
      >
        {bundle && (
          <div className="space-y-6">
            <section
              aria-label={t('parentExams.kpiAria')}
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('studentExams.kpiLatestNet')}
                  </span>
                  <TrendingUp
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.latestNet !== null
                    ? `${formatNumber(bundle.latestNet)} ${t('exams.netUnit')}`
                    : '—'}
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentExams.kpiAverageNet')}
                  </span>
                  <BarChart3
                    className="h-4 w-4 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.exams.length > 0
                    ? `${formatNumber(bundle.averageNet)} ${t('exams.netUnit')}`
                    : '—'}
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('studentExams.kpiTopErrorReason')}
                  </span>
                  <AlertCircle
                    className="h-4 w-4 text-[var(--status-warning)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                  {topReason
                    ? t(`exams.reason_${topReason.reason}`)
                    : t('exams.noErrorItemsShort')}
                </p>
                {topReason && (
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    %{topReason.percentage} ({topReason.count}{' '}
                    {t('exams.loggedErrorsUnit')})
                  </p>
                )}
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('studentExams.kpiTotalExams')}
                  </span>
                  <FileSpreadsheet
                    className="h-4 w-4 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.exams.length}
                </p>
              </Card>
            </section>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <NetTrendChartCard
                  exams={bundle.exams}
                  subjects={bundle.subjects}
                />
              </div>

              <Card className="p-5 space-y-4 lg:col-span-4">
                <div>
                  <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                    {t('parentExams.rootCauseSummaryTitle')}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('parentExams.rootCauseSummarySubtitle')}
                  </p>
                </div>

                {bundle.errorSummary.totalErrors === 0 ? (
                  <p className="text-[length:var(--text-sm)] text-[var(--text-muted)] py-6 text-center">
                    {t('parentExams.noErrorSummaryYet')}
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {bundle.errorSummary.reasonBreakdown.map((item) => (
                      <li key={item.reason} className="space-y-1">
                        <div className="flex items-center justify-between text-[length:var(--text-xs)]">
                          <span className="font-medium text-[var(--text-primary)]">
                            {t(`exams.reason_${item.reason}`)}
                          </span>
                          <span className="font-mono tabular-nums text-[var(--text-muted)]">
                            %{item.percentage} ({item.count})
                          </span>
                        </div>
                        <progress
                          value={item.percentage}
                          max={100}
                          className="h-1.5 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--bg-surface-elevated)] [&::-webkit-progress-value]:bg-[var(--status-warning)] [&::-moz-progress-bar]:bg-[var(--status-warning)]"
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <Card className="p-5 space-y-4">
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('parentExams.tableTitle')}
              </h2>
              <DataTable
                columns={columns}
                data={bundle.exams}
                getRowKey={(row) => row.id}
                ariaLabel={t('parentExams.tableAria')}
                emptyTitle={t('parentExams.emptyTitle')}
                emptyDescription={t('parentExams.emptyDesc')}
                hasMore={bundle.hasMore}
                isLoadingMore={loadingMore}
                onLoadMore={() => void handleLoadMore()}
              />
            </Card>
          </div>
        )}
      </DataStateBoundary>

      <ParentExamDetailDrawer
        open={selectedExamId !== null}
        onClose={() => setSelectedExamId(null)}
        familyLink={familyLink}
        examResultId={selectedExamId}
      />
    </div>
  );
}
