// FILE: src/pages/library/LibraryOverviewView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  Armchair,
  BookMarked,
  CalendarCheck,
  Clock,
  Megaphone,
  Settings,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  EmptyState,
} from '@/components/ui';
import { useLibraryContext } from '@/components/library/LibraryContextGuard';
import {
  libraryAdminService,
  type LibraryOverviewBundle,
} from '@/lib/services/library-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LibraryOverviewViewProps {
  onNavigate: (routePath: string) => void;
}

export const LibraryOverviewView: React.FC<LibraryOverviewViewProps> = ({
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { orgId } = useLibraryContext();

  const [bundle, setBundle] = useState<LibraryOverviewBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await libraryAdminService.getLibraryOverviewBundle(orgId);
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      isEmpty={!bundle}
      onRetry={() => void loadOverview()}
      emptyTitle={t('libraryAdmin.overview.emptyTitle')}
      emptyDescription={t('libraryAdmin.overview.emptyDesc')}
    >
      {bundle && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t('libraryAdmin.overview.kpiActiveDesks')}
                </span>
                <Armchair className="h-4 w-4 text-[var(--accent-primary)]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
                {bundle.metrics.totalActive}
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t('libraryAdmin.overview.kpiMaintenanceSub', {
                  count: bundle.metrics.maintenance,
                })}
              </p>
            </Card>

            <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t('libraryAdmin.overview.kpiOccupancyRate')}
                </span>
                <Badge
                  tone={
                    bundle.metrics.occupancyPercent >= 85
                      ? 'warning'
                      : 'success'
                  }
                >
                  %{bundle.metrics.occupancyPercent}
                </Badge>
              </div>
              <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
                {bundle.metrics.occupied} / {bundle.metrics.totalActive}
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t('libraryAdmin.overview.kpiAvailableSub', {
                  count: bundle.metrics.available,
                })}
              </p>
            </Card>

            <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t('libraryAdmin.overview.kpiTodayReservations')}
                </span>
                <CalendarCheck className="h-4 w-4 text-[var(--status-success)]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
                {bundle.todayReservations.length}
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t('libraryAdmin.overview.kpiTodayBreakdown', {
                  checkedIn: bundle.todayCheckedInCount,
                  confirmed: bundle.todayConfirmedCount,
                  noShow: bundle.todayNoShowCount,
                })}
              </p>
            </Card>

            <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {t('libraryAdmin.overview.kpiActiveBorrows')}
                </span>
                <BookMarked className="h-4 w-4 text-[var(--status-warning)]" />
              </div>
              <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
                {bundle.activeBorrowsCount}
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {t('libraryAdmin.overview.kpiOverdueSub', {
                  count: bundle.overdueBorrowsCount,
                })}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-2">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t('libraryAdmin.overview.zoneOccupancyTitle')}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    {t('libraryAdmin.overview.zoneOccupancySubtitle')}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onNavigate('/kutuphane/salon-koltuk-durumu')}
                >
                  {t('libraryAdmin.overview.manageDesksCta')}
                </Button>
              </div>

              {bundle.metrics.byZone.length === 0 ? (
                <EmptyState
                  title={t('libraryAdmin.overview.noZonesTitle')}
                  description={t('libraryAdmin.overview.noZonesDesc')}
                  actionLabel={t('libraryAdmin.overview.manageDesksCta')}
                  onAction={() => onNavigate('/kutuphane/salon-koltuk-durumu')}
                />
              ) : (
                <div className="space-y-3">
                  {bundle.metrics.byZone.map((zone) => (
                    <div
                      key={zone.zoneName}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {zone.zoneName}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {zone.occupied} / {zone.totalActive} ({zone.occupancyPercent}%)
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            zone.occupancyPercent >= 90
                              ? 'bg-[var(--status-danger)]'
                              : zone.occupancyPercent >= 70
                                ? 'bg-[var(--status-warning)]'
                                : 'bg-[var(--status-success)]'
                          }`}
                          style={{ width: `${zone.occupancyPercent}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <div className="space-y-6">
              <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                    <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
                    {t('libraryAdmin.overview.todayShiftsTitle')}
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onNavigate('/kutuphane/salon-koltuk-durumu')}
                  >
                    {t('common.edit')}
                  </Button>
                </div>
                {bundle.shifts.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t('libraryAdmin.overview.noShiftsYet')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {bundle.shifts.map(({ service, range }) => (
                      <div
                        key={service.id}
                        className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-medium text-[var(--text-primary)]">
                            {service.title}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--text-muted)]">
                            {range.startTime} – {range.endTime}
                          </div>
                        </div>
                        <Badge tone={service.basePrice > 0 ? 'info' : 'success'}>
                          {service.basePrice > 0
                            ? `${service.basePrice} ₺`
                            : t('libraryAdmin.map.freeLabel')}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <h3 className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                  <Megaphone className="h-4 w-4 text-[var(--accent-primary)]" />
                  {t('libraryAdmin.overview.quickActionsTitle')}
                </h3>
                <div className="grid grid-cols-1 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate('/kutuphane/rezervasyonlar')}
                    leftIcon={<CalendarCheck className="h-4 w-4" />}
                  >
                    {t('libraryAdmin.overview.qaReservations')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate('/kutuphane/odunc-kitaplar')}
                    leftIcon={<BookMarked className="h-4 w-4" />}
                  >
                    {t('libraryAdmin.overview.qaBorrows')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate('/kutuphane/profil-ayarlari')}
                    leftIcon={<Settings className="h-4 w-4" />}
                  >
                    {t('libraryAdmin.overview.qaSettings')}
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        </div>
      )}
    </DataStateBoundary>
  );
};
