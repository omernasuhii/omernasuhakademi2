// FILE: src/pages/parent/academic/ParentExamDetailDrawer.tsx
import { useEffect, useState } from 'react';
import { AlertTriangle, FileBarChart2, Sparkles } from 'lucide-react';
import {
  Badge,
  Card,
  DataStateBoundary,
  Drawer,
} from '@/components/ui';
import {
  parentAcademicService,
  type ParentExamDetailView,
} from '@/lib/services/parent-academic.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';

export interface ParentExamDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  familyLink: FamilyLinkDoc;
  examResultId: string | null;
}

export function ParentExamDetailDrawer({
  open,
  onClose,
  familyLink,
  examResultId,
}: ParentExamDetailDrawerProps) {
  const { t, formatNumber } = useI18nStore();
  const [detail, setDetail] = useState<ParentExamDetailView | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!open || !examResultId) {
      setDetail(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    parentAcademicService
      .getParentExamDetailReadOnly(familyLink, examResultId)
      .then((res) => {
        if (!cancelled) {
          setDetail(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, examResultId, familyLink]);

  const errorItems = detail?.analysis
    ? Object.entries(detail.analysis.errorItems ?? {})
    : [];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={detail?.exam.examName ?? t('parentExams.detailDrawerTitle')}
      description={
        detail
          ? `${detail.exam.examDate} • ${t(`exams.type_${detail.exam.examType}`)}`
          : t('parentExams.detailDrawerSubtitle')
      }
      widthClassName="max-w-2xl"
    >
      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!loading && !detail}
      >
        {detail && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={detail.exam.orgId ? 'info' : 'neutral'}>
                {detail.exam.orgId
                  ? t('exams.orgMockBadge')
                  : t('exams.individualBadge')}
              </Badge>
              <Badge tone="success">
                {t('exams.totalNetLabel')}: {formatNumber(detail.exam.totalNet)}{' '}
                {t('exams.netUnit')}
              </Badge>
              {detail.exam.rankPosition !== null && (
                <Badge tone="neutral">
                  {t('exams.rankPositionLabel')}: #
                  {formatNumber(detail.exam.rankPosition)}
                </Badge>
              )}
              {detail.exam.percentile !== null && (
                <Badge tone="neutral">
                  {t('exams.percentileLabel')}: %{detail.exam.percentile}
                </Badge>
              )}
            </div>

            <Card className="p-4 space-y-3">
              <div className="flex items-center gap-2">
                <FileBarChart2
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('parentExams.subjectScoresTitle')}
                </h3>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-[length:var(--text-sm)]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      <th className="py-2 text-left font-medium">
                        {t('exams.subjectColumn')}
                      </th>
                      <th className="py-2 text-right font-medium">
                        {t('exams.correctShort')}
                      </th>
                      <th className="py-2 text-right font-medium">
                        {t('exams.wrongShort')}
                      </th>
                      <th className="py-2 text-right font-medium">
                        {t('exams.emptyShort')}
                      </th>
                      <th className="py-2 text-right font-medium">
                        {t('exams.netUnit')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {Object.entries(detail.exam.scores ?? {}).map(
                      ([subjectId, score]) => (
                        <tr key={subjectId}>
                          <td className="py-2 font-medium text-[var(--text-primary)]">
                            {detail.subjectsById[subjectId] ?? subjectId}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-[var(--status-success)]">
                            {score.correct}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-[var(--status-danger)]">
                            {score.wrong}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-[var(--text-muted)]">
                            {score.empty}
                          </td>
                          <td className="py-2 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                            {formatNumber(score.net)}
                          </td>
                        </tr>
                      )
                    )}
                    <tr className="bg-[var(--bg-surface-elevated)] font-semibold">
                      <td className="py-2 px-1 text-[var(--text-primary)]">
                        {t('parentExams.totalRowLabel')}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-[var(--status-success)]">
                        {detail.totals.totalCorrect}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-[var(--status-danger)]">
                        {detail.totals.totalWrong}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {detail.totals.totalEmpty}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-[var(--accent-primary)]">
                        {formatNumber(detail.exam.totalNet)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <AlertTriangle
                    className="h-4 w-4 text-[var(--status-warning)]"
                    aria-hidden="true"
                  />
                  {t('exams.errorAnalysisTitle')}
                </h3>
                <Badge tone={errorItems.length > 0 ? 'warning' : 'neutral'}>
                  {errorItems.length} {t('exams.loggedErrorsUnit')}
                </Badge>
              </div>

              {errorItems.length === 0 ? (
                <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                  {t('exams.noErrorItemsYet')}
                </p>
              ) : (
                <ul className="space-y-2">
                  {errorItems.map(([itemKey, item]) => (
                    <li
                      key={itemKey}
                      className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                          {detail.subjectsById[item.subjectId] ??
                            item.subjectId}{' '}
                          • {item.topicId}
                          {typeof item.questionNo === 'number'
                            ? ` (#${item.questionNo})`
                            : ''}
                        </span>
                        <Badge tone="warning">
                          {t(`exams.reason_${item.errorReason}`)}
                        </Badge>
                      </div>
                      {item.note && (
                        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                          {item.note}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-4 space-y-2">
              <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Sparkles
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                {t('exams.coachAndAiSummaryTitle')}
              </h3>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed break-words">
                {detail.analysis?.aiSummary ||
                  t('parentExams.noCoachEvaluationYet')}
              </p>
            </Card>
          </div>
        )}
      </DataStateBoundary>
    </Drawer>
  );
}
