// FILE: src/pages/coach/reports/CreatePeriodicReportModal.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  toast,
  type SelectOption,
} from '@/components/ui';
import { formatIsoDateKey } from '@/lib/services/daily-program.service';
import {
  periodicReportsService,
  type ComputedPeriodMetricsBundle,
  type ReportPeriodType,
} from '@/lib/services/periodic-reports.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CoachPortfolioItem } from '@/lib/services/coach-portfolio.service';

export interface CreatePeriodicReportModalProps {
  open: boolean;
  onClose: () => void;
  coachId: string;
  students: readonly CoachPortfolioItem[];
  onCreated: () => Promise<void>;
}

function buildDefaultDates(periodType: ReportPeriodType): {
  start: string;
  end: string;
} {
  const now = new Date();
  const end = formatIsoDateKey(now);
  const startDate = new Date(now.getTime());
  startDate.setDate(startDate.getDate() - (periodType === 'monthly' ? 29 : 6));
  return {
    start: formatIsoDateKey(startDate),
    end,
  };
}

export const CreatePeriodicReportModal: React.FC<
  CreatePeriodicReportModalProps
> = ({ open, onClose, coachId, students, onCreated }) => {
  const { t, formatNumber } = useI18nStore();

  const [studentId, setStudentId] = useState<string>('');
  const [periodType, setPeriodType] = useState<ReportPeriodType>('weekly');
  const [periodStart, setPeriodStart] = useState<string>(
    () => buildDefaultDates('weekly').start
  );
  const [periodEnd, setPeriodEnd] = useState<string>(
    () => buildDefaultDates('weekly').end
  );
  const [computed, setComputed] = useState<ComputedPeriodMetricsBundle | null>(
    null
  );
  const [isComputing, setIsComputing] = useState(false);
  const [evaluationText, setEvaluationText] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [targets, setTargets] = useState<string[]>([]);
  const [shareWithParent, setShareWithParent] = useState(true);
  const [autoGeneratePdf, setAutoGeneratePdf] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open && !studentId && students.length > 0) {
      setStudentId(students[0]!.link.studentId);
    }
  }, [open, studentId, students]);

  const runComputeMetrics = useCallback(async () => {
    if (!studentId || !periodStart || !periodEnd || periodStart > periodEnd) {
      return;
    }
    setIsComputing(true);
    try {
      const res = await periodicReportsService.computeStudentPeriodMetrics(
        studentId,
        periodStart,
        periodEnd
      );
      setComputed(res);
    } catch {
      toast.error(t('periodicReports.metricsComputeError'));
    } finally {
      setIsComputing(false);
    }
  }, [studentId, periodStart, periodEnd, t]);

  useEffect(() => {
    if (open && studentId) {
      void runComputeMetrics();
    }
  }, [open, studentId, runComputeMetrics]);

  const handlePeriodTypeChange = (nextType: ReportPeriodType): void => {
    setPeriodType(nextType);
    const range = buildDefaultDates(nextType);
    setPeriodStart(range.start);
    setPeriodEnd(range.end);
  };

  const handleAddTarget = (): void => {
    const clean = targetInput.trim();
    if (!clean) return;
    if (targets.length >= 8) return;
    setTargets((prev) => [...prev, clean]);
    setTargetInput('');
  };

  const handleRemoveTarget = (idx: number): void => {
    setTargets((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (
    e: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    e.preventDefault();
    if (!studentId || isSubmitting) return;
    if (!periodStart || !periodEnd || periodStart > periodEnd) {
      toast.warning(t('periodicReports.invalidDateRangeWarning'));
      return;
    }

    const selectedPortfolio = students.find(
      (s) => s.link.studentId === studentId
    );
    const orgId = selectedPortfolio?.link.orgId ?? null;

    setIsSubmitting(true);
    try {
      const finalMetrics =
        computed?.metricsSnapshot ??
        (
          await periodicReportsService.computeStudentPeriodMetrics(
            studentId,
            periodStart,
            periodEnd
          )
        ).metricsSnapshot;

      const res = await periodicReportsService.createPeriodicReportWithPdf({
        orgId,
        studentId,
        coachId,
        periodType,
        periodStart,
        periodEnd,
        metricsSnapshot: finalMetrics,
        coachEvaluationText: evaluationText,
        nextPeriodTargets: targets,
        shareWithParent,
        autoGeneratePdf,
      });

      if (res.pdfError) {
        toast.warning(t('periodicReports.createdWithoutPdfWarning'));
      } else {
        toast.success(t('periodicReports.createdSuccessToast'));
      }

      setEvaluationText('');
      setTargets([]);
      setTargetInput('');
      await onCreated();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('periodicReports.createErrorToast')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const studentOptions: SelectOption[] = students.map((item) => ({
    value: item.link.studentId,
    label: item.studentName,
  }));

  const periodOptions: SelectOption[] = [
    { value: 'weekly', label: t('periodicReports.periodWeekly') },
    { value: 'monthly', label: t('periodicReports.periodMonthly') },
  ];

  const metrics = computed?.metricsSnapshot;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('periodicReports.createModalTitle')}
      description={t('periodicReports.createModalDesc')}
    >
      <form onSubmit={handleSubmit} className="space-y-[var(--space-4)]">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-[var(--space-3)]">
          <Select
            label={t('periodicReports.fieldStudent')}
            required
            value={studentId}
            options={studentOptions}
            placeholder={t('periodicReports.selectStudentPlaceholder')}
            onChange={(e) => setStudentId(e.target.value)}
          />
          <Select
            label={t('periodicReports.fieldPeriodType')}
            required
            value={periodType}
            options={periodOptions}
            onChange={(e) =>
              handlePeriodTypeChange(
                e.target.value === 'monthly' ? 'monthly' : 'weekly'
              )
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-[var(--space-3)] items-end">
          <Input
            type="date"
            label={t('periodicReports.fieldPeriodStart')}
            required
            value={periodStart}
            onChange={(e) => setPeriodStart(e.target.value)}
          />
          <Input
            type="date"
            label={t('periodicReports.fieldPeriodEnd')}
            required
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
          />
        </div>

        <Card padding="sm" className="bg-[var(--bg-surface-elevated)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {t('periodicReports.autoComputedSummaryTitle')}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              isSubmitting={isComputing}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void runComputeMetrics()}
            >
              {t('periodicReports.recalculateCta')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone="neutral">
              {t('periodicReports.metricCompletedTasks')}:{' '}
              {formatNumber(metrics?.completedTaskCount ?? 0)}
            </Badge>
            <Badge tone="info">
              {t('periodicReports.metricStudyMinutes')}:{' '}
              {formatNumber(metrics?.totalStudyMinutes ?? 0)} dk
            </Badge>
            <Badge tone="accent">
              {t('periodicReports.metricSolvedQuestions')}:{' '}
              {formatNumber(metrics?.solvedQuestionCount ?? 0)}
            </Badge>
            <Badge tone="warning">
              {t('periodicReports.metricExamCount')}:{' '}
              {formatNumber(metrics?.examCount ?? 0)}
            </Badge>
            <Badge tone="success">
              {t('periodicReports.metricAverageNet')}:{' '}
              {formatNumber(metrics?.averageNet ?? 0)}
            </Badge>
            <Badge tone="neutral">
              {t('periodicReports.metricAttendanceRate')}: %
              {formatNumber(metrics?.attendanceRate ?? 0)}
            </Badge>
          </div>
        </Card>

        <Textarea
          label={t('periodicReports.coachEvaluationLabel')}
          placeholder={t('periodicReports.coachEvaluationPlaceholder')}
          rows={4}
          value={evaluationText}
          onChange={(e) => setEvaluationText(e.target.value)}
        />

        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
            <Input
              label={t('periodicReports.nextTargetsTitle')}
              placeholder={t('periodicReports.nextTargetPlaceholder')}
              value={targetInput}
              containerClassName="flex-1"
              onChange={(e) => setTargetInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddTarget();
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={handleAddTarget}
            >
              {t('periodicReports.addTargetCta')}
            </Button>
          </div>

          {targets.length > 0 && (
            <ul className="space-y-1.5">
              {targets.map((item, idx) => (
                <li
                  key={`${idx}-${item}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] text-[length:var(--text-sm)] text-[var(--text-primary)]"
                >
                  <span className="truncate">
                    {idx + 1}. {item}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t('common.delete')}
                    onClick={() => handleRemoveTarget(idx)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
          <Switch
            checked={shareWithParent}
            label={t('periodicReports.shareWithParentSwitchLabel')}
            description={t('periodicReports.shareWithParentSwitchDesc')}
            onChange={setShareWithParent}
          />
          <Switch
            checked={autoGeneratePdf}
            label={t('periodicReports.autoGeneratePdfLabel')}
            description={t('periodicReports.autoGeneratePdfDesc')}
            onChange={setAutoGeneratePdf}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            isSubmitting={isSubmitting}
            disabled={!studentId}
          >
            {t('periodicReports.submitReportCta')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
