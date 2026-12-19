// FILE: src/pages/coach/appointments/coach-appointment-columns.tsx
import { Globe, MapPin } from 'lucide-react';
import { getAppointmentStatusTone } from '@/components/schedule';
import { Badge, Button, type ColumnDef } from '@/components/ui';
import { CONTEXT_TYPES } from '@/lib/types/constants';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';

export function buildCoachAppointmentColumns(params: {
  t: (key: string) => string;
  studentNameMap: ReadonlyMap<string, string>;
  onInspect: (row: AppointmentDoc) => void;
}): ColumnDef<AppointmentDoc>[] {
  const { t, studentNameMap, onInspect } = params;

  return [
    {
      key: 'appointmentDate',
      label: t('appointments.colDateTime'),
      sortable: true,
      sortValue: (r) => `${r.appointmentDate}_${r.startTime}`,
      render: (row) => (
        <div className="space-y-0.5">
          <p className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
            {row.appointmentDate}
          </p>
          <p className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
            {row.startTime} – {row.endTime}
          </p>
        </div>
      ),
    },
    {
      key: 'studentId',
      label: t('appointments.colStudent'),
      render: (row) => (
        <div className="space-y-1">
          <p className="font-medium text-[var(--text-primary)]">
            {studentNameMap.get(row.studentId) ?? row.studentId}
          </p>
          <Badge
            tone={row.contextType === CONTEXT_TYPES.ORGANIZATION ? 'accent' : 'neutral'}
            size="sm"
          >
            {row.contextType === CONTEXT_TYPES.ORGANIZATION
              ? t('appointments.contextOrganization')
              : t('appointments.contextIndependent')}
          </Badge>
        </div>
      ),
    },
    {
      key: 'isOnline',
      label: t('appointments.colMode'),
      render: (row) => (
        <Badge tone={row.isOnline ? 'info' : 'neutral'} size="sm">
          <span className="inline-flex items-center gap-1">
            {row.isOnline ? <Globe className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}
            {row.isOnline ? t('appointments.modeOnline') : t('appointments.modeInPerson')}
          </span>
        </Badge>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => (
        <Badge tone={getAppointmentStatusTone(row.status)} size="sm" dot>
          {t(`appointments.status_${row.status}`)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            onInspect(row);
          }}
        >
          {t('appointments.inspectCta')}
        </Button>
      ),
    },
  ];
}
