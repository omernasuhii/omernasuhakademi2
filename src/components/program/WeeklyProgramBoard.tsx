// FILE: src/components/program/WeeklyProgramBoard.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, GripVertical, MessageSquare, Plus, StickyNote } from 'lucide-react';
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
  canWriteCoachNotes?: boolean;
  canWriteStudentNotes?: boolean;
  dayCoachNotesByDay?: Partial<Record<ProgramDayOfWeek, string>>;
  dayStudentNotesByDay?: Partial<Record<ProgramDayOfWeek, string>>;
  onDayCoachNoteChange?: (dayOfWeek: ProgramDayOfWeek, value: string) => void;
  onSaveDayStudentNote?: (dayOfWeek: ProgramDayOfWeek, dateIso: string, value: string) => Promise<void> | void;
  canEditBlock: (block: Pick<WeeklyProgramBlock, 'blockType' | 'lockedByCoach' | 'createdByUid'>) => boolean;
  onQuickAddDay: (dayOfWeek: ProgramDayOfWeek) => void;
  onToggleComplete: (block: ProgramCardBlock) => void;
  onOpenExecutionModal: (block: ProgramCardBlock) => void;
  onEditBlock: (block: ProgramCardBlock) => void;
  onDeleteBlock: (block: ProgramCardBlock) => void;
  onReorderDayBlocks: (dayOfWeek: ProgramDayOfWeek, orderedBlockIds: readonly string[]) => void;
  onMoveBlockToDay?: (blockId: string, targetDayOfWeek: ProgramDayOfWeek, targetIndex?: number) => void;
  onDuplicateBlock?: (block: ProgramCardBlock, targetDayOfWeek: ProgramDayOfWeek) => void;
  onQuickUpdateTarget?: (block: ProgramCardBlock, patch: { targetQuestions?: number; plannedMinutes?: number }) => void;
  onSplitAcrossDays?: (block: ProgramCardBlock, targetDays: readonly ProgramDayOfWeek[]) => void;
  activeStopwatchBlockId?: string | null;
  onStartStopwatch?: (block: ProgramCardBlock) => void;
  onOpenExamResultPrompt?: (block: ProgramCardBlock) => void;
}

interface ActivePointerDragState {
  block: ProgramCardBlock;
  pointerId: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  offsetX: number;
  offsetY: number;
  cardWidth: number;
  isDragging: boolean;
  targetDay: ProgramDayOfWeek | null;
  targetIndex: number;
}

const OVERDUE_STATUSES = new Set<ExtendedProgramBlockStatus>(['planned', 'in_progress', 'partial', 'missed']);
const SHORT_DAY_MONTH_FMT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const DRAG_ACTIVATION_PX = 5;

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

/**
 * Ekranın herhangi bir yerindeki işaretçi koordinatına göre tam hedef gün sütununu
 * ve o sütun içindeki kesin bırakma sırasını (insertIndex) hesaplar.
 */
function resolveDropTargetFromPoint(
  clientX: number,
  clientY: number,
  draggedBlockId: string
): { targetDay: ProgramDayOfWeek | null; targetIndex: number } {
  const colNodes = Array.from(document.querySelectorAll<HTMLElement>('[data-program-day-col]'));
  let matchedCol: HTMLElement | null = null;
  let matchedDay: ProgramDayOfWeek | null = null;

  for (const col of colNodes) {
    const rect = col.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top - 20 && clientY <= rect.bottom + 24) {
      matchedCol = col;
      const parsed = Number(col.dataset.programDayCol);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 7) {
        matchedDay = parsed as ProgramDayOfWeek;
      }
      break;
    }
  }

  // Yatay olarak iki sütun arasındaki ince boşluktaysa en yakın sütunu bul (yalnızca tahta dikey bandı içindeyse)
  if (!matchedCol && colNodes.length > 0) {
    let bestDist = 28;
    for (const col of colNodes) {
      const rect = col.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (clientY < rect.top - 20 || clientY > rect.bottom + 24) continue;
      const dist = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
      if (dist <= bestDist) {
        bestDist = dist;
        matchedCol = col;
        const parsed = Number(col.dataset.programDayCol);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 7) {
          matchedDay = parsed as ProgramDayOfWeek;
        }
      }
    }
  }

  if (!matchedCol || matchedDay === null) {
    return { targetDay: null, targetIndex: 0 };
  }

  const cardNodes = Array.from(matchedCol.querySelectorAll<HTMLElement>('[data-program-block-id]')).filter(
    (node) => node.dataset.programBlockId !== draggedBlockId
  );

  let insertIndex = cardNodes.length;
  for (let i = 0; i < cardNodes.length; i += 1) {
    const rect = cardNodes[i].getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    if (clientY < midY) {
      insertIndex = i;
      break;
    }
  }

  return { targetDay: matchedDay, targetIndex: insertIndex };
}

export const WeeklyProgramBoard: React.FC<WeeklyProgramBoardProps> = ({
  weekDescriptor, blocks, summary, todayIstanbulIso, activeSubjectFilter, isLoading,
  executingBlockIds, canAddBlock, canLogExecution, canWriteCoachNotes = false, canWriteStudentNotes = false,
  dayCoachNotesByDay, dayStudentNotesByDay, onDayCoachNoteChange, onSaveDayStudentNote,
  canEditBlock, onQuickAddDay, onToggleComplete, onOpenExecutionModal, onEditBlock, onDeleteBlock,
  onReorderDayBlocks, onMoveBlockToDay, onDuplicateBlock, onQuickUpdateTarget, onSplitAcrossDays,
  activeStopwatchBlockId, onStartStopwatch, onOpenExamResultPrompt,
}) => {
  const { t } = useI18nStore();
  const [mobileDay, setMobileDay] = useState<ProgramDayOfWeek>(() =>
    resolveDefaultMobileDay(weekDescriptor, todayIstanbulIso)
  );
  const [dragState, setDragState] = useState<ActivePointerDragState | null>(null);
  const dragStateRef = useRef<ActivePointerDragState | null>(null);
  dragStateRef.current = dragState;
  const boardScrollRef = useRef<HTMLDivElement | null>(null);
  const [localStudentNotes, setLocalStudentNotes] = useState<Partial<Record<ProgramDayOfWeek, string>>>({});
  const [savingStudentNoteDay, setSavingStudentNoteDay] = useState<ProgramDayOfWeek | null>(null);

  useEffect(() => {
    setMobileDay(resolveDefaultMobileDay(weekDescriptor, todayIstanbulIso));
    setLocalStudentNotes({});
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

  const dayMetaBySlot = useMemo(() => {
    const map = new Map<ProgramDayOfWeek, { dateIso: string; dayName: string }>();
    for (const d of weekDescriptor.days) {
      const realDow = getDayOfWeekFromIsoDate(d.dateIso);
      map.set(d.dayOfWeek, { dateIso: d.dateIso, dayName: t(`weeklyProgram.days.${realDow}`) });
    }
    return map;
  }, [weekDescriptor.days, t]);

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

  // Tüm ekranda kaybolmayan Portal tabanlı Pointer sürükle-bırak başlatıcısı
  const handleStartPointerDrag = useCallback(
    (block: ProgramCardBlock, event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (!canEditBlock(block) || !onMoveBlockToDay) return;
      event.preventDefault();

      const cardEl = event.currentTarget.closest<HTMLElement>('[data-program-block-id]');
      const cardRect = cardEl?.getBoundingClientRect();
      const offsetX = cardRect ? Math.min(cardRect.width - 24, Math.max(16, event.clientX - cardRect.left)) : 28;
      const offsetY = cardRect ? Math.min(48, Math.max(12, event.clientY - cardRect.top)) : 20;
      const cardWidth = cardRect ? Math.min(300, Math.max(200, cardRect.width)) : 230;

      setDragState({
        block,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        currentX: event.clientX,
        currentY: event.clientY,
        offsetX,
        offsetY,
        cardWidth,
        isDragging: false,
        targetDay: block.dayOfWeek,
        targetIndex: 0,
      });
    },
    [canEditBlock, onMoveBlockToDay]
  );

  // Global pencere dinleyicileri: kutuların dışına çıkılsa bile sürüklenen kart asla kaybolmaz
  useEffect(() => {
    if (!dragState) return;

    let rafId: number | null = null;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';

    const autoScrollEdges = (clientX: number, clientY: number) => {
      const scrollBox = boardScrollRef.current;
      if (scrollBox) {
        const rect = scrollBox.getBoundingClientRect();
        const edge = 72;
        if (clientX < rect.left + edge) {
          scrollBox.scrollLeft -= Math.ceil(((rect.left + edge - clientX) / edge) * 18);
        } else if (clientX > rect.right - edge) {
          scrollBox.scrollLeft += Math.ceil(((clientX - (rect.right - edge)) / edge) * 18);
        }
      }
      const vEdge = 64;
      if (clientY < vEdge) {
        window.scrollBy(0, -14);
      } else if (clientY > window.innerHeight - vEdge) {
        window.scrollBy(0, 14);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const cur = dragStateRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;

      const movedDist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const active = cur.isDragging || movedDist >= DRAG_ACTIVATION_PX;
      if (!active) return;

      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        autoScrollEdges(e.clientX, e.clientY);
        const { targetDay, targetIndex } = resolveDropTargetFromPoint(e.clientX, e.clientY, cur.block.id);
        setDragState((prev) =>
          prev
            ? {
                ...prev,
                isDragging: true,
                currentX: e.clientX,
                currentY: e.clientY,
                targetDay,
                targetIndex,
              }
            : null
        );
      });
    };

    const commitOrCancelDrop = (e: PointerEvent, isCancel: boolean) => {
      const cur = dragStateRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (rafId !== null) window.cancelAnimationFrame(rafId);

      if (!isCancel && cur.isDragging && cur.targetDay !== null && onMoveBlockToDay) {
        if (cur.targetDay === cur.block.dayOfWeek) {
          const dayList = (blocksByDay.get(cur.targetDay) ?? []).filter((b) => b.id !== cur.block.id);
          const clampedIdx = Math.min(dayList.length, Math.max(0, cur.targetIndex));
          const orderedIds = dayList.map((b) => b.id);
          orderedIds.splice(clampedIdx, 0, cur.block.id);
          onReorderDayBlocks(cur.targetDay, orderedIds);
        } else {
          onMoveBlockToDay(cur.block.id, cur.targetDay, cur.targetIndex);
        }
      }
      setDragState(null);
    };

    const handlePointerUp = (e: PointerEvent) => commitOrCancelDrop(e, false);
    const handlePointerCancel = (e: PointerEvent) => commitOrCancelDrop(e, true);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        setDragState(null);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [dragState !== null, blocksByDay, onMoveBlockToDay, onReorderDayBlocks]);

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

  const renderDropIndicator = () => (
    <div
      aria-hidden="true"
      className="my-0.5 flex items-center gap-1.5"
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)]" />
      <span className="h-0.5 flex-1 rounded-full bg-[var(--accent-primary)]" />
    </div>
  );

  const renderDayColumn = (dayOfWeek: ProgramDayOfWeek, dateIso: string) => {
    const dayBlocks = blocksByDay.get(dayOfWeek) ?? [];
    const daySummary = daySummaryMap.get(dayOfWeek);
    const isToday = dateIso === todayIstanbulIso;
    const realDow = getDayOfWeekFromIsoDate(dateIso);
    const dayName = t(`weeklyProgram.days.${realDow}`);

    const isDropTargetDay = Boolean(dragState?.isDragging && dragState.targetDay === dayOfWeek);
    const visibleWithoutDragged = dragState?.isDragging
      ? dayBlocks.filter((b) => b.id !== dragState.block.id)
      : dayBlocks;
    const dropSlotIdx = isDropTargetDay && dragState ? Math.min(visibleWithoutDragged.length, Math.max(0, dragState.targetIndex)) : -1;

    const coachNoteVal = dayCoachNotesByDay?.[dayOfWeek] ?? '';
    const studentNoteServerVal = dayStudentNotesByDay?.[dayOfWeek] ?? '';
    const studentNoteVal = localStudentNotes[dayOfWeek] !== undefined ? (localStudentNotes[dayOfWeek] ?? '') : studentNoteServerVal;
    const hasStudentNoteUnsaved = localStudentNotes[dayOfWeek] !== undefined && localStudentNotes[dayOfWeek] !== studentNoteServerVal;

    return (
      <section
        key={dayOfWeek}
        data-program-day-col={dayOfWeek}
        aria-label={dayName}
        className={`flex flex-col gap-2.5 rounded-[var(--radius-lg)] border p-3 min-w-0 transition-all ${
          isDropTargetDay
            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/45 ring-2 ring-[var(--accent-primary)]/45'
            : isToday
              ? 'border-[var(--accent-primary)]/50 bg-[var(--bg-surface-elevated)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/65'
        }`}
      >
        <header className="flex items-start justify-between gap-2 min-w-0 border-b border-[var(--border-subtle)] pb-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">{dayName}</h3>
              {isToday && (
                <span className="shrink-0 text-[10px] font-semibold text-[var(--accent-primary)]">
                  · {t('weeklyProgram.board.todayBadge')}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
              {formatShortDayDate(dateIso)}
              {daySummary && daySummary.plannedMinutes > 0 ? ` · ${formatMinutesCompact(daySummary.plannedMinutes)}` : ''}
              {daySummary && daySummary.targetQuestions > 0 ? ` · ${daySummary.targetQuestions} soru` : ''}
            </p>
            {isDropTargetDay && (
              <p className="mt-1 text-[10px] font-semibold text-[var(--accent-primary)]">
                Bırakılacak Gün: {dayName}
              </p>
            )}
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
            {dayBlocks.map((block, index) => {
              const idxAmongVisible = visibleWithoutDragged.findIndex((b) => b.id === block.id);
              const showLineBefore = isDropTargetDay && idxAmongVisible !== -1 && idxAmongVisible === dropSlotIdx;
              return (
                <React.Fragment key={block.id}>
                  {showLineBefore && renderDropIndicator()}
                  <ProgramBlockCard
                    block={block}
                    todayIstanbulIso={todayIstanbulIso}
                    isConflicting={conflictingBlockIds.has(block.id)}
                    isOverdue={dateIso < todayIstanbulIso && block.blockType !== 'break' && OVERDUE_STATUSES.has(block.status)}
                    isExecuting={executingBlockIds[block.id] === true}
                    canEditOrDelete={canEditBlock(block)}
                    canLogExecution={canLogExecution}
                    canMoveUp={index > 0}
                    canMoveDown={index < dayBlocks.length - 1}
                    isBeingDragged={Boolean(dragState?.isDragging && dragState.block.id === block.id)}
                    onStartPointerDrag={onMoveBlockToDay ? handleStartPointerDrag : undefined}
                    onToggleComplete={onToggleComplete}
                    onOpenExecutionModal={onOpenExecutionModal}
                    onEdit={onEditBlock}
                    onDelete={onDeleteBlock}
                    onMoveUp={() => handleSwapBlock(dayOfWeek, index, index - 1)}
                    onMoveDown={() => handleSwapBlock(dayOfWeek, index, index + 1)}
                    onDuplicateToDay={onDuplicateBlock}
                    onQuickUpdateTarget={onQuickUpdateTarget}
                    onSplitAcrossDays={onSplitAcrossDays}
                    isStopwatchActive={activeStopwatchBlockId === block.id}
                    onStartStopwatch={onStartStopwatch}
                    onOpenExamResultPrompt={onOpenExamResultPrompt}
                  />
                </React.Fragment>
              );
            })}
            {isDropTargetDay && dropSlotIdx >= visibleWithoutDragged.length && renderDropIndicator()}
          </div>
        ) : (
          <div className={`flex flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-dashed px-3 py-6 text-center transition-colors ${isDropTargetDay ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/50' : 'border-[var(--border-subtle)]'}`}>
            {isDropTargetDay ? (
              <p className="text-xs font-semibold text-[var(--accent-primary)]">{dayName} gününe bırakın</p>
            ) : (
              <>
                <CalendarDays className="h-4 w-4 text-[var(--text-muted)] opacity-60" aria-hidden="true" />
                <p className="text-xs text-[var(--text-muted)]">{t('weeklyProgram.board.emptyDay')}</p>
                {canAddBlock && (
                  <button type="button" onClick={() => onQuickAddDay(dayOfWeek)} className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] print:hidden">
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>{t('weeklyProgram.header.addBlock')}</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Gün Bazlı Koç & Öğrenci Notları (Kilitli daily_programs.providerNotes & studentNote) */}
        {(canWriteCoachNotes || coachNoteVal.trim().length > 0 || canWriteStudentNotes || studentNoteVal.trim().length > 0) && (
          <footer className="mt-auto flex flex-col gap-1.5 border-t border-[var(--border-subtle)] pt-2 text-[11px] min-w-0">
            {canWriteCoachNotes && onDayCoachNoteChange ? (
              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-1 text-[10px] font-semibold text-[var(--text-muted)]">
                  <StickyNote className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span>Günlük Koç Notu</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={coachNoteVal}
                  onChange={(e) => onDayCoachNoteChange(dayOfWeek, e.target.value)}
                  placeholder={`${dayName} için koç notu...`}
                  className="w-full min-w-0 resize-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
                />
              </div>
            ) : coachNoteVal.trim().length > 0 ? (
              <div className="rounded-[var(--radius-sm)] bg-[var(--bg-surface)] px-2 py-1.5 text-[11px] text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--text-muted)]">Koç Notu: </span>
                <span className="break-words">{coachNoteVal}</span>
              </div>
            ) : null}

            {canWriteStudentNotes && onSaveDayStudentNote ? (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="flex items-center gap-1 text-[10px] font-semibold text-[var(--text-muted)]">
                    <MessageSquare className="h-3 w-3 text-[var(--accent-secondary)]" aria-hidden="true" />
                    <span>Günlük Notum</span>
                  </label>
                  {hasStudentNoteUnsaved && (
                    <button
                      type="button"
                      disabled={savingStudentNoteDay === dayOfWeek}
                      onClick={async () => {
                        setSavingStudentNoteDay(dayOfWeek);
                        try {
                          await onSaveDayStudentNote(dayOfWeek, dateIso, studentNoteVal);
                          setLocalStudentNotes((prev) => {
                            const next = { ...prev };
                            delete next[dayOfWeek];
                            return next;
                          });
                        } finally {
                          setSavingStudentNoteDay(null);
                        }
                      }}
                      className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                    >
                      <Check className="h-2.5 w-2.5" />
                      <span>{savingStudentNoteDay === dayOfWeek ? 'Kaydediliyor...' : 'Kaydet'}</span>
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={studentNoteVal}
                  onChange={(e) => setLocalStudentNotes((prev) => ({ ...prev, [dayOfWeek]: e.target.value }))}
                  placeholder={`${dayName} için günlük notunuz...`}
                  className="w-full min-w-0 resize-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
                />
              </div>
            ) : studentNoteVal.trim().length > 0 ? (
              <div className="rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)]/40 px-2 py-1.5 text-[11px] text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--accent-primary)]">Öğrenci Notu: </span>
                <span className="break-words">{studentNoteVal}</span>
              </div>
            ) : null}
          </footer>
        )}
      </section>
    );
  };

  const activeMobileDayMeta = weekDescriptor.days.find((d) => d.dayOfWeek === mobileDay) ?? weekDescriptor.days[0];
  const dragDestinationMeta = dragState?.targetDay ? dayMetaBySlot.get(dragState.targetDay) : null;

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
      <div ref={boardScrollRef} className="hidden lg:block w-full max-w-full overflow-x-auto pb-2">
        <div className="grid grid-cols-[repeat(7,minmax(220px,1fr))] gap-3 items-start">
          {weekDescriptor.days.map((d) => renderDayColumn(d.dayOfWeek, d.dateIso))}
        </div>
      </div>

      {/* Ekran Geneli Portal Sürükle-Bırak Önizleme Katmanı — Kutu Dışına Çıkılsa Bile Asla Kaybolmaz */}
      {dragState?.isDragging && typeof document !== 'undefined' && createPortal(
        <div
          aria-live="polite"
          style={{
            position: 'fixed',
            left: 0,
            top: 0,
            width: `${dragState.cardWidth}px`,
            transform: `translate3d(${Math.round(dragState.currentX - dragState.offsetX)}px, ${Math.round(dragState.currentY - dragState.offsetY)}px, 0)`,
            zIndex: 9999,
            pointerEvents: 'none',
          }}
          className="rounded-[var(--radius-md)] border-2 border-[var(--accent-primary)] bg-[var(--bg-surface)] p-2.5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 text-[10px] font-semibold">
            <span className="inline-flex items-center gap-1 text-[var(--accent-primary)]">
              <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {dragDestinationMeta
                  ? `Bırakılacak Gün: ${dragDestinationMeta.dayName} (${formatShortDayDate(dragDestinationMeta.dateIso)})`
                  : 'Bir gün sütununun üzerine getirin'}
              </span>
            </span>
          </div>
          <p className="mt-1 truncate text-xs font-semibold text-[var(--text-primary)]">{dragState.block.title}</p>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
            {dragState.block.subjectTitle ? `${dragState.block.subjectTitle} · ` : ''}
            {formatMinutesCompact(dragState.block.plannedMinutes)}
            {dragState.block.targetQuestions > 0 ? ` · ${dragState.block.targetQuestions} soru` : ''}
          </p>
        </div>,
        document.body
      )}
    </div>
  );
};
