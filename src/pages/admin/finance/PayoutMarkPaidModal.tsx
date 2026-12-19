// FILE: src/pages/admin/finance/PayoutMarkPaidModal.tsx
import { Button, Input, Modal, Textarea } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PayoutAccrualDoc } from '@/lib/types/domains/commerce';

interface PayoutMarkPaidModalProps {
  target: PayoutAccrualDoc | null;
  submitting: boolean;
  bankReferenceNo: string;
  adminNote: string;
  onBankRefChange: (val: string) => void;
  onAdminNoteChange: (val: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}

export function PayoutMarkPaidModal({
  target,
  submitting,
  bankReferenceNo,
  adminNote,
  onBankRefChange,
  onAdminNoteChange,
  onClose,
  onConfirm,
}: PayoutMarkPaidModalProps) {
  const { t, formatCurrency } = useI18nStore();

  return (
    <Modal
      open={Boolean(target)}
      onClose={() => !submitting && onClose()}
      title={t('adminCommerceFinance.markPaidModalTitle')}
      description={
        target
          ? `${target.payeeType} · ${formatCurrency(target.netPayableAmount)}`
          : undefined
      }
      size="sm"
      footer={
        <>
          <Button variant="outline" disabled={submitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={submitting}
            onClick={onConfirm}
          >
            {t('adminCommerceFinance.confirmMarkPaidCta')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          required
          label={t('adminCommerceFinance.bankRefLabel')}
          placeholder="EFT-2026-001492"
          value={bankReferenceNo}
          onChange={(e) => onBankRefChange(e.target.value)}
        />
        <Textarea
          label={t('adminCommerceFinance.adminNoteLabel')}
          rows={3}
          value={adminNote}
          onChange={(e) => onAdminNoteChange(e.target.value)}
        />
      </div>
    </Modal>
  );
}
