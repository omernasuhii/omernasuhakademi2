// FILE: src/pages/student/StudentEventsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Sparkles, Ticket } from 'lucide-react';
import { PaymentCheckoutModal } from '@/components/payments/PaymentCheckoutModal';
import { EventTicketModal } from '@/components/schedule';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  DataStateBoundary,
  Select,
  Switch,
  Tabs,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { eventsService } from '@/lib/services/events.service';
import { firestoreService } from '@/lib/services/firestore.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { EVENT_RSVP_STATUSES } from '@/lib/types/constants';
import type {
  AcademyEventDoc,
  EventRegistrationDoc,
} from '@/lib/types/domains/engagement';
import { formatDateTimeTr } from '@/lib/utils/date';
import { StudentEventCard } from './events/StudentEventCard';

const EVENT_CATEGORIES = ['all', 'seminar', 'camp', 'workshop', 'webinar'] as const;

export function StudentEventsPage(_props: PageComponentProps) {
  const { firebaseUser, profile } = useAuthStore();
  const { t } = useI18nStore();
  const userId = firebaseUser?.uid ?? '';

  const [events, setEvents] = useState<AcademyEventDoc[]>([]);
  const [extraEventMap, setExtraEventMap] = useState<Map<string, AcademyEventDoc>>(
    () => new Map()
  );
  const [registrations, setRegistrations] = useState<EventRegistrationDoc[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'discover' | 'my_tickets'>('discover');
  const [cityFilter, setCityFilter] = useState(() => profile?.city ?? '');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [registeringId, setRegisteringId] = useState<string | null>(null);
  const [checkoutEvent, setCheckoutEvent] = useState<AcademyEventDoc | null>(null);
  const [ticketModalData, setTicketModalData] = useState<{
    event: AcademyEventDoc;
    registration: EventRegistrationDoc;
  } | null>(null);

  const loadEvents = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [evPage, regs] = await Promise.all([
        eventsService.listPublishedEventsPaginated({
          city: onlyOnline ? null : cityFilter,
          category: categoryFilter,
          onlyOnline,
          limit: 30,
        }),
        userId ? eventsService.listUserEventRegistrations(userId) : Promise.resolve([]),
      ]);
      setEvents(evPage.items);
      setLastCursor(evPage.lastCursor);
      setHasMore(evPage.hasMore);
      setRegistrations(regs);

      const loadedMap = new Map(evPage.items.map((e) => [e.id, e]));
      const missingIds = regs
        .map((r) => r.eventId)
        .filter((id) => !loadedMap.has(id));
      if (missingIds.length > 0) {
        const fetched = await Promise.all(
          missingIds.slice(0, 20).map((id) =>
            firestoreService.getById('academy_events', id).catch(() => null)
          )
        );
        const nextExtra = new Map<string, AcademyEventDoc>();
        for (const ev of fetched) {
          if (ev) nextExtra.set(ev.id, ev);
        }
        setExtraEventMap(nextExtra);
      } else {
        setExtraEventMap(new Map());
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('events.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [cityFilter, categoryFilter, onlyOnline, userId, t]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const handleLoadMore = async (): Promise<void> => {
    if (!lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await eventsService.listPublishedEventsPaginated({
        city: onlyOnline ? null : cityFilter,
        category: categoryFilter,
        onlyOnline,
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

  const eventLookup = useMemo(() => {
    const map = new Map<string, AcademyEventDoc>(extraEventMap);
    for (const ev of events) {
      map.set(ev.id, ev);
    }
    return map;
  }, [events, extraEventMap]);

  const activeRegByEvent = useMemo(() => {
    const map = new Map<string, EventRegistrationDoc>();
    for (const r of registrations) {
      if (r.rsvpStatus !== EVENT_RSVP_STATUSES.CANCELLED) {
        map.set(r.eventId, r);
      }
    }
    return map;
  }, [registrations]);

  const activeTickets = useMemo(
    () =>
      registrations.filter(
        (r) =>
          r.rsvpStatus !== EVENT_RSVP_STATUSES.CANCELLED &&
          eventLookup.has(r.eventId)
      ),
    [registrations, eventLookup]
  );

  const handleRegister = async (event: AcademyEventDoc): Promise<void> => {
    if (!userId || registeringId) return;
    setRegisteringId(event.id);
    try {
      const reg = await eventsService.registerForAcademyEvent({
        eventId: event.id,
        userId,
      });
      toast.success(
        event.ticketPrice > 0
          ? t('events.registerPayAtVenueSuccessToast')
          : t('events.registerSuccessToast')
      );
      await loadEvents();
      setTicketModalData({ event, registration: reg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (
        event.ticketPrice > 0 &&
        !event.orgId &&
        (msg.includes('PAYMENT_REQUIRED_USE_CHECKOUT') ||
          code.includes('permission-denied') ||
          msg.toLowerCase().includes('permission'))
      ) {
        setCheckoutEvent(event);
      } else {
        toast.error(msg || t('events.registerError'));
      }
    } finally {
      setRegisteringId(null);
    }
  };

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <header className="space-y-1">
        <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2.5">
          <Sparkles
            className="h-6 w-6 text-[var(--accent-primary)] shrink-0"
            aria-hidden="true"
          />
          <span>{t('events.studentPageTitle')}</span>
        </h1>
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          {t('events.studentPageSubtitle')}
        </p>
      </header>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'discover',
            label: t('events.tabDiscover'),
            badgeCount: events.length,
          },
          {
            key: 'my_tickets',
            label: t('events.tabMyTickets'),
            badgeCount: activeTickets.length,
          },
        ]}
      />

      {activeTab === 'discover' && (
        <Card padding="sm">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <CitySelect
              filterMode
              label={t('events.filterCityLabel')}
              disabled={onlyOnline}
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
            />
            <Select
              label={t('events.filterCategoryLabel')}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              options={EVENT_CATEGORIES.map((cat) => ({
                value: cat,
                label: t(`events.category_${cat}`),
              }))}
            />
            <div className="pb-1">
              <Switch
                checked={onlyOnline}
                onChange={setOnlyOnline}
                label={t('events.filterOnlineOnlyLabel')}
              />
            </div>
          </div>
        </Card>
      )}

      <DataStateBoundary
        loading={isLoading}
        error={errorMsg}
        isEmpty={
          activeTab === 'discover' ? events.length === 0 : activeTickets.length === 0
        }
        emptyTitle={
          activeTab === 'discover'
            ? t('events.emptyDiscoverTitle')
            : t('events.emptyTicketsTitle')
        }
        emptyDescription={
          activeTab === 'discover'
            ? t('events.emptyDiscoverDesc')
            : t('events.emptyTicketsDesc')
        }
        emptyActionLabel={
          activeTab === 'my_tickets' ? t('events.tabDiscover') : undefined
        }
        onEmptyAction={
          activeTab === 'my_tickets'
            ? () => setActiveTab('discover')
            : undefined
        }
        onRetry={() => void loadEvents()}
      >
        {activeTab === 'discover' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[var(--space-4)]">
              {events.map((ev) => (
                <StudentEventCard
                  key={ev.id}
                  event={ev}
                  existingRegistration={activeRegByEvent.get(ev.id) ?? null}
                  isRegistering={registeringId === ev.id}
                  canRegister={Boolean(userId)}
                  onRegister={handleRegister}
                  onViewTicket={(eventDoc, registration) =>
                    setTicketModalData({ event: eventDoc, registration })
                  }
                />
              ))}
            </div>

            {hasMore && (
              <div className="flex justify-center">
                <Button
                  variant="outline"
                  isSubmitting={isLoadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {t('common.loadMore')}
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-[var(--space-4)]">
            {activeTickets.map((reg) => {
              const ev = eventLookup.get(reg.eventId);
              if (!ev) return null;
              return (
                <Card key={reg.id} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="success" size="sm" dot>
                      {t(`events.rsvp_${reg.rsvpStatus}`)}
                    </Badge>
                    <span className="font-mono text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)]">
                      {reg.ticketCode}
                    </span>
                  </div>
                  <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                    {ev.title}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {typeof ev.startsAt?.toDate === 'function'
                      ? formatDateTimeTr(ev.startsAt.toDate())
                      : ''}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    fullWidth
                    leftIcon={<Ticket className="h-4 w-4" />}
                    onClick={() => setTicketModalData({ event: ev, registration: reg })}
                  >
                    {t('events.viewTicketCta')}
                  </Button>
                </Card>
              );
            })}
          </div>
        )}
      </DataStateBoundary>

      <EventTicketModal
        open={Boolean(ticketModalData)}
        onClose={() => setTicketModalData(null)}
        event={ticketModalData?.event ?? null}
        registration={ticketModalData?.registration ?? null}
        userId={userId}
        onCancelled={loadEvents}
      />

      {checkoutEvent && (
        <PaymentCheckoutModal
          open={Boolean(checkoutEvent)}
          onClose={() => setCheckoutEvent(null)}
          paymentType="platform_event"
          referenceId={checkoutEvent.id}
          title={checkoutEvent.title}
          subtitle={
            typeof checkoutEvent.startsAt?.toDate === 'function'
              ? formatDateTimeTr(checkoutEvent.startsAt.toDate())
              : undefined
          }
          baseAmount={checkoutEvent.ticketPrice}
          allowCoupon
          orgId={null}
          onPaymentSuccess={async () => {
            const paidEv = checkoutEvent;
            setCheckoutEvent(null);
            await loadEvents();
            if (userId) {
              const regs = await eventsService
                .listUserEventRegistrations(userId)
                .catch(() => []);
              const newReg = regs.find(
                (r) =>
                  r.eventId === paidEv.id &&
                  r.rsvpStatus !== EVENT_RSVP_STATUSES.CANCELLED
              );
              if (newReg) {
                setTicketModalData({ event: paidEv, registration: newReg });
              }
            }
          }}
        />
      )}
    </div>
  );
}

export default StudentEventsPage;
