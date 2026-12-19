// FILE: src/components/schedule/EventTicketModal.tsx
import { useState } from 'react';
import {
  Calendar,
  Copy,
  ExternalLink,
  MapPin,
  QrCode,
  Ticket,
} from 'lucide-react';
import { Badge, Button, ConfirmModal, Modal, toast } from '@/components/ui';
import { eventsService } from '@/lib/services/events.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { EVENT_RSVP_STATUSES } from '@/lib/types/constants';
import type {
  AcademyEventDoc,
  EventRegistrationDoc,
} from '@/lib/types/domains/engagement';
import { formatDateTimeTr } from '@/lib/utils/date';

export interface EventTicketModalProps {
  open: boolean;
  onClose: () => void;
  event: AcademyEventDoc | null;
  registration: EventRegistrationDoc | null;
  userId: string;
  onCancelled: () => void | Promise<void>;
}

export function EventTicketModal({
  open,
  onClose,
  event,
  registration,
  userId,
  onCancelled,
}: EventTicketModalProps) {
  const { t } = useI18nStore();
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  if (!event || !registration) {
    return null;
  }

  const startsText =
    typeof event.startsAt?.toDate === 'function'
      ? formatDateTimeTr(event.startsAt.toDate())
      : '';
  const ticketCode = registration.ticketCode ?? 'EVT-PENDING';

  const handleCopyCode = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(ticketCode);
      toast.success(t('events.ticketCopiedToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleCancelRegistration = async (): Promise<void> => {
    setIsCancelling(true);
    try {
      await eventsService.cancelEventRegistration({
        eventId: event.id,
        userId,
      });
      toast.success(t('events.cancelSuccessToast'));
      setConfirmCancelOpen(false);
      await onCancelled();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('events.cancelError')
      );
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="md"
        title={t('events.ticketModalTitle')}
        description={event.title}
        footer={
          <>
            {registration.rsvpStatus === EVENT_RSVP_STATUSES.REGISTERED && (
              <Button
                variant="danger"
                onClick={() => setConfirmCancelOpen(true)}
              >
                {t('events.cancelRegistrationCta')}
              </Button>
            )}
            <Button variant="primary" onClick={onClose}>
              {t('common.close')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-[var(--radius-xl)] border-2 border-dashed border-[var(--accent-primary)]/40 bg-[var(--bg-surface-elevated)] p-[var(--space-5)] text-center space-y-3">
            <div className="inline-flex items-center justify-center h-12 w-12 rounded-[var(--radius-lg)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] mx-auto">
              <QrCode className="h-6 w-6" aria-hidden="true" />
            </div>

            <div className="space-y-1">
              <p className="text-[length:var(--text-xs)] uppercase tracking-wider text-[var(--text-muted)]">
                {t('events.turnstileTicketCodeLabel')}
              </p>
              <p className="text-[length:var(--text-2xl)] font-bold font-mono tracking-widest text-[var(--text-primary)] select-all">
                {ticketCode}
              </p>
            </div>

            <div className="flex items-center justify-center gap-2 flex-wrap">
              <Badge tone="success" dot>
                {t(`events.rsvp_${registration.rsvpStatus}`)}
              </Badge>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Copy className="h-3.5 w-3.5" />}
                onClick={() => void handleCopyCode()}
              >
                {t('events.copyTicketCta')}
              </Button>
            </div>
          </div>

          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
              <span>{startsText}</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
              <span>
                {event.isOnline
                  ? t('events.onlineEventBadge')
                  : [event.city, event.locationText].filter(Boolean).join(' · ') ||
                    t('events.inPersonEventBadge')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Ticket className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
              <span>
                {Number(registration.paidAmount) > 0
                  ? `${registration.paidAmount} TRY`
                  : t('events.freeBadge')}
              </span>
            </div>
            {event.isOnline && event.meetingUrl && (
              <div className="pt-1">
                <a
                  href={event.meetingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[var(--accent-primary)] font-medium underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t('events.joinOnlineEventCta')}</span>
                </a>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={confirmCancelOpen}
        onClose={() => setConfirmCancelOpen(false)}
        onConfirm={handleCancelRegistration}
        title={t('events.cancelConfirmTitle')}
        description={t('events.cancelConfirmDesc')}
        confirmLabel={t('events.cancelRegistrationCta')}
        tone="danger"
        isSubmitting={isCancelling}
      />
    </>
  );
}
