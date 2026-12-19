// FILE: src/pages/coach/reports/PeriodicReportsTableSection.tsx
import React, { useMemo } from 'react';
import { ExternalLink } from 'lucide-react';
import {
  Badge,
  Button,
  DataTable,
  Select,
  Switch,
  type ColumnDef,
  type SelectOption,
} from '@/components/ui';
import type { CoachPortfolioItem } from '@/lib/services/coach-portfolio.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PeriodicReportDoc } from '@/lib/types/domains/academic';
import { formatDateTimeTr } from '@/lib/utils/date';

interface PeriodicReportsTableSectionProps {
  reports: PeriodicReportDoc[];
  students: CoachPortfolioItem[];
  studentNameMap: Record<string, string>;
  studentFilter: string;
  periodFilter: string;
  onStudentFilterChange: (value: string) => void;
  onPeriodFilterChange: (value: string) => void;
  hasMore: boolean;
  isLoadingMore: boolean;
  isSubmittingAction: boolean;
  onLoadMore: () => void;
  onToggleShare: (report: PeriodicReportDoc, nextVal: boolean) => void;
  onInspectReport: (report: PeriodicReportDoc) => void;
}

export const PeriodicReportsTableSection: React.FC<
  PeriodicReportsTableSectionProps
> = ({
  reports,
  students,
  studentNameMap,
  studentFilter,
  periodFilter,
  onStudentFilterChange,
  onPeriodFilterChange,
  hasMore,
  isLoadingMore,
  isSubmittingAction,
  onLoadMore,
  onToggleShare,
  onInspectReport,
}) => {
  const { t, formatNumber } = useI18nStore();

  const studentOptions: SelectOption[] = useMemo(
    () => [
      { value: 'all', label: t('periodicReports.filterAllStudents') },
      ...students.map((s) => ({
        value: s.link.studentId,
        label: s.studentName,
      })),
    ],
    [students, t]
  );

  const periodOptions: SelectOption[] = useMemo(
    () => [
      { value: 'all', label: t('periodicReports.filterAllPeriods') },
      { value: 'weekly', label: t('periodicReports.periodWeekly') },
      { value: 'monthly', label: t('periodicReports.periodMonthly') },
    ],
    [t]
  );

  const columns: ColumnDef<PeriodicReportDoc>[] = [
    {
      key: 'student',
      label: t('periodicReports.colStudentAndPeriod'),
      render: (row) => (
        <div className="space-y-1">
          <p className="font-medium text-[var(--text-primary)]">
            {studentNameMap[row.studentId] ?? row.studentId}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-muted)]">
            <Badge size="sm" tone="accent">
              {row.periodType === 'monthly'
                ? t('periodicReports.periodMonthly')
                : t('periodicReports.periodWeekly')}
            </Badge>
            <span>
              {row.periodStart} – {row.periodEnd}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'metrics',
      label: t('periodicReports.colSummaryMetrics'),
      render: (row) => {
        const m = row.metricsSnapshot ?? {};
        return (
          <div className="flex flex-wrap gap-1.5 text-[length:var(--text-xs)]">
            <Badge size="sm" tone="neutral">
              {formatNumber(m.solvedQuestionCount ?? 0)} soru
            </Badge>
            <Badge size="sm" tone="info">
              {formatNumber(m.totalStudyMinutes ?? 0)} dk
            </Badge>
            <Badge size="sm" tone="success">
              {formatNumber(m.averageNet ?? 0)} net
            </Badge>
          </div>
        );
      },
    },
    {
      key: 'pdf',
      label: t('periodicReports.colPdfStatus'),
      render: (row) =>
        row.pdfDownloadUrl ? (
          <a
            href={row.pdfDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)] hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{t('periodicReports.pdfReadyBadge')}</span>
          </a>
        ) : (
          <Badge size="sm" tone="warning">
            {t('periodicReports.pdfPendingBadge')}
          </Badge>
        ),
    },
    {
      key: 'share',
      label: t('periodicReports.colParentShare'),
      render: (row) => (
        <Switch
          checked={row.sentToParentAt !== null}
          disabled={isSubmittingAction}
          onChange={(nextVal) => onToggleShare(row, nextVal)}
        />
      ),
    },
    {
      key: 'createdAt',
      label: t('periodicReports.colCreatedAt'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {row.createdAt && typeof row.createdAt.toDate === 'function'
            ? formatDateTimeTr(row.createdAt.toDate())
            : '-'}
        </span>
      ),
    },
    {
      key: 'actions',
      align: 'right',
      label: t('common.actions'),
      render: (row) => (
        <Button variant="outline" size="sm" onClick={() => onInspectReport(row)}>
          {t('periodicReports.inspectCta')}
        </Button>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      data={reports}
      getRowKey={(row) => row.id}
      hasMore={hasMore}
      isLoadingMore={isLoadingMore}
      onLoadMore={onLoadMore}
      toolbar={
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label={t('periodicReports.fieldStudent')}
            value={studentFilter}
            options={studentOptions}
            onChange={(e) => onStudentFilterChange(e.target.value)}
          />
          <Select
            label={t('periodicReports.fieldPeriodType')}
            value={periodFilter}
            options={periodOptions}
            onChange={(e) => onPeriodFilterChange(e.target.value)}
          />
        </div>
      }
    />
  );
};
