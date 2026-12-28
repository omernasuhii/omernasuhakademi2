// FILE: src/components/program/ExamResultPromptModal.tsx
import React, { useEffect, useId } from 'react';
import { AlertTriangle, ArrowUpRight, FileSpreadsheet, Hourglass, X } from 'lucide-react';
import type { LiveWeeklyProgramBlock } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface ExamResultPromptContext {
  programId: string;
  studentUid: string;
  weekStartIso: string;
  block: LiveWeeklyProgramBlock;
  triggeredByCompletionLock: boolean;
}

export interface ExamResultPromptModalProps {
  isOpen: boolean;
  context: ExamResultPromptContext | null;
  todayIstanbulIso: string;
  targetExamsRoute: string;
  /** Adım 4.2 DenemeResultModal eklendiğinde doğrudan satır içi modal açabilmesi için hazır uzantı yuvası */
  onOpenQuickExamResultModal?: (context: ExamResultPromptContext) => void;
  onNavigateToExams: (url: string) => void;
  onClose: () => void;
}

const PENALTY_GRACE_DAYS = 5;

function computeCalendarDaysDiff(startIso: string | null | undefined, endIso: string): number {
  if (!startIso) return 0;
  const toUtcNoon = (iso: string): number | null => {
    const parts = iso.split('-').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 3 || !parts.every(Number.isFinite)) return null;
    return Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  };
  const s = toUtcNoon(startIso);
  const e = toUtcNoon(endIso);
  if (s === null || e === null) return 0;
  return Math.min(30, Math.max(0, Math.floor((e - s) / 86_400_000)));
}

function buildTargetExamsUrl(targetExamsRoute: string, context: ExamResultPromptContext): string {
  const params = new URLSearchParams({
    source: 'weekly_program',
    programId: context.programId,
    weekStartIso: context.weekStartIso,
    blockId: context.block.id,
    examTitle: context.block.title,
  });
  if (context.block.levelId) params.set('levelId', context.block.levelId);
  if (context.block.subjectId) params.set('subjectId', context.block.subjectId);
  return `${targetExamsRoute}?${params.toString()}`;
}

export const ExamResultPromptModal: React.FC<ExamResultPromptModalProps> = ({
  isOpen, context, todayIstanbulIso, targetExamsRoute,
  onOpenQuickExamResultModal, onNavigateToExams, onClose,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || !context) return null;

  const { block, triggeredByCompletionLock } = context;
  const waitingSinceIso = block.awaitingResultSinceIso ?? todayIstanbulIso;
  const daysWaiting = computeCalendarDaysDiff(waitingSinceIso, todayIstanbulIso);
  const remainingDays = Math.max(0, PENALTY_GRACE_DAYS - daysWaiting);
  const penaltyApplied = Boolean(block.examPenaltyAppliedAtIso);

  const handleEnterResult = () => {
    if (onOpenQuickExamResultModal) {
      onOpenQuickExamResultModal(context);
      onClose();
      return;
    }
    const url = buildTargetExamsUrl(targetExamsRoute, context);
    onClose();
    onNavigateToExams(url);
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-3 sm:p-4 backdrop-blur-[2px] print:hidden">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--status-warning-soft)] text-[var(--status-warning)]">
              <FileSpreadsheet className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id={headingId} className="text-sm font-semibold text-[var(--text-primary)]">
                {triggeredByCompletionLock
                  ? t('weeklyProgram.examPrompt.lockedTitle')
                  : t('weeklyProgram.examPrompt.pendingTitle')}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {triggeredByCompletionLock
                  ? t('weeklyProgram.examPrompt.lockedExplain')
                  : t('weeklyProgram.examPrompt.pendingExplain')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('weeklyProgram.editor.closeAria')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex flex-col gap-3 px-5 py-4">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">{block.title}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
              {block.subjectTitle && <span>{block.subjectTitle}</span>}
              <span>{waitingSinceIso}</span>
              {block.plannedMinutes > 0 && <span>{block.plannedMinutes} dk</span>}
            </div>
          </div>

          {penaltyApplied ? (
            <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-danger)]/45 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('weeklyProgram.examPrompt.penaltyAlreadyAppliedText')}</span>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-warning)]/45 bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
              <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
              <span className="tabular-nums">
                {t('weeklyProgram.examPrompt.remainingDaysText', { days: remainingDays })}
              </span>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {t('weeklyProgram.examPrompt.laterButton')}
          </button>
          <button
            type="button"
            onClick={handleEnterResult}
            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"
          >
            <span>{t('weeklyProgram.examPrompt.enterResultNowButton')}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </footer>
      </div>
    </div>
  );
};
