// FILE: src/pages/parent/reports/ParentPersonalitySummariesView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Brain,
  ClipboardCheck,
  Eye,
  Lock,
  MessageSquareQuote,
} from 'lucide-react';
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
  type ParentAssessmentsBundle,
  type ParentAssessmentSummaryItem,
} from '@/lib/services/parent-reports-assessments.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import { formatDateTr } from '@/lib/utils/date';
import { ParentAssessmentSummaryDrawer } from './ParentAssessmentSummaryDrawer';

export interface ParentPersonalitySummariesViewProps {
  familyLink: FamilyLinkDoc;
  studentName: string;
}

export const ParentPersonalitySummariesView: React.FC<
  ParentPersonalitySummariesViewProps
> = ({ familyLink, studentName }) => {
  const { t, formatNumber } = useI18nStore();

  const [templateFilter, setTemplateFilter] = useState<string>('all');
  const [bundle, setBundle] = useState<ParentAssessmentsBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);
  const [selectedItem, setSelectedItem] =
    useState<ParentAssessmentSummaryItem | null>(null);

  const loadSummaries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data =
        await parentReportsAssessmentsService.listParentAssessmentSummariesPaginated(
          familyLink,
          { templateId: templateFilter, limit: 25 }
        );
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink, templateFilter]);

  useEffect(() => {
    void loadSummaries();
  }, [loadSummaries]);

  const handleLoadMore = async (): Promise<void> => {
    if (!bundle?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next =
        await parentReportsAssessmentsService.listParentAssessmentSummariesPaginated(
          familyLink,
          {
            templateId: templateFilter,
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
                completedCount:
                  prev.stats.completedCount + next.stats.completedCount,
                dominantLearningStyle:
                  prev.stats.dominantLearningStyle ??
                  next.stats.dominantLearningStyle,
                coachEvaluatedCount:
                  prev.stats.coachEvaluatedCount +
                  next.stats.coachEvaluatedCount,
              },
            }
          : next
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const columns = useMemo<ColumnDef<ParentAssessmentSummaryItem>[]>(
    () => [
      {
        key: 'title',
        label: t('parentPersonality.colInventoryName'),
        render: (row) => (
          <span className="font-medium text-[var(--text-primary)]">
            {row.templateTitle}
          </span>
        ),
      },
      {
        key: 'category',
        label: t('parentPersonality.colCategory'),
        render: (row) => <Badge tone="neutral">{row.category}</Badge>,
      },
      {
        key: 'completedAt',
        label: t('parentPersonality.colCompletedAt'),
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
            {row.completedAt && typeof row.completedAt.toDate === 'function'
              ? formatDateTr(row.completedAt.toDate())
              : '—'}
          </span>
        ),
      },
      {
        key: 'resultLabel',
        label: t('parentPersonality.colResultLabel'),
        render: (row) => (
          <Badge tone="accent">
            {row.resultLabel?.trim() ||
              t('parentPersonality.noResultLabelShort')}
          </Badge>
        ),
      },
      {
        key: 'coachEval',
        label: t('parentPersonality.colCoachEvalStatus'),
        render: (row) =>
          row.coachEvaluation?.trim() ? (
            <Badge tone="success" dot>
              {t('parentPersonality.coachEvaluatedBadge')}
            </Badge>
          ) : (
            <Badge tone="warning">
              {t('parentPersonality.coachPendingBadge')}
            </Badge>
          ),
      },
      {
        key: 'actions',
        label: t('parentPersonality.colActions'),
        align: 'right',
        render: (row) => (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setSelectedItem(row)}
          >
            {t('parentPersonality.inspectSummaryCta')}
          </Button>
        ),
      },
    ],
    [t]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
            {t('parentPersonality.heading')}
          </h2>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('parentPersonality.subtitle', { studentName })}
          </p>
        </div>
        <Badge tone="neutral">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3 w-3" aria-hidden="true" />
            {t('parentPersonality.readOnlyPdrBadge')}
          </span>
        </Badge>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadSummaries()}
      >
        {bundle && (
          <div className="space-y-5">
            <section
              aria-label={t('parentPersonality.kpiSectionAria')}
              className="grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentPersonality.kpiCompletedCount')}
                  </span>
                  <ClipboardCheck
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {formatNumber(bundle.stats.completedCount)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentPersonality.kpiCompletedHint')}
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentPersonality.kpiDominantStyle')}
                  </span>
                  <Brain
                    className="h-4 w-4 text-[var(--status-info)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)] truncate">
                  {bundle.stats.dominantLearningStyle ??
                    t('parentPersonality.kpiDominantStyleEmpty')}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentPersonality.kpiDominantStyleHint')}
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentPersonality.kpiCoachEvaluated')}
                  </span>
                  <MessageSquareQuote
                    className="h-4 w-4 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--status-success)]">
                  {formatNumber(bundle.stats.coachEvaluatedCount)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentPersonality.kpiCoachEvaluatedHint')}
                </p>
              </Card>
            </section>

            <Card className="p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('parentPersonality.tableTitle')}
                </h3>
                {bundle.templates.length > 1 && (
                  <div className="w-56">
                    <Select
                      aria-label={t('parentPersonality.filterTemplateAria')}
                      value={templateFilter}
                      onChange={(e) => setTemplateFilter(e.target.value)}
                      options={[
                        {
                          value: 'all',
                          label: t('parentPersonality.filterTemplateAll'),
                        },
                        ...bundle.templates.map((tpl) => ({
                          value: tpl.id,
                          label: tpl.title,
                        })),
                      ]}
                    />
                  </div>
                )}
              </div>

              <DataTable
                columns={columns}
                data={bundle.items}
                getRowKey={(row) => row.id}
                ariaLabel={t('parentPersonality.tableAria')}
                emptyTitle={t('parentPersonality.emptyTitle')}
                emptyDescription={t('parentPersonality.emptyDesc')}
                hasMore={bundle.hasMore}
                isLoadingMore={loadingMore}
                onLoadMore={() => void handleLoadMore()}
              />
            </Card>
          </div>
        )}
      </DataStateBoundary>

      <ParentAssessmentSummaryDrawer
        open={selectedItem !== null}
        onClose={() => setSelectedItem(null)}
        item={selectedItem}
        studentName={studentName}
      />
    </div>
  );
};
