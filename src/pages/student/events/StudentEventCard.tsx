// FILE: src/pages/student/events/StudentEventCard.tsx
import { Calendar, Globe, MapPin, Ticket, Users } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AcademyEventDoc,
  EventRegistrationDoc,
} from '@/lib/types/domains/engagement';
import { formatDateTimeTr } from '@/lib/utils/date';

export interface StudentEventCardProps {
  event: AcademyEventDoc;
  existingRegistration: EventRegistrationDoc | null;
  isRegistering: boolean;
  canRegister: boolean;
  onRegister: (event: AcademyEventDoc) => void | Promise<void>;
  onViewTicket: (event: AcademyEventDoc, registration: EventRegistrationDoc) => void;
}

export function StudentEventCard({
  event,
  existingRegistration,
  isRegistering,
  canRegister,
  onRegister,
  onViewTicket,
}: StudentEventCardProps) {
  const { t } = useI18nStore();

  const isFull =
    event.capacity !== null &&
    event.capacity !== undefined &&
    (event.registeredCount ?? 0) >= event.capacity;
  const startsText =
    typeof event.startsAt?.toDate === 'function'
      ? formatDateTimeTr(event.startsAt.toDate())
      : '';

  return (
    <Card className="flex flex-col justify-between gap-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Badge tone="accent" size="sm">
            {t(`events.category_${event.category}`)}
          </Badge>
          <Badge tone={event.ticketPrice > 0 ? 'warning' : 'success'} size="sm">
            {event.ticketPrice > 0 ? `${event.ticketPrice} TRY` : t('events.freeBadge')}
          </Badge>
        </div>

        <div className="space-y-1">
          <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] line-clamp-2">
            {event.title}
          </h2>
          {event.description && (
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2">
              {event.description}
            </p>
          )}
        </div>

        <div className="space-y-1.5 text-[length:var(--text-xs)] text-[var(--text-muted)]">
          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
            <span>{startsText}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {event.isOnline ? (
              <Globe className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
            ) : (
              <MapPin className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
            )}
            <span className="truncate">
              {event.isOnline
                ? t('events.onlineEventBadge')
                : [event.city, event.locationText].filter(Boolean).join(' · ') ||
                  t('events.inPersonEventBadge')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
            <span className="font-mono tabular-nums">
              {event.capacity
                ? `${event.registeredCount ?? 0} / ${event.capacity}`
                : `${event.registeredCount ?? 0} ${t('events.registeredUnit')}`}
            </span>
          </div>
        </div>
      </div>

      <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
        {event.ticketPrice > 0 && Boolean(event.orgId) && !existingRegistration && (
          <p className="text-[11px] text-[var(--text-muted)]">
            {t('events.payAtVenueHint')}
          </p>
        )}
        <div className="flex justify-end">
          {existingRegistration ? (
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              leftIcon={<Ticket className="h-4 w-4" />}
              onClick={() => onViewTicket(event, existingRegistration)}
            >
              {t('events.viewTicketCta')}
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              fullWidth
              disabled={isFull || !canRegister}
              isSubmitting={isRegistering}
              onClick={() => void onRegister(event)}
            >
              {isFull
                ? t('events.capacityFullCta')
                : event.ticketPrice > 0 && Boolean(event.orgId)
                  ? t('events.registerPayAtVenueCta')
                  : event.ticketPrice > 0
                    ? t('events.buyTicketOrRegisterCta')
                    : t('events.registerCta')}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
