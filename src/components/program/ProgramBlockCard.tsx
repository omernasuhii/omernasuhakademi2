// FILE: src/components/program/ProgramBlockCard.tsx
import React, { useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, Bookmark, BookMarked, BookOpen, CheckCircle2, Circle,
  ClipboardCheck, Clock, Coffee, CopyPlus, FileCheck2, FileSpreadsheet, GraduationCap, Hourglass,
  Link2, Lock, Pencil, Play, PlayCircle, Repeat, RotateCcw, Timer, Trash2, type LucideIcon,
} from 'lucide-react';
import type { LiveWeeklyProgramBlock } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ExtendedProgramBlockStatus, ExtendedWeeklyProgramBlock } from '@/lib/utils/program-calculations';
import { PROGRAM_DAYS_OF_WEEK, type ProgramDayOfWeek } from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export type ProgramCardBlock = ExtendedWeeklyProgramBlock &
  Partial<Pick<LiveWeeklyProgramBlock, 'examPenaltyAppliedAtIso' | 'stopwatchSecondsTotal' | 'stopwatchSessionCount'>>;

export interface ProgramBlockCardProps {
  block: ProgramCardBlock;
  todayIstanbulIso?: string;
  isConflicting: boolean;
  isOverdue: boolean;
  isExecuting: boolean;
  canEditOrDelete: boolean;
  canLogExecution: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggleComplete: (block: ProgramCardBlock) => void;
  onOpenExecutionModal: (block: ProgramCardBlock) => void;
  onEdit: (block: ProgramCardBlock) => void;
  onDelete: (block: ProgramCardBlock) => void;
  onMoveUp: (block: ProgramCardBlock) => void;
  onMoveDown: (block: ProgramCardBlock) => void;
  onDuplicateToDay?: (block: ProgramCardBlock, targetDayOfWeek: ProgramDayOfWeek) => void;
  isStopwatchActive?: boolean;
  onStartStopwatch?: (block: ProgramCardBlock) => void;
  onOpenExamResultPrompt?: (block: ProgramCardBlock) => void;
}

const BLOCK_TYPE_STYLE: Readonly<Record<ProgramBlockType, { Icon: LucideIcon; borderClass: string; iconClass: string }>> = {
  study: { Icon: BookOpen, borderClass: 'border-l-[var(--accent-primary)]', iconClass: 'text-[var(--accent-primary)]' },
  question_practice: { Icon: FileCheck2, borderClass: 'border-l-[var(--accent-secondary)]', iconClass: 'text-[var(--accent-secondary)]' },
  mock_exam: { Icon: Timer, borderClass: 'border-l-[var(--status-danger)]', iconClass: 'text-[var(--status-danger)]' },
  video_lesson: { Icon: PlayCircle, borderClass: 'border-l-[var(--status-info)]', iconClass: 'text-[var(--status-info)]' },
  book_reading: { Icon: Bookmark, borderClass: 'border-l-[var(--status-success)]', iconClass: 'text-[var(--status-success)]' },
  revision: { Icon: RotateCcw, borderClass: 'border-l-[var(--accent-warm)]', iconClass: 'text-[var(--accent-warm)]' },
  private_lesson: { Icon: GraduationCap, borderClass: 'border-l-[var(--accent-gold)]', iconClass: 'text-[var(--accent-gold)]' },
  break: { Icon: Coffee, borderClass: 'border-l-[var(--border-strong)]', iconClass: 'text-[var(--text-muted)]' },
};

const STATUS_BADGE_CLASS: Readonly<Record<ExtendedProgramBlockStatus, string>> = {
  planned: 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]',
  in_progress: 'bg-[var(--status-info-soft)] text-[var(--status-info)]',
  awaiting_result: 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]',
  completed: 'bg-[var(--status-success-soft)] text-[var(--status-success)]',
  partial: 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]',
  missed: 'bg-[var(--status-danger-soft)] text-[var(--status-danger)]',
  carried_over: 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]',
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
  block, todayIstanbulIso, isConflicting, isOverdue, isExecuting, canEditOrDelete, canLogExecution,
  canMoveUp, canMoveDown, onToggleComplete, onOpenExecutionModal, onEdit, onDelete, onMoveUp,
  onMoveDown, onDuplicateToDay, isStopwatchActive = false, onStartStopwatch, onOpenExamResultPrompt,
}) => {
  const { t } = useI18nStore();
  const [isDupPickerOpen, setIsDupPickerOpen] = useState(false);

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
  const hasRichBadges = Boolean(block.bookTitle || block.spacedRepetitionEnabled || (typeof block.spacedRepetitionOffsetDays === 'number' && block.spacedRepetitionOffsetDays > 0) || isAwaitingResult || block.examPenaltyAppliedAtIso || stopwatchMinutes > 0);

  return (
    <article
      className={`group flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] border-l-[3px] p-2.5 min-w-0 transition-colors ${typeMeta.borderClass} ${
        isCompleted ? 'bg-[var(--status-success-soft)]/35' : 'bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
      } ${isCarriedOver ? 'opacity-70' : ''} ${isConflicting ? 'ring-1 ring-[var(--status-danger)]/60' : ''}`}
    >
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[var(--text-muted)] tabular-nums">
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
            <span className={`rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[10px] font-semibold leading-none ${STATUS_BADGE_CLASS[block.status]}`}>
              {t(`weeklyProgram.status.${block.status}`)}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1 min-w-0">
        {subtitleParts.length > 0 && <p className="truncate text-[11px] font-medium text-[var(--text-muted)]">{subtitleParts.join(' • ')}</p>}
        <h4 className={`text-xs font-semibold leading-snug text-[var(--text-primary)] line-clamp-2 break-words ${isCarriedOver ? 'line-through text-[var(--text-muted)]' : ''}`}>
          {block.title}
        </h4>

        {block.resourceTitle && (
          <p className="flex items-center gap-1 truncate text-[11px] text-[var(--text-muted)]">
            <Link2 className="h-3 w-3 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
            <span className="truncate">{block.resourceTitle}</span>
          </p>
        )}

        {hasRichBadges && (
          <div className="mt-0.5 flex flex-wrap items-center gap-1 min-w-0">
            {block.bookTitle && (
              <span title={block.bookTitle} className="inline-flex max-w-full items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                <BookMarked className="h-3 w-3 shrink-0 text-[var(--accent-warm)]" aria-hidden="true" />
                <span className="truncate">{block.bookTitle}</span>
              </span>
            )}
            {block.spacedRepetitionEnabled && (
              <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-primary)]">
                <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t('weeklyProgram.block.spacedRepetitionEnabledBadge')}</span>
              </span>
            )}
            {typeof block.spacedRepetitionOffsetDays === 'number' && block.spacedRepetitionOffsetDays > 0 && (
              <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-primary)] tabular-nums">
                <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t('weeklyProgram.block.spacedRepetitionOffsetBadge', { days: block.spacedRepetitionOffsetDays })}</span>
              </span>
            )}
            {isAwaitingResult && (
              <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--status-warning-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-warning)] tabular-nums">
                <Hourglass className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t('weeklyProgram.block.awaitingResultBadge')}{waitingDays !== null ? ` · ${t('weeklyProgram.block.awaitingResultDays', { days: waitingDays })}` : ''}</span>
              </span>
            )}
            {block.examPenaltyAppliedAtIso && (
              <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--status-danger-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-danger)]">
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t('weeklyProgram.block.examPenaltyBadge')}</span>
              </span>
            )}
            {stopwatchMinutes > 0 && (
              <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                <Timer className="h-3 w-3 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
                <span>{t('weeklyProgram.block.stopwatchLoggedMeta', { minutes: stopwatchMinutes, sessions: Math.max(1, block.stopwatchSessionCount ?? 1) })}</span>
              </span>
            )}
          </div>
        )}

        {(block.targetQuestions > 0 || block.actualMinutes > 0 || hasDyb) && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
            {block.targetQuestions > 0 && <span>{t('weeklyProgram.block.questionsProgress', { completed: block.completedQuestions, target: block.targetQuestions })}</span>}
            {block.actualMinutes > 0 && <span className="text-[var(--text-muted)]">{t('weeklyProgram.block.actualMinutesLogged', { minutes: block.actualMinutes })}</span>}
            {hasDyb && <span className="font-mono text-[10px] text-[var(--text-muted)]">{t('weeklyProgram.block.dybFormat', { correct: block.correctCount ?? 0, wrong: block.wrongCount ?? 0, blank: block.blankCount ?? 0 })}</span>}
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

      {canEditOrDelete && onDuplicateToDay && isDupPickerOpen && (
        <div className="flex flex-col gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] p-2 print:hidden">
          <span className="text-[10px] font-semibold text-[var(--text-muted)]">{t('weeklyProgram.block.duplicateTitle')}</span>
          <div className="grid grid-cols-7 gap-1">
            {PROGRAM_DAYS_OF_WEEK.map((dow) => {
              const isSame = dow === block.dayOfWeek;
              return (
                <button
                  key={dow} type="button"
                  title={isSame ? t('weeklyProgram.block.duplicateSameDay') : t(`weeklyProgram.days.${dow}`)}
                  onClick={() => { onDuplicateToDay(block, dow); setIsDupPickerOpen(false); }}
                  className={`h-6 rounded-[var(--radius-sm)] border text-[10px] font-semibold transition-colors ${isSame ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]'}`}
                >
                  {t(`weeklyProgram.daysShort.${dow}`)}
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
                  {isStopwatchActive ? <Timer className="h-3 w-3 shrink-0 animate-pulse" aria-hidden="true" /> : <Play className="h-3 w-3 shrink-0" aria-hidden="true" />}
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
              {onDuplicateToDay && (
                <button type="button" aria-expanded={isDupPickerOpen} aria-label={t('weeklyProgram.block.duplicateAria')} title={t('weeklyProgram.block.duplicateAria')} onClick={() => setIsDupPickerOpen((p) => !p)} className={`${MINI_ICON_BTN} ${isDupPickerOpen ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : ''}`}><CopyPlus className="h-3 w-3" aria-hidden="true" /></button>
              )}
              <button type="button" onClick={() => onEdit(block)} aria-label={t('weeklyProgram.block.editAria')} title={t('weeklyProgram.block.editAria')} className={MINI_ICON_BTN}><Pencil className="h-3 w-3" aria-hidden="true" /></button>
              <button type="button" onClick={() => onDelete(block)} aria-label={t('weeklyProgram.block.deleteAria')} title={t('weeklyProgram.block.deleteAria')} className={`${MINI_ICON_BTN} hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger)]`}><Trash2 className="h-3 w-3" aria-hidden="true" /></button>
            </div>
          )}
        </div>
      )}
    </article>
  );
};
