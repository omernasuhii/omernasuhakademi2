// FILE: src/pages/admin/rbac/GlobalModuleFlagsTab.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Wrench,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  Input,
  Switch,
  toast,
} from '@/components/ui';
import { callUpdateGlobalModuleFlags } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  applyOptimisticModuleFlags,
  useModuleFlagsStore,
} from '@/lib/stores/moduleFlagsStore';
import {
  GLOBAL_MODULE_CATALOG,
  type GlobalModuleFlagsMap,
  type GlobalModuleKey,
} from '@/lib/utils/rbac-policy';

type ModuleFilterMode = 'all' | 'active' | 'maintenance';

function cloneFlags(source: GlobalModuleFlagsMap): GlobalModuleFlagsMap {
  const copy = {} as GlobalModuleFlagsMap;
  for (const item of GLOBAL_MODULE_CATALOG) {
    const entry = source[item.moduleKey];
    copy[item.moduleKey] = {
      enabled: entry?.enabled !== false,
      maintenanceMessage: entry?.maintenanceMessage ?? '',
    };
  }
  return copy;
}

function areFlagsEqual(
  a: GlobalModuleFlagsMap,
  b: GlobalModuleFlagsMap
): boolean {
  return GLOBAL_MODULE_CATALOG.every((item) => {
    const fa = a[item.moduleKey];
    const fb = b[item.moduleKey];
    const msgA = (fa?.maintenanceMessage ?? '').trim();
    const msgB = (fb?.maintenanceMessage ?? '').trim();
    return (fa?.enabled !== false) === (fb?.enabled !== false) && msgA === msgB;
  });
}

export function GlobalModuleFlagsTab() {
  const { t } = useI18nStore();
  const { flags, isLoading, loadModuleFlagsOnce, refreshModuleFlags } =
    useModuleFlagsStore();

  const [draft, setDraft] = useState<GlobalModuleFlagsMap>(() =>
    cloneFlags(flags)
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterMode, setFilterMode] = useState<ModuleFilterMode>('all');
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    void loadModuleFlagsOnce();
  }, [loadModuleFlagsOnce]);

  useEffect(() => {
    setDraft(cloneFlags(flags));
  }, [flags]);

  const isDirty = useMemo(() => !areFlagsEqual(flags, draft), [flags, draft]);

  const disabledCount = useMemo(
    () =>
      GLOBAL_MODULE_CATALOG.filter((item) => draft[item.moduleKey]?.enabled === false)
        .length,
    [draft]
  );

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return GLOBAL_MODULE_CATALOG.filter((mod) => {
      const isEnabled = draft[mod.moduleKey]?.enabled !== false;
      if (filterMode === 'active' && !isEnabled) return false;
      if (filterMode === 'maintenance' && isEnabled) return false;
      if (!q) return true;

      return (
        mod.label.toLocaleLowerCase('tr-TR').includes(q) ||
        mod.description.toLocaleLowerCase('tr-TR').includes(q) ||
        mod.moduleKey.toLowerCase().includes(q) ||
        mod.affectedRoutes.some((route) => route.toLowerCase().includes(q))
      );
    });
  }, [draft, filterMode, searchQuery]);

  const handleToggleModule = (
    moduleKey: GlobalModuleKey,
    enabled: boolean
  ): void => {
    setDraft((prev) => ({
      ...prev,
      [moduleKey]: {
        enabled,
        maintenanceMessage: prev[moduleKey]?.maintenanceMessage ?? '',
      },
    }));
  };

  const handleBulkToggle = (enabled: boolean): void => {
    setDraft((prev) => {
      const next = { ...prev };
      for (const item of GLOBAL_MODULE_CATALOG) {
        next[item.moduleKey] = {
          enabled,
          maintenanceMessage: prev[item.moduleKey]?.maintenanceMessage ?? '',
        };
      }
      return next;
    });
  };

  const handleMessageChange = (
    moduleKey: GlobalModuleKey,
    maintenanceMessage: string
  ): void => {
    setDraft((prev) => ({
      ...prev,
      [moduleKey]: {
        enabled: prev[moduleKey]?.enabled !== false,
        maintenanceMessage,
      },
    }));
  };

  const handleConfirmSave = async (): Promise<void> => {
    setIsSaving(true);
    try {
      const payloadFlags: Record<
        string,
        { enabled: boolean; maintenanceMessage: string | null }
      > = {};
      for (const item of GLOBAL_MODULE_CATALOG) {
        const entry = draft[item.moduleKey];
        const trimmedMsg = (entry?.maintenanceMessage ?? '').trim();
        payloadFlags[item.moduleKey] = {
          enabled: entry?.enabled !== false,
          maintenanceMessage: trimmedMsg.length > 0 ? trimmedMsg : null,
        };
      }

      const res = await callUpdateGlobalModuleFlags({ flags: payloadFlags });
      applyOptimisticModuleFlags(res.flags);
      await refreshModuleFlags();
      setConfirmOpen(false);
      toast.success(t('moduleFlags.saveSuccessToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-[var(--space-5)]">
      {/* Üst Özet & Kaydet Çubuğu */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Badge tone="success" size="md" dot>
            {t('moduleFlags.activeCountBadge', {
              count: GLOBAL_MODULE_CATALOG.length - disabledCount,
            })}
          </Badge>
          <Badge tone={disabledCount > 0 ? 'warning' : 'neutral'} size="md">
            {t('moduleFlags.maintenanceCountBadge', {
              count: disabledCount,
            })}
          </Badge>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            disabled={disabledCount === 0}
            onClick={() => handleBulkToggle(true)}
          >
            {t('moduleFlags.enableAllCta')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabledCount === GLOBAL_MODULE_CATALOG.length}
            onClick={() => handleBulkToggle(false)}
          >
            {t('moduleFlags.disableAllCta')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            isSubmitting={isLoading}
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => void refreshModuleFlags()}
          >
            {t('common.refresh')}
          </Button>
          {isDirty && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setDraft(cloneFlags(flags))}
            >
              {t('staffRbac.discardCta')}
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            disabled={!isDirty}
            isSubmitting={isSaving}
            leftIcon={<Save className="h-4 w-4" />}
            onClick={() => setConfirmOpen(true)}
          >
            {t('moduleFlags.saveFlagsCta')}
          </Button>
        </div>
      </div>

      {/* Arama ve Durum Filtresi */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0">
          <Input
            placeholder={t('moduleFlags.searchPlaceholder')}
            leftAddon={<Search className="h-4 w-4" />}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'all', label: t('moduleFlags.filterAll') },
              { id: 'active', label: t('moduleFlags.filterActive') },
              { id: 'maintenance', label: t('moduleFlags.filterMaintenance') },
            ] as const
          ).map((option) => (
            <Button
              key={option.id}
              variant={filterMode === option.id ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setFilterMode(option.id)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      {isDirty && (
        <div className="rounded-[var(--radius-lg)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-[var(--space-4)] py-[var(--space-3)] flex items-center gap-3">
          <AlertTriangle
            className="h-5 w-5 text-[var(--status-warning)] shrink-0"
            aria-hidden="true"
          />
          <p className="text-[length:var(--text-xs)] sm:text-[length:var(--text-sm)] text-[var(--text-primary)]">
            {t('moduleFlags.unsavedBannerText')}
          </p>
        </div>
      )}

      {/* Platform Modül & Bakım Kart Listesi */}
      {filteredModules.length === 0 ? (
        <Card variant="default" padding="lg">
          <p className="text-center text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('moduleFlags.emptySearchResult')}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-[var(--space-4)]">
          {filteredModules.map((mod) => {
            const entry = draft[mod.moduleKey];
            const isEnabled = entry?.enabled !== false;

            return (
              <Card
                key={mod.moduleKey}
                variant={isEnabled ? 'default' : 'glass'}
                padding="md"
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {isEnabled ? (
                          <Power
                            className="h-4 w-4 text-[var(--status-success)] shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <Wrench
                            className="h-4 w-4 text-[var(--status-warning)] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                          {mod.label}
                        </h3>
                        <Badge tone={isEnabled ? 'success' : 'warning'} size="sm">
                          {isEnabled
                            ? t('moduleFlags.statusActive')
                            : t('moduleFlags.statusMaintenance')}
                        </Badge>
                      </div>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                        {mod.description}
                      </p>
                    </div>

                    <Switch
                      checked={isEnabled}
                      onChange={(next) => handleToggleModule(mod.moduleKey, next)}
                    />
                  </div>

                  {/* Etkilenen Rotalar */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      {t('moduleFlags.affectedRoutesLabel')}
                    </span>
                    {mod.affectedRoutes.map((route) => (
                      <Badge key={route} tone="neutral" size="sm">
                        <code className="font-mono">{route}</code>
                      </Badge>
                    ))}
                  </div>

                  {/* Opsiyonel Bakım Mesajı */}
                  <Input
                    label={t('moduleFlags.maintenanceMessageLabel')}
                    placeholder={t('moduleFlags.maintenanceMessagePlaceholder')}
                    maxLength={240}
                    value={entry?.maintenanceMessage ?? ''}
                    onChange={(e) =>
                      handleMessageChange(mod.moduleKey, e.target.value)
                    }
                  />
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmSave()}
        title={t('moduleFlags.saveConfirmTitle')}
        description={t('moduleFlags.saveConfirmDesc', {
          disabledCount,
        })}
        confirmLabel={t('moduleFlags.saveFlagsCta')}
        isSubmitting={isSaving}
      />
    </div>
  );
}
