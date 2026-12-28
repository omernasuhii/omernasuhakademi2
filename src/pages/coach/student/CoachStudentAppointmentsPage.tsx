// FILE: src/pages/coach/student/CoachStudentAppointmentsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Globe, MapPin, Plus } from 'lucide-react';
import { CoachStudentContextBar } from '@/components/coaching';
import {
  AppointmentBookingModal,
  AppointmentDetailDrawer,
  getAppointmentStatusTone,
  type CoachStudentBookingOption,
} from '@/components/schedule';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  LockedState,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { appointmentsService } from '@/lib/services/appointments.service';
import {
  coachPortfolioService,
  type CoachStudentAccessResult,
} from '@/lib/services/coach-portfolio.service';
import { firestoreService } from '@/lib/services/firestore.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AppointmentDoc, ServiceDoc } from '@/lib/types/domains/engagement';
import type { UserDoc } from '@/lib/types/domains/identity';

export function CoachStudentAppointmentsPage({
  params,
  onNavigate,
}: PageComponentProps) {
  const { firebaseUser, claims } = useAuthStore();
  const { t } = useI18nStore();

  const coachId = firebaseUser?.uid ?? '';
  const studentId = params.studentId ?? '';

  const [access, setAccess] = useState<CoachStudentAccessResult | null>(null);
  const [student, setStudent] = useState<UserDoc | null>(null);
  const [appointments, setAppointments] = useState<AppointmentDoc[]>([]);
  const [services, setServices] = useState<ServiceDoc[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [bookingOpen, setBookingOpen] = useState(false);
  const [selectedAppointment, setSelectedAppointment] =
    useState<AppointmentDoc | null>(null);

  const loadData = useCallback(async () => {
    if (!coachId || !studentId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const accessRes = await coachPortfolioService.verifyCoachStudentAccess(
        coachId,
        studentId,
        claims.isSuperAdmin
      );
      setAccess(accessRes);

      if (!accessRes.allowed) {
        setIsLoading(false);
        return;
      }

      const [studentDoc, apptsPage, svcList] = await Promise.all([
        firestoreService.getById('users', studentId).catch(() => null),
        appointmentsService.listAppointmentsPaginated({
          providerId: coachId,
          studentId,
          limit: 30,
        }),
        appointmentsService.listProviderBookableServices(
          coachId,
          accessRes.primaryLink?.orgId ?? null
        ),
      ]);

      setStudent(studentDoc);
      setAppointments(apptsPage.items);
      setLastCursor(apptsPage.lastCursor);
      setHasMore(apptsPage.hasMore);
      setServices(svcList);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('appointments.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadMore = async () => {
    if (!coachId || !studentId || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await appointmentsService.listAppointmentsPaginated({
        providerId: coachId,
        studentId,
        limit: 30,
        cursor: lastCursor,
      });
      setAppointments((prev) => [...prev, ...next.items]);
      setLastCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const studentFullName = student
    ? [student.firstName, student.lastName].filter(Boolean).join(' ') ||
      student.username
    : access?.primaryLink?.studentSnapshot?.fullName ?? 'Öğrenci';

  const stats = useMemo(() => {
    const completed = appointments.filter((a) => a.status === 'completed').length;
    const noShow = appointments.filter((a) => a.status === 'no_show').length;
    const upcoming = appointments.filter(
      (a) => a.status === 'pending' || a.status === 'confirmed'
    ).length;
    const denom = completed + noShow;
    const noShowRate = denom > 0 ? Math.round((noShow / denom) * 100) : 0;
    return { completed, upcoming, noShowRate };
  }, [appointments]);

  const studentBookingOptions: CoachStudentBookingOption[] = useMemo(() => {
    if (!access?.primaryLink) return [];
    return [
      {
        studentId,
        studentName: studentFullName,
        link: access.primaryLink,
      },
    ];
  }, [access?.primaryLink, studentId, studentFullName]);

  const columns: ColumnDef<AppointmentDoc>[] = [
    {
      key: 'appointmentDate',
      label: t('appointments.colDateTime'),
      sortable: true,
      sortValue: (r) => `${r.appointmentDate}_${r.startTime}`,
      render: (row) => (
        <div className="space-y-0.5">
          <p className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
            {row.appointmentDate}
          </p>
          <p className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
            {row.startTime} – {row.endTime}
          </p>
        </div>
      ),
    },
    {
      key: 'isOnline',
      label: t('appointments.colMode'),
      render: (row) => (
        <Badge tone={row.isOnline ? 'info' : 'neutral'} size="sm">
          <span className="inline-flex items-center gap-1">
            {row.isOnline ? (
              <Globe className="h-3 w-3" />
            ) : (
              <MapPin className="h-3 w-3" />
            )}
            {row.isOnline
              ? t('appointments.modeOnline')
              : t('appointments.modeInPerson')}
          </span>
        </Badge>
      ),
    },
    {
      key: 'sessionNotes',
      label: t('appointments.sessionNotesLabel'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-1">
          {row.sessionNotes?.trim() || '—'}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => (
        <Badge tone={getAppointmentStatusTone(row.status)} size="sm" dot>
          {t(`appointments.status_${row.status}`)}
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
          onClick={(e) => {
            e.stopPropagation();
            setSelectedAppointment(row);
          }}
        >
          {t('appointments.inspectCta')}
        </Button>
      ),
    },
  ];

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <DataStateBoundary
        loading={isLoading}
        error={errorMsg}
        isEmpty={!access}
        onRetry={() => void loadData()}
      >
        {access && !access.allowed ? (
          <LockedState
            decision={{ allowed: false, reason: 'role_denied' }}
            title={t('coachStudent360.accessDeniedTitle')}
            actionLabel={t('coachStudent360.backToPortfolio')}
            onAction={() => onNavigate('/koc/ogrencilerim')}
          />
        ) : (
          <div className="space-y-[var(--space-5)]">
            <CoachStudentContextBar
              studentId={studentId}
              studentName={studentFullName}
              studentAvatarUrl={student?.avatarUrl ?? null}
              link={access?.primaryLink ?? null}
              currentRoutePattern="/koc/ogrenciler/:studentId/randevular"
              onNavigate={onNavigate}
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="grid grid-cols-3 gap-3 flex-1">
                <Card padding="sm">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('appointments.studentStatCompleted')}
                  </p>
                  <p className="text-[length:var(--text-xl)] font-bold text-[var(--status-success)] font-mono tabular-nums mt-0.5">
                    {stats.completed}
                  </p>
                </Card>
                <Card padding="sm">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('appointments.studentStatUpcoming')}
                  </p>
                  <p className="text-[length:var(--text-xl)] font-bold text-[var(--accent-primary)] font-mono tabular-nums mt-0.5">
                    {stats.upcoming}
                  </p>
                </Card>
                <Card padding="sm">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('appointments.studentStatNoShowRate')}
                  </p>
                  <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] font-mono tabular-nums mt-0.5">
                    %{stats.noShowRate}
                  </p>
                </Card>
              </div>

              {!access?.isFrozen && studentBookingOptions.length > 0 && (
                <Button
                  variant="primary"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setBookingOpen(true)}
                >
                  {t('appointments.createForStudentCta')}
                </Button>
              )}
            </div>

            <DataTable
              columns={columns}
              data={appointments}
              getRowKey={(row) => row.id}
              onRowClick={(row) => setSelectedAppointment(row)}
              emptyTitle={t('appointments.emptyListTitle')}
              emptyDescription={t('appointments.emptyListDesc')}
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              onLoadMore={() => void handleLoadMore()}
            />
          </div>
        )}
      </DataStateBoundary>

      <AppointmentBookingModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        mode="coach"
        actorUid={coachId}
        coachServices={services}
        coachStudents={studentBookingOptions}
        lockedStudentId={studentId}
        onCreated={async () => {
          await loadData();
        }}
      />

      <AppointmentDetailDrawer
        open={Boolean(selectedAppointment)}
        onClose={() => setSelectedAppointment(null)}
        appointment={selectedAppointment}
        viewerRole="coach"
        actorUid={coachId}
        counterpartLabel={studentFullName}
        onUpdated={async () => {
          await loadData();
          setSelectedAppointment(null);
        }}
      />
    </div>
  );
}

export default CoachStudentAppointmentsPage;
