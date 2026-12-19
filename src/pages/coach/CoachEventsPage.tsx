// FILE: src/pages/coach/CoachEventsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { CalendarPlus, Edit3, Globe, MapPin, Sparkles, Users } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Select,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  eventsService,
  type AcademyEventStatus,
} from '@/lib/services/events.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AcademyEventDoc } from '@/lib/types/domains/engagement';
import { formatDateTimeTr } from '@/lib/utils/date';
import { CoachEventFormModal } from './events/CoachEventFormModal';
import { EventParticipantsDrawer } from './events/EventParticipantsDrawer';

export function CoachEventsPage(_props: PageComponentProps) {
  const { firebaseUser, profile } = useAuthStore();
  const { activeOrgId } = useContextStore();
  const { t } = useI18nStore();
  const coachId = firebaseUser?.uid ?? '';

  const [events, setEvents] = useState<AcademyEventDoc[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<AcademyEventStatus | 'all'>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AcademyEventDoc | null>(null);
  const [participantsEvent, setParticipantsEvent] =
    useState<AcademyEventDoc | null>(null);

  const loadManagedEvents = useCallback(async () => {
    if (!coachId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const page = await eventsService.listCoachManagedEventsPaginated({
        organizerId: coachId,
        statusFilter,
        limit: 30,
      });
      setEvents(page.items);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('events.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [coachId, statusFilter, t]);

  useEffect(() => {
    void loadManagedEvents();
  }, [loadManagedEvents]);

  const handleLoadMore = async (): Promise<void> => {
    if (!coachId || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await eventsService.listCoachManagedEventsPaginated({
        organizerId: coachId,
        statusFilter,
        limit: 30,
        cursor: lastCursor,
      });
      setEvents((prev) => [...prev, ...next.items]);
      setLastCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const kpis = useMemo(() => {
    let publishedCount = 0;
    let totalRegistrations = 0;
    for (const ev of events) {
      if (ev.status === 'published') publishedCount += 1;
      totalRegistrations += Number(ev.registeredCount) || 0;
    }
    return {
      totalEvents: events.length,
      publishedCount,
      totalRegistrations,
    };
  }, [events]);

  const columns: ColumnDef<AcademyEventDoc>[] = [
    {
      key: 'title',
      label: t('events.colTitle'),
      render: (row) => (
        <div className="space-y-1">
          <p className="font-medium text-[var(--text-primary)]">{row.title}</p>
          <Badge tone="neutral" size="sm">
            {t(`events.category_${row.category}`)}
          </Badge>
        </div>
      ),
    },
    {
      key: 'startsAt',
      label: t('events.colDateTime'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {typeof row.startsAt?.toDate === 'function'
            ? formatDateTimeTr(row.startsAt.toDate())
            : '—'}
        </span>
      ),
    },
    {
      key: 'isOnline',
      label: t('events.colLocation'),
      render: (row) => (
        <Badge tone={row.isOnline ? 'info' : 'neutral'} size="sm">
          <span className="inline-flex items-center gap-1">
            {row.isOnline ? (
              <Globe className="h-3 w-3" />
            ) : (
              <MapPin className="h-3 w-3" />
            )}
            {row.isOnline
              ? t('events.onlineEventBadge')
              : row.city || t('events.inPersonEventBadge')}
          </span>
        </Badge>
      ),
    },
    {
      key: 'registeredCount',
      label: t('events.colCapacity'),
      render: (row) => (
        <span className="font-mono tabular-nums text-[length:var(--text-xs)]">
          {row.capacity
            ? `${row.registeredCount ?? 0} / ${row.capacity}`
            : `${row.registeredCount ?? 0}`}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => (
        <Badge
          tone={
            row.status === 'published'
              ? 'success'
              : row.status === 'cancelled'
                ? 'danger'
                : 'warning'
          }
          size="sm"
          dot
        >
          {t(`events.status_${row.status}`)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Users className="h-3.5 w-3.5" />}
            onClick={(e) => {
              e.stopPropagation();
              setParticipantsEvent(row);
            }}
          >
            {t('events.participantsCta')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Edit3 className="h-3.5 w-3.5" />}
            onClick={(e) => {
              e.stopPropagation();
              setEditingEvent(row);
              setFormOpen(true);
            }}
          >
            {t('common.edit')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2.5">
            <Sparkles
              className="h-6 w-6 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <span>{t('events.coachPageTitle')}</span>
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('events.coachPageSubtitle')}
          </p>
        </div>

        <Button
          variant="primary"
          leftIcon={<CalendarPlus className="h-4 w-4" />}
          onClick={() => {
            setEditingEvent(null);
            setFormOpen(true);
          }}
        >
          {t('events.createEventCta')}
        </Button>
      </header>

      <DataStateBoundary
        loading={isLoading}
        error={errorMsg}
        isEmpty={false}
        onRetry={() => void loadManagedEvents()}
      >
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-[var(--space-4)]">
          <Card padding="sm">
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('events.kpiTotalEvents')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] font-mono tabular-nums mt-1">
              {kpis.totalEvents}
            </p>
          </Card>
          <Card padding="sm">
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('events.kpiPublishedEvents')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-success)] font-mono tabular-nums mt-1">
              {kpis.publishedCount}
            </p>
          </Card>
          <Card padding="sm">
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('events.kpiTotalRegistrations')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--accent-primary)] font-mono tabular-nums mt-1">
              {kpis.totalRegistrations}
            </p>
          </Card>
        </section>

        <DataTable
          columns={columns}
          data={events}
          getRowKey={(row) => row.id}
          onRowClick={(row) => setParticipantsEvent(row)}
          toolbar={
            <div className="max-w-xs">
              <Select
                label={t('common.status')}
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as AcademyEventStatus | 'all')
                }
                options={['all', 'draft', 'published', 'cancelled', 'completed'].map(
                  (s) => ({
                    value: s,
                    label: s === 'all' ? t('events.statusAll') : t(`events.status_${s}`),
                  })
                )}
              />
            </div>
          }
          emptyTitle={t('events.emptyCoachTitle')}
          emptyDescription={t('events.emptyCoachDesc')}
          emptyActionLabel={t('events.createEventCta')}
          onEmptyAction={() => {
            setEditingEvent(null);
            setFormOpen(true);
          }}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void handleLoadMore()}
        />
      </DataStateBoundary>

      <CoachEventFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingEvent={editingEvent}
        organizerId={coachId}
        orgId={activeOrgId ?? null}
        defaultCity={profile?.city ?? null}
        onSaved={loadManagedEvents}
      />

      <EventParticipantsDrawer
        open={Boolean(participantsEvent)}
        onClose={() => setParticipantsEvent(null)}
        event={participantsEvent}
        coachId={coachId}
      />
    </div>
  );
}

export default CoachEventsPage;
