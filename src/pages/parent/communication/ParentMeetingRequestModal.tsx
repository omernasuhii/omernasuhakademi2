// FILE: src/pages/parent/communication/ParentMeetingRequestModal.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, MapPin, Video } from 'lucide-react';
import {
  Badge,
  Button,
  Input,
  Modal,
  Select,
  SkeletonLoader,
  Textarea,
} from '@/components/ui';
import type { AvailableSlotsResponse } from '@/lib/services/appointments.service';
import {
  DEFAULT_PARENT_MEETING_SERVICE_ID,
  parentCommunicationService,
  type ChildActiveCoachSummary,
} from '@/lib/services/parent-communication.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toastStore } from '@/lib/stores/toast.store';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import { toIsoDateKey } from '@/lib/utils/date';
import type { ComputedTimeSlot } from '@/lib/utils/schedule-slots';

export interface ParentMeetingRequestModalProps {
  open: boolean;
  onClose: () => void;
  familyLink: FamilyLinkDoc;
  coachSummary: ChildActiveCoachSummary;
  onCreated: () => Promise<void> | void;
}

export const ParentMeetingRequestModal: React.FC<
  ParentMeetingRequestModalProps
> = ({ open, onClose, familyLink, coachSummary, onCreated }) => {
  const { t } = useI18nStore();

  const todayIso = useMemo(() => toIsoDateKey(new Date()), []);

  const [serviceId, setServiceId] = useState<string>(
    coachSummary.defaultServiceId || DEFAULT_PARENT_MEETING_SERVICE_ID
  );
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [deliveryMode, setDeliveryMode] = useState<'online' | 'in_person'>(
    coachSummary.deliveryModes.includes('online') ? 'online' : 'in_person'
  );
  const [note, setNote] = useState<string>('');
  const [slotsData, setSlotsData] = useState<AvailableSlotsResponse | null>(
    null
  );
  const [loadingSlots, setLoadingSlots] = useState<boolean>(false);
  const [selectedSlot, setSelectedSlot] = useState<ComputedTimeSlot | null>(
    null
  );
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    setServiceId(
      coachSummary.defaultServiceId || DEFAULT_PARENT_MEETING_SERVICE_ID
    );
    setSelectedDate(todayIso);
    setSelectedSlot(null);
    setNote('');
  }, [open, coachSummary.defaultServiceId, todayIso]);

  const loadSlots = useCallback(async () => {
    if (!open || !selectedDate) return;
    setLoadingSlots(true);
    setSelectedSlot(null);
    try {
      const res = await parentCommunicationService.getParentMeetingAvailableSlots(
        familyLink,
        coachSummary.coachId,
        coachSummary.orgId,
        selectedDate,
        serviceId,
        coachSummary.contextType
      );
      setSlotsData(res);
    } catch (err) {
      toastStore.error(
        err instanceof Error
          ? err.message
          : t('parentCommunication.slotsLoadError')
      );
      setSlotsData(null);
    } finally {
      setLoadingSlots(false);
    }
  }, [
    open,
    selectedDate,
    familyLink,
    coachSummary.coachId,
    coachSummary.orgId,
    coachSummary.contextType,
    serviceId,
    t,
  ]);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  const serviceOptions = useMemo(() => {
    if (coachSummary.services.length > 0) {
      return coachSummary.services.map((svc) => ({
        value: svc.id,
        label: `${svc.title} (${svc.durationMinutes} dk)`,
      }));
    }
    return [
      {
        value: DEFAULT_PARENT_MEETING_SERVICE_ID,
        label: t('parentCommunication.defaultMeetingServiceLabel'),
      },
    ];
  }, [coachSummary.services, t]);

  const handleSubmit = async (): Promise<void> => {
    if (!selectedSlot || submitting) return;
    setSubmitting(true);
    try {
      await parentCommunicationService.requestParentMeetingAppointment(
        familyLink,
        {
          coachId: coachSummary.coachId,
          linkId: coachSummary.linkId,
          contextType: coachSummary.contextType,
          orgIdOrNull: coachSummary.orgId,
          serviceId,
          appointmentDate: selectedDate,
          startTime: selectedSlot.startTime,
          endTime: selectedSlot.endTime,
          isOnline: deliveryMode === 'online',
          note,
        }
      );
      toastStore.success(t('parentCommunication.meetingRequestSuccess'));
      await onCreated();
      onClose();
    } catch (err) {
      toastStore.error(
        err instanceof Error
          ? err.message
          : t('parentCommunication.meetingRequestError')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      size="lg"
      closeOnBackdrop={!submitting}
      title={t('parentCommunication.requestModalTitle')}
      description={t('parentCommunication.requestModalDesc', {
        coachName: coachSummary.fullName,
      })}
      footer={
        <>
          <Button
            variant="outline"
            disabled={submitting}
            onClick={onClose}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={submitting}
            disabled={!selectedSlot || submitting}
            onClick={() => void handleSubmit()}
          >
            {t('parentCommunication.submitRequestCta')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t('parentCommunication.serviceLabel')}
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            options={serviceOptions}
          />
          <Input
            label={t('parentCommunication.dateLabel')}
            type="date"
            min={todayIso}
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <span className="block text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
            {t('parentCommunication.deliveryModeLabel')}
          </span>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setDeliveryMode('online')}
              className={`rounded-[var(--radius-md)] border px-3 py-2.5 text-[length:var(--text-sm)] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                deliveryMode === 'online'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <Video className="h-4 w-4" aria-hidden="true" />
              <span>{t('parentCommunication.modeOnline')}</span>
            </button>
            <button
              type="button"
              onClick={() => setDeliveryMode('in_person')}
              className={`rounded-[var(--radius-md)] border px-3 py-2.5 text-[length:var(--text-sm)] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                deliveryMode === 'in_person'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              <span>{t('parentCommunication.modeInPerson')}</span>
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {t('parentCommunication.availableSlotsLabel')}
            </span>
            {slotsData && (
              <Badge tone="neutral">
                {t('parentCommunication.slotDurationBadge', {
                  minutes: String(slotsData.durationMinutes),
                })}
              </Badge>
            )}
          </div>

          {loadingSlots ? (
            <SkeletonLoader variant="card" count={2} />
          ) : slotsData?.isBlockedDate ? (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-[length:var(--text-sm)] text-[var(--text-secondary)] flex items-center gap-2">
              <Calendar className="h-4 w-4 shrink-0 text-[var(--status-warning)]" />
              <span>{t('parentCommunication.blockedDateNotice')}</span>
            </div>
          ) : !slotsData || slotsData.slots.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-[length:var(--text-sm)] text-[var(--text-muted)]">
              {t('parentCommunication.noSlotsForDateNotice')}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
              {slotsData.slots.map((slot) => {
                const isSelected =
                  selectedSlot?.startTime === slot.startTime &&
                  selectedSlot?.endTime === slot.endTime;
                return (
                  <button
                    key={`${slot.startTime}-${slot.endTime}`}
                    type="button"
                    disabled={!slot.isAvailable}
                    onClick={() => setSelectedSlot(slot)}
                    className={`rounded-[var(--radius-sm)] border px-2.5 py-2 text-[length:var(--text-xs)] font-mono tabular-nums font-medium transition-colors ${
                      !slot.isAvailable
                        ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-hover)] text-[var(--text-muted)] line-through opacity-55 cursor-not-allowed'
                        : isSelected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] cursor-pointer'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] cursor-pointer'
                    }`}
                  >
                    {slot.startTime} – {slot.endTime}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <Textarea
          label={t('parentCommunication.requestNoteLabel')}
          placeholder={t('parentCommunication.requestNotePlaceholder')}
          value={note}
          maxLength={400}
          rows={2}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
    </Modal>
  );
};
