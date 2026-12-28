// FILE: src/pages/student/appointments/StudentAppointmentsKpiRow.tsx
import { CalendarCheck2, CheckCircle2, Clock3 } from 'lucide-react';
import { Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { StudentAppointmentKpis } from '@/lib/utils/appointment-slots-engine';

export interface StudentAppointmentsKpiRowProps {
  kpis: StudentAppointmentKpis;
}

export function StudentAppointmentsKpiRow({
  kpis,
}: StudentAppointmentsKpiRowProps) {
  const { t, formatNumber } = useI18nStore();

  const items = [
    {
      key: 'confirmed',
      label: t('studentAppointments.kpiActiveConfirmed'),
      value: kpis.activeConfirmedCount,
      hint: t('studentAppointments.kpiActiveConfirmedHint'),
      icon: CalendarCheck2,
      accentStyle: 'text-[var(--accent-primary)] bg-[var(--accent-primary-soft)]',
    },
    {
      key: 'completed',
      label: t('studentAppointments.kpiCompleted'),
      value: kpis.completedCount,
      hint: t('studentAppointments.kpiCompletedHint'),
      icon: CheckCircle2,
      accentStyle: 'text-[var(--status-success)] bg-[var(--status-success-soft)]',
    },
    {
      key: 'pending',
      label: t('studentAppointments.kpiPending'),
      value: kpis.pendingCount,
      hint: t('studentAppointments.kpiPendingHint'),
      icon: Clock3,
      accentStyle: 'text-[var(--status-warning)] bg-[var(--status-warning-soft)]',
    },
  ] as const;

  return (
    <section
      aria-label={t('studentAppointments.kpiSectionAria')}
      className="grid grid-cols-1 gap-[var(--space-4)] sm:grid-cols-3"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Card
            key={item.key}
            className="glass-panel flex items-center justify-between gap-4 p-[var(--space-5)]"
          >
            <div className="min-w-0 space-y-1">
              <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {item.label}
              </p>
              <p className="text-[length:var(--text-3xl)] font-bold tracking-tight text-[var(--text-primary)] tabular-nums font-mono">
                {formatNumber(item.value)}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                {item.hint}
              </p>
            </div>
            <div
              className={`h-11 w-11 shrink-0 rounded-[var(--radius-lg)] flex items-center justify-center ${item.accentStyle}`}
              aria-hidden="true"
            >
              <Icon className="h-5 w-5" />
            </div>
          </Card>
        );
      })}
    </section>
  );
}
