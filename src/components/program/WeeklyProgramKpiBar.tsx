// FILE: src/components/program/WeeklyProgramKpiBar.tsx
import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, Flame, ShieldCheck, Target } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  resolveBlockSubjectMultiplier,
  WEAK_SUBJECT_MULTIPLIER_THRESHOLD,
  type DynamicSubjectMultiplierSummary,
  type WeightedWeeklyProgramMetrics,
} from '@/lib/utils/program-calculations';
import type { WeeklyProgramSummary } from '@/lib/utils/weekly-program-engine';

export interface WeeklyProgramKpiBarProps {
  summary: WeeklyProgramSummary;
  weightedMetrics?: WeightedWeeklyProgramMetrics | null;
  subjectMultipliers?: DynamicSubjectMultiplierSummary | null;
  activeSubjectFilter: string | null;
  onSelectSubjectFilter: (subjectKey: string | null) => void;
}

const CARD_CLS = 'flex flex-col gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 min-w-0';
const CHIP_BASE = 'inline-flex h-8 max-w-full items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]';
const CHIP_ACTIVE = 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]';
const CHIP_IDLE = 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]';

/** Dakika değerini kısa Türkçe süre biçimine (`0 dk`, `45 dk`, `1 sa`, `2 sa 30 dk`) dönüştürür. */
export function formatMinutesCompact(minutes: number): string {
  const safe = Number.isFinite(minutes) ? Math.max(0, Math.trunc(minutes)) : 0;
  if (safe < 60) return `${safe} dk`;
  const hours = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hours} sa` : `${hours} sa ${rem} dk`;
}

export const WeeklyProgramKpiBar: React.FC<WeeklyProgramKpiBarProps> = ({
  summary, weightedMetrics, subjectMultipliers, activeSubjectFilter, onSelectSubjectFilter,
}) => {
  const { t } = useI18nStore();
  const hasConflicts = summary.conflictCount > 0;
  const hasOverdue = summary.overdueUnfinishedBlocks > 0;
  const isHealthy = !hasConflicts && !hasOverdue;
  const videoRow = weightedMetrics?.totalsByTaskType.find((row) => row.taskTypeId === 'video_lesson') ?? null;
  const weakMultiplierEntries = (subjectMultipliers?.entries ?? []).filter((e) => e.isWeakArea).slice(0, 6);

  return (
    <section className="flex flex-col gap-3 min-w-0">
      {/* 4'lü Akıcı KPI Izgarası */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(175px,1fr))] gap-3 min-w-0">
        <article className={CARD_CLS}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">{t('weeklyProgram.kpi.completion')}</span>
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
              %{summary.blockCompletionPercent}
            </span>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {t('weeklyProgram.kpi.blocksRatio', { completed: summary.completedBlocks, total: summary.totalBlocks })}
              {summary.partialBlocks > 0 ? ` · ${t('weeklyProgram.kpi.partialSuffix', { count: summary.partialBlocks })}` : ''}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-elevated)]">
            <div className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300" style={{ width: `${Math.min(100, Math.max(0, summary.blockCompletionPercent))}%` }} />
          </div>
          {weightedMetrics && weightedMetrics.toDateActiveDaysCount > 0 && (
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              Bugüne kadar ağırlıklı başarı:{' '}
              <strong className="font-semibold text-[var(--text-primary)]">
                %{Math.round(weightedMetrics.toDateWeightedCompletionPercent)}
              </strong>{' '}
              ({weightedMetrics.toDateActiveDaysCount} gün)
            </p>
          )}
        </article>

        <article className={CARD_CLS}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">{t('weeklyProgram.kpi.studyTime')}</span>
            <Clock className="h-4 w-4 shrink-0 text-[var(--accent-secondary)]" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="truncate text-base font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
              {formatMinutesCompact(summary.actualMinutes)}
              <span className="font-normal text-[var(--text-muted)]">{' / '}{formatMinutesCompact(summary.plannedMinutes)}</span>
            </span>
            <span className="shrink-0 text-xs font-medium text-[var(--text-secondary)] tabular-nums">%{summary.minuteCompletionPercent}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-elevated)]">
            <div className="h-full rounded-full bg-[var(--accent-secondary)] transition-all duration-300" style={{ width: `${Math.min(100, Math.max(0, summary.minuteCompletionPercent))}%` }} />
          </div>
          {videoRow && videoRow.plannedMinutes > 0 && (
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              Video ders: <strong className="font-medium text-[var(--text-secondary)]">{videoRow.blockCount} video · {formatMinutesCompact(videoRow.plannedMinutes)}</strong>
            </p>
          )}
        </article>

        <article className={CARD_CLS}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">{t('weeklyProgram.kpi.questionGoal')}</span>
            <Target className="h-4 w-4 shrink-0 text-[var(--accent-warm)]" aria-hidden="true" />
          </div>
          {summary.targetQuestions > 0 ? (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-base font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                  {summary.completedQuestions}
                  <span className="font-normal text-[var(--text-muted)]">{' / '}{summary.targetQuestions}</span>
                </span>
                <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">%{summary.questionCompletionPercent}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-elevated)]">
                <div className="h-full rounded-full bg-[var(--accent-warm)] transition-all duration-300" style={{ width: `${Math.min(100, Math.max(0, summary.questionCompletionPercent))}%` }} />
              </div>
            </>
          ) : (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{t('weeklyProgram.kpi.noQuestionTarget')}</p>
          )}
        </article>

        <article className={CARD_CLS}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">{t('weeklyProgram.kpi.programHealth')}</span>
            {isHealthy ? (
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
            ) : (
              <AlertTriangle className={`h-4 w-4 shrink-0 ${hasConflicts ? 'text-[var(--status-danger)]' : 'text-[var(--status-warning)]'}`} aria-hidden="true" />
            )}
          </div>
          {isHealthy ? (
            <p className="text-sm font-semibold text-[var(--status-success)]">{t('weeklyProgram.kpi.healthyNotice')}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold tabular-nums">
              {hasConflicts && (
                <span className="rounded-[var(--radius-sm)] bg-[var(--status-danger-soft)] px-2 py-0.5 text-[var(--status-danger)]">
                  {t('weeklyProgram.kpi.conflictsCount', { count: summary.conflictCount })}
                </span>
              )}
              {hasOverdue && (
                <span className="rounded-[var(--radius-sm)] bg-[var(--status-warning-soft)] px-2 py-0.5 text-[var(--status-warning)]">
                  {t('weeklyProgram.kpi.overdueCount', { count: summary.overdueUnfinishedBlocks })}
                </span>
              )}
            </div>
          )}
          {weakMultiplierEntries.length > 0 && (
            <p className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] tabular-nums">
              <Flame className="h-3 w-3 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
              <span className="truncate">
                Son {subjectMultipliers?.evaluatedExamCount ?? 0} genel deneme · {weakMultiplierEntries.length} öncelikli ders
              </span>
            </p>
          )}
        </article>
      </div>

      {/* Ders Filtresi Şeridi + Dinamik Çarpan Rozetleri */}
      {summary.bySubject.length > 0 && (
        <div role="group" aria-label={t('weeklyProgram.kpi.subjectFilterAria')} className="flex flex-wrap items-center gap-1.5 min-w-0">
          <button type="button" aria-pressed={activeSubjectFilter === null} onClick={() => onSelectSubjectFilter(null)} className={`${CHIP_BASE} ${activeSubjectFilter === null ? CHIP_ACTIVE : CHIP_IDLE}`}>
            <span>{t('weeklyProgram.kpi.allSubjects')}</span>
            <span className="text-[11px] opacity-80 tabular-nums">({summary.totalBlocks})</span>
          </button>
          {summary.bySubject.map((subj) => {
            const isActive = activeSubjectFilter === subj.subjectKey;
            const mult = resolveBlockSubjectMultiplier(
              { subjectId: subj.subjectKey, subjectTitle: subj.subjectTitle },
              subjectMultipliers?.flatMultipliers
            );
            const isWeak = mult > WEAK_SUBJECT_MULTIPLIER_THRESHOLD;
            return (
              <button key={subj.subjectKey} type="button" aria-pressed={isActive} onClick={() => onSelectSubjectFilter(isActive ? null : subj.subjectKey)} className={`${CHIP_BASE} ${isActive ? CHIP_ACTIVE : CHIP_IDLE}`}>
                <span className="max-w-[140px] truncate">{subj.subjectTitle}</span>
                {isWeak && (
                  <span
                    title="Son genel denemelerde gelişim öncelikli ders çarpanı"
                    className="rounded px-1 py-0.5 text-[10px] font-semibold bg-[var(--status-warning-soft)] text-[var(--status-warning)] tabular-nums"
                  >
                    x{mult.toFixed(2)}
                  </span>
                )}
                <span className="text-[11px] opacity-75 tabular-nums">
                  {formatMinutesCompact(subj.plannedMinutes)} · %{subj.completionPercent}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
