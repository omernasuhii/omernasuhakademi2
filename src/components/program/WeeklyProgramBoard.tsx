// FILE: src/components/program/WeeklyProgramBoard.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bot, CalendarDays, Check, GripVertical, MessageSquare, Plus, ShoppingBag, StickyNote, Trash2, Zap,
} from 'lucide-react';
import { ResponsiveTabs, type ResponsiveTabItem } from '@/components/ui/ResponsiveTabs';
import type { PersistentTaskPoolItem } from '@/lib/services/program-studio-extras.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { slugifyTurkishKey } from '@/lib/utils/catalog-key-utils';
import {
  resolveBlockSubjectMultiplier,
  WEAK_SUBJECT_MULTIPLIER_THRESHOLD,
  type ExtendedProgramBlockStatus,
  type WeightedDayMetrics,
} from '@/lib/utils/program-calculations';
import {
  getDayOfWeekFromIsoDate, PROGRAM_DAYS_OF_WEEK, type IstanbulWeekDescriptor, type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import {
  sortDayProgramBlocks, type WeeklyProgramBlock,
  type WeeklyProgramDaySummary, type WeeklyProgramSummary,
} from '@/lib/utils/weekly-program-engine';
import { ProgramBlockCard, type ProgramCardBlock } from './ProgramBlockCard';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';
import {
  parseLibraryDragPayload,
  TASK_LIBRARY_DRAG_MIME,
  type DraggableLibraryTaskPayload,
} from './task-library/task-library-drag';

export interface WeeklyProgramBoardProps {
  weekDescriptor: IstanbulWeekDescriptor;
  blocks: readonly ProgramCardBlock[];
  summary: WeeklyProgramSummary;
  weightedByDay?: readonly WeightedDayMetrics[];
  subjectMultipliers?: Readonly<Record<string, number>> | null;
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
  /** 4+4 simetrik tahta: 1. sütunda Havuz kutusu gösterimi ve çift yönlü sürükle-bırak kancaları */
  showPoolColumn?: boolean;
  poolItems?: readonly PersistentTaskPoolItem[];
  onAssignPoolItemToDay?: (item: PersistentTaskPoolItem, targetDayOfWeek: ProgramDayOfWeek) => void;
  onRemovePoolItem?: (key: string) => void;
  onClearPool?: () => void;
  onMoveBlockToPool?: (block: ProgramCardBlock) => void;
  onOpenPoolAi?: () => void;
  onOpenPoolPicker?: () => void;
  /** Sağ Görev Kütüphanesi panelinden gün veya Havuz sütununa sürükle-bırak kancaları */
  onDropLibraryItemToDay?: (payload: DraggableLibraryTaskPayload, targetDayOfWeek: ProgramDayOfWeek) => void;
  onDropLibraryItemToPool?: (payload: DraggableLibraryTaskPayload) => void;
}

type DragSource =
  | { kind: 'block'; block: ProgramCardBlock }
  | { kind: 'pool'; item: PersistentTaskPoolItem };

type DropTarget =
  | { kind: 'day'; day: ProgramDayOfWeek; index: number }
  | { kind: 'pool' }
  | null;

interface ActivePointerDragState {
  source: DragSource;
  pointerId: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  offsetX: number;
  offsetY: number;
  cardWidth: number;
  isDragging: boolean;
  target: DropTarget;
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

function resolveDefaultMobileTab(week: IstanbulWeekDescriptor, todayIso: string): string {
  const found = week.days.find((d) => d.dateIso === todayIso)?.dayOfWeek ?? 1;
  return String(found);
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
 * 2 satırlı 4×2 ızgarada işaretçi koordinatına göre hedef sütunu (Havuz veya Gün 1..7)
 * ve gün içindeki kesin bırakma sırasını (insertIndex) hesaplar.
 */
function resolveDropTargetFromPoint(
  clientX: number,
  clientY: number,
  draggedBlockId: string | null,
  allowPoolTarget: boolean
): DropTarget {
  if (allowPoolTarget) {
    const poolCol = document.querySelector<HTMLElement>('[data-program-pool-col="true"]');
    if (poolCol) {
      const rect = poolCol.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top - 12 && clientY <= rect.bottom + 12) {
        return { kind: 'pool' };
      }
    }
  }

  const colNodes = Array.from(document.querySelectorAll<HTMLElement>('[data-program-day-col]'));
  let matchedCol: HTMLElement | null = null;
  let matchedDay: ProgramDayOfWeek | null = null;

  for (const col of colNodes) {
    const rect = col.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top - 12 && clientY <= rect.bottom + 12) {
      matchedCol = col;
      const parsed = Number(col.dataset.programDayCol);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 7) {
        matchedDay = parsed as ProgramDayOfWeek;
      }
      break;
    }
  }

  // İki sütun arasındaki ince boşluktaysa en yakın sütunu bul (aynı dikey satır bandı içindeyse)
  if (!matchedCol && colNodes.length > 0) {
    let bestDist = 20;
    for (const col of colNodes) {
      const rect = col.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (clientY < rect.top - 12 || clientY > rect.bottom + 12) continue;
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
    return null;
  }

  const cardNodes = Array.from(matchedCol.querySelectorAll<HTMLElement>('[data-program-block-id]')).filter(
    (node) => !draggedBlockId || node.dataset.programBlockId !== draggedBlockId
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

  return { kind: 'day', day: matchedDay, index: insertIndex };
}

export const WeeklyProgramBoard: React.FC<WeeklyProgramBoardProps> = ({
  weekDescriptor, blocks, summary, weightedByDay, subjectMultipliers, todayIstanbulIso, activeSubjectFilter, isLoading,
  executingBlockIds, canAddBlock, canLogExecution, canWriteCoachNotes = false, canWriteStudentNotes = false,
  dayCoachNotesByDay, dayStudentNotesByDay, onDayCoachNoteChange, onSaveDayStudentNote,
  canEditBlock, onQuickAddDay, onToggleComplete, onOpenExecutionModal, onEditBlock, onDeleteBlock,
  onReorderDayBlocks, onMoveBlockToDay, onDuplicateBlock, onQuickUpdateTarget, onSplitAcrossDays,
  activeStopwatchBlockId, onStartStopwatch, onOpenExamResultPrompt,
  showPoolColumn = false, poolItems = [], onAssignPoolItemToDay, onRemovePoolItem, onClearPool,
  onMoveBlockToPool, onOpenPoolAi, onOpenPoolPicker,
  onDropLibraryItemToDay, onDropLibraryItemToPool,
}) => {
  const { t } = useI18nStore();
  const [mobileTab, setMobileTab] = useState<string>(() =>
    resolveDefaultMobileTab(weekDescriptor, todayIstanbulIso)
  );
  const [expandedPoolAssignKey, setExpandedPoolAssignKey] = useState<string | null>(null);
  const [dragState, setDragState] = useState<ActivePointerDragState | null>(null);
  const dragStateRef = useRef<ActivePointerDragState | null>(null);
  dragStateRef.current = dragState;
  const [externalDropTarget, setExternalDropTarget] = useState<'pool' | ProgramDayOfWeek | null>(null);
  const [localStudentNotes, setLocalStudentNotes] = useState<Partial<Record<ProgramDayOfWeek, string>>>({});
  const [savingStudentNoteDay, setSavingStudentNoteDay] = useState<ProgramDayOfWeek | null>(null);

  const isLibraryDragEvent = useCallback((e: React.DragEvent): boolean => {
    const types = Array.from(e.dataTransfer?.types ?? []);
    return types.includes(TASK_LIBRARY_DRAG_MIME);
  }, []);

  const handlePoolDragOver = useCallback(
    (e: React.DragEvent) => {
      if (!onDropLibraryItemToPool || !isLibraryDragEvent(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setExternalDropTarget('pool');
    },
    [onDropLibraryItemToPool, isLibraryDragEvent]
  );

  const handlePoolDrop = useCallback(
    (e: React.DragEvent) => {
      if (!onDropLibraryItemToPool || !isLibraryDragEvent(e)) return;
      e.preventDefault();
      setExternalDropTarget(null);
      const payload = parseLibraryDragPayload(e.dataTransfer.getData(TASK_LIBRARY_DRAG_MIME));
      if (payload) onDropLibraryItemToPool(payload);
    },
    [onDropLibraryItemToPool, isLibraryDragEvent]
  );

  const handleDayDragOver = useCallback(
    (dayOfWeek: ProgramDayOfWeek, e: React.DragEvent) => {
      if (!onDropLibraryItemToDay || !isLibraryDragEvent(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setExternalDropTarget(dayOfWeek);
    },
    [onDropLibraryItemToDay, isLibraryDragEvent]
  );

  const handleDayDrop = useCallback(
    (dayOfWeek: ProgramDayOfWeek, e: React.DragEvent) => {
      if (!onDropLibraryItemToDay || !isLibraryDragEvent(e)) return;
      e.preventDefault();
      setExternalDropTarget(null);
      const payload = parseLibraryDragPayload(e.dataTransfer.getData(TASK_LIBRARY_DRAG_MIME));
      if (payload) onDropLibraryItemToDay(payload, dayOfWeek);
    },
    [onDropLibraryItemToDay, isLibraryDragEvent]
  );

  const handleExternalDragLeave = useCallback((e: React.DragEvent<HTMLElement>) => {
    const related = e.relatedTarget as Node | null;
    if (related && e.currentTarget.contains(related)) return;
    setExternalDropTarget(null);
  }, []);

  useEffect(() => {
    setMobileTab(resolveDefaultMobileTab(weekDescriptor, todayIstanbulIso));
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

  const weightedDayMap = useMemo(() => {
    const map = new Map<ProgramDayOfWeek, WeightedDayMetrics>();
    for (const item of weightedByDay ?? []) map.set(item.dayOfWeek, item);
    return map;
  }, [weightedByDay]);

  const dayMetaBySlot = useMemo(() => {
    const map = new Map<ProgramDayOfWeek, { dateIso: string; dayName: string; shortName: string }>();
    for (const d of weekDescriptor.days) {
      const realDow = getDayOfWeekFromIsoDate(d.dateIso);
      map.set(d.dayOfWeek, {
        dateIso: d.dateIso,
        dayName: t(`weeklyProgram.days.${realDow}`),
        shortName: t(`weeklyProgram.daysShort.${realDow}`),
      });
    }
    return map;
  }, [weekDescriptor.days, t]);

  const poolStats = useMemo(() => {
    let totalQuestions = 0;
    let totalMinutes = 0;
    for (const it of poolItems) {
      totalQuestions += Math.max(0, it.suggestedQuestions ?? 0);
      totalMinutes += Math.max(0, it.suggestedMinutes ?? 45);
    }
    return { totalQuestions, totalMinutes };
  }, [poolItems]);

  const mobileTabs = useMemo<ResponsiveTabItem<string>[]>(() => {
    const dayTabs: ResponsiveTabItem<string>[] = weekDescriptor.days.map((d) => {
      const realDow = getDayOfWeekFromIsoDate(d.dateIso);
      return {
        id: String(d.dayOfWeek),
        label: `${t(`weeklyProgram.daysShort.${realDow}`)} ${getDayNumberLabel(d.dateIso)}`,
        badge: blocksByDay.get(d.dayOfWeek)?.length ?? 0,
      };
    });
    if (showPoolColumn) {
      return [{ id: 'pool', label: 'Havuz', badge: poolItems.length }, ...dayTabs];
    }
    return dayTabs;
  }, [weekDescriptor.days, blocksByDay, t, showPoolColumn, poolItems.length]);

  const handleSwapBlock = (dayOfWeek: ProgramDayOfWeek, indexA: number, indexB: number) => {
    const dayList = blocksByDay.get(dayOfWeek) ?? [];
    if (indexA < 0 || indexB < 0 || indexA >= dayList.length || indexB >= dayList.length) return;
    const ids = dayList.map((b) => b.id);
    [ids[indexA], ids[indexB]] = [ids[indexB], ids[indexA]];
    onReorderDayBlocks(dayOfWeek, ids);
  };

  // Gün kartı sürükle-bırak başlatıcısı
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
        source: { kind: 'block', block },
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        currentX: event.clientX,
        currentY: event.clientY,
        offsetX,
        offsetY,
        cardWidth,
        isDragging: false,
        target: { kind: 'day', day: block.dayOfWeek, index: 0 },
      });
    },
    [canEditBlock, onMoveBlockToDay]
  );

  // Havuz kartı sürükle-bırak başlatıcısı (Havuz -> Gün)
  const handleStartPoolItemDrag = useCallback(
    (item: PersistentTaskPoolItem, event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (!onAssignPoolItemToDay) return;
      event.preventDefault();

      const cardEl = event.currentTarget.closest<HTMLElement>('[data-program-pool-item-key]');
      const cardRect = cardEl?.getBoundingClientRect();
      const offsetX = cardRect ? Math.min(cardRect.width - 24, Math.max(16, event.clientX - cardRect.left)) : 28;
      const offsetY = cardRect ? Math.min(48, Math.max(12, event.clientY - cardRect.top)) : 20;
      const cardWidth = cardRect ? Math.min(300, Math.max(200, cardRect.width)) : 230;

      setDragState({
        source: { kind: 'pool', item },
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        currentX: event.clientX,
        currentY: event.clientY,
        offsetX,
        offsetY,
        cardWidth,
        isDragging: false,
        target: null,
      });
    },
    [onAssignPoolItemToDay]
  );

  // Global pencere dinleyicileri: 2 satırlı 4×2 ızgara üzerinde sürüklenen kart asla kaybolmaz
  useEffect(() => {
    if (!dragState) return;

    let rafId: number | null = null;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';

    const autoScrollVertical = (clientY: number) => {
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
        autoScrollVertical(e.clientY);
        const draggedBlockId = cur.source.kind === 'block' ? cur.source.block.id : null;
        const allowPoolTarget = cur.source.kind === 'block' && showPoolColumn && Boolean(onMoveBlockToPool);
        const target = resolveDropTargetFromPoint(e.clientX, e.clientY, draggedBlockId, allowPoolTarget);
        setDragState((prev) =>
          prev
            ? {
                ...prev,
                isDragging: true,
                currentX: e.clientX,
                currentY: e.clientY,
                target,
              }
            : null
        );
      });
    };

    const commitOrCancelDrop = (e: PointerEvent, isCancel: boolean) => {
      const cur = dragStateRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (rafId !== null) window.cancelAnimationFrame(rafId);

      if (!isCancel && cur.isDragging && cur.target !== null) {
        if (cur.source.kind === 'pool') {
          if (cur.target.kind === 'day' && onAssignPoolItemToDay) {
            onAssignPoolItemToDay(cur.source.item, cur.target.day);
          }
        } else if (cur.source.kind === 'block') {
          const draggedBlock = cur.source.block;
          if (cur.target.kind === 'pool' && onMoveBlockToPool) {
            onMoveBlockToPool(draggedBlock);
          } else if (cur.target.kind === 'day' && onMoveBlockToDay) {
            if (cur.target.day === draggedBlock.dayOfWeek) {
              const dayList = (blocksByDay.get(cur.target.day) ?? []).filter((b) => b.id !== draggedBlock.id);
              const clampedIdx = Math.min(dayList.length, Math.max(0, cur.target.index));
              const orderedIds = dayList.map((b) => b.id);
              orderedIds.splice(clampedIdx, 0, draggedBlock.id);
              onReorderDayBlocks(cur.target.day, orderedIds);
            } else {
              onMoveBlockToDay(draggedBlock.id, cur.target.day, cur.target.index);
            }
          }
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
  }, [dragState !== null, blocksByDay, showPoolColumn, onMoveBlockToDay, onReorderDayBlocks, onAssignPoolItemToDay, onMoveBlockToPool]);

  if (isLoading) {
    const skeletonCount = showPoolColumn ? 8 : 7;
    return (
      <section role="status" aria-label={t('weeklyProgram.board.loadingAria')} className="w-full max-w-full pb-2">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: skeletonCount }).map((_, idx) => (
            <div key={idx} className={`flex flex-col gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 ${idx > 0 ? 'hidden md:flex' : 'flex'}`}>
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
    <div aria-hidden="true" className="my-0.5 flex items-center gap-1.5">
      <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)]" />
      <span className="h-0.5 flex-1 rounded-full bg-[var(--accent-primary)]" />
    </div>
  );

  const renderPoolColumn = () => {
    const isDropTargetPool =
      Boolean(dragState?.isDragging && dragState.target?.kind === 'pool') ||
      externalDropTarget === 'pool';

    return (
      <section
        key="board-pool-col"
        data-program-pool-col="true"
        aria-label="Görev Havuzu"
        onDragOver={handlePoolDragOver}
        onDragLeave={handleExternalDragLeave}
        onDrop={handlePoolDrop}
        className={`flex flex-col gap-2.5 rounded-[var(--radius-lg)] border p-3 min-w-0 transition-all ${
          isDropTargetPool
            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/55 ring-2 ring-[var(--accent-primary)]/45'
            : 'border-[var(--accent-primary)]/35 bg-[var(--accent-primary-soft)]/20'
        }`}
      >
        <header className="flex items-start justify-between gap-2 min-w-0 border-b border-[var(--border-subtle)] pb-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <ShoppingBag className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
              <h3 className="truncate text-sm font-bold text-[var(--text-primary)]">Havuz</h3>
              <span className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-on-accent)] tabular-nums">
                {poolItems.length}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
              {poolItems.length > 0
                ? `${formatMinutesCompact(poolStats.totalMinutes)}${poolStats.totalQuestions > 0 ? ` · ${poolStats.totalQuestions} soru` : ''}`
                : 'Günlere sürükle veya AI ile dağıt'}
            </p>
            {isDropTargetPool && (
              <p className="mt-1 text-[10px] font-semibold text-[var(--accent-primary)]">
                Havuza park etmek için bırakın
              </p>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 print:hidden">
            {onOpenPoolAi && poolItems.length > 0 && (
              <button
                type="button"
                onClick={onOpenPoolAi}
                title="Havuzu AI ile günlere dağıt"
                className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2 text-[11px] font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)]"
              >
                <Bot className="h-3 w-3" aria-hidden="true" />
                <span>AI Dağıt</span>
              </button>
            )}
            {onOpenPoolPicker && (
              <button
                type="button"
                onClick={onOpenPoolPicker}
                aria-label="Havuza görev ekle"
                title="Havuza görev seç / ekle"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        {poolItems.length > 0 ? (
          <div className="flex flex-col gap-2 min-w-0">
            {poolItems.map((item) => {
              const isBeingDragged = Boolean(
                dragState?.isDragging && dragState.source.kind === 'pool' && dragState.source.item.key === item.key
              );
              const mult = resolveBlockSubjectMultiplier(
                { subjectId: item.subjectId, subjectTitle: item.subjectTitle },
                subjectMultipliers
              );
              const isWeak = mult > WEAK_SUBJECT_MULTIPLIER_THRESHOLD;
              const isAssignOpen = expandedPoolAssignKey === item.key;

              return (
                <article
                  key={item.key}
                  data-program-pool-item-key={item.key}
                  className={`flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 min-w-0 transition-all hover:border-[var(--accent-primary)]/60 ${
                    isBeingDragged ? 'opacity-30 ring-1 ring-dashed ring-[var(--accent-primary)]' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5 min-w-0">
                    <div className="flex items-start gap-1.5 min-w-0">
                      {onAssignPoolItemToDay && (
                        <button
                          type="button"
                          onPointerDown={(e) => handleStartPoolItemDrag(item, e)}
                          aria-label={`${item.title} görevini bir güne sürükle`}
                          title="Bir gün sütununa sürükleyip bırakın"
                          className="mt-0.5 inline-flex h-5 w-5 shrink-0 cursor-grab items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] touch-none hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-primary)] active:cursor-grabbing"
                        >
                          <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1">
                          {item.subjectTitle && (
                            <span className="truncate text-[10px] font-medium text-[var(--text-muted)]">
                              {item.subjectTitle}
                            </span>
                          )}
                          {isWeak && (
                            <span className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-semibold bg-[var(--status-warning-soft)] text-[var(--status-warning)] tabular-nums">
                              <Zap className="h-2.5 w-2.5" aria-hidden="true" />
                              x{mult.toFixed(2)}
                            </span>
                          )}
                        </div>
                        <h4 className="text-xs font-semibold leading-snug text-[var(--text-primary)] line-clamp-2 break-words">
                          {item.title}
                        </h4>
                        <p className="mt-0.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                          {formatMinutesCompact(item.suggestedMinutes ?? 45)}
                          {(item.suggestedQuestions ?? 0) > 0 ? ` · ${item.suggestedQuestions} soru` : ''}
                          {item.splitMode === 'manual' && item.splitDays > 1 ? ` · ${item.splitDays} gün` : ''}
                        </p>
                      </div>
                    </div>

                    {onRemovePoolItem && (
                      <button
                        type="button"
                        onClick={() => onRemovePoolItem(item.key)}
                        aria-label={`${item.title} görevini havuzdan çıkar`}
                        title="Havuzdan çıkar"
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger)]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {onAssignPoolItemToDay && (
                    <div className="flex flex-col gap-1 border-t border-[var(--border-subtle)] pt-1.5">
                      <button
                        type="button"
                        onClick={() => setExpandedPoolAssignKey((cur) => (cur === item.key ? null : item.key))}
                        className="text-left text-[10px] font-semibold text-[var(--accent-primary)] hover:underline"
                      >
                        {isAssignOpen ? 'Gün seçimini gizle' : 'Güne tek tıkla ata →'}
                      </button>
                      {isAssignOpen && (
                        <div className="grid grid-cols-7 gap-1">
                          {PROGRAM_DAYS_OF_WEEK.map((slotDow) => {
                            const meta = dayMetaBySlot.get(slotDow);
                            return (
                              <button
                                key={slotDow}
                                type="button"
                                title={meta?.dayName}
                                onClick={() => {
                                  onAssignPoolItemToDay(item, slotDow);
                                  setExpandedPoolAssignKey(null);
                                }}
                                className="h-6 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[10px] font-semibold text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-[var(--text-on-accent)]"
                              >
                                {meta?.shortName ?? slotDow}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}

            {onClearPool && (
              <button
                type="button"
                onClick={onClearPool}
                className="mt-1 self-end text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--status-danger)]"
              >
                Havuzu temizle
              </button>
            )}
          </div>
        ) : (
          <div
            className={`flex flex-col items-center justify-center gap-2 rounded-[var(--radius-md)] border border-dashed px-3 py-6 text-center transition-colors ${
              isDropTargetPool ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/50' : 'border-[var(--border-subtle)]'
            }`}
          >
            {isDropTargetPool ? (
              <p className="text-xs font-semibold text-[var(--accent-primary)]">Havuza bırakın</p>
            ) : (
              <>
                <ShoppingBag className="h-4 w-4 text-[var(--accent-primary)] opacity-70" aria-hidden="true" />
                <p className="text-xs text-[var(--text-muted)]">
                  Görev havuzu boş. Sağ panelden görev biriktirin veya günlerden buraya sürükleyin.
                </p>
                {onOpenPoolPicker && (
                  <button
                    type="button"
                    onClick={onOpenPoolPicker}
                    className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] print:hidden"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Görev Seç</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </section>
    );
  };

  const renderDayColumn = (dayOfWeek: ProgramDayOfWeek, dateIso: string) => {
    const dayBlocks = blocksByDay.get(dayOfWeek) ?? [];
    const daySummary = daySummaryMap.get(dayOfWeek);
    const weightedDay = weightedDayMap.get(dayOfWeek);
    const isToday = dateIso === todayIstanbulIso;
    const realDow = getDayOfWeekFromIsoDate(dateIso);
    const dayName = t(`weeklyProgram.days.${realDow}`);

    const draggedBlockId = dragState?.source.kind === 'block' ? dragState.source.block.id : null;
    const isDropTargetDay =
      Boolean(dragState?.isDragging && dragState.target?.kind === 'day' && dragState.target.day === dayOfWeek) ||
      externalDropTarget === dayOfWeek;
    const visibleWithoutDragged = dragState?.isDragging && draggedBlockId
      ? dayBlocks.filter((b) => b.id !== draggedBlockId)
      : dayBlocks;
    const dropSlotIdx =
      isDropTargetDay && dragState?.target?.kind === 'day'
        ? Math.min(visibleWithoutDragged.length, Math.max(0, dragState.target.index))
        : -1;

    const coachNoteVal = dayCoachNotesByDay?.[dayOfWeek] ?? '';
    const studentNoteServerVal = dayStudentNotesByDay?.[dayOfWeek] ?? '';
    const studentNoteVal = localStudentNotes[dayOfWeek] !== undefined ? (localStudentNotes[dayOfWeek] ?? '') : studentNoteServerVal;
    const hasStudentNoteUnsaved = localStudentNotes[dayOfWeek] !== undefined && localStudentNotes[dayOfWeek] !== studentNoteServerVal;

    const dayPct = weightedDay?.hasActiveTasks
      ? Math.round(weightedDay.weightedCompletionPercent)
      : (daySummary && daySummary.totalBlocks > 0 ? daySummary.completionPercent : null);

    return (
      <section
        key={dayOfWeek}
        data-program-day-col={dayOfWeek}
        aria-label={dayName}
        onDragOver={(e) => handleDayDragOver(dayOfWeek, e)}
        onDragLeave={handleExternalDragLeave}
        onDrop={(e) => handleDayDrop(dayOfWeek, e)}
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
              {dayPct !== null && (
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                    dayPct >= 85
                      ? 'bg-[var(--status-success-soft)] text-[var(--status-success)]'
                      : dayPct >= 50
                        ? 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                  }`}
                >
                  %{dayPct}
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
                    weekDescriptor={weekDescriptor}
                    todayIstanbulIso={todayIstanbulIso}
                    isConflicting={conflictingBlockIds.has(block.id)}
                    isOverdue={dateIso < todayIstanbulIso && block.blockType !== 'break' && OVERDUE_STATUSES.has(block.status)}
                    isExecuting={executingBlockIds[block.id] === true}
                    canEditOrDelete={canEditBlock(block)}
                    canLogExecution={canLogExecution}
                    canMoveUp={index > 0}
                    canMoveDown={index < dayBlocks.length - 1}
                    isBeingDragged={Boolean(dragState?.isDragging && draggedBlockId === block.id)}
                    onStartPointerDrag={onMoveBlockToDay ? handleStartPointerDrag : undefined}
                    onToggleComplete={onToggleComplete}
                    onOpenExecutionModal={onOpenExecutionModal}
                    onEdit={onEditBlock}
                    onDelete={onDeleteBlock}
                    onMoveUp={() => handleSwapBlock(dayOfWeek, index, index - 1)}
                    onMoveDown={() => handleSwapBlock(dayOfWeek, index, index + 1)}
                    onMoveToDay={onMoveBlockToDay ? (id, targetDow) => onMoveBlockToDay(id, targetDow) : undefined}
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

        {/* Gün Bazlı Koç & Öğrenci Notları */}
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

  const activeMobileDayMeta =
    mobileTab !== 'pool'
      ? (weekDescriptor.days.find((d) => String(d.dayOfWeek) === mobileTab) ?? weekDescriptor.days[0])
      : null;

  const dragDestinationLabel =
    dragState?.target?.kind === 'pool'
      ? 'Bırakılacak Alan: Havuz (Park Et)'
      : dragState?.target?.kind === 'day'
        ? (() => {
            const meta = dayMetaBySlot.get(dragState.target.day);
            return meta
              ? `Bırakılacak Gün: ${meta.dayName} (${formatShortDayDate(meta.dateIso)})`
              : 'Bir gün sütununun üzerine getirin';
          })()
        : 'Bir gün sütununun üzerine getirin';

  const dragPreviewTitle =
    dragState?.source.kind === 'block' ? dragState.source.block.title : dragState?.source.item.title ?? '';
  const dragPreviewSubtitle =
    dragState?.source.kind === 'block'
      ? `${dragState.source.block.subjectTitle ? `${dragState.source.block.subjectTitle} · ` : ''}${formatMinutesCompact(dragState.source.block.plannedMinutes)}${dragState.source.block.targetQuestions > 0 ? ` · ${dragState.source.block.targetQuestions} soru` : ''}`
      : dragState?.source.kind === 'pool'
        ? `${dragState.source.item.subjectTitle ? `${dragState.source.item.subjectTitle} · ` : ''}${formatMinutesCompact(dragState.source.item.suggestedMinutes ?? 45)}${(dragState.source.item.suggestedQuestions ?? 0) > 0 ? ` · ${dragState.source.item.suggestedQuestions} soru` : ''}`
        : '';

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {/* Mobil Görünüm (< lg): Havuz + 7 Gün Sekmeleri */}
      <div className="flex flex-col gap-3 lg:hidden min-w-0">
        <ResponsiveTabs
          tabs={mobileTabs}
          activeTab={mobileTab}
          onChange={(tabId) => setMobileTab(tabId)}
          ariaLabel={t('weeklyProgram.board.dayTabsAria')}
          variant="pills"
          mobileMode="scroll"
          size="sm"
          idPrefix="weekly-program-days"
        />
        {mobileTab === 'pool' && showPoolColumn
          ? renderPoolColumn()
          : activeMobileDayMeta && renderDayColumn(activeMobileDayMeta.dayOfWeek, activeMobileDayMeta.dateIso)}
      </div>

      {/* Masaüstü Görünüm (>= lg): 4+4 Simetrik 2 Satırlı Tahta ([Havuz, Gün 1-3] + [Gün 4-7]) */}
      <div className="hidden lg:block w-full max-w-full pb-2 min-w-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-start">
          {showPoolColumn && renderPoolColumn()}
          {weekDescriptor.days.map((d) => renderDayColumn(d.dayOfWeek, d.dateIso))}
        </div>
      </div>

      {/* Ekran Geneli Portal Sürükle-Bırak Önizleme Katmanı */}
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
              <span>{dragDestinationLabel}</span>
            </span>
          </div>
          <p className="mt-1 truncate text-xs font-semibold text-[var(--text-primary)]">{dragPreviewTitle}</p>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">{dragPreviewSubtitle}</p>
        </div>,
        document.body
      )}
    </div>
  );
};
