// FILE: src/components/program/WeeklySubjectMatrixSection.tsx
import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Table2 } from 'lucide-react';
import type { LiveWeeklyProgramBlock } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  DEFAULT_PROGRAM_TASK_TYPES,
  type DynamicProgramTaskTypeConfig,
} from '@/lib/utils/program-calculations';
import {
  computeSubjectDayMatrix,
  type SubjectMatrixCell,
  type SubjectMatrixRow,
} from '@/lib/utils/program-routines';
import {
  getDayOfWeekFromIsoDate,
  type IstanbulWeekDescriptor,
} from '@/lib/utils/weekly-program-calendar';

export interface WeeklySubjectMatrixSectionProps {
  weekDescriptor: IstanbulWeekDescriptor;
  blocks: readonly LiveWeeklyProgramBlock[];
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
}

function formatMatrixCell(cell: SubjectMatrixCell): string {
  if (cell.blockCount === 0) return '—';
  if (cell.targetQuestions > 0 && cell.plannedMinutes > 0) {
    return `${cell.targetQuestions}s · ${cell.plannedMinutes}dk`;
  }
  if (cell.targetQuestions > 0) return `${cell.targetQuestions}s`;
  return `${cell.plannedMinutes}dk`;
}

export const WeeklySubjectMatrixSection: React.FC<WeeklySubjectMatrixSectionProps> = ({
  weekDescriptor,
  blocks,
  availableTaskTypes,
}) => {
  const { t } = useI18nStore();
  const [isExpanded, setIsExpanded] = useState(true);
  const [selectedTaskType, setSelectedTaskType] = useState<string | null>(null);

  const activeTaskTypes = useMemo(() => {
    const labelMap = new Map<string, string>();
    for (const c of availableTaskTypes) labelMap.set(c.id, c.labelTr);
    for (const c of Object.values(DEFAULT_PROGRAM_TASK_TYPES)) {
      if (!labelMap.has(c.id)) labelMap.set(c.id, c.labelTr);
    }
    const present = new Map<string, string>();
    for (const blk of blocks) {
      if (blk.blockType === 'break' || blk.status === 'carried_over') continue;
      const id = blk.taskTypeId?.trim() || blk.blockType;
      present.set(id, labelMap.get(id) ?? labelMap.get(blk.blockType) ?? id);
    }
    return Array.from(present.entries()).map(([id, label]) => ({ id, label }));
  }, [blocks, availableTaskTypes]);

  const matrix = useMemo(
    () => computeSubjectDayMatrix(blocks, selectedTaskType),
    [blocks, selectedTaskType]
  );

  const hasRows = matrix.subjectRows.length > 0 || matrix.examRows.length > 0;

  const renderRow = (row: SubjectMatrixRow) => (
    <tr
      key={row.rowKey}
      className="border-t border-[var(--border-subtle)] text-xs transition-colors hover:bg-[var(--bg-surface-hover)]/45"
    >
      <td className="sticky left-0 z-10 bg-[var(--bg-surface)] px-3 py-2 font-medium text-[var(--text-primary)] whitespace-nowrap">
        {row.label}
      </td>
      {weekDescriptor.days.map((d) => {
        const cell = row.byDay[d.dayOfWeek];
        return (
          <td
            key={d.dayOfWeek}
            className={`px-2.5 py-2 text-center tabular-nums whitespace-nowrap ${
              cell.blockCount > 0 ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {formatMatrixCell(cell)}
          </td>
        );
      })}
      <td className="px-3 py-2 text-right font-semibold text-[var(--accent-primary)] tabular-nums whitespace-nowrap">
        {formatMatrixCell({
          blockCount: row.totalBlocks,
          plannedMinutes: row.totalMinutes,
          targetQuestions: row.totalQuestions,
        })}
      </td>
    </tr>
  );

  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)] min-w-0 print:hidden">
      <button
        type="button"
        onClick={() => setIsExpanded((p) => !p)}
        aria-expanded={isExpanded}
        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-surface-hover)]/40"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Table2 className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            Haftalık Ders × 7 Gün Dağılım Matrisi
          </span>
          {hasRows && (
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              ({matrix.subjectRows.length} ders{matrix.examRows.length > 0 ? ` · ${matrix.examRows.length} deneme` : ''})
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
          <span>{isExpanded ? 'Gizle' : 'Göster'}</span>
          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </span>
      </button>

      {isExpanded && (
        <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] px-4 py-3 min-w-0">
          {activeTaskTypes.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedTaskType(null)}
                className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  selectedTaskType === null
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                Tüm Türler
              </button>
              {activeTaskTypes.map((tt) => (
                <button
                  key={tt.id}
                  type="button"
                  onClick={() => setSelectedTaskType((cur) => (cur === tt.id ? null : tt.id))}
                  className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selectedTaskType === tt.id
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {tt.label}
                </button>
              ))}
            </div>
          )}

          {!hasRows ? (
            <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] py-6 text-center text-xs text-[var(--text-muted)]">
              Bu hafta için matriste gösterilecek aktif çalışma bloğu bulunmuyor.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-[var(--bg-surface-elevated)] text-[11px] font-semibold text-[var(--text-secondary)]">
                    <th className="sticky left-0 z-10 bg-[var(--bg-surface-elevated)] px-3 py-2 whitespace-nowrap">
                      Ders / Deneme
                    </th>
                    {weekDescriptor.days.map((d) => {
                      const realDow = getDayOfWeekFromIsoDate(d.dateIso);
                      return (
                        <th key={d.dayOfWeek} className="px-2.5 py-2 text-center whitespace-nowrap tabular-nums">
                          {t(`weeklyProgram.daysShort.${realDow}`)} {d.dateIso.slice(8, 10)}
                        </th>
                      );
                    })}
                    <th className="px-3 py-2 text-right whitespace-nowrap">Toplam</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.subjectRows.map(renderRow)}
                  {matrix.examRows.length > 0 && (
                    <>
                      <tr className="border-t border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]/70">
                        <td
                          colSpan={9}
                          className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
                        >
                          Deneme Sınavları
                        </td>
                      </tr>
                      {matrix.examRows.map(renderRow)}
                    </>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-xs font-semibold text-[var(--text-primary)]">
                    <td className="sticky left-0 z-10 bg-[var(--bg-surface-elevated)] px-3 py-2 whitespace-nowrap">
                      Gün Toplamı
                    </td>
                    {weekDescriptor.days.map((d) => (
                      <td key={d.dayOfWeek} className="px-2.5 py-2 text-center tabular-nums whitespace-nowrap">
                        {formatMatrixCell(matrix.dayTotals[d.dayOfWeek])}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right text-[var(--accent-primary)] tabular-nums whitespace-nowrap">
                      {formatMatrixCell(matrix.grandTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
