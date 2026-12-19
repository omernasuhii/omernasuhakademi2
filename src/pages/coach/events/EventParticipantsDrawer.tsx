// FILE: src/pages/coach/events/EventParticipantsDrawer.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  Drawer,
  Input,
  toast,
} from '@/components/ui';
import {
  eventsService,
  type EventParticipantItem,
} from '@/lib/services/events.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { EVENT_RSVP_STATUSES } from '@/lib/types/constants';
import type { AcademyEventDoc } from '@/lib/types/domains/engagement';

export interface EventParticipantsDrawerProps {
  open: boolean;
  onClose: () => void;
  event: AcademyEventDoc | null;
  coachId: string;
}

export function EventParticipantsDrawer({
  open,
  onClose,
  event,
  coachId,
}: EventParticipantsDrawerProps) {
  const { t } = useI18nStore();

  const [participants, setParticipants] = useState<EventParticipantItem[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [busyRegId, setBusyRegId] = useState<string | null>(null);

  const loadParticipants = useCallback(async () => {
    if (!open || !event || !coachId) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const page = await eventsService.listEventParticipantsPaginated({
        eventId: event.id,
        coachId,
        limit: 50,
      });
      setParticipants(page.items);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('events.loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [open, event, coachId, t]);

  useEffect(() => {
    if (open) {
      setSearchTerm('');
      void loadParticipants();
    }
  }, [open, loadParticipants]);

  const handleLoadMore = async (): Promise<void> => {
    if (!event || !coachId || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await eventsService.listEventParticipantsPaginated({
        eventId: event.id,
        coachId,
        limit: 50,
        cursor: lastCursor,
      });
      setParticipants((prev) => [...prev, ...next.items]);
      setLastCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleToggleAttended = async (item: EventParticipantItem): Promise<void> => {
    if (!event || busyRegId) return;
    const isAttended =
      item.registration.rsvpStatus === EVENT_RSVP_STATUSES.ATTENDED ||
      item.registration.rsvpStatus === EVENT_RSVP_STATUSES.CHECKED_IN;
    const nextStatus = isAttended
      ? EVENT_RSVP_STATUSES.REGISTERED
      : EVENT_RSVP_STATUSES.ATTENDED;

    setBusyRegId(item.registration.id);
    try {
      await eventsService.markRegistrationAttended({
        eventId: event.id,
        targetUserId: item.registration.userId,
        nextRsvpStatus: nextStatus,
        actorUid: coachId,
      });
      toast.success(t('events.attendanceUpdatedToast'));
      await loadParticipants();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('events.saveError'));
    } finally {
      setBusyRegId(null);
    }
  };

  const visibleList = useMemo(() => {
    const q = searchTerm.trim().toLocaleLowerCase('tr');
    if (!q) return participants;
    return participants.filter(
      (item) =>
        item.participantLabel.toLocaleLowerCase('tr').includes(q) ||
        (item.registration.ticketCode ?? '').toLocaleLowerCase('tr').includes(q)
    );
  }, [participants, searchTerm]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('events.participantsDrawerTitle')}
      description={event?.title}
      widthClassName="max-w-xl"
    >
      <div className="space-y-4">
        <Input
          label={t('events.searchParticipantsLabel')}
          placeholder={t('events.searchParticipantsPlaceholder')}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />

        <DataStateBoundary
          loading={isLoading}
          error={errorMsg}
          isEmpty={visibleList.length === 0}
          emptyTitle={t('events.emptyParticipantsTitle')}
          emptyDescription={t('events.emptyParticipantsDesc')}
          onRetry={() => void loadParticipants()}
        >
          <div className="space-y-2.5">
            {visibleList.map((item) => {
              const rsvp = item.registration.rsvpStatus;
              const isAttended =
                rsvp === EVENT_RSVP_STATUSES.ATTENDED ||
                rsvp === EVENT_RSVP_STATUSES.CHECKED_IN;
              const isCancelled = rsvp === EVENT_RSVP_STATUSES.CANCELLED;

              return (
                <div
                  key={item.registration.id}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                      {item.participantLabel}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[length:var(--text-xs)] text-[var(--accent-primary)]">
                        {item.registration.ticketCode ?? '—'}
                      </span>
                      <Badge
                        tone={
                          isAttended ? 'success' : isCancelled ? 'danger' : 'info'
                        }
                        size="sm"
                      >
                        {t(`events.rsvp_${rsvp}`)}
                      </Badge>
                    </div>
                  </div>

                  {!isCancelled && (
                    <Button
                      variant={isAttended ? 'outline' : 'primary'}
                      size="sm"
                      isSubmitting={busyRegId === item.registration.id}
                      leftIcon={
                        isAttended ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )
                      }
                      onClick={() => void handleToggleAttended(item)}
                    >
                      {isAttended
                        ? t('events.undoAttendanceCta')
                        : t('events.markAttendedCta')}
                    </Button>
                  )}
                </div>
              );
            })}

            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  isSubmitting={isLoadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {t('common.loadMore')}
                </Button>
              </div>
            )}
          </div>
        </DataStateBoundary>
      </div>
    </Drawer>
  );
}
