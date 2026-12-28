// FILE: src/pages/coach/student/CoachStudentExamResultsPage.tsx
import React, { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { ClipboardCheck, Edit3, Lock, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  LockedState,
  Tabs,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { CoachStudentContextBar } from '@/components/coaching/CoachStudentContextBar';
import {
  ExamEntryModal,
  ExamErrorAnalysisDrawer,
  ExamKpiSummaryStrip,
  NetTrendChartCard,
} from '@/components/exams';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { resolveParametricRoute } from '@/lib/config/blueprint';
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
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import { EXAM_TYPE_KEYS, summarizeExamScores } from '@/lib/utils/exam-analytics';
import { CoachExamSubNav } from './components/CoachExamSubNav';

export const CoachStudentExamResultsPage: React.FC<PageComponentProps> = ({
  params,
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser, claims } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [exams, setExams] = useState<ExamResultDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [examTypeFilter, setExamTypeFilter] = useState('all');
  const [orgFilter, setOrgFilter] = useState<'all' | 'individual' | 'organization'>(
    'all'
  );
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<ExamResultDoc | null>(null);
  const [analysisExam, setAnalysisExam] = useState<ExamResultDoc | null>(null);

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
      const [examsPage, subjectList] = await Promise.all([
        examsService.listStudentExamsPaginated(studentId, {
          examType: examTypeFilter,
          orgFilter,
          limit: 25,
        }),
        curriculumService.listSubjects({ activeOnly: true }),
      ]);
      setExams(examsPage.items);
      setCursor(examsPage.lastCursor);
      setHasMore(examsPage.hasMore);
      setSubjects(subjectList);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('coachExams.loadFailedError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, examTypeFilter, orgFilter, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadMore = async () => {
    if (!studentId || !cursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await examsService.listStudentExamsPaginated(studentId, {
        examType: examTypeFilter,
        orgFilter,
        cursor,
        limit: 25,
      });
      setExams((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('coachExams.loadFailedError')
      );
    } finally {
      setIsLoadingMore(false);
    }
  };

  const isFrozen = Boolean(bundle?.access.isFrozen);
  const activeOrgId = bundle?.access.primaryLink?.orgId ?? null;
  const studentFullName = bundle?.student
    ? `${bundle.student.firstName} ${bundle.student.lastName}`.trim()
    : bundle?.access.primaryLink?.studentSnapshot?.fullName ?? 'Öğrenci';

  const columns: ColumnDef<ExamResultDoc>[] = [
    {
      key: 'examName',
      label: t('exams.examNameLabel'),
      render: (row) => (
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[var(--text-primary)]">
              {row.examName}
            </span>
            <Badge tone={row.orgId ? 'accent' : 'neutral'} size="sm">
              {row.orgId ? t('exams.orgMockBadge') : t('exams.individualBadge')}
            </Badge>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            {t(`exams.type_${row.examType}`)}
          </p>
        </div>
      ),
    },
    {
      key: 'examDate',
      label: t('exams.examDateLabel'),
      render: (row) => (
        <span className="font-mono tabular-nums text-sm text-[var(--text-secondary)]">
          {row.examDate}
        </span>
      ),
    },
    {
      key: 'dyb',
      label: t('exams.dybSummaryColumn'),
      align: 'center',
      render: (row) => {
        const totals = summarizeExamScores(row.scores);
        return (
          <span className="font-mono tabular-nums text-xs text-[var(--text-secondary)]">
            {totals.totalCorrect}D · {totals.totalWrong}Y · {totals.totalEmpty}B
          </span>
        );
      },
    },
    {
      key: 'totalNet',
      label: t('exams.totalNetLabel'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
          {row.totalNet.toFixed(2)}
        </span>
      ),
    },
    {
      key: 'isAnalyzed',
      label: t('exams.analysisStatusColumn'),
      align: 'center',
      render: (row) => (
        <Badge tone={row.isAnalyzed ? 'success' : 'warning'} size="sm">
          {row.isAnalyzed
            ? t('exams.statusAnalyzed')
            : t('exams.statusPendingAnalysis')}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
            onClick={() => setAnalysisExam(row)}
          >
            {t('exams.analyzeErrorsBtn')}
          </Button>
          {!isFrozen && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('common.edit')}
              onClick={() => {
                setEditingExam(row);
                setEntryModalOpen(true);
              }}
            >
              <Edit3 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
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

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CoachExamSubNav
              studentId={studentId}
              activeTab="results"
              onNavigate={onNavigate}
            />
            {!isFrozen && (
              <Button
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setEditingExam(null);
                  setEntryModalOpen(true);
                }}
              >
                {t('coachExams.addExamResultBtn')}
              </Button>
            )}
          </div>

          {isFrozen && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--bg-surface-muted)] px-4 py-3 text-sm">
              <div className="flex items-center gap-2 text-[var(--status-danger)] font-medium">
                <Lock className="h-4 w-4 shrink-0" />
                <span>{t('coachExams.frozenReadonlyBanner')}</span>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  onNavigate(
                    resolveParametricRoute('/koc/ogrenciler/:studentId/cuzdan', {
                      studentId,
                    })
                  )
                }
              >
                {t('coachWeeklyProgram.goToStudentWalletCta')}
              </Button>
            </div>
          )}

          <ExamKpiSummaryStrip exams={exams} />

          <NetTrendChartCard exams={exams} subjects={subjects} />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              items={[
                { key: 'all', label: t('exams.filterAllTypes') },
                ...EXAM_TYPE_KEYS.map((key) => ({
                  key,
                  label: t(`exams.type_${key}`),
                })),
              ]}
              activeKey={examTypeFilter}
              onChange={setExamTypeFilter}
            />
            <Tabs
              items={[
                { key: 'all', label: t('coachExams.sourceAll') },
                { key: 'individual', label: t('exams.individualBadge') },
                { key: 'organization', label: t('exams.orgMockBadge') },
              ]}
              activeKey={orgFilter}
              onChange={(k) =>
                setOrgFilter(k as 'all' | 'individual' | 'organization')
              }
            />
          </div>

          <DataTable
            columns={columns}
            data={exams}
            getRowKey={(row) => row.id}
            hasMore={hasMore}
            isLoadingMore={isLoadingMore}
            onLoadMore={handleLoadMore}
            emptyTitle={t('coachExams.emptyResultsTitle')}
            emptyDescription={t('coachExams.emptyResultsSubtitle')}
          />

          <ExamEntryModal
            open={entryModalOpen}
            onClose={() => setEntryModalOpen(false)}
            studentId={studentId}
            actorId={coachId}
            mode="coach"
            activeOrgId={activeOrgId}
            studentTrackId={
              bundle?.student?.studentProfile?.trackId ??
              bundle?.student?.studentProfile?.branchCode ??
              null
            }
            subjects={subjects}
            initialExam={editingExam}
            onSaved={() => void loadData()}
          />

          <ExamErrorAnalysisDrawer
            open={Boolean(analysisExam)}
            onClose={() => setAnalysisExam(null)}
            exam={analysisExam}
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

export default CoachStudentExamResultsPage;
