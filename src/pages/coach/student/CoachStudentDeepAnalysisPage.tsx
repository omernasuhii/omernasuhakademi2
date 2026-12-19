// FILE: src/pages/coach/student/CoachStudentDeepAnalysisPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  Gauge,
  Lock,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  EmptyState,
  LockedState,
  Select,
  Tabs,
} from '@/components/ui';
import { CoachStudentContextBar } from '@/components/coaching/CoachStudentContextBar';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { resolveParametricRoute } from '@/lib/config/blueprint';
import {
  coachPortfolioService,
  type CoachStudent360Bundle,
} from '@/lib/services/coach-portfolio.service';
import {
  examsService,
  type DeepAcademicAnalysisBundle,
} from '@/lib/services/exams.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  TopicMasteryCell,
  TopicMasteryTier,
} from '@/lib/utils/exam-analytics';
import { CoachExamSubNav } from './components/CoachExamSubNav';
import { RemediationTaskModal } from './components/RemediationTaskModal';

const LEVEL_OPTIONS = ['tyt', 'ayt', 'lgs', 'ydt', 'kpss'] as const;

const TIER_TONE: Record<
  TopicMasteryTier,
  'danger' | 'warning' | 'success' | 'accent' | 'neutral'
> = {
  critical_gap: 'danger',
  attention_speed: 'warning',
  mastered: 'success',
  developing: 'accent',
  untested: 'neutral',
};

export const CoachStudentDeepAnalysisPage: React.FC<PageComponentProps> = ({
  params,
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser, claims } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [selectedLevelId, setSelectedLevelId] = useState<string>('tyt');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');
  const [deepData, setDeepData] = useState<DeepAcademicAnalysisBundle | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [remediationCell, setRemediationCell] =
    useState<TopicMasteryCell | null>(null);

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
      const deep = await examsService.getDeepAcademicAnalysisBundle(
        studentId,
        selectedLevelId
      );
      setDeepData(deep);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('deepAnalysis.loadFailedError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, selectedLevelId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const isFrozen = Boolean(bundle?.access.isFrozen);
  const activeOrgId = bundle?.access.primaryLink?.orgId ?? null;
  const studentFullName = bundle?.student
    ? `${bundle.student.firstName} ${bundle.student.lastName}`.trim()
    : bundle?.access.primaryLink?.studentSnapshot?.fullName ?? studentId;

  const subjectGroups = useMemo(() => {
    if (!deepData) return [];
    const grouped = new Map<string, TopicMasteryCell[]>();
    for (const cell of deepData.heatmap.cells) {
      if (selectedSubjectId !== 'all' && cell.subjectId !== selectedSubjectId) {
        continue;
      }
      const list = grouped.get(cell.subjectId) ?? [];
      list.push(cell);
      grouped.set(cell.subjectId, list);
    }
    return Array.from(grouped.entries()).map(([subjectId, cells]) => ({
      subjectId,
      subjectName: cells[0]?.subjectName ?? subjectId,
      cells: cells.sort((a, b) => b.examErrorCount - a.examErrorCount),
    }));
  }, [deepData, selectedSubjectId]);

  const summary = deepData?.heatmap.summary;

  return (
    <DataStateBoundary
      loading={isLoading}
      error={loadError}
      onRetry={loadData}
      isEmpty={!bundle}
    >
      {bundle && !bundle.access.allowed ? (
        <LockedState
          decision={{ allowed: false, reason: 'role_denied' }}
          title={t('coachStudent360.accessDeniedTitle')}
          actionLabel={t('coachStudent360.backToPortfolio')}
          onAction={() => onNavigate('/koc/ogrencilerim')}
        />
      ) : (
        <div className="space-y-5">
          <CoachStudentContextBar
            studentId={studentId}
            studentName={studentFullName}
            studentAvatarUrl={bundle?.student?.avatarUrl}
            link={bundle?.access.primaryLink}
            currentRoutePattern="/koc/ogrenciler/:studentId/sinav-sonuclari"
            onNavigate={onNavigate}
          />

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CoachExamSubNav
              studentId={studentId}
              activeTab="deep"
              onNavigate={onNavigate}
            />
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                onNavigate(
                  resolveParametricRoute(
                    '/koc/ogrenciler/:studentId/haftalik-program',
                    { studentId }
                  )
                )
              }
            >
              {t('deepAnalysis.goToWeeklyProgramBtn')}
            </Button>
          </div>

          {isFrozen && (
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--bg-surface-muted)] px-4 py-2.5 text-sm text-[var(--status-danger)]">
              <Lock className="h-4 w-4 shrink-0" />
              <span>{t('coachExams.frozenReadonlyBanner')}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              items={LEVEL_OPTIONS.map((lvl) => ({
                key: lvl,
                label: lvl.toUpperCase(),
              }))}
              activeKey={selectedLevelId}
              onChange={(lvl) => {
                setSelectedLevelId(lvl);
                setSelectedSubjectId('all');
              }}
            />

            <div className="w-full sm:w-56">
              <Select
                aria-label={t('exams.subjectFilterLabel')}
                value={selectedSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                options={[
                  { value: 'all', label: t('deepAnalysis.allSubjectsOption') },
                  ...(deepData?.subjects ?? []).map((s) => ({
                    value: s.id,
                    label: s.name,
                  })),
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t('deepAnalysis.kpiCriticalGaps')}</span>
                <AlertTriangle className="h-4 w-4 text-[var(--status-danger)]" />
              </div>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                {summary?.criticalGapCount ?? 0}
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t('deepAnalysis.kpiAttentionSpeed')}</span>
                <Gauge className="h-4 w-4 text-[var(--status-warning)]" />
              </div>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                {summary?.attentionSpeedCount ?? 0}
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t('deepAnalysis.kpiMastered')}</span>
                <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
              </div>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                {summary?.masteredCount ?? 0}
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t('deepAnalysis.kpiBookNetAlignment')}</span>
                <Flame className="h-4 w-4 text-[var(--accent-primary)]" />
              </div>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                %{summary?.bookToNetAlignmentPct ?? 0}
              </p>
            </Card>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-4 py-3 flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent-primary)] mt-0.5" />
            <span>{t('deepAnalysis.aiDiagnosticBanner')}</span>
          </div>

          {subjectGroups.length === 0 ? (
            <EmptyState
              title={t('deepAnalysis.emptyHeatmapTitle')}
              description={t('deepAnalysis.emptyHeatmapSubtitle')}
            />
          ) : (
            <div className="space-y-5">
              {subjectGroups.map((group) => (
                <Card key={group.subjectId} className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {group.subjectName}
                    </h3>
                    <span className="text-xs font-mono text-[var(--text-muted)]">
                      {group.cells.length} {t('deepAnalysis.topicsUnit')}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {group.cells.map((cell) => (
                      <div
                        key={cell.topicId}
                        className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex flex-col justify-between gap-2.5"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium text-[var(--text-primary)]">
                              {cell.topicName}
                            </p>
                            <Badge
                              tone={TIER_TONE[cell.masteryTier]}
                              size="sm"
                            >
                              {t(`deepAnalysis.tier_${cell.masteryTier}`)}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[var(--text-muted)]">
                            <span>
                              {t('deepAnalysis.osymWeightShort')}:{' '}
                              {cell.importanceWeight}/5
                            </span>
                            <span>
                              {t('deepAnalysis.bookSolvedShort')}:{' '}
                              {cell.solvedQuestions}
                            </span>
                            <span
                              className={
                                cell.examErrorCount > 0
                                  ? 'text-[var(--status-danger)] font-semibold'
                                  : ''
                              }
                            >
                              {t('deepAnalysis.examErrorsShort')}:{' '}
                              {cell.examErrorCount}
                            </span>
                          </div>
                        </div>

                        {!isFrozen &&
                          (cell.masteryTier === 'critical_gap' ||
                            cell.masteryTier === 'attention_speed' ||
                            cell.examErrorCount > 0) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              leftIcon={<Plus className="h-3.5 w-3.5" />}
                              onClick={() => setRemediationCell(cell)}
                            >
                              {t('deepAnalysis.addRemediationBtn')}
                            </Button>
                          )}
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}

          <RemediationTaskModal
            open={Boolean(remediationCell)}
            onClose={() => setRemediationCell(null)}
            cell={remediationCell}
            studentId={studentId}
            coachId={coachId}
            orgId={activeOrgId}
            onCreated={() => void loadData()}
          />
        </div>
      )}
    </DataStateBoundary>
  );
};

export default CoachStudentDeepAnalysisPage;
