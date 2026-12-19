// FILE: src/pages/hq/organizations/OrgSubscriptionTab.tsx
import { Input, Select, Switch } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { OrgFinancialConfig } from '@/lib/types/domains/identity';
import {
  getPlanQuotaDefaults,
  getSubscriptionPlanOptions,
  getSubscriptionStatusOptions,
} from './org-ui-helpers';

export interface OrgQuotaFieldsState {
  enabled: boolean;
  planCode: string;
  status: 'active' | 'past_due' | 'cancelled' | 'expired';
  activeStudentQuota: string;
  productQuota: string;
  seatQuota: string;
  aiQuestionQuota: string;
  autoRenew: boolean;
  startsAt: string;
  endsAt: string;
}

export interface OrgSubscriptionTabProps {
  isEditing: boolean;
  quota: OrgQuotaFieldsState;
  onQuotaChange: (next: OrgQuotaFieldsState) => void;
  financialConfig: OrgFinancialConfig;
  onFinancialChange: (next: OrgFinancialConfig) => void;
}

export function OrgSubscriptionTab({
  isEditing,
  quota,
  onQuotaChange,
  financialConfig,
  onFinancialChange,
}: OrgSubscriptionTabProps) {
  const { t } = useI18nStore();
  const planOptions = getSubscriptionPlanOptions(t);
  const subStatusOptions = getSubscriptionStatusOptions(t);

  return (
    <div className="space-y-4">
      {!isEditing && (
        <div className="space-y-3 p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <Switch
            label={t('hqOrganizations.createInitialSubToggle')}
            checked={quota.enabled}
            onChange={(enabled) => onQuotaChange({ ...quota, enabled })}
          />

          {quota.enabled && (
            <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label={t('hqOrganizations.fieldPlanCodeLabel')}
                  options={planOptions}
                  value={quota.planCode}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    const defaults = getPlanQuotaDefaults(nextCode);
                    onQuotaChange({
                      ...quota,
                      planCode: nextCode,
                      activeStudentQuota: String(defaults.activeStudentQuota),
                      productQuota: String(defaults.productQuota),
                      seatQuota: String(defaults.seatQuota),
                      aiQuestionQuota: String(defaults.aiQuestionQuota),
                    });
                  }}
                />
                <Select
                  label={t('common.status')}
                  options={subStatusOptions}
                  value={quota.status}
                  onChange={(e) =>
                    onQuotaChange({
                      ...quota,
                      status: e.target.value as OrgQuotaFieldsState['status'],
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Input
                  type="number"
                  label={t('hqOrganizations.fieldStudentQuotaLabel')}
                  value={quota.activeStudentQuota}
                  onChange={(e) =>
                    onQuotaChange({
                      ...quota,
                      activeStudentQuota: e.target.value,
                    })
                  }
                />
                <Input
                  type="number"
                  label={t('hqOrganizations.fieldProductQuotaLabel')}
                  value={quota.productQuota}
                  onChange={(e) =>
                    onQuotaChange({ ...quota, productQuota: e.target.value })
                  }
                />
                <Input
                  type="number"
                  label={t('hqOrganizations.fieldSeatQuotaLabel')}
                  value={quota.seatQuota}
                  onChange={(e) =>
                    onQuotaChange({ ...quota, seatQuota: e.target.value })
                  }
                />
                <Input
                  type="number"
                  label={t('hqOrganizations.fieldAiQuotaLabel')}
                  value={quota.aiQuestionQuota}
                  onChange={(e) =>
                    onQuotaChange({ ...quota, aiQuestionQuota: e.target.value })
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <Input
                  type="date"
                  label={t('hqOrganizations.fieldStartsAtLabel')}
                  value={quota.startsAt}
                  onChange={(e) =>
                    onQuotaChange({ ...quota, startsAt: e.target.value })
                  }
                />
                <Input
                  type="date"
                  label={t('hqOrganizations.fieldEndsAtLabel')}
                  value={quota.endsAt}
                  onChange={(e) =>
                    onQuotaChange({ ...quota, endsAt: e.target.value })
                  }
                />
                <Switch
                  label={t('hqOrganizations.fieldAutoRenewLabel')}
                  checked={quota.autoRenew}
                  onChange={(autoRenew) => onQuotaChange({ ...quota, autoRenew })}
                />
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[var(--border-subtle)] pt-3">
        <Input
          type="number"
          label={t('hqOrganizations.fieldMonthlyFeeLabel')}
          value={String(financialConfig.monthlyFee ?? 0)}
          onChange={(e) =>
            onFinancialChange({
              ...financialConfig,
              monthlyFee: Number(e.target.value) || 0,
            })
          }
        />
        <Input
          type="number"
          label={t('hqOrganizations.fieldCommissionRateLabel')}
          value={String(financialConfig.commissionRate ?? 0)}
          onChange={(e) =>
            onFinancialChange({
              ...financialConfig,
              commissionRate: Number(e.target.value) || 0,
            })
          }
        />
        <Input
          label={t('hqOrganizations.fieldIbanLabel')}
          value={financialConfig.payoutIban ?? ''}
          onChange={(e) =>
            onFinancialChange({
              ...financialConfig,
              payoutIban: e.target.value,
            })
          }
        />
      </div>
    </div>
  );
}
