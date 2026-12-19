// FILE: src/pages/coach/appointments/CoachAppointmentsKpiRow.tsx
import { Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CoachAppointmentsKpiRowProps {
  todayCount: number;
  pendingCount: number;
  confirmedUpcoming: number;
  completedCount: number;
}

export function CoachAppointmentsKpiRow({
  todayCount,
  pendingCount,
  confirmedUpcoming,
  completedCount,
}: CoachAppointmentsKpiRowProps) {
  const { t } = useI18nStore();

  return (
    <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[var(--space-4)]">
      <Card padding="sm">
        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {t('appointments.kpiTodaySessions')}
        </p>
        <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] font-mono tabular-nums mt-1">
          {todayCount}
        </p>
      </Card>
      <Card padding="sm">
        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {t('appointments.kpiPendingApprovals')}
        </p>
        <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-warning)] font-mono tabular-nums mt-1">
          {pendingCount}
        </p>
      </Card>
      <Card padding="sm">
        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {t('appointments.kpiConfirmedUpcoming')}
        </p>
        <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-success)] font-mono tabular-nums mt-1">
          {confirmedUpcoming}
        </p>
      </Card>
      <Card padding="sm">
        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {t('appointments.kpiCompletedTotal')}
        </p>
        <p className="text-[length:var(--text-2xl)] font-bold text-[var(--accent-primary)] font-mono tabular-nums mt-1">
          {completedCount}
        </p>
      </Card>
    </section>
  );
}
