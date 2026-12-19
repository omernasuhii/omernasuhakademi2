// FILE: src/components/schedule/AppointmentStatusActions.tsx
import { CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui';
import type { AppointmentStatus } from '@/lib/services/appointments.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface AppointmentStatusActionsProps {
  viewerRole: 'student' | 'coach';
  status: string;
  statusBusy: boolean;
  onStatusChange: (nextStatus: AppointmentStatus) => void | Promise<void>;
  onOpenCancelConfirm: () => void;
}

export function AppointmentStatusActions({
  viewerRole,
  status,
  statusBusy,
  onStatusChange,
  onOpenCancelConfirm,
}: AppointmentStatusActionsProps) {
  const { t } = useI18nStore();

  return (
    <section className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
      {viewerRole === 'coach' && status === 'pending' && (
        <Button
          variant="primary"
          size="sm"
          isSubmitting={statusBusy}
          leftIcon={<CheckCircle2 className="h-4 w-4" />}
          onClick={() => void onStatusChange('confirmed')}
        >
          {t('appointments.approveCta')}
        </Button>
      )}

      {viewerRole === 'coach' && status === 'confirmed' && (
        <>
          <Button
            variant="primary"
            size="sm"
            isSubmitting={statusBusy}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
            onClick={() => void onStatusChange('completed')}
          >
            {t('appointments.markCompletedCta')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            isSubmitting={statusBusy}
            onClick={() => void onStatusChange('no_show')}
          >
            {t('appointments.markNoShowCta')}
          </Button>
        </>
      )}

      <Button
        variant="danger"
        size="sm"
        disabled={statusBusy}
        leftIcon={<XCircle className="h-4 w-4" />}
        onClick={onOpenCancelConfirm}
      >
        {t('appointments.cancelAppointmentCta')}
      </Button>
    </section>
  );
}
