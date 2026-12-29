// FILE: src/components/admin/catalog/CatalogBulkImportTab.tsx
import {
  useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode,
} from 'react';
import {
  BookOpen, Compass, Download, FileCode2, FileSpreadsheet, Lock, Play, Sparkles, Trash2, UploadCloud, Youtube,
} from 'lucide-react';
import { Button, Card, toast } from '@/components/ui';
import { ResponsiveTabs, type ResponsiveTabItem } from '@/components/ui/ResponsiveTabs';
import {
  getCatalogImportTemplate, MAX_CATALOG_IMPORT_FILE_BYTES, triggerCatalogTemplateDownload, type CatalogImportFormat,
} from '@/lib/config/catalog-import-templates';
import { AppError } from '@/lib/services';
import {
  prepareCatalogImportPlan, runCatalogImportCommit, runCatalogImportDryRun, type AggregatedCommitResult,
  type AggregatedDryRunPreview, type CatalogImportProgressEvent, type PreparedCatalogImportPlan,
} from '@/lib/services/catalog-import-orchestrator.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CATALOG_IMPORT_DOMAINS, type CatalogImportDomain } from '@/lib/utils/legacy-data-normalizer';
import { CatalogDryRunPreviewPanel, type CatalogImportPartialFailure } from './CatalogDryRunPreviewPanel';

export interface CatalogBulkImportTabProps {
  allowedDomains?: readonly CatalogImportDomain[];
  onImportCommitted?: (result: AggregatedCommitResult) => void;
}

function extractErrorDetails(err: unknown, fallbackMessage: string): { message: string; isDigestMismatch: boolean } {
  const code = err instanceof AppError ? err.code : '';
  const message = err instanceof AppError ? err.message : err instanceof Error ? err.message : fallbackMessage;
  const isDigestMismatch = code === 'PREVIEW_DIGEST_MISMATCH' || message.includes('PREVIEW_DIGEST_MISMATCH') || message.includes('previewDigest');
  return { message, isDigestMismatch };
}

export function CatalogBulkImportTab({ allowedDomains, onImportCommitted }: CatalogBulkImportTabProps) {
  const { t, formatNumber } = useI18nStore();

  const effectiveDomains = useMemo<readonly CatalogImportDomain[]>(
    () => (allowedDomains ? CATALOG_IMPORT_DOMAINS.filter((d) => allowedDomains.includes(d)) : CATALOG_IMPORT_DOMAINS),
    [allowedDomains]
  );

  const [domain, setDomain] = useState<CatalogImportDomain>(() => effectiveDomains[0] ?? 'curriculum');
  const [format, setFormat] = useState<CatalogImportFormat>('csv');
  const [payloadText, setPayloadText] = useState('');
  const [loadedFileMeta, setLoadedFileMeta] = useState<{ name: string; sizeBytes: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [plan, setPlan] = useState<PreparedCatalogImportPlan | null>(null);
  const [preview, setPreview] = useState<AggregatedDryRunPreview | null>(null);
  const [commitResult, setCommitResult] = useState<AggregatedCommitResult | null>(null);
  const [progress, setProgress] = useState<CatalogImportProgressEvent | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDigestMismatchError, setIsDigestMismatchError] = useState(false);
  const [partialFailure, setPartialFailure] = useState<CatalogImportPartialFailure | null>(null);
  const [staleNotice, setStaleNotice] = useState(false);
  const [isLoadingMaster, setIsLoadingMaster] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isBusy = isPreviewing || isCommitting || isLoadingMaster;

  useEffect(() => {
    if (effectiveDomains.length > 0 && !effectiveDomains.includes(domain)) setDomain(effectiveDomains[0]);
  }, [domain, effectiveDomains]);

  const resetPreviewState = useCallback((markStale: boolean) => {
    setPlan(null);
    setPreview((prev) => { setStaleNotice(markStale && prev !== null); return null; });
    setCommitResult(null);
    setProgress(null);
    setErrorMessage(null);
    setIsDigestMismatchError(false);
    setPartialFailure(null);
  }, []);

  const handleDomainChange = (next: CatalogImportDomain) => { if (next !== domain && !isBusy) { setDomain(next); resetPreviewState(true); } };
  const handleFormatChange = (next: CatalogImportFormat) => { if (next !== format && !isBusy) { setFormat(next); resetPreviewState(true); } };
  const handlePayloadChange = (val: string) => { setPayloadText(val); if (loadedFileMeta) setLoadedFileMeta(null); resetPreviewState(true); };
  const handleLoadSample = () => { setPayloadText(getCatalogImportTemplate(domain, format).content); setLoadedFileMeta(null); resetPreviewState(false); };
  const handleClearAll = () => { setPayloadText(''); setLoadedFileMeta(null); if (fileInputRef.current) fileInputRef.current.value = ''; resetPreviewState(false); };

  const handleLoadFocusonMaster = useCallback(async () => {
    if (isBusy) return;
    setIsLoadingMaster(true);
    setErrorMessage(null);
    try {
      const { loadFocusonMasterCatalogPreset } = await import('@/lib/data/master-catalog/load-focuson-master-bundle');
      const preset = await loadFocusonMasterCatalogPreset(domain);
      setFormat('json');
      setPayloadText(preset.payloadText);
      setLoadedFileMeta({ name: preset.filename, sizeBytes: new Blob([preset.payloadText]).size });
      resetPreviewState(false);
      toast.success(t('catalogImport.actions.focusonMasterLoaded', { name: preset.filename }));
    } catch (err) {
      const details = extractErrorDetails(err, t('catalogImport.dropzone.readError'));
      setErrorMessage(details.message);
      toast.error(details.message);
    } finally {
      setIsLoadingMaster(false);
    }
  }, [domain, isBusy, resetPreviewState, t]);

  const processSelectedFile = useCallback(async (file: File) => {
    const lower = file.name.toLowerCase();
    const detected: CatalogImportFormat | null = lower.endsWith('.csv') ? 'csv' : lower.endsWith('.json') ? 'json' : null;
    if (!detected) { const msg = t('catalogImport.dropzone.invalidType'); setErrorMessage(msg); toast.error(msg); return; }
    if (file.size > MAX_CATALOG_IMPORT_FILE_BYTES) { const msg = t('catalogImport.dropzone.fileTooLarge'); setErrorMessage(msg); toast.error(msg); return; }
    try {
      const content = await file.text();
      setFormat(detected);
      setPayloadText(content);
      setLoadedFileMeta({ name: file.name, sizeBytes: file.size });
      resetPreviewState(false);
    } catch {
      const msg = t('catalogImport.dropzone.readError');
      setErrorMessage(msg);
      toast.error(msg);
    }
  }, [resetPreviewState, t]);

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) void processSelectedFile(f); };
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!isBusy) { const f = e.dataTransfer.files?.[0]; if (f) void processSelectedFile(f); }
  };

  const handleRunPreview = useCallback(async () => {
    if (isBusy) return;
    if (!payloadText.trim()) { setErrorMessage(t('catalogImport.textarea.emptyError')); return; }

    setIsPreviewing(true);
    setErrorMessage(null);
    setIsDigestMismatchError(false);
    setPartialFailure(null);
    setCommitResult(null);
    setStaleNotice(false);

    try {
      const nextPlan = prepareCatalogImportPlan({ domain, format, payloadText, sourceLabel: loadedFileMeta?.name ?? `${domain}-manual-${format}` });
      setPlan(nextPlan);
      setProgress({ phase: 'preview', chunkIndex: 0, totalChunks: Math.max(1, nextPlan.chunks.length), completedChunks: 0, percent: 0 });
      const dryRunResult = await runCatalogImportDryRun(nextPlan, { onProgress: setProgress });
      setPreview(dryRunResult);
    } catch (err) {
      const details = extractErrorDetails(err, t('errors.unknown_error'));
      setPreview(null);
      setErrorMessage(details.message);
      setIsDigestMismatchError(details.isDigestMismatch);
    } finally {
      setIsPreviewing(false);
      setProgress(null);
    }
  }, [domain, format, isBusy, loadedFileMeta?.name, payloadText, t]);

  const handleConfirmCommit = useCallback(async () => {
    if (!plan || !preview || isBusy) return;
    setIsCommitting(true);
    setErrorMessage(null);
    setIsDigestMismatchError(false);
    setPartialFailure(null);
    let completed = 0;
    setProgress({ phase: 'commit', chunkIndex: 0, totalChunks: Math.max(1, plan.chunks.length), completedChunks: 0, percent: 0 });

    try {
      const result = await runCatalogImportCommit(plan, preview, {
        onProgress: (ev) => { completed = ev.completedChunks; setProgress(ev); },
      });
      setCommitResult(result);
      if (result.committed) {
        toast.success(t('catalogImport.result.successSubtitle', {
          written: formatNumber(result.totals.written), created: formatNumber(result.totals.created),
          updated: formatNumber(result.totals.updated), unchanged: formatNumber(result.totals.unchanged),
        }));
      }
      onImportCommitted?.(result);
    } catch (err) {
      const details = extractErrorDetails(err, t('errors.unknown_error'));
      setErrorMessage(details.message);
      setIsDigestMismatchError(details.isDigestMismatch);
      if (plan.chunks.length > 1 && completed > 0 && completed < plan.chunks.length) {
        setPartialFailure({ completedChunks: completed, failedChunkIndex: completed + 1, totalChunks: plan.chunks.length });
      }
    } finally {
      setIsCommitting(false);
      setProgress(null);
    }
  }, [formatNumber, isBusy, onImportCommitted, plan, preview, t]);

  const domainTabs = useMemo<ResponsiveTabItem<CatalogImportDomain>[]>(() => {
    const iconMap: Record<CatalogImportDomain, ReactNode> = {
      curriculum: <BookOpen className="h-4 w-4" aria-hidden="true" />,
      youtube: <Youtube className="h-4 w-4" aria-hidden="true" />,
      tercih: <Compass className="h-4 w-4" aria-hidden="true" />,
      rag: <Sparkles className="h-4 w-4" aria-hidden="true" />,
    };
    return effectiveDomains.map((d) => ({ id: d, label: t(`catalogImport.domain.${d}`), icon: iconMap[d], disabled: isBusy }));
  }, [effectiveDomains, isBusy, t]);

  const lineCount = payloadText ? payloadText.split(/\r?\n/).length : 0;

  if (effectiveDomains.length === 0) {
    return (
      <Card variant="default" padding="md">
        <div className="flex items-start gap-3">
          <Lock className="h-5 w-5 shrink-0 text-[var(--text-muted)] mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">{t('catalogImport.errors.noDomainsTitle')}</h2>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">{t('catalogImport.errors.noDomainsBody')}</p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <ResponsiveTabs tabs={domainTabs} activeTab={domain} onChange={handleDomainChange} ariaLabel={t('catalogImport.domainSelectorAria')} variant="pills" mobileMode="scroll" idPrefix="catalog-import-domain" />
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">{t(`catalogImport.domainDesc.${domain}`)}</p>
      </div>

      <Card variant="default" padding="md">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]" role="group" aria-label={t('catalogImport.format.label')}>
              {(['csv', 'json'] as const).map((fmt) => (
                <button
                  key={fmt} type="button" disabled={isBusy} aria-pressed={format === fmt} onClick={() => handleFormatChange(fmt)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-sm)] text-[length:var(--text-xs)] font-semibold transition-colors cursor-pointer ${
                    format === fmt ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                  }`}
                >
                  {fmt === 'csv' ? <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" /> : <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />}
                  {t(`catalogImport.format.${fmt}`)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />} onClick={() => triggerCatalogTemplateDownload(domain, 'csv')}>{t('catalogImport.actions.downloadCsv')}</Button>
              <Button variant="outline" size="sm" leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />} onClick={() => triggerCatalogTemplateDownload(domain, 'json')}>{t('catalogImport.actions.downloadJson')}</Button>
              <Button variant="secondary" size="sm" disabled={isBusy} isSubmitting={isLoadingMaster} leftIcon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />} onClick={() => void handleLoadFocusonMaster()}>
                {t(isLoadingMaster ? 'catalogImport.actions.loadingFocusonMaster' : 'catalogImport.actions.loadFocusonMaster')}
              </Button>
              <Button variant="ghost" size="sm" disabled={isBusy} onClick={handleLoadSample}>{t('catalogImport.actions.loadSample')}</Button>
            </div>
          </div>

          <div
            onDragOver={(e) => { e.preventDefault(); if (!isBusy) setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-[var(--radius-md)] border border-dashed p-5 text-center transition-colors ${isDragging ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]' : 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'}`}
          >
            <input ref={fileInputRef} type="file" accept=".csv,.json,text/csv,application/json" onChange={handleFileInputChange} className="sr-only" id="catalog-import-file-input" />
            <div className="flex flex-col items-center gap-2">
              <UploadCloud className="h-6 w-6 text-[var(--text-muted)]" aria-hidden="true" />
              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">{t('catalogImport.dropzone.title')}</p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {loadedFileMeta ? t('catalogImport.dropzone.loadedFile', { name: loadedFileMeta.name, sizeKb: Math.max(1, Math.round(loadedFileMeta.sizeBytes / 1024)) }) : t('catalogImport.dropzone.subtitle')}
              </p>
              <Button variant="outline" size="sm" disabled={isBusy} onClick={() => fileInputRef.current?.click()}>{t('catalogImport.actions.selectFile')}</Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="catalog-import-payload" className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                {t('catalogImport.textarea.label', { format: format.toUpperCase() })}
              </label>
              <span className="text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
                {t('catalogImport.textarea.stats', { lines: formatNumber(lineCount), chars: formatNumber(payloadText.length) })}
              </span>
            </div>
            <textarea
              id="catalog-import-payload" rows={8} value={payloadText} disabled={isBusy}
              onChange={(e) => handlePayloadChange(e.target.value)}
              placeholder={t('catalogImport.textarea.placeholder')} spellCheck={false}
              className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-[length:var(--text-xs)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Button variant="ghost" size="sm" disabled={!payloadText || isBusy} leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />} onClick={handleClearAll}>{t('catalogImport.actions.clear')}</Button>
            <Button variant="primary" size="md" disabled={!payloadText.trim() || isBusy} isSubmitting={isPreviewing} leftIcon={<Play className="h-4 w-4" aria-hidden="true" />} onClick={() => void handleRunPreview()}>
              {t(isPreviewing ? 'catalogImport.actions.previewing' : 'catalogImport.actions.runPreview')}
            </Button>
          </div>
        </div>
      </Card>

      <CatalogDryRunPreviewPanel
        preview={preview} commitResult={commitResult} progress={progress} isPreviewing={isPreviewing} isCommitting={isCommitting}
        errorMessage={errorMessage} isDigestMismatchError={isDigestMismatchError} onConfirmCommit={() => void handleConfirmCommit()}
        onRetryPreview={() => void handleRunPreview()} onReset={handleClearAll}
        clientWarnings={plan?.clientWarnings} clientInvalidRows={plan?.clientInvalidRows} partialFailure={partialFailure} staleNotice={staleNotice}
      />
    </div>
  );
}
