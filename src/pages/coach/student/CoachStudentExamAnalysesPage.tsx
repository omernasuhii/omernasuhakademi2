// FILE: src/pages/coach/student/CoachStudentExamAnalysesPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, BookmarkCheck, ClipboardCheck, Lock } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  EmptyState,
  LockedState,
  type ColumnDef,
} from '@/components/ui';
import { CoachStudentContextBar } from '@/components/coaching/CoachStudentContextBar';
import { ExamErrorAnalysisDrawer } from '@/components/exams';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachPortfolioService,
  type CoachStudent360Bundle,
} from '@/lib/services/coach-portfolio.service';
import { curriculumService } from '@/lib/services/curriculum.service';
import { examsService } from '@/lib/services/exams.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumSubjectDoc,
  ExamAnalysisDoc,
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import {
  aggregateErrorReasons,
  type RecurringErrorTopicAggregate,
} from '@/lib/utils/exam-analytics';
import { CoachExamSubNav } from './components/CoachExamSubNav';

export const CoachStudentExamAnalysesPage: React.FC<PageComponentProps> = ({
  params,
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser, claims } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [exams, setExams] = useState<ExamResultDoc[]>([]);
  const [analyses, setAnalyses] = useState<ExamAnalysisDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedExam, setSelectedExam] = useState<ExamResultDoc | null>(null);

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
      const [examsPage, analysisList, subjectList] = await Promise.all([
        examsService.listStudentExamsPaginated(studentId, { limit: 30 }),
        examsService.listStudentExamAnalyses(studentId, 30),
        curriculumService.listSubjects({ activeOnly: true }),
      ]);
      setExams(examsPage.items);
      setAnalyses(analysisList);
      setSubjects(subjectList);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('coachExams.loadFailedError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const isFrozen = Boolean(bundle?.access.isFrozen);
  const studentFullName = bundle?.student
    ? `${bundle.student.firstName} ${bundle.student.lastName}`.trim()
    : bundle?.access.primaryLink?.studentSnapshot?.fullName ?? studentId;

  const subjectNameById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s.name])),
    [subjects]
  );

  const examTypesMap = useMemo(
    () => new Map(exams.map((e) => [e.id, e.examType])),
    [exams]
  );

  const errorAggregate = useMemo(
    () => aggregateErrorReasons(analyses, examTypesMap),
    [analyses, examTypesMap]
  );

  const analysisByExamId = useMemo(
    () => new Map(analyses.map((a) => [a.examResultId, a])),
    [analyses]
  );

  const recurringColumns: ColumnDef<RecurringErrorTopicAggregate>[] = [
    {
      key: 'topicId',
      label: t('exams.topicColumn'),
      render: (row) => (
        <div>
          <p className="font-medium text-[var(--text-primary)]">{row.topicId}</p>
          <p className="text-xs text-[var(--text-muted)]">
            {subjectNameById.get(row.subjectId) ?? row.subjectId}
          </p>
        </div>
      ),
    },
    {
      key: 'totalWrong',
      label: t('coachExams.recurringWrongCountCol'),
      align: 'center',
      sortable: true,
      sortValue: (row) => row.totalWrong,
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--status-danger)]">
          {row.totalWrong}
        </span>
      ),
    },
    {
      key: 'dominantReason',
      label: t('coachExams.dominantReasonCol'),
      render: (row) => (
        <Badge tone="warning" size="sm">
          {t(`exams.reason_${row.dominantReason}`)}
        </Badge>
      ),
    },
    {
      key: 'affectedExamCount',
      label: t('coachExams.affectedExamsCol'),
      align: 'center',
      render: (row) => (
        <span className="font-mono tabular-nums text-sm text-[var(--text-secondary)]">
          {row.affectedExamCount}
        </span>
      ),
    },
    {
      key: 'questionVaultCount',
      label: t('coachExams.vaultMarkedCol'),
      align: 'center',
      render: (row) =>
        row.questionVaultCount > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs font-mono text-[var(--accent-primary)]">
            <BookmarkCheck className="h-3.5 w-3.5" />
            {row.questionVaultCount}
          </span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
  ];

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

          <CoachExamSubNav
            studentId={studentId}
            activeTab="analyses"
            onNavigate={onNavigate}
          />

          {isFrozen && (
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--bg-surface-muted)] px-4 py-2.5 text-sm text-[var(--status-danger)]">
              <Lock className="h-4 w-4 shrink-0" />
              <span>{t('coachExams.frozenReadonlyBanner')}</span>
            </div>
          )}

          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)] mb-1">
              {t('coachExams.rootCauseDistributionTitle')}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mb-3">
              {t('coachExams.rootCauseDistributionSubtitle')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {errorAggregate.reasonBreakdown.map((item) => (
                <Card key={item.reason} className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      {t(`exams.reason_${item.reason}`)}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                      %{item.percentage}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between font-mono tabular-nums">
                    <span className="text-2xl font-bold text-[var(--text-primary)]">
                      {item.count}
                    </span>
                    <span className="text-xs text-[var(--status-danger)]">
                      -{item.estimatedNetLoss.toFixed(2)} {t('exams.netUnit')}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t('coachExams.recurringTopicsTitle')}
            </h2>
            <DataTable
              columns={recurringColumns}
              data={errorAggregate.recurringErrorTopics}
              getRowKey={(row) => `${row.subjectId}_${row.topicId}`}
              emptyTitle={t('coachExams.emptyAnalysesTitle')}
              emptyDescription={t('coachExams.emptyAnalysesSubtitle')}
            />
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t('coachExams.examAnalysisCardsTitle')}
            </h2>
            {exams.length === 0 ? (
              <EmptyState
                icon={<AlertCircle className="h-6 w-6" />}
                title={t('coachExams.emptyResultsTitle')}
                description={t('coachExams.emptyResultsSubtitle')}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {exams.map((exam) => {
                  const analysis = analysisByExamId.get(exam.id);
                  const errorCount = Object.keys(analysis?.errorItems ?? {}).length;
                  return (
                    <Card key={exam.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--text-primary)] truncate">
                            {exam.examName}
                          </p>
                          <p className="text-xs font-mono text-[var(--text-muted)]">
                            {exam.examDate} · {exam.totalNet.toFixed(2)} {t('exams.netUnit')}
                          </p>
                        </div>
                        <Badge tone={errorCount > 0 ? 'success' : 'warning'} size="sm">
                          {errorCount} {t('exams.loggedErrorsUnit')}
                        </Badge>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                        {analysis?.aiSummary?.trim() ||
                          t('coachExams.noCoachSummaryYet')}
                      </p>
                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          variant="secondary"
                          leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
                          onClick={() => setSelectedExam(exam)}
                        >
                          {t('coachExams.openAnalysisDrawerBtn')}
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          <ExamErrorAnalysisDrawer
            open={Boolean(selectedExam)}
            onClose={() => setSelectedExam(null)}
            exam={selectedExam}
            actorId={coachId}
            actorRole="coach"
            readOnly={isFrozen}
            subjects={subjects}
            onSaved={() => void loadData()}
          />
        </div>
      )}
    </DataStateBoundary>
  );
};

export default CoachStudentExamAnalysesPage;
