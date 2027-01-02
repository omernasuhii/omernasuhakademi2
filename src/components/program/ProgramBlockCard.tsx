// FILE: src/components/program/ProgramBlockCard.tsx
import React, { useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowRightLeft, ArrowUp, Bookmark, BookMarked, BookOpen, Check, CheckCircle2, Circle,
  ClipboardCheck, Clock, Coffee, CopyPlus, ExternalLink, FileCheck2, FileSpreadsheet, GraduationCap, GripVertical,
  Hourglass, Link2, Lock, Minus, Pencil, Play, PlayCircle, Plus, Repeat, RotateCcw, Scissors, Sparkles,
  Timer, Trash2, type LucideIcon,
} from 'lucide-react';
import type { LiveWeeklyProgramBlock } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ExtendedProgramBlockStatus, ExtendedWeeklyProgramBlock } from '@/lib/utils/program-calculations';
import { isVirtualBookId } from '@/lib/utils/program-spaced-repetition';
import {
  getDayOfWeekFromIsoDate,
  PROGRAM_DAYS_OF_WEEK,
  type IstanbulWeekDescriptor,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export type ProgramCardBlock = ExtendedWeeklyProgramBlock &
  Partial<Pick<LiveWeeklyProgramBlock, 'examPenaltyAppliedAtIso' | 'stopwatchSecondsTotal' | 'stopwatchSessionCount'>>;

export interface ProgramBlockCardProps {
  block: ProgramCardBlock;
  weekDescriptor?: IstanbulWeekDescriptor;
  todayIstanbulIso?: string;
  isConflicting: boolean;
  isOverdue: boolean;
  isExecuting: boolean;
  canEditOrDelete: boolean;
  canLogExecution: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isBeingDragged?: boolean;
  onStartPointerDrag?: (block: ProgramCardBlock, event: React.PointerEvent<HTMLElement>) => void;
  onToggleComplete: (block: ProgramCardBlock) => void;
  onOpenExecutionModal: (block: ProgramCardBlock) => void;
  onEdit: (block: ProgramCardBlock) => void;
  onDelete: (block: ProgramCardBlock) => void;
  onMoveUp: (block: ProgramCardBlock) => void;
  onMoveDown: (block: ProgramCardBlock) => void;
  onMoveToDay?: (blockId: string, targetDayOfWeek: ProgramDayOfWeek) => void;
  onDuplicateToDay?: (block: ProgramCardBlock, targetDayOfWeek: ProgramDayOfWeek) => void;
  onQuickUpdateTarget?: (block: ProgramCardBlock, patch: { targetQuestions?: number; plannedMinutes?: number }) => void;
  onSplitAcrossDays?: (block: ProgramCardBlock, targetDays: readonly ProgramDayOfWeek[]) => void;
  isStopwatchActive?: boolean;
  onStartStopwatch?: (block: ProgramCardBlock) => void;
  onOpenExamResultPrompt?: (block: ProgramCardBlock) => void;
}

const BLOCK_TYPE_STYLE: Readonly<Record<ProgramBlockType, { Icon: LucideIcon; iconClass: string; surfaceTint: string }>> = {
  study: { Icon: BookOpen, iconClass: 'text-[var(--accent-primary)]', surfaceTint: '' },
  question_practice: { Icon: FileCheck2, iconClass: 'text-[var(--accent-secondary)]', surfaceTint: '' },
  mock_exam: { Icon: Timer, iconClass: 'text-[var(--status-danger)]', surfaceTint: '' },
  video_lesson: { Icon: PlayCircle, iconClass: 'text-[var(--status-info)]', surfaceTint: '' },
  book_reading: { Icon: Bookmark, iconClass: 'text-[var(--status-success)]', surfaceTint: '' },
  revision: { Icon: RotateCcw, iconClass: 'text-[var(--accent-warm)]', surfaceTint: '' },
  private_lesson: { Icon: GraduationCap, iconClass: 'text-[var(--accent-gold)]', surfaceTint: '' },
  break: { Icon: Coffee, iconClass: 'text-[var(--text-muted)]', surfaceTint: '' },
};

const STATUS_TEXT_CLASS: Readonly<Record<ExtendedProgramBlockStatus, string>> = {
  planned: 'text-[var(--text-muted)]',
  in_progress: 'text-[var(--status-info)]',
  awaiting_result: 'text-[var(--status-warning)]',
  completed: 'text-[var(--status-success)]',
  partial: 'text-[var(--status-warning)]',
  missed: 'text-[var(--status-danger)]',
  carried_over: 'text-[var(--text-muted)]',
};

const MINI_ICON_BTN = 'inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-35';

function computeWaitingDays(sinceIso?: string | null, todayIso?: string): number | null {
  if (!sinceIso || !todayIso) return null;
  const toUtc = (iso: string): number | null => {
    const p = iso.split('-').map((n) => Number.parseInt(n, 10));
    return p.length === 3 && p.every(Number.isFinite) ? Date.UTC(p[0], p[1] - 1, p[2], 12, 0, 0) : null;
  };
  const [s, e] = [toUtc(sinceIso), toUtc(todayIso)];
  return s !== null && e !== null ? Math.max(1, Math.floor((e - s) / 86_400_000) + 1) : null;
}

export const ProgramBlockCard: React.FC<ProgramBlockCardProps> = ({
  block, weekDescriptor, todayIstanbulIso, isConflicting, isOverdue, isExecuting, canEditOrDelete, canLogExecution,
  canMoveUp, canMoveDown, isBeingDragged = false, onStartPointerDrag,
  onToggleComplete, onOpenExecutionModal, onEdit, onDelete, onMoveUp, onMoveDown, onMoveToDay,
  onDuplicateToDay, onQuickUpdateTarget, onSplitAcrossDays,
  isStopwatchActive = false, onStartStopwatch, onOpenExamResultPrompt,
}) => {
  const { t } = useI18nStore();
  const [isDupPickerOpen, setIsDupPickerOpen] = useState(false);
  const [isMovePickerOpen, setIsMovePickerOpen] = useState(false);
  const [isSplitPickerOpen, setIsSplitPickerOpen] = useState(false);
  const [splitTargetDays, setSplitTargetDays] = useState<ProgramDayOfWeek[]>(() => {
    const next = ((block.dayOfWeek % 7) + 1) as ProgramDayOfWeek;
    return [block.dayOfWeek, next].sort((a, b) => a - b) as ProgramDayOfWeek[];
  });
  const [isInlineTargetOpen, setIsInlineTargetOpen] = useState(false);
  const [inlineQuestions, setInlineQuestions] = useState(block.targetQuestions);
  const [inlineMinutes, setInlineMinutes] = useState(block.plannedMinutes);

  const resolveSlotWeekday = (slotDow: ProgramDayOfWeek): ProgramDayOfWeek => {
    const dayMeta = weekDescriptor?.days.find((d) => d.dayOfWeek === slotDow);
    return dayMeta ? getDayOfWeekFromIsoDate(dayMeta.dateIso) : slotDow;
  };

  const typeMeta = BLOCK_TYPE_STYLE[block.blockType];
  const TypeIcon = typeMeta.Icon;
  const isCompleted = block.status === 'completed';
  const isAwaitingResult = block.status === 'awaiting_result';
  const isCarriedOver = block.status === 'carried_over';
  const isBreak = block.blockType === 'break';
  const showExecutionActions = canLogExecution && !isBreak && !isCarriedOver;
  const showFooter = showExecutionActions || canEditOrDelete;

  const timeLabel = block.startTime && block.endTime ? `${block.startTime} – ${block.endTime}` : block.startTime ?? t('weeklyProgram.block.flexibleTime');
  const subtitleParts = [block.subjectTitle, block.topicTitle].filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
  const hasDyb = block.correctCount !== null || block.wrongCount !== null || block.blankCount !== null;
  const waitingDays = isAwaitingResult ? computeWaitingDays(block.awaitingResultSinceIso, todayIstanbulIso) : null;
  const stopwatchMinutes = typeof block.stopwatchSecondsTotal === 'number' && block.stopwatchSecondsTotal > 0 ? Math.max(1, Math.round(block.stopwatchSecondsTotal / 60)) : 0;
  const isVirtualBook = isVirtualBookId(block.bookId);
  const safeVideoHref =
    block.videoUrl && /^https?:\/\//i.test(block.videoUrl)
      ? block.videoUrl
      : block.videoId
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(block.videoId)}`
        : null;

  const toggleSplitDay = (dow: ProgramDayOfWeek) => {
    setSplitTargetDays((prev) =>
      prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow].sort((a, b) => a - b)
    );
  };

  const handleOpenInlineTarget = () => {
    setInlineQuestions(block.targetQuestions);
    setInlineMinutes(block.plannedMinutes);
    setIsInlineTargetOpen((prev) => !prev);
  };

  const handleCommitInlineTarget = () => {
    if (!onQuickUpdateTarget) return;
    onQuickUpdateTarget(block, {
      targetQuestions: Math.min(1000, Math.max(0, Math.trunc(inlineQuestions))),
      plannedMinutes: Math.min(720, Math.max(5, Math.trunc(inlineMinutes))),
    });
    setIsInlineTargetOpen(false);
  };

  return (
    <article
      data-program-block-id={block.id}
      data-program-block-day={block.dayOfWeek}
      className={`group flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-2.5 min-w-0 transition-all ${
        isCompleted ? 'bg-[var(--status-success-soft)]/35 border-[var(--status-success)]/35' : 'bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
      } ${isCarriedOver ? 'opacity-70' : ''} ${isConflicting ? 'ring-1 ring-[var(--status-danger)]/60' : ''} ${
        isBeingDragged ? 'opacity-30 ring-1 ring-dashed ring-[var(--accent-primary)]' : ''
      }`}
    >
      {/* Üst Satır: Sürükleme Tutamacı + Tür/Saat + Durum + Belirgin Kalem (Düzenle) İkonu */}
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[var(--text-muted)] tabular-nums">
          {canEditOrDelete && onStartPointerDrag && (
            <button
              type="button"
              onPointerDown={(e) => onStartPointerDrag(block, e)}
              aria-label="Görevi başka güne veya havuza sürükle"
              title="Sürükleyerek gün değiştir veya havuza park et"
              className="inline-flex h-5 w-5 shrink-0 cursor-grab items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] touch-none hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] active:cursor-grabbing print:hidden"
            >
              <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <TypeIcon className={`h-3.5 w-3.5 shrink-0 ${typeMeta.iconClass}`} aria-label={t(`weeklyProgram.blockType.${block.blockType}`)} />
          <span className="truncate font-medium text-[var(--text-secondary)]">{timeLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{formatMinutesCompact(block.plannedMinutes)}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {block.lockedByCoach && <span title={t('weeklyProgram.block.lockedByCoachHint')} aria-label={t('weeklyProgram.block.lockedByCoachHint')} className="inline-flex text-[var(--text-muted)]"><Lock className="h-3 w-3" aria-hidden="true" /></span>}
          {isConflicting && <span title={t('weeklyProgram.block.timeConflictHint')} aria-label={t('weeklyProgram.block.timeConflictHint')} className="inline-flex text-[var(--status-danger)]"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /></span>}
          {isOverdue && <span title={t('weeklyProgram.block.overdueHint')} aria-label={t('weeklyProgram.block.overdueHint')} className="inline-flex text-[var(--status-warning)]"><Clock className="h-3.5 w-3.5" aria-hidden="true" /></span>}
          {!isBreak && block.status !== 'planned' && (
            <span className={`text-[10px] font-semibold leading-none ${STATUS_TEXT_CLASS[block.status]}`}>
              {t(`weeklyProgram.status.${block.status}`)}
            </span>
          )}
          {canEditOrDelete && (
            <button
              type="button"
              onClick={() => onEdit(block)}
              aria-label={t('weeklyProgram.block.editAria')}
              title="Görevi Düzenle"
              className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] hover:text-[var(--accent-primary)] print:hidden"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* İçerik Alanı */}
      <div className="flex flex-col gap-1 min-w-0">
        {subtitleParts.length > 0 && (
          <p className="truncate text-[11px] font-medium text-[var(--text-muted)]">{subtitleParts.join(' · ')}</p>
        )}
        <div className="flex items-start justify-between gap-1.5 min-w-0">
          <h4 className={`text-xs font-semibold leading-snug text-[var(--text-primary)] line-clamp-2 break-words ${isCarriedOver ? 'line-through text-[var(--text-muted)]' : ''}`}>
            {block.title}
          </h4>
          {safeVideoHref && (
            <a
              href={safeVideoHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-[var(--radius-sm)] border border-[var(--status-info)]/35 bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-info)] hover:opacity-85 print:hidden"
            >
              <span>İzle</span>
              <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
            </a>
          )}
        </div>

        {(block.resourceTitle || block.channelTitle) && (
          <p className="flex items-center gap-1 truncate text-[11px] text-[var(--text-muted)]">
            <Link2 className="h-3 w-3 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
            <span className="truncate">{block.channelTitle || block.resourceTitle}</span>
          </p>
        )}

        {/* Temiz Tipografik Meta Bilgileri (Bonus, Bölme, Kitap, Tekrar, Deneme Bekleme, Kronometre) */}
        {(block.isExtra || (typeof block.totalSplits === 'number' && block.totalSplits > 1) || block.bookTitle || block.spacedRepetitionEnabled || (typeof block.spacedRepetitionOffsetDays === 'number' && block.spacedRepetitionOffsetDays > 0) || isAwaitingResult || block.examPenaltyAppliedAtIso || stopwatchMinutes > 0) && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-muted)] tabular-nums min-w-0">
            {block.isExtra && (
              <span className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-semibold bg-[var(--status-success-soft)] text-[var(--status-success)]">
                <Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                <span>Öğrenci Ekledi</span>
              </span>
            )}
            {typeof block.totalSplits === 'number' && block.totalSplits > 1 && (
              <span className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-semibold bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
                <Scissors className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                <span>{block.splitIndex ?? 1}/{block.totalSplits}</span>
              </span>
            )}
            {block.bookTitle && (
              <span title={block.bookTitle} className="inline-flex max-w-full items-center gap-1 font-medium text-[var(--text-secondary)]">
                <BookMarked className="h-3 w-3 shrink-0 text-[var(--accent-warm)]" aria-hidden="true" />
                <span className="truncate">{block.bookTitle}{isVirtualBook ? ' (Sanal)' : ''}</span>
              </span>
            )}
            {block.spacedRepetitionEnabled && (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)]">
                <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t('weeklyProgram.block.spacedRepetitionEnabledBadge')}</span>
              </span>
            )}
            {typeof block.spacedRepetitionOffsetDays === 'number' && block.spacedRepetitionOffsetDays > 0 && (
              <span className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)]">
                <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t('weeklyProgram.block.spacedRepetitionOffsetBadge', { days: block.spacedRepetitionOffsetDays })}</span>
              </span>
            )}
            {isAwaitingResult && (
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--status-warning)]">
                <Hourglass className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t('weeklyProgram.block.awaitingResultBadge')}{waitingDays !== null ? ` · ${t('weeklyProgram.block.awaitingResultDays', { days: waitingDays })}` : ''}</span>
              </span>
            )}
            {block.examPenaltyAppliedAtIso && (
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--status-danger)]">
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t('weeklyProgram.block.examPenaltyBadge')}</span>
              </span>
            )}
            {stopwatchMinutes > 0 && (
              <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                <Timer className="h-3 w-3 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
                <span>{t('weeklyProgram.block.stopwatchLoggedMeta', { minutes: stopwatchMinutes, sessions: Math.max(1, block.stopwatchSessionCount ?? 1) })}</span>
              </span>
            )}
          </div>
        )}

        {/* Soru / Süre Hedefi (Koç için tıklanabilir hızlı hedef düzenleme) */}
        {(block.targetQuestions > 0 || block.actualMinutes > 0 || hasDyb || (canEditOrDelete && onQuickUpdateTarget && !isBreak)) && (
          <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {block.targetQuestions > 0 && (
                <span>{t('weeklyProgram.block.questionsProgress', { completed: block.completedQuestions, target: block.targetQuestions })}</span>
              )}
              {block.actualMinutes > 0 && (
                <span className="text-[var(--text-muted)]">{t('weeklyProgram.block.actualMinutesLogged', { minutes: block.actualMinutes })}</span>
              )}
              {hasDyb && (
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  {t('weeklyProgram.block.dybFormat', { correct: block.correctCount ?? 0, wrong: block.wrongCount ?? 0, blank: block.blankCount ?? 0 })}
                </span>
              )}
            </div>
            {canEditOrDelete && onQuickUpdateTarget && !isBreak && (
              <button
                type="button"
                onClick={handleOpenInlineTarget}
                className="text-[10px] font-medium text-[var(--accent-primary)] hover:underline print:hidden"
              >
                {isInlineTargetOpen ? 'Kapat' : 'Hızlı Hedef'}
              </button>
            )}
          </div>
        )}

        {/* Satır İçi Hızlı Hedef Düzenleme Kutusu */}
        {canEditOrDelete && onQuickUpdateTarget && isInlineTargetOpen && !isBreak && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-2 print:hidden">
            <div className="flex items-center gap-1 text-[10px] text-[var(--text-secondary)] tabular-nums">
              <span>Soru:</span>
              <button
                type="button"
                onClick={() => setInlineQuestions((q) => Math.max(0, q - 5))}
                className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                aria-label="5 soru azalt"
              >
                <Minus className="h-2.5 w-2.5" />
              </button>
              <input
                type="number"
                min={0}
                max={1000}
                value={inlineQuestions}
                onChange={(e) => setInlineQuestions(Math.max(0, Math.min(1000, Number(e.target.value) || 0)))}
                className="w-12 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 text-center text-[11px] font-semibold text-[var(--text-primary)] tabular-nums"
              />
              <button
                type="button"
                onClick={() => setInlineQuestions((q) => Math.min(1000, q + 5))}
                className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                aria-label="5 soru artır"
              >
                <Plus className="h-2.5 w-2.5" />
              </button>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-[var(--text-secondary)] tabular-nums">
              <span>Dk:</span>
              <input
                type="number"
                min={5}
                max={720}
                value={inlineMinutes}
                onChange={(e) => setInlineMinutes(Math.max(5, Math.min(720, Number(e.target.value) || 5)))}
                className="w-12 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 text-center text-[11px] font-semibold text-[var(--text-primary)] tabular-nums"
              />
            </div>
            <button
              type="button"
              onClick={handleCommitInlineTarget}
              className="ml-auto inline-flex h-6 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2 text-[10px] font-semibold text-[var(--text-on-accent)]"
            >
              <Check className="h-3 w-3" />
              <span>Uygula</span>
            </button>
          </div>
        )}

        {block.coachNote && (
          <p className="mt-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-[11px] leading-snug text-[var(--text-secondary)] line-clamp-2 break-words">
            <span className="font-semibold text-[var(--text-muted)]">{t('weeklyProgram.block.coachNoteLabel')}: </span>{block.coachNote}
          </p>
        )}
        {block.studentReflection && (
          <p className="rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)]/50 px-2 py-1 text-[11px] leading-snug text-[var(--text-secondary)] line-clamp-2 break-words">
            <span className="font-semibold text-[var(--accent-primary)]">{t('weeklyProgram.block.studentReflectionLabel')}: </span>{block.studentReflection}
          </p>
        )}
      </div>

      {/* Günlere Bölme Seçici */}
      {canEditOrDelete && onSplitAcrossDays && isSplitPickerOpen && (
        <div className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-2 print:hidden">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold text-[var(--text-muted)]">Görevi Günlere Böl ({splitTargetDays.length} gün)</span>
            <button
              type="button"
              disabled={splitTargetDays.length < 2}
              onClick={() => {
                onSplitAcrossDays(block, splitTargetDays);
                setIsSplitPickerOpen(false);
              }}
              className="rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-on-accent)] disabled:opacity-45"
            >
              Böl
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {PROGRAM_DAYS_OF_WEEK.map((dow) => {
              const active = splitTargetDays.includes(dow);
              const realDow = resolveSlotWeekday(dow);
              return (
                <button
                  key={dow}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSplitDay(dow)}
                  className={`h-6 rounded-[var(--radius-sm)] border text-[10px] font-semibold transition-colors ${active ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'}`}
                >
                  {t(`weeklyProgram.daysShort.${realDow}`)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Güne Taşıma Seçici (özellikle mobil ve tek tıkla taşıma için) */}
      {canEditOrDelete && onMoveToDay && isMovePickerOpen && (
        <div className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-2 print:hidden">
          <span className="text-[10px] font-semibold text-[var(--text-muted)]">Görevi Başka Güne Taşı</span>
          <div className="grid grid-cols-7 gap-1">
            {PROGRAM_DAYS_OF_WEEK.map((dow) => {
              const isSame = dow === block.dayOfWeek;
              const realDow = resolveSlotWeekday(dow);
              return (
                <button
                  key={dow}
                  type="button"
                  disabled={isSame}
                  title={t(`weeklyProgram.days.${realDow}`)}
                  onClick={() => {
                    onMoveToDay(block.id, dow);
                    setIsMovePickerOpen(false);
                  }}
                  className={`h-6 rounded-[var(--radius-sm)] border text-[10px] font-semibold transition-colors ${
                    isSame
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] opacity-70 cursor-default'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]'
                  }`}
                >
                  {t(`weeklyProgram.daysShort.${realDow}`)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Kopyalama Seçici */}
      {canEditOrDelete && onDuplicateToDay && isDupPickerOpen && (
        <div className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-2 print:hidden">
          <span className="text-[10px] font-semibold text-[var(--text-muted)]">{t('weeklyProgram.block.duplicateTitle')}</span>
          <div className="grid grid-cols-7 gap-1">
            {PROGRAM_DAYS_OF_WEEK.map((dow) => {
              const isSame = dow === block.dayOfWeek;
              const realDow = resolveSlotWeekday(dow);
              return (
                <button
                  key={dow} type="button"
                  title={isSame ? t('weeklyProgram.block.duplicateSameDay') : t(`weeklyProgram.days.${realDow}`)}
                  onClick={() => { onDuplicateToDay(block, dow); setIsDupPickerOpen(false); }}
                  className={`h-6 rounded-[var(--radius-sm)] border text-[10px] font-semibold transition-colors ${isSame ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]'}`}
                >
                  {t(`weeklyProgram.daysShort.${realDow}`)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showFooter && (
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-subtle)] pt-2 print:hidden">
          {showExecutionActions ? (
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              <button
                type="button" disabled={isExecuting} onClick={() => onToggleComplete(block)}
                className={`inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${isCompleted ? 'bg-[var(--status-success-soft)] text-[var(--status-success)] hover:opacity-90' : 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'}`}
              >
                {isCompleted ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span>{isCompleted ? t('weeklyProgram.block.markIncomplete') : t('weeklyProgram.block.markComplete')}</span>
              </button>
              <button
                type="button" disabled={isExecuting} onClick={() => onOpenExecutionModal(block)}
                title={t('weeklyProgram.block.logExecution')} aria-label={t('weeklyProgram.block.logExecution')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
              >
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {onStartStopwatch && (
                <button
                  type="button" disabled={isExecuting} onClick={() => onStartStopwatch(block)}
                  title={isStopwatchActive ? t('weeklyProgram.stopwatch.activeBadge') : t('weeklyProgram.stopwatch.startButton')}
                  className={`inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    isStopwatchActive
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]'
                  }`}
                >
                  {isStopwatchActive ? <Timer className="h-3 w-3 shrink-0" aria-hidden="true" /> : <Play className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span>{isStopwatchActive ? t('weeklyProgram.stopwatch.activeBadge') : t('weeklyProgram.stopwatch.startButton')}</span>
                </button>
              )}
              {isAwaitingResult && !block.linkedExamResultId && onOpenExamResultPrompt && (
                <button
                  type="button" disabled={isExecuting} onClick={() => onOpenExamResultPrompt(block)}
                  className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--status-warning)]/60 bg-[var(--status-warning-soft)] px-2 text-[11px] font-semibold text-[var(--status-warning)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{t('weeklyProgram.examPrompt.enterResultCardButton')}</span>
                </button>
              )}
            </div>
          ) : <span />}

          {canEditOrDelete && (
            <div className="flex items-center gap-0.5 shrink-0">
              <button type="button" disabled={!canMoveUp} onClick={() => onMoveUp(block)} aria-label={t('weeklyProgram.block.moveUpAria')} title={t('weeklyProgram.block.moveUpAria')} className={MINI_ICON_BTN}><ArrowUp className="h-3 w-3" aria-hidden="true" /></button>
              <button type="button" disabled={!canMoveDown} onClick={() => onMoveDown(block)} aria-label={t('weeklyProgram.block.moveDownAria')} title={t('weeklyProgram.block.moveDownAria')} className={MINI_ICON_BTN}><ArrowDown className="h-3 w-3" aria-hidden="true" /></button>
              {onMoveToDay && (
                <button
                  type="button"
                  aria-expanded={isMovePickerOpen}
                  aria-label="Görevi başka güne taşı"
                  title="Başka güne taşı"
                  onClick={() => { setIsMovePickerOpen((p) => !p); setIsSplitPickerOpen(false); setIsDupPickerOpen(false); }}
                  className={`${MINI_ICON_BTN} ${isMovePickerOpen ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : ''}`}
                >
                  <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
              {onSplitAcrossDays && !isBreak && (
                <button
                  type="button"
                  aria-expanded={isSplitPickerOpen}
                  aria-label="Görevi günlere böl"
                  title="Görevi günlere böl"
                  onClick={() => { setIsSplitPickerOpen((p) => !p); setIsDupPickerOpen(false); setIsMovePickerOpen(false); }}
                  className={`${MINI_ICON_BTN} ${isSplitPickerOpen ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : ''}`}
                >
                  <Scissors className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
              {onDuplicateToDay && (
                <button
                  type="button"
                  aria-expanded={isDupPickerOpen}
                  aria-label={t('weeklyProgram.block.duplicateAria')}
                  title={t('weeklyProgram.block.duplicateAria')}
                  onClick={() => { setIsDupPickerOpen((p) => !p); setIsSplitPickerOpen(false); setIsMovePickerOpen(false); }}
                  className={`${MINI_ICON_BTN} ${isDupPickerOpen ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : ''}`}
                >
                  <CopyPlus className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
              <button type="button" onClick={() => onDelete(block)} aria-label={t('weeklyProgram.block.deleteAria')} title={t('weeklyProgram.block.deleteAria')} className={`${MINI_ICON_BTN} hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger)]`}><Trash2 className="h-3 w-3" aria-hidden="true" /></button>
            </div>
          )}
        </div>
      )}
    </article>
  );
};
