// FILE: src/components/program/ProgramExecutionLogModal.tsx
import React, { useEffect, useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { WeeklyProgramBlock } from '@/lib/utils/weekly-program-engine';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export type ExecutionLogStatus = 'planned' | 'in_progress' | 'completed' | 'partial' | 'missed';

export interface ProgramExecutionLogSubmitValue {
  blockId: string;
  status: ExecutionLogStatus;
  actualMinutes: number;
  completedQuestions: number;
  correctCount: number | null;
  wrongCount: number | null;
  blankCount: number | null;
  studentReflection: string | null;
}

export interface ProgramExecutionLogModalProps {
  isOpen: boolean;
  block: WeeklyProgramBlock | null;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (value: ProgramExecutionLogSubmitValue) => void | Promise<void>;
}

const STATUS_OPTIONS: readonly ExecutionLogStatus[] = ['completed', 'partial', 'in_progress', 'missed', 'planned'];
const INPUT_CLS = 'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60 tabular-nums';

function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : null;
}

export const ProgramExecutionLogModal: React.FC<ProgramExecutionLogModalProps> = ({
  isOpen, block, isSubmitting, onClose, onSubmit,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();

  const [status, setStatus] = useState<ExecutionLogStatus>('completed');
  const [actualMinutes, setActualMinutes] = useState<number>(0);
  const [completedQuestions, setCompletedQuestions] = useState<number>(0);
  const [correctStr, setCorrectStr] = useState<string>('');
  const [wrongStr, setWrongStr] = useState<string>('');
  const [blankStr, setBlankStr] = useState<string>('');
  const [reflection, setReflection] = useState<string>('');

  useEffect(() => {
    if (!isOpen || !block) return;
    const initialStatus: ExecutionLogStatus =
      block.status === 'carried_over' ? 'planned' : block.status;
    setStatus(initialStatus);
    setActualMinutes(block.actualMinutes);
    setCompletedQuestions(block.completedQuestions);
    setCorrectStr(block.correctCount !== null ? String(block.correctCount) : '');
    setWrongStr(block.wrongCount !== null ? String(block.wrongCount) : '');
    setBlankStr(block.blankCount !== null ? String(block.blankCount) : '');
    setReflection(block.studentReflection ?? '');
  }, [isOpen, block]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !isSubmitting) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !block) return null;

  const correctCount = parseOptionalInt(correctStr);
  const wrongCount = parseOptionalInt(wrongStr);
  const blankCount = parseOptionalInt(blankStr);
  const hasAnyDyb = correctCount !== null || wrongCount !== null || blankCount !== null;
  const dybTotal = (correctCount ?? 0) + (wrongCount ?? 0) + (blankCount ?? 0);
  const estimatedNet = ((correctCount ?? 0) - (wrongCount ?? 0) / 4).toFixed(2);
  const hasDybMismatch = hasAnyDyb && dybTotal > completedQuestions;

  const subtitle = [block.subjectTitle, block.topicTitle].filter(Boolean).join(' • ');

  const handleSelectStatus = (next: ExecutionLogStatus) => {
    setStatus(next);
    if (next === 'completed') {
      if (actualMinutes === 0) setActualMinutes(block.plannedMinutes);
      if (completedQuestions === 0 && block.targetQuestions > 0) setCompletedQuestions(block.targetQuestions);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    void onSubmit({
      blockId: block.id,
      status,
      actualMinutes: Math.min(1440, Math.max(0, Math.trunc(actualMinutes))),
      completedQuestions: Math.min(1000, Math.max(0, Math.trunc(completedQuestions))),
      correctCount,
      wrongCount,
      blankCount,
      studentReflection: reflection.trim() || null,
    });
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-3 sm:p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <h2 id={headingId} className="text-base font-semibold text-[var(--text-primary)]">
            {t('weeklyProgram.execution.title')}
          </h2>
          <button type="button" disabled={isSubmitting} onClick={onClose} aria-label={t('weeklyProgram.editor.closeAria')} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 min-w-0">
          {/* Salt-Okunur Bağlam Özeti */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 min-w-0">
            {subtitle && <p className="truncate text-[11px] font-medium text-[var(--text-muted)]">{subtitle}</p>}
            <p className="mt-0.5 text-sm font-semibold text-[var(--text-primary)] break-words">{block.title}</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
              {t('weeklyProgram.execution.plannedSummary', {
                minutes: formatMinutesCompact(block.plannedMinutes),
                questions: block.targetQuestions,
              })}
            </p>
            {block.coachNote && (
              <p className="mt-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--text-muted)]">{t('weeklyProgram.block.coachNoteLabel')}: </span>
                {block.coachNote}
              </p>
            )}
          </div>

          {/* 5 Durum Seçici */}
          <div className="min-w-0">
            <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.execution.statusLabel')}</span>
            <div className="flex flex-wrap gap-1.5">
              {STATUS_OPTIONS.map((opt) => {
                const active = status === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    disabled={isSubmitting}
                    onClick={() => handleSelectStatus(opt)}
                    className={`inline-flex h-8 items-center rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors ${
                      active ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {t(`weeklyProgram.status.${opt}`)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Süre ve Soru Girişi */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
            <div className="min-w-0">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.execution.actualMinutesLabel')}</label>
                <button type="button" disabled={isSubmitting} onClick={() => setActualMinutes(block.plannedMinutes)} className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline">
                  {t('weeklyProgram.execution.applyPlannedMinutes', { minutes: block.plannedMinutes })}
                </button>
              </div>
              <input type="number" min={0} max={1440} disabled={isSubmitting} value={actualMinutes} onChange={(e) => setActualMinutes(Math.max(0, Number(e.target.value) || 0))} className={INPUT_CLS} />
            </div>

            <div className="min-w-0">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.execution.completedQuestionsLabel')}</label>
                {block.targetQuestions > 0 && (
                  <button type="button" disabled={isSubmitting} onClick={() => setCompletedQuestions(block.targetQuestions)} className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline">
                    {t('weeklyProgram.execution.applyTargetQuestions', { questions: block.targetQuestions })}
                  </button>
                )}
              </div>
              <input type="number" min={0} max={1000} disabled={isSubmitting} value={completedQuestions} onChange={(e) => setCompletedQuestions(Math.max(0, Number(e.target.value) || 0))} className={INPUT_CLS} />
            </div>
          </div>

          {/* Opsiyonel D / Y / B Bloğu */}
          <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50 p-3 min-w-0">
            <span className="text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.execution.dydbSectionTitle')}</span>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--status-success)]">{t('weeklyProgram.execution.correctLabel')}</label>
                <input type="number" min={0} max={1000} disabled={isSubmitting} value={correctStr} onChange={(e) => setCorrectStr(e.target.value)} className={INPUT_CLS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--status-danger)]">{t('weeklyProgram.execution.wrongLabel')}</label>
                <input type="number" min={0} max={1000} disabled={isSubmitting} value={wrongStr} onChange={(e) => setWrongStr(e.target.value)} className={INPUT_CLS} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.execution.blankLabel')}</label>
                <input type="number" min={0} max={1000} disabled={isSubmitting} value={blankStr} onChange={(e) => setBlankStr(e.target.value)} className={INPUT_CLS} />
              </div>
            </div>
            {hasAnyDyb && (
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t('weeklyProgram.execution.netPreviewLabel', { total: dybTotal, net: estimatedNet })}</span>
              </div>
            )}
            {hasDybMismatch && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-2.5 py-2 text-[11px] text-[var(--status-warning)]">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {t('weeklyProgram.execution.dydbMismatchWarning', { total: dybTotal, completed: completedQuestions })}
                </span>
                <button type="button" onClick={() => setCompletedQuestions(dybTotal)} className="rounded-[var(--radius-sm)] bg-[var(--bg-surface)] px-2 py-1 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]">
                  {t('weeklyProgram.execution.syncQuestionsToDydb', { total: dybTotal })}
                </button>
              </div>
            )}
          </div>

          {/* Öğrenci Yansıma Notu */}
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.execution.reflectionLabel')}</label>
            <textarea rows={2} maxLength={600} disabled={isSubmitting} value={reflection} onChange={(e) => setReflection(e.target.value)} placeholder={t('weeklyProgram.execution.reflectionPlaceholder')} className={`${INPUT_CLS} resize-none`} />
          </div>

          <footer className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
            <button type="button" disabled={isSubmitting} onClick={onClose} className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50">
              {t('weeklyProgram.execution.cancelButton')}
            </button>
            <button type="submit" disabled={isSubmitting} className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60">
              {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>{isSubmitting ? t('weeklyProgram.execution.savingButton') : t('weeklyProgram.execution.saveButton')}</span>
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
};
