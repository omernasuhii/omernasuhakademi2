// FILE: src/pages/coach/wallet/LedgerEntryModal.tsx
import { useEffect, useState } from 'react';
import {
  Button,
  Input,
  Modal,
  Select,
  Textarea,
  UserSelectField,
  toast,
} from '@/components/ui';
import {
  coachFinanceService,
  resolveLedgerStatus,
} from '@/lib/services/coach-finance.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  LEDGER_PAYMENT_METHODS,
  type LedgerPaymentMethod,
} from '@/lib/types/constants';
import type { ProviderClientLedgerDoc } from '@/lib/types/domains/commerce';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export interface LedgerEntryModalProps {
  open: boolean;
  onClose: () => void;
  providerId: string;
  editingEntry: ProviderClientLedgerDoc | null;
  studentLinks: StudentProviderLinkDoc[];
  fixedStudentId?: string;
  onSaved: () => Promise<void>;
}

export function LedgerEntryModal({
  open,
  onClose,
  providerId,
  editingEntry,
  studentLinks,
  fixedStudentId,
  onSaved,
}: LedgerEntryModalProps) {
  const { t } = useI18nStore();

  const [studentId, setStudentId] = useState('');
  const [title, setTitle] = useState('');
  const [billingCycleDays, setBillingCycleDays] = useState('28');
  const [agreedAmount, setAgreedAmount] = useState('1500');
  const [paidAmount, setPaidAmount] = useState('0');
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState<LedgerPaymentMethod>(
    LEDGER_PAYMENT_METHODS.IBAN
  );
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingEntry) {
      setStudentId(editingEntry.studentId);
      setTitle(editingEntry.title);
      setBillingCycleDays(String(editingEntry.billingCycleDays));
      setAgreedAmount(String(editingEntry.agreedAmount));
      setPaidAmount(String(editingEntry.paidAmount));
      setDueDate(editingEntry.dueDate);
      setPaymentMethod(
        editingEntry.paymentMethod ?? LEDGER_PAYMENT_METHODS.IBAN
      );
      setNotes(editingEntry.notes ?? '');
    } else {
      const defaultStudent =
        fixedStudentId ?? studentLinks[0]?.studentId ?? '';
      setStudentId(defaultStudent);
      setTitle(t('coachWallet.defaultLedgerTitle'));
      setBillingCycleDays('28');
      setAgreedAmount('1500');
      setPaidAmount('0');
      setDueDate(new Date().toISOString().slice(0, 10));
      setPaymentMethod(LEDGER_PAYMENT_METHODS.IBAN);
      setNotes('');
    }
  }, [open, editingEntry, fixedStudentId, studentLinks, t]);

  const handleSave = async () => {
    const cleanTitle = title.trim();
    const cleanStudent = (fixedStudentId ?? studentId).trim();
    const parsedAgreed = Number(agreedAmount);
    const parsedPaid = Number(paidAmount);
    const parsedDays = Number(billingCycleDays);

    if (!cleanStudent || !cleanTitle || !dueDate) {
      toast.error(t('coachWallet.ledgerValidationRequired'));
      return;
    }
    if (!Number.isFinite(parsedAgreed) || parsedAgreed < 0) {
      toast.error(t('coachWallet.ledgerValidationAmount'));
      return;
    }

    const matchedLink = studentLinks.find((l) => l.studentId === cleanStudent);
    const resolvedLinkId =
      editingEntry?.linkId ?? matchedLink?.id ?? `${cleanStudent}_${providerId}_coach_independent`;

    setIsSubmitting(true);
    try {
      if (editingEntry) {
        const nextStatus = resolveLedgerStatus(parsedAgreed, parsedPaid, dueDate);
        await coachFinanceService.updateLedgerEntry(editingEntry.id, {
          title: cleanTitle,
          billingCycleDays: Math.max(1, Math.round(parsedDays || 28)),
          agreedAmount: parsedAgreed,
          paidAmount: Math.max(0, Math.min(parsedAgreed, parsedPaid || 0)),
          dueDate,
          paymentMethod,
          status: nextStatus,
          notes: notes.trim() || null,
        });
      } else {
        await coachFinanceService.createLedgerEntry({
          providerId,
          studentId: cleanStudent,
          linkId: resolvedLinkId,
          orgId: matchedLink?.orgId ?? null,
          title: cleanTitle,
          billingCycleDays: parsedDays || 28,
          agreedAmount: parsedAgreed,
          paidAmount: parsedPaid || 0,
          dueDate,
          paymentMethod,
          notes: notes.trim() || null,
        });
      }

      toast.success(t('coachWallet.ledgerSavedToast'));
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const studentOptions = studentLinks.map((l) => ({
    value: l.studentId,
    label: l.studentSnapshot?.fullName || 'Öğrenci',
  }));

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={
        editingEntry
          ? t('coachWallet.editLedgerModalTitle')
          : t('coachWallet.createLedgerModalTitle')
      }
      description={t('coachWallet.ledgerModalDesc')}
      size="md"
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!fixedStudentId && !editingEntry && (
          studentOptions.length > 0 ? (
            <Select
              label={t('coachWallet.fieldStudentLabel')}
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              options={studentOptions}
            />
          ) : (
            <UserSelectField
              label={t('coachWallet.fieldStudentLabel')}
              value={studentId}
              onChange={setStudentId}
              roleFilter="student"
              placeholder="Öğrenci seçin..."
            />
          )
        )}

        <Input
          label={t('coachWallet.fieldLedgerTitleLabel')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input
            label={t('coachWallet.fieldAgreedAmountLabel')}
            type="number"
            min={0}
            value={agreedAmount}
            onChange={(e) => setAgreedAmount(e.target.value)}
          />
          <Input
            label={t('coachWallet.fieldPaidAmountLabel')}
            type="number"
            min={0}
            value={paidAmount}
            onChange={(e) => setPaidAmount(e.target.value)}
          />
          <Input
            label={t('coachWallet.fieldCycleDaysLabel')}
            type="number"
            min={1}
            value={billingCycleDays}
            onChange={(e) => setBillingCycleDays(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label={t('coachWallet.fieldDueDateLabel')}
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
          <Select
            label={t('coachWallet.fieldPaymentMethodLabel')}
            value={paymentMethod}
            onChange={(e) =>
              setPaymentMethod(e.target.value as LedgerPaymentMethod)
            }
            options={[
              { value: LEDGER_PAYMENT_METHODS.IBAN, label: t('coachWallet.methodIban') },
              { value: LEDGER_PAYMENT_METHODS.CASH, label: t('coachWallet.methodCash') },
              {
                value: LEDGER_PAYMENT_METHODS.CARD_EXTERNAL,
                label: t('coachWallet.methodCardExternal'),
              },
              { value: LEDGER_PAYMENT_METHODS.OTHER, label: t('coachWallet.methodOther') },
            ]}
          />
        </div>

        <Textarea
          label={t('coachWallet.fieldNotesLabel')}
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
    </Modal>
  );
}
