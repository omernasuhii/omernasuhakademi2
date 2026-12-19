// FILE: src/components/schedule/AppointmentBookingModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button, Input, Modal, Textarea, toast } from '@/components/ui';
import {
  appointmentsService,
  DEFAULT_COACHING_SERVICE_ID,
  type AvailableSlotsResponse,
  type BookableProviderOption,
} from '@/lib/services/appointments.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CONTEXT_TYPES, PROVIDER_ROLES, type ContextType } from '@/lib/types/constants';
import type { AppointmentDoc, ServiceDoc } from '@/lib/types/domains/engagement';
import { toIsoDateKey } from '@/lib/utils/date';
import type { ComputedTimeSlot } from '@/lib/utils/schedule-slots';
import {
  AppointmentPartyFields,
  type CoachStudentBookingOption,
} from './AppointmentPartyFields';
import { SlotPickerSection } from './SlotPickerSection';

export type { CoachStudentBookingOption };

export interface AppointmentBookingModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'student' | 'coach';
  actorUid: string;
  bookableProviders?: readonly BookableProviderOption[];
  coachServices?: readonly ServiceDoc[];
  coachStudents?: readonly CoachStudentBookingOption[];
  lockedStudentId?: string;
  onCreated: (appointment: AppointmentDoc) => void | Promise<void>;
}

export function AppointmentBookingModal({
  open,
  onClose,
  mode,
  actorUid,
  bookableProviders = [],
  coachServices = [],
  coachStudents = [],
  lockedStudentId,
  onCreated,
}: AppointmentBookingModalProps) {
  const { t } = useI18nStore();

  const [selectedProviderId, setSelectedProviderId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState(
    DEFAULT_COACHING_SERVICE_ID
  );
  const [appointmentDate, setAppointmentDate] = useState(() => toIsoDateKey());
  const [selectedSlot, setSelectedSlot] = useState<ComputedTimeSlot | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [meetingUrl, setMeetingUrl] = useState('');
  const [roomId, setRoomId] = useState('');
  const [notes, setNotes] = useState('');

  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsData, setSlotsData] = useState<AvailableSlotsResponse | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedProvider = useMemo(
    () =>
      bookableProviders.find((p) => p.providerId === selectedProviderId) ??
      bookableProviders[0] ??
      null,
    [bookableProviders, selectedProviderId]
  );

  const selectedCoachStudent = useMemo(
    () =>
      coachStudents.find(
        (s) => s.studentId === (lockedStudentId || selectedStudentId)
      ) ??
      coachStudents[0] ??
      null,
    [coachStudents, lockedStudentId, selectedStudentId]
  );

  const activeServices = useMemo(() => {
    const raw =
      mode === 'student' ? selectedProvider?.services ?? [] : coachServices;
    return raw.filter((s) => s.isActive);
  }, [mode, selectedProvider, coachServices]);

  const activeService = useMemo(
    () => activeServices.find((s) => s.id === selectedServiceId) ?? null,
    [activeServices, selectedServiceId]
  );

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setSelectedSlot(null);
    if (mode === 'student') {
      const firstProvider = bookableProviders[0];
      setSelectedProviderId((prev) =>
        bookableProviders.some((p) => p.providerId === prev)
          ? prev
          : firstProvider?.providerId ?? ''
      );
      const firstSvc = firstProvider?.services.find((s) => s.isActive);
      setSelectedServiceId(firstSvc?.id ?? DEFAULT_COACHING_SERVICE_ID);
    } else {
      const targetId = lockedStudentId || coachStudents[0]?.studentId || '';
      setSelectedStudentId(targetId);
      const firstSvc = coachServices.find((s) => s.isActive);
      setSelectedServiceId(firstSvc?.id ?? DEFAULT_COACHING_SERVICE_ID);
    }
  }, [open, mode, bookableProviders, coachStudents, coachServices, lockedStudentId]);

  const targetProviderId =
    mode === 'student' ? selectedProvider?.providerId ?? '' : actorUid;
  const targetContextType: ContextType =
    mode === 'student'
      ? selectedProvider?.contextType ?? CONTEXT_TYPES.INDEPENDENT
      : selectedCoachStudent?.link.contextType ?? CONTEXT_TYPES.INDEPENDENT;
  const targetOrgId =
    mode === 'student'
      ? selectedProvider?.orgId ?? null
      : selectedCoachStudent?.link.orgId ?? null;

  useEffect(() => {
    if (!open || !targetProviderId || !appointmentDate) {
      return;
    }
    let cancelled = false;
    setSlotsLoading(true);
    setSelectedSlot(null);

    void appointmentsService
      .getAvailableSlotsForBooking({
        providerId: targetProviderId,
        serviceId: selectedServiceId,
        date: appointmentDate,
        contextType: targetContextType,
        orgId: targetOrgId,
      })
      .then((res) => {
        if (!cancelled) {
          setSlotsData(res);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSlotsData(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSlotsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    targetProviderId,
    selectedServiceId,
    appointmentDate,
    targetContextType,
    targetOrgId,
  ]);

  const handleSubmit = async (): Promise<void> => {
    if (!selectedSlot) {
      setSubmitError(t('appointments.selectSlotRequired'));
      return;
    }
    const resolvedStudentId =
      mode === 'student'
        ? actorUid
        : lockedStudentId || selectedCoachStudent?.studentId || '';
    const resolvedProviderId =
      mode === 'student' ? selectedProvider?.providerId ?? '' : actorUid;
    const resolvedLink =
      mode === 'student' ? selectedProvider?.link : selectedCoachStudent?.link;

    if (!resolvedStudentId || !resolvedProviderId) {
      setSubmitError(t('appointments.missingPartyError'));
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const created =
        await appointmentsService.createAppointmentWithConflictCheck({
          orgId: resolvedLink?.orgId ?? null,
          contextType: resolvedLink?.contextType ?? CONTEXT_TYPES.INDEPENDENT,
          linkId: resolvedLink?.id ?? null,
          serviceId: selectedServiceId || DEFAULT_COACHING_SERVICE_ID,
          studentId: resolvedStudentId,
          providerId: resolvedProviderId,
          providerRole:
            resolvedLink?.providerRole ?? PROVIDER_ROLES.COACH,
          requesterId: actorUid,
          appointmentDate,
          startTime: selectedSlot.startTime,
          endTime: selectedSlot.endTime,
          bufferMinutes: activeService?.bufferMinutes,
          isOnline,
          meetingUrl: isOnline ? meetingUrl.trim() || null : null,
          roomId: !isOnline ? roomId.trim() || null : null,
          sessionNotes: notes.trim() || null,
          initialStatus: mode === 'coach' ? 'confirmed' : 'pending',
          paymentStatus: 'included_in_28d',
        });

      toast.success(
        mode === 'coach'
          ? t('appointments.createdByCoachToast')
          : t('appointments.requestedByStudentToast')
      );
      setNotes('');
      setMeetingUrl('');
      setRoomId('');
      await onCreated(created);
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('appointments.createError');
      setSubmitError(msg);
      toast.error(msg);
      // Çakışma varsa slot listesini tazele
      if (targetProviderId && appointmentDate) {
        const refreshed = await appointmentsService
          .getAvailableSlotsForBooking({
            providerId: targetProviderId,
            serviceId: selectedServiceId,
            date: appointmentDate,
            contextType: targetContextType,
            orgId: targetOrgId,
          })
          .catch(() => null);
        if (refreshed) {
          setSlotsData(refreshed);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      size="lg"
      title={
        mode === 'coach'
          ? t('appointments.modalCreateTitleCoach')
          : t('appointments.modalCreateTitleStudent')
      }
      description={t('appointments.modalCreateDesc')}
      footer={
        <>
          <Button
            variant="outline"
            disabled={isSubmitting}
            onClick={onClose}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            disabled={!selectedSlot}
            onClick={() => void handleSubmit()}
          >
            {mode === 'coach'
              ? t('appointments.confirmCreateCta')
              : t('appointments.submitRequestCta')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {submitError && (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)]/35 px-3.5 py-2.5 flex items-start gap-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)]"
          >
            <AlertCircle className="h-4 w-4 text-[var(--status-danger)] shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
        )}

        <AppointmentPartyFields
          mode={mode}
          bookableProviders={bookableProviders}
          selectedProvider={selectedProvider}
          onSelectProvider={(providerId) => {
            setSelectedProviderId(providerId);
            const nextProv = bookableProviders.find(
              (p) => p.providerId === providerId
            );
            const firstSvc = nextProv?.services.find((s) => s.isActive);
            setSelectedServiceId(firstSvc?.id ?? DEFAULT_COACHING_SERVICE_ID);
          }}
          coachStudents={coachStudents}
          selectedCoachStudent={selectedCoachStudent}
          lockedStudentId={lockedStudentId}
          onSelectStudent={setSelectedStudentId}
          activeServices={activeServices}
          selectedServiceId={selectedServiceId}
          onSelectService={setSelectedServiceId}
          appointmentDate={appointmentDate}
          onChangeDate={setAppointmentDate}
          isOnline={isOnline}
          onChangeOnline={setIsOnline}
        />

        <SlotPickerSection
          slotsLoading={slotsLoading}
          slotsData={slotsData}
          selectedSlot={selectedSlot}
          onSelectSlot={setSelectedSlot}
        />

        {mode === 'coach' && isOnline && (
          <Input
            label={t('appointments.meetingUrlLabel')}
            placeholder="https://meet.google.com/..."
            value={meetingUrl}
            onChange={(e) => setMeetingUrl(e.target.value)}
          />
        )}

        {mode === 'coach' && !isOnline && (
          <Input
            label={t('appointments.roomIdLabel')}
            placeholder={t('appointments.roomIdPlaceholder')}
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
          />
        )}

        <Textarea
          label={
            mode === 'coach'
              ? t('appointments.sessionNotesLabel')
              : t('appointments.requestNoteLabel')
          }
          rows={2}
          maxLength={1000}
          placeholder={t('appointments.notePlaceholder')}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
    </Modal>
  );
}
