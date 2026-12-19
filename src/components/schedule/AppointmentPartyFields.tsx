// FILE: src/components/schedule/AppointmentPartyFields.tsx
import { Globe, MapPin } from 'lucide-react';
import { Input, Select } from '@/components/ui';
import {
  DEFAULT_COACHING_SERVICE_ID,
  type BookableProviderOption,
} from '@/lib/services/appointments.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ServiceDoc } from '@/lib/types/domains/engagement';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';
import { toIsoDateKey } from '@/lib/utils/date';

export interface CoachStudentBookingOption {
  studentId: string;
  studentName: string;
  link: StudentProviderLinkDoc;
}

export interface AppointmentPartyFieldsProps {
  mode: 'student' | 'coach';
  bookableProviders: readonly BookableProviderOption[];
  selectedProvider: BookableProviderOption | null;
  onSelectProvider: (providerId: string) => void;
  coachStudents: readonly CoachStudentBookingOption[];
  selectedCoachStudent: CoachStudentBookingOption | null;
  lockedStudentId?: string;
  onSelectStudent: (studentId: string) => void;
  activeServices: readonly ServiceDoc[];
  selectedServiceId: string;
  onSelectService: (serviceId: string) => void;
  appointmentDate: string;
  onChangeDate: (date: string) => void;
  isOnline: boolean;
  onChangeOnline: (online: boolean) => void;
}

export function AppointmentPartyFields({
  mode,
  bookableProviders,
  selectedProvider,
  onSelectProvider,
  coachStudents,
  selectedCoachStudent,
  lockedStudentId,
  onSelectStudent,
  activeServices,
  selectedServiceId,
  onSelectService,
  appointmentDate,
  onChangeDate,
  isOnline,
  onChangeOnline,
}: AppointmentPartyFieldsProps) {
  const { t } = useI18nStore();

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {mode === 'student' ? (
          <Select
            label={t('appointments.selectProviderLabel')}
            required
            value={selectedProvider?.providerId ?? ''}
            onChange={(e) => onSelectProvider(e.target.value)}
            options={bookableProviders.map((p) => ({
              value: p.providerId,
              label: `${p.providerName} (${
                p.orgName ?? t('appointments.contextIndependent')
              })`,
            }))}
          />
        ) : !lockedStudentId ? (
          <Select
            label={t('appointments.selectStudentLabel')}
            required
            value={selectedCoachStudent?.studentId ?? ''}
            onChange={(e) => onSelectStudent(e.target.value)}
            options={coachStudents.map((s) => ({
              value: s.studentId,
              label: s.studentName,
            }))}
          />
        ) : (
          <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] px-3.5 py-2.5 flex flex-col justify-center">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('appointments.selectedStudentLabel')}
            </span>
            <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
              {selectedCoachStudent?.studentName ?? lockedStudentId}
            </span>
          </div>
        )}

        <Select
          label={t('appointments.selectServiceLabel')}
          value={selectedServiceId}
          onChange={(e) => onSelectService(e.target.value)}
          options={[
            ...activeServices.map((s) => ({
              value: s.id,
              label: `${s.title} (${s.durationMinutes} dk)`,
            })),
            ...(activeServices.length === 0
              ? [
                  {
                    value: DEFAULT_COACHING_SERVICE_ID,
                    label: t('appointments.defaultCoachingServiceLabel'),
                  },
                ]
              : []),
          ]}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
        <Input
          type="date"
          label={t('appointments.dateLabel')}
          required
          min={toIsoDateKey()}
          value={appointmentDate}
          onChange={(e) => onChangeDate(e.target.value)}
        />

        <div className="space-y-1.5">
          <span className="block text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
            {t('appointments.deliveryModeLabel')}
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChangeOnline(true)}
              className={`min-h-[42px] px-3 rounded-[var(--radius-md)] border text-[length:var(--text-xs)] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                isOnline
                  ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('appointments.modeOnline')}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeOnline(false)}
              className={`min-h-[42px] px-3 rounded-[var(--radius-md)] border text-[length:var(--text-xs)] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                !isOnline
                  ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('appointments.modeInPerson')}</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
