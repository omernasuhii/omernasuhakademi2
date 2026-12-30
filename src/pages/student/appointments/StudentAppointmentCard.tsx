// FILE: src/pages/student/appointments/StudentAppointmentCard.tsx
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CalendarPlus,
  Clock,
  ExternalLink,
  GraduationCap,
  MapPin,
  Pencil,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { PROVIDER_ROLES } from '@/lib/types/constants';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import {
  DEFAULT_CHANGE_WINDOW_HOURS,
  evaluateAppointmentChangeWindow,
  resolveAppointmentStartsAtMs,
} from '@/lib/utils/appointment-slots-engine';

export interface StudentAppointmentCardProps {
  appointment: AppointmentDoc;
  providerDisplayName: string;
  providerBranchLabel: string | null;
  changeWindowHours?: number;
  onReschedule: (appointment: AppointmentDoc) => void;
  onCancel: (appointment: AppointmentDoc) => void;
  onSyncGoogleCalendar?: (appointment: AppointmentDoc, providerName: string) => void;
}

function getStatusBadgeTone(
  status: string
): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  switch (status) {
    case 'confirmed':
      return 'info';
    case 'completed':
      return 'success';
    case 'pending':
      return 'warning';
    case 'cancelled':
    case 'no_show':
    case 'missed':
      return 'danger';
    default:
      return 'neutral';
  }
}

function getStatusLabelKey(status: string): string {
  switch (status) {
    case 'pending':
      return 'studentAppointments.statusPending';
    case 'confirmed':
      return 'studentAppointments.statusConfirmed';
    case 'completed':
      return 'studentAppointments.statusCompleted';
    case 'cancelled':
      return 'studentAppointments.statusCancelled';
    case 'no_show':
    case 'missed':
      return 'studentAppointments.statusMissed';
    default:
      return 'studentAppointments.statusPending';
  }
}

export function StudentAppointmentCard({
  appointment,
  providerDisplayName,
  providerBranchLabel,
  changeWindowHours = DEFAULT_CHANGE_WINDOW_HOURS,
  onReschedule,
  onCancel,
  onSyncGoogleCalendar,
}: StudentAppointmentCardProps) {
  const { t, locale } = useI18nStore();

  const isPrivateTutor =
    appointment.providerRole === PROVIDER_ROLES.PRIVATE_TUTOR;
  const isOnline =
    appointment.deliveryMode === 'online' ||
    (appointment.deliveryMode !== 'in_person' && appointment.isOnline);
  const isModifiableStatus =
    appointment.status === 'pending' || appointment.status === 'confirmed';

  const startsAtMs = resolveAppointmentStartsAtMs(appointment);
  const changeEval = evaluateAppointmentChangeWindow(
    startsAtMs,
    Date.now(),
    changeWindowHours
  );

  const formattedDate = (() => {
    if (startsAtMs > 0) {
      try {
        return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'tr-TR', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          weekday: 'short',
          timeZone: 'Europe/Istanbul',
        }).format(new Date(startsAtMs));
      } catch {
        return appointment.appointmentDate;
      }
    }
    return appointment.appointmentDate;
  })();

  const serviceTitle =
    appointment.serviceTitle?.trim() ||
    (isPrivateTutor
      ? t('studentAppointments.defaultTutorServiceTitle')
      : t('studentAppointments.defaultCoachServiceTitle'));

  const durationMinutes =
    typeof appointment.durationMinutes === 'number' &&
    appointment.durationMinutes > 0
      ? appointment.durationMinutes
      : null;

  const participantCount =
    typeof appointment.participantCount === 'number' &&
    appointment.participantCount > 1
      ? appointment.participantCount
      : null;

  const roomLabel = appointment.roomName?.trim() || appointment.roomId?.trim() || null;

  const roleLabel = isPrivateTutor
    ? providerBranchLabel || appointment.subjectName
      ? t('studentAppointments.roleTutorWithBranch', {
          branch: providerBranchLabel || appointment.subjectName || '',
        })
      : t('studentAppointments.rolePrivateTutor')
    : t('studentAppointments.roleAcademicCoach');

  const RoleIcon = isPrivateTutor ? BookOpen : GraduationCap;

  return (
    <Card className="p-[var(--space-5)] transition-colors hover:border-[var(--border-strong)]">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          <div
            className={`h-11 w-11 shrink-0 rounded-[var(--radius-lg)] flex items-center justify-center ${
              isPrivateTutor
                ? 'bg-[var(--status-info-soft)] text-[var(--status-info)]'
                : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
            }`}
            aria-hidden="true"
          >
            <RoleIcon className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                {providerDisplayName}
              </h3>
              <Badge tone={getStatusBadgeTone(appointment.status)} size="sm">
                {t(getStatusLabelKey(appointment.status))}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span className="font-medium text-[var(--text-secondary)]">
                {roleLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {serviceTitle}
                {durationMinutes ? ` • ${durationMinutes} dk` : ''}
              </span>
              {participantCount && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[var(--text-secondary)] tabular-nums">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('studentAppointments.groupParticipantsLabel', {
                      count: participantCount,
                    })}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[length:var(--text-sm)] text-[var(--text-primary)]">
              <span className="inline-flex items-center gap-1.5">
                <Calendar
                  className="h-4 w-4 text-[var(--text-muted)] shrink-0"
                  aria-hidden="true"
                />
                <span>{formattedDate}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-medium">
                <Clock
                  className="h-4 w-4 text-[var(--text-muted)] shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {appointment.startTime} – {appointment.endTime}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {isOnline ? (
                  <>
                    <Video className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>{t('appointments.modeOnline')}</span>
                  </>
                ) : (
                  <>
                    <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    <span>
                      {roomLabel
                        ? `${t('appointments.modeInPerson')} · ${roomLabel}`
                        : t('appointments.modeInPerson')}
                    </span>
                  </>
                )}
              </span>
            </div>

            {appointment.studentNote && (
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2">
                {t('studentAppointments.studentNotePrefix')}: {appointment.studentNote}
              </p>
            )}

            {appointment.cancellationReason &&
              appointment.status === 'cancelled' && (
                <p className="text-[length:var(--text-xs)] text-[var(--status-danger)]">
                  {t('studentAppointments.cancelReasonPrefix')}:{' '}
                  {appointment.cancellationReason}
                </p>
              )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 md:justify-end">
          {isOnline &&
            appointment.status === 'confirmed' &&
            appointment.meetingUrl && (
              <a
                href={appointment.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3.5 py-2 text-[length:var(--text-xs)] font-semibold text-[var(--accent-on-primary)] transition-opacity hover:opacity-90 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('studentAppointments.joinMeetingCta')}</span>
              </a>
            )}

          {isModifiableStatus && onSyncGoogleCalendar && (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<CalendarPlus className="h-3.5 w-3.5" />}
              onClick={() => onSyncGoogleCalendar(appointment, providerDisplayName)}
            >
              Google Takvim
            </Button>
          )}

          {isModifiableStatus && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={!changeEval.canModify}
                leftIcon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => onReschedule(appointment)}
              >
                {t('studentAppointments.rescheduleCta')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!changeEval.canModify}
                leftIcon={
                  <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                }
                onClick={() => onCancel(appointment)}
                className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
              >
                {t('studentAppointments.cancelCta')}
              </Button>
            </>
          )}
        </div>
      </div>

      {isModifiableStatus && !changeEval.canModify && (
        <div
          role="status"
          className="mt-3.5 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] px-3 py-2 text-[length:var(--text-xs)] text-[var(--status-warning)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('studentAppointments.changeWindowLockedWarning', {
              hours: changeEval.windowHours,
            })}
          </span>
        </div>
      )}
    </Card>
  );
}
