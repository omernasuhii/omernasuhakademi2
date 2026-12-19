// FILE: src/pages/admin/ai-rag/AiModelsPolicyTab.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Play,
  Save,
  ShieldAlert,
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
  Textarea,
  toast,
} from '@/components/ui';
import {
  aiRagAdminService,
  DEFAULT_AI_SYSTEM_POLICY,
  type AiSystemPolicyConfig,
  type PromptInjectionStrictness,
} from '@/lib/services/ai-rag-admin.service';
import {
  callTestGeminiPromptAdmin,
  type AiTaskKind,
  type GeminiModelOption,
  type TestGeminiPromptAdminResult,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

interface AiModelsPolicyTabProps {
  onPolicySaved?: () => void;
  onPromptTested?: () => void;
}

const MODEL_OPTIONS = [
  { value: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Hızlı & Düşük Maliyet)' },
  { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Derin Muhakeme & Analiz)' },
] as const;

const TASK_KIND_OPTIONS = [
  { value: 'fast_chat', label: 'Hızlı Sohbet (fast_chat)' },
  { value: 'rag_summary', label: 'RAG Özetleme (rag_summary)' },
  { value: 'vision_solve', label: 'Görsel Soru Çözümü (vision_solve)' },
  { value: 'deep_analysis', label: 'Derin Analiz (deep_analysis)' },
] as const;

const STRICTNESS_OPTIONS = [
  { value: 'low', label: 'Düşük (Yalnızca İşaretle)' },
  { value: 'balanced', label: 'Dengeli (Yüksek Riskte Uyar)' },
  { value: 'strict', label: 'Katı (Yüksek Riskte Engelle)' },
] as const;

export function AiModelsPolicyTab({
  onPolicySaved,
  onPromptTested,
}: AiModelsPolicyTabProps) {
  const { t } = useI18nStore();

  const [policy, setPolicy] = useState<AiSystemPolicyConfig>(
    DEFAULT_AI_SYSTEM_POLICY
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [testTaskKind, setTestTaskKind] = useState<AiTaskKind>('fast_chat');
  const [testModelOverride, setTestModelOverride] = useState<string>('auto');
  const [testPrompt, setTestPrompt] = useState(
    'Bir TYT öğrencisi matematik denemelerinde süre yetiştiremiyor. Kısa ve uygulanabilir 3 öneri ver.'
  );
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] =
    useState<TestGeminiPromptAdminResult | null>(null);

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

  const handleTaskModelChange = (
    task: AiTaskKind,
    nextModel: GeminiModelOption
  ) => {
    setPolicy((prev) => ({
      ...prev,
      modelByTask: {
        ...prev.modelByTask,
        [task]: nextModel,
      },
    }));
  };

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

  const handleRunLiveTest = async () => {
    const cleanPrompt = testPrompt.trim();
    if (!cleanPrompt) {
      toast.warning(t('adminAiRag.testPromptRequired'));
      return;
    }

    setIsTesting(true);
    try {
      const override: GeminiModelOption | null =
        testModelOverride === 'gemini-2.5-flash' ||
        testModelOverride === 'gemini-2.5-pro'
          ? testModelOverride
          : null;

      const result = await callTestGeminiPromptAdmin({
        taskKind: testTaskKind,
        modelOverride: override,
        userPrompt: cleanPrompt,
        systemInstruction: policy.pedagogicalSystemInstruction,
        maxOutputTokens: policy.maxOutputTokens,
        temperature: policy.temperature,
      });

      setTestResult(result);
      toast.success(
        result.providerMode === 'emulator_stub'
          ? t('adminAiRag.testEmulatorStubSuccess')
          : t('adminAiRag.testLiveSuccess')
      );
      onPromptTested?.();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('adminAiRag.testFailed');
      toast.error(msg);
    } finally {
      setIsTesting(false);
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
              <Bot className="h-4 w-4 text-[var(--accent-primary)]" />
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
            <Select
              label={t('adminAiRag.modelFastChatLabel')}
              options={MODEL_OPTIONS}
              value={policy.modelByTask.fast_chat}
              onChange={(e) =>
                handleTaskModelChange(
                  'fast_chat',
                  e.target.value as GeminiModelOption
                )
              }
            />
            <Select
              label={t('adminAiRag.modelRagSummaryLabel')}
              options={MODEL_OPTIONS}
              value={policy.modelByTask.rag_summary}
              onChange={(e) =>
                handleTaskModelChange(
                  'rag_summary',
                  e.target.value as GeminiModelOption
                )
              }
            />
            <Select
              label={t('adminAiRag.modelVisionSolveLabel')}
              options={MODEL_OPTIONS}
              value={policy.modelByTask.vision_solve}
              onChange={(e) =>
                handleTaskModelChange(
                  'vision_solve',
                  e.target.value as GeminiModelOption
                )
              }
            />
            <Select
              label={t('adminAiRag.modelDeepAnalysisLabel')}
              options={MODEL_OPTIONS}
              value={policy.modelByTask.deep_analysis}
              onChange={(e) =>
                handleTaskModelChange(
                  'deep_analysis',
                  e.target.value as GeminiModelOption
                )
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              type="number"
              min={128}
              max={8192}
              label={t('adminAiRag.maxOutputTokensLabel')}
              value={String(policy.maxOutputTokens)}
              onChange={(e) =>
                setPolicy((prev) => ({
                  ...prev,
                  maxOutputTokens: Number(e.target.value) || 1024,
                }))
              }
            />
            <Input
              type="number"
              step="0.1"
              min={0}
              max={1.5}
              label={t('adminAiRag.temperatureLabel')}
              value={String(policy.temperature)}
              onChange={(e) =>
                setPolicy((prev) => ({
                  ...prev,
                  temperature: Number(e.target.value) || 0,
                }))
              }
            />
            <Input
              type="number"
              min={1}
              max={500}
              label={t('adminAiRag.dailyRateLimitLabel')}
              value={String(policy.dailyRateLimitPerUser)}
              onChange={(e) =>
                setPolicy((prev) => ({
                  ...prev,
                  dailyRateLimitPerUser: Number(e.target.value) || 1,
                }))
              }
            />
          </div>

          <Textarea
            label={t('adminAiRag.systemInstructionLabel')}
            hint={t('adminAiRag.systemInstructionHint')}
            rows={4}
            value={policy.pedagogicalSystemInstruction}
            onChange={(e) =>
              setPolicy((prev) => ({
                ...prev,
                pedagogicalSystemInstruction: e.target.value,
              }))
            }
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-subtle)]">
            <Switch
              checked={policy.piiMaskingEnabled}
              onChange={(checked) =>
                setPolicy((prev) => ({ ...prev, piiMaskingEnabled: checked }))
              }
              label={t('adminAiRag.piiMaskingLabel')}
              description={t('adminAiRag.piiMaskingDesc')}
            />
            <Select
              label={t('adminAiRag.injectionStrictnessLabel')}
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
        </div>
      </Card>

      <Card
        className="xl:col-span-5"
        header={
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('adminAiRag.liveTestCardTitle')}
            </h2>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label={t('adminAiRag.testTaskKindLabel')}
              options={TASK_KIND_OPTIONS}
              value={testTaskKind}
              onChange={(e) => setTestTaskKind(e.target.value as AiTaskKind)}
            />
            <Select
              label={t('adminAiRag.testModelOverrideLabel')}
              options={[
                { value: 'auto', label: t('adminAiRag.modelAutoRoute') },
                ...MODEL_OPTIONS,
              ]}
              value={testModelOverride}
              onChange={(e) => setTestModelOverride(e.target.value)}
            />
          </div>

          <Textarea
            label={t('adminAiRag.testPromptLabel')}
            rows={4}
            value={testPrompt}
            onChange={(e) => setTestPrompt(e.target.value)}
          />

          <Button
            variant="primary"
            className="w-full"
            leftIcon={<Play className="h-4 w-4" />}
            loading={isTesting}
            onClick={() => void handleRunLiveTest()}
          >
            {t('adminAiRag.runTestCta')}
          </Button>

          {testResult && (
            <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="accent">{testResult.modelUsed}</Badge>
                <Badge
                  tone={
                    testResult.providerMode === 'live' ? 'success' : 'warning'
                  }
                >
                  {testResult.providerMode === 'live'
                    ? t('adminAiRag.modeLive')
                    : t('adminAiRag.modeEmulatorStub')}
                </Badge>
                <Badge tone="neutral">{testResult.latencyMs} ms</Badge>
                <Badge tone="info">
                  {testResult.tokenUsage.totalTokens} token
                </Badge>
                {testResult.injectionCheck.isHighRisk && (
                  <Badge
                    tone="danger"
                    icon={<ShieldAlert className="h-3.5 w-3.5" />}
                  >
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
