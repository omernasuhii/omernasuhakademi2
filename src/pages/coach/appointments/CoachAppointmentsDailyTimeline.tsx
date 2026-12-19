// FILE: src/pages/coach/appointments/CoachAppointmentsDailyTimeline.tsx
import { CheckCircle2, Clock } from 'lucide-react';
import { getAppointmentStatusTone } from '@/components/schedule';
import { Badge, Card, Input } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CONTEXT_TYPES } from '@/lib/types/constants';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';

export interface CoachAppointmentsDailyTimelineProps {
  selectedDate: string;
  onDateChange: (nextDate: string) => void;
  appointments: readonly AppointmentDoc[];
  studentNameMap: ReadonlyMap<string, string>;
  onSelectAppointment: (appointment: AppointmentDoc) => void;
}

export function CoachAppointmentsDailyTimeline({
  selectedDate,
  onDateChange,
  appointments,
  studentNameMap,
  onSelectAppointment,
}: CoachAppointmentsDailyTimelineProps) {
  const { t } = useI18nStore();

  return (
    <Card
      header={
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('appointments.dailyTimelineTitle')}
            </h2>
          </div>
          <Input
            type="date"
            value={selectedDate}
            onChange={(e) => onDateChange(e.target.value)}
            aria-label={t('appointments.dateLabel')}
            containerClassName="w-full sm:w-48"
          />
        </div>
      }
    >
      {appointments.length === 0 ? (
        <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('appointments.noTimelineForDay')}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {appointments.map((appt) => (
            <button
              key={appt.id}
              type="button"
              onClick={() => onSelectAppointment(appt)}
              className="text-left rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:border-[var(--accent-primary)] p-3.5 space-y-2 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] tabular-nums">
                  {appt.startTime} – {appt.endTime}
                </span>
                <Badge tone={getAppointmentStatusTone(appt.status)} size="sm" dot>
                  {t(`appointments.status_${appt.status}`)}
                </Badge>
              </div>
              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                {studentNameMap.get(appt.studentId) ?? appt.studentId}
              </p>
              <div className="flex items-center gap-2">
                <Badge
                  tone={
                    appt.contextType === CONTEXT_TYPES.ORGANIZATION
                      ? 'accent'
                      : 'neutral'
                  }
                  size="sm"
                >
                  {appt.contextType === CONTEXT_TYPES.ORGANIZATION
                    ? t('appointments.contextOrganization')
                    : t('appointments.contextIndependent')}
                </Badge>
                {appt.status === 'confirmed' && (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)]" />
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}
