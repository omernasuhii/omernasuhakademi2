// FILE: src/pages/student/StudentPersonalityAssessmentsPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  BrainCircuit,
  CheckCircle2,
  ClipboardList,
  Eye,
  Sparkles,
} from 'lucide-react';
import { DynamicAssessmentRunner } from '@/components/assessments/DynamicAssessmentRunner';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Modal,
  Select,
  Tabs,
  toast,
  type ColumnDef,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { personalityAssessmentsService } from '@/lib/services/personality-assessments.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';
import {
  type AssessmentEntitlementInput,
  resolveAssessmentAccess,
} from '@/lib/utils/assessment-entitlement';
import type { AssessmentEvaluationResult } from '@/lib/utils/assessment-scoring';
import { AssessmentCatalogGrid } from './personality/AssessmentCatalogGrid';
import { AssessmentResponseDrawer } from './personality/AssessmentResponseDrawer';

type PersonalityTab = 'catalog' | 'history';

export const StudentPersonalityAssessmentsPage: React.FC<
  PageComponentProps
> = ({ onNavigate }) => {
  const { t, formatDate, formatNumber, locale } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const studentId = firebaseUser?.uid ?? '';
  const orgId = profile?.activeCourseOrgId ?? profile?.activeCoachOrgId ?? null;

  const [activeTab, setActiveTab] = useState<PersonalityTab>('catalog');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [templates, setTemplates] = useState<AssessmentTemplateDoc[]>([]);
  const [templateMap, setTemplateMap] = useState<
    Record<string, AssessmentTemplateDoc>
  >({});
  const [responses, setResponses] = useState<AssessmentResponseDoc[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [entitlement, setEntitlement] =
    useState<AssessmentEntitlementInput | null>(null);
  const [loadError, setLoadError] = useState<unknown | null>(null);

  const [runningTemplate, setRunningTemplate] =
    useState<AssessmentTemplateDoc | null>(null);
  const [selectedResponse, setSelectedResponse] =
    useState<AssessmentResponseDoc | null>(null);

  const loadData = useCallback(async () => {
    if (!studentId) return;
    void personalityAssessmentsService
      .resolveStudentEntitlement(studentId, {
        isDemo: Boolean(profile?.isDemo),
        activeCourseOrgId: profile?.activeCourseOrgId ?? null,
      })
      .then(setEntitlement)
      .catch(() => setEntitlement(null));
    setIsLoading(true);
    setLoadError(null);
    try {
      const [tpls, respPage] = await Promise.all([
        personalityAssessmentsService.listActiveAssessmentTemplates('all'),
        personalityAssessmentsService.listStudentResponsesPaginated(studentId, {
          limit: 25,
        }),
      ]);
      const resolvedMap =
        await personalityAssessmentsService.resolveTemplatesForResponses(
          tpls,
          respPage.items
        );
      setTemplates(tpls);
      setResponses(respPage.items);
      setTemplateMap(resolvedMap);
      setCursor(respPage.lastCursor);
      setHasMore(respPage.hasMore);
    } catch (err) {
      setLoadError(err ?? t('studentPersonality.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [studentId, t]);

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
          { cursor, limit: 25 }
        );
      const nextItems = [...responses, ...next.items];
      const resolvedMap =
        await personalityAssessmentsService.resolveTemplatesForResponses(
          templates,
          nextItems
        );
      setResponses(nextItems);
      setTemplateMap(resolvedMap);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentPersonality.loadMoreError')
      );
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleCompleteAssessment = async (
    _evaluation: AssessmentEvaluationResult,
    answers: Record<string, unknown>
  ) => {
    if (!runningTemplate || !studentId || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await personalityAssessmentsService.submitStudentAssessmentResponse({
        studentId,
        orgId,
        isDemo: Boolean(profile?.isDemo),
        template: runningTemplate,
        answers,
        studentName: profile
          ? `${profile.firstName} ${profile.lastName}`.trim()
          : undefined,
        locale,
      });
      toast.success(t('studentPersonality.submittedToast'));
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('studentPersonality.submitError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const latestResponseByTemplate = useMemo(() => {
    const map = new Map<string, AssessmentResponseDoc>();
    for (const res of responses) {
      if (!map.has(res.templateId)) map.set(res.templateId, res);
    }
    return map;
  }, [responses]);

  const filteredTemplates = useMemo(() => {
    if (categoryFilter === 'all') return templates;
    return templates.filter((tpl) => tpl.category === categoryFilter);
  }, [categoryFilter, templates]);

  const lockedReasonByTemplate = useMemo(() => {
    const map: Record<string, string> = {};
    if (!entitlement) return map;
    for (const tpl of templates) {
      const d = resolveAssessmentAccess(tpl, entitlement);
      if (!d.unlocked && d.lockReason) {
        map[tpl.id] = `studentPersonality.lock_${d.lockReason}`;
      }
    }
    return map;
  }, [entitlement, templates]);

  const tabs: TabItem<PersonalityTab>[] = [
    {
      key: 'catalog',
      label: t('studentPersonality.tabCatalog'),
      icon: <ClipboardList className="h-4 w-4" />,
      badgeCount: templates.length,
    },
    {
      key: 'history',
      label: t('studentPersonality.tabHistory'),
      icon: <CheckCircle2 className="h-4 w-4" />,
      badgeCount: responses.length,
    },
  ];

  const columns: ColumnDef<AssessmentResponseDoc>[] = [
    {
      key: 'templateId',
      label: t('studentPersonality.colTemplate'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
          {templateMap[row.templateId]?.title ?? row.templateId}
        </span>
      ),
    },
    {
      key: 'resultLabel',
      label: t('studentPersonality.colResultLabel'),
      render: (row) => <Badge tone="accent" size="sm">{row.resultLabel ?? '—'}</Badge>,
    },
    {
      key: 'totalScore',
      label: t('studentPersonality.colTotalScore'),
      render: (row) => (
        <span className="font-mono tabular-nums text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {row.totalScore !== null ? formatNumber(row.totalScore) : '—'}
        </span>
      ),
    },
    {
      key: 'coachEvaluation',
      label: t('studentPersonality.colCoachNote'),
      render: (row) => (
        <Badge tone={row.coachEvaluation ? 'success' : 'neutral'} size="sm">
          {row.coachEvaluation ? t('studentPersonality.statusEvaluated') : t('studentPersonality.statusPendingCoach')}
        </Badge>
      ),
    },
    {
      key: 'completedAt',
      label: t('studentPersonality.colCompletedAt'),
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
        <Button variant="ghost" size="sm" leftIcon={<Eye className="h-3.5 w-3.5" />} onClick={() => setSelectedResponse(row)}>
          {t('studentPersonality.viewDetailBtn')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <DataStateBoundary
        loading={isLoading}
        error={loadError}
        onRetry={() => void loadData()}
        isEmpty={false}
      >
        <section
          aria-label={t('studentPersonality.kpiAria')}
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('studentPersonality.kpiActiveCount')}</span>
              <ClipboardList className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(templates.length)}
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('studentPersonality.kpiCompletedCount')}</span>
              <BrainCircuit className="h-4 w-4 text-[var(--status-success)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(responses.length)}
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('studentPersonality.kpiLearningStyle')}</span>
              <Sparkles className="h-4 w-4 text-[var(--status-warning)]" />
            </div>
            <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
              {profile?.studentProfile?.learningStyle ||
                t('studentPersonality.learningStyleNotMeasured')}
            </p>
          </Card>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            items={tabs}
            activeKey={activeTab}
            onChange={setActiveTab}
            ariaLabel={t('studentPersonality.tabsAria')}
          />

          {activeTab === 'catalog' && (
            <div className="w-full sm:w-64">
              <Select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={[
                  { value: 'all', label: t('common.all') },
                  ...(
                    [
                      'learning_style',
                      'personality',
                      'exam_anxiety',
                      'study_habits',
                      'career_guidance',
                      'caba',
                    ] as const
                  ).map((cat) => ({
                    value: cat,
                    label: t(`adminAssessments.category_${cat}`),
                  })),
                ]}
              />
            </div>
          )}
        </div>

        {activeTab === 'catalog' && (
          <AssessmentCatalogGrid
            templates={filteredTemplates}
            latestResponseByTemplate={latestResponseByTemplate}
            onStartTemplate={setRunningTemplate}
            lockedReasonByTemplate={lockedReasonByTemplate}
            onUpgrade={() => onNavigate('/ogrenci/kesif')}
          />
        )}

        {activeTab === 'history' && (
          <Card padding="lg">
            <DataTable
              data={responses}
              columns={columns}
              getRowKey={(row) => row.id}
              emptyTitle={t('studentPersonality.historyEmptyTitle')}
              emptyDescription={t('studentPersonality.historyEmptyDesc')}
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              onLoadMore={() => void handleLoadMore()}
            />
          </Card>
        )}
      </DataStateBoundary>

      <Modal
        open={Boolean(runningTemplate)}
        onClose={() => {
          if (!isSubmitting) setRunningTemplate(null);
        }}
        title={runningTemplate?.title ?? ''}
        size="xl"
      >
        {runningTemplate && (
          <DynamicAssessmentRunner
            template={runningTemplate}
            mode="live"
            isSubmitting={isSubmitting}
            onComplete={handleCompleteAssessment}
          />
        )}
      </Modal>

      <AssessmentResponseDrawer
        open={Boolean(selectedResponse)}
        response={selectedResponse}
        template={
          selectedResponse
            ? templateMap[selectedResponse.templateId] ?? null
            : null
        }
        onClose={() => setSelectedResponse(null)}
        onNavigate={onNavigate}
        onInsightGenerated={(responseId, aiInsight) => {
          setResponses((prev) =>
            prev.map((item) =>
              item.id === responseId ? { ...item, aiInsight } : item
            )
          );
          setSelectedResponse((prev) =>
            prev && prev.id === responseId ? { ...prev, aiInsight } : prev
          );
        }}
      />
    </div>
  );
};

export default StudentPersonalityAssessmentsPage;
