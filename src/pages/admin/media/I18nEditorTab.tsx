// FILE: src/pages/admin/media/I18nEditorTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Plus, RefreshCw, Save, Sparkles } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  Input,
  Select,
  Textarea,
  toast,
} from '@/components/ui';
import {
  mediaI18nMarketingService,
  type I18nNamespaceRow,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';

interface I18nEditorTabProps {
  onDataChanged: () => Promise<void>;
}

export function I18nEditorTab({ onDataChanged }: I18nEditorTabProps) {
  const { t } = useI18nStore();
  const [locale, setLocale] = useState<'tr' | 'en'>('tr');
  const [rows, setRows] = useState<I18nNamespaceRow[]>([]);
  const [selectedNs, setSelectedNs] = useState<string>('');
  const [draftEntries, setDraftEntries] = useState<Record<string, string>>({});
  const [keyFilter, setKeyFilter] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<unknown | null>(null);

  const loadNamespaces = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await mediaI18nMarketingService.listTranslations(locale);
      setRows(list);
      const target =
        list.find((r) => r.namespace === selectedNs) ?? list[0] ?? null;
      if (target) {
        setSelectedNs(target.namespace);
        setDraftEntries({ ...target.entries });
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [locale, selectedNs]);

  useEffect(() => {
    void loadNamespaces();
  }, [loadNamespaces]);

  const activeRow = useMemo(
    () => rows.find((r) => r.namespace === selectedNs) ?? null,
    [rows, selectedNs]
  );

  const handleSelectNamespace = (row: I18nNamespaceRow) => {
    setSelectedNs(row.namespace);
    setDraftEntries({ ...row.entries });
  };

  const handleSave = async () => {
    if (!activeRow) return;
    setSaving(true);
    try {
      await mediaI18nMarketingService.saveTranslationBundle({
        locale: activeRow.locale,
        namespace: activeRow.namespace,
        entries: draftEntries,
      });
      toast.success(
        t('adminMedia.i18nSavedToast', { namespace: activeRow.namespace })
      );
      await loadNamespaces();
      await onDataChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.unknown_error'));
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFallbacks = async () => {
    setSyncing(true);
    try {
      const count =
        await mediaI18nMarketingService.syncFallbackDictionariesToFirestore(locale);
      toast.success(t('adminMedia.i18nSyncedToast', { count }));
      await loadNamespaces();
      await onDataChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.unknown_error'));
    } finally {
      setSyncing(false);
    }
  };

  const handleAddKey = () => {
    const clean = newKeyName.trim();
    if (!clean) return;
    setDraftEntries((prev) => ({
      ...prev,
      [clean]: prev[clean] ?? '',
    }));
    setNewKeyName('');
  };

  const entryKeys = useMemo(() => {
    const allKeys = Array.from(
      new Set([
        ...Object.keys(activeRow?.fallbackEntries ?? {}),
        ...Object.keys(draftEntries),
      ])
    ).sort((a, b) => a.localeCompare(b));
    const term = keyFilter.trim().toLowerCase();
    if (!term) return allKeys;
    return allKeys.filter(
      (k) =>
        k.toLowerCase().includes(term) ||
        (draftEntries[k] ?? '').toLowerCase().includes(term)
    );
  }, [activeRow, draftEntries, keyFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="w-full md:w-56">
          <Select
            label={t('adminMedia.localeLabel')}
            value={locale}
            onChange={(e) => setLocale(e.target.value === 'en' ? 'en' : 'tr')}
            options={[
              { value: 'tr', label: 'Türkçe (tr)' },
              { value: 'en', label: 'English (en)' },
            ]}
          />
        </div>
        <Button
          variant="secondary"
          onClick={() => void handleSyncFallbacks()}
          loading={syncing}
          leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
        >
          {t('adminMedia.syncFallbacksCta')}
        </Button>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={rows.length === 0}
        emptyTitle={t('adminMedia.i18nEmptyTitle')}
        emptyDescription={t('adminMedia.i18nEmptyDesc')}
        onRetry={() => void loadNamespaces()}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 space-y-2 max-h-[600px] overflow-y-auto pr-1">
            {rows.map((row) => {
              const isSelected = row.namespace === selectedNs;
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => handleSelectNamespace(row)}
                  className={`w-full text-left p-3 rounded-[var(--radius-md)] border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                      {row.namespace}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {row.missingKeys.length > 0 && (
                        <Badge tone="warning" size="sm">
                          {t('adminMedia.missingKeysBadge', {
                            count: row.missingKeys.length,
                          })}
                        </Badge>
                      )}
                      <Badge tone={row.persisted ? 'success' : 'neutral'} size="sm">
                        v{row.version}
                      </Badge>
                    </div>
                  </div>
                  <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] mt-1">
                    {Object.keys(row.entries).length} {t('adminMedia.keysCountLabel')}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 space-y-4">
            {activeRow && (
              <div className="p-4 rounded-[var(--radius-lg)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                      {activeRow.locale}_{activeRow.namespace}
                    </h3>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                      {t('adminMedia.i18nLiveCacheNote')}
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    onClick={() => void handleSave()}
                    loading={saving}
                    leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
                  >
                    {t('common.save')}
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={t('common.search')}
                    placeholder={t('adminMedia.searchKeyPlaceholder')}
                    value={keyFilter}
                    onChange={(e) => setKeyFilter(e.target.value)}
                  />
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <Input
                        label={t('adminMedia.newKeyLabel')}
                        placeholder="customKeyName"
                        value={newKeyName}
                        onChange={(e) => setNewKeyName(e.target.value)}
                      />
                    </div>
                    <Button
                      variant="secondary"
                      onClick={handleAddKey}
                      leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                    >
                      {t('adminMedia.addKeyCta')}
                    </Button>
                  </div>
                </div>

                <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                  {entryKeys.map((entryKey) => {
                    const value = draftEntries[entryKey] ?? '';
                    const isMissing = value.trim().length === 0;
                    return (
                      <div
                        key={entryKey}
                        className={`p-3 rounded-[var(--radius-md)] border ${
                          isMissing
                            ? 'border-[var(--status-warning)] bg-[var(--status-warning-soft)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                        } space-y-1.5`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[length:var(--text-xs)] font-mono font-medium text-[var(--text-primary)]">
                            {entryKey}
                          </span>
                          {isMissing ? (
                            <Badge tone="warning" size="sm">
                              <Sparkles className="h-3 w-3" aria-hidden="true" />
                              {t('adminMedia.emptyValueBadge')}
                            </Badge>
                          ) : (
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-[var(--status-success)]"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <Textarea
                          rows={2}
                          value={value}
                          onChange={(e) =>
                            setDraftEntries((prev) => ({
                              ...prev,
                              [entryKey]: e.target.value,
                            }))
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </DataStateBoundary>
    </div>
  );
}
