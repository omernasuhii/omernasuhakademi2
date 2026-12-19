// FILE: src/pages/student/StudentAppointmentsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  CalendarClock,
  ExternalLink,
  Globe,
  MapPin,
  Plus,
} from 'lucide-react';
import { CoachingStatusBanner } from '@/components/coaching/CoachingStatusBanner';
import {
  AppointmentBookingModal,
  AppointmentDetailDrawer,
  getAppointmentStatusTone,
} from '@/components/schedule';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  EmptyState,
  LockedState,
  Tabs,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  appointmentsService,
  type BookableProviderOption,
} from '@/lib/services/appointments.service';
import {
  studentDashboardService,
  type StudentOverviewBundle,
} from '@/lib/services/student-dashboard.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CONTEXT_TYPES } from '@/lib/types/constants';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import { toIsoDateKey } from '@/lib/utils/date';

export function StudentAppointmentsPage({ onNavigate }: PageComponentProps) {
  const { firebaseUser } = useAuthStore();
  const { t } = useI18nStore();
  const studentId = firebaseUser?.uid ?? '';

  const [overview, setOverview] = useState<StudentOverviewBundle | null>(null);
  const [providers, setProviders] = useState<BookableProviderOption[]>([]);
  const [appointments, setAppointments] = useState<AppointmentDoc[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'upcoming' | 'past'>('upcoming');
  const [bookingOpen, setBookingOpen] = useState(false);
  const [selectedAppointment, setSelectedAppointment] =
    useState<AppointmentDoc | null>(null);

  const loadData = useCallback(async () => {
    if (!studentId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [ov, provs, apptsPage] = await Promise.all([
        studentDashboardService.getStudentOverviewBundle(studentId),
        appointmentsService.listStudentBookableProviders(studentId),
        appointmentsService.listAppointmentsPaginated({
          studentId,
          limit: 30,
        }),
      ]);
      setOverview(ov);
      setProviders(provs);
      setAppointments(apptsPage.items);
      setLastCursor(apptsPage.lastCursor);
      setHasMore(apptsPage.hasMore);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('appointments.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [studentId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadMore = async () => {
    if (!studentId || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const nextPage = await appointmentsService.listAppointmentsPaginated({
        studentId,
        limit: 30,
        cursor: lastCursor,
      });
      setAppointments((prev) => [...prev, ...nextPage.items]);
      setLastCursor(nextPage.lastCursor);
      setHasMore(nextPage.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const providerNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of providers) {
      map.set(p.providerId, p.providerName);
    }
    return map;
  }, [providers]);

  const todayIso = toIsoDateKey();

  const { upcomingList, pastList } = useMemo(() => {
    const upcoming: AppointmentDoc[] = [];
    const past: AppointmentDoc[] = [];
    for (const appt of appointments) {
      const isUpcoming =
        appt.appointmentDate >= todayIso &&
        (appt.status === 'pending' || appt.status === 'confirmed');
      if (isUpcoming) {
        upcoming.push(appt);
      } else {
        past.push(appt);
      }
    }
    upcoming.sort((a, b) =>
      a.appointmentDate !== b.appointmentDate
        ? a.appointmentDate.localeCompare(b.appointmentDate)
        : a.startTime.localeCompare(b.startTime)
    );
    return { upcomingList: upcoming, pastList: past };
  }, [appointments, todayIso]);

  const visibleRows = activeTab === 'upcoming' ? upcomingList : pastList;
  const isFrozen = overview?.coachBanner.mode === 'frozen_locked';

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
      key: 'providerId',
      label: t('appointments.colProvider'),
      render: (row) => (
        <div className="space-y-1">
          <p className="font-medium text-[var(--text-primary)]">
            {providerNameMap.get(row.providerId) ??
              overview?.coachBanner.coachDisplayName ??
              row.providerId}
          </p>
          <Badge
            tone={row.contextType === CONTEXT_TYPES.ORGANIZATION ? 'accent' : 'neutral'}
            size="sm"
          >
            {row.contextType === CONTEXT_TYPES.ORGANIZATION
              ? t('appointments.contextOrganization')
              : t('appointments.contextIndependent')}
          </Badge>
        </div>
      ),
    },
    {
      key: 'isOnline',
      label: t('appointments.colMode'),
      render: (row) =>
        row.isOnline ? (
          <div className="flex items-center gap-2 flex-wrap">
            <Badge tone="info" size="sm">
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3 w-3" />
                {t('appointments.modeOnline')}
              </span>
            </Badge>
            {row.meetingUrl && row.status === 'confirmed' && (
              <a
                href={row.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-[length:var(--text-xs)] text-[var(--accent-primary)] underline inline-flex items-center gap-1"
              >
                <ExternalLink className="h-3 w-3" />
                <span>{t('appointments.joinShort')}</span>
              </a>
            )}
          </div>
        ) : (
          <Badge tone="neutral" size="sm">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3 w-3" />
              {t('appointments.modeInPerson')}
            </span>
          </Badge>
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
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2.5">
            <CalendarClock className="h-6 w-6 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
            <span>{t('appointments.studentPageTitle')}</span>
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('appointments.studentPageSubtitle')}
          </p>
        </div>

        {!isFrozen && providers.length > 0 && (
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setBookingOpen(true)}
          >
            {t('appointments.newRequestCta')}
          </Button>
        )}
      </header>

      <DataStateBoundary
        loading={isLoading}
        error={errorMsg}
        isEmpty={false}
        onRetry={() => void loadData()}
      >
        {overview && (
          <CoachingStatusBanner
            bannerState={overview.coachBanner}
            onNavigate={onNavigate}
            onLinkEnded={loadData}
          />
        )}

        {isFrozen ? (
          <LockedState
            decision={{
              allowed: false,
              reason: 'subscription_frozen_locked',
              lockedFeatureKey: 'appointments',
            }}
            title={t('appointments.frozenLockedTitle')}
            actionLabel={t('coachingStatus.entitlementsCta')}
            onAction={() => onNavigate('/ogrenci/abonelikler')}
          />
        ) : providers.length === 0 && appointments.length === 0 ? (
          <Card>
            <EmptyState
              title={t('appointments.noProvidersTitle')}
              description={t('appointments.noProvidersDesc')}
              actionLabel={t('coachingStatus.discoverCoachCta')}
              onAction={() => onNavigate('/ogrenci/kesif')}
            />
          </Card>
        ) : (
          <div className="space-y-[var(--space-4)]">
            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              items={[
                {
                  key: 'upcoming',
                  label: t('appointments.tabUpcoming'),
                  badgeCount: upcomingList.length,
                },
                {
                  key: 'past',
                  label: t('appointments.tabPast'),
                  badgeCount: pastList.length,
                },
              ]}
            />

            <DataTable
              columns={columns}
              data={visibleRows}
              getRowKey={(row) => row.id}
              onRowClick={(row) => setSelectedAppointment(row)}
              emptyTitle={t('appointments.emptyListTitle')}
              emptyDescription={t('appointments.emptyListDesc')}
              emptyActionLabel={
                providers.length > 0 ? t('appointments.newRequestCta') : undefined
              }
              onEmptyAction={
                providers.length > 0 ? () => setBookingOpen(true) : undefined
              }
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
        mode="student"
        actorUid={studentId}
        bookableProviders={providers}
        onCreated={async () => { await loadData(); }}
      />

      <AppointmentDetailDrawer
        open={Boolean(selectedAppointment)}
        onClose={() => setSelectedAppointment(null)}
        appointment={selectedAppointment}
        viewerRole="student"
        actorUid={studentId}
        counterpartLabel={
          selectedAppointment
            ? providerNameMap.get(selectedAppointment.providerId) ??
              overview?.coachBanner.coachDisplayName ??
              selectedAppointment.providerId
            : undefined
        }
        onUpdated={async () => {
          await loadData();
          setSelectedAppointment(null);
        }}
      />
    </div>
  );
}

export default StudentAppointmentsPage;
