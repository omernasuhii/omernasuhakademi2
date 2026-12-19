// FILE: src/pages/parent/attendance/ParentEventsObservationView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  CalendarDays,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  Ticket,
  Video,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Select,
  SkeletonLoader,
  type ColumnDef,
} from '@/components/ui';
import {
  parentAttendanceEventsService,
  type ParentEventRegistrationItem,
} from '@/lib/services/parent-attendance-events.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { EVENT_RSVP_STATUSES } from '@/lib/types/constants';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';

export interface ParentEventsObservationViewProps {
  parentUid: string;
  studentId: string;
  studentName: string;
}

const PAGE_SIZE = 20;

export function ParentEventsObservationView({
  parentUid,
  studentId,
  studentName,
}: ParentEventsObservationViewProps) {
  const { t, locale } = useI18nStore();

  const [items, setItems] = useState<ParentEventRegistrationItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dateTimeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'tr-TR', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  );

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const page =
        await parentAttendanceEventsService.listParentChildEventRegistrationsPaginated(
          parentUid,
          studentId,
          { limit: PAGE_SIZE }
        );
      setItems(page.items);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('parentEvents.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [parentUid, studentId, t]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const handleLoadMore = async (): Promise<void> => {
    if (!hasMore || !lastCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const nextPage =
        await parentAttendanceEventsService.listParentChildEventRegistrationsPaginated(
          parentUid,
          studentId,
          { limit: PAGE_SIZE, cursor: lastCursor }
        );
      setItems((prev) => {
        const ids = new Set(prev.map((row) => row.registration.id));
        const merged = [...prev];
        for (const item of nextPage.items) {
          if (!ids.has(item.registration.id)) {
            merged.push(item);
          }
        }
        return merged;
      });
      setLastCursor(nextPage.lastCursor);
      setHasMore(nextPage.hasMore);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('parentEvents.loadError')
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const stats = useMemo(() => {
    const nowMs = Date.now();
    let upcoming = 0;
    let attended = 0;
    for (const item of items) {
      const rsvp = item.registration.rsvpStatus;
      if (
        rsvp === EVENT_RSVP_STATUSES.ATTENDED ||
        rsvp === EVENT_RSVP_STATUSES.CHECKED_IN
      ) {
        attended += 1;
      }
      const startsMs = extractTimestampMs(item.event?.startsAt);
      if (
        rsvp === EVENT_RSVP_STATUSES.REGISTERED &&
        startsMs !== null &&
        startsMs >= nowMs
      ) {
        upcoming += 1;
      }
    }
    return {
      total: items.length,
      upcoming,
      attended,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    if (statusFilter === 'all') return items;
    return items.filter(
      (item) => item.registration.rsvpStatus === statusFilter
    );
  }, [items, statusFilter]);

  const columns = useMemo<ColumnDef<ParentEventRegistrationItem>[]>(() => {
    const resolveRsvpTone = (
      status: string
    ): 'success' | 'info' | 'warning' | 'danger' | 'neutral' => {
      if (
        status === EVENT_RSVP_STATUSES.ATTENDED ||
        status === EVENT_RSVP_STATUSES.CHECKED_IN
      ) {
        return 'success';
      }
      if (status === EVENT_RSVP_STATUSES.REGISTERED) return 'info';
      if (status === EVENT_RSVP_STATUSES.CANCELLED) return 'danger';
      return 'neutral';
    };

    const resolveRsvpLabel = (status: string): string => {
      if (status === EVENT_RSVP_STATUSES.REGISTERED) {
        return t('parentEvents.statusRegistered');
      }
      if (status === EVENT_RSVP_STATUSES.CHECKED_IN) {
        return t('parentEvents.statusCheckedIn');
      }
      if (status === EVENT_RSVP_STATUSES.ATTENDED) {
        return t('parentEvents.statusAttended');
      }
      if (status === EVENT_RSVP_STATUSES.CANCELLED) {
        return t('parentEvents.statusCancelled');
      }
      return status;
    };

    return [
      {
        key: 'event',
        label: t('parentEvents.colEvent'),
        render: (row) => (
          <div className="space-y-0.5">
            <p className="font-semibold text-[var(--text-primary)]">
              {row.event?.title ?? row.registration.eventId}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {row.orgName ??
                row.event?.city ??
                t('parentEvents.platformEventLabel')}
            </p>
          </div>
        ),
      },
      {
        key: 'schedule',
        label: t('parentEvents.colSchedule'),
        render: (row) => {
          const startsMs = extractTimestampMs(row.event?.startsAt);
          return (
            <div className="space-y-0.5">
              <p className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
                {startsMs !== null
                  ? dateTimeFormatter.format(new Date(startsMs))
                  : '—'}
              </p>
              <div className="flex items-center gap-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {row.event?.isOnline ? (
                  <>
                    <Video className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('parentEvents.onlineLabel')}</span>
                  </>
                ) : (
                  <>
                    <MapPin
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="truncate max-w-[200px]">
                      {row.event?.locationText ??
                        t('parentEvents.inPersonLabel')}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        },
      },
      {
        key: 'ticketCode',
        label: t('parentEvents.colTicketCode'),
        render: (row) =>
          row.registration.ticketCode ? (
            <Badge tone="neutral">{row.registration.ticketCode}</Badge>
          ) : (
            <span className="text-[var(--text-muted)]">—</span>
          ),
      },
      {
        key: 'status',
        label: t('parentEvents.colRsvpStatus'),
        render: (row) => (
          <Badge tone={resolveRsvpTone(row.registration.rsvpStatus)} dot>
            {resolveRsvpLabel(row.registration.rsvpStatus)}
          </Badge>
        ),
      },
    ];
  }, [t, dateTimeFormatter]);

  if (loading) {
    return <SkeletonLoader variant="card" count={3} />;
  }

  if (errorMsg) {
    return (
      <ErrorState
        title={t('parentEvents.loadErrorTitle')}
        error={errorMsg}
        onRetry={() => void loadInitial()}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
        <ShieldCheck
          className="h-4 w-4 text-[var(--status-success)] shrink-0"
          aria-hidden="true"
        />
        <span>{t('parentEvents.readOnlyNotice', { studentName })}</span>
      </div>

      <section
        aria-label={t('parentEvents.kpiSectionAria')}
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
      >
        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentEvents.kpiTotalRegistrations')}
            </span>
            <Ticket className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {stats.total}
          </p>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentEvents.kpiUpcoming')}
            </span>
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {stats.upcoming}
          </p>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentEvents.kpiAttended')}
            </span>
            <CheckCircle2
              className="h-4 w-4 text-[var(--status-success)]"
              aria-hidden="true"
            />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {stats.attended}
          </p>
        </Card>
      </section>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('parentEvents.tableTitle')}
            </h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('parentEvents.tableSubtitle')}
            </p>
          </div>
          <Select
            aria-label={t('parentEvents.filterStatusAria')}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'all', label: t('parentEvents.filterAllStatuses') },
              {
                value: EVENT_RSVP_STATUSES.REGISTERED,
                label: t('parentEvents.statusRegistered'),
              },
              {
                value: EVENT_RSVP_STATUSES.CHECKED_IN,
                label: t('parentEvents.statusCheckedIn'),
              },
              {
                value: EVENT_RSVP_STATUSES.ATTENDED,
                label: t('parentEvents.statusAttended'),
              },
              {
                value: EVENT_RSVP_STATUSES.CANCELLED,
                label: t('parentEvents.statusCancelled'),
              },
            ]}
          />
        </div>

        {filteredItems.length === 0 ? (
          <EmptyState
            icon={<Ticket className="h-8 w-8" />}
            title={t('parentEvents.emptyTitle')}
            description={t('parentEvents.emptyDesc')}
          />
        ) : (
          <>
            <DataTable
              columns={columns}
              data={filteredItems}
              getRowKey={(row) => row.registration.id}
              ariaLabel={t('parentEvents.tableAria')}
            />
            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isSubmitting={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {t('common.loadMore')}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
