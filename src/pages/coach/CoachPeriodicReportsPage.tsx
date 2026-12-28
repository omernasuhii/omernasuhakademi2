// FILE: src/pages/coach/CoachPeriodicReportsPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { FileCheck2, FileSpreadsheet, Plus, Send } from 'lucide-react';
import { PeriodicReportViewerDrawer } from '@/components/reports';
import {
  Button,
  Card,
  DataStateBoundary,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachPortfolioService,
  type CoachPortfolioItem,
} from '@/lib/services/coach-portfolio.service';
import { periodicReportsService } from '@/lib/services/periodic-reports.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PeriodicReportDoc } from '@/lib/types/domains/academic';
import { CreatePeriodicReportModal } from './reports/CreatePeriodicReportModal';
import { PeriodicReportsTableSection } from './reports/PeriodicReportsTableSection';

export const CoachPeriodicReportsPage: React.FC<PageComponentProps> = () => {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';

  const [reports, setReports] = useState<PeriodicReportDoc[]>([]);
  const [students, setStudents] = useState<CoachPortfolioItem[]>([]);
  const [studentNameMap, setStudentNameMap] = useState<Record<string, string>>(
    {}
  );
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const [studentFilter, setStudentFilter] = useState<string>('all');
  const [periodFilter, setPeriodFilter] = useState<string>('all');

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedReport, setSelectedReport] =
    useState<PeriodicReportDoc | null>(null);

  const loadData = useCallback(async () => {
    if (!coachId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [reportsPage, portfolioPage] = await Promise.all([
        periodicReportsService.listCoachReportsPaginated(coachId, {
          studentId: studentFilter,
          periodType: periodFilter,
          limit: 20,
        }),
        coachPortfolioService.listCoachPortfolioPaginated({
          coachId,
          limit: 50,
        }),
      ]);

      setReports(reportsPage.items);
      setCursor(reportsPage.lastCursor);
      setHasMore(reportsPage.hasMore);
      setStudents(portfolioPage.items);

      const nameMap: Record<string, string> = {};
      for (const item of portfolioPage.items) {
        nameMap[item.link.studentId] = item.studentName;
      }
      const missingStudentIds = reportsPage.items
        .map((r) => r.studentId)
        .filter((id) => !nameMap[id]);
      if (missingStudentIds.length > 0) {
        const fetchedNames =
          await periodicReportsService.resolveStudentDisplayNames(
            missingStudentIds
          );
        Object.assign(nameMap, fetchedNames);
      }
      setStudentNameMap(nameMap);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('periodicReports.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, periodFilter, studentFilter, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadMore = async (): Promise<void> => {
    if (!coachId || !cursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await periodicReportsService.listCoachReportsPaginated(
        coachId,
        {
          studentId: studentFilter,
          periodType: periodFilter,
          limit: 20,
          cursor,
        }
      );
      setReports((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('periodicReports.loadError')
      );
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleToggleShare = async (
    report: PeriodicReportDoc,
    nextShare: boolean
  ): Promise<void> => {
    if (!coachId || isSubmittingAction) return;
    setIsSubmittingAction(true);
    try {
      await periodicReportsService.updateReportShareSettings(
        report,
        nextShare,
        coachId
      );
      toast.success(
        nextShare
          ? t('periodicReports.sharedSuccessToast')
          : t('periodicReports.unsharedSuccessToast')
      );
      await loadData();
      if (selectedReport?.id === report.id) {
        setSelectedReport((prev) =>
          prev
            ? {
                ...prev,
                sentToParentAt: nextShare ? report.createdAt : null,
              }
            : null
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('periodicReports.shareErrorToast')
      );
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleRegeneratePdf = async (
    report: PeriodicReportDoc
  ): Promise<void> => {
    if (isSubmittingAction) return;
    setIsSubmittingAction(true);
    try {
      const pdfRes = await periodicReportsService.regenerateReportPdf(
        report.id
      );
      toast.success(t('periodicReports.pdfGeneratedToast'));
      setReports((prev) =>
        prev.map((item) =>
          item.id === report.id
            ? {
                ...item,
                pdfStoragePath: pdfRes.pdfStoragePath,
                pdfDownloadUrl: pdfRes.pdfDownloadUrl,
              }
            : item
        )
      );
      setSelectedReport((prev) =>
        prev && prev.id === report.id
          ? {
              ...prev,
              pdfStoragePath: pdfRes.pdfStoragePath,
              pdfDownloadUrl: pdfRes.pdfDownloadUrl,
            }
          : prev
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('periodicReports.pdfGenerateErrorToast')
      );
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const stats = useMemo(() => {
    const total = reports.length;
    const shared = reports.filter((r) => r.sentToParentAt !== null).length;
    const pdfReady = reports.filter((r) => Boolean(r.pdfDownloadUrl)).length;
    return { total, shared, pdfReady };
  }, [reports]);

  return (
    <div className="space-y-[var(--space-6)]">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {t('periodicReports.pageTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('periodicReports.pageSubtitle')}
          </p>
        </div>
        <Button
          variant="primary"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={() => setCreateOpen(true)}
        >
          {t('periodicReports.createReportCta')}
        </Button>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-[var(--space-4)]">
        <Card padding="md" className="flex items-center justify-between">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.kpiTotalReports')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1">
              {formatNumber(stats.total)}
            </p>
          </div>
          <FileSpreadsheet className="h-6 w-6 text-[var(--accent-primary)]" />
        </Card>

        <Card padding="md" className="flex items-center justify-between">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.kpiSharedReports')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-success)] mt-1">
              {formatNumber(stats.shared)}
            </p>
          </div>
          <Send className="h-6 w-6 text-[var(--status-success)]" />
        </Card>

        <Card padding="md" className="flex items-center justify-between">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('periodicReports.kpiPdfReady')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-info)] mt-1">
              {formatNumber(stats.pdfReady)}
            </p>
          </div>
          <FileCheck2 className="h-6 w-6 text-[var(--status-info)]" />
        </Card>
      </section>

      <DataStateBoundary
        loading={isLoading}
        error={loadError}
        onRetry={() => void loadData()}
        isEmpty={!isLoading && !loadError && reports.length === 0}
        emptyTitle={t('periodicReports.emptyTitle')}
        emptyDescription={t('periodicReports.emptyDesc')}
        emptyActionLabel={t('periodicReports.createReportCta')}
        onEmptyAction={() => setCreateOpen(true)}
      >
        <PeriodicReportsTableSection
          reports={reports}
          students={students}
          studentNameMap={studentNameMap}
          studentFilter={studentFilter}
          periodFilter={periodFilter}
          onStudentFilterChange={setStudentFilter}
          onPeriodFilterChange={setPeriodFilter}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          isSubmittingAction={isSubmittingAction}
          onLoadMore={() => void handleLoadMore()}
          onToggleShare={(report, nextVal) =>
            void handleToggleShare(report, nextVal)
          }
          onInspectReport={setSelectedReport}
        />
      </DataStateBoundary>

      <CreatePeriodicReportModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        coachId={coachId}
        students={students.filter(
          (item) =>
            item.link.accessStatus === 'active' ||
            item.link.accessStatus === 'grace_period'
        )}
        onCreated={loadData}
      />

      <PeriodicReportViewerDrawer
        open={Boolean(selectedReport)}
        onClose={() => setSelectedReport(null)}
        report={selectedReport}
        studentName={
          selectedReport
            ? studentNameMap[selectedReport.studentId] ??
              selectedReport.studentId
            : undefined
        }
        canManagePdfAndShare
        onRegeneratePdf={handleRegeneratePdf}
        onToggleShareWithParent={handleToggleShare}
        isSubmittingAction={isSubmittingAction}
      />
    </div>
  );
};

export default CoachPeriodicReportsPage;
