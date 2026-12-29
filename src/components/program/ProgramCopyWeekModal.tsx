// FILE: src/components/program/ProgramCopyWeekModal.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, CalendarRange, Copy, Loader2, X } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  resolveRollingWindowDescriptor, shiftRollingWindow, type IstanbulWeekDescriptor,
} from '@/lib/utils/weekly-program-calendar';
import { formatWeekRangeLabel } from './WeeklyProgramHeader';

export interface ProgramCopyWeekModalProps {
  isOpen: boolean;
  sourceWeekDescriptor: IstanbulWeekDescriptor;
  sourceBlockCount: number;
  hasUnsavedLocalChanges?: boolean;
  isCopying: boolean;
  onClose: () => void;
  onConfirmCopy: (input: {
    targetWeekStartIso: string;
    mode: 'replace_planned' | 'merge_append';
    targetDestination: 'draft' | 'published';
    includeSpacedRepetitionBlocks: boolean;
    lockCopiedBlocks: boolean;
    navigateAfter: boolean;
  }) => Promise<void> | void;
}

const RADIO_CARD = 'flex items-start gap-2.5 rounded-[var(--radius-md)] border p-3 cursor-pointer transition-colors';
const RADIO_ACTIVE = 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]';
const RADIO_IDLE = 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:border-[var(--border-strong)]';
const QUICK_DELTAS = [1, 2, 3] as const;

export const ProgramCopyWeekModal: React.FC<ProgramCopyWeekModalProps> = ({
  isOpen, sourceWeekDescriptor, sourceBlockCount, hasUnsavedLocalChanges = false,
  isCopying, onClose, onConfirmCopy,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const dateInputId = useId();

  const defaultTargetIso = useMemo(
    () => shiftRollingWindow(sourceWeekDescriptor.weekStartIso, 7).weekStartIso,
    [sourceWeekDescriptor.weekStartIso]
  );
  const [targetDateInput, setTargetDateInput] = useState<string>(defaultTargetIso);
  const [mode, setMode] = useState<'replace_planned' | 'merge_append'>('replace_planned');
  const [targetDestination, setTargetDestination] = useState<'draft' | 'published'>('draft');
  const [lockCopiedBlocks, setLockCopiedBlocks] = useState(true);
  const [includeSpacedRepetitionBlocks, setIncludeSpacedRepetitionBlocks] = useState(false);
  const [navigateAfter, setNavigateAfter] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setTargetDateInput(defaultTargetIso);
    setMode('replace_planned');
    setTargetDestination('draft');
    setLockCopiedBlocks(true);
    setIncludeSpacedRepetitionBlocks(false);
    setNavigateAfter(true);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !isCopying) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, defaultTargetIso, isCopying, onClose]);

  const targetWeek = useMemo(
    () => resolveRollingWindowDescriptor(targetDateInput || defaultTargetIso),
    [targetDateInput, defaultTargetIso]
  );

  if (!isOpen) return null;

  const isSameWeek = targetWeek.weekStartIso === sourceWeekDescriptor.weekStartIso;
  const isSourceEmpty = sourceBlockCount <= 0;
  const canSubmit = !isCopying && !isSameWeek && !isSourceEmpty;
  const sourceRange = formatWeekRangeLabel(sourceWeekDescriptor.weekStartIso, sourceWeekDescriptor.weekEndIso);
  const targetRange = formatWeekRangeLabel(targetWeek.weekStartIso, targetWeek.weekEndIso);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    void onConfirmCopy({
      targetWeekStartIso: targetWeek.weekStartIso, mode, targetDestination,
      includeSpacedRepetitionBlocks, lockCopiedBlocks, navigateAfter,
    });
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-3 sm:p-4 backdrop-blur-[2px]">
      <div role="dialog" aria-modal="true" aria-labelledby={headingId} className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]">
        <header className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 id={headingId} className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
              <Copy className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>{t('weeklyProgram.copyWeek.title')}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
              {t('weeklyProgram.copyWeek.sourceSummary', { range: sourceRange, count: sourceBlockCount })}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={isCopying} aria-label={t('weeklyProgram.editor.closeAria')} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 min-w-0">
          {hasUnsavedLocalChanges && (
            <div role="alert" className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
              <span>{t('weeklyProgram.copyWeek.unsavedWarning')}</span>
            </div>
          )}

          {isSourceEmpty && (
            <div role="status" className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2.5 text-xs text-[var(--text-muted)]">
              {t('weeklyProgram.copyWeek.emptySourceNotice')}
            </div>
          )}

          <div className="flex flex-col gap-2 min-w-0">
            <label htmlFor={dateInputId} className="text-xs font-semibold text-[var(--text-primary)]">
              {t('weeklyProgram.copyWeek.targetWeekLabel')}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_DELTAS.map((delta) => {
                const candidate = shiftRollingWindow(sourceWeekDescriptor.weekStartIso, delta * 7).weekStartIso;
                const active = targetWeek.weekStartIso === candidate;
                return (
                  <button
                    key={delta} type="button" disabled={isCopying} onClick={() => setTargetDateInput(candidate)}
                    className={`rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-xs font-medium transition-colors ${active ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'}`}
                  >
                    {t(`weeklyProgram.copyWeek.quickDelta.${delta}`)}
                  </button>
                );
              })}
            </div>
            <input id={dateInputId} type="date" value={targetDateInput} disabled={isCopying} onChange={(e) => setTargetDateInput(e.target.value)} className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] tabular-nums focus:border-[var(--border-focus)] focus:outline-none" />
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 px-3 py-2 text-xs">
              <CalendarRange className="h-3.5 w-3.5 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
              <span className="font-medium text-[var(--text-primary)] tabular-nums">{targetRange}</span>
              <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">({targetWeek.isoWeekKey})</span>
            </div>
            {isSameWeek && <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">{t('weeklyProgram.copyWeek.sameWeekError')}</p>}
          </div>

          <fieldset className="flex flex-col gap-2 min-w-0">
            <legend className="mb-1 text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.copyWeek.modeLabel')}</legend>
            <label className={`${RADIO_CARD} ${mode === 'replace_planned' ? RADIO_ACTIVE : RADIO_IDLE}`}>
              <input type="radio" name="copyMode" checked={mode === 'replace_planned'} onChange={() => setMode('replace_planned')} className="mt-0.5 accent-[var(--accent-primary)]" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.copyWeek.modeReplaceTitle')}</span>
                <span className="block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.copyWeek.modeReplaceHint')}</span>
              </span>
            </label>
            <label className={`${RADIO_CARD} ${mode === 'merge_append' ? RADIO_ACTIVE : RADIO_IDLE}`}>
              <input type="radio" name="copyMode" checked={mode === 'merge_append'} onChange={() => setMode('merge_append')} className="mt-0.5 accent-[var(--accent-primary)]" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.copyWeek.modeAppendTitle')}</span>
                <span className="block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.copyWeek.modeAppendHint')}</span>
              </span>
            </label>
          </fieldset>

          <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-2 min-w-0">
            <legend className="mb-1 text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.copyWeek.destinationLabel')}</legend>
            <label className={`${RADIO_CARD} ${targetDestination === 'draft' ? RADIO_ACTIVE : RADIO_IDLE}`}>
              <input type="radio" name="copyDestination" checked={targetDestination === 'draft'} onChange={() => setTargetDestination('draft')} className="mt-0.5 accent-[var(--accent-primary)]" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.copyWeek.destDraftTitle')}</span>
                <span className="block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.copyWeek.destDraftHint')}</span>
              </span>
            </label>
            <label className={`${RADIO_CARD} ${targetDestination === 'published' ? RADIO_ACTIVE : RADIO_IDLE}`}>
              <input type="radio" name="copyDestination" checked={targetDestination === 'published'} onChange={() => setTargetDestination('published')} className="mt-0.5 accent-[var(--accent-primary)]" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.copyWeek.destPublishedTitle')}</span>
                <span className="block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.copyWeek.destPublishedHint')}</span>
              </span>
            </label>
          </fieldset>

          <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3">
            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
              <input type="checkbox" checked={lockCopiedBlocks} onChange={(e) => setLockCopiedBlocks(e.target.checked)} className="h-4 w-4 accent-[var(--accent-primary)]" />
              <span>{t('weeklyProgram.copyWeek.lockCopiedLabel')}</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
              <input type="checkbox" checked={includeSpacedRepetitionBlocks} onChange={(e) => setIncludeSpacedRepetitionBlocks(e.target.checked)} className="h-4 w-4 accent-[var(--accent-primary)]" />
              <span>{t('weeklyProgram.copyWeek.includeSpacedRepLabel')}</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
              <input type="checkbox" checked={navigateAfter} onChange={(e) => setNavigateAfter(e.target.checked)} className="h-4 w-4 accent-[var(--accent-primary)]" />
              <span>{t('weeklyProgram.copyWeek.navigateAfterLabel')}</span>
            </label>
          </div>

          <footer className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
            <button type="button" onClick={onClose} disabled={isCopying} className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-55">
              {t('weeklyProgram.copyWeek.cancelButton')}
            </button>
            <button type="submit" disabled={!canSubmit} className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55">
              {isCopying ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{isCopying ? t('weeklyProgram.copyWeek.copyingButton') : t('weeklyProgram.copyWeek.confirmButton')}</span>
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
};
