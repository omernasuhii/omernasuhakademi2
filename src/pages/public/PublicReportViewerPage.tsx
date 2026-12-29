// FILE: src/pages/public/PublicReportViewerPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  FileBarChart2,
  Lock,
  RefreshCw,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { SeoHead } from '@/components/seo/SeoHead';
import { Badge, Button, Card, EmptyState, SkeletonLoader } from '@/components/ui';
import { errorService } from '@/lib/services/error.service';
import {
  callGetSharedPeriodicReport,
  type SharedPeriodicReportView,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface PublicReportViewerPageProps {
  pathname: string;
  search: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

type ViewerState = 'loading' | 'populated' | 'locked' | 'error' | 'empty';

export function PublicReportViewerPage({
  pathname,
  search,
  onNavigate,
}: PublicReportViewerPageProps) {
  const { t } = useI18nStore();

  const { reportId, shareToken } = useMemo(() => {
    const cleanPath = pathname.replace(/\/+$/, '');
    const prefix = '/rapor/';
    const rawSegment = cleanPath.startsWith(prefix)
      ? cleanPath.slice(prefix.length)
      : '';
    let decodedSegment = rawSegment;
    try {
      decodedSegment = decodeURIComponent(rawSegment);
    } catch {
      decodedSegment = rawSegment;
    }

    const cleanSearch = search.startsWith('?') ? search.slice(1) : search;
    const sp = new URLSearchParams(cleanSearch);
    const tokenParam = (sp.get('t') ?? sp.get('token') ?? '').trim() || null;

    return {
      reportId: decodedSegment.trim(),
      shareToken: tokenParam,
    };
  }, [pathname, search]);

  const [viewState, setViewState] = useState<ViewerState>('loading');
  const [report, setReport] = useState<SharedPeriodicReportView | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (!reportId) {
      setViewState('empty');
      return;
    }

    setViewState('loading');
    setErrorMessage(null);
    try {
      const data = await callGetSharedPeriodicReport({
        reportId,
        shareToken,
      });
      setReport(data);
      setViewState('populated');
    } catch (err) {
      errorService.capture(err, {
        source: 'client',
        operation: 'PublicReportViewerPage.loadReport',
        routePath: pathname,
        severity: 'warning',
      });
      const msg = err instanceof Error ? err.message : '';
      const isDenied =
        msg.toLowerCase().includes('permission') ||
        msg.toLowerCase().includes('yetki') ||
        msg.toLowerCase().includes('paylaşım bağlantısı');
      setErrorMessage(
        isDenied
          ? t('sharedReport.lockedDesc')
          : msg || t('sharedReport.loadErrorDesc')
      );
      setViewState(isDenied ? 'locked' : 'error');
    }
  }, [pathname, reportId, shareToken, t]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  return (
    <main className="min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] py-[clamp(1.5rem,3vw,3rem)] px-[clamp(1rem,3vw,2.5rem)]">
      <SeoHead
        title={`${t('sharedReport.pageTitle')} | FocusON Akademi`}
        description={t('sharedReport.pageSubtitle')}
        pathname={pathname}
        noIndex
      />

      <div className="mx-auto w-full max-w-4xl flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-[var(--radius-lg)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <FileBarChart2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                {t('auth.brandName')}
              </p>
              <h1 className="text-[clamp(1.2rem,2vw,1.6rem)] font-bold tracking-tight text-[var(--text-primary)]">
                {t('sharedReport.pageTitle')}
              </h1>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => onNavigate('/')}
          >
            {t('sharedReport.goToPortalCta')}
          </Button>
        </header>

        {viewState === 'loading' && (
          <div className="flex flex-col gap-4">
            <SkeletonLoader variant="card" count={2} />
          </div>
        )}

        {viewState === 'empty' && (
          <Card className="p-6">
            <EmptyState
              icon={<FileBarChart2 className="h-6 w-6" />}
              title={t('sharedReport.emptyTitle')}
              description={t('sharedReport.emptyDesc')}
              actionLabel={t('sharedReport.goToPortalCta')}
              onAction={() => onNavigate('/')}
            />
          </Card>
        )}

        {viewState === 'locked' && (
          <Card className="p-6 flex flex-col items-center text-center gap-4">
            <div className="h-12 w-12 rounded-full bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                {t('sharedReport.lockedTitle')}
              </h2>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
                {errorMessage ?? t('sharedReport.lockedDesc')}
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              onClick={() => onNavigate('/')}
            >
              {t('sharedReport.signInToViewCta')}
            </Button>
          </Card>
        )}

        {viewState === 'error' && (
          <Card className="p-6 flex flex-col items-center text-center gap-4">
            <div className="h-12 w-12 rounded-full bg-[var(--status-danger-soft)] text-[var(--status-danger)] flex items-center justify-center">
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                {t('sharedReport.loadErrorTitle')}
              </h2>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
                {errorMessage ?? t('sharedReport.loadErrorDesc')}
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadReport()}
            >
              {t('common.retry')}
            </Button>
          </Card>
        )}

        {viewState === 'populated' && report && (
          <div className="flex flex-col gap-5">
            <Card className="p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[clamp(1.15rem,1.9vw,1.45rem)] font-bold text-[var(--text-primary)]">
                      {report.studentDisplayName}
                    </h2>
                    <Badge tone="info">
                      {report.periodType === 'monthly'
                        ? t('sharedReport.periodMonthly')
                        : t('sharedReport.periodWeekly')}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      {report.periodStart} — {report.periodEnd}
                    </span>
                    {report.coachDisplayName && (
                      <span className="inline-flex items-center gap-1.5">
                        <UserCheck className="h-3.5 w-3.5 text-[var(--status-success)]" />
                        {t('sharedReport.preparedByCoach', {
                          coach: report.coachDisplayName,
                        })}
                      </span>
                    )}
                  </div>
                </div>

                {report.pdfDownloadUrl && (
                  <a
                    href={report.pdfDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 py-2 text-[length:var(--text-sm)] font-semibold text-[var(--text-on-accent)] hover:opacity-95 transition-opacity"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {t('sharedReport.downloadPdfCta')}
                  </a>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {report.metricsRows.map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 flex flex-col gap-1"
                  >
                    <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      {metric.label}
                    </span>
                    <span className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)] tabular-nums">
                      {metric.value}
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            {report.coachComment && (
              <Card className="p-6 space-y-2.5">
                <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('sharedReport.coachEvaluationHeading')}
                </h3>
                <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-line leading-relaxed">
                  {report.coachComment}
                </p>
              </Card>
            )}

            {report.nextTargets.length > 0 && (
              <Card className="p-6 space-y-3">
                <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('sharedReport.nextTargetsHeading')}
                </h3>
                <ul className="space-y-2">
                  {report.nextTargets.map((target, index) => (
                    <li
                      key={`${index}-${target.slice(0, 24)}`}
                      className="flex items-start gap-2.5 text-[length:var(--text-sm)] text-[var(--text-secondary)]"
                    >
                      <CheckCircle2
                        className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{target}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {report.aiAnalysisText && (
              <Card className="p-6 space-y-2.5 border-[var(--accent-primary)]/30">
                <div className="flex items-center gap-2 text-[var(--accent-primary)]">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                    {t('sharedReport.aiInsightHeading')}
                  </h3>
                </div>
                <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-line leading-relaxed">
                  {report.aiAnalysisText}
                </p>
              </Card>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
