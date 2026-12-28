// FILE: src/pages/coach/wallet/CoachPackagesBuilderTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Layers, PlusCircle, Save, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Input,
  Modal,
  Switch,
  toast,
} from '@/components/ui';
import { dualWalletBillingService } from '@/lib/services/dual-wallet-billing.service';
import { callCoachUpsertPackageOrDiscount } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  calculateFeaturePackageMinDeduction,
  calculateStudentPackagePricing,
  DEFAULT_DUAL_WALLET_FINANCIAL_POLICY,
  resolveEffectiveDeductionParams,
  type CoachPricingOverrides,
  type DualWalletFinancialPolicy,
  type PackageFeatureFlags,
  type PackageFeatureQuotas,
  type SubscriptionFeatureCatalogItem,
  type SubscriptionPackageDefinition,
  type SubscriptionTemplateKey,
} from '@/lib/utils/dual-wallet-pricing';

export interface CoachPackagesBuilderTabProps {
  coachUid: string;
}

const INITIAL_CUSTOM_FEATURES: PackageFeatureFlags = {
  weekly_monthly_tracking: true,
  basic_exam_tracking: true,
  monthly_parent_report: true,
  institutional_detailed_exam: false,
  weekly_parent_report: false,
  auto_error_remediation_test: false,
  comprehensive_parent_report: false,
  student_parent_ai_assistant: false,
};

const INITIAL_CUSTOM_QUOTAS: PackageFeatureQuotas = {
  personalityAnalyses: 0,
  timeManagementAssistants: 0,
  supportiveOnlinePrograms: 0,
  aiQuestionQuota: 0,
  trialAiQuestionQuota: 0,
};

export function CoachPackagesBuilderTab({
  coachUid,
}: CoachPackagesBuilderTabProps) {
  const { t, formatCurrency } = useI18nStore();

  const [packages, setPackages] = useState<SubscriptionPackageDefinition[]>([]);
  const [policy, setPolicy] = useState<DualWalletFinancialPolicy>(
    DEFAULT_DUAL_WALLET_FINANCIAL_POLICY
  );
  const [catalog, setCatalog] = useState<SubscriptionFeatureCatalogItem[]>([]);
  const [overrides, setOverrides] = useState<CoachPricingOverrides>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [savingTemplateKey, setSavingTemplateKey] = useState<string | null>(null);

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customListPrice, setCustomListPrice] = useState('3500');
  const [customFeatures, setCustomFeatures] = useState<PackageFeatureFlags>(
    INITIAL_CUSTOM_FEATURES
  );
  const [customQuotas, setCustomQuotas] = useState<PackageFeatureQuotas>(
    INITIAL_CUSTOM_QUOTAS
  );
  const [isSavingCustom, setIsSavingCustom] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await dualWalletBillingService.getCoachPackagesAndPolicy(coachUid);
      setPackages(res.packages);
      setPolicy(res.globalPolicy);
      setCatalog(res.featureCatalog);
      setOverrides(res.coachOverrides);
      const drafts: Record<string, string> = {};
      for (const pkg of res.packages) {
        drafts[pkg.id] = String(pkg.listPrice);
      }
      setPriceDrafts(drafts);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [coachUid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const customMinDeduction = useMemo(
    () =>
      Math.max(
        500,
        calculateFeaturePackageMinDeduction(
          { features: customFeatures, quotas: customQuotas },
          catalog
        )
      ),
    [customFeatures, customQuotas, catalog]
  );

  const customPricingPreview = useMemo(() => {
    const eff = resolveEffectiveDeductionParams({
      templateKey: 'custom',
      customMinDeduction,
      globalPolicy: policy,
      coachOverrides: overrides,
    });
    return calculateStudentPackagePricing({
      coachOriginalPrice: Math.max(0, Number(customListPrice) || 0),
      systemDeductionRate: eff.rate,
      minSystemDeduction: eff.minSystemDeduction,
      discountPayer: policy.discountPayer,
    });
  }, [customListPrice, customMinDeduction, policy, overrides]);

  const handleSaveTemplatePrice = async (templateKey: SubscriptionTemplateKey) => {
    const parsed = Math.floor(Number(priceDrafts[templateKey] ?? 0));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast.error(t('dualWallet.invalidAmountError'));
      return;
    }
    setSavingTemplateKey(templateKey);
    try {
      await callCoachUpsertPackageOrDiscount({
        action: 'update_template_price',
        templateKey,
        listPrice: parsed,
      });
      toast.success(t('dualWallet.templatePriceSavedToast'));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSavingTemplateKey(null);
    }
  };

  const handleSaveCustomPackage = async () => {
    const parsedPrice = Math.floor(Number(customListPrice) || 0);
    if (customName.trim().length < 3) {
      toast.error(t('dualWallet.customPackageNameMinError'));
      return;
    }
    if (parsedPrice < customMinDeduction) {
      toast.error(
        t('dualWallet.priceBelowMinDeductionError', {
          min: formatCurrency(customMinDeduction),
        })
      );
      return;
    }
    setIsSavingCustom(true);
    try {
      await callCoachUpsertPackageOrDiscount({
        action: 'upsert_custom_package',
        packageData: {
          name: customName.trim(),
          description: customDesc.trim(),
          listPrice: parsedPrice,
          features: customFeatures,
          quotas: customQuotas,
        },
      });
      toast.success(t('dualWallet.customPackageSavedToast'));
      setCustomModalOpen(false);
      setCustomName('');
      setCustomDesc('');
      setCustomFeatures(INITIAL_CUSTOM_FEATURES);
      setCustomQuotas(INITIAL_CUSTOM_QUOTAS);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSavingCustom(false);
    }
  };

  const handleDeleteCustom = async (pkgId: string) => {
    try {
      await callCoachUpsertPackageOrDiscount({
        action: 'delete_custom_package',
        packageId: pkgId,
      });
      toast.success(t('dualWallet.customPackageDeletedToast'));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const templatePackages = packages.filter((p) => !p.isCustom);
  const customPackages = packages.filter((p) => p.isCustom);

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      isEmpty={packages.length === 0}
      onRetry={() => void loadData()}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Layers className="h-4 w-4 text-[var(--accent-primary)]" />
              {t('dualWallet.coachPackagesTitle')}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {t('dualWallet.coachPackagesDesc')}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<PlusCircle className="h-4 w-4" />}
            onClick={() => setCustomModalOpen(true)}
          >
            {t('dualWallet.createCustomPackageCta')}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {templatePackages.map((pkg) => {
            const tKey = pkg.templateKey as SubscriptionTemplateKey;
            const eff = resolveEffectiveDeductionParams({
              templateKey: tKey,
              globalPolicy: policy,
              coachOverrides: overrides,
            });
            const draftNum = Math.max(0, Number(priceDrafts[pkg.id] ?? pkg.listPrice) || 0);
            const preview = calculateStudentPackagePricing({
              coachOriginalPrice: draftNum,
              systemDeductionRate: eff.rate,
              minSystemDeduction: eff.minSystemDeduction,
              discountPayer: policy.discountPayer,
            });

            return (
              <Card key={pkg.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        {pkg.name}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {pkg.description}
                      </p>
                    </div>
                    {pkg.badgeText && <Badge tone="accent">{pkg.badgeText}</Badge>}
                  </div>

                  <div className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0" />
                      <span>Kişilik Analizi: {pkg.quotas.personalityAnalyses} adet</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0" />
                      <span>Zaman Yönetimi: {pkg.quotas.timeManagementAssistants} asistan</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0" />
                      <span>Online Program: {pkg.quotas.supportiveOnlinePrograms} adet</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0" />
                      <span>
                        Yapay Zeka Kotası: {pkg.quotas.aiQuestionQuota} soru / 28 gün
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
                  <Input
                    label={t('dualWallet.packageListPrice28dLabel')}
                    type="number"
                    min={eff.minSystemDeduction}
                    value={priceDrafts[pkg.id] ?? String(pkg.listPrice)}
                    onChange={(e) =>
                      setPriceDrafts((prev) => ({ ...prev, [pkg.id]: e.target.value }))
                    }
                  />
                  <div className="rounded-[var(--radius-md)] bg-[var(--bg-canvas)] p-2.5 text-xs space-y-1">
                    <div className="flex justify-between text-[var(--text-muted)]">
                      <span>28 Günlük Sistem Kesintisi:</span>
                      <span className="font-mono font-semibold text-[var(--status-warning)]">
                        {formatCurrency(preview.totalCoachDeduction)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[var(--text-primary)] font-medium">
                      <span>Tahmini Koç Net Kazancı:</span>
                      <span className="font-mono font-bold text-[var(--status-success)]">
                        {formatCurrency(preview.coachEstimatedNetMargin)}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    leftIcon={<Save className="h-3.5 w-3.5" />}
                    isSubmitting={savingTemplateKey === tKey}
                    onClick={() => void handleSaveTemplatePrice(tKey)}
                  >
                    {t('dualWallet.updatePriceCta')}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>

        {customPackages.length > 0 && (
          <Card className="p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('dualWallet.customPackagesSectionTitle')}
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {customPackages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {pkg.name}
                      </span>
                      <Badge tone="info">Özel</Badge>
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">{pkg.description}</p>
                    <div className="text-xs font-mono text-[var(--text-secondary)]">
                      Satış: {formatCurrency(pkg.listPrice)} · Taban Kesinti:{' '}
                      {formatCurrency(pkg.minSystemDeduction)} · AI:{' '}
                      {pkg.quotas.aiQuestionQuota} soru
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleDeleteCustom(pkg.id)}
                  >
                    <Trash2 className="h-4 w-4 text-[var(--status-danger)]" />
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}

        <Modal
          open={customModalOpen}
          onClose={() => {
            if (!isSavingCustom) setCustomModalOpen(false);
          }}
          title={t('dualWallet.createCustomPackageModalTitle')}
          description={t('dualWallet.createCustomPackageModalDesc')}
          size="lg"
          footer={
            <>
              <Button
                variant="outline"
                disabled={isSavingCustom}
                onClick={() => setCustomModalOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                isSubmitting={isSavingCustom}
                onClick={() => void handleSaveCustomPackage()}
              >
                {t('dualWallet.saveCustomPackageCta')}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label={t('dualWallet.customPkgNameLabel')}
                value={customName}
                placeholder="Örn: Derece Odaklı 28 Günlük Koçluk"
                onChange={(e) => setCustomName(e.target.value)}
              />
              <Input
                label={t('dualWallet.packageListPrice28dLabel')}
                type="number"
                min={customMinDeduction}
                value={customListPrice}
                onChange={(e) => setCustomListPrice(e.target.value)}
              />
            </div>

            <Input
              label={t('dualWallet.customPkgDescLabel')}
              value={customDesc}
              placeholder="Pakete dahil hizmetleri özetleyin..."
              onChange={(e) => setCustomDesc(e.target.value)}
            />

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {catalog
                .filter((item) => item.kind === 'boolean' && item.isActive)
                .map((item) => {
                  const key = item.key as keyof PackageFeatureFlags;
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)]">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Taban: {formatCurrency(item.baseMinDeduction28d)}
                        </div>
                      </div>
                      <Switch
                        checked={Boolean(customFeatures[key])}
                        onChange={(checked) =>
                          setCustomFeatures((prev) => ({ ...prev, [key]: checked }))
                        }
                      />
                    </div>
                  );
                })}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Input
                label="Kişilik Analizi"
                type="number"
                min={0}
                max={60}
                value={String(customQuotas.personalityAnalyses)}
                onChange={(e) =>
                  setCustomQuotas((q) => ({
                    ...q,
                    personalityAnalyses: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
              />
              <Input
                label="Zaman Asistanı"
                type="number"
                min={0}
                max={10}
                value={String(customQuotas.timeManagementAssistants)}
                onChange={(e) =>
                  setCustomQuotas((q) => ({
                    ...q,
                    timeManagementAssistants: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
              />
              <Input
                label="Online Program"
                type="number"
                min={0}
                max={36}
                value={String(customQuotas.supportiveOnlinePrograms)}
                onChange={(e) =>
                  setCustomQuotas((q) => ({
                    ...q,
                    supportiveOnlinePrograms: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
              />
              <Input
                label="AI Soru Kotası"
                type="number"
                min={0}
                max={500}
                value={String(customQuotas.aiQuestionQuota)}
                onChange={(e) =>
                  setCustomQuotas((q) => ({
                    ...q,
                    aiQuestionQuota: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
              />
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">
                  Özellik Bazlı Min. Sistem Kesintisi (28 Gün):
                </span>
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {formatCurrency(customMinDeduction)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">
                  Hesaplanan Sistem Kesintisi:
                </span>
                <span className="font-mono font-semibold text-[var(--status-warning)]">
                  {formatCurrency(customPricingPreview.totalCoachDeduction)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-[var(--text-primary)]">
                  Tahmini Koç Net Kazancı:
                </span>
                <span className="font-mono font-bold text-[var(--status-success)]">
                  {formatCurrency(customPricingPreview.coachEstimatedNetMargin)}
                </span>
              </div>
            </div>
          </div>
        </Modal>
      </div>
    </DataStateBoundary>
  );
}
