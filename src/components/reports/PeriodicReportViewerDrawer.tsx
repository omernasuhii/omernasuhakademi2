// FILE: src/components/reports/PeriodicReportViewerDrawer.tsx
import React, { useMemo } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Printer,
  RefreshCw,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Drawer,
  Switch,
} from '@/components/ui';
import { parseCoachEvaluationWithTargets } from '@/lib/services/periodic-reports.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PeriodicReportDoc } from '@/lib/types/domains/academic';
import { formatDateTimeTr } from '@/lib/utils/date';

export interface PeriodicReportViewerDrawerProps {
  open: boolean;
  onClose: () => void;
  report: PeriodicReportDoc | null;
  studentName?: string;
  canManagePdfAndShare?: boolean;
  onRegeneratePdf?: (report: PeriodicReportDoc) => Promise<void>;
  onToggleShareWithParent?: (
    report: PeriodicReportDoc,
    nextShare: boolean
  ) => Promise<void>;
  isSubmittingAction?: boolean;
}

export const PeriodicReportViewerDrawer: React.FC<
  PeriodicReportViewerDrawerProps
> = ({
  open,
  onClose,
  report,
  studentName,
  canManagePdfAndShare = false,
  onRegeneratePdf,
  onToggleShareWithParent,
  isSubmittingAction = false,
}) => {
  const { t, formatNumber } = useI18nStore();

  const parsedEvaluation = useMemo(
    () => parseCoachEvaluationWithTargets(report?.coachEvaluation),
    [report?.coachEvaluation]
  );

  if (!report) {
    return null;
  }

  const metrics = report.metricsSnapshot ?? {};
  const isShared = report.sentToParentAt !== null;
  const periodLabel =
    report.periodType === 'monthly'
      ? t('periodicReports.periodMonthly')
      : t('periodicReports.periodWeekly');

  const handlePrint = (): void => {
    window.print();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      widthClassName="max-w-2xl"
      title={t('periodicReports.viewerDrawerTitle')}
      description={`${studentName ?? report.studentId} • ${report.periodStart} – ${report.periodEnd}`}
    >
      <div className="space-y-[var(--space-5)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{periodLabel}</Badge>
            <Badge tone={isShared ? 'success' : 'neutral'} dot>
              {isShared
                ? t('periodicReports.sharedWithParentBadge')
                : t('periodicReports.draftPrivateBadge')}
            </Badge>
            {report.pdfDownloadUrl ? (
              <Badge tone="info">{t('periodicReports.pdfReadyBadge')}</Badge>
            ) : (
              <Badge tone="warning">{t('periodicReports.pdfPendingBadge')}</Badge>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Printer className="h-4 w-4" />}
            onClick={handlePrint}
          >
            {t('periodicReports.printReportCta')}
          </Button>
        </div>

        <section
          aria-label={t('periodicReports.metricsSectionTitle')}
          className="grid grid-cols-2 sm:grid-cols-3 gap-[var(--space-3)]"
        >
          <Card padding="sm" className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.metricCompletedTasks')}
            </span>
            <p className="text-[length:var(--text-xl)] font-semibold text-[var(--text-primary)]">
              {formatNumber(metrics.completedTaskCount ?? 0)}
            </p>
          </Card>

          <Card padding="sm" className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.metricStudyMinutes')}
            </span>
            <p className="text-[length:var(--text-xl)] font-semibold text-[var(--text-primary)]">
              {formatNumber(metrics.totalStudyMinutes ?? 0)} dk
            </p>
          </Card>

          <Card padding="sm" className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.metricSolvedQuestions')}
            </span>
            <p className="text-[length:var(--text-xl)] font-semibold text-[var(--text-primary)]">
              {formatNumber(metrics.solvedQuestionCount ?? 0)}
            </p>
          </Card>

          <Card padding="sm" className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.metricExamCount')}
            </span>
            <p className="text-[length:var(--text-xl)] font-semibold text-[var(--text-primary)]">
              {formatNumber(metrics.examCount ?? 0)}
            </p>
          </Card>

          <Card padding="sm" className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.metricAverageNet')}
            </span>
            <p className="text-[length:var(--text-xl)] font-semibold text-[var(--accent-primary)]">
              {formatNumber(metrics.averageNet ?? 0)}
            </p>
          </Card>

          <Card padding="sm" className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.metricAttendanceRate')}
            </span>
            <p className="text-[length:var(--text-xl)] font-semibold text-[var(--status-success)]">
              %{formatNumber(metrics.attendanceRate ?? 0)}
            </p>
          </Card>
        </section>

        <Card padding="md" className="space-y-2">
          <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold text-[length:var(--text-sm)]">
            <FileText className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>{t('periodicReports.coachEvaluationLabel')}</span>
          </div>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
            {parsedEvaluation.comment ||
              t('periodicReports.noCoachEvaluationFallback')}
          </p>
        </Card>

        <Card padding="md" className="space-y-3">
          <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold text-[length:var(--text-sm)]">
            <Target className="h-4 w-4 text-[var(--status-success)]" />
            <span>{t('periodicReports.nextTargetsTitle')}</span>
          </div>
          {parsedEvaluation.targets.length > 0 ? (
            <ul className="space-y-2">
              {parsedEvaluation.targets.map((target, index) => (
                <li
                  key={`${index}-${target.slice(0, 16)}`}
                  className="flex items-start gap-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]"
                >
                  <CheckCircle2 className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5" />
                  <span>{target}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
              {t('periodicReports.noNextTargetsFallback')}
            </p>
          )}
        </Card>

        <Card padding="md" className="space-y-2 bg-[var(--bg-surface-elevated)]">
          <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold text-[length:var(--text-sm)]">
            <Sparkles className="h-4 w-4 text-[var(--accent-secondary)]" />
            <span>{t('periodicReports.aiSummaryTitle')}</span>
          </div>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
            {report.aiAnalysisText || t('periodicReports.aiFaz4Notice')}
          </p>
        </Card>

        <Card padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('periodicReports.pdfDocumentSectionTitle')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {report.pdfStoragePath ?? t('periodicReports.pdfNotGeneratedYet')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {report.pdfDownloadUrl && (
                <a
                  href={report.pdfDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-[length:var(--text-xs)] font-medium hover:bg-[var(--accent-primary-hover)] transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('periodicReports.downloadPdfCta')}</span>
                </a>
              )}
              {canManagePdfAndShare && onRegeneratePdf && (
                <Button
                  variant="outline"
                  size="sm"
                  isSubmitting={isSubmittingAction}
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  onClick={() => void onRegeneratePdf(report)}
                >
                  {report.pdfDownloadUrl
                    ? t('periodicReports.regeneratePdfCta')
                    : t('periodicReports.generatePdfCta')}
                </Button>
              )}
            </div>
          </div>

          {canManagePdfAndShare && onToggleShareWithParent && (
            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <Switch
                checked={isShared}
                disabled={isSubmittingAction}
                label={t('periodicReports.shareWithParentSwitchLabel')}
                description={t('periodicReports.shareWithParentSwitchDesc')}
                onChange={(nextVal) =>
                  void onToggleShareWithParent(report, nextVal)
                }
              />
            </div>
          )}

          {report.sentToParentAt &&
            typeof report.sentToParentAt.toDate === 'function' && (
              <p className="text-[length:var(--text-xs)] text-[var(--status-success)]">
                {t('periodicReports.sharedAtLabel', {
                  date: formatDateTimeTr(report.sentToParentAt.toDate()),
                })}
              </p>
            )}
        </Card>
      </div>
    </Drawer>
  );
};
