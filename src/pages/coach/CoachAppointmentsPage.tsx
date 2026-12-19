// FILE: src/pages/coach/CoachAppointmentsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { CalendarDays, Plus, SlidersHorizontal } from 'lucide-react';
import {
  AppointmentBookingModal,
  AppointmentDetailDrawer,
  type CoachStudentBookingOption,
} from '@/components/schedule';
import { Button, DataStateBoundary, DataTable, Select } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  appointmentsService,
  type AppointmentStatus,
} from '@/lib/services/appointments.service';
import { coachPortfolioService } from '@/lib/services/coach-portfolio.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CONTEXT_TYPES, type ContextType } from '@/lib/types/constants';
import type { AppointmentDoc, ServiceDoc } from '@/lib/types/domains/engagement';
import { toIsoDateKey } from '@/lib/utils/date';
import { buildCoachAppointmentColumns } from './appointments/coach-appointment-columns';
import { CoachAppointmentsDailyTimeline } from './appointments/CoachAppointmentsDailyTimeline';
import { CoachAppointmentsKpiRow } from './appointments/CoachAppointmentsKpiRow';

export function CoachAppointmentsPage({ onNavigate }: PageComponentProps) {
  const { firebaseUser } = useAuthStore();
  const { t } = useI18nStore();
  const coachId = firebaseUser?.uid ?? '';

  const [appointments, setAppointments] = useState<AppointmentDoc[]>([]);
  const [services, setServices] = useState<ServiceDoc[]>([]);
  const [studentOptions, setStudentOptions] = useState<
    CoachStudentBookingOption[]
  >([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [contextFilter, setContextFilter] = useState<ContextType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | 'all'>(
    'all'
  );
  const [selectedDate, setSelectedDate] = useState<string>(() => toIsoDateKey());
  const [bookingOpen, setBookingOpen] = useState(false);
  const [selectedAppointment, setSelectedAppointment] =
    useState<AppointmentDoc | null>(null);

  const loadAgenda = useCallback(async () => {
    if (!coachId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [apptsPage, portfolioPage, svcList] = await Promise.all([
        appointmentsService.listAppointmentsPaginated({
          providerId: coachId,
          limit: 50,
        }),
        coachPortfolioService.listCoachPortfolioPaginated({
          coachId,
          statusFilter: 'all',
          limit: 50,
        }),
        appointmentsService.listProviderBookableServices(coachId),
      ]);

      setAppointments(apptsPage.items);
      setLastCursor(apptsPage.lastCursor);
      setHasMore(apptsPage.hasMore);
      setServices(svcList);
      setStudentOptions(
        portfolioPage.items
          .filter(
            (item) =>
              item.link.accessStatus === 'active' ||
              item.link.accessStatus === 'grace_period'
          )
          .map((item) => ({
            studentId: item.link.studentId,
            studentName: item.studentName,
            link: item.link,
          }))
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('appointments.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, t]);

  useEffect(() => {
    void loadAgenda();
  }, [loadAgenda]);

  const handleLoadMore = async () => {
    if (!coachId || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await appointmentsService.listAppointmentsPaginated({
        providerId: coachId,
        limit: 50,
        cursor: lastCursor,
      });
      setAppointments((prev) => [...prev, ...next.items]);
      setLastCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const studentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of studentOptions) {
      map.set(s.studentId, s.studentName);
    }
    return map;
  }, [studentOptions]);

  const todayIso = toIsoDateKey();

  const kpis = useMemo(() => {
    let todayCount = 0;
    let pendingCount = 0;
    let confirmedUpcoming = 0;
    let completedCount = 0;

    for (const appt of appointments) {
      if (
        appt.appointmentDate === todayIso &&
        appt.status !== 'cancelled'
      ) {
        todayCount += 1;
      }
      if (appt.status === 'pending') pendingCount += 1;
      if (appt.status === 'confirmed' && appt.appointmentDate >= todayIso) {
        confirmedUpcoming += 1;
      }
      if (appt.status === 'completed') completedCount += 1;
    }

    return { todayCount, pendingCount, confirmedUpcoming, completedCount };
  }, [appointments, todayIso]);

  const filteredAppointments = useMemo(
    () =>
      appointments.filter((a) => {
        if (contextFilter !== 'all' && a.contextType !== contextFilter) {
          return false;
        }
        if (statusFilter !== 'all' && a.status !== statusFilter) {
          return false;
        }
        return true;
      }),
    [appointments, contextFilter, statusFilter]
  );

  const selectedDayTimeline = useMemo(
    () =>
      filteredAppointments
        .filter((a) => a.appointmentDate === selectedDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [filteredAppointments, selectedDate]
  );

  const columns = useMemo(
    () =>
      buildCoachAppointmentColumns({
        t,
        studentNameMap,
        onInspect: setSelectedAppointment,
      }),
    [t, studentNameMap]
  );

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2.5">
            <CalendarDays
              className="h-6 w-6 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <span>{t('appointments.coachPageTitle')}</span>
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('appointments.coachPageSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            leftIcon={<SlidersHorizontal className="h-4 w-4" />}
            onClick={() => onNavigate('/koc/profil-ayarlari')}
          >
            {t('appointments.editScheduleCta')}
          </Button>
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            disabled={studentOptions.length === 0}
            onClick={() => setBookingOpen(true)}
          >
            {t('appointments.createAppointmentCta')}
          </Button>
        </div>
      </header>

      <DataStateBoundary
        loading={isLoading}
        error={errorMsg}
        isEmpty={false}
        onRetry={() => void loadAgenda()}
      >
        <CoachAppointmentsKpiRow
          todayCount={kpis.todayCount}
          pendingCount={kpis.pendingCount}
          confirmedUpcoming={kpis.confirmedUpcoming}
          completedCount={kpis.completedCount}
        />

        <CoachAppointmentsDailyTimeline
          selectedDate={selectedDate}
          onDateChange={setSelectedDate}
          appointments={selectedDayTimeline}
          studentNameMap={studentNameMap}
          onSelectAppointment={setSelectedAppointment}
        />

        <DataTable
          columns={columns}
          data={filteredAppointments}
          getRowKey={(row) => row.id}
          onRowClick={(row) => setSelectedAppointment(row)}
          toolbar={
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label={t('appointments.filterContextLabel')}
                value={contextFilter}
                onChange={(e) =>
                  setContextFilter(e.target.value as ContextType | 'all')
                }
                options={[
                  { value: 'all', label: t('appointments.contextAll') },
                  {
                    value: CONTEXT_TYPES.INDEPENDENT,
                    label: t('appointments.contextIndependent'),
                  },
                  {
                    value: CONTEXT_TYPES.ORGANIZATION,
                    label: t('appointments.contextOrganization'),
                  },
                ]}
              />
              <Select
                label={t('appointments.filterStatusLabel')}
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as AppointmentStatus | 'all'
                  )
                }
                options={[
                  { value: 'all', label: t('appointments.statusAll') },
                  { value: 'pending', label: t('appointments.status_pending') },
                  {
                    value: 'confirmed',
                    label: t('appointments.status_confirmed'),
                  },
                  {
                    value: 'completed',
                    label: t('appointments.status_completed'),
                  },
                  {
                    value: 'cancelled',
                    label: t('appointments.status_cancelled'),
                  },
                  { value: 'no_show', label: t('appointments.status_no_show') },
                ]}
              />
            </div>
          }
          emptyTitle={t('appointments.emptyListTitle')}
          emptyDescription={t('appointments.emptyListDesc')}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void handleLoadMore()}
        />
      </DataStateBoundary>

      <AppointmentBookingModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        mode="coach"
        actorUid={coachId}
        coachServices={services}
        coachStudents={studentOptions}
        onCreated={async () => {
          await loadAgenda();
        }}
      />

      <AppointmentDetailDrawer
        open={Boolean(selectedAppointment)}
        onClose={() => setSelectedAppointment(null)}
        appointment={selectedAppointment}
        viewerRole="coach"
        actorUid={coachId}
        counterpartLabel={
          selectedAppointment
            ? studentNameMap.get(selectedAppointment.studentId) ??
              selectedAppointment.studentId
            : undefined
        }
        onUpdated={async () => {
          await loadAgenda();
          setSelectedAppointment(null);
        }}
      />
    </div>
  );
}

export default CoachAppointmentsPage;
