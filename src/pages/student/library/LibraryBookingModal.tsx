// FILE: src/pages/student/library/LibraryBookingModal.tsx
import React, { useState } from 'react';
import { Armchair, Calendar, Clock, Info, ShieldCheck } from 'lucide-react';
import { Badge, Button, Modal } from '@/components/ui';
import {
  callCreateLibraryDeskReservation,
  type CreateLibraryDeskReservationResult,
} from '@/lib/services/functions-client.service';
import type { LibraryShiftOption } from '@/lib/services/student-library-booking.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type { LibrarySeatDoc } from '@/lib/types/domains/library';
import {
  getFeatureLabel,
  type ShiftTimeRange,
} from '@/lib/utils/library-layout';

export interface LibraryBookingModalProps {
  open: boolean;
  onClose: () => void;
  organization: OrganizationDoc | null;
  desk: LibrarySeatDoc | null;
  reservationDate: string;
  selectedShift: LibraryShiftOption | null;
  customRange: ShiftTimeRange | null;
  onBookingConfirmed: (result: CreateLibraryDeskReservationResult) => void;
}

export const LibraryBookingModal: React.FC<LibraryBookingModalProps> = ({
  open,
  onClose,
  organization,
  desk,
  reservationDate,
  selectedShift,
  customRange,
  onBookingConfirmed,
}) => {
  const { t } = useI18nStore();
  const [submitting, setSubmitting] = useState<boolean>(false);

  const effectiveRange = selectedShift?.range ?? customRange;
  const displayFee = selectedShift
    ? selectedShift.price
    : Number(desk?.dailyPrice ?? 0);

  const handleConfirm = async (): Promise<void> => {
    if (!organization || !desk || !effectiveRange || submitting) return;
    setSubmitting(true);
    try {
      const result = await callCreateLibraryDeskReservation({
        orgId: organization.id,
        seatId: desk.id,
        reservationDate,
        startTime: effectiveRange.startTime,
        endTime: effectiveRange.endTime,
        shiftServiceId: selectedShift?.service.id ?? null,
      });
      toast.success(
        t('studentLibraryBooking.booking.confirmedToast', {
          code: result.qrToken,
        })
      );
      onBookingConfirmed(result);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open && Boolean(organization) && Boolean(desk)}
      onClose={() => !submitting && onClose()}
      size="md"
      title={t('studentLibraryBooking.booking.modalTitle')}
      description={t('studentLibraryBooking.booking.modalDesc')}
      footer={
        <>
          <Button variant="outline" disabled={submitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={submitting}
            disabled={!effectiveRange}
            onClick={() => void handleConfirm()}
          >
            {t('studentLibraryBooking.booking.confirmCta')}
          </Button>
        </>
      }
    >
      {organization && desk && effectiveRange && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {organization.name}
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {organization.city}
                  {organization.district ? ` / ${organization.district}` : ''}
                </div>
              </div>
              <Badge tone={displayFee > 0 ? 'info' : 'success'}>
                {displayFee > 0
                  ? `${displayFee} ₺`
                  : t('libraryAdmin.map.freeLabel')}
              </Badge>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs sm:grid-cols-3">
              <div className="flex items-center gap-1.5 text-[var(--text-primary)]">
                <Armchair className="h-4 w-4 text-[var(--accent-primary)]" />
                <span className="font-mono font-bold">{desk.seatCode}</span>
                <span className="text-[var(--text-muted)]">
                  ({desk.zoneName})
                </span>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[var(--text-primary)]">
                <Calendar className="h-4 w-4 text-[var(--accent-primary)]" />
                {reservationDate}
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[var(--text-primary)]">
                <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
                {effectiveRange.startTime}–{effectiveRange.endTime}
              </div>
            </div>

            {(desk.features ?? []).length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {desk.features.map((feat) => (
                  <Badge key={feat} tone="neutral">
                    {getFeatureLabel(feat)}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-[var(--status-success)]/30 bg-[var(--status-success)]/5 p-3 text-xs text-[var(--text-primary)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]" />
            <span>{t('studentLibraryBooking.booking.zeroDoubleBookNote')}</span>
          </div>

          {displayFee > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-[var(--status-info)]/30 bg-[var(--status-info)]/5 p-3 text-xs text-[var(--text-secondary)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-info)]" />
              <span>{t('studentLibraryBooking.booking.payAtVenueNote')}</span>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
