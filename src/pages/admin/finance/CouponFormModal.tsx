// FILE: src/pages/admin/finance/CouponFormModal.tsx
import { Button, Input, Modal, Select, Switch } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export const APPLICABLE_TO_OPTIONS = [
  { value: 'all', label: 'Tüm Platform Tahsilatları (all)' },
  { value: 'wallet_topup', label: 'Koç Sistem Cüzdanı (wallet_topup)' },
  { value: 'b2b_subscription_invoice', label: 'B2B SaaS / Kota Paketi' },
  { value: 'platform_online_course', label: 'FocusON Akademi Online Eğitimi' },
  { value: 'platform_event', label: 'FocusON Akademi Etkinlik Bileti' },
] as const;

export interface CouponFormState {
  id?: string;
  code: string;
  name: string;
  discountType: 'percentage' | 'fixed';
  discountValue: string;
  applicableTo: string;
  maxUsage: string;
  orgId: string;
  endsAtIso: string;
  isActive: boolean;
}

interface CouponFormModalProps {
  open: boolean;
  saving: boolean;
  form: CouponFormState;
  onChange: (updater: (prev: CouponFormState) => CouponFormState) => void;
  onClose: () => void;
  onSave: () => void;
}

export function CouponFormModal({
  open,
  saving,
  form,
  onChange,
  onClose,
  onSave,
}: CouponFormModalProps) {
  const { t } = useI18nStore();

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={
        form.id
          ? t('adminCommerceFinance.editCouponTitle')
          : t('adminCommerceFinance.newCouponCta')
      }
      size="md"
      footer={
        <>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={saving}
            onClick={onSave}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            required
            label={t('adminCommerceFinance.couponCodeLabel')}
            value={form.code}
            onChange={(e) =>
              onChange((p) => ({ ...p, code: e.target.value.toUpperCase() }))
            }
            placeholder="YKS2026"
          />
          <Input
            required
            label={t('adminCommerceFinance.couponNameLabel')}
            value={form.name}
            onChange={(e) => onChange((p) => ({ ...p, name: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label={t('adminCommerceFinance.discountTypeLabel')}
            options={[
              { value: 'percentage', label: t('adminCommerceFinance.typePercentage') },
              { value: 'fixed', label: t('adminCommerceFinance.typeFixed') },
            ]}
            value={form.discountType}
            onChange={(e) =>
              onChange((p) => ({
                ...p,
                discountType: e.target.value === 'fixed' ? 'fixed' : 'percentage',
              }))
            }
          />
          <Input
            required
            type="number"
            min={1}
            label={t('adminCommerceFinance.discountValueLabel')}
            value={form.discountValue}
            onChange={(e) =>
              onChange((p) => ({ ...p, discountValue: e.target.value }))
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label={t('adminCommerceFinance.applicableToLabel')}
            options={APPLICABLE_TO_OPTIONS}
            value={form.applicableTo}
            onChange={(e) =>
              onChange((p) => ({ ...p, applicableTo: e.target.value }))
            }
          />
          <Input
            type="number"
            min={1}
            label={t('adminCommerceFinance.maxUsageLabel')}
            value={form.maxUsage}
            onChange={(e) => onChange((p) => ({ ...p, maxUsage: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label={t('adminCommerceFinance.orgScopeOptionalLabel')}
            value={form.orgId}
            onChange={(e) => onChange((p) => ({ ...p, orgId: e.target.value }))}
          />
          <Input
            type="date"
            label={t('adminCommerceFinance.endsAtOptionalLabel')}
            value={form.endsAtIso}
            onChange={(e) =>
              onChange((p) => ({ ...p, endsAtIso: e.target.value }))
            }
          />
        </div>

        <Switch
          checked={form.isActive}
          onChange={(next) => onChange((p) => ({ ...p, isActive: next }))}
          label={t('adminCommerceFinance.couponActiveSwitchLabel')}
        />
      </div>
    </Modal>
  );
}
