// FILE: src/pages/student/StudentOverviewPage.tsx
import { useCallback, useEffect, useState } from 'react';
import { Bell, Flame, Timer } from 'lucide-react';
import { CoachingStatusBanner } from '@/components/coaching';
import { Button, DataStateBoundary } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  studentDashboardService,
  type StudentOverviewBundle,
} from '@/lib/services/student-dashboard.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { StudentOverviewFeeds } from './overview/StudentOverviewFeeds';

export function StudentOverviewPage({ onNavigate }: PageComponentProps) {
  const { firebaseUser, profile } = useAuthStore();
  const { t } = useI18nStore();
  const uid = firebaseUser?.uid ?? null;

  const [bundle, setBundle] = useState<StudentOverviewBundle | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadBundle = useCallback(async (): Promise<void> => {
    if (!uid) {
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await studentDashboardService.getStudentOverviewBundle(uid);
      setBundle(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t('studentOverview.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [uid, t]);

  useEffect(() => {
    void loadBundle();
  }, [loadBundle]);

  const studentUser = bundle?.student ?? profile;
  const firstName =
    studentUser?.firstName?.trim() ||
    firebaseUser?.displayName?.split(' ')[0] ||
    t('studentOverview.defaultStudentName');

  const streakCount = studentUser?.streakInfo?.count ?? 0;
  const xpValue = studentUser?.xp ?? 0;
  const targetTyt = studentUser?.studentProfile?.targetTyt ?? null;

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-[var(--space-4)]">
        <div className="space-y-1 min-w-0">
          <h1 className="text-[length:var(--text-2xl)] font-semibold tracking-tight text-[var(--text-primary)] truncate">
            {t('studentOverview.welcomeTitle', { name: firstName })}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {[
              studentUser?.city,
              studentUser?.studentProfile?.branchCode,
              bundle?.activeCourseOrg?.name,
            ]
              .filter(Boolean)
              .join(' · ') || t('studentOverview.subtitleFallback')}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          {bundle && bundle.unreadNotificationsCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="whitespace-nowrap shrink-0 font-mono tabular-nums"
              leftIcon={<Bell className="h-4 w-4" />}
              onClick={() => onNavigate('/ogrenci/ayarlar')}
            >
              {t('studentOverview.unreadNotifsCount', {
                count: bundle.unreadNotificationsCount,
              })}
            </Button>
          )}
          <Button
            variant="primary"
            size="md"
            className="whitespace-nowrap shrink-0"
            leftIcon={<Timer className="h-4 w-4" />}
            onClick={() => onNavigate('/ogrenci/zaman-yonetimi')}
          >
            {t('studentOverview.startStudyCta')}
          </Button>
        </div>
      </header>

      <DataStateBoundary
        loading={isLoading}
        error={errorMessage}
        isEmpty={!bundle}
        onRetry={() => void loadBundle()}
      >
        {bundle && (
          <div className="space-y-[var(--space-5)]">
            <CoachingStatusBanner
              bannerState={bundle.coachBanner}
              onNavigate={onNavigate}
              onLinkEnded={loadBundle}
            />

            <section
              aria-label={t('studentOverview.kpiSectionAria')}
              className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[var(--space-4)]"
            >
              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('studentOverview.kpiTodayTasks')}
                </p>
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                  %{bundle.todayProgress.completionRate}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] font-mono tabular-nums">
                  {bundle.todayProgress.isPublished
                    ? t('studentOverview.kpiTasksRatio', {
                        done: bundle.todayProgress.completedTasks,
                        total: bundle.todayProgress.totalTasks,
                      })
                    : t('studentOverview.kpiNoPublishedProgram')}
                </p>
              </article>

              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('studentOverview.kpiStreakXp')}
                </p>
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)] flex items-center gap-2">
                  <Flame
                    className="h-5 w-5 text-[var(--status-warning)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {t('studentOverview.streakDays', { count: streakCount })}
                  </span>
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] font-mono tabular-nums">
                  {xpValue.toLocaleString('tr-TR')} XP
                </p>
              </article>

              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('studentOverview.kpiLastExam')}
                </p>
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.lastExamNet !== null
                    ? bundle.lastExamNet.toFixed(2)
                    : '—'}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                  {targetTyt
                    ? t('studentOverview.targetTytLabel', { net: targetTyt })
                    : bundle.recentExams[0]?.examName ??
                      t('studentOverview.noExamYet')}
                </p>
              </article>

              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('studentOverview.kpiCoachCycle')}
                </p>
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.coachBanner.mode === 'active'
                    ? t('studentOverview.remainingDaysValue', {
                        days: bundle.coachBanner.remainingDays,
                      })
                    : bundle.coachBanner.mode === 'grace_period'
                      ? t('studentOverview.remainingDaysValue', {
                          days: bundle.coachBanner.graceRemainingDays,
                        })
                      : bundle.coachBanner.mode === 'frozen_locked'
                        ? t('coachingStatus.frozenBadge')
                        : '—'}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                  {bundle.coachBanner.coachDisplayName ??
                    bundle.activeCourseOrg?.name ??
                    t('studentOverview.independentStudentLabel')}
                </p>
              </article>
            </section>

            <StudentOverviewFeeds bundle={bundle} onNavigate={onNavigate} />
          </div>
        )}
      </DataStateBoundary>
    </div>
  );
}

export default StudentOverviewPage;
