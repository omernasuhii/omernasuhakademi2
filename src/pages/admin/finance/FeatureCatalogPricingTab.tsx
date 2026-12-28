// FILE: src/pages/admin/finance/FeatureCatalogPricingTab.tsx
import { useCallback, useEffect, useState } from 'react';
import { Save, Sliders } from 'lucide-react';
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
import { dualWalletBillingService } from '@/lib/services/dual-wallet-billing.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  DEFAULT_DUAL_WALLET_FINANCIAL_POLICY,
  type DiscountPayerPolicy,
  type DualWalletFinancialPolicy,
  type SubscriptionFeatureCatalogItem,
} from '@/lib/utils/dual-wallet-pricing';

export interface FeatureCatalogPricingTabProps {
  onPolicySaved?: () => void;
}

export function FeatureCatalogPricingTab({
  onPolicySaved,
}: FeatureCatalogPricingTabProps) {
  const { t, formatCurrency } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const actorUid = firebaseUser?.uid ?? profile?.uid ?? 'admin';

  const [features, setFeatures] = useState<SubscriptionFeatureCatalogItem[]>([]);
  const [policy, setPolicy] = useState<DualWalletFinancialPolicy>(
    DEFAULT_DUAL_WALLET_FINANCIAL_POLICY
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [loadedFeatures, loadedPolicy] = await Promise.all([
        dualWalletBillingService.getFeatureCatalog(),
        dualWalletBillingService.getGlobalFinancialPolicy(),
      ]);
      setFeatures(loadedFeatures);
      setPolicy(loadedPolicy);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const updateFeatureField = (
    idx: number,
    patch: Partial<SubscriptionFeatureCatalogItem>
  ) => {
    setFeatures((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await dualWalletBillingService.saveAdminFeatureCatalogAndPolicy({
        actorUid,
        features,
        policy,
      });
      toast.success(t('dualWallet.adminPricingSavedToast'));
      onPolicySaved?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      isEmpty={features.length === 0}
      onRetry={() => void loadData()}
    >
      <div className="space-y-6">
        <Card className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[var(--accent-primary)]" />
                {t('dualWallet.adminGlobalPolicyTitle')}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t('dualWallet.adminGlobalPolicyDesc')}
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Save className="h-4 w-4" />}
              isSubmitting={isSaving}
              onClick={() => void handleSave()}
            >
              {t('common.save')}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              label={t('dualWallet.systemDeductionRateLabel')}
              type="number"
              min={0}
              max={100}
              value={String(policy.systemDeductionRate)}
              onChange={(e) =>
                setPolicy((p) => ({
                  ...p,
                  systemDeductionRate: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                }))
              }
            />
            <Input
              label={t('dualWallet.minBronzeLabel')}
              type="number"
              min={0}
              value={String(policy.minSystemDeductionBronze)}
              onChange={(e) =>
                setPolicy((p) => ({
                  ...p,
                  minSystemDeductionBronze: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
            <Input
              label={t('dualWallet.minSilverLabel')}
              type="number"
              min={0}
              value={String(policy.minSystemDeductionSilver)}
              onChange={(e) =>
                setPolicy((p) => ({
                  ...p,
                  minSystemDeductionSilver: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
            <Input
              label={t('dualWallet.minGoldLabel')}
              type="number"
              min={0}
              value={String(policy.minSystemDeductionGold)}
              onChange={(e) =>
                setPolicy((p) => ({
                  ...p,
                  minSystemDeductionGold: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Select
              label={t('dualWallet.discountPayerLabel')}
              value={policy.discountPayer}
              onChange={(e) =>
                setPolicy((p) => ({
                  ...p,
                  discountPayer: e.target.value as DiscountPayerPolicy,
                }))
              }
              options={[
                { value: 'system', label: t('dualWallet.discountPayerSystem') },
                { value: 'coach', label: t('dualWallet.discountPayerCoach') },
                {
                  value: 'proportional',
                  label: t('dualWallet.discountPayerProportional'),
                },
              ]}
            />
            <Input
              label={t('dualWallet.criticalBalanceLabel')}
              type="number"
              min={0}
              value={String(policy.criticalCoachBalanceThreshold)}
              onChange={(e) =>
                setPolicy((p) => ({
                  ...p,
                  criticalCoachBalanceThreshold: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
            <Input
              label={t('dualWallet.reminderDaysBeforeLabel')}
              type="number"
              min={1}
              max={14}
              value={String(policy.subscriptionDaysBeforeReminder)}
              onChange={(e) =>
                setPolicy((p) => ({
                  ...p,
                  subscriptionDaysBeforeReminder: Math.max(
                    1,
                    Math.min(14, Number(e.target.value) || 5)
                  ),
                }))
              }
            />
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('dualWallet.featureCatalogTitle')}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {t('dualWallet.featureCatalogDesc')}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {features.map((feat, idx) => (
              <div
                key={feat.key}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {feat.label}
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {feat.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge tone={feat.kind === 'quota' ? 'info' : 'neutral'}>
                      {feat.kind === 'quota'
                        ? t('dualWallet.featureKindQuota')
                        : t('dualWallet.featureKindBoolean')}
                    </Badge>
                    <Switch
                      checked={feat.isActive}
                      onChange={(checked) =>
                        updateFeatureField(idx, { isActive: checked })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label={t('dualWallet.baseDeduction28dLabel')}
                    type="number"
                    min={0}
                    value={String(feat.baseMinDeduction28d)}
                    onChange={(e) =>
                      updateFeatureField(idx, {
                        baseMinDeduction28d: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                  {feat.kind === 'quota' ? (
                    <Input
                      label={t('dualWallet.unitDeduction28dLabel', {
                        step: feat.unitStep,
                      })}
                      type="number"
                      min={0}
                      value={String(feat.unitMinDeduction28d)}
                      onChange={(e) =>
                        updateFeatureField(idx, {
                          unitMinDeduction28d: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                  ) : (
                    <div className="flex items-end pb-2 text-xs text-[var(--text-muted)]">
                      28 günlük taban: {formatCurrency(feat.baseMinDeduction28d)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </DataStateBoundary>
  );
}
