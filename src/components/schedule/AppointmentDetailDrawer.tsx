// FILE: src/components/schedule/AppointmentDetailDrawer.tsx
import { useEffect, useState } from 'react';
import { Calendar, Globe, MapPin, Save } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmModal,
  Drawer,
  Textarea,
  toast,
} from '@/components/ui';
import {
  appointmentsService,
  type AppointmentStatus,
} from '@/lib/services/appointments.service';
import { syncAppointmentToGoogleCalendar } from '@/lib/services/google-calendar-meet.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CONTEXT_TYPES } from '@/lib/types/constants';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import { AppointmentOnlineMeetingSection } from './AppointmentOnlineMeetingSection';
import { AppointmentStatusActions } from './AppointmentStatusActions';

export interface AppointmentDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  appointment: AppointmentDoc | null;
  viewerRole: 'student' | 'coach';
  actorUid: string;
  counterpartLabel?: string;
  onUpdated: () => void | Promise<void>;
}

export function getAppointmentStatusTone(
  status: string
): 'info' | 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'confirmed':
      return 'success';
    case 'pending':
      return 'warning';
    case 'completed':
      return 'info';
    case 'cancelled':
    case 'no_show':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function AppointmentDetailDrawer({
  open,
  onClose,
  appointment,
  viewerRole,
  actorUid,
  counterpartLabel,
  onUpdated,
}: AppointmentDetailDrawerProps) {
  const { t } = useI18nStore();

  const [sessionNotes, setSessionNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [googleSyncConfirmOpen, setGoogleSyncConfirmOpen] = useState(false);
  const [googleSyncBusy, setGoogleSyncBusy] = useState(false);
  const [calendarHtmlLink, setCalendarHtmlLink] = useState<string | null>(null);
  const [localMeetingUrl, setLocalMeetingUrl] = useState<string | null>(null);

  useEffect(() => {
    setSessionNotes(appointment?.sessionNotes ?? '');
    setLocalMeetingUrl(appointment?.meetingUrl ?? null);
    setCalendarHtmlLink(null);
  }, [appointment]);

  if (!appointment) {
    return null;
  }

  const canModifyStatus =
    appointment.status === 'pending' || appointment.status === 'confirmed';

  const handleStatusChange = async (
    nextStatus: AppointmentStatus
  ): Promise<void> => {
    setStatusBusy(true);
    try {
      await appointmentsService.updateAppointmentStatus({
        appointment,
        nextStatus,
        actorUid,
      });
      toast.success(t('appointments.statusUpdatedToast'));
      setCancelConfirmOpen(false);
      await onUpdated();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('appointments.statusUpdateError')
      );
    } finally {
      setStatusBusy(false);
    }
  };

  const handleSaveNotes = async (): Promise<void> => {
    setSavingNotes(true);
    try {
      await appointmentsService.saveAppointmentSessionNotes(
        appointment,
        sessionNotes
      );
      toast.success(t('appointments.notesSavedToast'));
      await onUpdated();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('appointments.notesSaveError')
      );
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSyncGoogleCalendar = async (): Promise<void> => {
    setGoogleSyncBusy(true);
    try {
      const party = counterpartLabel || appointment.studentId;
      const result = await syncAppointmentToGoogleCalendar({
        appointment,
        summary: `FocusON Akademi Koçluk Seansı — ${party}`,
        description: sessionNotes.trim() || undefined,
        createMeetLink: appointment.isOnline,
        actorUid,
      });
      if (result.meetingUrl) {
        setLocalMeetingUrl(result.meetingUrl);
      }
      if (result.calendarHtmlLink) {
        setCalendarHtmlLink(result.calendarHtmlLink);
      }
      toast.success(t('googleCalendar.syncSuccessToast'));
      setGoogleSyncConfirmOpen(false);
      await onUpdated();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('googleCalendar.syncError')
      );
    } finally {
      setGoogleSyncBusy(false);
    }
  };

  const handleCopyLink = async (value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('appointments.linkCopiedToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={t('appointments.drawerTitle')}
        description={counterpartLabel ?? appointment.appointmentDate}
        widthClassName="max-w-lg"
      >
        <div className="space-y-[var(--space-5)]">
          <div className="rounded-[var(--radius-lg)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[var(--accent-primary)]" />
                <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] font-mono tabular-nums">
                  {appointment.appointmentDate} · {appointment.startTime}–
                  {appointment.endTime}
                </span>
              </div>
              <Badge tone={getAppointmentStatusTone(appointment.status)} dot>
                {t(`appointments.status_${appointment.status}`)}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  appointment.contextType === CONTEXT_TYPES.ORGANIZATION
                    ? 'accent'
                    : 'neutral'
                }
                size="sm"
              >
                {appointment.contextType === CONTEXT_TYPES.ORGANIZATION
                  ? t('appointments.contextOrganization')
                  : t('appointments.contextIndependent')}
              </Badge>
              <Badge tone="info" size="sm">
                {appointment.isOnline ? (
                  <span className="inline-flex items-center gap-1">
                    <Globe className="h-3 w-3" />
                    {t('appointments.modeOnline')}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" />
                    {t('appointments.modeInPerson')}
                  </span>
                )}
              </Badge>
              {appointment.roomId && (
                <Badge tone="neutral" size="sm">
                  {t('appointments.roomBadge', { room: appointment.roomId })}
                </Badge>
              )}
            </div>
          </div>

          <AppointmentOnlineMeetingSection
            isOnline={appointment.isOnline}
            meetingUrl={localMeetingUrl}
            viewerRole={viewerRole}
            canModifyStatus={canModifyStatus}
            calendarHtmlLink={calendarHtmlLink}
            onCopyLink={handleCopyLink}
            onOpenGoogleSyncConfirm={() => setGoogleSyncConfirmOpen(true)}
          />

          <section className="space-y-2.5">
            {viewerRole === 'coach' ? (
              <>
                <Textarea
                  label={t('appointments.sessionNotesLabel')}
                  rows={4}
                  maxLength={4000}
                  value={sessionNotes}
                  placeholder={t('appointments.sessionNotesPlaceholder')}
                  onChange={(e) => setSessionNotes(e.target.value)}
                />
                <div className="flex justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    isSubmitting={savingNotes}
                    leftIcon={<Save className="h-3.5 w-3.5" />}
                    onClick={() => void handleSaveNotes()}
                  >
                    {t('appointments.saveNotesCta')}
                  </Button>
                </div>
              </>
            ) : (
              <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <h3 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t('appointments.sessionNotesLabel')}
                </h3>
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap">
                  {appointment.sessionNotes?.trim() ||
                    t('appointments.noSessionNotesYet')}
                </p>
              </div>
            )}
          </section>

          {canModifyStatus && (
            <AppointmentStatusActions
              viewerRole={viewerRole}
              status={appointment.status}
              statusBusy={statusBusy}
              onStatusChange={handleStatusChange}
              onOpenCancelConfirm={() => setCancelConfirmOpen(true)}
            />
          )}
        </div>
      </Drawer>

      <ConfirmModal
        open={cancelConfirmOpen}
        onClose={() => setCancelConfirmOpen(false)}
        onConfirm={() => handleStatusChange('cancelled')}
        title={t('appointments.cancelConfirmTitle')}
        description={t('appointments.cancelConfirmDesc')}
        confirmLabel={t('appointments.cancelAppointmentCta')}
        tone="danger"
        isSubmitting={statusBusy}
      />

      <ConfirmModal
        open={googleSyncConfirmOpen}
        onClose={() => setGoogleSyncConfirmOpen(false)}
        onConfirm={handleSyncGoogleCalendar}
        title={t('googleCalendar.confirmTitle')}
        description={
          appointment.isOnline
            ? t('googleCalendar.confirmDescWithMeet')
            : t('googleCalendar.confirmDescCalendarOnly')
        }
        confirmLabel={t('googleCalendar.confirmCta')}
        tone="primary"
        isSubmitting={googleSyncBusy}
      />
    </>
  );
}
