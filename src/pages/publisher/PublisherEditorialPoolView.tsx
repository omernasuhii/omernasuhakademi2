// FILE: src/pages/publisher/PublisherEditorialPoolView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Eye, RotateCcw, XCircle } from 'lucide-react';
import { usePublisherContext } from '@/components/commerce/PublisherContextGuard';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  SkeletonLoader,
  Tabs,
  toast,
  type ColumnDef,
} from '@/components/ui';
import {
  publisherService,
  type QuestionReviewStatus,
} from '@/lib/services/publisher.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PublisherQuestionDoc } from '@/lib/types/domains/institution-publisher';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import { formatOrderCurrency } from '@/lib/utils/commerce-calc';

type EditorialTabKey = 'pending_review' | 'approved' | 'rejected' | 'catalog';

export const PublisherEditorialPoolView: React.FC = () => {
  const { orgId } = usePublisherContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<EditorialTabKey>('pending_review');
  const [questions, setQuestions] = useState<PublisherQuestionDoc[]>([]);
  const [catalogProposals, setCatalogProposals] = useState<ResourceCatalogDoc[]>(
    []
  );
  const [selectedQuestion, setSelectedQuestion] =
    useState<PublisherQuestionDoc | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [qList, cList] = await Promise.all([
        publisherService.listQuestions(orgId, { limit: 100 }),
        publisherService.listCatalogProposals(orgId),
      ]);
      setQuestions(qList);
      setCatalogProposals(cList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('publisher.editorial.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTransition = async (
    q: PublisherQuestionDoc,
    nextStatus: QuestionReviewStatus
  ) => {
    setUpdatingId(q.id);
    try {
      await publisherService.transitionQuestionReview(q.id, orgId, nextStatus);
      toast.success(t('publisher.editorial.statusUpdatedToast'));
      setSelectedQuestion(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading) return <SkeletonLoader variant="table" count={4} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('publisher.editorial.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const pendingQuestions = questions.filter(
    (q) => q.reviewStatus === 'pending_review'
  );
  const approvedQuestions = questions.filter(
    (q) => q.reviewStatus === 'approved'
  );
  const rejectedQuestions = questions.filter(
    (q) => q.reviewStatus === 'rejected'
  );

  const visibleQuestions =
    activeTab === 'pending_review'
      ? pendingQuestions
      : activeTab === 'approved'
        ? approvedQuestions
        : rejectedQuestions;

  const questionColumns: ColumnDef<PublisherQuestionDoc>[] = [
    {
      key: 'questionText',
      label: t('publisher.studio.colQuestion'),
      render: (row) => (
        <div className="max-w-md">
          <div className="font-medium text-[var(--text-primary)] line-clamp-2">
            {row.questionText || t('publisher.studio.imageOnlyLabel')}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.subjectId} · {row.topicId}
          </div>
        </div>
      ),
    },
    {
      key: 'correctAnswer',
      label: t('publisher.editorial.colCorrectAnswer'),
      align: 'center',
      render: (row) => (
        <span className="font-mono font-semibold text-[var(--text-primary)]">
          {row.correctAnswer}
        </span>
      ),
    },
    {
      key: 'royaltyAmount',
      label: t('publisher.studio.colRoyalty'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {formatOrderCurrency(row.royaltyAmount)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('publisher.studio.colActions'),
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Eye className="h-3.5 w-3.5" />}
            onClick={() => setSelectedQuestion(row)}
          >
            {t('publisher.editorial.inspectCta')}
          </Button>
          {row.reviewStatus === 'pending_review' && (
            <Button
              size="sm"
              variant="primary"
              loading={updatingId === row.id}
              onClick={() => void handleTransition(row, 'approved')}
            >
              {t('publisher.editorial.approveCta')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const catalogColumns: ColumnDef<ResourceCatalogDoc>[] = [
    {
      key: 'title',
      label: t('publisher.drafts.colCatalogTitle'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.title}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.isbn ? `ISBN: ${row.isbn}` : row.resourceType}
          </div>
        </div>
      ),
    },
    {
      key: 'verificationStatus',
      label: t('publisher.drafts.colVerification'),
      render: (row) => (
        <Badge
          tone={
            row.verificationStatus === 'verified'
              ? 'success'
              : row.verificationStatus === 'rejected'
                ? 'danger'
                : 'warning'
          }
          size="sm"
        >
          {t(`publisher.catalogStatus.${row.verificationStatus}`)}
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('publisher.editorial.title')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('publisher.editorial.subtitle')}
          </p>
        </div>

        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'pending_review',
              label: t('publisher.editorial.tabPending'),
              badgeCount: pendingQuestions.length,
            },
            {
              key: 'approved',
              label: t('publisher.editorial.tabApproved'),
              badgeCount: approvedQuestions.length,
            },
            {
              key: 'rejected',
              label: t('publisher.editorial.tabRejected'),
              badgeCount: rejectedQuestions.length,
            },
            {
              key: 'catalog',
              label: t('publisher.editorial.tabCatalog'),
              badgeCount: catalogProposals.length,
            },
          ]}
        />

        <div className="mt-5">
          {activeTab === 'catalog' ? (
            catalogProposals.length > 0 ? (
              <DataTable
                columns={catalogColumns}
                data={catalogProposals}
                getRowKey={(row) => row.id}
              />
            ) : (
              <EmptyState
                title={t('publisher.drafts.emptyProposalsTitle')}
                description={t('publisher.drafts.emptyProposalsDesc')}
              />
            )
          ) : visibleQuestions.length > 0 ? (
            <DataTable
              columns={questionColumns}
              data={visibleQuestions}
              getRowKey={(row) => row.id}
            />
          ) : (
            <EmptyState
              title={t('publisher.editorial.emptyQueueTitle')}
              description={t('publisher.editorial.emptyQueueDesc')}
            />
          )}
        </div>
      </Card>

      <Drawer
        open={Boolean(selectedQuestion)}
        onClose={() => setSelectedQuestion(null)}
        title={t('publisher.editorial.drawerTitle')}
        widthClassName="max-w-lg"
        footer={
          selectedQuestion ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                loading={updatingId === selectedQuestion.id}
                leftIcon={<RotateCcw className="h-4 w-4" />}
                onClick={() => void handleTransition(selectedQuestion, 'draft')}
              >
                {t('publisher.editorial.returnDraftCta')}
              </Button>
              <Button
                variant="danger"
                loading={updatingId === selectedQuestion.id}
                leftIcon={<XCircle className="h-4 w-4" />}
                onClick={() =>
                  void handleTransition(selectedQuestion, 'rejected')
                }
              >
                {t('publisher.editorial.rejectCta')}
              </Button>
              <Button
                variant="primary"
                loading={updatingId === selectedQuestion.id}
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={() =>
                  void handleTransition(selectedQuestion, 'approved')
                }
              >
                {t('publisher.editorial.approveCta')}
              </Button>
            </div>
          ) : null
        }
      >
        {selectedQuestion && (
          <div className="space-y-4">
            <div className="text-xs text-[var(--text-muted)]">
              {selectedQuestion.levelId} · {selectedQuestion.subjectId} ·{' '}
              {selectedQuestion.topicId}
            </div>
            {selectedQuestion.questionImageUrl && (
              <img
                src={selectedQuestion.questionImageUrl}
                alt={t('publisher.studio.colQuestion')}
                referrerPolicy="no-referrer"
                className="max-h-60 w-full rounded-xl border border-[var(--border-subtle)] object-contain bg-[var(--bg-canvas)]"
              />
            )}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-sm text-[var(--text-primary)] whitespace-pre-wrap">
              {selectedQuestion.questionText || t('publisher.studio.imageOnlyLabel')}
            </div>
            <div className="space-y-1.5">
              {selectedQuestion.options.map((opt) => (
                <div
                  key={opt.key}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                    opt.key === selectedQuestion.correctAnswer
                      ? 'border-[var(--status-success)] bg-[var(--status-success-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  <span className="font-mono font-bold">{opt.key})</span>
                  <span>{opt.text}</span>
                </div>
              ))}
            </div>
            {selectedQuestion.solutionText && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-secondary)]">
                <div className="font-semibold text-[var(--text-primary)] mb-1">
                  {t('publisher.studio.solutionTextLabel')}
                </div>
                {selectedQuestion.solutionText}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};
