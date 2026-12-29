// FILE: src/components/program/WeeklyProgramBoard.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus } from 'lucide-react';
import { ResponsiveTabs, type ResponsiveTabItem } from '@/components/ui/ResponsiveTabs';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { slugifyTurkishKey } from '@/lib/utils/catalog-key-utils';
import type { ExtendedProgramBlockStatus } from '@/lib/utils/program-calculations';
import {
  getDayOfWeekFromIsoDate, PROGRAM_DAYS_OF_WEEK, type IstanbulWeekDescriptor, type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import {
  sortDayProgramBlocks, type WeeklyProgramBlock,
  type WeeklyProgramDaySummary, type WeeklyProgramSummary,
} from '@/lib/utils/weekly-program-engine';
import { ProgramBlockCard, type ProgramCardBlock } from './ProgramBlockCard';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export interface WeeklyProgramBoardProps {
  weekDescriptor: IstanbulWeekDescriptor;
  blocks: readonly ProgramCardBlock[];
  summary: WeeklyProgramSummary;
  todayIstanbulIso: string;
  activeSubjectFilter: string | null;
  isLoading: boolean;
  executingBlockIds: Record<string, boolean>;
  canAddBlock: boolean;
  canLogExecution: boolean;
  canEditBlock: (block: Pick<WeeklyProgramBlock, 'blockType' | 'lockedByCoach' | 'createdByUid'>) => boolean;
  onQuickAddDay: (dayOfWeek: ProgramDayOfWeek) => void;
  onToggleComplete: (block: ProgramCardBlock) => void;
  onOpenExecutionModal: (block: ProgramCardBlock) => void;
  onEditBlock: (block: ProgramCardBlock) => void;
  onDeleteBlock: (block: ProgramCardBlock) => void;
  onReorderDayBlocks: (dayOfWeek: ProgramDayOfWeek, orderedBlockIds: readonly string[]) => void;
  onDuplicateBlock?: (block: ProgramCardBlock, targetDayOfWeek: ProgramDayOfWeek) => void;
  activeStopwatchBlockId?: string | null;
  onStartStopwatch?: (block: ProgramCardBlock) => void;
  onOpenExamResultPrompt?: (block: ProgramCardBlock) => void;
}

const OVERDUE_STATUSES = new Set<ExtendedProgramBlockStatus>(['planned', 'in_progress', 'partial', 'missed']);
const SHORT_DAY_MONTH_FMT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function formatShortDayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map((p) => Number.parseInt(p, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return isoDate;
  return SHORT_DAY_MONTH_FMT.format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
}

function getDayNumberLabel(isoDate: string): string {
  const day = Number.parseInt(isoDate.slice(8, 10), 10);
  return Number.isFinite(day) ? String(day) : '';
}

function resolveDefaultMobileDay(week: IstanbulWeekDescriptor, todayIso: string): ProgramDayOfWeek {
  return week.days.find((d) => d.dateIso === todayIso)?.dayOfWeek ?? 1;
}

function sortExtendedBoardBlocks(blocks: readonly ProgramCardBlock[]): ProgramCardBlock[] {
  const byKey = new Map<string, ProgramCardBlock>();
  const projections: WeeklyProgramBlock[] = blocks.map((block, index) => {
    const key = `${block.id}__${index}`;
    byKey.set(key, block);
    return {
      ...block,
      id: key,
      status: block.status === 'awaiting_result' ? 'in_progress' : block.status,
    };
  });
  return sortDayProgramBlocks(projections).map((proj) => byKey.get(proj.id)!);
}

export const WeeklyProgramBoard: React.FC<WeeklyProgramBoardProps> = ({
  weekDescriptor, blocks, summary, todayIstanbulIso, activeSubjectFilter, isLoading,
  executingBlockIds, canAddBlock, canLogExecution, canEditBlock, onQuickAddDay,
  onToggleComplete, onOpenExecutionModal, onEditBlock, onDeleteBlock,
  onReorderDayBlocks, onDuplicateBlock, activeStopwatchBlockId, onStartStopwatch, onOpenExamResultPrompt,
}) => {
  const { t } = useI18nStore();
  const [mobileDay, setMobileDay] = useState<ProgramDayOfWeek>(() =>
    resolveDefaultMobileDay(weekDescriptor, todayIstanbulIso)
  );

  useEffect(() => {
    setMobileDay(resolveDefaultMobileDay(weekDescriptor, todayIstanbulIso));
  }, [weekDescriptor.weekStartIso, todayIstanbulIso, weekDescriptor]);

  const conflictingBlockIds = useMemo(() => {
    const ids = new Set<string>();
    for (const conflict of summary.conflicts) {
      ids.add(conflict.blockIdA);
      ids.add(conflict.blockIdB);
    }
    return ids;
  }, [summary.conflicts]);

  const filteredBlocks = useMemo(() => {
    if (!activeSubjectFilter) return blocks;
    return blocks.filter(
      (b) => (b.subjectId ?? (slugifyTurkishKey(b.subjectTitle ?? '') || 'genel')) === activeSubjectFilter
    );
  }, [blocks, activeSubjectFilter]);

  const blocksByDay = useMemo(() => {
    const map = new Map<ProgramDayOfWeek, ProgramCardBlock[]>();
    for (const dow of PROGRAM_DAYS_OF_WEEK) map.set(dow, []);
    for (const block of sortExtendedBoardBlocks(filteredBlocks)) map.get(block.dayOfWeek)?.push(block);
    return map;
  }, [filteredBlocks]);

  const daySummaryMap = useMemo(() => {
    const map = new Map<ProgramDayOfWeek, WeeklyProgramDaySummary>();
    for (const item of summary.byDay) map.set(item.dayOfWeek, item);
    return map;
  }, [summary.byDay]);

  const mobileTabs = useMemo<ResponsiveTabItem<string>[]>(
    () =>
      weekDescriptor.days.map((d) => {
        const realDow = getDayOfWeekFromIsoDate(d.dateIso);
        return {
          id: String(d.dayOfWeek),
          label: `${t(`weeklyProgram.daysShort.${realDow}`)} ${getDayNumberLabel(d.dateIso)}`,
          badge: blocksByDay.get(d.dayOfWeek)?.length ?? 0,
        };
      }),
    [weekDescriptor.days, blocksByDay, t]
  );

  const handleSwapBlock = (dayOfWeek: ProgramDayOfWeek, indexA: number, indexB: number) => {
    const dayList = blocksByDay.get(dayOfWeek) ?? [];
    if (indexA < 0 || indexB < 0 || indexA >= dayList.length || indexB >= dayList.length) return;
    const ids = dayList.map((b) => b.id);
    [ids[indexA], ids[indexB]] = [ids[indexB], ids[indexA]];
    onReorderDayBlocks(dayOfWeek, ids);
  };

  if (isLoading) {
    return (
      <section role="status" aria-label={t('weeklyProgram.board.loadingAria')} className="w-full max-w-full overflow-x-auto pb-2">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[repeat(7,minmax(220px,1fr))]">
          {PROGRAM_DAYS_OF_WEEK.map((dow, idx) => (
            <div key={dow} className={`flex flex-col gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 ${idx > 0 ? 'hidden lg:flex' : 'flex'}`}>
              <div className="ui-skeleton-shimmer h-5 w-2/3 rounded-[var(--radius-sm)]" />
              <div className="ui-skeleton-shimmer h-24 w-full rounded-[var(--radius-md)]" />
              <div className="ui-skeleton-shimmer h-20 w-full rounded-[var(--radius-md)]" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  const renderDayColumn = (dayOfWeek: ProgramDayOfWeek, dateIso: string) => {
    const dayBlocks = blocksByDay.get(dayOfWeek) ?? [];
    const daySummary = daySummaryMap.get(dayOfWeek);
    const isToday = dateIso === todayIstanbulIso;
    const realDow = getDayOfWeekFromIsoDate(dateIso);
    const dayName = t(`weeklyProgram.days.${realDow}`);

    return (
      <section
        key={dayOfWeek}
        aria-label={dayName}
        className={`flex flex-col gap-2.5 rounded-[var(--radius-lg)] border p-3 min-w-0 ${
          isToday ? 'border-[var(--accent-primary)]/50 bg-[var(--bg-surface-elevated)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/65'
        }`}
      >
        <header className="flex items-start justify-between gap-2 min-w-0 border-b border-[var(--border-subtle)] pb-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">{dayName}</h3>
              {isToday && (
                <span className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                  {t('weeklyProgram.board.todayBadge')}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
              {formatShortDayDate(dateIso)}
              {daySummary && daySummary.plannedMinutes > 0 ? ` · ${formatMinutesCompact(daySummary.plannedMinutes)}` : ''}
            </p>
          </div>

          {canAddBlock && (
            <button
              type="button"
              onClick={() => onQuickAddDay(dayOfWeek)}
              aria-label={t('weeklyProgram.board.quickAddAria', { day: dayName })}
              title={t('weeklyProgram.board.quickAddAria', { day: dayName })}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] print:hidden"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </header>

        {dayBlocks.length > 0 ? (
          <div className="flex flex-col gap-2 min-w-0">
            {dayBlocks.map((block, index) => (
              <ProgramBlockCard
                key={block.id}
                block={block}
                todayIstanbulIso={todayIstanbulIso}
                isConflicting={conflictingBlockIds.has(block.id)}
                isOverdue={dateIso < todayIstanbulIso && block.blockType !== 'break' && OVERDUE_STATUSES.has(block.status)}
                isExecuting={executingBlockIds[block.id] === true}
                canEditOrDelete={canEditBlock(block)}
                canLogExecution={canLogExecution}
                canMoveUp={index > 0}
                canMoveDown={index < dayBlocks.length - 1}
                onToggleComplete={onToggleComplete}
                onOpenExecutionModal={onOpenExecutionModal}
                onEdit={onEditBlock}
                onDelete={onDeleteBlock}
                onMoveUp={() => handleSwapBlock(dayOfWeek, index, index - 1)}
                onMoveDown={() => handleSwapBlock(dayOfWeek, index, index + 1)}
                onDuplicateToDay={onDuplicateBlock}
                isStopwatchActive={activeStopwatchBlockId === block.id}
                onStartStopwatch={onStartStopwatch}
                onOpenExamResultPrompt={onOpenExamResultPrompt}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-3 py-6 text-center">
            <CalendarDays className="h-4 w-4 text-[var(--text-muted)] opacity-60" aria-hidden="true" />
            <p className="text-xs text-[var(--text-muted)]">{t('weeklyProgram.board.emptyDay')}</p>
            {canAddBlock && (
              <button type="button" onClick={() => onQuickAddDay(dayOfWeek)} className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] print:hidden">
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>{t('weeklyProgram.header.addBlock')}</span>
              </button>
            )}
          </div>
        )}
      </section>
    );
  };

  const activeMobileDayMeta = weekDescriptor.days.find((d) => d.dayOfWeek === mobileDay) ?? weekDescriptor.days[0];

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {/* Mobil Görünüm (< lg) */}
      <div className="flex flex-col gap-3 lg:hidden min-w-0">
        <ResponsiveTabs
          tabs={mobileTabs}
          activeTab={String(mobileDay)}
          onChange={(tabId) => setMobileDay(Number(tabId) as ProgramDayOfWeek)}
          ariaLabel={t('weeklyProgram.board.dayTabsAria')}
          variant="pills"
          mobileMode="scroll"
          size="sm"
          idPrefix="weekly-program-days"
        />
        {activeMobileDayMeta && renderDayColumn(activeMobileDayMeta.dayOfWeek, activeMobileDayMeta.dateIso)}
      </div>

      {/* Masaüstü Görünüm (>= lg) */}
      <div className="hidden lg:block w-full max-w-full overflow-x-auto pb-2">
        <div className="grid grid-cols-[repeat(7,minmax(220px,1fr))] gap-3 items-start">
          {weekDescriptor.days.map((d) => renderDayColumn(d.dayOfWeek, d.dateIso))}
        </div>
      </div>
    </div>
  );
};
