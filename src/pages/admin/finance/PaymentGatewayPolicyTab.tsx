// FILE: src/pages/admin/finance/PaymentGatewayPolicyTab.tsx
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Save, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Input,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import {
  commerceFinanceAdminService,
  DEFAULT_PAYMENT_GATEWAY_POLICY,
  type PaymentGatewayPolicyConfig,
} from '@/lib/services/commerce-finance-admin.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

interface PaymentGatewayPolicyTabProps {
  onPolicySaved?: () => void;
}

const SECRET_MANAGER_KEYS = [
  'PayTR Mağaza Kimliği (Secret Manager)',
  'PayTR İmza Anahtarı (Secret Manager)',
  'PayTR Tuz Anahtarı (Secret Manager)',
  'iyzico API Kimliği (Secret Manager)',
  'iyzico Güvenlik Anahtarı (Secret Manager)',
] as const;

const ALLOWED_FIRST_PARTY_ITEMS = [
  'wallet_topup',
  'b2b_subscription_invoice',
  'platform_online_course',
  'platform_event',
] as const;

export function PaymentGatewayPolicyTab({
  onPolicySaved,
}: PaymentGatewayPolicyTabProps) {
  const { t } = useI18nStore();
  const { firebaseUser } = useAuthStore();

  const [policy, setPolicy] = useState<PaymentGatewayPolicyConfig>(
    DEFAULT_PAYMENT_GATEWAY_POLICY
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const loadPolicy = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cfg =
        await commerceFinanceAdminService.getPaymentGatewayPolicyConfig();
      setPolicy(cfg);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const handleSave = async () => {
    if (!firebaseUser?.uid) return;
    setSaving(true);
    try {
      await commerceFinanceAdminService.savePaymentGatewayPolicyConfig(
        firebaseUser.uid,
        policy
      );
      toast.success(t('adminCommerceFinance.policySavedToast'));
      onPolicySaved?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      skeletonVariant="card"
      onRetry={() => void loadPolicy()}
    >
      <div className="space-y-4">
        <Card
          padding="md"
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[var(--accent-primary)]" />
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  {t('adminCommerceFinance.firstPartyScopeTitle')}
                </span>
              </div>
              <Badge tone="info" size="sm">
                {t('adminCommerceFinance.zeroCommissionBadge')}
              </Badge>
            </div>
          }
        >
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {t('adminCommerceFinance.firstPartyScopeDesc')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {ALLOWED_FIRST_PARTY_ITEMS.map((itemKey) => (
              <Badge key={itemKey} tone="success" size="sm">
                <span className="font-mono">{itemKey}</span>
              </Badge>
            ))}
          </div>
        </Card>

        <Card
          padding="md"
          header={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--status-success)]" />
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  {t('adminCommerceFinance.secretManagerTitle')}
                </span>
              </div>
              <Badge tone="success" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
                Google Cloud Secret Manager
              </Badge>
            </div>
          }
        >
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {t('adminCommerceFinance.secretManagerDesc')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {SECRET_MANAGER_KEYS.map((secretName) => (
              <Badge key={secretName} tone="neutral" size="sm">
                <span className="font-mono">{secretName}</span>
              </Badge>
            ))}
          </div>
        </Card>

        <Card
          padding="md"
          header={
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('adminCommerceFinance.gatewayPolicyTitle')}
            </h3>
          }
          footer={
            <div className="flex justify-end">
              <Button
                variant="primary"
                isSubmitting={saving}
                leftIcon={<Save className="h-4 w-4" />}
                onClick={() => void handleSave()}
              >
                {t('common.save')}
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <Switch
              checked={policy.checkoutEnabled}
              onChange={(next) =>
                setPolicy((p) => ({ ...p, checkoutEnabled: next }))
              }
              label={t('adminCommerceFinance.checkoutEnabledLabel')}
              description={t('adminCommerceFinance.checkoutEnabledDesc')}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Select
                label={t('adminCommerceFinance.activeProviderLabel')}
                options={[
                  { value: 'paytr', label: 'PayTR (iFrame / Direct)' },
                  { value: 'iyzico', label: 'iyzico (Checkout Form)' },
                  { value: 'emulator_mock', label: 'Emulator Sandbox Mock' },
                ]}
                value={policy.activeProvider}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    activeProvider:
                      e.target.value === 'iyzico'
                        ? 'iyzico'
                        : e.target.value === 'emulator_mock'
                          ? 'emulator_mock'
                          : 'paytr',
                  }))
                }
              />

              <Input
                label={t('adminCommerceFinance.merchantDisplayLabel')}
                hint={t('adminCommerceFinance.merchantDisplayHint')}
                value={policy.merchantCodeDisplay}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    merchantCodeDisplay: e.target.value,
                  }))
                }
                placeholder="FOCUSON-HQ-01"
              />

              <Input
                type="number"
                min={50}
                step={10}
                label={t('adminCommerceFinance.minWalletTopUpLabel')}
                value={String(policy.minWalletTopUpAmount)}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    minWalletTopUpAmount: Number(e.target.value) || 100,
                  }))
                }
              />
            </div>
          </div>
        </Card>
      </div>
    </DataStateBoundary>
  );
}
