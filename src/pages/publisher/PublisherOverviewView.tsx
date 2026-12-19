// FILE: src/pages/publisher/PublisherOverviewView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  FilePlus2,
  PenTool,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { usePublisherContext } from '@/components/commerce/PublisherContextGuard';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  SkeletonLoader,
  type ColumnDef,
} from '@/components/ui';
import {
  callGetPublisherBookAnalytics,
  type GetPublisherBookAnalyticsResult,
  type PublisherBookAdoptionRow,
} from '@/lib/services/functions-client.service';
import { publisherService } from '@/lib/services/publisher.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  PublisherDraftDoc,
  PublisherQuestionDoc,
} from '@/lib/types/domains/institution-publisher';
import { calculateRoyaltyTotals, formatOrderCurrency } from '@/lib/utils/commerce-calc';

export interface PublisherOverviewViewProps {
  onNavigate: (routePath: string) => void;
}

export const PublisherOverviewView: React.FC<PublisherOverviewViewProps> = ({
  onNavigate,
}) => {
  const { orgId } = usePublisherContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [analytics, setAnalytics] =
    useState<GetPublisherBookAnalyticsResult | null>(null);
  const [questions, setQuestions] = useState<PublisherQuestionDoc[]>([]);
  const [drafts, setDrafts] = useState<PublisherDraftDoc[]>([]);
  const [totalRoyaltiesNet, setTotalRoyaltiesNet] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [analyticsRes, qList, dList, payouts] = await Promise.all([
        callGetPublisherBookAnalytics(orgId).catch(
          (): GetPublisherBookAnalyticsResult => ({
            orgId,
            verifiedCatalogCount: 0,
            pendingCatalogCount: 0,
            rejectedCatalogCount: 0,
            totalStudentAdoptions: 0,
            books: [],
          })
        ),
        publisherService.listQuestions(orgId, { limit: 80 }),
        publisherService.listDrafts(orgId),
        publisherService.listPayoutAccruals(orgId).catch(() => []),
      ]);

      setAnalytics(analyticsRes);
      setQuestions(qList);
      setDrafts(dList);
      setTotalRoyaltiesNet(calculateRoyaltyTotals(payouts).totalNet);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('publisher.overview.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (loading) {
    return <SkeletonLoader variant="card" count={3} />;
  }

  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('publisher.overview.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const approvedQuestionsCount = questions.filter(
    (q) => q.reviewStatus === 'approved'
  ).length;
  const pendingReviewCount = questions.filter(
    (q) => q.reviewStatus === 'pending_review'
  ).length;
  const estimatedQuestionRoyalty = questions
    .filter((q) => q.reviewStatus === 'approved')
    .reduce((sum, q) => sum + (q.royaltyAmount || 0), 0);

  const maxAdoption = Math.max(
    1,
    ...(analytics?.books.map((b) => b.activeStudentsCount) ?? [1])
  );

  const columns: ColumnDef<PublisherBookAdoptionRow>[] = [
    {
      key: 'title',
      label: t('publisher.overview.colBook'),
      sortable: true,
      sortValue: (row) => row.title,
      render: (row) => (
        <div className="min-w-0">
          <div className="font-medium text-[var(--text-primary)] truncate">
            {row.title}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.resourceType}
          </div>
        </div>
      ),
    },
    {
      key: 'adoptionBar',
      label: t('publisher.overview.colAdoptionShare'),
      render: (row) => {
        const pct = Math.round((row.activeStudentsCount / maxAdoption) * 100);
        return (
          <div className="w-40 flex items-center gap-2">
            <div className="h-2 flex-1 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-xs font-mono tabular-nums text-[var(--text-muted)] w-10 text-right">
              {pct}%
            </span>
          </div>
        );
      },
    },
    {
      key: 'activeStudentsCount',
      label: t('publisher.overview.colActiveStudents'),
      align: 'right',
      sortable: true,
      sortValue: (row) => row.activeStudentsCount,
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
          {row.activeStudentsCount.toLocaleString('tr-TR')}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t('publisher.overview.kpiVerifiedBooks')}
            </span>
            <BookOpen className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {analytics?.verifiedCatalogCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {t('publisher.overview.pendingProposalMeta', {
              count: analytics?.pendingCatalogCount ?? 0,
            })}
          </div>
        </Card>

        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t('publisher.overview.kpiActiveAdoptions')}
            </span>
            <Users className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {(analytics?.totalStudentAdoptions ?? 0).toLocaleString('tr-TR')}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {t('publisher.overview.anonymousPrivacyHint')}
          </div>
        </Card>

        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t('publisher.overview.kpiQuestionsApproved')}
            </span>
            <CheckCircle2 className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {approvedQuestionsCount}{' '}
            <span className="text-sm font-normal text-[var(--text-muted)]">
              / {questions.length}
            </span>
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {t('publisher.overview.pendingQuestionsMeta', {
              count: pendingReviewCount,
            })}
          </div>
        </Card>

        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t('publisher.overview.kpiRoyaltySummary')}
            </span>
            <Clock className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatOrderCurrency(
              totalRoyaltiesNet > 0 ? totalRoyaltiesNet : estimatedQuestionRoyalty
            )}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {t('publisher.overview.draftsCountMeta', {
              count: drafts.length,
            })}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                {t('publisher.overview.adoptionTableTitle')}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {t('publisher.overview.adoptionTableDesc')}
              </p>
            </div>
            <Badge tone="info" size="sm">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {t('publisher.overview.kvkkAnonymousBadge')}
              </span>
            </Badge>
          </div>

          {analytics && analytics.books.length > 0 ? (
            <DataTable
              columns={columns}
              data={analytics.books}
              getRowKey={(row) => row.resourceId}
              ariaLabel={t('publisher.overview.adoptionTableTitle')}
            />
          ) : (
            <EmptyState
              title={t('publisher.overview.emptyBooksTitle')}
              description={t('publisher.overview.emptyBooksDesc')}
              actionLabel={t('publisher.overview.goToDraftsCta')}
              onAction={() => onNavigate('/yayinci/taslaklar')}
            />
          )}
        </Card>

        <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {t('publisher.overview.quickActionsTitle')}
            </h3>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {t('publisher.overview.quickActionsDesc')}
            </p>
          </div>

          <div className="space-y-2.5">
            <Button
              variant="primary"
              className="w-full justify-between"
              leftIcon={<PenTool className="h-4 w-4" />}
              rightIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => onNavigate('/yayinci/soru-studyosu')}
            >
              {t('publisher.overview.actionQuestionStudio')}
            </Button>
            <Button
              variant="outline"
              className="w-full justify-between"
              leftIcon={<FilePlus2 className="h-4 w-4" />}
              rightIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => onNavigate('/yayinci/taslaklar')}
            >
              {t('publisher.overview.actionDraftsCatalog')}
            </Button>
            <Button
              variant="outline"
              className="w-full justify-between"
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              rightIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => onNavigate('/yayinci/redaksiyon-onay')}
            >
              {t('publisher.overview.actionEditorialQueue')}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
};
