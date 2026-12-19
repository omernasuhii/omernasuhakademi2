// FILE: src/pages/coach/requests/CoachRequestDecisionModals.tsx
import { Button, Modal, Select, Textarea } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PrepaidTierCode } from '@/lib/types/constants';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export interface CoachRequestDecisionModalsProps {
  approveTarget: StudentProviderLinkDoc | null;
  onCloseApprove: () => void;
  approveTier: PrepaidTierCode;
  onApproveTierChange: (tier: PrepaidTierCode) => void;
  tierPrices: { bronze: number; silver: number; gold: number };
  totalAvailable: number;
  selectedFee: number;
  insufficientBalance: boolean;
  isSubmitting: boolean;
  onConfirmApprove: () => void;
  onGoToWallet: () => void;
  rejectTarget: StudentProviderLinkDoc | null;
  onCloseReject: () => void;
  rejectReason: string;
  onRejectReasonChange: (reason: string) => void;
  onConfirmReject: () => void;
}

export function CoachRequestDecisionModals({
  approveTarget,
  onCloseApprove,
  approveTier,
  onApproveTierChange,
  tierPrices,
  totalAvailable,
  selectedFee,
  insufficientBalance,
  isSubmitting,
  onConfirmApprove,
  onGoToWallet,
  rejectTarget,
  onCloseReject,
  rejectReason,
  onRejectReasonChange,
  onConfirmReject,
}: CoachRequestDecisionModalsProps) {
  const { t, formatCurrency } = useI18nStore();

  return (
    <>
      <Modal
        open={Boolean(approveTarget)}
        onClose={() => {
          if (!isSubmitting) onCloseApprove();
        }}
        title={t('coachRequests.approveModalTitle')}
        description={t('coachRequests.approveModalDesc', {
          student:
            approveTarget?.studentSnapshot?.fullName ??
            approveTarget?.studentId ??
            '',
        })}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSubmitting}
              onClick={onCloseApprove}
            >
              {t('common.cancel')}
            </Button>
            {insufficientBalance ? (
              <Button variant="secondary" onClick={onGoToWallet}>
                {t('coachRequests.topUpRedirectCta')}
              </Button>
            ) : (
              <Button
                variant="primary"
                isSubmitting={isSubmitting}
                onClick={onConfirmApprove}
              >
                {t('coachRequests.confirmApproveCta')}
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4 text-sm">
          {approveTarget?.billingModel === 'prepaid_28d_per_student' && (
            <>
              <Select
                label={t('coachRequests.selectTierLabel')}
                value={approveTier}
                onChange={(e) =>
                  onApproveTierChange(e.target.value as PrepaidTierCode)
                }
                options={[
                  {
                    value: 'bronze',
                    label: `Bronze — ${formatCurrency(tierPrices.bronze)}`,
                  },
                  {
                    value: 'silver',
                    label: `Silver — ${formatCurrency(tierPrices.silver)}`,
                  },
                  {
                    value: 'gold',
                    label: `Gold — ${formatCurrency(tierPrices.gold)}`,
                  },
                ]}
              />

              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">
                    {t('coachRequests.breakdownCurrent')}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrency(totalAvailable)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">
                    {t('coachRequests.breakdownDeduction')}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[var(--status-danger)]">
                    -{formatCurrency(selectedFee)}
                  </span>
                </div>
                <div className="pt-2 border-t border-[var(--border-subtle)] flex justify-between">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {t('coachRequests.breakdownAfter')}
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatCurrency(Math.max(0, totalAvailable - selectedFee))}
                  </span>
                </div>
              </div>

              {insufficientBalance && (
                <div className="rounded-[var(--radius-sm)] border border-[var(--status-danger)] bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--text-primary)]">
                  {t('coachRequests.insufficientBalanceNotice')}
                </div>
              )}
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => {
          if (!isSubmitting) onCloseReject();
        }}
        title={t('coachRequests.rejectModalTitle')}
        description={t('coachRequests.rejectModalDesc')}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSubmitting}
              onClick={onCloseReject}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              isSubmitting={isSubmitting}
              onClick={onConfirmReject}
            >
              {t('coachRequests.confirmRejectCta')}
            </Button>
          </>
        }
      >
        <Textarea
          label={t('coachRequests.rejectReasonLabel')}
          placeholder={t('coachRequests.rejectReasonPlaceholder')}
          rows={3}
          value={rejectReason}
          onChange={(e) => onRejectReasonChange(e.target.value)}
        />
      </Modal>
    </>
  );
}
