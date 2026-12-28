// FILE: src/pages/student/appointments/StudentBookOrRescheduleModal.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  Clock,
  GraduationCap,
  Info,
  MapPin,
  Video,
} from 'lucide-react';
import {
  Button,
  FormField,
  Input,
  Modal,
  Textarea,
  toast,
} from '@/components/ui';
import {
  callBookStudentAppointment,
  callGetDynamicProviderSlotsForStudent,
  callRescheduleStudentAppointment,
  type DynamicProviderSlotItem,
  type GetDynamicProviderSlotsResult,
  type StudentAppointmentDeliveryMode,
} from '@/lib/services/functions-client.service';
import type {
  StudentBookableProvider,
  StudentBookableServiceOption,
} from '@/lib/services/student-appointments.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import {
  buildIstanbulTimestampMs,
  formatIstanbulPartsFromMs,
} from '@/lib/utils/appointment-slots-engine';

export interface StudentBookOrRescheduleModalProps {
  open: boolean;
  onClose: () => void;
  providers: readonly StudentBookableProvider[];
  rescheduleTarget?: AppointmentDoc | null;
  onSuccess: () => void;
  onNavigate?: (routePath: string) => void;
}

function getTodayIstanbulIso(): string {
  return formatIstanbulPartsFromMs(Date.now()).isoDate;
}

function getUnavailableLabelKey(
  reason: DynamicProviderSlotItem['unavailableReason']
): string {
  switch (reason) {
    case 'blocked_date':
      return 'studentAppointments.slotReasonBlocked';
    case 'student_busy':
      return 'studentAppointments.slotReasonStudentBusy';
    case 'past':
      return 'studentAppointments.slotReasonPast';
    case 'provider_busy':
    default:
      return 'studentAppointments.slotReasonProviderBusy';
  }
}

export function StudentBookOrRescheduleModal({
  open,
  onClose,
  providers,
  rescheduleTarget = null,
  onSuccess,
  onNavigate,
}: StudentBookOrRescheduleModalProps) {
  const { t, formatCurrency } = useI18nStore();
  const isReschedule = Boolean(rescheduleTarget);

  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [deliveryMode, setDeliveryMode] =
    useState<StudentAppointmentDeliveryMode>('online');
  const [isoDate, setIsoDate] = useState<string>(() => getTodayIstanbulIso());
  const [selectedSlotMs, setSelectedSlotMs] = useState<number | null>(null);
  const [flexibleTime, setFlexibleTime] = useState<string>('15:00');
  const [studentNote, setStudentNote] = useState<string>('');

  const [slotsData, setSlotsData] =
    useState<GetDynamicProviderSlotsResult | null>(null);
  const [loadingSlots, setLoadingSlots] = useState<boolean>(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const bookableProviders = useMemo(
    () => providers.filter((p) => !p.requiresSubscriptionForBooking),
    [providers]
  );

  // Modal açıldığında başlangıç durumunu kur
  useEffect(() => {
    if (!open) return;
    setSlotsError(null);
    setSelectedSlotMs(null);

    if (rescheduleTarget) {
      setSelectedProviderId(rescheduleTarget.providerId);
      setSelectedServiceId(rescheduleTarget.serviceId);
      setDeliveryMode(
        rescheduleTarget.deliveryMode === 'in_person' ||
          rescheduleTarget.isOnline === false
          ? 'in_person'
          : 'online'
      );
      setIsoDate(
        rescheduleTarget.appointmentDate >= getTodayIstanbulIso()
          ? rescheduleTarget.appointmentDate
          : getTodayIstanbulIso()
      );
      setFlexibleTime(rescheduleTarget.startTime || '15:00');
      setStudentNote(rescheduleTarget.studentNote ?? '');
      return;
    }

    const firstEligible = bookableProviders[0] ?? providers[0] ?? null;
    setSelectedProviderId(firstEligible?.providerId ?? '');
    setSelectedServiceId(firstEligible?.services[0]?.id ?? '');
    const firstSvc = firstEligible?.services[0];
    setDeliveryMode(
      firstSvc?.deliveryMode === 'in_person' ? 'in_person' : 'online'
    );
    setIsoDate(getTodayIstanbulIso());
    setFlexibleTime('15:00');
    setStudentNote('');
  }, [open, rescheduleTarget, providers, bookableProviders]);

  const activeProvider = useMemo(
    () =>
      providers.find((p) => p.providerId === selectedProviderId) ??
      (isReschedule ? null : providers[0] ?? null),
    [providers, selectedProviderId, isReschedule]
  );

  const activeService: StudentBookableServiceOption | null = useMemo(() => {
    if (!activeProvider) return null;
    return (
      activeProvider.services.find((s) => s.id === selectedServiceId) ??
      activeProvider.services[0] ??
      null
    );
  }, [activeProvider, selectedServiceId]);

  useEffect(() => {
    if (!activeProvider || isReschedule) return;
    if (
      !activeProvider.services.some((s) => s.id === selectedServiceId) &&
      activeProvider.services[0]
    ) {
      setSelectedServiceId(activeProvider.services[0].id);
    }
  }, [activeProvider, selectedServiceId, isReschedule]);

  useEffect(() => {
    if (!activeService) return;
    if (activeService.deliveryMode === 'online') {
      setDeliveryMode('online');
    } else if (activeService.deliveryMode === 'in_person') {
      setDeliveryMode('in_person');
    }
  }, [activeService]);

  const loadDynamicSlots = useCallback(async () => {
    if (!open || !isoDate) return;
    const targetProviderId =
      rescheduleTarget?.providerId || activeProvider?.providerId || '';
    const targetRole =
      rescheduleTarget?.providerRole === 'private_tutor'
        ? 'private_tutor'
        : activeProvider?.providerRole ?? 'coach';
    const targetServiceId =
      rescheduleTarget?.serviceId || activeService?.id || null;

    if (!targetProviderId) return;
    if (!isReschedule && activeProvider?.requiresSubscriptionForBooking) {
      setSlotsData(null);
      return;
    }

    setLoadingSlots(true);
    setSlotsError(null);
    setSelectedSlotMs(null);
    try {
      const res = await callGetDynamicProviderSlotsForStudent({
        providerId: targetProviderId,
        providerRole: targetRole,
        serviceId: targetServiceId,
        isoDate,
        excludeAppointmentId: rescheduleTarget?.id ?? null,
      });
      setSlotsData(res);
    } catch (err) {
      setSlotsError(
        err instanceof Error
          ? err.message
          : t('studentAppointments.slotsLoadError')
      );
      setSlotsData(null);
    } finally {
      setLoadingSlots(false);
    }
  }, [open, isoDate, rescheduleTarget, activeProvider, activeService, isReschedule, t]);

  useEffect(() => {
    void loadDynamicSlots();
  }, [loadDynamicSlots]);

  const effectiveSchedulingMode =
    slotsData?.schedulingMode ?? activeProvider?.schedulingMode ?? 'flexible';

  const resolvedStartsAtMs = useMemo(() => {
    if (effectiveSchedulingMode === 'slotted') {
      return selectedSlotMs;
    }
    const ms = buildIstanbulTimestampMs(isoDate, flexibleTime);
    return Number.isFinite(ms) ? ms : null;
  }, [effectiveSchedulingMode, selectedSlotMs, isoDate, flexibleTime]);

  const flexibleConflictWarning = useMemo(() => {
    if (effectiveSchedulingMode !== 'flexible' || !slotsData || !flexibleTime) {
      return null;
    }
    const duration =
      slotsData.serviceSummary.durationMinutes ||
      activeService?.durationMinutes ||
      45;
    const buffer =
      slotsData.serviceSummary.bufferMinutes ||
      activeService?.bufferMinutes ||
      0;
    const startMs = buildIstanbulTimestampMs(isoDate, flexibleTime);
    if (!Number.isFinite(startMs)) return null;
    const endMs = startMs + duration * 60_000;

    for (const r of slotsData.providerBusyRanges) {
      const bStart = buildIstanbulTimestampMs(isoDate, r.startTime);
      const bEnd = buildIstanbulTimestampMs(isoDate, r.endTime);
      if (
        Number.isFinite(bStart) &&
        Number.isFinite(bEnd) &&
        startMs < bEnd + buffer * 60_000 &&
        endMs + buffer * 60_000 > bStart
      ) {
        return t('studentAppointments.flexibleProviderConflictHint', {
          range: `${r.startTime}–${r.endTime}`,
        });
      }
    }
    for (const r of slotsData.studentBusyRanges) {
      const bStart = buildIstanbulTimestampMs(isoDate, r.startTime);
      const bEnd = buildIstanbulTimestampMs(isoDate, r.endTime);
      if (
        Number.isFinite(bStart) &&
        Number.isFinite(bEnd) &&
        startMs < bEnd &&
        endMs > bStart
      ) {
        return t('studentAppointments.flexibleStudentConflictHint', {
          range: `${r.startTime}–${r.endTime}`,
        });
      }
    }
    return null;
  }, [effectiveSchedulingMode, slotsData, flexibleTime, isoDate, activeService, t]);

  const handleSubmit = async () => {
    if (!resolvedStartsAtMs || isSubmitting) return;
    if (resolvedStartsAtMs <= Date.now() + 5 * 60_000) {
      toast.warning(t('studentAppointments.pastTimeError'));
      return;
    }

    setIsSubmitting(true);
    try {
      if (rescheduleTarget) {
        await callRescheduleStudentAppointment({
          appointmentId: rescheduleTarget.id,
          newStartsAtMs: resolvedStartsAtMs,
          deliveryMode,
          studentNote: studentNote.trim() || null,
        });
        toast.success(t('studentAppointments.rescheduleSuccessToast'));
      } else {
        if (!activeProvider) return;
        const result = await callBookStudentAppointment({
          providerId: activeProvider.providerId,
          providerRole: activeProvider.providerRole,
          serviceId: activeService?.id ?? null,
          startsAtMs: resolvedStartsAtMs,
          deliveryMode,
          studentNote: studentNote.trim() || null,
        });
        toast.success(
          result.status === 'confirmed'
            ? t('studentAppointments.bookInstantConfirmedToast')
            : t('studentAppointments.bookRequestedToast')
        );
      }
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentAppointments.submitErrorFallback')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const showProviderStep = !isReschedule && providers.length > 1;
  const showServiceStep =
    !isReschedule && activeProvider && activeProvider.services.length > 1;
  const isSubscriptionLocked =
    !isReschedule && Boolean(activeProvider?.requiresSubscriptionForBooking);
  const canSubmit =
    !isSubmitting &&
    !isSubscriptionLocked &&
    !slotsData?.isBlockedDate &&
    Boolean(resolvedStartsAtMs) &&
    !flexibleConflictWarning;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      size="lg"
      title={
        isReschedule
          ? t('studentAppointments.modalRescheduleTitle')
          : t('studentAppointments.modalBookTitle')
      }
      description={
        isReschedule
          ? t('studentAppointments.modalRescheduleDesc')
          : t('studentAppointments.modalBookDesc')
      }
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
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
          >
            {isReschedule
              ? t('studentAppointments.confirmRescheduleCta')
              : t('studentAppointments.confirmBookCta')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Adım 1 — Eğitmen Seçimi (Yalnızca birden fazla eğitmen varsa gösterilir) */}
        {showProviderStep && (
          <div className="space-y-2">
            <label className="block text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('studentAppointments.stepSelectProvider')}
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {providers.map((prov) => {
                const selected = prov.providerId === activeProvider?.providerId;
                const Icon =
                  prov.providerRole === 'private_tutor'
                    ? BookOpen
                    : GraduationCap;
                return (
                  <button
                    key={`${prov.providerRole}_${prov.providerId}`}
                    type="button"
                    onClick={() => {
                      setSelectedProviderId(prov.providerId);
                      setSelectedServiceId(prov.services[0]?.id ?? '');
                    }}
                    className={`flex items-start gap-3 rounded-[var(--radius-md)] border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="h-9 w-9 shrink-0 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--accent-primary)]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                        {prov.providerName}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                        {prov.providerRole === 'private_tutor'
                          ? prov.branchLabel
                            ? t('studentAppointments.roleTutorWithBranch', {
                                branch: prov.branchLabel,
                              })
                            : t('studentAppointments.rolePrivateTutor')
                          : t('studentAppointments.roleAcademicCoach')}
                      </p>
                      {prov.requiresSubscriptionForBooking && (
                        <p className="mt-1 text-[length:var(--text-xs)] text-[var(--status-warning)]">
                          {t('studentAppointments.subscriptionNeededShort')}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Tek eğitmen veya tarih değişikliğinde kompakt eğitmen özet bandı */}
        {!showProviderStep && (activeProvider || rescheduleTarget) && (
          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                {activeProvider?.providerName ??
                  rescheduleTarget?.providerName ??
                  t('studentAppointments.defaultProviderFallback')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {activeService
                  ? `${activeService.title} · ${activeService.durationMinutes} dk`
                  : rescheduleTarget?.serviceTitle ??
                    t('studentAppointments.defaultCoachServiceTitle')}
              </p>
            </div>
            <CalendarClock
              className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
          </div>
        )}

        {isSubscriptionLocked && (
          <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] p-4 space-y-2.5">
            <div className="flex items-start gap-2.5 text-[var(--status-warning)]">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
              <p className="text-[length:var(--text-xs)] leading-relaxed">
                {t('studentAppointments.coachSubscriptionRequiredNotice')}
              </p>
            </div>
            {onNavigate && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onNavigate('/ogrenci/abonelikler');
                }}
              >
                {t('studentAppointments.goToSubscriptionsCta')}
              </Button>
            )}
          </div>
        )}

        {/* Adım 2 — Hizmet & Görüşme Şekli */}
        {!isSubscriptionLocked && showServiceStep && activeProvider && (
          <div className="space-y-2">
            <label className="block text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('studentAppointments.stepSelectService')}
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeProvider.services.map((svc) => {
                const selected = svc.id === activeService?.id;
                return (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => setSelectedServiceId(svc.id)}
                    className={`rounded-[var(--radius-md)] border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                      {svc.title}
                    </p>
                    <p className="mt-0.5 text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
                      {t('appointments.durationInfoBadge', {
                        duration: svc.durationMinutes,
                        buffer: svc.bufferMinutes,
                      })}
                      {svc.displayPrice && activeProvider.providerRole === 'private_tutor'
                        ? ` · ${formatCurrency(svc.displayPrice)}`
                        : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!isSubscriptionLocked &&
          activeService &&
          activeService.deliveryMode === 'hybrid' && (
            <div className="space-y-2">
              <label className="block text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('appointments.deliveryModeLabel')}
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {(['online', 'in_person'] as const).map((modeOpt) => {
                  const selected = deliveryMode === modeOpt;
                  const Icon = modeOpt === 'online' ? Video : MapPin;
                  return (
                    <button
                      key={modeOpt}
                      type="button"
                      onClick={() => setDeliveryMode(modeOpt)}
                      className={`flex items-center justify-center gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 text-[length:var(--text-sm)] font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {modeOpt === 'online'
                          ? t('appointments.modeOnline')
                          : t('appointments.modeInPerson')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

        {/* Adım 3 — Tarih & Dinamik Müsait Saat Seçimi */}
        {!isSubscriptionLocked && (
          <div className="space-y-3">
            <FormField label={t('appointments.dateLabel')}>
              <Input
                type="date"
                min={getTodayIstanbulIso()}
                value={isoDate}
                onChange={(e) => setIsoDate(e.target.value)}
              />
            </FormField>

            {loadingSlots ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('appointments.loadingSlots')}
              </div>
            ) : slotsError ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] p-3 text-[length:var(--text-xs)] text-[var(--status-danger)]">
                {slotsError}
              </div>
            ) : slotsData?.isBlockedDate ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] p-3 text-[length:var(--text-xs)] text-[var(--status-warning)]">
                {t('appointments.blockedDateNotice')}
              </div>
            ) : effectiveSchedulingMode === 'slotted' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                    {t('appointments.availableSlotsLabel')}
                  </span>
                  {slotsData?.serviceSummary && (
                    <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
                      {t('appointments.durationInfoBadge', {
                        duration: slotsData.serviceSummary.durationMinutes,
                        buffer: slotsData.serviceSummary.bufferMinutes,
                      })}
                    </span>
                  )}
                </div>

                {!slotsData || slotsData.slots.length === 0 ? (
                  <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-4 text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('appointments.noSlotsForDateNotice')}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {slotsData.slots.map((slot) => {
                      const isSelected = selectedSlotMs === slot.startsAtMs;
                      return (
                        <button
                          key={`${slot.startTime}_${slot.endTime}`}
                          type="button"
                          disabled={!slot.available}
                          onClick={() => setSelectedSlotMs(slot.startsAtMs)}
                          className={`flex flex-col items-center justify-center rounded-[var(--radius-md)] border px-2.5 py-2 text-center transition-colors ${
                            !slot.available
                              ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] opacity-60 cursor-not-allowed'
                              : isSelected
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-on-primary)] cursor-pointer'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] cursor-pointer'
                          }`}
                        >
                          <span className="font-mono text-[length:var(--text-xs)] font-semibold tabular-nums">
                            {slot.startTime} – {slot.endTime}
                          </span>
                          {!slot.available && (
                            <span className="mt-0.5 text-[11px] leading-tight">
                              {t(getUnavailableLabelKey(slot.unavailableReason))}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] p-3 text-[length:var(--text-xs)] text-[var(--text-primary)]">
                  <Info
                    className="h-4 w-4 text-[var(--accent-primary)] mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{t('studentAppointments.flexibleModeBanner')}</span>
                </div>

                <FormField label={t('studentAppointments.preferredTimeLabel')}>
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                    <Input
                      type="time"
                      value={flexibleTime}
                      onChange={(e) => setFlexibleTime(e.target.value)}
                      className="max-w-44 font-mono tabular-nums"
                    />
                  </div>
                </FormField>

                {flexibleConflictWarning && (
                  <p className="text-[length:var(--text-xs)] font-medium text-[var(--status-danger)]">
                    {flexibleConflictWarning}
                  </p>
                )}

                {slotsData &&
                  (slotsData.providerBusyRanges.length > 0 ||
                    slotsData.studentBusyRanges.length > 0) && (
                    <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] space-y-1">
                      {slotsData.providerBusyRanges.length > 0 && (
                        <p className="tabular-nums">
                          {t('studentAppointments.providerBusyRangesHint')}:{' '}
                          {slotsData.providerBusyRanges
                            .map((r) => `${r.startTime}–${r.endTime}`)
                            .join(', ')}
                        </p>
                      )}
                      {slotsData.studentBusyRanges.length > 0 && (
                        <p className="tabular-nums">
                          {t('studentAppointments.studentBusyRangesHint')}:{' '}
                          {slotsData.studentBusyRanges
                            .map((r) => `${r.startTime}–${r.endTime}`)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                  )}
              </div>
            )}

            <FormField label={t('appointments.requestNoteLabel')}>
              <Textarea
                rows={2}
                maxLength={600}
                value={studentNote}
                onChange={(e) => setStudentNote(e.target.value)}
                placeholder={t('appointments.notePlaceholder')}
              />
            </FormField>
          </div>
        )}
      </div>
    </Modal>
  );
}
