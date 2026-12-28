// FILE: src/pages/coach/requests/CoachRequestDecisionModals.tsx
import { CheckCircle2, Lock } from 'lucide-react';
import { Badge, Button, Modal, Textarea } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export interface CoachRequestDecisionModalsProps {
  approveTarget: StudentProviderLinkDoc | null;
  onCloseApprove: () => void;
  isSubmitting: boolean;
  onConfirmApprove: () => void;
  rejectTarget: StudentProviderLinkDoc | null;
  onCloseReject: () => void;
  rejectReason: string;
  onRejectReasonChange: (reason: string) => void;
  onConfirmReject: () => void;
}

export function CoachRequestDecisionModals({
  approveTarget,
  onCloseApprove,
  isSubmitting,
  onConfirmApprove,
  rejectTarget,
  onCloseReject,
  rejectReason,
  onRejectReasonChange,
  onConfirmReject,
}: CoachRequestDecisionModalsProps) {
  const { t } = useI18nStore();

  const studentName =
    approveTarget?.studentSnapshot?.fullName ||
    t('coachRequests.studentFallback');
  const isOrganizationLink = approveTarget?.contextType === 'organization';

  return (
    <>
      <Modal
        open={Boolean(approveTarget)}
        onClose={() => {
          if (!isSubmitting) onCloseApprove();
        }}
        title={t('coachRequests.approveModalTitle')}
        description={t('coachRequests.approveModalDesc', {
          student: studentName,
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
            <Button
              variant="primary"
              isSubmitting={isSubmitting}
              onClick={onConfirmApprove}
            >
              {t('coachRequests.confirmApproveCta')}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/35 bg-[var(--status-success-soft)]/50 p-3.5 flex items-start gap-2.5">
            <CheckCircle2
              className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-[var(--text-primary)]">
                  {t('coachRequests.freeApprovalHeadline')}
                </span>
                <Badge tone="success" size="sm">
                  0 ₺
                </Badge>
              </div>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {t('coachRequests.freeApprovalSubnote')}
              </p>
            </div>
          </div>

          {!isOrganizationLink && (
            <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/35 bg-[var(--status-warning-soft)]/40 p-3.5 flex items-start gap-2.5">
              <Lock
                className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {t('coachRequests.subscriptionGateNotice')}
              </p>
            </div>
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
