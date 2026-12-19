// FILE: src/pages/student/StudentLibraryBookingPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Armchair,
  Building2,
  CalendarCheck,
  CalendarOff,
  Clock,
  MapPin,
  QrCode,
  Search,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  ConfirmModal,
  DataStateBoundary,
  EmptyState,
  Input,
  Tabs,
} from '@/components/ui';
import { InteractiveDeskMapGrid } from '@/components/library/InteractiveDeskMapGrid';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  callCancelLibraryDeskReservation,
  type CreateLibraryDeskReservationResult,
} from '@/lib/services/functions-client.service';
import {
  studentLibraryBookingService,
  type EnrichedStudentLibraryReservation,
  type LibraryAvailabilityBundle,
  type LibraryShiftOption,
} from '@/lib/services/student-library-booking.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type { LibrarySeatDoc } from '@/lib/types/domains/library';
import {
  getTodayIsoDate,
  LIBRARY_SEAT_FEATURE_OPTIONS,
  type ShiftTimeRange,
} from '@/lib/utils/library-layout';
import { LibraryBookingModal } from './library/LibraryBookingModal';
import {
  ReservationPassModal,
  type ReservationPassDetails,
} from './library/ReservationPassModal';

const DEFAULT_FALLBACK_RANGE: ShiftTimeRange = {
  startTime: '09:00',
  endTime: '17:00',
};

const StudentLibraryBookingPage: React.FC<PageComponentProps> = () => {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const studentUid = firebaseUser?.uid ?? '';

  const [activeTab, setActiveTab] = useState<'discover' | 'my_reservations'>(
    'discover'
  );

  const [cityFilter, setCityFilter] = useState<string>(profile?.city ?? '');
  const [districtFilter, setDistrictFilter] = useState<string>('');
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [featureFilter, setFeatureFilter] = useState<string[]>([]);

  const [libraries, setLibraries] = useState<OrganizationDoc[]>([]);
  const [loadingLibraries, setLoadingLibraries] = useState<boolean>(true);
  const [librariesError, setLibrariesError] = useState<unknown>(null);

  const [selectedOrg, setSelectedOrg] = useState<OrganizationDoc | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoDate());
  const [selectedShift, setSelectedShift] = useState<LibraryShiftOption | null>(
    null
  );
  const [availability, setAvailability] =
    useState<LibraryAvailabilityBundle | null>(null);
  const [loadingAvailability, setLoadingAvailability] =
    useState<boolean>(false);

  const [bookingDesk, setBookingDesk] = useState<LibrarySeatDoc | null>(null);
  const [passModalData, setPassModalData] =
    useState<ReservationPassDetails | null>(null);

  const [resTab, setResTab] = useState<'upcoming' | 'past'>('upcoming');
  const [myReservations, setMyReservations] = useState<
    EnrichedStudentLibraryReservation[]
  >([]);
  const [loadingMyRes, setLoadingMyRes] = useState<boolean>(false);
  const [myResError, setMyResError] = useState<unknown>(null);
  const [cancelTarget, setCancelTarget] =
    useState<EnrichedStudentLibraryReservation | null>(null);
  const [submittingCancel, setSubmittingCancel] = useState<boolean>(false);

  const loadLibraries = useCallback(async () => {
    setLoadingLibraries(true);
    setLibrariesError(null);
    try {
      const page =
        await studentLibraryBookingService.listDiscoverableLibrariesPaginated({
          city: cityFilter,
          district: districtFilter,
          search: searchFilter,
          limit: 24,
        });
      setLibraries(page.items);
      if (
        page.items.length > 0 &&
        (!selectedOrg || !page.items.some((o) => o.id === selectedOrg.id))
      ) {
        setSelectedOrg(page.items[0]);
      } else if (page.items.length === 0) {
        setSelectedOrg(null);
      }
    } catch (err) {
      setLibrariesError(err);
    } finally {
      setLoadingLibraries(false);
    }
  }, [cityFilter, districtFilter, searchFilter, selectedOrg]);

  const loadAvailability = useCallback(
    async (
      org: OrganizationDoc | null,
      dateIso: string,
      shiftOpt: LibraryShiftOption | null
    ) => {
      if (!org) {
        setAvailability(null);
        return;
      }
      setLoadingAvailability(true);
      try {
        const bundle =
          await studentLibraryBookingService.getLibraryAvailabilityForDateShift(
            org.id,
            dateIso,
            shiftOpt?.range ?? null
          );
        setAvailability(bundle);
        if (!shiftOpt && bundle.shifts.length > 0) {
          setSelectedShift(bundle.shifts[0]);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('common.error'));
      } finally {
        setLoadingAvailability(false);
      }
    },
    [t]
  );

  const loadMyReservations = useCallback(async () => {
    if (!studentUid) return;
    setLoadingMyRes(true);
    setMyResError(null);
    try {
      const page =
        await studentLibraryBookingService.listStudentReservationsPaginated(
          studentUid,
          { tab: resTab, limit: 25 }
        );
      setMyReservations(page.items);
    } catch (err) {
      setMyResError(err);
    } finally {
      setLoadingMyRes(false);
    }
  }, [resTab, studentUid]);

  useEffect(() => {
    void loadLibraries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadAvailability(selectedOrg, selectedDate, selectedShift);
  }, [loadAvailability, selectedDate, selectedOrg, selectedShift]);

  useEffect(() => {
    void loadMyReservations();
  }, [loadMyReservations]);

  const upcomingCount = useMemo(
    () =>
      myReservations.filter(
        (r) =>
          r.reservation.status === 'confirmed' ||
          r.reservation.status === 'checked_in'
      ).length,
    [myReservations]
  );

  const toggleFeatureChip = (key: string): void => {
    setFeatureFilter((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleBookingConfirmed = (
    result: CreateLibraryDeskReservationResult
  ): void => {
    setBookingDesk(null);
    setPassModalData({
      qrToken: result.qrToken,
      organizationName: selectedOrg?.name ?? 'Çalışma Kütüphanesi',
      organizationLocation: selectedOrg
        ? `${selectedOrg.city}${selectedOrg.district ? ` / ${selectedOrg.district}` : ''}`
        : undefined,
      seatCode: result.seatCode,
      zoneName: result.zoneName,
      reservationDate: result.reservationDate,
      startTime: result.startTime,
      endTime: result.endTime,
      status: result.status,
    });
    void Promise.all([
      loadAvailability(selectedOrg, selectedDate, selectedShift),
      loadMyReservations(),
    ]);
  };

  const handleConfirmCancel = async (): Promise<void> => {
    if (!cancelTarget || submittingCancel) return;
    setSubmittingCancel(true);
    try {
      await callCancelLibraryDeskReservation({
        reservationId: cancelTarget.reservation.id,
      });
      toast.success(t('studentLibraryBooking.myReservations.cancelledToast'));
      setCancelTarget(null);
      await Promise.all([
        loadMyReservations(),
        loadAvailability(selectedOrg, selectedDate, selectedShift),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmittingCancel(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('studentLibraryBooking.kpi.upcomingLabel')}</span>
            <CalendarCheck className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {upcomingCount}
          </div>
        </Card>
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('studentLibraryBooking.kpi.discoverableLabel')}</span>
            <Building2 className="h-4 w-4 text-[var(--status-success)]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {libraries.length}
          </div>
        </Card>
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('studentLibraryBooking.kpi.availableNowLabel')}</span>
            <Armchair className="h-4 w-4 text-[var(--status-warning)]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {availability?.metrics.available ?? 0}
          </div>
        </Card>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as 'discover' | 'my_reservations')}
        items={[
          {
            key: 'discover',
            label: t('studentLibraryBooking.tabs.discoverAndBook'),
            icon: <Armchair className="h-4 w-4" />,
          },
          {
            key: 'my_reservations',
            label: t('studentLibraryBooking.tabs.myReservations'),
            icon: <QrCode className="h-4 w-4" />,
            badgeCount: upcomingCount > 0 ? upcomingCount : undefined,
          },
        ]}
      />

      {activeTab === 'discover' ? (
        <div className="space-y-5">
          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <CitySelect
                filterMode
                label={t('studentLibraryBooking.filters.cityLabel')}
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
              />
              <Input
                label={t('studentLibraryBooking.filters.districtLabel')}
                value={districtFilter}
                onChange={(e) => setDistrictFilter(e.target.value)}
                placeholder="Merkez"
              />
              <Input
                label={t('studentLibraryBooking.filters.searchLabel')}
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder={t('studentLibraryBooking.filters.searchPlaceholder')}
                rightAddon={<Search className="h-4 w-4 text-[var(--text-muted)]" />}
              />
              <div className="flex items-end">
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={() => void loadLibraries()}
                >
                  {t('common.filter')}
                </Button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-muted)]">
                {t('studentLibraryBooking.filters.featuresLabel')}:
              </span>
              {LIBRARY_SEAT_FEATURE_OPTIONS.map((opt) => {
                const active = featureFilter.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => toggleFeatureChip(opt.key)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </Card>

          <DataStateBoundary
            loading={loadingLibraries}
            error={librariesError}
            isEmpty={libraries.length === 0}
            onRetry={() => void loadLibraries()}
            emptyTitle={t('studentLibraryBooking.discover.emptyLibsTitle')}
            emptyDescription={t('studentLibraryBooking.discover.emptyLibsDesc')}
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {libraries.map((org) => {
                const isSelected = selectedOrg?.id === org.id;
                return (
                  <button
                    key={org.id}
                    type="button"
                    onClick={() => {
                      setSelectedOrg(org);
                      setSelectedShift(null);
                    }}
                    className={`rounded-xl border p-4 text-left transition-all ${
                      isSelected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 ring-1 ring-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {org.name}
                      </span>
                      {isSelected && (
                        <Badge tone="info">
                          {t('studentLibraryBooking.discover.selectedBadge')}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-xs text-[var(--text-muted)]">
                      <MapPin className="h-3.5 w-3.5" />
                      {org.city}
                      {org.district ? ` / ${org.district}` : ''}
                    </div>
                    {org.contact?.address && (
                      <p className="mt-1 line-clamp-1 text-[11px] text-[var(--text-muted)]">
                        {org.contact.address}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </DataStateBoundary>

          {selectedOrg && (
            <Card className="space-y-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    {selectedOrg.name} —{' '}
                    {t('studentLibraryBooking.discover.seatMapTitle')}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    {t('studentLibraryBooking.discover.seatMapDesc')}
                  </p>
                </div>
                <div className="w-full sm:w-52">
                  <Input
                    type="date"
                    label={t('studentLibraryBooking.discover.dateLabel')}
                    value={selectedDate}
                    min={getTodayIsoDate()}
                    onChange={(e) => setSelectedDate(e.target.value)}
                  />
                </div>
              </div>

              {availability && availability.shifts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {availability.shifts.map((shiftOpt) => {
                    const isPicked =
                      selectedShift?.service.id === shiftOpt.service.id;
                    return (
                      <button
                        key={shiftOpt.service.id}
                        type="button"
                        onClick={() => setSelectedShift(shiftOpt)}
                        className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                          isPicked
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>{shiftOpt.service.title}</span>
                        <span className="font-mono opacity-85">
                          ({shiftOpt.range.startTime}–{shiftOpt.range.endTime})
                        </span>
                        <span className="font-semibold">
                          {shiftOpt.price > 0
                            ? `${shiftOpt.price} ₺`
                            : t('libraryAdmin.map.freeLabel')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {availability?.isBlockedDate ? (
                <div className="flex items-center gap-3 rounded-xl border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 p-4 text-sm text-[var(--text-primary)]">
                  <CalendarOff className="h-5 w-5 shrink-0 text-[var(--status-warning)]" />
                  <span>{t('studentLibraryBooking.discover.blockedDateMsg')}</span>
                </div>
              ) : (
                <DataStateBoundary
                  loading={loadingAvailability}
                  error={null}
                  isEmpty={false}
                >
                  <InteractiveDeskMapGrid
                    desks={availability?.desks ?? []}
                    availabilityBySeatId={
                      availability?.availabilityBySeatId ?? {}
                    }
                    mode="student"
                    featureFilter={featureFilter}
                    onSelectDesk={(desk, status) => {
                      if (status === 'available') {
                        setBookingDesk(desk);
                      }
                    }}
                  />
                </DataStateBoundary>
              )}
            </Card>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={resTab === 'upcoming' ? 'primary' : 'outline'}
              onClick={() => setResTab('upcoming')}
            >
              {t('studentLibraryBooking.myReservations.upcomingTab')}
            </Button>
            <Button
              size="sm"
              variant={resTab === 'past' ? 'primary' : 'outline'}
              onClick={() => setResTab('past')}
            >
              {t('studentLibraryBooking.myReservations.pastTab')}
            </Button>
          </div>

          <DataStateBoundary
            loading={loadingMyRes}
            error={myResError}
            isEmpty={myReservations.length === 0}
            onRetry={() => void loadMyReservations()}
            emptyTitle={t('studentLibraryBooking.myReservations.emptyTitle')}
            emptyDescription={t('studentLibraryBooking.myReservations.emptyDesc')}
            emptyActionLabel={t('studentLibraryBooking.tabs.discoverAndBook')}
            onEmptyAction={() => setActiveTab('discover')}
          >
            {myReservations.length === 0 ? (
              <EmptyState
                title={t('studentLibraryBooking.myReservations.emptyTitle')}
                description={t('studentLibraryBooking.myReservations.emptyDesc')}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {myReservations.map((item) => {
                  const res = item.reservation;
                  const canCancel = res.status === 'confirmed';
                  return (
                    <Card
                      key={res.id}
                      className="flex flex-col justify-between gap-3 border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-[var(--text-primary)]">
                            {item.organizationName}
                          </div>
                          <div className="text-xs text-[var(--text-muted)]">
                            {item.seatCode} · {item.zoneName}
                          </div>
                        </div>
                        <Badge
                          tone={
                            res.status === 'confirmed' ||
                            res.status === 'checked_in'
                              ? 'success'
                              : res.status === 'cancelled'
                                ? 'danger'
                                : 'neutral'
                          }
                        >
                          {res.status}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                        <span className="font-mono text-[var(--text-primary)]">
                          {res.reservationDate} · {res.startTime}–{res.endTime}
                        </span>
                        <span className="font-mono font-bold text-[var(--accent-primary)]">
                          {res.qrToken}
                        </span>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setPassModalData({
                              qrToken: res.qrToken,
                              organizationName: item.organizationName,
                              organizationLocation: `${item.organizationCity}${item.organizationDistrict ? ` / ${item.organizationDistrict}` : ''}`,
                              seatCode: item.seatCode,
                              zoneName: item.zoneName,
                              reservationDate: res.reservationDate,
                              startTime: res.startTime,
                              endTime: res.endTime,
                              status: res.status,
                            })
                          }
                          leftIcon={<QrCode className="h-3.5 w-3.5" />}
                        >
                          {t('studentLibraryBooking.myReservations.showPassCta')}
                        </Button>
                        {canCancel && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setCancelTarget(item)}
                            leftIcon={<XCircle className="h-3.5 w-3.5" />}
                          >
                            {t('common.cancel')}
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </DataStateBoundary>
        </div>
      )}

      <LibraryBookingModal
        open={Boolean(bookingDesk)}
        onClose={() => setBookingDesk(null)}
        organization={selectedOrg}
        desk={bookingDesk}
        reservationDate={selectedDate}
        selectedShift={selectedShift}
        customRange={availability?.activeRange ?? DEFAULT_FALLBACK_RANGE}
        onBookingConfirmed={handleBookingConfirmed}
      />

      <ReservationPassModal
        open={Boolean(passModalData)}
        onClose={() => setPassModalData(null)}
        pass={passModalData}
      />

      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void handleConfirmCancel()}
        isSubmitting={submittingCancel}
        tone="danger"
        title={t('studentLibraryBooking.myReservations.cancelConfirmTitle')}
        description={t(
          'studentLibraryBooking.myReservations.cancelConfirmDesc',
          {
            code: cancelTarget?.reservation.qrToken ?? '',
          }
        )}
      />
    </div>
  );
};

export default StudentLibraryBookingPage;
