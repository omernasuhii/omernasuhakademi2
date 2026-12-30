// FILE: src/pages/student/StudentAppointmentsPage.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, CalendarPlus, Link2, Plus } from 'lucide-react';
import {
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  EmptyState,
  FormField,
  Modal,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  callCancelStudentAppointment,
  callIssueCalendarFeedToken,
  callSyncStudentPastAppointments,
} from '@/lib/services/functions-client.service';
import { syncAppointmentToGoogleCalendar } from '@/lib/services/google-calendar-meet.service';
import {
  studentAppointmentsService,
  type StudentBookableProvider,
} from '@/lib/services/student-appointments.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { PROVIDER_ROLES } from '@/lib/types/constants';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import {
  computeStudentAppointmentKpis,
  DEFAULT_CHANGE_WINDOW_HOURS,
  isStudentOwnVisibleAppointment,
} from '@/lib/utils/appointment-slots-engine';
import { isGenericProviderLabel } from '@/lib/utils/provider-display-name';
import { StudentAppointmentCard } from './appointments/StudentAppointmentCard';
import { StudentAppointmentsKpiRow } from './appointments/StudentAppointmentsKpiRow';
import { StudentBookOrRescheduleModal } from './appointments/StudentBookOrRescheduleModal';

type ProviderRoleFilter = 'all' | 'coach' | 'private_tutor';

export function StudentAppointmentsPage({ onNavigate }: PageComponentProps) {
  const { firebaseUser, profile } = useAuthStore();
  const { t } = useI18nStore();
  const studentUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [appointments, setAppointments] = useState<AppointmentDoc[]>([]);
  const [providers, setProviders] = useState<StudentBookableProvider[]>([]);
  const [isLoadingProviders, setIsLoadingProviders] = useState<boolean>(true);
  const [isLoadingAppointments, setIsLoadingAppointments] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [roleFilter, setRoleFilter] = useState<ProviderRoleFilter>('all');
  const [showCancelledAndMissed, setShowCancelledAndMissed] =
    useState<boolean>(false);

  const [bookingModalOpen, setBookingModalOpen] = useState<boolean>(false);
  const [rescheduleTarget, setRescheduleTarget] =
    useState<AppointmentDoc | null>(null);
  const [cancelTarget, setCancelTarget] = useState<AppointmentDoc | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [isIssuingIcs, setIsIssuingIcs] = useState<boolean>(false);
  const [googleSyncTarget, setGoogleSyncTarget] = useState<{
    appointment: AppointmentDoc;
    providerName: string;
  } | null>(null);
  const [isSyncingGoogle, setIsSyncingGoogle] = useState<boolean>(false);

  const handleCopyIcsFeedUrl = useCallback(async () => {
    if (!studentUid || isIssuingIcs) return;
    setIsIssuingIcs(true);
    try {
      const res = await callIssueCalendarFeedToken();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(res.feedUrl);
      }
      toast.success(t('studentAppointments.icsFeedCopied'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('studentAppointments.icsFeedError'));
    } finally {
      setIsIssuingIcs(false);
    }
  }, [studentUid, isIssuingIcs, t]);

  const pastSyncExecutedRef = useRef<string | null>(null);

  const loadProviders = useCallback(async () => {
    if (!studentUid) {
      setIsLoadingProviders(false);
      return;
    }
    setIsLoadingProviders(true);
    try {
      const list = await studentAppointmentsService.listStudentBookableProviders(
        studentUid,
        profile
      );
      setProviders(list);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('appointments.loadError')
      );
    } finally {
      setIsLoadingProviders(false);
    }
  }, [studentUid, profile, t]);

  // Sayfa açılışında tek seferlik sunucu tarafı geçmiş randevu senkronizasyonu
  useEffect(() => {
    if (!studentUid || pastSyncExecutedRef.current === studentUid) {
      return;
    }
    pastSyncExecutedRef.current = studentUid;
    void callSyncStudentPastAppointments().catch(() => undefined);
  }, [studentUid]);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  // Öğrencinin randevularına canlı onSnapshot aboneliği
  useEffect(() => {
    if (!studentUid) {
      setAppointments([]);
      setIsLoadingAppointments(false);
      return;
    }
    setIsLoadingAppointments(true);
    setErrorMsg(null);
    const unsubscribe = studentAppointmentsService.subscribeStudentAppointments(
      studentUid,
      (items) => {
        setAppointments(items);
        setIsLoadingAppointments(false);
      },
      (err) => {
        setErrorMsg(err.message || t('appointments.loadError'));
        setIsLoadingAppointments(false);
      },
      60
    );
    return () => {
      unsubscribe();
    };
  }, [studentUid, t]);

  const providerLookup = useMemo(() => {
    const map = new Map<string, StudentBookableProvider>();
    for (const p of providers) {
      map.set(`${p.providerRole}_${p.providerId}`, p);
      if (!map.has(p.providerId)) {
        map.set(p.providerId, p);
      }
    }
    return map;
  }, [providers]);

  const studentOwnAppointments = useMemo(
    () => appointments.filter((a) => isStudentOwnVisibleAppointment(a)),
    [appointments]
  );

  const kpis = useMemo(
    () => computeStudentAppointmentKpis(studentOwnAppointments),
    [studentOwnAppointments]
  );

  const visibleAppointments = useMemo(() => {
    return studentOwnAppointments.filter((appt) => {
      if (
        roleFilter === 'coach' &&
        appt.providerRole !== PROVIDER_ROLES.COACH
      ) {
        return false;
      }
      if (
        roleFilter === 'private_tutor' &&
        appt.providerRole !== PROVIDER_ROLES.PRIVATE_TUTOR
      ) {
        return false;
      }
      if (!showCancelledAndMissed) {
        return (
          appt.status === 'pending' ||
          appt.status === 'confirmed' ||
          appt.status === 'completed'
        );
      }
      return true;
    });
  }, [studentOwnAppointments, roleFilter, showCancelledAndMissed]);

  const handleConfirmCancel = async () => {
    if (!cancelTarget || isCancelling) return;
    setIsCancelling(true);
    try {
      await callCancelStudentAppointment({
        appointmentId: cancelTarget.id,
        reason: cancelReason.trim() || null,
      });
      toast.success(t('studentAppointments.cancelSuccessToast'));
      setCancelTarget(null);
      setCancelReason('');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentAppointments.cancelErrorFallback')
      );
    } finally {
      setIsCancelling(false);
    }
  };

  const handleConfirmGoogleCalendarSync = async () => {
    if (!googleSyncTarget || !studentUid || isSyncingGoogle) return;
    setIsSyncingGoogle(true);
    try {
      const { appointment, providerName } = googleSyncTarget;
      const result = await syncAppointmentToGoogleCalendar({
        appointment,
        summary: `FocusON Akademi Görüşmesi — ${providerName}`,
        description: appointment.studentNote?.trim() || undefined,
        createMeetLink: Boolean(appointment.isOnline && !appointment.meetingUrl),
        actorUid: studentUid,
      });
      toast.success(
        result.meetingUrl
          ? 'Randevu Google Takviminize eklendi ve Meet bağlantısı eşitlendi.'
          : 'Randevu Google Takviminize başarıyla eklendi.'
      );
      setGoogleSyncTarget(null);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Google Takvim eşitlemesi tamamlanamadı.'
      );
    } finally {
      setIsSyncingGoogle(false);
    }
  };

  const isLoading = isLoadingProviders && isLoadingAppointments;
  const hasAnyProvider = providers.length > 0;

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2.5">
            <CalendarClock
              className="h-6 w-6 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <span>{t('studentAppointments.pageTitle')}</span>
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('studentAppointments.pageSubtitle')}
          </p>
        </div>

        <div className="flex flex-col items-start sm:items-end gap-1 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            loading={isIssuingIcs}
            leftIcon={<CalendarPlus className="h-4 w-4" />}
            onClick={() => void handleCopyIcsFeedUrl()}
          >
            {t('studentAppointments.copyIcsFeedBtn')}
          </Button>
          <Button
            variant="primary"
            disabled={!hasAnyProvider}
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setRescheduleTarget(null);
              setBookingModalOpen(true);
            }}
          >
            {t('studentAppointments.newAppointmentCta')}
          </Button>
          {!isLoadingProviders && !hasAnyProvider && (
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('studentAppointments.connectProviderHintShort')}
            </span>
          )}
        </div>
      </header>

      <DataStateBoundary
        loading={isLoading}
        error={errorMsg}
        isEmpty={false}
        onRetry={() => void loadProviders()}
      >
        {!hasAnyProvider && studentOwnAppointments.length === 0 ? (
          <Card className="p-[var(--space-6)]">
            <EmptyState
              icon={<Link2 className="h-7 w-7 text-[var(--accent-primary)]" />}
              title={t('studentAppointments.noLinkedProviderTitle')}
              description={t('studentAppointments.noLinkedProviderDesc')}
              actionLabel={t('studentAppointments.enterConnectCodeCta')}
              onAction={() => onNavigate('/ogrenci/profil')}
            />
          </Card>
        ) : (
          <div className="space-y-[var(--space-5)]">
            <StudentAppointmentsKpiRow kpis={kpis} />

            {/* Kompakt Filtre Şeridi */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="tablist"
                aria-label={t('studentAppointments.roleFilterAria')}
                className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 self-start"
              >
                {([
                  { key: 'all', label: t('studentAppointments.filterAll') },
                  { key: 'coach', label: t('studentAppointments.filterMyCoach') },
                  {
                    key: 'private_tutor',
                    label: t('studentAppointments.filterMyTutors'),
                  },
                ] as const).map((item) => {
                  const active = roleFilter === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setRoleFilter(item.key)}
                      className={`rounded-[var(--radius-sm)] px-3 py-1.5 text-[length:var(--text-xs)] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-on-primary)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <Switch
                checked={showCancelledAndMissed}
                onChange={setShowCancelledAndMissed}
                label={t('studentAppointments.showCancelledMissedSwitch')}
              />
            </div>

            {visibleAppointments.length === 0 ? (
              <Card className="p-[var(--space-6)]">
                <EmptyState
                  title={t('studentAppointments.emptyFilteredTitle')}
                  description={t('studentAppointments.emptyFilteredDesc')}
                  actionLabel={
                    hasAnyProvider
                      ? t('studentAppointments.newAppointmentCta')
                      : undefined
                  }
                  onAction={
                    hasAnyProvider
                      ? () => {
                          setRescheduleTarget(null);
                          setBookingModalOpen(true);
                        }
                      : undefined
                  }
                />
              </Card>
            ) : (
              <div className="space-y-3">
                {visibleAppointments.map((appt) => {
                  const matchedProvider =
                    providerLookup.get(`${appt.providerRole}_${appt.providerId}`) ??
                    providerLookup.get(appt.providerId);
                  const apptStoredName = appt.providerName?.trim() ?? '';
                  const displayName =
                    matchedProvider?.providerName ||
                    (!isGenericProviderLabel(apptStoredName)
                      ? apptStoredName
                      : '') ||
                    (appt.providerRole === PROVIDER_ROLES.PRIVATE_TUTOR
                      ? t('studentAppointments.rolePrivateTutor')
                      : t('studentAppointments.roleAcademicCoach'));

                  return (
                    <StudentAppointmentCard
                      key={appt.id}
                      appointment={appt}
                      providerDisplayName={displayName}
                      providerBranchLabel={matchedProvider?.branchLabel ?? null}
                      changeWindowHours={
                        matchedProvider?.changeWindowHours ??
                        DEFAULT_CHANGE_WINDOW_HOURS
                      }
                      onReschedule={(target) => {
                        setRescheduleTarget(target);
                        setBookingModalOpen(true);
                      }}
                      onCancel={(target) => {
                        setCancelReason('');
                        setCancelTarget(target);
                      }}
                      onSyncGoogleCalendar={(target, providerName) => {
                        setGoogleSyncTarget({
                          appointment: target,
                          providerName,
                        });
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </DataStateBoundary>

      <StudentBookOrRescheduleModal
        open={bookingModalOpen}
        onClose={() => {
          setBookingModalOpen(false);
          setRescheduleTarget(null);
        }}
        providers={providers}
        rescheduleTarget={rescheduleTarget}
        onSuccess={() => {
          setBookingModalOpen(false);
          setRescheduleTarget(null);
        }}
        onNavigate={onNavigate}
      />

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (!isCancelling) {
            setCancelTarget(null);
            setCancelReason('');
          }
        }}
        size="sm"
        title={t('studentAppointments.cancelModalTitle')}
        description={t('studentAppointments.cancelModalDesc')}
        footer={
          <>
            <Button
              variant="outline"
              disabled={isCancelling}
              onClick={() => {
                setCancelTarget(null);
                setCancelReason('');
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              isSubmitting={isCancelling}
              onClick={() => void handleConfirmCancel()}
            >
              {t('studentAppointments.confirmCancelCta')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {cancelTarget && (
            <p className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[length:var(--text-xs)] text-[var(--text-secondary)] tabular-nums">
              {cancelTarget.appointmentDate} · {cancelTarget.startTime} –{' '}
              {cancelTarget.endTime}
            </p>
          )}
          <FormField label={t('studentAppointments.cancelReasonLabel')}>
            <Textarea
              rows={3}
              maxLength={400}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={t('studentAppointments.cancelReasonPlaceholder')}
            />
          </FormField>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(googleSyncTarget)}
        onClose={() => {
          if (!isSyncingGoogle) setGoogleSyncTarget(null);
        }}
        onConfirm={() => void handleConfirmGoogleCalendarSync()}
        isSubmitting={isSyncingGoogle}
        tone="primary"
        title="Google Takvim & Meet Eşitleme Onayı"
        description={
          googleSyncTarget?.appointment.isOnline
            ? `${googleSyncTarget.providerName} ile ${googleSyncTarget.appointment.appointmentDate} ${googleSyncTarget.appointment.startTime} randevunuz Google Takviminize eklenecek ve çevrim içi Meet bağlantısı oluşturulacaktır. Onaylıyor musunuz?`
            : `${googleSyncTarget?.providerName ?? ''} ile ${googleSyncTarget?.appointment.appointmentDate ?? ''} ${googleSyncTarget?.appointment.startTime ?? ''} randevunuz Google Takviminize etkinlik olarak eklenecektir. Onaylıyor musunuz?`
        }
        confirmLabel="Google Takvime Ekle"
      />
    </div>
  );
}

export default StudentAppointmentsPage;
