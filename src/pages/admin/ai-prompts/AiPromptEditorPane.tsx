// FILE: src/pages/admin/ai-prompts/AiPromptEditorPane.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Play,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Switch,
  Textarea,
  toast,
  type SelectOption,
} from '@/components/ui';
import type {
  AiPromptDefinition,
  AiPromptRuntimeConfig,
} from '@/lib/config/ai-prompts-catalog';
import {
  callTestGeminiPromptAdmin,
  type TestGeminiPromptAdminResult,
} from '@/lib/services/functions-client.service';
import type { AiModelPricingRule } from '@/lib/utils/hq-cost-pnl';

interface AiPromptEditorPaneProps {
  definition: AiPromptDefinition;
  config: AiPromptRuntimeConfig;
  financeModels: readonly AiModelPricingRule[];
  isDirty: boolean;
  isSaving: boolean;
  onChange: (next: AiPromptRuntimeConfig) => void;
  onResetSingle: () => void;
  onRequestSave: () => void;
  onNavigateToFinance: () => void;
}

function formatModelPriceSummary(model: AiModelPricingRule): string {
  const unit = model.currency === 'TRY' ? '₺' : model.currency === 'EUR' ? '€' : '$';
  return `${unit}${model.inputPricePer1M.toFixed(2)} giriş / ${unit}${model.outputPricePer1M.toFixed(2)} çıkış (1M token)`;
}

function buildDynamicModelOptions(
  financeModels: readonly AiModelPricingRule[],
  currentValue: string | null,
  excludeModelKey?: string
): SelectOption[] {
  const sorted = [...financeModels].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return a.label.localeCompare(b.label, 'tr-TR');
  });

  const options: SelectOption[] = [];
  const seenKeys = new Set<string>();

  for (const model of sorted) {
    if (excludeModelKey && model.modelKey === excludeModelKey) continue;
    seenKeys.add(model.modelKey);
    const statusSuffix = model.isActive ? '' : ' [Pasif]';
    options.push({
      value: model.modelKey,
      label: `${model.label} (${model.modelKey}) — ${formatModelPriceSummary(model)}${statusSuffix}`,
    });
  }

  if (
    currentValue &&
    currentValue !== excludeModelKey &&
    !seenKeys.has(currentValue)
  ) {
    options.unshift({
      value: currentValue,
      label: `${currentValue} (Finans kataloğunda tanımsız)`,
    });
  }

  return options;
}

export function AiPromptEditorPane({
  definition,
  config,
  financeModels,
  isDirty,
  isSaving,
  onChange,
  onResetSingle,
  onRequestSave,
  onNavigateToFinance,
}: AiPromptEditorPaneProps) {
  const [testPrompt, setTestPrompt] = useState(definition.sampleTestPrompt);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] =
    useState<TestGeminiPromptAdminResult | null>(null);

  useEffect(() => {
    setTestPrompt(definition.sampleTestPrompt);
    setTestResult(null);
  }, [definition.key, definition.sampleTestPrompt]);

  const financeModelByKey = useMemo(() => {
    const map = new Map<string, AiModelPricingRule>();
    for (const model of financeModels) {
      map.set(model.modelKey, model);
    }
    return map;
  }, [financeModels]);

  const primaryPricing = financeModelByKey.get(config.primaryModel) ?? null;
  const fallbackPricing = config.fallbackModel
    ? financeModelByKey.get(config.fallbackModel) ?? null
    : null;

  const hasMissingFinanceModel =
    !primaryPricing || (Boolean(config.fallbackModel) && !fallbackPricing);

  const primaryOptions = useMemo(
    () => buildDynamicModelOptions(financeModels, config.primaryModel),
    [financeModels, config.primaryModel]
  );

  const fallbackOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'none', label: 'Yedek Model Yok (Sadece Birincil Model)' },
      ...buildDynamicModelOptions(
        financeModels,
        config.fallbackModel,
        config.primaryModel
      ),
    ],
    [financeModels, config.fallbackModel, config.primaryModel]
  );

  const estimatedPromptTokens = Math.max(
    1,
    Math.ceil(config.systemPrompt.trim().length / 4)
  );

  const handlePrimaryModelChange = (nextPrimary: string) => {
    const nextFallback =
      config.fallbackModel === nextPrimary ? null : config.fallbackModel;
    onChange({
      ...config,
      primaryModel: nextPrimary,
      fallbackModel: nextFallback,
    });
  };

  const handleFallbackModelChange = (nextValue: string) => {
    const nextFallback =
      !nextValue || nextValue === 'none' || nextValue === config.primaryModel
        ? null
        : nextValue;
    onChange({
      ...config,
      fallbackModel: nextFallback,
    });
  };

  const handleRunLiveTest = async () => {
    const cleanPrompt = testPrompt.trim();
    if (!cleanPrompt) {
      toast.warning('Test çalıştırmak için örnek bir kullanıcı istemi girin.');
      return;
    }

    setIsTesting(true);
    try {
      const result = await callTestGeminiPromptAdmin({
        taskKind: definition.taskKind,
        modelOverride: config.primaryModel,
        fallbackModelOverride: config.fallbackModel,
        userPrompt: cleanPrompt,
        systemInstruction: config.systemPrompt,
        maxOutputTokens: config.maxOutputTokens,
        temperature: config.temperature,
      });
      setTestResult(result);
      if (result.usedFallback) {
        toast.warning(
          `Birincil model başarısız oldu; yedek model (${result.modelUsed}) devreye alındı.`
        );
      } else {
        toast.success(`Canlı test tamamlandı (${result.modelUsed}).`);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Canlı prompt testi çalıştırılamadı.';
      toast.error(msg);
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card
        header={
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                  {definition.title}
                </h2>
                <Badge tone={definition.responseFormat === 'json' ? 'info' : 'neutral'}>
                  {definition.responseFormat === 'json' ? 'JSON Çıktı' : 'Metin Çıktı'}
                </Badge>
                {isDirty && <Badge tone="warning">Kaydedilmedi</Badge>}
              </div>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {definition.shortDescription}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono">
                {definition.functionName} · {definition.featureKey}
              </p>
            </div>

            <Switch
              checked={config.isActive}
              onChange={(checked) => onChange({ ...config, isActive: checked })}
              label={config.isActive ? 'Özel Yapılandırma Aktif' : 'Varsayılana Dön'}
            />
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={onResetSingle}
              disabled={isSaving}
            >
              Bu İşlemi Varsayılana Sıfırla
            </Button>

            <Button
              variant="primary"
              leftIcon={<Save className="h-4 w-4" />}
              onClick={onRequestSave}
              loading={isSaving}
              disabled={!isDirty || isSaving}
            >
              Değişiklikleri Kaydet
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          {hasMissingFinanceModel && (
            <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--bg-surface-elevated)] p-3.5 flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5" />
                <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)] space-y-0.5">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Seçili model Genel Merkez Finans kataloğunda bulunamadı
                  </p>
                  <p>
                    Doğru token maliyet hesaplaması için model kodunu Genel Merkez Finans Merkezine ekleyin veya listedeki tanımlı bir modeli seçin.
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                onClick={onNavigateToFinance}
              >
                Finans Modellerini Aç
              </Button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Select
              label="Birincil AI Modeli"
              hint="Genel Merkez Finans Merkezindeki model kodlarından dinamik yüklenir."
              options={primaryOptions}
              value={config.primaryModel}
              onChange={(e) => handlePrimaryModelChange(e.target.value)}
            />
            <Select
              label="Yedek (Failover) AI Modeli"
              hint="Birincil model hata, zaman aşımı veya kota kısıtında otomatik devreye girer."
              options={fallbackOptions}
              value={config.fallbackModel ?? 'none'}
              onChange={(e) => handleFallbackModelChange(e.target.value)}
            />
          </div>

          <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-[length:var(--text-xs)] text-[var(--text-secondary)] tabular-nums">
              <span>
                <strong className="text-[var(--text-primary)] font-mono">
                  {config.primaryModel}
                </strong>{' '}
                {primaryPricing ? `(${formatModelPriceSummary(primaryPricing)})` : '(Fiyat tanımsız)'}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
              <span>
                <strong className="text-[var(--text-primary)] font-mono">
                  {config.fallbackModel ?? 'Yedek Yok'}
                </strong>{' '}
                {fallbackPricing
                  ? `(${formatModelPriceSummary(fallbackPricing)})`
                  : config.fallbackModel
                    ? '(Fiyat tanımsız)'
                    : ''}
              </span>
            </div>

            <Button
              variant="ghost"
              size="sm"
              rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
              onClick={onNavigateToFinance}
            >
              Model Kodlarını Yönet
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              type="number"
              step="0.05"
              min={0}
              max={1.5}
              label="Yaratıcılık (Temperature)"
              hint="0.0 deterministik, 1.5 yüksek çeşitlilik (önerilen: 0.25 – 0.45)"
              value={String(config.temperature)}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                onChange({
                  ...config,
                  temperature: Number.isFinite(parsed)
                    ? Math.max(0, Math.min(1.5, parsed))
                    : definition.defaultTemperature,
                });
              }}
            />
            <Input
              type="number"
              step="64"
              min={128}
              max={8192}
              label="Maksimum Çıktı Tokenı"
              hint="Yanıt uzunluğu üst sınırı (128 – 8192 token)"
              value={String(config.maxOutputTokens)}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                onChange({
                  ...config,
                  maxOutputTokens: Number.isFinite(parsed)
                    ? Math.max(128, Math.min(8192, Math.round(parsed)))
                    : definition.defaultMaxOutputTokens,
                });
              }}
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                Sistem Promptu (System Instruction)
              </span>
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
                {config.systemPrompt.length.toLocaleString('tr-TR')} karakter · ~
                {estimatedPromptTokens.toLocaleString('tr-TR')} token
              </span>
            </div>
            <Textarea
              rows={9}
              aria-label="Sistem Promptu"
              value={config.systemPrompt}
              onChange={(e) =>
                onChange({ ...config, systemPrompt: e.target.value })
              }
            />
            {definition.schemaContractNote && (
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] px-3 py-2">
                <strong className="text-[var(--text-primary)]">Sözleşme Notu: </strong>
                {definition.schemaContractNote}
              </p>
            )}
            {definition.placeholders.length > 0 && (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono">
                Değişkenler: {definition.placeholders.join(', ')}
              </p>
            )}
          </div>
        </div>
      </Card>

      <Card
        header={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
              <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                Canlı Prompt & Yedek Model Testi
              </h3>
            </div>
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono">
              {config.primaryModel}
              {config.fallbackModel ? ` → ${config.fallbackModel}` : ''}
            </span>
          </div>
        }
      >
        <div className="space-y-4">
          <Textarea
            label="Örnek Kullanıcı İstemi"
            rows={3}
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              Kaydetmeden önce taslak promptu ve birincil/yedek model yönlendirmesini sunucuda canlı test eder.
            </p>
            <Button
              variant="secondary"
              leftIcon={<Play className="h-4 w-4" />}
              loading={isTesting}
              onClick={() => void handleRunLiveTest()}
            >
              Testi Çalıştır
            </Button>
          </div>

          {testResult && (
            <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <Badge tone="accent">{testResult.modelUsed}</Badge>
                {testResult.usedFallback && (
                  <Badge tone="warning">
                    Yedek Model Devreye Girdi ({testResult.primaryModelFailed ?? config.primaryModel})
                  </Badge>
                )}
                <Badge tone={testResult.providerMode === 'live' ? 'success' : 'warning'}>
                  {testResult.providerMode === 'live' ? 'Canlı API' : 'Öykünücü'}
                </Badge>
                <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {testResult.latencyMs} ms · Giriş {testResult.tokenUsage.promptTokens} / Çıkış{' '}
                  {testResult.tokenUsage.completionTokens} (Toplam {testResult.tokenUsage.totalTokens}{' '}
                  token)
                </span>
                {testResult.injectionCheck.isHighRisk && (
                  <Badge tone="danger" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
                    Risk: {testResult.injectionCheck.riskScore}/100
                  </Badge>
                )}
              </div>

              <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                {testResult.text}
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
