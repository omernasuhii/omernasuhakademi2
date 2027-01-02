// FILE: src/components/program/ProgramCarryOverModal.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import { Forward, Info, Loader2, Lock, X } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { getDayOfWeekFromIsoDate, shiftRollingWindow, type IstanbulWeekDescriptor } from '@/lib/utils/weekly-program-calendar';
import {
  sortDayProgramBlocks, type ProgramBlockStatus, type WeeklyProgramBlock, type WeeklyProgramPermissionSet,
} from '@/lib/utils/weekly-program-engine';
import { formatWeekRangeLabel } from './WeeklyProgramHeader';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export interface ProgramCarryOverModalProps {
  isOpen: boolean;
  sourceWeekDescriptor: IstanbulWeekDescriptor;
  sourceBlocks: readonly WeeklyProgramBlock[];
  permissions: WeeklyProgramPermissionSet;
  isCarryingOver: boolean;
  onClose: () => void;
  onConfirmCarryOver: (input: {
    blockIds: string[];
    targetDayStrategy: 'preserve_day' | 'start_of_week';
    markSourceAsCarriedOver: boolean;
    navigateAfter: boolean;
  }) => Promise<unknown>;
}

const ELIGIBLE_STATUSES = new Set<ProgramBlockStatus>(['planned', 'partial', 'missed']);

export const ProgramCarryOverModal: React.FC<ProgramCarryOverModalProps> = ({
  isOpen, sourceWeekDescriptor, sourceBlocks, permissions, isCarryingOver, onClose, onConfirmCarryOver,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const targetWeek = useMemo(() => shiftRollingWindow(sourceWeekDescriptor.weekStartIso, 7), [sourceWeekDescriptor.weekStartIso]);

  const eligibleItems = useMemo(
    () =>
      sortDayProgramBlocks(sourceBlocks)
        .filter((b) => b.blockType !== 'break' && ELIGIBLE_STATUSES.has(b.status))
        .map((block) => ({
          block,
          isLockedForActor: !permissions.canLockBlocks && block.lockedByCoach,
          remainingMinutes: block.status === 'partial' ? Math.max(15, block.plannedMinutes - block.actualMinutes) : block.plannedMinutes,
          remainingQuestions: block.status === 'partial' ? Math.max(0, block.targetQuestions - block.completedQuestions) : block.targetQuestions,
        })),
    [sourceBlocks, permissions.canLockBlocks]
  );

  const selectableIds = useMemo(
    () => eligibleItems.filter((item) => !item.isLockedForActor).map((item) => item.block.id),
    [eligibleItems]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [strategy, setStrategy] = useState<'preserve_day' | 'start_of_week'>('preserve_day');
  const [markSource, setMarkSource] = useState(true);
  const [navigateAfter, setNavigateAfter] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds(selectableIds);
    setStrategy('preserve_day');
    setMarkSource(true);
    setNavigateAfter(true);
  }, [isOpen, selectableIds]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !isCarryingOver) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isCarryingOver, onClose]);

  if (!isOpen) return null;

  const selectedSet = new Set(selectedIds);
  const allSelected = selectableIds.length > 0 && selectedIds.length === selectableIds.length;
  const transitionLabel = t('weeklyProgram.carryOver.weekTransitionLabel', {
    from: formatWeekRangeLabel(sourceWeekDescriptor.weekStartIso, sourceWeekDescriptor.weekEndIso),
    to: formatWeekRangeLabel(targetWeek.weekStartIso, targetWeek.weekEndIso),
  });

  const toggleBlock = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const handleConfirm = async () => {
    if (isCarryingOver || selectedIds.length === 0) return;
    await onConfirmCarryOver({
      blockIds: selectedIds, targetDayStrategy: strategy,
      markSourceAsCarriedOver: markSource, navigateAfter,
    });
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-3 sm:p-4 backdrop-blur-[2px]">
      <div role="dialog" aria-modal="true" aria-labelledby={headingId} className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]">
        <header className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 id={headingId} className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
              <Forward className="h-4 w-4 shrink-0 text-[var(--accent-warm)]" aria-hidden="true" />
              <span className="truncate">{t('weeklyProgram.carryOver.title')}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">{transitionLabel}</p>
          </div>
          <button type="button" disabled={isCarryingOver} onClick={onClose} aria-label={t('weeklyProgram.editor.closeAria')} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4 min-w-0">
          {eligibleItems.length === 0 ? (
            <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              {t('weeklyProgram.carryOver.emptyEligibleNotice')}
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">{selectedIds.length} / {selectableIds.length}</span>
                {selectableIds.length > 0 && (
                  <button type="button" disabled={isCarryingOver} onClick={() => setSelectedIds(allSelected ? [] : selectableIds)} className="text-xs font-medium text-[var(--accent-primary)] hover:underline disabled:opacity-50">
                    {allSelected ? t('weeklyProgram.carryOver.deselectAll') : t('weeklyProgram.carryOver.selectAll')}
                  </button>
                )}
              </div>

              <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-1">
                {eligibleItems.map(({ block, isLockedForActor, remainingMinutes, remainingQuestions }) => {
                  const checked = !isLockedForActor && selectedSet.has(block.id);
                  const dayMeta = sourceWeekDescriptor.days.find((d) => d.dayOfWeek === block.dayOfWeek);
                  const realDow = dayMeta ? getDayOfWeekFromIsoDate(dayMeta.dateIso) : block.dayOfWeek;
                  return (
                    <label
                      key={block.id}
                      className={`flex items-start gap-2.5 rounded-[var(--radius-md)] border p-2.5 text-xs transition-colors ${
                        isLockedForActor
                          ? 'cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/40 opacity-60'
                          : checked
                            ? 'cursor-pointer border-[var(--accent-primary)]/50 bg-[var(--accent-primary-soft)]/35'
                            : 'cursor-pointer border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50 hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <input type="checkbox" disabled={isLockedForActor || isCarryingOver} checked={checked} onChange={() => toggleBlock(block.id)} className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]" />
                      <span className="flex flex-1 flex-col gap-0.5 min-w-0">
                        <span className="flex items-center justify-between gap-2 min-w-0">
                          <span className="truncate font-semibold text-[var(--text-primary)]">{block.title}</span>
                          <span className="shrink-0 text-[11px] text-[var(--text-muted)] tabular-nums">
                            {t(`weeklyProgram.daysShort.${realDow}`)} · {formatMinutesCompact(block.plannedMinutes)}
                          </span>
                        </span>
                        {block.status === 'partial' && (
                          <span className="text-[11px] font-medium text-[var(--status-warning)] tabular-nums">
                            {t('weeklyProgram.carryOver.partialRemainingHint', { minutes: remainingMinutes, questions: remainingQuestions })}
                          </span>
                        )}
                        {isLockedForActor && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            {t('weeklyProgram.carryOver.lockedCannotCarryHint')}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1.5 min-w-0">
                <span className="text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.carryOver.strategyLabel')}</span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(['preserve_day', 'start_of_week'] as const).map((opt) => (
                    <button key={opt} type="button" aria-pressed={strategy === opt} disabled={isCarryingOver} onClick={() => setStrategy(opt)} className={`h-9 rounded-[var(--radius-md)] border px-3 text-xs font-medium transition-colors ${strategy === opt ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'}`}>
                      {opt === 'preserve_day' ? t('weeklyProgram.carryOver.strategyPreserveDay') : t('weeklyProgram.carryOver.strategyStartOfWeek')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 text-xs text-[var(--text-secondary)]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" disabled={isCarryingOver} checked={markSource} onChange={(e) => setMarkSource(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" />
                  <span>{t('weeklyProgram.carryOver.markSourceLabel')}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" disabled={isCarryingOver} checked={navigateAfter} onChange={(e) => setNavigateAfter(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" />
                  <span>{t('weeklyProgram.carryOver.navigateAfterLabel')}</span>
                </label>
              </div>
            </>
          )}

          <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-[11px] text-[var(--text-muted)]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-info)]" aria-hidden="true" />
            <span>{t('weeklyProgram.carryOver.idempotencyHint')}</span>
          </div>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3.5">
          <button type="button" disabled={isCarryingOver} onClick={onClose} className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50">
            {t('weeklyProgram.carryOver.cancelButton')}
          </button>
          <button type="button" disabled={isCarryingOver || selectedIds.length === 0} onClick={() => void handleConfirm()} className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55">
            {isCarryingOver && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>{isCarryingOver ? t('weeklyProgram.carryOver.carryingButton') : t('weeklyProgram.carryOver.confirmButton', { count: selectedIds.length })}</span>
          </button>
        </footer>
      </div>
    </div>
  );
};
