// FILE: src/components/schedule/SlotPickerSection.tsx
import { CalendarClock } from 'lucide-react';
import { Badge } from '@/components/ui';
import type { AvailableSlotsResponse } from '@/lib/services/appointments.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ComputedTimeSlot } from '@/lib/utils/schedule-slots';

export interface SlotPickerSectionProps {
  slotsLoading: boolean;
  slotsData: AvailableSlotsResponse | null;
  selectedSlot: ComputedTimeSlot | null;
  onSelectSlot: (slot: ComputedTimeSlot) => void;
}

export function SlotPickerSection({
  slotsLoading,
  slotsData,
  selectedSlot,
  onSelectSlot,
}: SlotPickerSectionProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] flex items-center gap-1.5">
          <CalendarClock className="h-4 w-4 text-[var(--accent-primary)]" />
          <span>{t('appointments.availableSlotsLabel')}</span>
        </span>
        {slotsData && (
          <Badge tone="neutral" size="sm">
            {t('appointments.durationInfoBadge', {
              duration: slotsData.durationMinutes,
              buffer: slotsData.bufferMinutes,
            })}
          </Badge>
        )}
      </div>

      {slotsLoading ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {t('appointments.loadingSlots')}
        </div>
      ) : slotsData?.isBlockedDate ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)]/30 p-3.5 text-[length:var(--text-xs)] text-[var(--text-primary)]">
          {t('appointments.blockedDateNotice')}
        </div>
      ) : !slotsData || slotsData.slots.length === 0 ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {slotsData && !slotsData.hasScheduleConfig
            ? t('appointments.noScheduleConfigNotice')
            : t('appointments.noSlotsForDateNotice')}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-44 overflow-y-auto pr-1">
          {slotsData.slots.map((slot) => {
            const isPicked = selectedSlot?.startTime === slot.startTime;
            return (
              <button
                key={slot.startTime}
                type="button"
                onClick={() => onSelectSlot(slot)}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-[var(--radius-md)] border text-[length:var(--text-xs)] font-mono tabular-nums transition-colors cursor-pointer ${
                  isPicked
                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--text-inverse)] font-semibold'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                {slot.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
