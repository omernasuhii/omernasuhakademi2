// FILE: src/pages/tutor/TutorScheduleServicesView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus, SlidersHorizontal } from 'lucide-react';
import {
  AppointmentBookingModal,
  AppointmentDetailDrawer,
  type CoachStudentBookingOption,
} from '@/components/schedule';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  type ColumnDef,
} from '@/components/ui';
import {
  appointmentsService,
  type AppointmentStatus,
} from '@/lib/services/appointments.service';
import { privateTutorService } from '@/lib/services/private-tutor.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  CONTEXT_TYPES,
  LINK_ACCESS_STATUSES,
  type ContextType,
} from '@/lib/types/constants';
import type { AppointmentDoc, ServiceDoc } from '@/lib/types/domains/engagement';
import { toIsoDateKey } from '@/lib/utils/date';

export interface TutorScheduleServicesViewProps {
  onNavigate: (routePath: string) => void;
}

export function TutorScheduleServicesView({
  onNavigate,
}: TutorScheduleServicesViewProps) {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [appointments, setAppointments] = useState<AppointmentDoc[]>([]);
  const [services, setServices] = useState<ServiceDoc[]>([]);
  const [studentOptions, setStudentOptions] = useState<
    CoachStudentBookingOption[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [selectedDate, setSelectedDate] = useState<string>(() => toIsoDateKey());
  const [contextFilter, setContextFilter] = useState<ContextType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | 'all'>(
    'all'
  );
  const [bookingOpen, setBookingOpen] = useState(false);
  const [selectedAppointment, setSelectedAppointment] =
    useState<AppointmentDoc | null>(null);

  const loadSchedule = useCallback(async () => {
    if (!tutorUid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [apptsPage, linksPage, profileBundle] = await Promise.all([
        appointmentsService.listAppointmentsPaginated({
          providerId: tutorUid,
          limit: 50,
        }),
        privateTutorService.listTutorLinks(tutorUid, 'all', 50),
        privateTutorService.getTutorProfileBundle(tutorUid),
      ]);
      setAppointments(apptsPage.items);
      setServices(profileBundle.tutorServices);
      setStudentOptions(
        linksPage.items
          .filter(
            (l) =>
              l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
              l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
          )
          .map((l) => ({
            studentId: l.studentId,
            studentName: l.studentSnapshot?.fullName || l.studentId,
            link: l,
          }))
      );
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorUid]);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  const studentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of studentOptions) map.set(s.studentId, s.studentName);
    return map;
  }, [studentOptions]);

  const filtered = useMemo(
    () =>
      appointments.filter((a) => {
        if (contextFilter !== 'all' && a.contextType !== contextFilter) {
          return false;
        }
        if (statusFilter !== 'all' && a.status !== statusFilter) return false;
        return true;
      }),
    [appointments, contextFilter, statusFilter]
  );

  const dayTimeline = useMemo(
    () =>
      filtered
        .filter((a) => a.appointmentDate === selectedDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [filtered, selectedDate]
  );

  const columns: ColumnDef<AppointmentDoc>[] = [
    {
      key: 'date',
      label: t('appointments.colDateTime'),
      render: (row) => (
        <div className="font-mono text-xs tabular-nums">
          <div className="font-semibold text-[var(--text-primary)]">
            {row.appointmentDate}
          </div>
          <div className="text-[var(--text-muted)]">
            {row.startTime} - {row.endTime}
          </div>
        </div>
      ),
    },
    {
      key: 'student',
      label: t('privateTutor.colStudent'),
      render: (row) => (
        <span className="text-sm font-medium text-[var(--text-primary)]">
          {studentNameMap.get(row.studentId) ?? row.studentId}
        </span>
      ),
    },
    {
      key: 'context',
      label: t('appointments.filterContextLabel'),
      render: (row) => (
        <Badge tone="neutral">
          {row.contextType === CONTEXT_TYPES.ORGANIZATION
            ? t('privateTutor.contextOrgBadge')
            : t('privateTutor.contextIndependentBadge')}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => (
        <Badge
          tone={
            row.status === 'confirmed'
              ? 'success'
              : row.status === 'pending'
                ? 'warning'
                : row.status === 'completed'
                  ? 'info'
                  : 'danger'
          }
        >
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setSelectedAppointment(row)}
        >
          {t('appointments.inspectCta')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-[var(--accent-primary)]" />
            <span>{t('privateTutor.scheduleTitle')}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('privateTutor.scheduleSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigate('/ogretmen/profil-ayarlari')}
          >
            <SlidersHorizontal className="h-4 w-4 mr-1.5" />
            {t('appointments.editScheduleCta')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={studentOptions.length === 0}
            onClick={() => setBookingOpen(true)}
          >
            <Plus className="h-4 w-4 mr-1.5" />
            {t('privateTutor.createLessonCta')}
          </Button>
        </div>
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadSchedule()}
      >
        <Card className="p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="max-w-xs">
              <Input
                label={t('privateTutor.selectedDayLabel')}
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              />
            </div>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {t('privateTutor.dayLessonsCountLabel', {
                count: formatNumber(dayTimeline.length),
              })}
            </span>
          </div>

          {dayTimeline.length === 0 ? (
            <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-4 text-xs text-[var(--text-muted)]">
              {t('privateTutor.emptyDayScheduleMsg')}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {dayTimeline.map((appt) => (
                <button
                  key={appt.id}
                  type="button"
                  onClick={() => setSelectedAppointment(appt)}
                  className="text-left rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 hover:border-[var(--accent-primary)] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold tabular-nums text-[var(--accent-primary)]">
                      {appt.startTime} - {appt.endTime}
                    </span>
                    <Badge tone="neutral">{appt.status}</Badge>
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[var(--text-primary)] truncate">
                    {studentNameMap.get(appt.studentId) ?? appt.studentId}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <DataTable
          data={filtered}
          columns={columns}
          getRowKey={(row) => row.id}
          onRowClick={(row) => setSelectedAppointment(row)}
          toolbar={
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label={t('appointments.filterContextLabel')}
                value={contextFilter}
                onChange={(e) =>
                  setContextFilter(e.target.value as ContextType | 'all')
                }
                options={[
                  { value: 'all', label: t('common.all') },
                  {
                    value: CONTEXT_TYPES.INDEPENDENT,
                    label: t('privateTutor.contextIndependentBadge'),
                  },
                  {
                    value: CONTEXT_TYPES.ORGANIZATION,
                    label: t('privateTutor.contextOrgBadge'),
                  },
                ]}
              />
              <Select
                label={t('appointments.filterStatusLabel')}
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as AppointmentStatus | 'all')
                }
                options={[
                  { value: 'all', label: t('common.all') },
                  { value: 'pending', label: t('appointments.status_pending') },
                  { value: 'confirmed', label: t('appointments.status_confirmed') },
                  { value: 'completed', label: t('appointments.status_completed') },
                  { value: 'cancelled', label: t('appointments.status_cancelled') },
                ]}
              />
            </div>
          }
        />
      </DataStateBoundary>

      <AppointmentBookingModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        mode="coach"
        actorUid={tutorUid}
        coachServices={services}
        coachStudents={studentOptions}
        onCreated={async () => {
          setBookingOpen(false);
          await loadSchedule();
        }}
      />

      <AppointmentDetailDrawer
        open={Boolean(selectedAppointment)}
        onClose={() => setSelectedAppointment(null)}
        appointment={selectedAppointment}
        viewerRole="coach"
        actorUid={tutorUid}
        counterpartLabel={
          selectedAppointment
            ? studentNameMap.get(selectedAppointment.studentId) ??
              selectedAppointment.studentId
            : undefined
        }
        onUpdated={loadSchedule}
      />
    </div>
  );
}
