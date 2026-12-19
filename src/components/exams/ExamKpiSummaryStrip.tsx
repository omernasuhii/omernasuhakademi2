// FILE: src/components/exams/ExamKpiSummaryStrip.tsx
import React, { useMemo } from 'react';
import { BarChart3, CheckCircle2, ClipboardCheck, Target } from 'lucide-react';
import { Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ExamResultDoc } from '@/lib/types/domains/academic';

export interface ExamKpiSummaryStripProps {
  exams: readonly ExamResultDoc[];
  topErrorReasonLabel?: string | null;
  totalLoggedErrors?: number;
}

export const ExamKpiSummaryStrip: React.FC<ExamKpiSummaryStripProps> = ({
  exams,
  topErrorReasonLabel,
  totalLoggedErrors,
}) => {
  const { t } = useI18nStore();

  const kpis = useMemo(() => {
    const count = exams.length;
    const latestNet = count > 0 ? exams[0].totalNet : 0;
    const avgNet =
      count > 0 ? exams.reduce((sum, item) => sum + item.totalNet, 0) / count : 0;
    const bestNet =
      count > 0 ? Math.max(...exams.map((item) => item.totalNet)) : 0;
    const analyzedCount = exams.filter((item) => item.isAnalyzed).length;
    return { count, latestNet, avgNet, bestNet, analyzedCount };
  }, [exams]);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <Card className="p-4">
        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>{t('studentExams.kpiTotalExams')}</span>
          <BarChart3 className="h-4 w-4 text-[var(--accent-primary)]" />
        </div>
        <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
          {kpis.count}
        </p>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          {kpis.analyzedCount} {t('studentExams.kpiAnalyzedSuffix')}
        </p>
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>{t('studentExams.kpiLatestNet')}</span>
          <Target className="h-4 w-4 text-[var(--accent-primary)]" />
        </div>
        <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
          {kpis.latestNet.toFixed(2)}
        </p>
        <p className="text-xs text-[var(--text-muted)] mt-1 font-mono tabular-nums">
          {t('studentExams.kpiAverageLabel')}: {kpis.avgNet.toFixed(2)}
        </p>
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>{t('studentExams.kpiBestNet')}</span>
          <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
        </div>
        <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
          {kpis.bestNet.toFixed(2)}
        </p>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          {t('studentExams.kpiBestSublabel')}
        </p>
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>
            {topErrorReasonLabel !== undefined
              ? t('studentExams.kpiTopErrorReason')
              : t('coachExams.kpiAnalyzedRatio')}
          </span>
          <ClipboardCheck className="h-4 w-4 text-[var(--status-warning)]" />
        </div>
        {topErrorReasonLabel !== undefined ? (
          <>
            <p className="mt-2 text-base font-semibold text-[var(--text-primary)] truncate">
              {topErrorReasonLabel || t('exams.noErrorItemsShort')}
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1 font-mono tabular-nums">
              {totalLoggedErrors ?? 0} {t('exams.loggedErrorsUnit')}
            </p>
          </>
        ) : (
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {kpis.analyzedCount} / {kpis.count}
          </p>
        )}
      </Card>
    </div>
  );
};
