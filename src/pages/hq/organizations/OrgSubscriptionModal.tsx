// FILE: src/pages/hq/organizations/OrgSubscriptionModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { Button, Input, Modal, Select, Switch, toast } from '@/components/ui';
import { AppError, organizationsHqService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { SUBSCRIPTION_PLAN_CODES } from '@/lib/types/constants';
import type { SubscriptionDoc } from '@/lib/types/domains/commerce';
import { toIsoDateKey } from '@/lib/utils/date';
import {
  defaultQuotaWindowDates,
  getPlanQuotaDefaults,
  getSubscriptionPlanOptions,
  getSubscriptionStatusOptions,
} from './org-ui-helpers';

export interface OrgSubscriptionModalProps {
  open: boolean;
  onClose: () => void;
  orgId: string;
  subscription: SubscriptionDoc | null;
  onSaved: () => Promise<void>;
}

export function OrgSubscriptionModal({
  open,
  onClose,
  orgId,
  subscription,
  onSaved,
}: OrgSubscriptionModalProps) {
  const { t } = useI18nStore();
  const [planCode, setPlanCode] = useState<string>(
    SUBSCRIPTION_PLAN_CODES.INSTITUTION_100
  );
  const [status, setStatus] = useState<
    'active' | 'past_due' | 'cancelled' | 'expired'
  >('active');
  const [activeStudentQuota, setActiveStudentQuota] = useState('100');
  const [productQuota, setProductQuota] = useState('20');
  const [seatQuota, setSeatQuota] = useState('0');
  const [aiQuestionQuota, setAiQuestionQuota] = useState('2500');
  const [autoRenew, setAutoRenew] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (subscription) {
      setPlanCode(subscription.planCode);
      setStatus(
        (subscription.status as
          | 'active'
          | 'past_due'
          | 'cancelled'
          | 'expired') ?? 'active'
      );
      setActiveStudentQuota(String(subscription.activeStudentQuota));
      setProductQuota(String(subscription.productQuota));
      setSeatQuota(String(subscription.seatQuota));
      setAiQuestionQuota(String(subscription.aiQuestionQuota));
      setAutoRenew(subscription.autoRenew);
      setStartsAt(
        subscription.startsAt?.toDate
          ? toIsoDateKey(subscription.startsAt.toDate())
          : defaultQuotaWindowDates().startsAt
      );
      setEndsAt(
        subscription.endsAt?.toDate
          ? toIsoDateKey(subscription.endsAt.toDate())
          : defaultQuotaWindowDates().endsAt
      );
    } else {
      const dates = defaultQuotaWindowDates();
      const defaults = getPlanQuotaDefaults(
        SUBSCRIPTION_PLAN_CODES.INSTITUTION_100
      );
      setPlanCode(SUBSCRIPTION_PLAN_CODES.INSTITUTION_100);
      setStatus('active');
      setActiveStudentQuota(String(defaults.activeStudentQuota));
      setProductQuota(String(defaults.productQuota));
      setSeatQuota(String(defaults.seatQuota));
      setAiQuestionQuota(String(defaults.aiQuestionQuota));
      setAutoRenew(true);
      setStartsAt(dates.startsAt);
      setEndsAt(dates.endsAt);
    }
  }, [open, subscription]);

  const planOptions = useMemo(() => getSubscriptionPlanOptions(t), [t]);
  const statusOptions = useMemo(() => getSubscriptionStatusOptions(t), [t]);

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await organizationsHqService.upsertOrgQuotaSubscription(orgId, {
        id: subscription?.id,
        planCode,
        status,
        activeStudentQuota: Number(activeStudentQuota) || 0,
        productQuota: Number(productQuota) || 0,
        seatQuota: Number(seatQuota) || 0,
        aiQuestionQuota: Number(aiQuestionQuota) || 0,
        autoRenew,
        startsAt,
        endsAt,
      });
      toast.success(t('hqOrganizations.subscriptionSavedToast'));
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={
        subscription
          ? t('hqOrganizations.editSubTitle')
          : t('hqOrganizations.createSubTitle')
      }
      description={t('hqOrganizations.subNoPhysicalDeleteNote')}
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
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label={t('hqOrganizations.fieldPlanCodeLabel')}
            options={planOptions}
            value={planCode}
            onChange={(e) => {
              const code = e.target.value;
              setPlanCode(code);
              if (!subscription) {
                const defaults = getPlanQuotaDefaults(code);
                setActiveStudentQuota(String(defaults.activeStudentQuota));
                setProductQuota(String(defaults.productQuota));
                setSeatQuota(String(defaults.seatQuota));
                setAiQuestionQuota(String(defaults.aiQuestionQuota));
              }
            }}
          />
          <Select
            label={t('common.status')}
            options={statusOptions}
            value={status}
            onChange={(e) =>
              setStatus(
                e.target.value as
                  | 'active'
                  | 'past_due'
                  | 'cancelled'
                  | 'expired'
              )
            }
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Input
            type="number"
            label={t('hqOrganizations.fieldStudentQuotaLabel')}
            value={activeStudentQuota}
            onChange={(e) => setActiveStudentQuota(e.target.value)}
          />
          <Input
            type="number"
            label={t('hqOrganizations.fieldProductQuotaLabel')}
            value={productQuota}
            onChange={(e) => setProductQuota(e.target.value)}
          />
          <Input
            type="number"
            label={t('hqOrganizations.fieldSeatQuotaLabel')}
            value={seatQuota}
            onChange={(e) => setSeatQuota(e.target.value)}
          />
          <Input
            type="number"
            label={t('hqOrganizations.fieldAiQuotaLabel')}
            value={aiQuestionQuota}
            onChange={(e) => setAiQuestionQuota(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <Input
            type="date"
            label={t('hqOrganizations.fieldStartsAtLabel')}
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
          />
          <Input
            type="date"
            label={t('hqOrganizations.fieldEndsAtLabel')}
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
          />
          <Switch
            label={t('hqOrganizations.fieldAutoRenewLabel')}
            checked={autoRenew}
            onChange={setAutoRenew}
          />
        </div>
      </div>
    </Modal>
  );
}
