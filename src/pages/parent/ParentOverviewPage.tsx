// FILE: src/pages/parent/ParentOverviewPage.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  Lock,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import {
  KvkkConsentGate,
  LinkChildModal,
  ParentChildContextBar,
} from '@/components/parent';
import { PeriodicReportViewerDrawer } from '@/components/reports/PeriodicReportViewerDrawer';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  EmptyState,
  SkeletonLoader,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  parentFamilyService,
  type ParentChildOverviewBundle,
} from '@/lib/services/parent-family.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useParentContextStore } from '@/lib/stores/parentContextStore';
import {
  FAMILY_LINK_STATUSES,
  LINK_ACCESS_STATUSES,
} from '@/lib/types/constants';
import type { PeriodicReportDoc } from '@/lib/types/domains/academic';
import { formatDateTimeTr } from '@/lib/utils/date';

export default function ParentOverviewPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const parentUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const {
    familyLinks,
    selectedFamilyLink,
    isSelectedChildKvkkApproved,
    loading: contextLoading,
    initialized: contextInitialized,
    error: contextError,
    loadForParent,
    refresh: refreshParentContext,
  } = useParentContextStore();

  const [bundle, setBundle] = useState<ParentChildOverviewBundle | null>(null);
  const [bundleLoading, setBundleLoading] = useState<boolean>(false);
  const [bundleError, setBundleError] = useState<unknown>(null);
  const [linkModalOpen, setLinkModalOpen] = useState<boolean>(false);
  const [selectedReport, setSelectedReport] =
    useState<PeriodicReportDoc | null>(null);

  useEffect(() => {
    if (parentUid) {
      void loadForParent(parentUid);
    }
  }, [parentUid, loadForParent]);

  const loadChildOverview = useCallback(async () => {
    if (!parentUid || !selectedFamilyLink || !isSelectedChildKvkkApproved) {
      setBundle(null);
      setBundleLoading(false);
      setBundleError(null);
      return;
    }

    setBundleLoading(true);
    setBundleError(null);
    try {
      const data = await parentFamilyService.getParentChildOverviewBundle(
        parentUid,
        selectedFamilyLink
      );
      setBundle(data);
    } catch (err) {
      setBundleError(err);
    } finally {
      setBundleLoading(false);
    }
  }, [parentUid, selectedFamilyLink, isSelectedChildKvkkApproved]);

  useEffect(() => {
    void loadChildOverview();
  }, [loadChildOverview]);

  const coachStatusTone =
    bundle?.activeCoachSummary?.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
      ? 'success'
      : bundle?.activeCoachSummary?.accessStatus ===
          LINK_ACCESS_STATUSES.GRACE_PERIOD
        ? 'warning'
        : bundle?.activeCoachSummary?.accessStatus ===
            LINK_ACCESS_STATUSES.FROZEN_LOCKED
          ? 'danger'
          : 'neutral';

  const coachStatusLabel = bundle?.activeCoachSummary
    ? `${bundle.activeCoachSummary.providerName}`
    : null;

  const canViewPrograms =
    selectedFamilyLink?.permissions?.canViewPrograms === true;
  const canViewExams = selectedFamilyLink?.permissions?.canViewExams === true;
  const latestExam = bundle?.recentExams[0] ?? null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
            {t(page.titleKey)}
          </h1>
          <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
            {t('parentOverview.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onNavigate('/veli/profil-ayarlar')}
          >
            {t('parentOverview.manageKvkkProfileCta')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => {
              void refreshParentContext().then(() => loadChildOverview());
            }}
          >
            {t('common.refresh')}
          </Button>
        </div>
      </header>

      <ParentChildContextBar
        coachStatusLabel={coachStatusLabel}
        orgName={bundle?.childSummary?.activeCourseOrgName ?? null}
      />

      {!contextInitialized || contextLoading ? (
        <SkeletonLoader variant="card" count={4} />
      ) : contextError ? (
        <Card className="p-6 text-center space-y-3">
          <p className="text-[length:var(--text-sm)] text-[var(--status-danger)]">
            {t('parentOverview.loadError')}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshParentContext()}
          >
            {t('common.retry')}
          </Button>
        </Card>
      ) : familyLinks.length === 0 || !selectedFamilyLink ? (
        <Card className="p-8">
          <EmptyState
            icon={<UserPlus className="h-8 w-8" />}
            title={t('parentOverview.noLinkedChildTitle')}
            description={t('parentOverview.noLinkedChildDesc')}
            actionLabel={t('parentCommon.linkChildCta')}
            onAction={() => setLinkModalOpen(true)}
          />
        </Card>
      ) : selectedFamilyLink.status === FAMILY_LINK_STATUSES.PENDING ? (
        <Card className="mx-auto max-w-2xl p-6 space-y-4 border border-[var(--border-subtle)]">
          <div className="flex items-start gap-3">
            <div className="h-11 w-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
              <Clock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                {t('parentOverview.pendingStudentApprovalTitle')}
              </h2>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {t('parentOverview.pendingStudentApprovalDesc', {
                  studentName:
                    selectedFamilyLink.studentSnapshot?.fullName ||
                    selectedFamilyLink.studentUserId,
                })}
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void refreshParentContext()}
            >
              {t('parentOverview.checkApprovalStatusCta')}
            </Button>
          </div>
        </Card>
      ) : !isSelectedChildKvkkApproved ? (
        <KvkkConsentGate
          familyLink={selectedFamilyLink}
          onAccepted={loadChildOverview}
        />
      ) : (
        <DataStateBoundary
          loading={bundleLoading}
          error={bundleError}
          isEmpty={!bundle}
          onRetry={() => void loadChildOverview()}
        >
          {bundle && (
            <div className="space-y-6">
              <section
                aria-label={t('parentOverview.kpiAria')}
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
              >
                <Card className="p-4 space-y-2">
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span className="text-[length:var(--text-xs)] font-medium">
                      {t('parentOverview.kpiTodayTasks')}
                    </span>
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                  </div>
                  {canViewPrograms && bundle.todayTasks ? (
                    <>
                      <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                        %{bundle.todayTasks.completionPercent}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        {bundle.todayTasks.totalTasks > 0
                          ? t('parentOverview.kpiTasksRatio', {
                              done: bundle.todayTasks.completedTasks,
                              total: bundle.todayTasks.totalTasks,
                            })
                          : t('parentOverview.noTodayProgram')}
                      </p>
                    </>
                  ) : (
                    <Badge tone="neutral">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        {t('parentOverview.permissionLockedBadge')}
                      </span>
                    </Badge>
                  )}
                </Card>

                <Card className="p-4 space-y-2">
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span className="text-[length:var(--text-xs)] font-medium">
                      {t('parentOverview.kpiStreak')}
                    </span>
                    <Flame className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
                  </div>
                  <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                    {t('parentOverview.streakDays', {
                      count: bundle.childSummary?.streakInfo.count ?? 0,
                    })}
                  </p>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {bundle.childSummary?.studentProfile?.targetUniversity ||
                      t('parentOverview.streakSubtitle')}
                  </p>
                </Card>

                <Card className="p-4 space-y-2">
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span className="text-[length:var(--text-xs)] font-medium">
                      {t('parentOverview.kpiLatestExam')}
                    </span>
                    <TrendingUp className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                  </div>
                  {canViewExams ? (
                    <>
                      <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                        {latestExam
                          ? `${formatNumber(latestExam.totalNet)} ${t('studentOverview.netUnit')}`
                          : '—'}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                        {latestExam
                          ? latestExam.examName
                          : bundle.childSummary?.studentProfile?.targetTyt
                            ? t('studentOverview.targetTytLabel', {
                                net: bundle.childSummary.studentProfile.targetTyt,
                              })
                            : t('studentOverview.noExamYet')}
                      </p>
                    </>
                  ) : (
                    <Badge tone="neutral">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        {t('parentOverview.permissionLockedBadge')}
                      </span>
                    </Badge>
                  )}
                </Card>

                <Card className="p-4 space-y-2">
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span className="text-[length:var(--text-xs)] font-medium">
                      {t('parentOverview.kpiCoachingOrg')}
                    </span>
                    <Award className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                      {bundle.activeCoachSummary?.providerName ||
                        t('parentOverview.noActiveCoach')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {bundle.activeCoachSummary && (
                      <Badge tone={coachStatusTone}>
                        {bundle.activeCoachSummary.accessStatus}
                      </Badge>
                    )}
                    {bundle.childSummary?.activeCourseOrgName && (
                      <Badge tone="neutral">
                        {bundle.childSummary.activeCourseOrgName}
                      </Badge>
                    )}
                  </div>
                </Card>
              </section>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-6 lg:col-span-7">
                  <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                        {t('parentOverview.todayTasksTitle')}
                      </h2>
                      <Badge tone="neutral">
                        {t('parentOverview.readOnlyModeBadge')}
                      </Badge>
                    </div>
                    {!canViewPrograms ? (
                      <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                        {t('parentOverview.programsPermissionDisabledDesc')}
                      </p>
                    ) : !bundle.todayTasks ||
                      bundle.todayTasks.tasks.length === 0 ? (
                      <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                        {t('parentOverview.noPublishedTasksDesc')}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {bundle.todayTasks.tasks.map((task) => (
                          <li
                            key={task.id}
                            className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CheckCircle2
                                className={`h-4 w-4 shrink-0 ${
                                  task.isDone
                                    ? 'text-[var(--status-success)]'
                                    : 'text-[var(--text-muted)]'
                                }`}
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                                  {task.type}
                                </p>
                                {task.targetCount > 0 && (
                                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
                                    {task.completedCount} / {task.targetCount}
                                  </p>
                                )}
                              </div>
                            </div>
                            <Badge tone={task.isDone ? 'success' : 'neutral'}>
                              {task.isDone
                                ? t('parentOverview.taskDoneBadge')
                                : t('parentOverview.taskPendingBadge')}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>

                  <Card className="p-5 space-y-4">
                    <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                      {t('parentOverview.recentExamsTitle')}
                    </h2>
                    {!canViewExams ? (
                      <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                        {t('parentOverview.examsPermissionDisabledDesc')}
                      </p>
                    ) : bundle.recentExams.length === 0 ? (
                      <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                        {t('parentOverview.noRecentExamsDesc')}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {bundle.recentExams.map((exam) => (
                          <div
                            key={exam.id}
                            className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                                {exam.examName}
                              </p>
                              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                {exam.examDate} • {exam.examType}
                              </p>
                            </div>
                            <span className="font-mono text-[length:var(--text-base)] font-bold tabular-nums text-[var(--accent-primary)] shrink-0">
                              {formatNumber(exam.totalNet)}{' '}
                              {t('studentOverview.netUnit')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>

                <div className="space-y-6 lg:col-span-5">
                  <Card className="p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                        <FileText className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                        {t('parentOverview.sharedReportsTitle')}
                      </h2>
                      <Badge tone="success">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          {bundle.sharedReports.length}
                        </span>
                      </Badge>
                    </div>
                    {bundle.sharedReports.length === 0 ? (
                      <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                        {t('parentOverview.noSharedReportsDesc')}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {bundle.sharedReports.map((report) => (
                          <button
                            key={report.id}
                            type="button"
                            onClick={() => setSelectedReport(report)}
                            className="w-full text-left rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 hover:border-[var(--accent-primary)] transition-colors space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                                {report.periodType === 'monthly'
                                  ? t('periodicReports.periodMonthly')
                                  : t('periodicReports.periodWeekly')}
                              </span>
                              <Badge tone="info">
                                {report.periodStart} – {report.periodEnd}
                              </Badge>
                            </div>
                            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                              {t('parentOverview.reportSharedAtLabel', {
                                date:
                                  report.sentToParentAt &&
                                  typeof report.sentToParentAt.toDate ===
                                    'function'
                                    ? formatDateTimeTr(
                                        report.sentToParentAt.toDate()
                                      )
                                    : '—',
                              })}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </Card>

                  <Card className="p-5 space-y-3">
                    <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                      <CalendarClock className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                      {t('parentOverview.upcomingAppointmentsTitle')}
                    </h2>
                    {bundle.upcomingAppointments.length === 0 ? (
                      <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                        {t('studentOverview.emptyAppointmentsDesc')}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {bundle.upcomingAppointments.map((appt) => (
                          <div
                            key={appt.id}
                            className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                          >
                            <div>
                              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] tabular-nums">
                                {appt.appointmentDate} • {appt.startTime}–
                                {appt.endTime}
                              </p>
                              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                {appt.isOnline
                                  ? t('studentOverview.onlineLabel')
                                  : t('studentOverview.inPersonLabel')}
                              </p>
                            </div>
                            <Badge tone="info">
                              {t(`appointments.status_${appt.status}`)}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>

                  <Card className="p-5 space-y-3">
                    <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                      <Megaphone className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                      {t('studentOverview.announcementsTitle')}
                    </h2>
                    {bundle.announcements.length === 0 ? (
                      <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                        {t('studentOverview.emptyAnnouncementsDesc')}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {bundle.announcements.map((ann) => (
                          <div
                            key={ann.id}
                            className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1"
                          >
                            <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                              {ann.title}
                            </p>
                            {ann.summary && (
                              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] line-clamp-2">
                                {ann.summary}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </div>
            </div>
          )}
        </DataStateBoundary>
      )}

      <LinkChildModal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
      />

      <PeriodicReportViewerDrawer
        open={selectedReport !== null}
        onClose={() => setSelectedReport(null)}
        report={selectedReport}
        studentName={bundle?.childSummary?.fullName}
        canManagePdfAndShare={false}
      />
    </div>
  );
}
