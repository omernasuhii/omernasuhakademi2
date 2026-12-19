// FILE: src/pages/parent/reports/ParentReportsArchiveView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  Eye,
  FileCheck2,
  FileText,
  Lock,
} from 'lucide-react';
import { PeriodicReportViewerDrawer } from '@/components/reports';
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
  parentReportsAssessmentsService,
  type ParentSharedReportsBundle,
} from '@/lib/services/parent-reports-assessments.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PeriodicReportDoc } from '@/lib/types/domains/academic';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import { formatDateTr } from '@/lib/utils/date';

export interface ParentReportsArchiveViewProps {
  familyLink: FamilyLinkDoc;
  studentName: string;
}

export const ParentReportsArchiveView: React.FC<
  ParentReportsArchiveViewProps
> = ({ familyLink, studentName }) => {
  const { t, formatNumber } = useI18nStore();

  const [periodFilter, setPeriodFilter] = useState<'all' | 'weekly' | 'monthly'>(
    'all'
  );
  const [bundle, setBundle] = useState<ParentSharedReportsBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);
  const [selectedReport, setSelectedReport] =
    useState<PeriodicReportDoc | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data =
        await parentReportsAssessmentsService.listParentSharedReportsPaginated(
          familyLink,
          { periodType: periodFilter, limit: 25 }
        );
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink, periodFilter]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleLoadMore = async (): Promise<void> => {
    if (!bundle?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next =
        await parentReportsAssessmentsService.listParentSharedReportsPaginated(
          familyLink,
          {
            periodType: periodFilter,
            cursor: bundle.nextCursor,
            limit: 25,
          }
        );
      setBundle((prev) =>
        prev
          ? {
              ...next,
              items: [...prev.items, ...next.items],
              stats: {
                totalSharedReports:
                  prev.stats.totalSharedReports + next.stats.totalSharedReports,
                weeklyReportsCount:
                  prev.stats.weeklyReportsCount + next.stats.weeklyReportsCount,
                monthlyReportsCount:
                  prev.stats.monthlyReportsCount +
                  next.stats.monthlyReportsCount,
                pdfReadyCount:
                  prev.stats.pdfReadyCount + next.stats.pdfReadyCount,
              },
            }
          : next
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const columns = useMemo<ColumnDef<PeriodicReportDoc>[]>(
    () => [
      {
        key: 'period',
        label: t('parentReports.colPeriod'),
        render: (row) => (
          <div className="space-y-0.5">
            <p className="font-mono text-[length:var(--text-xs)] font-semibold tabular-nums text-[var(--text-primary)]">
              {row.periodStart} – {row.periodEnd}
            </p>
            {row.sentToParentAt &&
              typeof row.sentToParentAt.toDate === 'function' && (
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentReports.sharedOnDate', {
                    date: formatDateTr(row.sentToParentAt.toDate()),
                  })}
                </p>
              )}
          </div>
        ),
      },
      {
        key: 'type',
        label: t('parentReports.colPeriodType'),
        render: (row) => (
          <Badge tone={row.periodType === 'monthly' ? 'accent' : 'info'}>
            {row.periodType === 'monthly'
              ? t('periodicReports.periodMonthly')
              : t('periodicReports.periodWeekly')}
          </Badge>
        ),
      },
      {
        key: 'completion',
        label: t('parentReports.colCompletion'),
        render: (row) => {
          const rate = row.metricsSnapshot?.attendanceRate ?? 0;
          const tasks = row.metricsSnapshot?.completedTaskCount ?? 0;
          return (
            <div className="space-y-0.5">
              <p className="font-mono text-[length:var(--text-sm)] font-semibold tabular-nums text-[var(--status-success)]">
                %{formatNumber(rate)}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('parentReports.completedTasksMeta', {
                  count: formatNumber(tasks),
                })}
              </p>
            </div>
          );
        },
      },
      {
        key: 'studyMinutes',
        label: t('parentReports.colStudyMinutes'),
        render: (row) => (
          <span className="font-mono text-[length:var(--text-sm)] tabular-nums text-[var(--text-primary)]">
            {formatNumber(row.metricsSnapshot?.totalStudyMinutes ?? 0)}{' '}
            {t('parentReports.minutesShort')}
          </span>
        ),
      },
      {
        key: 'averageNet',
        label: t('parentReports.colAverageNet'),
        render: (row) => (
          <span className="font-mono text-[length:var(--text-sm)] font-semibold tabular-nums text-[var(--accent-primary)]">
            {formatNumber(row.metricsSnapshot?.averageNet ?? 0)}
          </span>
        ),
      },
      {
        key: 'pdf',
        label: t('parentReports.colPdfStatus'),
        render: (row) =>
          row.pdfDownloadUrl ? (
            <Badge tone="success" dot>
              {t('periodicReports.pdfReadyBadge')}
            </Badge>
          ) : (
            <Badge tone="neutral">{t('periodicReports.pdfPendingBadge')}</Badge>
          ),
      },
      {
        key: 'actions',
        label: t('parentReports.colActions'),
        align: 'right',
        render: (row) => (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setSelectedReport(row)}
          >
            {t('parentReports.inspectOrDownloadCta')}
          </Button>
        ),
      },
    ],
    [formatNumber, t]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
            {t('parentReports.archiveHeading')}
          </h2>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('parentReports.archiveSubtitle', { studentName })}
          </p>
        </div>
        <Badge tone="neutral">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3 w-3" aria-hidden="true" />
            {t('parentReports.readOnlySharedBadge')}
          </span>
        </Badge>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadReports()}
      >
        {bundle && (
          <div className="space-y-5">
            <section
              aria-label={t('parentReports.kpiSectionAria')}
              className="grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentReports.kpiTotalShared')}
                  </span>
                  <FileText
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {formatNumber(bundle.stats.totalSharedReports)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentReports.kpiTotalSharedHint')}
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentReports.kpiPeriodBreakdown')}
                  </span>
                  <CalendarRange
                    className="h-4 w-4 text-[var(--status-info)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {formatNumber(bundle.stats.weeklyReportsCount)} /{' '}
                  {formatNumber(bundle.stats.monthlyReportsCount)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentReports.kpiPeriodBreakdownHint')}
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentReports.kpiPdfReady')}
                  </span>
                  <FileCheck2
                    className="h-4 w-4 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--status-success)]">
                  {formatNumber(bundle.stats.pdfReadyCount)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentReports.kpiPdfReadyHint')}
                </p>
              </Card>
            </section>

            <Card className="p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('parentReports.tableTitle')}
                </h3>
                <div className="w-48">
                  <Select
                    aria-label={t('parentReports.filterPeriodAria')}
                    value={periodFilter}
                    onChange={(e) =>
                      setPeriodFilter(
                        e.target.value as 'all' | 'weekly' | 'monthly'
                      )
                    }
                    options={[
                      {
                        value: 'all',
                        label: t('parentReports.filterPeriodAll'),
                      },
                      {
                        value: 'weekly',
                        label: t('periodicReports.periodWeekly'),
                      },
                      {
                        value: 'monthly',
                        label: t('periodicReports.periodMonthly'),
                      },
                    ]}
                  />
                </div>
              </div>

              <DataTable
                columns={columns}
                data={bundle.items}
                getRowKey={(row) => row.id}
                ariaLabel={t('parentReports.tableAria')}
                emptyTitle={t('parentReports.emptyTitle')}
                emptyDescription={t('parentReports.emptyDesc')}
                hasMore={bundle.hasMore}
                isLoadingMore={loadingMore}
                onLoadMore={() => void handleLoadMore()}
              />
            </Card>
          </div>
        )}
      </DataStateBoundary>

      <PeriodicReportViewerDrawer
        open={selectedReport !== null}
        onClose={() => setSelectedReport(null)}
        report={selectedReport}
        studentName={studentName}
        canManagePdfAndShare={false}
      />
    </div>
  );
};
