// FILE: src/pages/coach/CoachProfileSettingsPage.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Card,
  DataStateBoundary,
  Tabs,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachProfileService,
  type CoachProfileBundle,
} from '@/lib/services/coach-profile.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { NotificationChannelPreferencesCard } from '@/components/settings/NotificationChannelPreferencesCard';
import { CoachDiscoveryProfileTab } from './profile/CoachDiscoveryProfileTab';
import { CoachScheduleTab } from './profile/CoachScheduleTab';
import { CoachServicesTab } from './profile/CoachServicesTab';

type CoachSettingsTabKey = 'discovery' | 'services' | 'schedule' | 'notifications';

export default function CoachProfileSettingsPage({
  page,
}: PageComponentProps) {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const activeUid = firebaseUser?.uid ?? profile?.uid ?? 'demo-coach-01';

  const [bundle, setBundle] = useState<CoachProfileBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);
  const [activeTab, setActiveTab] = useState<CoachSettingsTabKey>('discovery');

  const loadCoachBundle = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await coachProfileService.getCoachProfileBundle(activeUid);
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [activeUid]);

  useEffect(() => {
    void loadCoachBundle();
  }, [loadCoachBundle]);

  const pp = bundle?.providerProfile;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
            {t(page.titleKey)}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('coachProfile.pageSubtitle')}
          </p>
        </div>
        {pp && (
          <Badge tone={pp.isVerified ? 'success' : 'warning'}>
            {pp.isVerified
              ? t('coachProfile.verifiedCoachBadge')
              : t('coachProfile.pendingVerifyBadge')}
          </Badge>
        )}
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!bundle}
        onRetry={() => void loadCoachBundle()}
      >
        {bundle && pp && (
          <>
            {/* Üst Özet Şeridi: 3 KPI + Bağlı Kurumlar & Anti-Poaching Notu */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* 1. Doğrulama & Keşif Durumu (Salt Okunur) */}
              <Card className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    {t('coachProfile.kpiVerificationTitle')}
                  </span>
                  <Badge tone={pp.isVerified ? 'success' : 'warning'}>
                    {pp.isVerified
                      ? t('coachProfile.verifiedCoachBadge')
                      : t('coachProfile.pendingVerifyBadge')}
                  </Badge>
                </div>
                <div className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                  {pp.city}
                  {pp.district ? ` / ${pp.district}` : ''}
                </div>
                <div className="mt-2 text-xs text-[var(--text-muted)]">
                  {t('coachProfile.affiliatedOrgsLabel')}:{' '}
                  {pp.affiliatedOrgIds.length > 0
                    ? `${pp.affiliatedOrgIds.length} kuruma bağlı`
                    : t('coachProfile.independentOnlyLabel')}
                </div>
              </Card>

              {/* 2. Öğrenci Kapasite Kullanımı */}
              <Card className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    {t('coachProfile.kpiCapacityTitle')}
                  </span>
                  <span className="font-mono text-sm font-bold tabular-nums text-[var(--accent-primary)]">
                    {formatNumber(pp.activeStudentCount)} /{' '}
                    {formatNumber(pp.maxStudentCapacity)} (%{bundle.capacityUtilizationPercent})
                  </span>
                </div>
                <progress
                  value={bundle.capacityUtilizationPercent}
                  max={100}
                  className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)] accent-[var(--accent-primary)]"
                />
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  {t('coachProfile.kpiCapacityHint')}
                </p>
              </Card>

              {/* 3. Değerlendirme & Kurum İçi Engelleme (Anti-Poaching) Özeti */}
              <Card className="p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    {t('coachProfile.kpiRatingTitle')}
                  </span>
                  <span className="font-mono text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {pp.avgRating.toFixed(1)} / 5.0 ({formatNumber(pp.reviewCount)})
                  </span>
                </div>
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  {t('coachProfile.antiPoachingNotice')}
                </p>
              </Card>
            </div>

            <Tabs
              activeKey={activeTab}
              onChange={(v) => setActiveTab(v)}
              items={[
                {
                  key: 'discovery',
                  label: t('coachProfile.tabDiscoveryProfile'),
                },
                {
                  key: 'services',
                  label: t('coachProfile.tabIndependentServices'),
                  badgeCount: bundle.independentServices.length,
                },
                {
                  key: 'schedule',
                  label: t('coachProfile.tabWeeklySchedule'),
                },
                {
                  key: 'notifications',
                  label: t('channelPrefs.tabTitle'),
                },
              ]}
            />

            {activeTab === 'discovery' && (
              <CoachDiscoveryProfileTab
                uid={activeUid}
                bundle={bundle}
                onReload={loadCoachBundle}
              />
            )}

            {activeTab === 'services' && (
              <CoachServicesTab
                uid={activeUid}
                services={bundle.independentServices}
                onReload={loadCoachBundle}
              />
            )}

            {activeTab === 'schedule' && (
              <CoachScheduleTab
                uid={activeUid}
                schedules={bundle.schedules}
                affiliatedMemberships={bundle.affiliatedMemberships}
                schedulingMode={pp.schedulingMode ?? 'flexible'}
                onReload={loadCoachBundle}
              />
            )}

            {activeTab === 'notifications' && (
              <div className="max-w-2xl">
                <NotificationChannelPreferencesCard uid={activeUid} />
              </div>
            )}
          </>
        )}
      </DataStateBoundary>
    </div>
  );
}
