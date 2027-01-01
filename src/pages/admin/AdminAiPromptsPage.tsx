// FILE: src/pages/admin/AdminAiPromptsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  ExternalLink,
  Layers,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  ErrorState,
  Input,
  LockedState,
  SkeletonLoader,
  toast,
} from '@/components/ui';
import {
  AI_PROMPT_CATALOG,
  AI_PROMPT_CATALOG_BY_KEY,
  AI_PROMPT_CATEGORIES,
  buildDefaultAiPromptConfig,
  buildDefaultAiPromptConfigMap,
  type AiPromptCategory,
  type AiPromptConfigMap,
  type AiPromptKey,
  type AiPromptRuntimeConfig,
} from '@/lib/config/ai-prompts-catalog';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { aiPromptsAdminService } from '@/lib/services/ai-prompts-admin.service';
import { useRbacStore } from '@/lib/stores/rbac.store';
import type { AiModelPricingRule } from '@/lib/utils/hq-cost-pnl';
import { AiPromptEditorPane } from './ai-prompts/AiPromptEditorPane';

type CategoryFilter = 'all' | AiPromptCategory;

function isPromptEqual(
  a: AiPromptRuntimeConfig,
  b: AiPromptRuntimeConfig
): boolean {
  return (
    a.systemPrompt === b.systemPrompt &&
    a.primaryModel === b.primaryModel &&
    a.fallbackModel === b.fallbackModel &&
    a.temperature === b.temperature &&
    a.maxOutputTokens === b.maxOutputTokens &&
    a.isActive === b.isActive
  );
}

export function AdminAiPromptsPage({ page, onNavigate }: PageComponentProps) {
  const { checkAccess, can } = useRbacStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const canManageAi =
    accessDecision.allowed &&
    (can('admin.ai.manage') || can('admin.system.manage') || can('*'));

  const [savedPrompts, setSavedPrompts] = useState<AiPromptConfigMap>(() =>
    buildDefaultAiPromptConfigMap()
  );
  const [draftPrompts, setDraftPrompts] = useState<AiPromptConfigMap>(() =>
    buildDefaultAiPromptConfigMap()
  );
  const [financeModels, setFinanceModels] = useState<AiModelPricingRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [selectedKey, setSelectedKey] = useState<AiPromptKey>(
    AI_PROMPT_CATALOG[0].key
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  const [isConfirmSaveOpen, setIsConfirmSaveOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const loadWorkspace = useCallback(async () => {
    if (!canManageAi) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const workspace = await aiPromptsAdminService.loadWorkspace();
      setSavedPrompts(workspace.prompts);
      setDraftPrompts(workspace.prompts);
      setFinanceModels(workspace.financeModels);
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoading(false);
    }
  }, [canManageAi]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const dirtyKeys = useMemo(() => {
    const set = new Set<AiPromptKey>();
    for (const def of AI_PROMPT_CATALOG) {
      if (!isPromptEqual(draftPrompts[def.key], savedPrompts[def.key])) {
        set.add(def.key);
      }
    }
    return set;
  }, [draftPrompts, savedPrompts]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return AI_PROMPT_CATALOG.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const runtime = draftPrompts[item.key];
      return (
        item.title.toLocaleLowerCase('tr-TR').includes(q) ||
        item.shortDescription.toLocaleLowerCase('tr-TR').includes(q) ||
        item.functionName.toLocaleLowerCase('tr-TR').includes(q) ||
        runtime.primaryModel.toLocaleLowerCase('tr-TR').includes(q) ||
        (runtime.fallbackModel ?? '').toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [categoryFilter, draftPrompts, searchQuery]);

  const activeDefinition = AI_PROMPT_CATALOG_BY_KEY[selectedKey];
  const activeConfig = draftPrompts[selectedKey];

  const summaryStats = useMemo(() => {
    const activeFinanceModels = financeModels.filter((m) => m.isActive).length;
    let fallbackProtectedCount = 0;
    let customizedCount = 0;
    for (const def of AI_PROMPT_CATALOG) {
      const cfg = draftPrompts[def.key];
      if (cfg.fallbackModel) fallbackProtectedCount += 1;
      if (
        cfg.systemPrompt.trim() !== def.defaultSystemPrompt.trim() ||
        cfg.primaryModel !== def.defaultPrimaryModel ||
        cfg.fallbackModel !== def.defaultFallbackModel
      ) {
        customizedCount += 1;
      }
    }
    return {
      totalOperations: AI_PROMPT_CATALOG.length,
      activeFinanceModels,
      fallbackProtectedCount,
      customizedCount,
    };
  }, [draftPrompts, financeModels]);

  const handleUpdateSinglePrompt = (next: AiPromptRuntimeConfig) => {
    setDraftPrompts((prev) => ({
      ...prev,
      [next.key]: next,
    }));
  };

  const handleResetSingle = () => {
    const def = AI_PROMPT_CATALOG_BY_KEY[selectedKey];
    handleUpdateSinglePrompt(buildDefaultAiPromptConfig(def));
    toast.info(`"${def.title}" varsayılan değerlere döndürüldü (kaydetmeyi unutmayın).`);
  };

  const handleSaveAllConfirmed = async () => {
    setIsSaving(true);
    try {
      const persisted = await aiPromptsAdminService.savePromptConfigs(draftPrompts);
      setSavedPrompts(persisted);
      setDraftPrompts(persisted);
      setIsConfirmSaveOpen(false);
      toast.success('Tüm Yapay Zeka prompt ve model yönlendirmeleri kaydedildi.');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Yapay Zeka yapılandırmaları kaydedilemedi.';
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  if (!canManageAi) {
    return (
      <LockedState
        decision={
          accessDecision.allowed
            ? {
                allowed: false,
                reason: 'role_denied',
                lockedFeatureKey: 'admin.ai.manage',
              }
            : accessDecision
        }
        title="Yapay Zeka Prompt ve Model Yönetimi Kilitli"
      />
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            Yapay Zeka
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-3xl">
            Tüm AI asistan ve otomasyon işlemlerinin sistem promptlarını, birincil modellerini ve olası hata durumlarında otomatik devreye girecek yedek modellerini Genel Merkez Finans Merkezindeki model kodlarıyla senkronize yönetin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="ghost"
            rightIcon={<ExternalLink className="h-4 w-4" />}
            onClick={() => onNavigate('/genel-merkez/finans-merkezi')}
          >
            Finans Model Kataloğu
          </Button>
          <Button
            variant="secondary"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            loading={isLoading}
            onClick={() => void loadWorkspace()}
          >
            Yenile
          </Button>
          <Button
            variant="primary"
            leftIcon={<Save className="h-4 w-4" />}
            disabled={dirtyKeys.size === 0 || isSaving}
            loading={isSaving}
            onClick={() => setIsConfirmSaveOpen(true)}
          >
            {dirtyKeys.size > 0
              ? `Değişiklikleri Kaydet (${dirtyKeys.size})`
              : 'Kaydedildi'}
          </Button>
        </div>
      </header>

      {isLoading ? (
        <SkeletonLoader variant="card" count={4} />
      ) : loadError ? (
        <ErrorState error={loadError} onRetry={() => void loadWorkspace()} />
      ) : (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
            <Card padding="sm">
              <div className="flex items-center justify-between">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  Yönetilen AI İşlemi
                </span>
                <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
              </div>
              <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1.5">
                {summaryStats.totalOperations}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
                Öğrenci, koç, rehberlik ve otomasyon
              </p>
            </Card>

            <Card padding="sm">
              <div className="flex items-center justify-between">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  Aktif Finans Model Kodu
                </span>
                <Cpu className="h-4 w-4 text-[var(--status-info)]" />
              </div>
              <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1.5">
                {summaryStats.activeFinanceModels}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
                Genel Merkez Finans Merkezinden senkron
              </p>
            </Card>

            <Card padding="sm">
              <div className="flex items-center justify-between">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  Yedek Model Korumalı
                </span>
                <ShieldCheck className="h-4 w-4 text-[var(--status-success)]" />
              </div>
              <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1.5">
                {summaryStats.fallbackProtectedCount} / {summaryStats.totalOperations}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
                Otomatik failover aktif işlem
              </p>
            </Card>

            <Card padding="sm">
              <div className="flex items-center justify-between">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  Özelleştirilmiş Prompt
                </span>
                <Layers className="h-4 w-4 text-[var(--status-warning)]" />
              </div>
              <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1.5">
                {summaryStats.customizedCount}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
                {dirtyKeys.size > 0
                  ? `${dirtyKeys.size} kaydedilmemiş değişiklik`
                  : 'Tüm değişiklikler güncel'}
              </p>
            </Card>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <Card className="lg:col-span-4" padding="sm">
              <div className="space-y-3">
                <Input
                  placeholder="İşlem, fonksiyon veya model ara..."
                  leftAddon={<Search className="h-4 w-4" />}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className={`px-2.5 py-1 rounded-[var(--radius-md)] text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                      categoryFilter === 'all'
                        ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                        : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Tümü ({AI_PROMPT_CATALOG.length})
                  </button>
                  {AI_PROMPT_CATEGORIES.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setCategoryFilter(cat.key)}
                      className={`px-2.5 py-1 rounded-[var(--radius-md)] text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                        categoryFilter === cat.key
                          ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                          : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {filteredCatalog.length === 0 ? (
                  <EmptyState
                    title="Eşleşen AI işlemi bulunamadı"
                    description="Arama filtrenizi temizleyerek tüm AI işlemlerini görebilirsiniz."
                    actionLabel="Filtreleri Temizle"
                    onAction={() => {
                      setSearchQuery('');
                      setCategoryFilter('all');
                    }}
                  />
                ) : (
                  <div className="space-y-1.5 max-h-[680px] overflow-y-auto pr-1">
                    {filteredCatalog.map((item) => {
                      const runtime = draftPrompts[item.key];
                      const isSelected = item.key === selectedKey;
                      const isItemDirty = dirtyKeys.has(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setSelectedKey(item.key)}
                          className={`w-full text-left p-3 rounded-[var(--radius-md)] border transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)]'
                              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-elevated)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] leading-snug">
                              {item.title}
                            </span>
                            {isItemDirty && (
                              <span
                                className="h-2 w-2 rounded-full bg-[var(--status-warning)] shrink-0 mt-1.5"
                                title="Kaydedilmemiş değişiklik"
                              />
                            )}
                          </div>

                          <div className="mt-1.5 flex items-center gap-1.5 text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)] truncate">
                            <span className="truncate">{runtime.primaryModel}</span>
                            {runtime.fallbackModel && (
                              <>
                                <ArrowRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                                <span className="truncate text-[var(--text-muted)]">
                                  {runtime.fallbackModel}
                                </span>
                              </>
                            )}
                          </div>

                          {!runtime.isActive && (
                            <div className="mt-1.5">
                              <Badge tone="neutral">Varsayılan Aktif</Badge>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>

            <div className="lg:col-span-8">
              <AiPromptEditorPane
                definition={activeDefinition}
                config={activeConfig}
                financeModels={financeModels}
                isDirty={dirtyKeys.has(selectedKey)}
                isSaving={isSaving}
                onChange={handleUpdateSinglePrompt}
                onResetSingle={handleResetSingle}
                onRequestSave={() => setIsConfirmSaveOpen(true)}
                onNavigateToFinance={() =>
                  onNavigate('/genel-merkez/finans-merkezi')
                }
              />
            </div>
          </div>
        </>
      )}

      <ConfirmModal
        open={isConfirmSaveOpen}
        onClose={() => setIsConfirmSaveOpen(false)}
        onConfirm={() => void handleSaveAllConfirmed()}
        isSubmitting={isSaving}
        tone="primary"
        title="Yapay Zeka Prompt ve Model Ayarlarını Kaydet"
        description={`${dirtyKeys.size} AI işleminde yapılan prompt, birincil model ve yedek model değişiklikleri kaydedilerek sunucu tarafında etkinleştirilecek.`}
        confirmLabel="Kaydet ve Yayınla"
      />
    </div>
  );
}

export default AdminAiPromptsPage;
