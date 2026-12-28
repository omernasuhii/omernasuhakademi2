// FILE: src/pages/student/StudentExamsPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { ClipboardCheck, Edit3, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  Tabs,
  toast,
  type ColumnDef,
} from '@/components/ui';
import {
  ExamEntryModal,
  ExamErrorAnalysisDrawer,
  ExamKpiSummaryStrip,
  NetTrendChartCard,
} from '@/components/exams';
import type { PageComponentProps } from '@/lib/config/page-registry';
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
  EXAM_TYPE_KEYS,
  summarizeExamScores,
} from '@/lib/utils/exam-analytics';

export const StudentExamsPage: React.FC<PageComponentProps> = () => {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const studentId = firebaseUser?.uid ?? '';
  const studentTrackId =
    profile?.studentProfile?.trackId ??
    profile?.studentProfile?.branchCode ??
    null;

  const [exams, setExams] = useState<ExamResultDoc[]>([]);
  const [analyses, setAnalyses] = useState<ExamAnalysisDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [examTypeFilter, setExamTypeFilter] = useState<string>('all');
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
    if (!studentId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [examsPage, analysisList, subjectList] = await Promise.all([
        examsService.listStudentExamsPaginated(studentId, {
          examType: examTypeFilter,
          limit: 25,
        }),
        examsService.listStudentExamAnalyses(studentId, 30),
        curriculumService.listSubjects({ activeOnly: true }),
      ]);
      setExams(examsPage.items);
      setCursor(examsPage.lastCursor);
      setHasMore(examsPage.hasMore);
      setAnalyses(analysisList);
      setSubjects(subjectList);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('studentExams.loadFailedError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [studentId, examTypeFilter, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadMore = async () => {
    if (!studentId || !cursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await examsService.listStudentExamsPaginated(studentId, {
        examType: examTypeFilter,
        cursor,
        limit: 25,
      });
      setExams((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('studentExams.loadFailedError')
      );
    } finally {
      setIsLoadingMore(false);
    }
  };

  const examTypesMap = useMemo(
    () => new Map(exams.map((e) => [e.id, e.examType])),
    [exams]
  );

  const errorAggregate = useMemo(
    () => aggregateErrorReasons(analyses, examTypesMap),
    [analyses, examTypesMap]
  );

  const filterTabs = useMemo(
    () => [
      { key: 'all', label: t('exams.filterAllTypes') },
      ...EXAM_TYPE_KEYS.map((key) => ({
        key,
        label: t(`exams.type_${key}`),
      })),
    ],
    [t]
  );

  const columns: ColumnDef<ExamResultDoc>[] = [
    {
      key: 'examName',
      label: t('exams.examNameLabel'),
      sortable: true,
      sortValue: (row) => row.examName,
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
      sortable: true,
      sortValue: (row) => row.examDate,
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
      sortable: true,
      sortValue: (row) => row.totalNet,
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
          {!row.orgId && (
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

  const topReason = errorAggregate.reasonBreakdown[0];
  const topReasonLabel =
    topReason && topReason.count > 0 ? t(`exams.reason_${topReason.reason}`) : '';

  return (
    <DataStateBoundary loading={isLoading} error={loadError} onRetry={loadData}>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t('studentExams.pageTitle')}
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              {t('studentExams.pageSubtitle')}
            </p>
          </div>
          <Button
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setEditingExam(null);
              setEntryModalOpen(true);
            }}
          >
            {t('studentExams.addExamBtn')}
          </Button>
        </div>

        <ExamKpiSummaryStrip
          exams={exams}
          topErrorReasonLabel={topReasonLabel}
          totalLoggedErrors={errorAggregate.totalErrors}
        />

        <NetTrendChartCard exams={exams} subjects={subjects} />

        <div className="space-y-3">
          <Tabs
            items={filterTabs}
            activeKey={examTypeFilter}
            onChange={(key) => setExamTypeFilter(key)}
            ariaLabel={t('exams.examTypeLabel')}
          />

          <DataTable
            columns={columns}
            data={exams}
            getRowKey={(row) => row.id}
            hasMore={hasMore}
            isLoadingMore={isLoadingMore}
            onLoadMore={handleLoadMore}
            emptyTitle={t('studentExams.emptyTitle')}
            emptyDescription={t('studentExams.emptySubtitle')}
            emptyActionLabel={t('studentExams.addExamBtn')}
            onEmptyAction={() => {
              setEditingExam(null);
              setEntryModalOpen(true);
            }}
          />
        </div>

        <ExamEntryModal
          open={entryModalOpen}
          onClose={() => setEntryModalOpen(false)}
          studentId={studentId}
          actorId={studentId}
          mode="student"
          studentTrackId={studentTrackId}
          subjects={subjects}
          initialExam={editingExam}
          onSaved={() => void loadData()}
        />

        <ExamErrorAnalysisDrawer
          open={Boolean(analysisExam)}
          onClose={() => setAnalysisExam(null)}
          exam={analysisExam}
          actorId={studentId}
          actorRole="student"
          subjects={subjects}
          onSaved={() => void loadData()}
        />
      </div>
    </DataStateBoundary>
  );
};

export default StudentExamsPage;
