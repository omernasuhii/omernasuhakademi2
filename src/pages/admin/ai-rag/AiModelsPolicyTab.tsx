// FILE: src/pages/admin/ai-rag/AiModelsPolicyTab.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Save,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  ErrorState,
  Input,
  Select,
  SkeletonLoader,
  Switch,
  toast,
} from '@/components/ui';
import {
  aiRagAdminService,
  DEFAULT_AI_SYSTEM_POLICY,
  type AiSystemPolicyConfig,
  type PromptInjectionStrictness,
} from '@/lib/services/ai-rag-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

interface AiModelsPolicyTabProps {
  onPolicySaved?: () => void;
  onNavigateToAiPrompts?: () => void;
}

const STRICTNESS_OPTIONS = [
  { value: 'low', label: 'Düşük (Yalnızca İşaretle)' },
  { value: 'balanced', label: 'Dengeli (Yüksek Riskte Uyar)' },
  { value: 'strict', label: 'Katı (Yüksek Riskte Engelle)' },
] as const;

export function AiModelsPolicyTab({
  onPolicySaved,
  onNavigateToAiPrompts,
}: AiModelsPolicyTabProps) {
  const { t } = useI18nStore();

  const [policy, setPolicy] = useState<AiSystemPolicyConfig>(
    DEFAULT_AI_SYSTEM_POLICY
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const loadPolicy = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const loaded = await aiRagAdminService.getAiSystemPolicyConfig();
      setPolicy(loaded.policy);
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const handleSaveConfirmed = async () => {
    setIsSaving(true);
    try {
      const saved = await aiRagAdminService.saveAiSystemPolicyConfig(policy);
      setPolicy(saved);
      setIsConfirmOpen(false);
      toast.success(t('adminAiRag.policySavedSuccess'));
      onPolicySaved?.();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('adminAiRag.policySaveError');
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <SkeletonLoader variant="card" count={2} />;
  }

  if (loadError) {
    return <ErrorState error={loadError} onRetry={() => void loadPolicy()} />;
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <Card
        className="xl:col-span-7"
        header={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" />
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('adminAiRag.policyCardTitle')}
              </h2>
            </div>
            <Badge tone="success" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
              {t('adminAiRag.secretManagerBadge')}
            </Badge>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminAiRag.noApiKeyInSettingsNote')}
            </p>
            <Button
              variant="primary"
              leftIcon={<Save className="h-4 w-4" />}
              onClick={() => setIsConfirmOpen(true)}
              disabled={isSaving}
            >
              {t('adminAiRag.savePolicyCta')}
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              type="number"
              min={1}
              max={500}
              label={t('adminAiRag.dailyRateLimitLabel')}
              hint="Bir kullanıcının günlük yapabileceği maksimum AI istek sayısı."
              value={String(policy.dailyRateLimitPerUser)}
              onChange={(e) =>
                setPolicy((prev) => ({
                  ...prev,
                  dailyRateLimitPerUser: Math.max(
                    1,
                    Math.min(500, Number(e.target.value) || 1)
                  ),
                }))
              }
            />
            <Select
              label={t('adminAiRag.injectionStrictnessLabel')}
              hint="Kötü niyetli prompt enjeksiyonlarına karşı sunucu koruma düzeyi."
              options={STRICTNESS_OPTIONS}
              value={policy.promptInjectionStrictness}
              onChange={(e) =>
                setPolicy((prev) => ({
                  ...prev,
                  promptInjectionStrictness: e.target
                    .value as PromptInjectionStrictness,
                }))
              }
            />
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)]">
            <Switch
              checked={policy.piiMaskingEnabled}
              onChange={(checked) =>
                setPolicy((prev) => ({ ...prev, piiMaskingEnabled: checked }))
              }
              label={t('adminAiRag.piiMaskingLabel')}
              description={t('adminAiRag.piiMaskingDesc')}
            />
          </div>
        </div>
      </Card>

      <Card
        className="xl:col-span-5"
        header={
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              Prompt, Model & Yedek Model Yönetimi
            </h2>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
            Tüm AI asistan işlemlerinin sistem promptları, Genel Merkez Finans Merkezine bağlı birincil/yedek model seçimleri, sıcaklık, çıktı token limitleri ve canlı prompt testleri artık tek merkezden <strong>Yapay Zeka</strong> sayfasında yönetilmektedir.
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            Bu ekran yalnızca RAG bilgi tabanı indeksleme, senkronizasyon kuyruğu, PII/prompt-injection güvenlik duvarı ve ham çağrı logları için ayrılmıştır.
          </p>
          {onNavigateToAiPrompts && (
            <Button
              variant="secondary"
              rightIcon={<ArrowRight className="h-4 w-4" />}
              onClick={onNavigateToAiPrompts}
            >
              Yapay Zeka Sayfasına Git
            </Button>
          )}
        </div>
      </Card>

      <ConfirmModal
        open={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={() => void handleSaveConfirmed()}
        isSubmitting={isSaving}
        tone="primary"
        title={t('adminAiRag.confirmSavePolicyTitle')}
        description={t('adminAiRag.confirmSavePolicyDesc')}
        confirmLabel={t('adminAiRag.savePolicyCta')}
      />
    </div>
  );
}
