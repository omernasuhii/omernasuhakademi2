// FILE: src/pages/student/StudentOverviewPage.tsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, DataStateBoundary } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  callSyncStudentOverviewState,
  type SyncStudentOverviewStateResult,
} from '@/lib/services/functions-client.service';
import {
  studentOverviewService,
  type StudentOverviewViewData,
} from '@/lib/services/student-overview.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { normalizeStreakInfo } from '@/lib/utils/student-streak-heatmap';
import { AcademicContributionGraphModal } from './overview/AcademicContributionGraphModal';
import { OverviewAcademicPanelsGrid } from './overview/OverviewAcademicPanelsGrid';
import { OverviewHeroKpiCards } from './overview/OverviewHeroKpiCards';
import { OverviewNoCoachWaitingView } from './overview/OverviewNoCoachWaitingView';
import { OverviewSubscriptionAndCabaSection } from './overview/OverviewSubscriptionAndCabaSection';
import { OverviewTopAlertsBar } from './overview/OverviewTopAlertsBar';

const SYNC_SESSION_STORAGE_PREFIX = 'focuson_overview_synced_';

export function StudentOverviewPage({ onNavigate }: PageComponentProps) {
  const { firebaseUser, profile, memberships } = useAuthStore();
  const { t } = useI18nStore();
  const uid = firebaseUser?.uid ?? null;

  const [viewData, setViewData] = useState<StudentOverviewViewData | null>(null);
  const [syncResult, setSyncResult] = useState<SyncStudentOverviewStateResult | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [heatmapOpen, setHeatmapOpen] = useState(false);

  const syncedInMountRef = useRef<string | null>(null);

  const loadOverview = useCallback(
    async (forceSync = false): Promise<void> => {
      if (!uid) {
        return;
      }
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const sessionKey = `${SYNC_SESSION_STORAGE_PREFIX}${uid}`;
        const alreadySyncedThisSession =
          typeof sessionStorage !== 'undefined' &&
          sessionStorage.getItem(sessionKey) === '1';

        const shouldRunSync =
          forceSync ||
          (syncedInMountRef.current !== uid && !alreadySyncedThisSession);

        let nextSync: SyncStudentOverviewStateResult | null = null;
        if (shouldRunSync) {
          syncedInMountRef.current = uid;
          nextSync = await callSyncStudentOverviewState().catch(() => null);
          if (nextSync && typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem(sessionKey, '1');
          }
          if (nextSync) {
            setSyncResult(nextSync);
          }
        }

        const bundle = await studentOverviewService.getStudentOverviewBundle(
          uid,
          memberships
        );
        setViewData(bundle);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : t('studentOverview.loadError')
        );
      } finally {
        setIsLoading(false);
      }
    },
    [uid, memberships, t]
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const studentUser = viewData?.student ?? profile;
  const firstName =
    studentUser?.firstName?.trim() ||
    firebaseUser?.displayName?.split(' ')[0] ||
    t('studentOverview.defaultStudentName');

  const normalizedStreak = normalizeStreakInfo(
    syncResult?.streakInfo ?? studentUser?.streakInfo
  );
  const xpTotal =
    typeof syncResult?.xpTotal === 'number'
      ? syncResult.xpTotal
      : Math.max(0, Math.floor(Number(studentUser?.xp ?? 0) || 0));

  const pendingExamWarningsCount = Math.max(
    syncResult?.pendingExamWarningsCount ?? 0,
    viewData?.pendingExamWarnings.length ?? 0
  );
  const overdueExamPenaltyCount = Math.max(
    syncResult?.overdueExamPenaltyCount ?? 0,
    viewData?.overdueExamPenalties.length ?? 0
  );

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <DataStateBoundary
        loading={isLoading}
        error={errorMessage}
        isEmpty={!viewData}
        onRetry={() => void loadOverview(true)}
      >
        {viewData && uid && (
          <>
            {!viewData.hasCoachOrOrg ? (
              <OverviewNoCoachWaitingView
                firstName={firstName}
                hasCompletedCabaTest={viewData.hasCompletedCabaTest}
                onConnected={() => loadOverview(true)}
                onNavigate={onNavigate}
              />
            ) : (
              <div className="space-y-[var(--space-5)]">
                {viewData.awaitingOrgCoachAssignment && (
                  <Card className="flex flex-col gap-3 border border-[var(--status-warning)]/40 bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge tone="warning" size="sm">
                          {t('relationModel.awaitingCoachBadge')}
                        </Badge>
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          {t('relationModel.awaitingOrgCoachAssignmentMsg', {
                            orgName:
                              viewData.activeCoachOrg?.name ??
                              viewData.sponsoredByOrgName ??
                              t('relationModel.defaultCoachOrgLabel'),
                          })}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        {t('relationModel.awaitingOrgCoachAssignmentDesc')}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="shrink-0 whitespace-nowrap"
                      onClick={() => onNavigate('/ogrenci/profil')}
                    >
                      {t('relationModel.manageConnectionsCta')}
                    </Button>
                  </Card>
                )}

                {/* 1. Bildirim İzni + Sarı/Kırmızı Deneme Uyarıları */}
                <OverviewTopAlertsBar
                  uid={uid}
                  pendingExamWarningsCount={pendingExamWarningsCount}
                  overdueExamPenaltyCount={overdueExamPenaltyCount}
                  onNavigate={onNavigate}
                />

                {/* 2. 4 Ana Glassmorphism KPI Kartı + XP & Seri Bilgi Modalları */}
                <OverviewHeroKpiCards
                  student={studentUser}
                  firstName={firstName}
                  hideBillingAndSubscriptions={
                    viewData.hideBillingAndSubscriptions
                  }
                  sponsoredByOrgName={viewData.sponsoredByOrgName}
                  currentStreak={normalizedStreak.currentStreak}
                  longestStreak={normalizedStreak.longestStreak}
                  freezeCount={normalizedStreak.freezeCount}
                  secretStreak={
                    syncResult?.secretStreak ?? normalizedStreak.secretStreak
                  }
                  xpTotal={xpTotal}
                  xpRules={viewData.xpRules}
                  onOpenContributionModal={() => setHeatmapOpen(true)}
                  onNavigate={onNavigate}
                />

                {/* 3. Abonelik İlerleme Çubuğu + Koşullu ÇABA Testi Bannerı */}
                <OverviewSubscriptionAndCabaSection
                  hideBillingAndSubscriptions={
                    viewData.hideBillingAndSubscriptions
                  }
                  subscriptionSummary={viewData.subscriptionSummary}
                  hasCompletedCabaTest={viewData.hasCompletedCabaTest}
                  onNavigate={onNavigate}
                />

                {/* 4. 2x2 Akademik Durum Panelleri */}
                <OverviewAcademicPanelsGrid
                  examChartTabs={viewData.examChartTabs}
                  todayTaskSummary={viewData.todayTaskSummary}
                  subjectNamesById={viewData.subjectNamesById}
                  topicNamesById={viewData.topicNamesById}
                  taskTypeUnitsByCode={viewData.taskTypeUnitsByCode}
                  bookTracking={viewData.bookTracking}
                  generalStats={viewData.generalStats}
                  onNavigate={onNavigate}
                />

                {/* 5. 1 Temmuz – 30 Haziran Akademik Yıl Isı Haritası Modalı */}
                <AcademicContributionGraphModal
                  open={heatmapOpen}
                  onClose={() => setHeatmapOpen(false)}
                  grid={viewData.contributionGrid}
                  currentStreak={normalizedStreak.currentStreak}
                  longestStreak={normalizedStreak.longestStreak}
                />
              </div>
            )}
          </>
        )}
      </DataStateBoundary>
    </div>
  );
}

export default StudentOverviewPage;
