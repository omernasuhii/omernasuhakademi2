// FILE: src/pages/coach/student/CoachStudentPersonalityPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Brain,
  ClipboardCheck,
  Clock,
  Eye,
  Lock,
  Sparkles,
} from 'lucide-react';
import { CoachStudentContextBar } from '@/components/coaching/CoachStudentContextBar';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  LockedState,
  Select,
  toast,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachPortfolioService,
  type CoachStudent360Bundle,
} from '@/lib/services/coach-portfolio.service';
import { personalityAssessmentsService } from '@/lib/services/personality-assessments.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';
import { CoachAssessmentReviewDrawer } from './components/CoachAssessmentReviewDrawer';

export const CoachStudentPersonalityPage: React.FC<PageComponentProps> = ({
  params,
  onNavigate,
}) => {
  const { t, formatDate, formatNumber } = useI18nStore();
  const { firebaseUser, profile, claims } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [responses, setResponses] = useState<AssessmentResponseDoc[]>([]);
  const [templateMap, setTemplateMap] = useState<
    Record<string, AssessmentTemplateDoc>
  >({});
  const [templateFilter, setTemplateFilter] = useState('all');
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeResponse, setActiveResponse] =
    useState<AssessmentResponseDoc | null>(null);

  const loadData = useCallback(async () => {
    if (!coachId || !studentId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const summary = await coachPortfolioService.getCoachStudent360Summary(
        coachId,
        studentId,
        claims.isSuperAdmin
      );
      setBundle(summary);
      if (!summary.access.allowed) {
        setIsLoading(false);
        return;
      }
      const [activeTpls, respPage] = await Promise.all([
        personalityAssessmentsService.listActiveAssessmentTemplates('all'),
        personalityAssessmentsService.listStudentResponsesPaginated(studentId, {
          templateId: templateFilter,
          limit: 25,
        }),
      ]);
      const resolvedMap =
        await personalityAssessmentsService.resolveTemplatesForResponses(
          activeTpls,
          respPage.items
        );
      setResponses(respPage.items);
      setTemplateMap(resolvedMap);
      setCursor(respPage.lastCursor);
      setHasMore(respPage.hasMore);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('coachPersonality.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [claims.isSuperAdmin, coachId, studentId, t, templateFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadMore = async () => {
    if (!studentId || !cursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next =
        await personalityAssessmentsService.listStudentResponsesPaginated(
          studentId,
          { templateId: templateFilter, cursor, limit: 25 }
        );
      const nextItems = [...responses, ...next.items];
      const resolvedMap =
        await personalityAssessmentsService.resolveTemplatesForResponses(
          Object.values(templateMap),
          nextItems
        );
      setResponses(nextItems);
      setTemplateMap(resolvedMap);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('coachPersonality.loadMoreError')
      );
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleSaveEvaluation = async (
    responseId: string,
    evaluationText: string
  ) => {
    if (!coachId || !studentId || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await personalityAssessmentsService.saveCoachAssessmentEvaluation({
        responseId,
        studentId,
        coachId,
        orgId: bundle?.access.primaryLink?.orgId ?? null,
        coachEvaluation: evaluationText,
        coachDisplayName: profile
          ? `${profile.firstName} ${profile.lastName}`.trim()
          : undefined,
      });
      toast.success(t('coachPersonality.evaluationSavedToast'));
      setActiveResponse(null);
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('coachPersonality.evaluationSaveError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const pendingEvaluationCount = useMemo(
    () => responses.filter((r) => !r.coachEvaluation).length,
    [responses]
  );

  const templateFilterOptions = useMemo(
    () => [
      { value: 'all', label: t('common.all') },
      ...Object.values(templateMap).map((tpl) => ({
        value: tpl.id,
        label: tpl.title,
      })),
    ],
    [t, templateMap]
  );

  const isFrozen = Boolean(bundle?.access.isFrozen);

  const columns: ColumnDef<AssessmentResponseDoc>[] = [
    {
      key: 'templateId',
      label: t('coachPersonality.colTemplate'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
          {templateMap[row.templateId]?.title ?? row.templateId}
        </span>
      ),
    },
    {
      key: 'resultLabel',
      label: t('coachPersonality.colResult'),
      render: (row) => <Badge tone="accent" size="sm">{row.resultLabel ?? '—'}</Badge>,
    },
    {
      key: 'totalScore',
      label: t('coachPersonality.colScore'),
      render: (row) => (
        <span className="font-mono tabular-nums text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {row.totalScore !== null ? formatNumber(row.totalScore) : '—'}
        </span>
      ),
    },
    {
      key: 'coachEvaluation',
      label: t('coachPersonality.colEvaluationStatus'),
      render: (row) => (
        <Badge tone={row.coachEvaluation ? 'success' : 'warning'} size="sm">
          {row.coachEvaluation ? t('coachPersonality.statusReviewed') : t('coachPersonality.statusAwaitingReview')}
        </Badge>
      ),
    },
    {
      key: 'completedAt',
      label: t('coachPersonality.colDate'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {row.completedAt?.toDate ? formatDate(row.completedAt.toDate()) : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      render: (row) => (
        <Button variant="ghost" size="sm" leftIcon={<Eye className="h-3.5 w-3.5" />} onClick={() => setActiveResponse(row)}>
          {row.coachEvaluation ? t('coachPersonality.editReviewBtn') : t('coachPersonality.reviewBtn')}
        </Button>
      ),
    },
  ];

  if (!isLoading && bundle && !bundle.access.allowed) {
    return (
      <LockedState
        decision={{ allowed: false, reason: 'role_denied' }}
        title={t('coachStudent360.accessDeniedTitle')}
        actionLabel={t('coachStudent360.backToPortfolio')}
        onAction={() => onNavigate('/koc/ogrencilerim')}
      />
    );
  }

  const studentFullName = bundle?.student
    ? `${bundle.student.firstName} ${bundle.student.lastName}`.trim()
    : bundle?.access.primaryLink?.studentSnapshot?.fullName ?? 'Öğrenci';

  return (
    <div className="space-y-6">
      <CoachStudentContextBar
        studentId={studentId}
        studentName={studentFullName}
        studentAvatarUrl={bundle?.student?.avatarUrl}
        studentSubtitle={bundle?.student?.studentProfile?.gradeId ?? null}
        link={bundle?.access.primaryLink}
        currentRoutePattern="/koc/ogrenciler/:studentId/kisilik-analizi"
        onNavigate={onNavigate}
      />

      {isFrozen && (
        <Card
          padding="md"
          className="border-[var(--status-warning)] bg-[var(--status-warning-soft)] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-[length:var(--text-sm)] text-[var(--text-primary)]">
            <Lock className="h-4 w-4 text-[var(--status-warning)] shrink-0" />
            <span>{t('coachStudent360.frozenPeriodNotice')}</span>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => onNavigate(`/koc/ogrenciler/${studentId}/cuzdan`)}
          >
            {t('coachStudent360.renewPeriodCta')}
          </Button>
        </Card>
      )}

      <DataStateBoundary
        loading={isLoading}
        error={loadError}
        onRetry={() => void loadData()}
        isEmpty={false}
      >
        <section
          aria-label={t('coachPersonality.kpiAria')}
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('coachPersonality.kpiTotalSolved')}</span>
              <ClipboardCheck className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(responses.length)}
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('coachPersonality.kpiLearningStyle')}</span>
              <Sparkles className="h-4 w-4 text-[var(--status-success)]" />
            </div>
            <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
              {bundle?.student?.studentProfile?.learningStyle ||
                t('coachPersonality.notMeasuredYet')}
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('coachPersonality.kpiPendingReviews')}</span>
              <Clock className="h-4 w-4 text-[var(--status-warning)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(pendingEvaluationCount)}
            </p>
          </Card>
        </section>

        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4 text-[var(--accent-primary)]" />
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('coachPersonality.tableTitle')}
              </h2>
            </div>
            <div className="w-full sm:w-64">
              <Select
                value={templateFilter}
                options={templateFilterOptions}
                onChange={(e) => setTemplateFilter(e.target.value)}
              />
            </div>
          </div>

          <DataTable
            data={responses}
            columns={columns}
            getRowKey={(row) => row.id}
            emptyTitle={t('coachPersonality.emptyTitle')}
            emptyDescription={t('coachPersonality.emptyDesc')}
            hasMore={hasMore}
            isLoadingMore={isLoadingMore}
            onLoadMore={() => void handleLoadMore()}
          />
        </Card>
      </DataStateBoundary>

      <CoachAssessmentReviewDrawer
        open={Boolean(activeResponse)}
        response={activeResponse}
        template={
          activeResponse ? templateMap[activeResponse.templateId] ?? null : null
        }
        readOnly={isFrozen}
        isSubmitting={isSubmitting}
        onClose={() => setActiveResponse(null)}
        onSaveEvaluation={handleSaveEvaluation}
        onNavigate={onNavigate}
        onInsightGenerated={(responseId, aiInsight) => {
          setResponses((prev) =>
            prev.map((item) =>
              item.id === responseId ? { ...item, aiInsight } : item
            )
          );
          setActiveResponse((prev) =>
            prev && prev.id === responseId ? { ...prev, aiInsight } : prev
          );
        }}
      />
    </div>
  );
};

export default CoachStudentPersonalityPage;
