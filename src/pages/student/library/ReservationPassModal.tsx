// FILE: src/pages/student/library/ReservationPassModal.tsx
import React, { useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Copy,
  MapPin,
  QrCode,
} from 'lucide-react';
import { Badge, Button, Modal } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';

export interface ReservationPassDetails {
  qrToken: string;
  organizationName: string;
  organizationLocation?: string;
  seatCode: string;
  zoneName: string;
  reservationDate: string;
  startTime: string;
  endTime: string;
  status: string;
}

export interface ReservationPassModalProps {
  open: boolean;
  onClose: () => void;
  pass: ReservationPassDetails | null;
}

export const ReservationPassModal: React.FC<ReservationPassModalProps> = ({
  open,
  onClose,
  pass,
}) => {
  const { t } = useI18nStore();
  const [copied, setCopied] = useState<boolean>(false);

  const handleCopy = async (): Promise<void> => {
    if (!pass) return;
    try {
      await navigator.clipboard.writeText(pass.qrToken);
      setCopied(true);
      toast.success(t('studentLibraryBooking.pass.copiedToast'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('common.error'));
    }
  };

  return (
    <Modal
      open={open && Boolean(pass)}
      onClose={onClose}
      size="sm"
      title={t('studentLibraryBooking.pass.modalTitle')}
      description={t('studentLibraryBooking.pass.modalDesc')}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      {pass && (
        <div className="space-y-4">
          <div className="rounded-2xl border-2 border-[var(--accent-primary)]/40 bg-[var(--bg-canvas)] p-5 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]">
              <QrCode className="h-7 w-7" />
            </div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              {t('studentLibraryBooking.pass.codeLabel')}
            </p>
            <div className="mt-1 font-mono text-2xl font-extrabold tracking-widest text-[var(--text-primary)]">
              {pass.qrToken}
            </div>
            <div className="mt-3 flex justify-center">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleCopy()}
                leftIcon={
                  copied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )
                }
              >
                {copied
                  ? t('studentLibraryBooking.pass.copiedBtn')
                  : t('studentLibraryBooking.pass.copyBtn')}
              </Button>
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                {pass.organizationName}
              </span>
              <Badge tone="success">{pass.status}</Badge>
            </div>
            {pass.organizationLocation && (
              <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{pass.organizationLocation}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-2.5">
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {t('studentLibraryBooking.pass.deskLabel')}
                </div>
                <div className="font-mono font-bold text-[var(--text-primary)]">
                  {pass.seatCode} · {pass.zoneName}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {t('studentLibraryBooking.pass.dateTimeLabel')}
                </div>
                <div className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--text-primary)]">
                  <Calendar className="h-3 w-3" />
                  {pass.reservationDate}
                </div>
                <div className="inline-flex items-center gap-1 font-mono text-[var(--text-muted)]">
                  <Clock className="h-3 w-3" />
                  {pass.startTime}–{pass.endTime}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
