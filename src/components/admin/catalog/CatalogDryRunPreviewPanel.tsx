// FILE: src/components/admin/catalog/CatalogDryRunPreviewPanel.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Database, Info, RefreshCw, RotateCcw, ShieldAlert,
} from 'lucide-react';
import { Button, Card } from '@/components/ui';
import type {
  AggregatedCommitResult, AggregatedDryRunPreview, CatalogImportProgressEvent,
} from '@/lib/services/catalog-import-orchestrator.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CatalogRowIssue, ImportRowIssue } from '@/lib/utils/legacy-data-normalizer';

export interface CatalogImportPartialFailure { completedChunks: number; failedChunkIndex: number; totalChunks: number; }

export interface CatalogDryRunPreviewPanelProps {
  preview: AggregatedDryRunPreview | null;
  commitResult: AggregatedCommitResult | null;
  progress: CatalogImportProgressEvent | null;
  isPreviewing: boolean;
  isCommitting: boolean;
  errorMessage: string | null;
  isDigestMismatchError: boolean;
  onConfirmCommit: () => void;
  onRetryPreview: () => void;
  onReset: () => void;
  clientWarnings?: ReadonlyArray<ImportRowIssue | CatalogRowIssue>;
  clientInvalidRows?: ReadonlyArray<ImportRowIssue | CatalogRowIssue>;
  partialFailure?: CatalogImportPartialFailure | null;
  staleNotice?: boolean;
}

interface SampleRowItem { kind: 'create' | 'update'; collectionName: string; id: string; label: string; }
const KPI_TONE = { success: 'text-[var(--status-success)]', accent: 'text-[var(--accent-primary)]', muted: 'text-[var(--text-primary)]', danger: 'text-[var(--status-danger)]' } as const;

function KpiBox({ label, value, tone }: { label: string; value: string; tone: keyof typeof KPI_TONE }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
      <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">{label}</p>
      <p className={`mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums ${KPI_TONE[tone]}`}>{value}</p>
    </div>
  );
}

export function CatalogDryRunPreviewPanel({
  preview, commitResult, progress, isPreviewing, isCommitting, errorMessage, isDigestMismatchError,
  onConfirmCommit, onRetryPreview, onReset, clientWarnings = [], clientInvalidRows = [], partialFailure = null, staleNotice = false,
}: CatalogDryRunPreviewPanelProps) {
  const { t, formatNumber } = useI18nStore();
  const [confirmed, setConfirmed] = useState(false);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);

  useEffect(() => { setConfirmed(false); }, [preview]);

  const sampleItems = useMemo<SampleRowItem[]>(() => {
    if (!preview) return [];
    const list: SampleRowItem[] = [];
    for (const col of preview.collections) {
      for (const item of col.sampleCreates) if (list.length < 20) list.push({ kind: 'create', collectionName: col.collectionName, ...item });
      for (const item of col.sampleUpdates) if (list.length < 20) list.push({ kind: 'update', collectionName: col.collectionName, ...item });
    }
    return list;
  }, [preview]);

  const totalIssueCount = clientInvalidRows.length + clientWarnings.length + (preview?.issues.length ?? 0);
  const isBusy = isPreviewing || isCommitting;
  const totalInvalidDisplay = (preview?.totals.invalid ?? 0) + clientInvalidRows.length;
  const hasPendingWrites = preview !== null && preview.totals.toCreate + preview.totals.toUpdate > 0;
  const collectionLabel = (name: string) => { const k = `catalogImport.collection.${name}`; const v = t(k); return v === k ? name : v; };

  return (
    <section className="space-y-4" aria-live="polite">
      {isBusy && progress && (
        <Card variant="default" padding="md">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3 text-[length:var(--text-sm)]">
              <span className="font-medium text-[var(--text-primary)]">
                {t(progress.phase === 'preview' ? 'catalogImport.progress.previewing' : 'catalogImport.progress.committing', { completed: progress.completedChunks, total: progress.totalChunks, percent: progress.percent })}
              </span>
              <span className="font-semibold tabular-nums text-[var(--accent-primary)]">%{progress.percent}</span>
            </div>
            <div role="progressbar" aria-label={t('catalogImport.progress.label')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} className="h-2 w-full overflow-hidden rounded-[var(--radius-full)] bg-[var(--bg-elevated)]">
              <div className="h-full rounded-[var(--radius-full)] bg-[var(--accent-primary)] transition-[width] duration-200" style={{ width: `${Math.min(100, Math.max(4, progress.percent))}%` }} />
            </div>
          </div>
        </Card>
      )}

      {(errorMessage || isDigestMismatchError || partialFailure) && (
        <div role="alert" className="rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--status-danger-soft)] p-4 space-y-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 shrink-0 text-[var(--status-danger)] mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-1 flex-1">
              <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t(isDigestMismatchError ? 'catalogImport.errors.digestMismatchTitle' : partialFailure ? 'catalogImport.errors.partialCommitTitle' : 'catalogImport.errors.genericTitle')}
              </h3>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {isDigestMismatchError ? t('catalogImport.errors.digestMismatchBody') : partialFailure ? t('catalogImport.errors.partialCommitBody', { completed: partialFailure.completedChunks, total: partialFailure.totalChunks, failed: partialFailure.failedChunkIndex }) : errorMessage}
              </p>
              {partialFailure && errorMessage && <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">{errorMessage}</p>}
            </div>
          </div>
          <Button variant="primary" size="sm" disabled={isBusy} leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />} onClick={onRetryPreview}>{t('catalogImport.actions.retryPreview')}</Button>
        </div>
      )}

      {commitResult && (
        <Card variant="default" padding="md">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--status-success)] mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">{t(commitResult.committed ? 'catalogImport.result.successTitle' : 'catalogImport.result.noChangesTitle')}</h3>
                  <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                    {t('catalogImport.result.successSubtitle', { written: formatNumber(commitResult.totals.written), created: formatNumber(commitResult.totals.created), updated: formatNumber(commitResult.totals.updated), unchanged: formatNumber(commitResult.totals.unchanged) })}
                  </p>
                </div>
              </div>
              <Button variant="outline" size="sm" leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />} onClick={onReset}>{t('catalogImport.actions.reset')}</Button>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiBox label={t('catalogImport.kpi.created')} value={formatNumber(commitResult.totals.created)} tone="success" />
              <KpiBox label={t('catalogImport.kpi.updated')} value={formatNumber(commitResult.totals.updated)} tone="accent" />
              <KpiBox label={t('catalogImport.kpi.unchanged')} value={formatNumber(commitResult.totals.unchanged)} tone="muted" />
              <KpiBox label={t('catalogImport.kpi.invalid')} value={formatNumber(commitResult.totals.invalid)} tone={commitResult.totals.invalid > 0 ? 'danger' : 'muted'} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              <span>{t('catalogImport.result.cacheCleared')}</span>
              {commitResult.auditLogIds.length > 0 && <span className="font-mono text-[var(--text-muted)]">{t('catalogImport.result.auditLogLabel')}: {commitResult.auditLogIds.slice(0, 3).join(', ')}</span>}
            </div>
          </div>
        </Card>
      )}

      {!preview && !commitResult && !isBusy && !errorMessage && (
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 space-y-2">
          {staleNotice && (
            <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-medium text-[var(--status-warning)]">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /><span>{t('catalogImport.staleNotice')}</span>
            </div>
          )}
          <div className="flex items-start gap-3">
            <Database className="h-5 w-5 shrink-0 text-[var(--text-muted)] mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">{t('catalogImport.emptyPreview.title')}</p>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">{t('catalogImport.emptyPreview.body')}</p>
            </div>
          </div>
        </div>
      )}

      {preview && !commitResult && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiBox label={t('catalogImport.kpi.toCreate')} value={formatNumber(preview.totals.toCreate)} tone="success" />
            <KpiBox label={t('catalogImport.kpi.toUpdate')} value={formatNumber(preview.totals.toUpdate)} tone="accent" />
            <KpiBox label={t('catalogImport.kpi.unchanged')} value={formatNumber(preview.totals.unchanged)} tone="muted" />
            <KpiBox label={t('catalogImport.kpi.invalid')} value={formatNumber(totalInvalidDisplay)} tone={totalInvalidDisplay > 0 ? 'danger' : 'muted'} />
          </div>

          {preview.collections.length > 0 && (
            <Card variant="default" padding="md">
              <h3 className="mb-3 text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">{t('catalogImport.table.title')}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[length:var(--text-sm)]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="py-2 pr-3 font-semibold">{t('catalogImport.table.collection')}</th>
                      <th className="py-2 px-2 text-right font-semibold">{t('catalogImport.table.toCreate')}</th>
                      <th className="py-2 px-2 text-right font-semibold">{t('catalogImport.table.toUpdate')}</th>
                      <th className="py-2 px-2 text-right font-semibold">{t('catalogImport.table.unchanged')}</th>
                      <th className="py-2 px-2 text-right font-semibold">{t('catalogImport.table.invalid')}</th>
                      <th className="py-2 pl-2 text-right font-semibold">{t('catalogImport.table.total')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {preview.collections.map((col) => (
                      <tr key={col.collectionName} className="hover:bg-[var(--bg-surface-hover)]">
                        <td className="py-2 pr-3"><span className="font-medium text-[var(--text-primary)] block">{collectionLabel(col.collectionName)}</span><span className="font-mono text-[length:var(--text-xs)] text-[var(--text-muted)]">{col.collectionName}</span></td>
                        <td className="py-2 px-2 text-right tabular-nums font-medium text-[var(--status-success)]">{formatNumber(col.summary.toCreate)}</td>
                        <td className="py-2 px-2 text-right tabular-nums font-medium text-[var(--accent-primary)]">{formatNumber(col.summary.toUpdate)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">{formatNumber(col.summary.unchanged)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-[var(--status-danger)]">{formatNumber(col.summary.invalid)}</td>
                        <td className="py-2 pl-2 text-right tabular-nums font-semibold text-[var(--text-primary)]">{formatNumber(col.summary.totalIncoming)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {sampleItems.length > 0 && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <button type="button" aria-expanded={samplesOpen} onClick={() => setSamplesOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer">
                <span>{t('catalogImport.samples.title', { count: sampleItems.length })}</span>
                {samplesOpen ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
              </button>
              {samplesOpen && (
                <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] px-4">
                  {sampleItems.map((item) => (
                    <li key={`${item.kind}-${item.collectionName}-${item.id}`} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[length:var(--text-xs)]">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className={`font-semibold uppercase tracking-wider ${item.kind === 'create' ? 'text-[var(--status-success)]' : 'text-[var(--accent-primary)]'}`}>{t(item.kind === 'create' ? 'catalogImport.samples.createBadge' : 'catalogImport.samples.updateBadge')}</span>
                        <span className="font-medium text-[var(--text-primary)] truncate">{item.label}</span>
                      </span>
                      <span className="font-mono text-[var(--text-muted)]">{item.id}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {totalIssueCount > 0 && (
            <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)]">
              <button type="button" aria-expanded={issuesOpen} onClick={() => setIssuesOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] cursor-pointer">
                <span className="inline-flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />{t('catalogImport.issues.title', { count: totalIssueCount })}</span>
                {issuesOpen ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
              </button>
              {issuesOpen && (
                <div className="border-t border-[var(--border-subtle)] px-4 py-3 space-y-1.5 max-h-56 overflow-y-auto text-[length:var(--text-xs)]">
                  {clientInvalidRows.map((i, idx) => (<div key={`ci-${idx}`} className="flex gap-2"><span className="font-mono text-[var(--status-danger)] shrink-0">{t('catalogImport.issues.rowPrefix', { row: i.rowNumber })} [{i.code}]</span><span className="text-[var(--text-secondary)]">{i.message}</span></div>))}
                  {clientWarnings.map((i, idx) => (<div key={`cw-${idx}`} className="flex gap-2"><span className="font-mono text-[var(--status-warning)] shrink-0">{t('catalogImport.issues.rowPrefix', { row: i.rowNumber })} [{i.code}]</span><span className="text-[var(--text-secondary)]">{i.message}</span></div>))}
                  {preview.issues.map((i, idx) => (<div key={`si-${idx}`} className="flex gap-2"><span className="font-mono text-[var(--status-danger)] shrink-0">{i.collectionName} #{i.index + 1} [{i.code}]</span><span className="text-[var(--text-secondary)]">{i.message}</span></div>))}
                  {preview.hasMoreIssues && <p className="text-[var(--text-muted)] italic">{t('catalogImport.issues.moreTruncated')}</p>}
                </div>
              )}
            </div>
          )}

          {preview.domain === 'rag' && (
            <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              <Info className="h-4 w-4 shrink-0 text-[var(--accent-primary)] mt-0.5" aria-hidden="true" /><span>{t('catalogImport.confirm.ragNotice')}</span>
            </div>
          )}

          <Card variant="default" padding="md">
            {hasPendingWrites ? (
              <div className="space-y-4">
                <label className="flex items-start gap-3 cursor-pointer text-[length:var(--text-sm)] text-[var(--text-primary)]">
                  <input type="checkbox" checked={confirmed} disabled={isCommitting} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]" />
                  <span>{t('catalogImport.confirm.checkbox')}</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="primary" size="md" disabled={!confirmed || isCommitting} isSubmitting={isCommitting} onClick={onConfirmCommit}>{t(isCommitting ? 'catalogImport.actions.committing' : 'catalogImport.actions.confirmCommit')}</Button>
                  <Button variant="ghost" size="md" disabled={isCommitting} onClick={onReset}>{t('catalogImport.actions.clear')}</Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">{t('catalogImport.confirm.noChanges')}</p>
                <Button variant="outline" size="sm" onClick={onReset}>{t('catalogImport.actions.reset')}</Button>
              </div>
            )}
          </Card>
        </div>
      )}
    </section>
  );
}
